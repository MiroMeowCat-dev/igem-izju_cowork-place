import { NextRequest, NextResponse } from "next/server";
import { handleMcpJsonRpc } from "@/lib/agent-bridge/mcp-handler";
import { AgentSecurityError, resolveAgentAuth } from "@/lib/agent-bridge/security";
import { AGENT_TOOLS } from "@/lib/agent-bridge/tools";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version",
};

function requestOrigin(request: NextRequest): string {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "localhost:3000";
  const proto = request.headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: NextRequest) {
  const origin = requestOrigin(request);
  return NextResponse.json(
    {
      name: "igem-izju-mcp",
      status: "ok",
      transport: "streamable-http",
      endpoint: `${origin}/api/mcp`,
      auth: "Authorization: Bearer <IGEM_PAT>",
      toolCount: AGENT_TOOLS.length,
      hint: "在个人中心「连接我的 AI」中复制一键 MCP 配置并粘贴到你的 Agent 客户端即可使用。",
    },
    { headers: CORS_HEADERS },
  );
}

export async function POST(request: NextRequest) {
  try {
    const auth = await resolveAgentAuth(request);
    const origin = requestOrigin(request);
    const body = (await request.json()) as unknown;

    if (Array.isArray(body)) {
      const results = [];
      for (const item of body) {
        const res = await handleMcpJsonRpc((item ?? {}) as Record<string, unknown>, auth, origin);
        if (res !== null) results.push(res);
      }
      if (!results.length) {
        return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
      }
      return NextResponse.json(results, { headers: CORS_HEADERS });
    }

    const response = await handleMcpJsonRpc((body ?? {}) as Record<string, unknown>, auth, origin);
    if (response === null) {
      return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
    }
    return NextResponse.json(response, { headers: CORS_HEADERS });
  } catch (error) {
    if (error instanceof AgentSecurityError) {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32001, message: error.message, data: { code: error.code } },
        },
        { status: error.status, headers: CORS_HEADERS },
      );
    }
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: error instanceof Error ? error.message : "Invalid request" },
      },
      { status: 400, headers: CORS_HEADERS },
    );
  }
}
