export function buildSkillMarkdown(baseUrl: string): string {
  const cleanUrl = baseUrl.replace(/\/$/, "");
  return `---
name: igem-izju-workspace
description: 通过 Remote MCP 或 CLI 直接读取与更新 iGEM-iZJU 协作平台（画布、任务表、共享文档、云盘、日历、Lab Book、通知与个人工作台）。
---

# iGEM-iZJU Agent 协作操作手册

你已通过用户的个人访问令牌（PAT）接入 **iGEM-iZJU 团队协作平台**（\`${cleanUrl}/api/mcp\`）。
你的每一次写入都会真实同步到团队工作台，并记在当前用户本人名下，所有在线队友都会实时看到更新。

## 黄金铁律（零探索、零误操作）

1. **任何会话第一次操作前，先调用 \`get_my_brief\`**
   - 一次性拿到：当前用户身份、所属分组、全部合法的 \`group\` ID 字典、画布大节点 ID 列表、我的待办、未读通知和近期文档。
   - **禁止猜测 ID**，一律从 \`get_my_brief\` 或 \`list_*\` 返回值中取真实 ID。
2. **优先增量追加，绝不破坏历史**
   - 更新实验或项目进展时，优先调用 \`append_node_progress\` 往对应画布节点追加一条带时间的进度说明。
   - 修改共享文档时，先 \`read_doc_markdown\` 再用 \`upsert_doc_markdown\` 提交完整更新（服务端会自动保留历史快照，支持一键回滚）。
3. **遵守权限边界与审批流**
   - 普通成员默认只能写入自己所属分组的数据与个人工作台计划；如果尝试将画布节点直接标记为 \`done\` 或发送全员紧急通知，服务端会自动转为「待管理员审核/审批」状态，请向用户如实说明。
   - 平台已从接口层禁用删除节点/删除文档/修改成员权限等高危动作，如用户要求删除核心内容，请引导其在网页端手动操作。
4. **不要暴露令牌**
   - 绝不将用户的 \`IGEM_PAT\` 写入文档、进度说明、日志或公开回复中。

## 常用工具速查

- **全局上下文**：\`get_my_brief\`、\`search_workspace\`
- **思维画布**：\`list_canvas_nodes\`、\`create_canvas_milestone\`、\`append_node_progress\`、\`request_node_status_update\`
- **多维任务表**：\`list_tasks\`、\`create_task\`、\`claim_or_complete_task\`
- **共享文档**：\`list_docs\`、\`read_doc_markdown\`、\`upsert_doc_markdown\`
- **共享云盘**：\`list_drive_files\`、\`upload_text_file_to_drive\`
- **日历 & Lab Book**：\`list_calendar_and_logs\`、\`create_calendar_event\`、\`write_lab_log\`
- **通知 & 个人工作台**：\`send_notification\`、\`reply_notification\`、\`manage_personal_plan\`

## 标准工作流示例

- 用户说「把今天 PCR 成功的结果同步到画布」：
  1. 调 \`get_my_brief\` 找到对应画布节点 ID；
  2. 调 \`append_node_progress\` 写入进展；
  3. 如有需要，顺手调 \`write_lab_log\` 记录详细实验条件。
- 用户说「帮我看看今天有什么要做的」：
  1. 调 \`get_my_brief\`，按优先级整理用户的认领任务、个人计划和未读通知。
`;
}

export function buildMcpConfigJson(baseUrl: string, token: string): string {
  const mcpUrl = `${baseUrl.replace(/\/$/, "")}/api/mcp`;
  return JSON.stringify(
    {
      mcpServers: {
        "igem-izju": {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2,
  );
}

export function buildCodexTomlSnippet(baseUrl: string, token: string): string {
  const mcpUrl = `${baseUrl.replace(/\/$/, "")}/api/mcp`;
  return `[mcp_servers.igem_izju]
url = "${mcpUrl}"
http_headers = { Authorization = "Bearer ${token}" }`;
}

export function buildClaudeCodeCommand(baseUrl: string, token: string): string {
  const mcpUrl = `${baseUrl.replace(/\/$/, "")}/api/mcp`;
  return `claude mcp add --transport http igem-izju "${mcpUrl}" --header "Authorization: Bearer ${token}"`;
}
