import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { publishChange } from "@/lib/events";
import { mutateState } from "@/lib/store";
import { actorFromRequest, apiFailure, ApiError, groupId, requiredString, stringArray } from "@/lib/workspace-api";
import type { SharedDoc } from "@/lib/types";

export async function POST(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const body = await request.json() as Partial<SharedDoc>;
    const doc: SharedDoc = { id: randomUUID(), title: requiredString(body.title, "title"), folder: typeof body.folder === "string" ? body.folder : "默认", group: groupId(body.group), content: body.content ?? "", plainText: typeof body.plainText === "string" ? body.plainText : "", linkedFileIds: stringArray(body.linkedFileIds ?? [], "linkedFileIds"), authorId: actor.id, updatedAt: new Date().toISOString() };
    await mutateState((state) => {
      if (doc.linkedFileIds.some((id) => !state.files.some((file) => file.id === id))) throw new ApiError("关联文件不存在");
      state.docs.push(doc);
    });
    publishChange();
    return NextResponse.json({ doc }, { status: 201 });
  } catch (error) { return apiFailure(error); }
}

export async function PUT(request: NextRequest) {
  try {
    await actorFromRequest(request);
    const body = await request.json() as Partial<SharedDoc>;
    const id = requiredString(body.id, "id");
    const doc = await mutateState((state) => {
      const current = state.docs.find((item) => item.id === id);
      if (!current) throw new ApiError("文档不存在", 404);
      if (body.title !== undefined) current.title = requiredString(body.title, "title");
      if (body.folder !== undefined) current.folder = requiredString(body.folder, "folder");
      if (body.group !== undefined) current.group = groupId(body.group);
      if (body.content !== undefined) current.content = body.content;
      if (body.plainText !== undefined) {
        if (typeof body.plainText !== "string") throw new ApiError("plainText 必须是字符串");
        current.plainText = body.plainText;
      }
      if (body.linkedFileIds !== undefined) current.linkedFileIds = stringArray(body.linkedFileIds, "linkedFileIds");
      if (current.linkedFileIds.some((linkedId) => !state.files.some((file) => file.id === linkedId))) throw new ApiError("关联文件不存在");
      current.updatedAt = new Date().toISOString();
      return current;
    });
    publishChange();
    return NextResponse.json({ doc });
  } catch (error) { return apiFailure(error); }
}

export async function DELETE(request: NextRequest) {
  try {
    await actorFromRequest(request);
    const id = requiredString((await request.json() as { id?: string }).id, "id");
    await mutateState((state) => {
      if (!state.docs.some((doc) => doc.id === id)) throw new ApiError("文档不存在", 404);
      state.docs = state.docs.filter((doc) => doc.id !== id);
      for (const node of state.canvasNodes) node.data.linkedDocIds = node.data.linkedDocIds.filter((linkedId) => linkedId !== id);
      for (const event of state.calendarEvents) if (event.linkedDocId === id) delete event.linkedDocId;
    });
    publishChange();
    return NextResponse.json({ ok: true });
  } catch (error) { return apiFailure(error); }
}
