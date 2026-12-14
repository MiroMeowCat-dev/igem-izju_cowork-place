import { randomUUID } from "node:crypto";
import { createOpenAI } from "@ai-sdk/openai";
import { generateText } from "ai";
import { getState, mutateState } from "@/lib/store";
import type { AiUsageEntry, ServerAiConfig, State } from "@/lib/types";

const USER_WINDOW_MS = 60_000;
const USER_MAX_PER_MIN = 8;
const userBuckets = new Map<string, number[]>();

export const PROVIDER_DEFAULTS: Record<ServerAiConfig["provider"], { label: string; baseUrl: string; defaultModel: string; models: string[] }> = {
  deepseek: {
    label: "DeepSeek（推荐）",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner"],
  },
  dashscope: {
    label: "阿里云百炼（通义千问）",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-plus",
    models: ["qwen-plus", "qwen-turbo", "qwen-max"],
  },
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o"],
  },
  custom: {
    label: "自定义 OpenAI 兼容接口",
    baseUrl: "",
    defaultModel: "gpt-4o-mini",
    models: [],
  },
};

export function maskApiKey(key: string): string {
  const clean = key.trim();
  if (clean.length <= 8) return "••••••••";
  return `${clean.slice(0, 6)}…${clean.slice(-4)}`;
}

type ResolvedRuntimeConfig = {
  configured: boolean;
  source: "admin" | "env" | "none";
  provider: ServerAiConfig["provider"] | "none";
  apiKey: string;
  baseUrl?: string;
  model: string;
  dailyLimit: number;
};

export function resolveRuntimeAiConfig(state?: State): ResolvedRuntimeConfig {
  const saved = state?.aiConfig;
  const defaultLimit = Number(process.env.IRIS_DAILY_LIMIT ?? "300") || 300;
  const dailyLimit = Math.max(10, Math.min(10_000, Number(saved?.dailyLimit) || defaultLimit));

  if (saved?.apiKey && saved.apiKey.trim()) {
    const preset = PROVIDER_DEFAULTS[saved.provider] ?? PROVIDER_DEFAULTS.deepseek;
    return {
      configured: true,
      source: "admin",
      provider: saved.provider,
      apiKey: saved.apiKey.trim(),
      baseUrl: (saved.baseUrl?.trim() || preset.baseUrl) || undefined,
      model: saved.model?.trim() || preset.defaultModel,
      dailyLimit,
    };
  }
  if (process.env.DEEPSEEK_API_KEY) {
    return {
      configured: true,
      source: "env",
      provider: "deepseek",
      apiKey: process.env.DEEPSEEK_API_KEY.trim(),
      baseUrl: process.env.DEEPSEEK_BASE_URL ?? process.env.OPENAI_BASE_URL ?? PROVIDER_DEFAULTS.deepseek.baseUrl,
      model: process.env.DEEPSEEK_MODEL ?? "deepseek-chat",
      dailyLimit,
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      configured: true,
      source: "env",
      provider: "openai",
      apiKey: process.env.OPENAI_API_KEY.trim(),
      baseUrl: process.env.OPENAI_BASE_URL || undefined,
      model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
      dailyLimit,
    };
  }
  return {
    configured: false,
    source: "none",
    provider: "none",
    apiKey: "",
    model: "rule-engine",
    dailyLimit,
  };
}

export function getIrisProviderInfo(state?: State) {
  const runtime = resolveRuntimeAiConfig(state);
  return {
    configured: runtime.configured,
    source: runtime.source,
    provider: runtime.provider,
    model: runtime.model,
    dailyLimit: runtime.dailyLimit,
  };
}

function checkUserCooldown(userId: string): boolean {
  const now = Date.now();
  const timestamps = (userBuckets.get(userId) ?? []).filter((ts) => now - ts < USER_WINDOW_MS);
  if (timestamps.length >= USER_MAX_PER_MIN) return false;
  timestamps.push(now);
  userBuckets.set(userId, timestamps);
  return true;
}

function checkDailyBudget(state: State, dailyLimit: number): boolean {
  const today = new Date().toISOString().slice(0, 10);
  const usage = state.aiConfig?.usage;
  if (!usage || usage.todayDate !== today) return true;
  return usage.todayCalls < dailyLimit;
}

async function recordUsage(entry: Omit<AiUsageEntry, "id" | "createdAt">): Promise<void> {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  try {
    await mutateState((state) => {
      state.aiConfig ??= { provider: "deepseek", dailyLimit: 300 };
      const usage = state.aiConfig.usage ?? {
        todayDate: today,
        todayCalls: 0,
        totalCalls: 0,
        totalPromptTokens: 0,
        totalCompletionTokens: 0,
        recentLogs: [],
      };
      if (usage.todayDate !== today) {
        usage.todayDate = today;
        usage.todayCalls = 0;
      }
      usage.todayCalls += 1;
      usage.totalCalls += 1;
      usage.totalPromptTokens += entry.promptTokens;
      usage.totalCompletionTokens += entry.completionTokens;
      usage.recentLogs = [
        { id: `ai_${randomUUID().slice(0, 8)}`, ...entry, createdAt: now.toISOString() },
        ...(usage.recentLogs ?? []),
      ].slice(0, 25);
      state.aiConfig.usage = usage;
    });
  } catch {
    // Usage recording failure must never break the user's request
  }
}

function extractTokenCounts(usage: unknown, promptText: string, outputText: string): { promptTokens: number; completionTokens: number } {
  const raw = (usage ?? {}) as Record<string, unknown>;
  const input = Number(raw.inputTokens ?? raw.promptTokens);
  const output = Number(raw.outputTokens ?? raw.completionTokens);
  return {
    promptTokens: Number.isFinite(input) && input > 0 ? Math.round(input) : Math.max(1, Math.ceil(promptText.length / 2)),
    completionTokens: Number.isFinite(output) && output > 0 ? Math.round(output) : Math.max(1, Math.ceil(outputText.length / 2)),
  };
}

export async function callIrisText(params: {
  userId: string;
  scene?: string;
  system: string;
  prompt: string;
  fallback: string;
  maxOutputTokens?: number;
}): Promise<{ text: string; source: "ai" | "rule" }> {
  const state = await getState();
  const runtime = resolveRuntimeAiConfig(state);
  if (!runtime.configured || !checkUserCooldown(params.userId) || !checkDailyBudget(state, runtime.dailyLimit)) {
    return { text: params.fallback, source: "rule" };
  }
  const startedAt = Date.now();
  try {
    const provider = createOpenAI({ apiKey: runtime.apiKey, baseURL: runtime.baseUrl });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const result = await generateText({
      model: provider.chat(runtime.model),
      system: params.system,
      prompt: params.prompt,
      maxOutputTokens: params.maxOutputTokens ?? 500,
      abortSignal: controller.signal,
    });
    clearTimeout(timer);
    const text = result.text.trim();
    const tokens = extractTokenCounts(result.usage, params.system + params.prompt, text);
    await recordUsage({
      userId: params.userId,
      scene: params.scene ?? "iris_text",
      model: runtime.model,
      promptTokens: tokens.promptTokens,
      completionTokens: tokens.completionTokens,
      latencyMs: Date.now() - startedAt,
      ok: true,
    });
    return text ? { text, source: "ai" } : { text: params.fallback, source: "rule" };
  } catch (error) {
    await recordUsage({
      userId: params.userId,
      scene: params.scene ?? "iris_text",
      model: runtime.model,
      promptTokens: 0,
      completionTokens: 0,
      latencyMs: Date.now() - startedAt,
      ok: false,
      error: error instanceof Error ? error.message.slice(0, 140) : "调用失败",
    });
    return { text: params.fallback, source: "rule" };
  }
}

export async function callIrisJson<T>(params: {
  userId: string;
  scene?: string;
  system: string;
  prompt: string;
  maxOutputTokens?: number;
}): Promise<T | null> {
  const state = await getState();
  const runtime = resolveRuntimeAiConfig(state);
  if (!runtime.configured || !checkUserCooldown(params.userId) || !checkDailyBudget(state, runtime.dailyLimit)) {
    return null;
  }
  const startedAt = Date.now();
  try {
    const provider = createOpenAI({ apiKey: runtime.apiKey, baseURL: runtime.baseUrl });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const result = await generateText({
      model: provider.chat(runtime.model),
      system: params.system,
      prompt: params.prompt,
      maxOutputTokens: params.maxOutputTokens ?? 700,
      abortSignal: controller.signal,
    });
    clearTimeout(timer);
    const raw = result.text.trim();
    const tokens = extractTokenCounts(result.usage, params.system + params.prompt, raw);
    await recordUsage({
      userId: params.userId,
      scene: params.scene ?? "iris_orchestrate",
      model: runtime.model,
      promptTokens: tokens.promptTokens,
      completionTokens: tokens.completionTokens,
      latencyMs: Date.now() - startedAt,
      ok: true,
    });
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const jsonText = fenced ? fenced[1].trim() : raw;
    const startIdx = jsonText.indexOf("{");
    const endIdx = jsonText.lastIndexOf("}");
    if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return null;
    return JSON.parse(jsonText.slice(startIdx, endIdx + 1)) as T;
  } catch (error) {
    await recordUsage({
      userId: params.userId,
      scene: params.scene ?? "iris_orchestrate",
      model: runtime.model,
      promptTokens: 0,
      completionTokens: 0,
      latencyMs: Date.now() - startedAt,
      ok: false,
      error: error instanceof Error ? error.message.slice(0, 140) : "调用失败",
    });
    return null;
  }
}

export async function testIrisConnection(actorId: string): Promise<{
  ok: boolean;
  model: string;
  provider: string;
  latencyMs: number;
  reply?: string;
  error?: string;
}> {
  const state = await getState();
  const runtime = resolveRuntimeAiConfig(state);
  if (!runtime.configured) {
    return { ok: false, model: "none", provider: "none", latencyMs: 0, error: "尚未配置 API Key，请先在上方填写并保存" };
  }
  const startedAt = Date.now();
  try {
    const provider = createOpenAI({ apiKey: runtime.apiKey, baseURL: runtime.baseUrl });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const result = await generateText({
      model: provider.chat(runtime.model),
      prompt: "只回复两个字：连通",
      maxOutputTokens: 16,
      abortSignal: controller.signal,
    });
    clearTimeout(timer);
    const latencyMs = Date.now() - startedAt;
    const tokens = extractTokenCounts(result.usage, "只回复两个字：连通", result.text);
    await recordUsage({
      userId: actorId,
      scene: "connection_test",
      model: runtime.model,
      promptTokens: tokens.promptTokens,
      completionTokens: tokens.completionTokens,
      latencyMs,
      ok: true,
    });
    return { ok: true, model: runtime.model, provider: runtime.provider, latencyMs, reply: result.text.trim() };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    const errMsg = error instanceof Error ? error.message : "连接失败";
    await recordUsage({
      userId: actorId,
      scene: "connection_test",
      model: runtime.model,
      promptTokens: 0,
      completionTokens: 0,
      latencyMs,
      ok: false,
      error: errMsg.slice(0, 140),
    });
    return { ok: false, model: runtime.model, provider: runtime.provider, latencyMs, error: errMsg };
  }
}
