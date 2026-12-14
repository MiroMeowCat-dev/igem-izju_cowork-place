import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { publishChange } from "@/lib/events";
import {
  getIrisProviderInfo,
  maskApiKey,
  PROVIDER_DEFAULTS,
  testIrisConnection,
} from "@/lib/server-ai/client";
import { getState, mutateState } from "@/lib/store";
import type { ServerAiConfig } from "@/lib/types";
import { actorFromRequest, ApiError, apiFailure, requiredString } from "@/lib/workspace-api";

const VALID_PROVIDERS: ServerAiConfig["provider"][] = ["deepseek", "dashscope", "openai", "custom"];

function buildSafePayload(state: Awaited<ReturnType<typeof getState>>) {
  const saved = state.aiConfig;
  const runtime = getIrisProviderInfo(state);
  const today = new Date().toISOString().slice(0, 10);
  const usage = saved?.usage;
  const todayCalls = usage?.todayDate === today ? usage.todayCalls : 0;

  return {
    config: {
      provider: saved?.provider ?? (runtime.provider === "none" ? "deepseek" : runtime.provider),
      baseUrl: saved?.baseUrl ?? PROVIDER_DEFAULTS[saved?.provider ?? "deepseek"].baseUrl,
      model: saved?.model ?? PROVIDER_DEFAULTS[saved?.provider ?? "deepseek"].defaultModel,
      dailyLimit: runtime.dailyLimit,
      hasSavedApiKey: Boolean(saved?.apiKey),
      apiKeyPreview: saved?.apiKeyPreview ?? (saved?.apiKey ? maskApiKey(saved.apiKey) : ""),
    },
    runtime,
    presets: PROVIDER_DEFAULTS,
    usage: {
      todayDate: today,
      todayCalls,
      dailyLimit: runtime.dailyLimit,
      totalCalls: usage?.totalCalls ?? 0,
      totalPromptTokens: usage?.totalPromptTokens ?? 0,
      totalCompletionTokens: usage?.totalCompletionTokens ?? 0,
      recentLogs: (usage?.recentLogs ?? []).map((entry) => ({
        ...entry,
        userName: state.users.find((u) => u.id === entry.userId)?.name ?? entry.userId,
      })),
    },
  };
}

export async function GET(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    if (actor.role !== "admin") throw new ApiError("仅管理员可查看 AI 引擎配置与用量", 403);
    const state = await getState();
    return NextResponse.json(buildSafePayload(state));
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    if (actor.role !== "admin") throw new ApiError("仅管理员可修改 AI 引擎配置", 403);
    const body = (await request.json()) as Record<string, unknown>;
    const action = requiredString(body.action, "action");

    if (action === "test") {
      const testResult = await testIrisConnection(actor.id);
      const state = await getState();
      return NextResponse.json({ testResult, ...buildSafePayload(state) });
    }

    if (action === "resetUsage") {
      await mutateState((state) => {
        state.aiConfig ??= { provider: "deepseek", dailyLimit: 300 };
        state.aiConfig.usage = {
          todayDate: new Date().toISOString().slice(0, 10),
          todayCalls: 0,
          totalCalls: 0,
          totalPromptTokens: 0,
          totalCompletionTokens: 0,
          recentLogs: [],
        };
        state.audits.unshift({
          id: randomUUID(),
          actorId: actor.id,
          action: "admin:resetAiUsage",
          detail: {},
          allowed: true,
          createdAt: new Date().toISOString(),
        });
      });
      const state = await getState();
      return NextResponse.json({ ok: true, ...buildSafePayload(state) });
    }

    if (action === "save") {
      const provider = VALID_PROVIDERS.includes(body.provider as ServerAiConfig["provider"])
        ? (body.provider as ServerAiConfig["provider"])
        : "deepseek";
      const preset = PROVIDER_DEFAULTS[provider];
      const baseUrl = typeof body.baseUrl === "string" ? body.baseUrl.trim().slice(0, 200) : preset.baseUrl;
      const model = typeof body.model === "string" && body.model.trim() ? body.model.trim().slice(0, 100) : preset.defaultModel;
      const dailyLimit = Math.max(10, Math.min(10_000, Math.round(Number(body.dailyLimit) || 300)));
      const newApiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
      const clearApiKey = body.clearApiKey === true;

      await mutateState((state) => {
        const prev = state.aiConfig;
        const apiKey = clearApiKey ? undefined : (newApiKey || prev?.apiKey);
        state.aiConfig = {
          provider,
          baseUrl,
          model,
          dailyLimit,
          apiKey,
          apiKeyPreview: apiKey ? maskApiKey(apiKey) : undefined,
          usage: prev?.usage,
        };
        state.audits.unshift({
          id: randomUUID(),
          actorId: actor.id,
          action: "admin:updateAiConfig",
          detail: { provider, model, dailyLimit, keyUpdated: Boolean(newApiKey), keyCleared: clearApiKey },
          allowed: true,
          createdAt: new Date().toISOString(),
        });
      });
      publishChange();
      const state = await getState();
      return NextResponse.json({ ok: true, ...buildSafePayload(state) });
    }

    throw new ApiError(`未知动作：${action}`, 400);
  } catch (error) {
    return apiFailure(error);
  }
}
