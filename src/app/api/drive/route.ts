import { unlink } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { publishChange } from "@/lib/events";
import { getState, mutateState } from "@/lib/store";
import { actorFromRequest, apiFailure, ApiError, groupId, requiredString } from "@/lib/workspace-api";

export async function GET(request: NextRequest) {
  try {
    await actorFromRequest(request);
    const { searchParams } = request.nextUrl;
    const folder = searchParams.get("folder");
    const group = searchParams.get("group");
    if (group) groupId(group);
    const files = (await getState()).files.filter((file) => (!folder || file.folder === folder) && (!group || file.group === group));
    return NextResponse.json({ files });
  } catch (error) { return apiFailure(error); }
}

function normalizeFolderPath(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => segment.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").trim())
    .filter((segment) => segment && segment !== "." && segment !== "..")
    .join("/");
}

export async function POST(request: NextRequest) {
  try {
    await actorFromRequest(request);
    const body = (await request.json()) as { group?: unknown; path?: unknown };
    const group = groupId(body.group);
    const folderPath = normalizeFolderPath(body.path);
    if (!folderPath) throw new ApiError("文件夹名称不能为空");
    await mutateState((state) => {
      const list = state.driveFolders ?? [];
      if (!list.some((item) => item.group === group && item.path === folderPath)) {
        state.driveFolders = [...list, { group, path: folderPath }];
      }
    });
    publishChange();
    return NextResponse.json({ folder: { group, path: folderPath } }, { status: 201 });
  } catch (error) { return apiFailure(error); }
}

export async function PATCH(request: NextRequest) {
  try {
    await actorFromRequest(request);
    const body = (await request.json()) as { id?: string; folder?: string };
    const id = requiredString(body.id, "id");
    const folder = normalizeFolderPath(body.folder);
    const file = await mutateState((state) => {
      const current = state.files.find((item) => item.id === id);
      if (!current) throw new ApiError("文件不存在", 404);
      current.folder = folder;
      return current;
    });
    publishChange();
    return NextResponse.json({ file });
  } catch (error) { return apiFailure(error); }
}

export async function DELETE(request: NextRequest) {
  try {
    await actorFromRequest(request);
    const body = await request.json() as { id?: string; deleteFolder?: { group?: unknown; path?: unknown } };
    if (body.deleteFolder) {
      const group = groupId(body.deleteFolder.group);
      const folderPath = normalizeFolderPath(body.deleteFolder.path);
      if (!folderPath) throw new ApiError("文件夹路径不能为空");
      await mutateState((state) => {
        const exists = (state.driveFolders ?? []).some((item) => item.group === group && (item.path === folderPath || item.path.startsWith(`${folderPath}/`)));
        if (!exists) throw new ApiError("文件夹不存在", 404);
        if (state.files.some((file) => file.group === group && (file.folder === folderPath || file.folder.startsWith(`${folderPath}/`)))) throw new ApiError("文件夹非空，请先移走或删除文件", 400);
        state.driveFolders = (state.driveFolders ?? []).filter((item) => item.group !== group || (item.path !== folderPath && !item.path.startsWith(`${folderPath}/`)));
      });
      publishChange();
      return NextResponse.json({ ok: true });
    }
    const id = requiredString(body.id, "id");
    const file = await mutateState((state) => {
      const current = state.files.find((item) => item.id === id);
      if (!current) throw new ApiError("文件不存在", 404);
      state.files = state.files.filter((item) => item.id !== id);
      for (const doc of state.docs) doc.linkedFileIds = doc.linkedFileIds.filter((linkedId) => linkedId !== id);
      for (const node of state.canvasNodes) node.data.linkedFileIds = node.data.linkedFileIds.filter((linkedId) => linkedId !== id);
      for (const event of state.calendarEvents) if (event.linkedFileId === id) delete event.linkedFileId;
      return current;
    });
    if (path.basename(file.storedName) === file.storedName) await unlink(path.join(process.cwd(), "uploads", file.storedName)).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
    publishChange();
    return NextResponse.json({ ok: true });
  } catch (error) { return apiFailure(error); }
}
