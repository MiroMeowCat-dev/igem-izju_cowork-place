#!/usr/bin/env node
import { Command } from "commander";

const program = new Command();
const baseUrl = (process.env.IGEM_URL ?? "http://localhost:3000").replace(/\/$/, "");
const token = process.env.IGEM_PAT;

async function mcpRpc(method, params = {}) {
  if (!token) throw new Error("请先设置环境变量 IGEM_PAT（在网页右上角「连接我的 AI」中生成）");
  const response = await fetch(`${baseUrl}/api/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params }),
  });
  const body = await response.json();
  if (!response.ok || body.error) {
    throw new Error(body.error?.message ?? `请求失败 (${response.status})`);
  }
  return body.result;
}

async function callTool(name, args = {}) {
  const result = await mcpRpc("tools/call", { name, arguments: args });
  const text = result?.content?.[0]?.text ?? JSON.stringify(result, null, 2);
  if (result?.isError) throw new Error(text);
  return text;
}

program.name("igem").description("iGEM-iZJU Agent 命令行通道（直连 Remote MCP）").version("1.0.0");

program.command("brief").description("一键获取我的全局上下文、待办与画布节点目录").action(async () => {
  console.log(await callTool("get_my_brief"));
});

program.command("tools").description("列出当前令牌可用的所有 MCP 工具").action(async () => {
  const res = await mcpRpc("tools/list");
  for (const tool of res.tools ?? []) {
    console.log(`${tool.name}\t${tool.description}`);
  }
});

program.command("call").description("调用任意 MCP 工具")
  .argument("<tool-name>", "工具名，如 append_node_progress")
  .argument("[json-args]", "JSON 参数对象", "{}")
  .action(async (toolName, jsonArgs) => {
    const parsed = JSON.parse(jsonArgs);
    console.log(await callTool(toolName, parsed));
  });

program.command("tasks").description("查看任务")
  .option("--group <id>", "按分组筛选")
  .option("--mine", "仅看我认领的任务")
  .action(async (opts) => {
    console.log(await callTool("list_tasks", { group: opts.group, onlyMine: Boolean(opts.mine) }));
  });

program.command("progress").description("向画布节点追加进度说明")
  .requiredOption("--node <id>", "画布节点 ID")
  .requiredOption("--text <text>", "进度内容")
  .option("--status <status>", "progress / issue / completed", "progress")
  .action(async (opts) => {
    console.log(await callTool("append_node_progress", { nodeId: opts.node, text: opts.text, status: opts.status }));
  });

program.command("log").description("写入 Lab Book 实验日志")
  .requiredOption("--title <text>", "标题")
  .requiredOption("--text <text>", "正文")
  .option("--status <status>", "success / warning / failed", "success")
  .option("--group <id>", "所属分组")
  .action(async (opts) => {
    console.log(await callTool("write_lab_log", { title: opts.title, text: opts.text, status: opts.status, group: opts.group }));
  });

program.parseAsync(process.argv).catch((error) => {
  console.error("错误：" + error.message);
  process.exitCode = 1;
});
