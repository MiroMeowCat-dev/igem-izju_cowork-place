import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { publishChange } from "@/lib/events";
import { identityFromRequest } from "@/lib/identity";
import { callIrisText } from "@/lib/server-ai/client";
import { getState, mutateState } from "@/lib/store";
import type { GroupId } from "@/lib/types";

export async function POST(request: NextRequest) {
  const actorId = await identityFromRequest(request);
  if (!actorId) return NextResponse.json({ error: "请先登录" }, { status: 401 });

  const snapshot = await getState();
  const actor = snapshot.users.find((user) => user.id === actorId);
  if (!actor || actor.active === false) {
    return NextResponse.json({ error: "身份无效" }, { status: 401 });
  }

  const anomaly = snapshot.logs.find(
    (log) => log.status !== "success" && (actor.role === "admin" || actor.group === log.group),
  );
  const pendingReviewNode = actor.role === "admin"
    ? snapshot.canvasNodes.find((n) => n.data.status === "pending_review")
    : undefined;
  const urgentTask = snapshot.tasks.find(
    (t) => t.status === "open" && t.assigneeIds.length === 0 && (actor.role === "admin" || t.group === actor.group),
  );

  const fallbackBody = anomaly
    ? `检测到「${anomaly.title}」实验状态异常（${anomaly.plainText.slice(0, 80)}）。建议尽快复核原始记录、补设对照并安排明日复检。`
    : pendingReviewNode
      ? `里程碑「${pendingReviewNode.data.title}」已满足审核条件，建议核对子任务与进度说明后归档。`
      : urgentTask
        ? `任务「${urgentTask.title}」尚无人认领，建议向对应小组发出协同提醒。`
        : "近期团队记录整体正常。建议核对本周任务 DDL、确认实验对照与文档归档完整性。";

  const aiResult = await callIrisText({
    userId: actor.id,
    system: "你是 iGEM-iZJU 平台的 Iris 巡检引擎。只根据提供的真实数据，用 1~2 句简体中文给出具体、可执行的下一步建议，严禁编造数据。",
    prompt: JSON.stringify({
      anomalyLog: anomaly ? { title: anomaly.title, status: anomaly.status, text: anomaly.plainText.slice(0, 240) } : null,
      pendingReviewNode: pendingReviewNode ? { title: pendingReviewNode.data.title, group: pendingReviewNode.data.group } : null,
      unclaimedTask: urgentTask ? { title: urgentTask.title, dueDate: urgentTask.dueDate, group: urgentTask.group } : null,
    }),
    fallback: fallbackBody,
    maxOutputTokens: 160,
  });

  try {
    const message = await mutateState((state) => {
      const group = (anomaly?.group ?? urgentTask?.group ?? actor.group ?? "wetlab") as GroupId;
      const stageId = anomaly?.stageId ?? urgentTask?.stageId ?? "transform";
      const title = anomaly ? `复核：${anomaly.title}` : urgentTask ? `推进：${urgentTask.title}` : "执行今日实验巡检";
      const item = {
        id: randomUUID(),
        kind: "approval",
        title: anomaly ? "Iris 异常巡检 · 待确认" : "Iris 主动巡检 · 待确认",
        body: aiResult.text,
        status: "pending" as const,
        action: {
          type: "createTask",
          payload: {
            title,
            description: anomaly ? `来源异常日志：${anomaly.id}` : "来自 Iris 主动巡检",
            stageId,
            group,
            dueDate: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
          },
        },
        source: anomaly?.id ?? "iris-manual",
        createdAt: new Date().toISOString(),
      };
      state.messages.unshift(item);
      state.audits.unshift({
        id: randomUUID(),
        actorId,
        action: "iris:trigger",
        detail: { source: item.source, ai: aiResult.source === "ai" },
        allowed: true,
        createdAt: new Date().toISOString(),
      });
      return item;
    });
    publishChange();
    return NextResponse.json({ ok: true, result: message, mode: aiResult.source === "ai" ? "ai" : "structured-fallback" });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "巡检失败" }, { status: 400 });
  }
}
