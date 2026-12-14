import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { publishChange } from "@/lib/events";
import { callIrisText } from "@/lib/server-ai/client";
import { getState, mutateState } from "@/lib/store";
import type { PersonalPlanItem, State, User } from "@/lib/types";
import { actorFromRequest, apiFailure, ApiError, requiredString } from "@/lib/workspace-api";

type Suggestion = Pick<PersonalPlanItem, "title" | "horizon" | "note" | "linkedType" | "linkedId">;

function relevant(state: State, actor: User) {
  const division = state.groups.find((group) => group.id === actor.group)?.division;
  const notifications = state.notifications.filter((item) => item.targetGroup === "all" || item.targetGroup === actor.group || item.targetGroup === division || actor.role === "admin");
  const now = Date.now();
  const sevenDays = now + 7 * 86400000;
  const dueEvents = state.calendarEvents.filter((item) => item.kind === "ddl" && Date.parse(item.start) >= now && Date.parse(item.start) <= sevenDays && (actor.role === "admin" || item.group === actor.group || item.createdBy === actor.id));
  return {
    assigned: state.tasks.filter((item) => item.assigneeIds.includes(actor.id) && item.status === "open"),
    available: state.tasks.filter((item) => item.group === actor.group && item.status === "open" && item.priority === "high" && item.assigneeIds.length < item.capacity && !item.assigneeIds.includes(actor.id)),
    due: state.tasks.filter((item) => item.dueDate && item.status === "open" && (item.assigneeIds.includes(actor.id) || item.group === actor.group) && Date.parse(`${item.dueDate}T23:59:59Z`) >= now && Date.parse(`${item.dueDate}T00:00:00Z`) <= sevenDays),
    dueEvents,
    unread: notifications.filter((item) => !item.readBy.includes(actor.id)),
    responsePending: notifications.filter((item) => item.category !== "system" && !item.responses?.[actor.id]),
    review: actor.role === "admin" ? state.canvasNodes.filter((item) => item.data.status === "pending_review") : [],
  };
}

async function wording(userId: string, scene: string, prompt: string, fallback: string): Promise<{ text: string; source: "ai" | "structured-fallback" }> {
  const res = await callIrisText({
    userId,
    scene,
    system: "你是 iGEM-iZJU 平台的 Iris 个人助手，严格基于提供的真实数据用简体中文简洁整理，绝不编造任务或日期。",
    prompt,
    fallback,
    maxOutputTokens: 550,
  });
  return { text: res.text, source: res.source === "ai" ? "ai" : "structured-fallback" };
}

export async function POST(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const body = await request.json() as { mode?: string; command?: string };
    const state = await getState();
    const info = relevant(state, actor);
    if (body.mode === "plan_today") {
      const suggestions: Suggestion[] = [
        ...info.assigned.sort((left, right) => Number(right.priority === "high") - Number(left.priority === "high")).slice(0, 2).map((task) => ({ title: task.title, horizon: "today" as const, note: task.dueDate ? `任务截止：${task.dueDate}` : "来自我已认领的团队任务", linkedType: "task" as const, linkedId: task.id })),
        ...info.available.slice(0, 1).map((task) => ({ title: `认领并推进：${task.title}`, horizon: "today" as const, note: "本组高优先级待认领任务", linkedType: "task" as const, linkedId: task.id })),
        ...info.review.slice(0, 1).map((node) => ({ title: `审核里程碑：${node.data.title}`, horizon: "today" as const, linkedType: "canvas" as const, linkedId: node.id })),
        ...info.responsePending.slice(0, 1).map((item) => ({ title: `回复通知：${item.title}`, horizon: "today" as const, note: item.body, ...(item.linkedType && item.linkedId ? { linkedType: item.linkedType, linkedId: item.linkedId } : {}) })),
        ...info.dueEvents.slice(0, 1).map((item) => ({ title: `核对日程截止：${item.title}`, horizon: "today" as const, note: `日程日期：${item.start.slice(0, 10)}`, linkedType: "calendar" as const, linkedId: item.id })),
      ].slice(0, 3);
      if (suggestions.length < 2) suggestions.push({ title: "核对今日计划和未来七天截止事项", horizon: "today", note: "确认下一步负责人和时间" });
      if (suggestions.length < 2) suggestions.push({ title: "整理团队记录并明确下一步", horizon: "today", note: "从已参与的文档和任务中选择一项推进" });
      const fallback = [`${actor.name}的个人行动简报`, `已认领待办 ${info.assigned.length} 项；本组高优先级待认领 ${info.available.length} 项；未来 7 天任务截止 ${info.due.length} 项、日程截止 ${info.dueEvents.length} 项；未读通知 ${info.unread.length} 条；待回执 ${info.responsePending.length} 条${actor.role === "admin" ? `；待审核里程碑 ${info.review.length} 项` : ""}。`, info.due.length || info.dueEvents.length ? `近期截止：${[...info.due.map((item) => `${item.title}（${item.dueDate}）`), ...info.dueEvents.map((item) => `${item.title}（${item.start.slice(0, 10)}）`)].slice(0, 3).join("；")}。` : "目前没有未来七天的截止事项。", "建议从下方条目选取今日行动，并确认具体执行时间。"].join("\n");
      const result = await wording(actor.id, "personal_plan_today", `请用简体中文根据以下真实数据写一份简短、可执行的个人行动简报。不得编造任务或日期。\n${fallback}`, fallback);
      return NextResponse.json({ mode: body.mode, brief: result.text, suggestions, source: result.source });
    }
    if (body.mode === "weekly_summary") {
      const completed = state.tasks.filter((item) => item.status === "done" && item.assigneeIds.includes(actor.id));
      const progress = [...state.tasks.flatMap((item) => (item.progressLog ?? []).map((entry) => ({ ...entry, subject: item.title }))), ...state.canvasNodes.flatMap((item) => (item.data.progressLog ?? []).map((entry) => ({ ...entry, subject: item.data.title })))].filter((item) => item.authorId === actor.id).sort((left, right) => right.createdAt.localeCompare(left.createdAt)).slice(0, 8);
      const logs = state.logs.filter((item) => item.authorId === actor.id).slice(0, 5);
      const docs = state.docs.filter((item) => item.authorId === actor.id).slice(0, 5);
      const fallback = [`# ${actor.name} · 近期进展`, `## 已完成任务\n${completed.length ? completed.map((item) => `- ${item.title}`).join("\n") : "- 暂无已完成的已认领任务"}`, `## 任务与节点进展\n${progress.length ? progress.map((item) => `- ${item.subject}：${item.text}`).join("\n") : "- 暂无本人的任务与节点进展"}`, `## 项目记录与共享文档\n${[...logs.map((item) => `- 项目记录：${item.title}（${item.plainText.slice(0, 120)}）`), ...docs.map((item) => `- 共享文档：${item.title}`)].join("\n") || "- 暂无本人撰写的记录"}`, "## 下一步\n- 核对未完成任务与近期截止事项，明确下一步行动。"].join("\n\n");
      const result = await wording(actor.id, "personal_weekly_summary", `请据以下真实记录写简洁的中文个人进展总结，保留 Markdown 标题。不要推断完成了未记录的工作。\n${fallback}`, fallback);
      return NextResponse.json({ mode: body.mode, title: `${actor.name} · 近期进展`, summary: result.text, source: result.source });
    }
    if (body.mode === "command") {
      const command = requiredString(body.command, "command").slice(0, 500);
      const addMatch = command.match(/(?:把|将)?(.+?)(?:加到|加入|添加到|放进|记到)(?:我的)?(今日|今天|本周|以后|后续)?计划/);
      if (addMatch) {
        const title = addMatch[1].replace(/^(帮我|请)/, "").trim();
        if (!title) throw new ApiError("请说明要加入的计划内容");
        const item = await mutateState((current) => {
          const plan: PersonalPlanItem = { id: randomUUID(), userId: actor.id, title, horizon: addMatch[2] === "本周" ? "week" : addMatch[2] === "以后" || addMatch[2] === "后续" ? "later" : "today", done: false, createdAt: new Date().toISOString() };
          current.personalPlans ??= [];
          current.personalPlans.unshift(plan);
          return plan;
        });
        publishChange();
        return NextResponse.json({ mode: body.mode, message: `已加入${item.horizon === "today" ? "今日" : item.horizon === "week" ? "本周" : "后续"}计划：${item.title}`, item });
      }
      if (/总结|待处理|待办|安排|规划/.test(command)) return NextResponse.json({ mode: body.mode, message: `当前已认领待办 ${info.assigned.length} 项、待回执通知 ${info.responsePending.length} 条、未来 7 天截止 ${info.due.length} 项。可点击“智能生成今日计划建议”查看详细行动简报。`, suggestedMode: "plan_today" });
      return NextResponse.json({ mode: body.mode, message: "可以说“把做 PCR 加到今日计划”或“总结一下我待处理的事项”。" });
    }
    throw new ApiError("模式无效");
  } catch (error) { return apiFailure(error); }
}

