import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { actorFromRequest, ApiError, apiFailure } from "@/lib/workspace-api";
import { mutateState } from "@/lib/store";

const formats: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

export async function POST(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || !file.type.startsWith("image/") || !formats[file.type]) throw new ApiError("请上传 PNG、JPEG、WebP 或 GIF 图片");
    if (file.size > 3 * 1024 * 1024 || file.size === 0) throw new ApiError("图片需小于 3MB");
    const name = `${randomUUID()}.${formats[file.type]}`;
    const folder = path.join(process.cwd(), "uploads", "avatars");
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, name), Buffer.from(await file.arrayBuffer()));
    const avatarUrl = `/api/profile/avatar/${name}`;
    await mutateState((state) => { const user = state.users.find((item) => item.id === actor.id); if (user) user.avatarUrl = avatarUrl; });
    return NextResponse.json({ avatarUrl });
  } catch (error) { return apiFailure(error); }
}
