import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { getState } from "@/lib/store";
import type { DocSnapshot, GroupId, SharedDoc, State, TokenScope, User, UserApiToken } from "@/lib/types";

export class AgentSecurityError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 403, code = "FORBIDDEN") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export type AgentAuthContext = {
  user: User;
  tokenId: string;
  tokenLabel: string;
  scope: TokenScope;
};

// In-memory sliding window rate limiter (per token)
const RATE_WINDOW_MS = 60_000;
const READ_LIMIT_PER_MIN = 120;
const WRITE_LIMIT_PER_MIN = 30;
const rateBuckets = new Map<string, number[]>();

export const MAX_TEXT_BYTES = 200 * 1024; // 200KB per write
export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5MB via Agent text/base64 upload

export function checkRateLimit(tokenId: string, isWrite: boolean): void {
  const key = `${tokenId}:${isWrite ? "w" : "r"}`;
  const limit = isWrite ? WRITE_LIMIT_PER_MIN : READ_LIMIT_PER_MIN;
  const now = Date.now();
  const timestamps = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (timestamps.length >= limit) {
    throw new AgentSecurityError(
      `触发限流保护：单个令牌每分钟最多 ${limit} 次${isWrite ? "写" : "读"}请求，请稍后再试`,
      429,
      "RATE_LIMITED",
    );
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
}

export function assertPayloadSize(text: string, maxBytes = MAX_TEXT_BYTES, label = "内容"): void {
  const size = Buffer.byteLength(text, "utf8");
  if (size > maxBytes) {
    throw new AgentSecurityError(
      `${label}体积超限（${Math.round(size / 1024)}KB > ${Math.round(maxBytes / 1024)}KB）`,
      413,
      "PAYLOAD_TOO_LARGE",
    );
  }
}

export function ensureAgentBridge(state: State) {
  if (!state.agentBridge) {
    state.agentBridge = { writePaused: false, docSnapshots: [] };
  }
  if (!Array.isArray(state.agentBridge.docSnapshots)) {
    state.agentBridge.docSnapshots = [];
  }
  return state.agentBridge;
}

export async function resolveAgentAuth(request: NextRequest): Promise<AgentAuthContext> {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    throw new AgentSecurityError("缺少 Authorization: Bearer <PAT> 令牌", 401, "UNAUTHORIZED");
  }
  const plainToken = authHeader.slice(7).trim();
  if (!plainToken) {
    throw new AgentSecurityError("令牌为空", 401, "UNAUTHORIZED");
  }

  const hash = createHash("sha256").update(plainToken).digest("hex");
  const state = await getState();

  const envAdminPat = process.env.ADMIN_PAT;
  if (envAdminPat) {
    const expected = Buffer.from(createHash("sha256").update(envAdminPat).digest("hex"), "hex");
    if (timingSafeEqual(expected, Buffer.from(hash, "hex"))) {
      const admin = state.users.find((u) => u.role === "admin" && u.active !== false);
      if (!admin) throw new AgentSecurityError("管理员账号不可用", 403, "ACCOUNT_DISABLED");
      return { user: admin, tokenId: "env-admin-pat", tokenLabel: "ENV ADMIN_PAT", scope: "write" };
    }
  }

  const matched: UserApiToken | undefined = state.apiTokens?.find((item) => {
    if (item.hash.length !== hash.length) return false;
    return timingSafeEqual(Buffer.from(item.hash, "hex"), Buffer.from(hash, "hex"));
  });
  if (!matched) {
    throw new AgentSecurityError("令牌无效或已被吊销，请在个人中心重新复制配置", 401, "INVALID_TOKEN");
  }

  const user = state.users.find((u) => u.id === matched.userId);
  if (!user || user.active === false) {
    throw new AgentSecurityError("该成员账号已被停用，令牌已自动失效", 403, "ACCOUNT_DISABLED");
  }

  return {
    user,
    tokenId: matched.id,
    tokenLabel: matched.label,
    scope: matched.scope ?? "write",
  };
}

export function assertWriteAllowed(
  state: State,
  auth: AgentAuthContext,
  options?: { targetGroup?: GroupId; allowCrossGroup?: boolean },
): void {
  const bridge = ensureAgentBridge(state);
  if (bridge.writePaused) {
    throw new AgentSecurityError(
      "管理员已开启「暂停外部 Agent 写入」熔断保护，当前仅允许只读查询或通过网页端操作",
      503,
      "AGENT_WRITES_PAUSED",
    );
  }
  if (auth.scope === "read") {
    throw new AgentSecurityError(
      "当前令牌为「仅只读」权限，无法执行写入操作。如需修改内容请在个人中心生成「协作读写」令牌",
      403,
      "SCOPE_READ_ONLY",
    );
  }
  if (
    options?.targetGroup &&
    !options.allowCrossGroup &&
    auth.user.role !== "admin" &&
    auth.user.group &&
    auth.user.group !== options.targetGroup
  ) {
    const targetName = state.groups.find((g) => g.id === options.targetGroup)?.name ?? options.targetGroup;
    const myName = state.groups.find((g) => g.id === auth.user.group)?.name ?? auth.user.group;
    throw new AgentSecurityError(
      `分组权限边界：你属于「${myName}」，不能通过 Agent 直接写入「${targetName}」的数据`,
      403,
      "GROUP_BOUNDARY",
    );
  }
}

export function recordAgentActivity(
  state: State,
  auth: AgentAuthContext,
  toolName: string,
  detail: Record<string, unknown>,
  allowed: boolean,
): void {
  const now = new Date().toISOString();
  const token = state.apiTokens?.find((item) => item.id === auth.tokenId);
  if (token) {
    token.lastUsedAt = now;
    token.lastTool = toolName;
  }
  state.audits.unshift({
    id: randomUUID(),
    actorId: auth.user.id,
    action: `agent:${toolName}`,
    detail: { via: "agent", tokenLabel: auth.tokenLabel, ...detail },
    allowed,
    createdAt: now,
  });
  if (state.audits.length > 300) {
    state.audits.length = 300;
  }
}

export function saveDocSnapshot(state: State, doc: SharedDoc, actorId: string, source: "agent" | "web" = "agent"): DocSnapshot {
  const bridge = ensureAgentBridge(state);
  const snapshot: DocSnapshot = {
    id: `snap_${randomUUID().slice(0, 10)}`,
    docId: doc.id,
    title: doc.title,
    content: doc.content,
    plainText: doc.plainText,
    savedBy: actorId,
    source,
    createdAt: new Date().toISOString(),
  };
  bridge.docSnapshots.unshift(snapshot);

  // Keep at most 5 snapshots per doc and 60 globally
  const perDocCount = new Map<string, number>();
  bridge.docSnapshots = bridge.docSnapshots.filter((item) => {
    const count = (perDocCount.get(item.docId) ?? 0) + 1;
    perDocCount.set(item.docId, count);
    return count <= 5;
  }).slice(0, 60);

  return snapshot;
}
