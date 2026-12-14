import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { publishChange } from "@/lib/events";
import { mutateState } from "@/lib/store";
import type { PersonalPlanItem, State } from "@/lib/types";
import { actorFromRequest, apiFailure, ApiError, requiredString } from "@/lib/workspace-api";

function horizon(value: unknown): PersonalPlanItem["horizon"] {
  if (value !== "today" && value !== "week" && value !== "later") throw new ApiError("计划时段无效");
  return value;
}

function note(value: unknown): string | undefined {
  if (value === null || value === "") return undefined;
  if (typeof value !== "string") throw new ApiError("备注必须是文本");
  return value.trim().slice(0, 2000) || undefined;
}

function link(state: State, type: unknown, id: unknown): Pick<PersonalPlanItem, "linkedType" | "linkedId"> {
  if ((type === undefined || type === null || type === "") && (id === undefined || id === null || id === "")) return {};
  if (typeof id !== "string" || !id.trim()) throw new ApiError("关联对象无效");
  const linkedId = id.trim();
  const exists = type === "task" ? state.tasks.some((item) => item.id === linkedId)
    : type === "doc" ? state.docs.some((item) => item.id === linkedId)
    : type === "file" ? state.files.some((item) => item.id === linkedId)
    : type === "canvas" ? state.canvasNodes.some((item) => item.id === linkedId)
    : type === "calendar" ? state.calendarEvents.some((item) => item.id === linkedId) : false;
  if (!exists) throw new ApiError("关联对象不存在");
  return { linkedType: type as PersonalPlanItem["linkedType"], linkedId };
}

export async function POST(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const body = await request.json() as Partial<PersonalPlanItem>;
    const item = await mutateState((state) => {
      const plan: PersonalPlanItem = { id: randomUUID(), userId: actor.id, title: requiredString(body.title, "title"), horizon: horizon(body.horizon ?? "today"), done: false, createdAt: new Date().toISOString(), ...link(state, body.linkedType, body.linkedId) };
      if (body.note !== undefined) plan.note = note(body.note);
      state.personalPlans ??= [];
      state.personalPlans.unshift(plan);
      return plan;
    });
    publishChange();
    return NextResponse.json({ item }, { status: 201 });
  } catch (error) { return apiFailure(error); }
}

export async function PATCH(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const body = await request.json() as Partial<PersonalPlanItem>;
    const id = requiredString(body.id, "id");
    const item = await mutateState((state) => {
      const current = state.personalPlans?.find((entry) => entry.id === id);
      if (!current) throw new ApiError("计划不存在", 404);
      if (current.userId !== actor.id) throw new ApiError("无权修改此计划", 403);
      if (body.title !== undefined) current.title = requiredString(body.title, "title");
      if (body.horizon !== undefined) current.horizon = horizon(body.horizon);
      if (body.done !== undefined) {
        if (typeof body.done !== "boolean") throw new ApiError("完成状态无效");
        current.done = body.done;
      }
      if (body.note !== undefined) current.note = note(body.note);
      if (body.linkedType !== undefined || body.linkedId !== undefined) {
        const linked: Pick<PersonalPlanItem, "linkedType" | "linkedId"> = String(body.linkedType) === "" || body.linkedId === "" ? {} : link(state, body.linkedType ?? current.linkedType, body.linkedId ?? current.linkedId);
        current.linkedType = linked.linkedType;
        current.linkedId = linked.linkedId;
      }
      return current;
    });
    publishChange();
    return NextResponse.json({ item });
  } catch (error) { return apiFailure(error); }
}

export async function DELETE(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const id = requiredString((await request.json() as { id?: string }).id, "id");
    await mutateState((state) => {
      const current = state.personalPlans?.find((entry) => entry.id === id);
      if (!current) throw new ApiError("计划不存在", 404);
      if (current.userId !== actor.id) throw new ApiError("无权删除此计划", 403);
      state.personalPlans = state.personalPlans?.filter((entry) => entry.id !== id);
    });
    publishChange();
    return NextResponse.json({ ok: true });
  } catch (error) { return apiFailure(error); }
}
