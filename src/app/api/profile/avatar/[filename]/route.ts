import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest } from "next/server";
import { actorFromRequest } from "@/lib/workspace-api";

const types: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

export async function GET(request: NextRequest, context: { params: Promise<{ filename: string }> }) {
  try { await actorFromRequest(request); } catch { return new Response(null, { status: 401 }); }
  const { filename } = await context.params;
  if (!/^[0-9a-f-]{36}\.(png|jpg|webp|gif)$/.test(filename)) return new Response(null, { status: 404 });
  try {
    const bytes = await readFile(path.join(process.cwd(), "uploads", "avatars", filename));
    return new Response(bytes, { headers: { "Content-Type": types[filename.split(".").pop()!], "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
  } catch { return new Response(null, { status: 404 }); }
}
