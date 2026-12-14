"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { dateLabel } from "@/components/workspaces/shared";
import { buildClaudeCodeCommand, buildCodexTomlSnippet, buildMcpConfigJson } from "@/lib/agent-bridge/skill-generator";
import type { TokenScope, UserApiToken } from "@/lib/types";

type SafeToken = Omit<UserApiToken, "hash">;
type AgentAudit = { id: string; action: string; allowed: boolean; createdAt: string };
type SnapshotSummary = { id: string; docId: string; title: string; savedByName: string; createdAt: string };

type BridgeInfo = {
  origin: string;
  mcpUrl: string;
  writePaused: boolean;
  toolCount: number;
  myTokens: SafeToken[];
  recentActivities: AgentAudit[];
  docSnapshots: SnapshotSummary[];
};

type ClientKind = "json" | "codex" | "claude_cli";

export function AgentConnectPanel({ notify }: { notify: (message: string) => void }) {
  const [info, setInfo] = useState<BridgeInfo | null>(null);
  const [label, setLabel] = useState("我的常用电脑");
  const [scope, setScope] = useState<TokenScope>("write");
  const [plainToken, setPlainToken] = useState("");
  const [clientKind, setClientKind] = useState<ClientKind>("json");
  const [busy, setBusy] = useState(false);

  const loadInfo = useCallback(async () => {
    try {
      const response = await fetch("/api/agent-bridge", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as BridgeInfo;
      setInfo(data);
    } catch {
      // ignore transient load failure
    }
  }, []);

  useEffect(() => {
    void loadInfo();
  }, [loadInfo]);

  async function callBridge<T>(body: Record<string, unknown>): Promise<T> {
    const response = await fetch("/api/agent-bridge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json()) as T & { error?: string };
    if (!response.ok) throw new Error(data.error ?? "操作失败");
    return data;
  }

  async function createToken(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await callBridge<{ token: string; myTokens: SafeToken[] }>({
        action: "createToken",
        label: label.trim() || "我的常用电脑",
        scope,
      });
      setPlainToken(result.token);
      setInfo((prev) => (prev ? { ...prev, myTokens: result.myTokens } : prev));
      notify("长期接入配置已生成，复制粘贴到你的 AI 即可一直使用");
    } catch (error) {
      notify(error instanceof Error ? error.message : "生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function revokeToken(tokenId: string) {
    setBusy(true);
    try {
      const result = await callBridge<{ myTokens: SafeToken[] }>({ action: "revokeToken", tokenId });
      setInfo((prev) => (prev ? { ...prev, myTokens: result.myTokens } : prev));
      notify("令牌已吊销，旧配置立即失效");
    } catch (error) {
      notify(error instanceof Error ? error.message : "吊销失败");
    } finally {
      setBusy(false);
    }
  }

  async function restoreSnapshot(snapshotId: string, title: string) {
    setBusy(true);
    try {
      await callBridge({ action: "restoreDocSnapshot", snapshotId });
      notify(`文档《${title}》已恢复到修改前版本`);
      await loadInfo();
    } catch (error) {
      notify(error instanceof Error ? error.message : "恢复失败");
    } finally {
      setBusy(false);
    }
  }

  const baseUrl = info?.origin || (typeof window !== "undefined" ? window.location.origin : "http://localhost:3000");
  const configSnippet = plainToken
    ? clientKind === "json"
      ? buildMcpConfigJson(baseUrl, plainToken)
      : clientKind === "codex"
        ? buildCodexTomlSnippet(baseUrl, plainToken)
        : buildClaudeCodeCommand(baseUrl, plainToken)
    : "";

  async function copyText(text: string, message: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(message);
    } catch {
      notify("复制失败，请手动选中复制");
    }
  }

  return (
    <div className="profile-form" style={{ gap: "14px" }}>
      <div
        style={{
          padding: "10px 12px",
          borderRadius: "10px",
          border: "1px solid rgba(20,21,23,0.12)",
          background: "rgba(20,21,23,0.03)",
          fontSize: "12.5px",
          lineHeight: 1.55,
        }}
      >
        <strong>Remote MCP 一键直连（配一次，长期有效）</strong>
        <div style={{ opacity: 0.8, marginTop: "4px" }}>
          支持 Antigravity、Codex、Claude Code、Cursor、Cherry Studio 等客户端，内置 {info?.toolCount ?? 19} 个全站协作工具。
          默认禁删核心数据、改文档自动存快照、操作记在本人名下。
        </div>
        {info?.writePaused && (
          <div style={{ marginTop: "6px", color: "#b91c1c", fontWeight: 600 }}>
            ⚠ 管理员已临时开启「暂停外部 Agent 写入」熔断保护，当前仅允许只读查询。
          </div>
        )}
      </div>

      <form onSubmit={createToken} style={{ display: "grid", gap: "8px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto auto", gap: "8px", alignItems: "center" }}>
          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="设备名称，如 我的笔记本"
            required
          />
          <select
            aria-label="令牌权限"
            value={scope}
            onChange={(event) => setScope(event.target.value as TokenScope)}
            style={{ padding: "8px 10px", borderRadius: "8px" }}
          >
            <option value="write">协作读写（推荐）</option>
            <option value="read">仅只读查询</option>
          </select>
          <button className="profile-primary" disabled={busy}>
            生成配置
          </button>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", fontSize: "12px", opacity: 0.78 }}>
          <span>MCP 地址：<code>{info?.mcpUrl ?? `${baseUrl}/api/mcp`}</code></span>
          <a
            href="/api/agent-bridge?download=skill"
            download="SKILL.md"
            style={{ textDecoration: "underline", fontWeight: 600 }}
          >
            下载操作手册 (SKILL.md)
          </a>
        </div>
      </form>

      {plainToken && (
        <div className="profile-token-reveal" style={{ display: "grid", gap: "8px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <strong>已生成！仅展示这一次，粘贴到你的 AI 即可长期使用</strong>
            <div style={{ display: "flex", gap: "6px" }}>
              <button type="button" onClick={() => setClientKind("json")} style={{ opacity: clientKind === "json" ? 1 : 0.6 }}>
                MCP JSON
              </button>
              <button type="button" onClick={() => setClientKind("codex")} style={{ opacity: clientKind === "codex" ? 1 : 0.6 }}>
                Codex TOML
              </button>
              <button type="button" onClick={() => setClientKind("claude_cli")} style={{ opacity: clientKind === "claude_cli" ? 1 : 0.6 }}>
                Claude Code
              </button>
            </div>
          </div>
          <pre
            style={{
              margin: 0,
              padding: "10px",
              borderRadius: "8px",
              background: "rgba(20,21,23,0.06)",
              fontSize: "11.5px",
              overflowX: "auto",
              whiteSpace: "pre-wrap",
              wordBreak: "break-all",
            }}
          >
            {configSnippet}
          </pre>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button type="button" onClick={() => void copyText(configSnippet, "一键接入配置已复制")}>
              一键复制上方配置
            </button>
            <button type="button" onClick={() => void copyText(plainToken, "纯令牌已复制")}>
              仅复制 PAT 令牌
            </button>
          </div>
        </div>
      )}

      <div className="profile-token-list">
        {(info?.myTokens ?? []).map((token) => (
          <div key={token.id}>
            <div>
              <strong>
                {token.label}{" "}
                <span style={{ fontSize: "11px", opacity: 0.72, fontWeight: 500 }}>
                  [{token.scope === "read" ? "仅只读" : "协作读写"}]
                </span>
              </strong>
              <small>
                {token.preview} · 创建 {dateLabel(token.createdAt)}
                {token.lastUsedAt
                  ? ` · 最近活跃 ${dateLabel(token.lastUsedAt)}${token.lastTool ? ` (${token.lastTool})` : ""}`
                  : " · 等待首次连接"}
              </small>
            </div>
            <button type="button" disabled={busy} onClick={() => void revokeToken(token.id)}>
              吊销
            </button>
          </div>
        ))}
        {info && info.myTokens.length === 0 && (
          <small style={{ opacity: 0.7 }}>尚未生成接入令牌。点击上方「生成配置」即可一键接入你的本地 AI。</small>
        )}
      </div>

      {info && info.docSnapshots.length > 0 && (
        <div
          style={{
            borderTop: "1px solid rgba(20,21,23,0.1)",
            paddingTop: "10px",
            display: "grid",
            gap: "6px",
          }}
        >
          <strong style={{ fontSize: "12.5px" }}>文档安全快照（Agent 修改前自动备份，可一键回滚）</strong>
          {info.docSnapshots.slice(0, 4).map((snap) => (
            <div
              key={snap.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "8px",
                fontSize: "12px",
              }}
            >
              <span>
                《{snap.title}》 · {snap.savedByName} · {dateLabel(snap.createdAt)}
              </span>
              <button type="button" disabled={busy} onClick={() => void restoreSnapshot(snap.id, snap.title)}>
                恢复此版本
              </button>
            </div>
          ))}
        </div>
      )}

      {info && info.recentActivities.length > 0 && (
        <div style={{ borderTop: "1px solid rgba(20,21,23,0.1)", paddingTop: "10px", fontSize: "12px", opacity: 0.82 }}>
          <strong>最近 Agent 活动</strong>
          <div style={{ display: "grid", gap: "4px", marginTop: "6px" }}>
            {info.recentActivities.slice(0, 5).map((item) => (
              <div key={item.id} style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                <span>
                  {item.allowed ? "✓" : "✕"} <code>{item.action.replace(/^agent:/, "")}</code>
                </span>
                <time>{dateLabel(item.createdAt)}</time>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
