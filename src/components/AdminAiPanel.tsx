"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { dateLabel } from "@/components/workspaces/shared";
import type { ServerAiConfig } from "@/lib/types";

type ProviderId = ServerAiConfig["provider"];
type PresetMeta = { label: string; baseUrl: string; defaultModel: string; models: string[] };
type UsageLog = {
  id: string;
  userId: string;
  userName: string;
  scene: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  ok: boolean;
  error?: string;
  createdAt: string;
};

type AdminAiPayload = {
  config: {
    provider: ProviderId;
    baseUrl: string;
    model: string;
    dailyLimit: number;
    hasSavedApiKey: boolean;
    apiKeyPreview: string;
  };
  runtime: {
    configured: boolean;
    source: "admin" | "env" | "none";
    provider: string;
    model: string;
    dailyLimit: number;
  };
  presets: Record<ProviderId, PresetMeta>;
  usage: {
    todayDate: string;
    todayCalls: number;
    dailyLimit: number;
    totalCalls: number;
    totalPromptTokens: number;
    totalCompletionTokens: number;
    recentLogs: UsageLog[];
  };
  testResult?: {
    ok: boolean;
    model: string;
    provider: string;
    latencyMs: number;
    reply?: string;
    error?: string;
  };
};

const SCENE_LABELS: Record<string, string> = {
  iris_orchestrate: "Iris 指令拆解",
  iris_text: "Iris 巡检",
  personal_plan_today: "今日行动简报",
  personal_weekly_summary: "近期进展汇总",
  connection_test: "连通性测试",
};

export function AdminAiPanel({ notify }: { notify: (message: string) => void }) {
  const [data, setData] = useState<AdminAiPayload | null>(null);
  const [provider, setProvider] = useState<ProviderId>("deepseek");
  const [baseUrl, setBaseUrl] = useState("https://api.deepseek.com/v1");
  const [model, setModel] = useState("deepseek-chat");
  const [dailyLimit, setDailyLimit] = useState("300");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testBanner, setTestBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const syncForm = useCallback((payload: AdminAiPayload) => {
    setData(payload);
    setProvider(payload.config.provider);
    setBaseUrl(payload.config.baseUrl);
    setModel(payload.config.model);
    setDailyLimit(String(payload.config.dailyLimit));
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/ai-config", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as AdminAiPayload;
      syncForm(json);
    } catch {
      // ignore transient error
    }
  }, [syncForm]);

  useEffect(() => {
    void load();
  }, [load]);

  function onProviderChange(next: ProviderId) {
    setProvider(next);
    const preset = data?.presets?.[next];
    if (preset) {
      if (preset.baseUrl) setBaseUrl(preset.baseUrl);
      setModel(preset.defaultModel);
    }
  }

  async function saveConfig(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setTestBanner(null);
    try {
      const res = await fetch("/api/admin/ai-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          provider,
          baseUrl,
          model,
          dailyLimit: Number(dailyLimit) || 300,
          apiKey: apiKeyInput.trim() || undefined,
        }),
      });
      const json = (await res.json()) as AdminAiPayload & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "保存失败");
      syncForm(json);
      setApiKeyInput("");
      notify("AI 引擎配置已保存并热生效（无需重启服务器）");
    } catch (error) {
      notify(error instanceof Error ? error.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  async function clearSavedKey() {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/ai-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          provider,
          baseUrl,
          model,
          dailyLimit: Number(dailyLimit) || 300,
          clearApiKey: true,
        }),
      });
      const json = (await res.json()) as AdminAiPayload & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "清除失败");
      syncForm(json);
      notify("已清除在线保存的 API Key");
    } catch (error) {
      notify(error instanceof Error ? error.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  async function runTest() {
    setTesting(true);
    setTestBanner(null);
    try {
      const res = await fetch("/api/admin/ai-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test" }),
      });
      const json = (await res.json()) as AdminAiPayload & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "测试失败");
      syncForm(json);
      if (json.testResult?.ok) {
        setTestBanner({
          ok: true,
          text: `连通成功！模型 ${json.testResult.model} · 延迟 ${json.testResult.latencyMs}ms · 返回「${json.testResult.reply ?? "OK"}」`,
        });
      } else {
        setTestBanner({
          ok: false,
          text: `连接失败：${json.testResult?.error ?? "请检查 API Key、接口地址或余额"}`,
        });
      }
    } catch (error) {
      setTestBanner({ ok: false, text: error instanceof Error ? error.message : "测试失败" });
    } finally {
      setTesting(false);
    }
  }

  async function resetUsage() {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/ai-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resetUsage" }),
      });
      const json = (await res.json()) as AdminAiPayload & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "重置失败");
      syncForm(json);
      notify("用量统计已清零");
    } catch (error) {
      notify(error instanceof Error ? error.message : "重置失败");
    } finally {
      setBusy(false);
    }
  }

  const usage = data?.usage;
  const totalTokens = (usage?.totalPromptTokens ?? 0) + (usage?.totalCompletionTokens ?? 0);
  const dailyPct = usage && usage.dailyLimit > 0 ? Math.min(100, Math.round((usage.todayCalls / usage.dailyLimit) * 100)) : 0;
  const presetModels = data?.presets?.[provider]?.models ?? [];

  return (
    <div className="profile-form" style={{ gap: "14px" }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          gap: "10px",
        }}
      >
        <div style={{ padding: "10px 12px", borderRadius: "10px", border: "1px solid rgba(20,21,23,0.12)", background: "rgba(20,21,23,0.025)" }}>
          <small style={{ opacity: 0.7 }}>当前引擎状态</small>
          <div style={{ fontWeight: 650, marginTop: "4px", fontSize: "13.5px" }}>
            {data?.runtime.configured ? `● 已连接 (${data.runtime.model})` : "○ 规则引擎兜底"}
          </div>
          <small style={{ opacity: 0.65 }}>
            {data?.runtime.source === "admin" ? "来源：后台在线配置" : data?.runtime.source === "env" ? "来源：服务器环境变量" : "填入 Key 即刻激活大模型"}
          </small>
        </div>
        <div style={{ padding: "10px 12px", borderRadius: "10px", border: "1px solid rgba(20,21,23,0.12)", background: "rgba(20,21,23,0.025)" }}>
          <small style={{ opacity: 0.7 }}>今日调用 / 每日上限</small>
          <div style={{ fontWeight: 650, marginTop: "4px", fontSize: "13.5px" }}>
            {usage?.todayCalls ?? 0} / {usage?.dailyLimit ?? 300} 次
          </div>
          <div style={{ height: "5px", borderRadius: "99px", background: "rgba(20,21,23,0.1)", marginTop: "6px", overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${dailyPct}%`, background: dailyPct > 85 ? "#dc2626" : "var(--blue, #3259ad)" }} />
          </div>
        </div>
        <div style={{ padding: "10px 12px", borderRadius: "10px", border: "1px solid rgba(20,21,23,0.12)", background: "rgba(20,21,23,0.025)" }}>
          <small style={{ opacity: 0.7 }}>累计用量</small>
          <div style={{ fontWeight: 650, marginTop: "4px", fontSize: "13.5px" }}>
            {usage?.totalCalls ?? 0} 次 · {(totalTokens / 1000).toFixed(1)}k tok
          </div>
          <small style={{ opacity: 0.65 }}>
            输入 {(usage?.totalPromptTokens ?? 0).toLocaleString()} / 输出 {(usage?.totalCompletionTokens ?? 0).toLocaleString()}
          </small>
        </div>
      </div>

      <form onSubmit={saveConfig} style={{ display: "grid", gap: "10px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          <label>
            模型服务商
            <select value={provider} onChange={(e) => onProviderChange(e.target.value as ProviderId)}>
              <option value="deepseek">DeepSeek（推荐 · 性价比最高）</option>
              <option value="dashscope">阿里云百炼（通义千问）</option>
              <option value="openai">OpenAI 官方</option>
              <option value="custom">自定义 OpenAI 兼容接口</option>
            </select>
          </label>
          <label>
            模型名称
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              list="admin-ai-model-presets"
              placeholder="如 deepseek-chat"
              required
            />
            <datalist id="admin-ai-model-presets">
              {presetModels.map((m) => <option key={m} value={m} />)}
            </datalist>
          </label>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "10px" }}>
          <label>
            接口地址 (Base URL)
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.deepseek.com/v1"
            />
          </label>
          <label>
            全队每日上限（次）
            <input
              type="number"
              min={10}
              max={10000}
              value={dailyLimit}
              onChange={(e) => setDailyLimit(e.target.value)}
            />
          </label>
        </div>

        <label>
          API Key{" "}
          <small style={{ opacity: 0.72 }}>
            {data?.config.hasSavedApiKey
              ? `当前已保存：${data.config.apiKeyPreview}（留空保持不变，填新 Key 即覆盖）`
              : "保存后仅存服务端，前端不暴露明文"}
          </small>
          <input
            type="password"
            autoComplete="off"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder={data?.config.hasSavedApiKey ? "留空保持现有 Key，或粘贴新 sk-..." : "粘贴 sk-..."}
          />
        </label>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <button className="profile-primary" disabled={busy}>
            {busy ? "保存中…" : "保存并立即生效"}
          </button>
          <button type="button" disabled={testing || busy} onClick={() => void runTest()}>
            {testing ? "正在测试连通性…" : "测试 API 连通性"}
          </button>
          {data?.config.hasSavedApiKey && (
            <button type="button" disabled={busy} onClick={() => void clearSavedKey()} style={{ opacity: 0.75 }}>
              清除已存 Key
            </button>
          )}
        </div>
      </form>

      {testBanner && (
        <div
          style={{
            padding: "9px 12px",
            borderRadius: "8px",
            fontSize: "12.5px",
            border: `1px solid ${testBanner.ok ? "rgba(22,163,74,0.35)" : "rgba(220,38,38,0.35)"}`,
            background: testBanner.ok ? "rgba(22,163,74,0.08)" : "rgba(220,38,38,0.08)",
            color: testBanner.ok ? "#166534" : "#991b1b",
          }}
        >
          {testBanner.text}
        </div>
      )}

      <div style={{ borderTop: "1px solid rgba(20,21,23,0.1)", paddingTop: "10px", display: "grid", gap: "6px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: "13px" }}>最近调用监控（近 25 条）</strong>
          {(usage?.totalCalls ?? 0) > 0 && (
            <button type="button" disabled={busy} onClick={() => void resetUsage()} style={{ fontSize: "12px", opacity: 0.75 }}>
              清零统计
            </button>
          )}
        </div>
        {usage && usage.recentLogs.length > 0 ? (
          <div style={{ display: "grid", gap: "5px", maxHeight: "190px", overflowY: "auto", fontSize: "12px" }}>
            {usage.recentLogs.map((entry) => (
              <div
                key={entry.id}
                style={{
                  display: "grid",
                  gridTemplateColumns: "auto 1fr auto auto",
                  gap: "8px",
                  alignItems: "center",
                  padding: "4px 6px",
                  borderRadius: "6px",
                  background: "rgba(20,21,23,0.025)",
                }}
              >
                <span style={{ color: entry.ok ? "#15803d" : "#b91c1c", fontWeight: 700 }}>{entry.ok ? "✓" : "✕"}</span>
                <span>
                  <strong>{entry.userName}</strong> · {SCENE_LABELS[entry.scene] ?? entry.scene}
                  <small style={{ opacity: 0.65 }}> ({entry.model})</small>
                  {entry.error && <small style={{ color: "#b91c1c", display: "block" }}>{entry.error}</small>}
                </span>
                <span style={{ opacity: 0.75 }}>
                  {entry.promptTokens + entry.completionTokens} tok · {entry.latencyMs}ms
                </span>
                <time style={{ opacity: 0.6 }}>{dateLabel(entry.createdAt)}</time>
              </div>
            ))}
          </div>
        ) : (
          <small style={{ opacity: 0.65 }}>暂无大模型调用记录。保存 Key 后点击「测试 API 连通性」即可看到实时监控。</small>
        )}
      </div>
    </div>
  );
}
