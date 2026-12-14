import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ensureAgentBridge, saveDocSnapshot } from "@/lib/agent-bridge/security";
import { buildSkillMarkdown } from "@/lib/agent-bridge/skill-generator";
import { AGENT_TOOLS } from "@/lib/agent-bridge/tools";
import { sanitizeToken } from "@/lib/auth";
import { publishChange } from "@/lib/events";
import { getState, mutateState } from "@/lib/store";
import type { TokenScope } from "@/lib/types";
import { actorFromRequest, ApiError, apiFailure, requiredString } from "@/lib/workspace-api";

function requestOrigin(request: NextRequest): string {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "localhost:3000";
  const proto = request.headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function GET(request: NextRequest) {
  try {
    const origin = requestOrigin(request);
    if (request.nextUrl.searchParams.get("download") === "skill") {
      const content = buildSkillMarkdown(origin);
      return new NextResponse(content, {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": 'attachment; filename="SKILL.md"',
        },
      });
    }

    const actor = await actorFromRequest(request);
    const state = await getState();
    const myTokens = (state.apiTokens ?? [])
      .filter((item) => item.userId === actor.id)
      .map(sanitizeToken);
    const myAgentAudits = state.audits
      .filter((a) => a.actorId === actor.id && a.action.startsWith("agent:"))
      .slice(0, 12);
    const snapshots = (state.agentBridge?.docSnapshots ?? [])
      .filter((s) => actor.role === "admin" || s.savedBy === actor.id)
      .slice(0, 10)
      .map(({ id, docId, title, savedBy, createdAt }) => ({
        id,
        docId,
        title,
        savedByName: state.users.find((u) => u.id === savedBy)?.name ?? savedBy,
        createdAt,
      }));

    return NextResponse.json({
      origin,
      mcpUrl: `${origin}/api/mcp`,
      writePaused: state.agentBridge?.writePaused === true,
      toolCount: AGENT_TOOLS.length,
      myTokens,
      recentActivities: myAgentAudits,
      docSnapshots: snapshots,
    });
  } catch (error) {
    return apiFailure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await actorFromRequest(request);
    const body = (await request.json()) as Record<string, unknown>;
    const action = requiredString(body.action, "action");

    if (action === "createToken") {
      const label = requiredString(body.label, "设备/令牌名称").slice(0, 80);
      const scope: TokenScope = body.scope === "read" ? "read" : "write";
      const result = await mutateState((state) => {
        const plainToken = `igem_pat_${randomBytes(32).toString("base64url")}`;
        const token = {
          id: randomUUID(),
          userId: actor.id,
          label,
          scope,
          hash: createHash("sha256").update(plainToken).digest("hex"),
          preview: `${plainToken.slice(0, 18)}…`,
          createdAt: new Date().toISOString(),
        };
        state.apiTokens ??= [];
        state.apiTokens.push(token);
        return {
          token: plainToken,
          scope,
          myTokens: state.apiTokens.filter((item) => item.userId === actor.id).map(sanitizeToken),
        };
      });
      return NextResponse.json(result);
    }

    if (action === "revokeToken") {
      const tokenId = requiredString(body.tokenId, "令牌 ID");
      const result = await mutateState((state) => {
        if (!state.apiTokens?.some((item) => item.id === tokenId && item.userId === actor.id)) {
          throw new ApiError("未找到该令牌", 404);
        }
        state.apiTokens = state.apiTokens.filter((item) => !(item.id === tokenId && item.userId === actor.id));
        return { myTokens: state.apiTokens.filter((item) => item.userId === actor.id).map(sanitizeToken) };
      });
      return NextResponse.json(result);
    }

    if (action === "restoreDocSnapshot") {
      const snapshotId = requiredString(body.snapshotId, "快照 ID");
      const result = await mutateState((state) => {
        const bridge = ensureAgentBridge(state);
        const snap = bridge.docSnapshots.find((s) => s.id === snapshotId);
        if (!snap) throw new ApiError("未找到该文档快照", 404);
        if (actor.role !== "admin" && snap.savedBy !== actor.id) {
          throw new ApiError("仅可恢复本人操作前的快照或由管理员恢复", 403);
        }
        const doc = state.docs.find((d) => d.id === snap.docId);
        if (!doc) throw new ApiError("对应文档已不存在", 404);
        saveDocSnapshot(state, doc, actor.id, "web");
        doc.title = snap.title;
        doc.content = snap.content;
        doc.plainText = snap.plainText;
        doc.updatedAt = new Date().toISOString();
        state.audits.unshift({
          id: randomUUID(),
          actorId: actor.id,
          action: "restoreDocSnapshot",
          detail: { docId: doc.id, snapshotId },
          allowed: true,
          createdAt: new Date().toISOString(),
        });
        return { restoredDocId: doc.id, title: doc.title };
      });
      publishChange();
      return NextResponse.json(result);
    }

    if (action === "toggleWritePause") {
      if (actor.role !== "admin") throw new ApiError("仅管理员可切换全站 Agent 写入熔断开关", 403);
      const paused = Boolean(body.paused);
      const result = await mutateState((state) => {
        const bridge = ensureAgentBridge(state);
        bridge.writePaused = paused;
        state.audits.unshift({
          id: randomUUID(),
          actorId: actor.id,
          action: "toggleAgentWritePause",
          detail: { writePaused: paused },
          allowed: true,
          createdAt: new Date().toISOString(),
        });
        return { writePaused: bridge.writePaused };
      });
      publishChange();
      return NextResponse.json(result);
    }

    throw new ApiError(`未知动作：${action}`, 400);
  } catch (error) {
    return apiFailure(error);
  }
}
