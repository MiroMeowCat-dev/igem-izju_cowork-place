import { randomUUID } from "node:crypto";
import { publishChange } from "@/lib/events";
import { markdownToTiptap } from "@/lib/markdown";
import { mutateState } from "@/lib/store";
import type { DivisionId, GroupId, Task, TeamNotification, User } from "@/lib/types";
import { ApiError } from "@/lib/workspace-api";
import type { IrisActionKind } from "./types";

const VALID_GROUPS: GroupId[] = ["wetlab", "modeling", "hardware", "software", "media", "business"];

function safeGroup(value: unknown, fallback: GroupId | null): GroupId {
  if (typeof value === "string" && VALID_GROUPS.includes(value as GroupId)) return value as GroupId;
  return fallback ?? "wetlab";
}

function safeTargetGroup(value: unknown, fallback: GroupId | null): GroupId | DivisionId | "all" {
  if (value === "all" || value === "wet" || value === "dry" || value === "hp") return value;
  return safeGroup(value, fallback);
}

export async function executeIrisAction(
  actor: User,
  kind: IrisActionKind,
  payload: Record<string, unknown>,
): Promise<{ message: string; data?: Record<string, unknown> }> {
  const now = new Date().toISOString();

  const result = await mutateState((state) => {
    const user = state.users.find((u) => u.id === actor.id);
    if (!user || user.active === false) throw new ApiError("账号无效", 403);

    let message = "已执行";
    let data: Record<string, unknown> = {};

    if (kind === "reply_notification" || kind === "reply_schedule_plan") {
      const notificationId = String(payload.notificationId ?? "");
      const response = String(payload.response ?? "已收到").trim().slice(0, 40) || "已收到";
      const notice = state.notifications.find((n) => n.id === notificationId);
      if (!notice) throw new ApiError("未找到对应通知", 404);
      if (!notice.readBy.includes(user.id)) notice.readBy.push(user.id);
      notice.responses ??= {};
      notice.responses[user.id] = response;

      if (kind === "reply_schedule_plan") {
        const planTitle = String(payload.planTitle ?? notice.title).trim().slice(0, 140);
        state.personalPlans ??= [];
        const planId = `plan_${randomUUID().slice(0, 8)}`;
        state.personalPlans.unshift({
          id: planId,
          userId: user.id,
          title: planTitle,
          horizon: "today",
          done: false,
          note: `由 Iris 从通知「${notice.title}」一键同步`,
          linkedType: notice.linkedType,
          linkedId: notice.linkedId,
          createdAt: now,
        });

        let calId: string | null = null;
        if (payload.addCalendar) {
          calId = `cal_${randomUUID().slice(0, 8)}`;
          const start = String(payload.calendarStart ?? now.slice(0, 10)).slice(0, 30);
          state.calendarEvents.unshift({
            id: calId,
            title: planTitle,
            start,
            allDay: start.length <= 10,
            kind: payload.calendarKind === "meeting" ? "meeting" : "arrangement",
            group: safeGroup(payload.group, user.group),
            description: notice.body,
            createdBy: user.id,
          });
        }
        message = calId
          ? `一键三连完成：已回复「${response}」、写入日历并加入今日计划`
          : `已回复「${response}」并加入今日计划`;
        data = { notificationId, planId, calendarEventId: calId };
      } else {
        message = `已回复通知：「${response}」`;
        data = { notificationId, response };
      }
    } else if (kind === "approve_and_archive") {
      if (user.role !== "admin") throw new ApiError("仅管理员可审核里程碑", 403);
      const nodeId = String(payload.nodeId ?? "");
      const node = state.canvasNodes.find((n) => n.id === nodeId);
      if (!node) throw new ApiError("未找到对应画布节点", 404);
      node.data.status = "done";
      node.data.progressLog ??= [];
      node.data.progressLog.unshift({
        id: `prog_${randomUUID().slice(0, 8)}`,
        authorId: user.id,
        status: "completed",
        text: "管理员已通过 Iris 一键审核完成",
        createdAt: now,
      });

      let docId: string | null = null;
      if (payload.archiveDoc) {
        const linkedTasks = state.tasks.filter((t) => (node.data.linkedTaskIds ?? []).includes(t.id));
        const markdown = [
          `# 阶段总结：${node.data.title}`,
          `> 审核人：${user.name} · 归档时间：${now.slice(0, 10)}`,
          `## 已完成子任务`,
          linkedTasks.length
            ? linkedTasks.map((t) => `- [${t.status === "done" ? "x" : " "}] ${t.title}`).join("\n")
            : "- 无关联子任务",
          `## 节点进度记录`,
          (node.data.progressLog ?? []).length
            ? (node.data.progressLog ?? []).slice(0, 12).map((p) => `- ${p.createdAt.slice(0, 10)}：${p.text}`).join("\n")
            : "- 暂无进度说明",
        ].join("\n\n");
        docId = `doc_${randomUUID().slice(0, 8)}`;
        state.docs.unshift({
          id: docId,
          title: `阶段总结 · ${node.data.title}`,
          folder: "阶段归档",
          group: node.data.group,
          content: markdownToTiptap(markdown),
          plainText: markdown,
          linkedFileIds: [...node.data.linkedFileIds],
          authorId: user.id,
          updatedAt: now,
        });
        if (!node.data.linkedDocIds.includes(docId)) node.data.linkedDocIds.push(docId);
      }
      message = docId ? `已审核通过「${node.data.title}」并沉淀为共享文档` : `已审核通过「${node.data.title}」`;
      data = { nodeId, docId };
    } else if (kind === "create_task") {
      const title = String(payload.title ?? "").trim().slice(0, 140);
      if (!title) throw new ApiError("任务标题不能为空", 400);
      const group = safeGroup(payload.group, user.group);
      const priority: Task["priority"] = payload.priority === "high" || payload.priority === "low" ? payload.priority : "normal";
      const dueDate = typeof payload.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(payload.dueDate) ? payload.dueDate : null;
      const id = `t_${randomUUID().slice(0, 8)}`;
      state.tasks.unshift({
        id,
        title,
        description: String(payload.description ?? "由 Iris 一键创建").slice(0, 1500),
        stageId: typeof payload.stageId === "string" && payload.stageId ? payload.stageId : (state.stages[0]?.id ?? "design"),
        group,
        priority,
        status: "open",
        dueDate,
        capacity: 2,
        assigneeIds: [],
        progressLog: [],
        linkedDocIds: [],
        linkedFileIds: [],
      });
      message = `已创建任务「${title}」`;
      data = { taskId: id };
    } else if (kind === "send_notification") {
      const title = String(payload.title ?? "").trim().slice(0, 120);
      const body = String(payload.body ?? title).trim().slice(0, 2000);
      if (!title) throw new ApiError("通知标题不能为空", 400);
      const targetGroup = safeTargetGroup(payload.targetGroup, user.group);
      const category: NonNullable<TeamNotification["category"]> =
        payload.category === "meeting" || payload.category === "recruit" || payload.category === "urgent" ? payload.category : "announcement";
      const id = `ntf_${randomUUID().slice(0, 8)}`;
      state.notifications.unshift({
        id,
        title,
        body,
        targetGroup,
        senderId: user.id,
        category,
        responses: {},
        readBy: [user.id],
        createdAt: now,
      });
      message = `已发送通知「${title}」`;
      data = { notificationId: id };
    } else if (kind === "create_calendar_event") {
      const title = String(payload.title ?? "").trim().slice(0, 120);
      const start = String(payload.start ?? now.slice(0, 10)).trim().slice(0, 30);
      if (!title) throw new ApiError("日程标题不能为空", 400);
      const id = `cal_${randomUUID().slice(0, 8)}`;
      const evKind = ["meeting", "experiment", "arrangement", "ddl"].includes(String(payload.kind))
        ? (payload.kind as "meeting" | "experiment" | "arrangement" | "ddl")
        : "meeting";
      state.calendarEvents.unshift({
        id,
        title,
        start,
        allDay: start.length <= 10,
        kind: evKind,
        group: safeGroup(payload.group, user.group),
        description: String(payload.description ?? "").slice(0, 800) || undefined,
        createdBy: user.id,
      });
      message = `已写入共享日历「${title}」`;
      data = { calendarEventId: id };
    } else if (kind === "add_personal_plan") {
      const title = String(payload.title ?? "").trim().slice(0, 140);
      if (!title) throw new ApiError("计划内容不能为空", 400);
      const horizon = payload.horizon === "week" || payload.horizon === "later" ? payload.horizon : "today";
      state.personalPlans ??= [];
      const id = `plan_${randomUUID().slice(0, 8)}`;
      state.personalPlans.unshift({
        id,
        userId: user.id,
        title,
        horizon,
        done: false,
        note: String(payload.note ?? "").slice(0, 400) || undefined,
        createdAt: now,
      });
      message = `已加入${horizon === "today" ? "今日" : horizon === "week" ? "本周" : "后续"}计划`;
      data = { planId: id };
    } else if (kind === "append_node_progress") {
      const nodeId = String(payload.nodeId ?? "");
      const text = String(payload.text ?? "").trim().slice(0, 1500);
      const node = state.canvasNodes.find((n) => n.id === nodeId);
      if (!node) throw new ApiError("未找到对应画布节点", 404);
      if (!text) throw new ApiError("进度说明不能为空", 400);
      node.data.progressLog ??= [];
      node.data.progressLog.unshift({
        id: `prog_${randomUUID().slice(0, 8)}`,
        authorId: user.id,
        status: payload.status === "issue" || payload.status === "completed" ? payload.status : "progress",
        text,
        createdAt: now,
      });
      if (node.data.status === "todo") node.data.status = "active";
      message = `已追加进度到画布节点「${node.data.title}」`;
      data = { nodeId };
    } else {
      throw new ApiError(`不支持的动作类型：${kind}`, 400);
    }

    state.audits.unshift({
      id: randomUUID(),
      actorId: user.id,
      action: `iris:${kind}`,
      detail: { via: "iris", ...data },
      allowed: true,
      createdAt: now,
    });
    if (state.audits.length > 300) state.audits.length = 300;
    return { message, data };
  });

  publishChange();
  return result;
}
