import { NextRequest, NextResponse } from "next/server";
import { identityFromRequest } from "@/lib/identity";
import { ActionError, actionsRegistry, runAction, type ActionName } from "@/lib/actions-registry";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { action?: string; payload?: Record<string, unknown> };
    if (!body.action || !(body.action in actionsRegistry)) throw new ActionError("未知原子能力", 404);
    const result = await runAction(body.action as ActionName, body.payload ?? {}, await identityFromRequest(request));
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "请求失败" }, { status: error instanceof ActionError ? error.status : 400 });
  }
}
