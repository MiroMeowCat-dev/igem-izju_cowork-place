import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import { getState } from "@/lib/store";
import { actorFromRequest, apiFailure, ApiError } from "@/lib/workspace-api";

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    await actorFromRequest(request);
    const { id } = await context.params;
    const file = (await getState()).files.find((item) => item.id === id);
    if (!file) throw new ApiError("文件不存在", 404);
    if (path.basename(file.storedName) !== file.storedName) throw new ApiError("文件路径无效", 400);
    const filePath = path.join(process.cwd(), "uploads", file.storedName);
    try { await stat(filePath); } catch { throw new ApiError("文件内容不存在", 404); }
    const preview = file.mimeType === "application/pdf" || file.mimeType.startsWith("image/");
    const disposition = `${preview ? "inline" : "attachment"}; filename="download"; filename*=UTF-8''${encodeURIComponent(file.name)}`;
    return new NextResponse(Readable.toWeb(createReadStream(filePath)) as ReadableStream, { headers: { "Content-Type": file.mimeType, "Content-Disposition": disposition, "Content-Length": String(file.size), "Cache-Control": "private, no-store" } });
  } catch (error) { return apiFailure(error); }
}
