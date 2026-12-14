import { NextRequest, NextResponse } from "next/server";
import { getIrisProviderInfo } from "@/lib/server-ai/client";
import { executeIrisAction } from "@/lib/server-ai/executor";
import { buildProactiveCards, parseMessageToOptions } from "@/lib/server-ai/orchestrator";
import type { IrisActionKind } from "@/lib/server-ai/types";
import { getState } from "@/lib/store";
import { actorFromRequest, ApiError, apiFailure, requiredString } from "@/lib/workspace-api";

export async function GET(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const state = await getState();
    const cards = buildProactiveCards(state, actor);
    return NextResponse.json({
      assistantName: "Iris",
      provider: getIrisProviderInfo(state),
      cards,
    });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const body = (await request.json()) as Record<string, unknown>;
    const mode = requiredString(body.mode, "mode");

    if (mode === "parse") {
      const text = requiredString(body.text, "输入内容").slice(0, 1200);
      const state = await getState();
      const card = await parseMessageToOptions(state, actor, text);
      return NextResponse.json({ ok: true, card });
    }

    if (mode === "execute") {
      const kind = requiredString(body.kind, "动作类型") as IrisActionKind;
      const payload = (body.payload && typeof body.payload === "object" ? body.payload : {}) as Record<string, unknown>;
      const result = await executeIrisAction(actor, kind, payload);
      return NextResponse.json({ ok: true, ...result });
    }

    throw new ApiError(`无效 mode：${mode}`, 400);
  } catch (error) {
    return apiFailure(error);
  }
}
