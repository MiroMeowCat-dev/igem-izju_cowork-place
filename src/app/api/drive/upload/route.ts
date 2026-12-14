import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { publishChange } from "@/lib/events";
import { mutateState } from "@/lib/store";
import type { DriveFile } from "@/lib/types";
import { actorFromRequest, apiFailure, ApiError, groupId } from "@/lib/workspace-api";

export async function POST(request: NextRequest) {
  let target: string | undefined;
  try {
    const actor = await actorFromRequest(request);
    const form = await request.formData();
    const uploaded = form.get("file");
    if (!(uploaded instanceof File) || uploaded.size === 0) throw new ApiError("请选择文件");
    if (uploaded.size > 25 * 1024 * 1024) throw new ApiError("文件不得超过 25 MB", 413);
    const group = groupId(form.get("group"));
    const rawName = uploaded.name.replace(/\\/g, "/").split("/").pop() ?? "file";
    const name = rawName.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "_").trim().slice(0, 180) || "file";
    const extension = path.extname(name).replace(/[^.a-zA-Z0-9]/g, "").slice(0, 16);
    const storedName = `${randomUUID()}${extension}`;
    const directory = path.join(process.cwd(), "uploads");
    await mkdir(directory, { recursive: true });
    target = path.join(directory, storedName);
    await writeFile(target, Buffer.from(await uploaded.arrayBuffer()), { flag: "wx" });
    const rawFolder = typeof form.get("folder") === "string" ? String(form.get("folder")) : "";
    const cleanFolder = rawFolder.replace(/\\/g, "/").split("/").map((s) => s.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").trim()).filter((s) => s && s !== "." && s !== "..").join("/");
    const file: DriveFile = { id: randomUUID(), name, folder: cleanFolder, group, mimeType: uploaded.type || "application/octet-stream", size: uploaded.size, storedName, uploaderId: actor.id, createdAt: new Date().toISOString() };
    await mutateState((state) => { state.files.push(file); });
    publishChange();
    return NextResponse.json({ file }, { status: 201 });
  } catch (error) {
    if (target) await unlink(target).catch(() => undefined);
    return apiFailure(error);
  }
}
