import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { publishChange } from "@/lib/events";
import { mutateState } from "@/lib/store";
import type { TeamNotification } from "@/lib/types";
import { actorFromRequest, apiFailure, ApiError, groupId, isDivisionId, requiredString } from "@/lib/workspace-api";

const categories = ["announcement", "meeting", "recruit", "urgent", "system"];

export async function POST(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const body = await request.json() as Partial<TeamNotification>;
    const targetGroup = body.targetGroup === "all" ? "all" : isDivisionId(body.targetGroup) ? body.targetGroup : groupId(body.targetGroup);
    const category = body.category ?? "announcement";
    if (!categories.includes(category) || category === "system") throw new ApiError("通知类型无效");
    const notification: TeamNotification = { id: randomUUID(), title: requiredString(body.title, "title"), body: requiredString(body.body, "body"), targetGroup, senderId: actor.id, category, responses: {}, readBy: [], createdAt: new Date().toISOString() };
    if (body.linkedType !== undefined) {
      if (!["file", "doc", "canvas", "task", "calendar"].includes(body.linkedType)) throw new ApiError("关联类型无效");
      notification.linkedType = body.linkedType;
      notification.linkedId = requiredString(body.linkedId, "linkedId");
    }
    await mutateState((state) => { state.notifications.unshift(notification); });
    publishChange();
    return NextResponse.json({ notification }, { status: 201 });
  } catch (error) { return apiFailure(error); }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const body = await request.json() as { id?: string; markAllRead?: boolean; response?: string };
    const notification = await mutateState((state) => {
      const actorDivision = state.groups.find((group) => group.id === actor.group)?.division;
      if (body.markAllRead === true) {
        let marked = 0;
        for (const item of state.notifications) {
          const visible = item.targetGroup === "all" || item.targetGroup === actor.group || item.targetGroup === actorDivision || actor.role === "admin";
          if (visible && !item.readBy.includes(actor.id)) { item.readBy.push(actor.id); marked++; }
        }
        return { marked };
      }
      const id = requiredString(body.id, "id");
      const current = state.notifications.find((item) => item.id === id);
      if (!current) throw new ApiError("通知不存在", 404);
      if (current.targetGroup !== "all" && current.targetGroup !== actor.group && current.targetGroup !== actorDivision && actor.role !== "admin") throw new ApiError("无权读取此通知", 403);
      if (body.response !== undefined) {
        if (current.category === "system") throw new ApiError("系统通知无需回执");
        const response = requiredString(body.response, "response");
        const choices = current.category === "meeting" ? ["参加", "请假"] : current.category === "recruit" ? ["已报名", "这次没空"] : ["已知晓"];
        if (!choices.includes(response)) throw new ApiError("回执选项无效");
        current.responses = { ...current.responses, [actor.id]: response };
      }
      if (!current.readBy.includes(actor.id)) current.readBy.push(actor.id);
      return current;
    });
    publishChange();
    return NextResponse.json({ notification });
  } catch (error) { return apiFailure(error); }
}
