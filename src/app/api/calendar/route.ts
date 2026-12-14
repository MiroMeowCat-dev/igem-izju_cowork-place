import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { publishChange } from "@/lib/events";
import { mutateState } from "@/lib/store";
import type { CalendarEvent } from "@/lib/types";
import { actorFromRequest, apiFailure, ApiError, groupId, requiredString } from "@/lib/workspace-api";

function validDate(value: unknown, field: string) {
  const date = requiredString(value, field);
  if (Number.isNaN(Date.parse(date))) throw new ApiError(`${field} 日期无效`);
  return date;
}

function eventKind(value: unknown): CalendarEvent["kind"] {
  if (value !== "meeting" && value !== "experiment" && value !== "ddl" && value !== "arrangement") throw new ApiError("日程类型无效");
  return value;
}

export async function POST(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const body = await request.json() as Partial<CalendarEvent>;
    const event: CalendarEvent = { id: randomUUID(), title: requiredString(body.title, "title"), start: validDate(body.start, "start"), kind: eventKind(body.kind), group: groupId(body.group), createdBy: actor.id };
    if (body.end) event.end = validDate(body.end, "end");
    if (typeof body.allDay === "boolean") event.allDay = body.allDay;
    if (typeof body.description === "string") event.description = body.description;
    if (body.linkedDocId) event.linkedDocId = requiredString(body.linkedDocId, "linkedDocId");
    if (body.linkedFileId) event.linkedFileId = requiredString(body.linkedFileId, "linkedFileId");
    if (event.end && Date.parse(event.end) < Date.parse(event.start)) throw new ApiError("结束时间早于开始时间");
    await mutateState((state) => {
      if (body.sourcePlanId) {
        const plan=state.personalPlans?.find(p=>p.id===body.sourcePlanId && p.userId===actor.id);
        if(!plan) throw new ApiError("个人计划不存在");
        if(state.calendarEvents.some(e=>e.sourcePlanId===plan.id))throw new ApiError("此计划已加入共享日历");
        event.sourcePlanId=plan.id;
        event.kind="arrangement";
      }
      state.calendarEvents.push(event);
    });
    publishChange();
    return NextResponse.json({ event }, { status: 201 });
  } catch (error) { return apiFailure(error); }
}

export async function PUT(request: NextRequest) {
  try {
    await actorFromRequest(request);
    const body = await request.json() as Partial<CalendarEvent>;
    const id = requiredString(body.id, "id");
    const event = await mutateState((state) => {
      const current = state.calendarEvents.find((item) => item.id === id);
      if (!current) throw new ApiError("日程不存在", 404);
      if (body.title !== undefined) current.title = requiredString(body.title, "title");
      if (body.start !== undefined) current.start = validDate(body.start, "start");
      if (body.end !== undefined) current.end = body.end ? validDate(body.end, "end") : undefined;
      if (body.kind !== undefined) current.kind = eventKind(body.kind);
      if (body.group !== undefined) current.group = groupId(body.group);
      if (body.allDay !== undefined) current.allDay = Boolean(body.allDay);
      if (body.description !== undefined) current.description = body.description;
      if (body.linkedDocId !== undefined) current.linkedDocId = body.linkedDocId || undefined;
      if (body.linkedFileId !== undefined) current.linkedFileId = body.linkedFileId || undefined;
      if (current.end && Date.parse(current.end) < Date.parse(current.start)) throw new ApiError("结束时间早于开始时间");
      return current;
    });
    publishChange();
    return NextResponse.json({ event });
  } catch (error) { return apiFailure(error); }
}

export async function DELETE(request: NextRequest) {
  try {
    await actorFromRequest(request);
    const id = requiredString((await request.json() as { id?: string }).id, "id");
    await mutateState((state) => {
      if (!state.calendarEvents.some((event) => event.id === id)) throw new ApiError("日程不存在", 404);
      state.calendarEvents = state.calendarEvents.filter((event) => event.id !== id);
    });
    publishChange();
    return NextResponse.json({ ok: true });
  } catch (error) { return apiFailure(error); }
}

