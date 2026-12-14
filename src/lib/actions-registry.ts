import { randomUUID } from "node:crypto";
import { mutateState } from "./store";
import { publishChange } from "./events";
import type { GroupId, State, User } from "./types";

export type ActionName = "summarizeItems" | "dispatchNotification" | "createTask" | "updateTask" | "deleteTask" | "claimTask" | "toggleTaskStatus" | "updateTaskDetails" | "reviewCanvasNode" | "writeLabLog" | "updateLabLog" | "toggleGroupFeature" | "setMuseStatus";
export class ActionError extends Error { constructor(message: string, public status = 400) { super(message); } }
type Payload = Record<string, unknown>;
type ActionContext = { state: State; actor: User; payload: Payload };
type ActionDefinition = { adminOnly?: boolean; execute: (context: ActionContext) => unknown };

function string(value: unknown, label: string) {
  if (typeof value !== "string" || !value.trim()) throw new ActionError(`${label} 不能为空`);
  return value.trim();
}
function groupAccess(actor: User, group: string) {
  if (actor.role !== "admin" && actor.group !== group) throw new ActionError("无权操作其他分组", 403);
}
function taskDueDate(value: unknown) {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) throw new ActionError("截止日期无效");
  return value;
}
function taskCapacity(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 20) throw new ActionError("所需人数须为 1–20 的整数");
  return value;
}
function taskPriority(value: unknown): State["tasks"][number]["priority"] {
  if (value !== "low" && value !== "normal" && value !== "high") throw new ActionError("重要度无效");
  return value;
}
function linkedFileIds(state: State, value: unknown): string[] {
  if (!Array.isArray(value) || value.some((id) => typeof id !== "string" || !state.files.some((file) => file.id === id))) throw new ActionError("关联文件无效");
  return [...new Set(value as string[])];
}
function refreshNodeStatus(state: State, node: State["canvasNodes"][number]) {
  const ids = node.data.linkedTaskIds ?? (node.data.linkedTaskId ? [node.data.linkedTaskId] : []);
  const allDone = ids.length > 0 && ids.every((id) => state.tasks.find((task) => task.id === id)?.status === "done");
  if (allDone && node.data.status !== "done") node.data.status = "pending_review";
  else if (!allDone && node.data.status === "pending_review") node.data.status = "active";
}

export const actionsRegistry: Record<ActionName, ActionDefinition> = {
  summarizeItems: { execute: ({ state, actor, payload }) => {
    const ids = Array.isArray(payload.ids) ? payload.ids.filter((item): item is string => typeof item === "string") : [];
    const items = [ ...state.tasks.filter((item) => ids.includes(item.id)), ...state.logs.filter((item) => ids.includes(item.id)) ];
    if (!items.length) throw new ActionError("请先选择任务或日志");
    items.forEach((item) => groupAccess(actor, item.group));
    return { summary: `已汇总 ${items.length} 项：${items.map((item) => item.title).join("、")}。${state.logs.filter((item) => ids.includes(item.id) && item.status !== "success").length ? "请优先复核异常记录。" : "当前记录无异常标记。"}` };
  } },
  dispatchNotification: { execute: ({ state, actor, payload }) => {
    const group = string(payload.group, "分组");
    if (!state.groups.some((item) => item.id === group)) throw new ActionError("分组不存在");
    groupAccess(actor, group);
    const message = string(payload.message, "通知内容");
    const recipients = state.users.filter((item) => item.group === group).map((item) => item.name);
    state.messages.unshift({ id: randomUUID(), kind: "notification", title: `已通知${state.groups.find((item) => item.id === group)?.name}组`, body: message, status: "approved", action: null, source: "notification", createdAt: new Date().toISOString() });
    return { recipients, message };
  } },
  createTask: { adminOnly: true, execute: ({ state, payload }) => {
    const title = string(payload.title, "任务标题");
    const stageId = typeof payload.stageId === "string" && payload.stageId.trim() ? payload.stageId.trim() : (state.stages[0]?.id ?? "general");
    const group = string(payload.group, "分组") as GroupId;
    if (!state.groups.some((item) => item.id === group)) throw new ActionError("分组不存在");
    const task = { id: randomUUID(), title, description: typeof payload.description === "string" ? payload.description : "", stageId, group, priority: taskPriority(payload.priority === undefined ? "normal" : payload.priority), status: "open" as const, dueDate: taskDueDate(payload.dueDate ?? null), capacity: taskCapacity(payload.capacity ?? 1), assigneeIds: [] };
    const canvasNode = typeof payload.canvasNodeId === "string" ? state.canvasNodes.find((item) => item.id === payload.canvasNodeId) : undefined;
    if (typeof payload.canvasNodeId === "string" && !canvasNode) throw new ActionError("画布节点不存在", 404);
    state.tasks.unshift(task);
    if (canvasNode) {
      const node = canvasNode;
      node.data.linkedTaskIds = [...new Set([...(node.data.linkedTaskIds ?? (node.data.linkedTaskId ? [node.data.linkedTaskId] : [])), task.id])];
      if (node.data.status === "pending_review" || node.data.status === "done") node.data.status = "active";
    }
    return task;
  } },
  updateTask: { adminOnly: true, execute: ({ state, payload }) => {
    const task = state.tasks.find((item) => item.id === payload.taskId);
    if (!task) throw new ActionError("任务不存在", 404);
    const title = payload.title === undefined ? task.title : string(payload.title, "任务标题");
    const description = payload.description === undefined ? task.description : typeof payload.description === "string" ? payload.description : null;
    if (description === null) throw new ActionError("任务说明无效");
    const group = payload.group === undefined ? task.group : string(payload.group, "分组") as GroupId;
    if (!state.groups.some((item) => item.id === group)) throw new ActionError("分组不存在");
    const dueDate = payload.dueDate === undefined ? task.dueDate : taskDueDate(payload.dueDate);
    const capacity = payload.capacity === undefined ? task.capacity : taskCapacity(payload.capacity);
    if (capacity < task.assigneeIds.length) throw new ActionError("所需人数不能少于现有认领人数");
    const priority = payload.priority === undefined ? task.priority : taskPriority(payload.priority);
    const canvasNode = payload.canvasNodeId === undefined || payload.canvasNodeId === "" || payload.canvasNodeId === null ? null : state.canvasNodes.find((node) => node.id === payload.canvasNodeId);
    if (payload.canvasNodeId !== undefined && payload.canvasNodeId !== "" && payload.canvasNodeId !== null && !canvasNode) throw new ActionError("画布节点不存在", 404);
    task.title = title; task.description = description; task.group = group; task.dueDate = dueDate; task.capacity = capacity; task.priority = priority;
    if (payload.canvasNodeId !== undefined) {
      for (const node of state.canvasNodes) {
        const ids = node.data.linkedTaskIds ?? (node.data.linkedTaskId ? [node.data.linkedTaskId] : []);
        if (ids.includes(task.id)) {
          node.data.linkedTaskIds = ids.filter((id) => id !== task.id);
          refreshNodeStatus(state, node);
        }
      }
      if (canvasNode) {
        const ids = canvasNode.data.linkedTaskIds ?? (canvasNode.data.linkedTaskId ? [canvasNode.data.linkedTaskId] : []);
        canvasNode.data.linkedTaskIds = [...new Set([...ids, task.id])];
        refreshNodeStatus(state, canvasNode);
      }
    }
    return task;
  } },
  deleteTask: { adminOnly: true, execute: ({ state, payload }) => {
    const task = state.tasks.find((item) => item.id === payload.taskId);
    if (!task) throw new ActionError("任务不存在", 404);
    state.tasks = state.tasks.filter((item) => item.id !== task.id);
    for (const node of state.canvasNodes) {
      const ids = node.data.linkedTaskIds ?? (node.data.linkedTaskId ? [node.data.linkedTaskId] : []);
      if (!ids.includes(task.id)) continue;
      node.data.linkedTaskIds = ids.filter((id) => id !== task.id);
      refreshNodeStatus(state, node);
    }
    return { taskId: task.id };
  } },
  claimTask: { execute: ({ state, actor, payload }) => {
    const task = state.tasks.find((item) => item.id === payload.taskId);
    if (!task) throw new ActionError("任务不存在", 404);
    groupAccess(actor, task.group);
    if (task.status === "done") throw new ActionError("任务已完成");
    const existing = task.assigneeIds.includes(actor.id);
    if (!existing && task.assigneeIds.length >= task.capacity) throw new ActionError("认领人数已满", 409);
    task.assigneeIds = existing ? task.assigneeIds.filter((id) => id !== actor.id) : [...task.assigneeIds, actor.id];
    return { taskId: task.id, claimed: !existing, assigneeIds: task.assigneeIds };
  } },
  toggleTaskStatus: { execute: ({ state, actor, payload }) => {
    const task = state.tasks.find((item) => item.id === payload.taskId);
    if (!task) throw new ActionError("任务不存在", 404);
    if (actor.role !== "admin" && !task.assigneeIds.includes(actor.id)) throw new ActionError("仅认领人或管理员可修改任务状态", 403);
    const status = payload.status === undefined ? (task.status === "done" ? "open" : "done") : payload.status;
    if (status !== "open" && status !== "done") throw new ActionError("任务状态无效");
    task.status = status;
    for (const node of state.canvasNodes) {
      const taskIds = node.data.linkedTaskIds ?? (node.data.linkedTaskId ? [node.data.linkedTaskId] : []);
      if (!taskIds.includes(task.id)) continue;
      const allDone = taskIds.length > 0 && taskIds.every((id) => state.tasks.find((item) => item.id === id)?.status === "done");
      if (allDone && node.data.status !== "done") {
        if (node.data.status !== "pending_review") {
          state.notifications.unshift({ id: randomUUID(), title: `待审核里程碑：${node.data.title}`, body: "关联子任务已全部完成，请管理员检查并确认里程碑。", targetGroup: "all", senderId: actor.id, category: "system", linkedType: "canvas", linkedId: node.id, readBy: [], createdAt: new Date().toISOString() });
        }
        node.data.status = "pending_review";
      }
      else if (!allDone && node.data.status === "pending_review") node.data.status = "active";
    }
    return { taskId: task.id, status: task.status };
  } },
  updateTaskDetails: { execute: ({ state, actor, payload }) => {
    const task = state.tasks.find((item) => item.id === payload.taskId);
    if (!task) throw new ActionError("任务不存在", 404);
    groupAccess(actor, task.group);
    if (payload.addProgress !== undefined) {
      const entry = payload.addProgress as Record<string, unknown>;
      if (!entry || !["progress", "issue", "completed"].includes(String(entry.status))) throw new ActionError("进度状态无效");
      const text = string(entry.text, "进度说明");
      task.progressLog = [...(task.progressLog ?? []), { id: randomUUID(), authorId: actor.id, status: entry.status as "progress" | "issue" | "completed", text, createdAt: new Date().toISOString() }];
    }
    if (payload.linkedDocIds !== undefined) {
      if (!Array.isArray(payload.linkedDocIds) || payload.linkedDocIds.some((id) => typeof id !== "string" || !state.docs.some((doc) => doc.id === id))) throw new ActionError("关联文档无效");
      task.linkedDocIds = [...new Set(payload.linkedDocIds as string[])];
    }
    if (payload.linkedFileIds !== undefined) {
      if (!Array.isArray(payload.linkedFileIds) || payload.linkedFileIds.some((id) => typeof id !== "string" || !state.files.some((file) => file.id === id))) throw new ActionError("关联文件无效");
      task.linkedFileIds = [...new Set(payload.linkedFileIds as string[])];
    }
    return task;
  } },
  reviewCanvasNode: { adminOnly: true, execute: ({ state, actor, payload }) => {
    const node = state.canvasNodes.find((item) => item.id === payload.nodeId);
    if (!node) throw new ActionError("画布节点不存在", 404);
    if (node.data.status !== "pending_review") throw new ActionError("节点当前不在待审核状态", 409);
    if (payload.decision !== "approve" && payload.decision !== "reject") throw new ActionError("审核决定无效");
    node.data.status = payload.decision === "approve" ? "done" : "active";
    node.data.progressLog = [...(node.data.progressLog ?? []), { id: randomUUID(), authorId: actor.id, status: payload.decision === "approve" ? "completed" : "issue", text: payload.decision === "approve" ? "审核通过" : "打回继续完善", createdAt: new Date().toISOString() }];
    for (const notification of state.notifications) {
      if (notification.category === "system" && notification.linkedType === "canvas" && notification.linkedId === node.id && !notification.readBy.includes(actor.id)) notification.readBy.push(actor.id);
    }
    return node;
  } },
  writeLabLog: { execute: ({ state, actor, payload }) => {
    const title = string(payload.title, "记录标题");
    const plainText = string(payload.plainText, "记录内容");
    const stageId = typeof payload.stageId === "string" && payload.stageId.trim() ? payload.stageId.trim() : (state.stages[0]?.id ?? "general");
    const group = string(payload.group, "分组") as GroupId;
    groupAccess(actor, group);
    const status: "success" | "warning" | "failed" = payload.status === "warning" || payload.status === "failed" ? payload.status : "success";
    const log = { id: randomUUID(), title, content: payload.content ?? [{ type: "paragraph", content: [{ type: "text", text: plainText, styles: {} }] }], plainText, status, stageId, group, authorId: actor.id, createdAt: new Date().toISOString(), linkedFileIds: linkedFileIds(state, payload.linkedFileIds ?? []) };
    state.logs.unshift(log);
    if (status !== "success") state.messages.unshift({ id: randomUUID(), kind: "approval", title: status === "failed" ? "建议复核失败记录" : "发现需要复核的记录", body: `${title}：${plainText.slice(0, 110)}。建议明日复核并记录结果。`, status: "pending", action: { type: "createTask", payload: { title: status === "failed" ? `重做：${title}` : `复核：${title}`, description: `来自项目记录 ${log.id}`, stageId, group, dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10) } }, source: log.id, createdAt: new Date().toISOString() });
    return log;
  } },
  updateLabLog: { execute: ({ state, actor, payload }) => {
    const log = state.logs.find((item) => item.id === payload.logId);
    if (!log) throw new ActionError("记录不存在", 404);
    if (actor.role !== "admin" && log.authorId !== actor.id) throw new ActionError("仅作者或管理员可编辑项目记录", 403);
    const title = payload.title === undefined ? log.title : string(payload.title, "记录标题");
    const plainText = payload.plainText === undefined ? log.plainText : string(payload.plainText, "记录内容");
    const status = payload.status === undefined ? log.status : payload.status;
    if (status !== "success" && status !== "warning" && status !== "failed") throw new ActionError("记录标注无效");
    log.title = title; log.plainText = plainText; log.status = status;
    if (payload.linkedFileIds !== undefined) log.linkedFileIds = linkedFileIds(state, payload.linkedFileIds);
    log.content = [{ type: "paragraph", content: [{ type: "text", text: plainText, styles: {} }] }];
    return log;
  } },
  toggleGroupFeature: { adminOnly: true, execute: ({ state, payload }) => {
    const group = state.groups.find((item) => item.id === payload.group);
    if (!group) throw new ActionError("分组不存在", 404);
    group.enabled = typeof payload.enabled === "boolean" ? payload.enabled : !group.enabled;
    return group;
  } },
  setMuseStatus: { execute: ({ state, actor, payload }) => {
    const message = state.messages.find((item) => item.id === payload.messageId);
    if (!message) throw new ActionError("卡片不存在", 404);
    const status = payload.status;
    if (status !== "ignored" && status !== "approved" && status !== "undone") throw new ActionError("状态无效");
    if (status === "approved") {
      if (actor.role !== "admin") throw new ActionError("仅管理员可发布任务", 403);
      if (message.status !== "pending" || message.action?.type !== "createTask") throw new ActionError("卡片无法审批", 409);
      const task = actionsRegistry.createTask.execute({ state, actor, payload: message.action.payload });
      message.status = "approved";
      message.action = { ...message.action, payload: { ...message.action.payload, createdTaskId: (task as { id: string }).id } };
      return task;
    }
    if (status === "undone") {
      if (actor.role !== "admin" || message.status !== "approved") throw new ActionError("无法撤销", 403);
      const taskId = message.action?.payload.createdTaskId;
      state.tasks = state.tasks.filter((item) => item.id !== taskId);
    }
    message.status = status;
    return message;
  } },
};

export async function runAction(name: ActionName, payload: Payload, actorId: string | null) {
  const definition = actionsRegistry[name];
  if (!definition) throw new ActionError("未知原子能力", 404);
  const result = await mutateState((state) => {
    const actor = state.users.find((item) => item.id === actorId);
    if (!actor || actor.active === false) throw new ActionError("请先登录", 401);
    try {
      if (definition.adminOnly && actor.role !== "admin") throw new ActionError("仅管理员可执行", 403);
      if (actor.group && !state.groups.find((item) => item.id === actor.group)?.enabled) throw new ActionError("当前分组功能已关闭", 403);
      const output = definition.execute({ state, actor, payload });
      state.audits.unshift({ id: randomUUID(), actorId, action: name, detail: payload, allowed: true, createdAt: new Date().toISOString() });
      return output;
    } catch (error) {
      state.audits.unshift({ id: randomUUID(), actorId, action: name, detail: { payload, reason: error instanceof Error ? error.message : "unknown" }, allowed: false, createdAt: new Date().toISOString() });
      return { error: error instanceof ActionError ? error : new ActionError("操作失败", 500) };
    }
  });
  publishChange();
  if (result && typeof result === "object" && "error" in result) throw result.error;
  return result;
}

