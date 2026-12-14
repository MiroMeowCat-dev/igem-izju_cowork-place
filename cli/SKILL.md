---
name: igem-izju-workspace
description: 通过 Remote MCP 或 CLI 直接读取与更新 iGEM-iZJU 协作平台（画布、任务表、共享文档、云盘、日历、Lab Book、通知与个人工作台）。
---

# iGEM-iZJU Agent 协作操作手册

优先通过 Remote MCP 端点（`<你的网站地址>/api/mcp`，携带 `Authorization: Bearer <IGEM_PAT>`）直连；若客户端不支持 MCP，可使用 `node cli/igem-cli.mjs`。

## 黄金铁律（零探索、零误操作）

1. **首次操作前先调 `get_my_brief`**：一次性获取身份、合法分组字典、画布大节点 ID、我的待办、未读通知与近期文档 ID，禁止猜测 ID。
2. **优先增量追加**：更新实验进展优先调用 `append_node_progress`；改共享文档先 `read_doc_markdown` 再 `upsert_doc_markdown`（服务端自动保留历史快照）。
3. **遵守安全红绿灯**：平台已从接口层禁用删除核心节点/文档/云盘目录；普通成员无法直接完结大节点或发全员紧急通知，会自动转为待管理员审核状态。
4. **保护令牌**：不要将 `IGEM_PAT` 写入文档、日志或聊天记录。

## 全站 19 个 MCP 工具速查

- 总览：`get_my_brief`、`search_workspace`
- 思维画布：`list_canvas_nodes`、`create_canvas_milestone`、`append_node_progress`、`request_node_status_update`
- 多维任务表：`list_tasks`、`create_task`、`claim_or_complete_task`
- 共享文档：`list_docs`、`read_doc_markdown`、`upsert_doc_markdown`
- 共享云盘：`list_drive_files`、`upload_text_file_to_drive`
- 日历与日志：`list_calendar_and_logs`、`create_calendar_event`、`write_lab_log`
- 通知与个人：`send_notification`、`reply_notification`、`manage_personal_plan`

## CLI 快捷用法（备选）

```bash
$env:IGEM_URL = "https://igem.miromeow.xyz"
$env:IGEM_PAT = "igem_pat_xxx"
node cli/igem-cli.mjs brief
node cli/igem-cli.mjs tools
node cli/igem-cli.mjs call append_node_progress '{"nodeId":"n1","text":"PCR 测序验证通过"}'
```
