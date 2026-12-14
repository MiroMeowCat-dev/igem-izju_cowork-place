import { buildSkillMarkdown } from "./skill-generator";
import { AgentSecurityError, type AgentAuthContext } from "./security";
import { AGENT_TOOLS, invokeAgentTool } from "./tools";

type JsonRpcRequest = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

type JsonRpcResponse = {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
};

const SERVER_INFO = {
  name: "igem-izju-mcp",
  version: "1.0.0",
};

const SUPPORTED_PROTOCOL_VERSION = "2025-03-26";

export async function handleMcpJsonRpc(
  payload: JsonRpcRequest,
  auth: AgentAuthContext,
  baseUrl: string,
): Promise<JsonRpcResponse | null> {
  const id = payload.id ?? null;
  const method = payload.method;

  if (!method || typeof method !== "string") {
    return { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid JSON-RPC request: missing method" } };
  }

  // Notifications without id do not require a JSON-RPC response body
  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return null;
  }

  if (method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "initialize") {
    const requestedVersion = typeof payload.params?.protocolVersion === "string"
      ? payload.params.protocolVersion
      : SUPPORTED_PROTOCOL_VERSION;
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: requestedVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
        },
        serverInfo: SERVER_INFO,
        instructions:
          "已连接 iGEM-iZJU 团队协作平台。首次操作前请先调用 get_my_brief 获取你的身份、分组字典和画布/任务/文档 ID。",
      },
    };
  }

  if (method === "tools/list") {
    const visibleTools = auth.scope === "read" ? AGENT_TOOLS.filter((t) => t.readOnly) : AGENT_TOOLS;
    return {
      jsonrpc: "2.0",
      id,
      result: {
        tools: visibleTools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: {
            readOnlyHint: t.readOnly,
            destructiveHint: false,
            idempotentHint: t.readOnly,
          },
        })),
      },
    };
  }

  if (method === "tools/call") {
    const toolName = typeof payload.params?.name === "string" ? payload.params.name : "";
    const toolArgs = (payload.params?.arguments && typeof payload.params.arguments === "object"
      ? payload.params.arguments
      : {}) as Record<string, unknown>;
    try {
      const data = await invokeAgentTool(toolName, toolArgs, auth);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
          structuredContent: typeof data === "object" && data !== null && !Array.isArray(data) ? data : { result: data },
          isError: false,
        },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "工具执行失败";
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: `操作被拦截或失败：${message}` }],
          isError: true,
        },
      };
    }
  }

  if (method === "resources/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        resources: [
          {
            uri: "igem://brief",
            name: "我的工作台全局上下文",
            description: "当前成员身份、分组字典、画布节点、个人待办与未读通知快照",
            mimeType: "application/json",
          },
          {
            uri: "igem://skill",
            name: "iGEM-iZJU Agent 操作手册 (SKILL.md)",
            description: "零探索协作规范与工具速查手册",
            mimeType: "text/markdown",
          },
        ],
      },
    };
  }

  if (method === "resources/read") {
    const uri = typeof payload.params?.uri === "string" ? payload.params.uri : "";
    if (uri === "igem://skill") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          contents: [{ uri, mimeType: "text/markdown", text: buildSkillMarkdown(baseUrl) }],
        },
      };
    }
    if (uri === "igem://brief") {
      try {
        const brief = await invokeAgentTool("get_my_brief", {}, auth);
        return {
          jsonrpc: "2.0",
          id,
          result: {
            contents: [{ uri, mimeType: "application/json", text: JSON.stringify(brief, null, 2) }],
          },
        };
      } catch (error) {
        const msg = error instanceof AgentSecurityError ? error.message : "读取上下文失败";
        return { jsonrpc: "2.0", id, error: { code: -32000, message: msg } };
      }
    }
    return { jsonrpc: "2.0", id, error: { code: -32602, message: `未知资源 URI: ${uri}` } };
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Unsupported MCP method: ${method}` },
  };
}
