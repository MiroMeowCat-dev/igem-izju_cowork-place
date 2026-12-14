# iGEM-iZJU · 科研团队一体化协作平台

面向约 30 人 iGEM 团队（湿组 / 干组〔建模·硬件·软件〕/ HP 组〔多媒体·联络/商业〕）打造的低负担、强视觉、双层 AI 驱动的科研协作工作台。

---

## 核心特性

1. **7 大联动协作模块**
   - **思维画布**：全屏实验流程思维导图、可折叠子任务节点、实时进度说明、左上角多色分段加权进度条（3 大组 × 6 小组）
   - **多维任务表**：表格/看板双视图、3 档重要性权重（高×3 / 中×2 / 低×1）、人数上限与认领人头像、DDL 自动投影到日历
   - **共享文档**：富文本（Tiptap v3）与 `.md` 双向导入导出、自动保存、支持挂载云盘文件
   - **共享云盘**：按小组隔离的 Finder 风格文件管理、真实上传与下载
   - **共享日历 & Lab Book**：FullCalendar 日程管理、实验日志与异常预警
   - **通知与回执**：按全员/大组/小组定向推送，支持「确认参加 / 一键报名 / 已知晓」快捷回执
   - **个人工作台**：本人待办、个人计划、我的进度贡献（与团队进度共享加权算法但 UI 解耦；管理员可在后台查看全队进度驱动贡献榜）
2. **双层 AI 架构（告别“尴尬聊天框”）**
   - **内层 · Iris 主动编排引擎（`src/lib/server-ai/`）**：
     - 右上角 Iris 伴侣浮窗主动呈递「通知一键三连（回执 + 写日历 + 加今日计划）」、「里程碑一键审核并归档为共享文档」、「异常日志一键建高优复检任务」；
     - 粘贴杂乱消息直接拆出 1~3 个跨模块可执行按钮；
     - 管理员后台「AI 引擎与用量」支持热更换 API Key（DeepSeek / 阿里云百炼 / OpenAI）、切模型、测连通性与 Token 监控。
   - **外层 · 全员自带 Agent 接入（`src/lib/agent-bridge/` + `/api/mcp`）**：
     - 标准 Streamable HTTP Remote MCP（19 个零探索工具），个人中心一键生成长期有效 PAT 并复制 **MCP JSON / Codex TOML / Claude Code** 配置；
     - 5 层安全防线：PAT 分级（只读/读写）、红绿灯禁删核心数据、分组边界校验、单令牌限流 + 管理员一键熔断、文档修改前自动快照回滚。

---

## 项目架构

```text
igem-izju/
├── src/
│   ├── app/
│   │   ├── page.tsx                  # 应用主入口与空间切换
│   │   ├── layout.tsx                # 根布局
│   │   ├── *.css                     # 视觉样式（纸墨鸢尾 / 轨道 / 排版）
│   │   └── api/                      # 25 个全栈 API 路由
│   │       ├── mcp/                  # Remote MCP (JSON-RPC 2.0) 端点
│   │       ├── agent-bridge/         # 个人令牌、快照回滚与熔断管理
│   │       ├── proactive/            # Iris 主动提案与消息拆解执行
│   │       ├── admin/ai-config/      # 管理员在线 AI 引擎热配置与用量监控
│   │       └── ...                   # canvas / docs / drive / calendar / tasks / auth / events(SSE)
│   ├── components/
│   │   ├── workspaces/               # 7 大协作模块工作区
│   │   ├── DotCompanion.tsx          # 右上角 Iris 桌宠与主动提案浮窗
│   │   ├── AgentConnectPanel.tsx     # 一键复制 MCP 配置与快照回滚面板
│   │   ├── AdminAiPanel.tsx          # 管理员 AI 引擎热配置与用量监控面板
│   │   ├── OrbitalHub.tsx            # 空间轨道首页导航
│   │   └── ButterflyEntrance.tsx     # 入场动画与过渡
│   └── lib/
│       ├── agent-bridge/             # 外层 Agent 接入引擎（security / tools / mcp-handler / skill-generator）
│       ├── server-ai/                # 内层 Iris 编排引擎（client / orchestrator / executor / types）
│       ├── progress.ts               # 统一加权进度与贡献算法
│       ├── store.ts                  # PostgreSQL (Prisma) / 本地 JSON 双模式持久化
│       └── auth.ts                   # scrypt 密码哈希、HMAC Session 与数据脱敏
├── cli/                              # 本地命令行兜底通道与 SKILL.md
├── prisma/                           # PostgreSQL 数据库 Schema
├── Dockerfile                        # 生产构建镜像（Node 22 Slim）
├── docker-compose.yml                # PostgreSQL + Web + Caddy 自动 HTTPS 编排
└── Caddyfile                         # 域名反向代理与自动 SSL 配置
```

---

## 本地运行

```bash
npm install
npm run dev
```

打开 `http://localhost:3000`（Windows 也可直接双击 `启动_iGEM-iZJU.bat`）。
- 默认开启免密姓名进入（如输入 `admin` 进入管理员视角，或直接点选预设成员）。
- 管理员可在左下角 `设置 → 管理与贡献 → AI 引擎与用量` 直接在线配置 DeepSeek / OpenAI API Key，无需改环境变量。

---

## 服务器一键部署（Docker Compose + 自动 HTTPS）

```bash
git clone <你的仓库地址> igem-izju
cd igem-izju
cp .env.example .env
# 可按需编辑 .env 修改 POSTGRES_PASSWORD、SESSION_SECRET，并将 COOKIE_SECURE 设为 "true"
docker compose up -d --build
```

后续更新只需在服务器执行：

```bash
git pull && docker compose up -d --build
```
