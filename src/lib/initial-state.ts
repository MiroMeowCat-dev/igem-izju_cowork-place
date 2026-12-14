import type { State, User } from "./types";
import { sampleFiles } from "./sample-files";
import { hashPassword } from "./auth";

export function initialState(): State {
  const today = new Date().toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const timestamp = new Date().toISOString();
  const state: State = {
    users: ([
      { id: "admin", name: "项目负责人", initials: "AD", role: "admin", group: null, color: "#252a3a" },
      { id: "chen", name: "陈同学", initials: "CH", role: "member", group: "wetlab", color: "#0D9488" },
      { id: "lin", name: "林同学", initials: "LN", role: "member", group: "modeling", color: "#4F46E5" },
      { id: "wu", name: "吴同学", initials: "WU", role: "member", group: "hardware", color: "#D97706" },
      { id: "zhou", name: "周同学", initials: "ZH", role: "member", group: "software", color: "#0284C7" },
      { id: "xu", name: "许同学", initials: "XU", role: "member", group: "media", color: "#DB2777" },
      { id: "zhao", name: "赵同学", initials: "ZA", role: "member", group: "business", color: "#9333EA" },
    ] satisfies Omit<User, "username" | "passwordHash">[]).map((user) => ({ ...user, username: user.id, passwordHash: hashPassword("igem2027") })),
    apiTokens: [],
    authConfig: { passwordRequired: false },
    groups: [
      { id: "wetlab", name: "湿实验", division: "wet", divisionName: "湿组", enabled: true, color: "#0D9488" },
      { id: "modeling", name: "建模", division: "dry", divisionName: "干组", enabled: true, color: "#4F46E5" },
      { id: "hardware", name: "硬件", division: "dry", divisionName: "干组", enabled: true, color: "#D97706" },
      { id: "software", name: "软件", division: "dry", divisionName: "干组", enabled: true, color: "#0284C7" },
      { id: "media", name: "多媒体", division: "hp", divisionName: "HP 组", enabled: true, color: "#DB2777" },
      { id: "business", name: "联络/商业", division: "hp", divisionName: "HP 组", enabled: true, color: "#9333EA" },
    ],
    stages: [
      { id: "construct", name: "质粒构建", subtitle: "序列 · 组装 · 测序", order: 1 },
      { id: "transform", name: "转化验证", subtitle: "菌落 · PCR · 阳性克隆", order: 2 },
      { id: "expression", name: "蛋白表达", subtitle: "诱导 · 电泳 · 纯化", order: 3 },
      { id: "function", name: "功能测试", subtitle: "活性 · 建模 · 复现", order: 4 },
    ],
    tasks: [
      { id: "t1", title: "核对 pET-28a 插入片段测序峰图", description: "确认酶切位点、阅读框与突变位点；记录异常峰。", stageId: "construct", group: "wetlab", priority: "high", status: "open", dueDate: today, capacity: 2, assigneeIds: ["chen"] },
      { id: "t2", title: "挑取阳性克隆并进行菌落 PCR", description: "设置空白与阳性对照，每个克隆独立编号。", stageId: "transform", group: "wetlab", priority: "normal", status: "open", dueDate: today, capacity: 2, assigneeIds: [] },
      { id: "t3", title: "整理 IPTG 诱导梯度 SDS-PAGE 结果", description: "汇总 0.1 / 0.3 / 0.5 mM 条件下目标条带。", stageId: "expression", group: "wetlab", priority: "normal", status: "open", dueDate: today, capacity: 1, assigneeIds: [] },
      { id: "t4", title: "拟合底物浓度与酶活响应曲线", description: "统一空白扣除，给出参数置信区间。", stageId: "function", group: "modeling", priority: "high", status: "open", dueDate: today, capacity: 2, assigneeIds: ["lin"] },
      { id: "t5", title: "校准比色检测模块的 LED 光强", description: "采集暗电流、标准液与重复测量。", stageId: "function", group: "hardware", priority: "normal", status: "open", dueDate: today, capacity: 1, assigneeIds: [] },
      { id: "t6", title: "开发实验数据自动解析与可视化工具", description: "对接云盘 CSV 数据并生成标准拟合图表。", stageId: "function", group: "software", priority: "normal", status: "open", dueDate: today, capacity: 2, assigneeIds: ["zhou"] },
      { id: "t7", title: "制作项目宣传视频分镜与 Wiki 视觉图", description: "同步最新湿实验与硬件结构图到视觉规范。", stageId: "construct", group: "media", priority: "normal", status: "open", dueDate: today, capacity: 1, assigneeIds: [] },
      { id: "t8", title: "整理医院临床专家访谈提纲与赞助方案", description: "汇总 HP 访谈反馈，评估下游商业化落地路径。", stageId: "construct", group: "business", priority: "high", status: "open", dueDate: today, capacity: 2, assigneeIds: ["zhao"] },
    ],
    logs: [
      { id: "l1", title: "菌落 PCR 初筛", content: [{ type: "paragraph", content: [{ type: "text", text: "8 个克隆中 6 个出现预期条带；2 号克隆条带偏弱，待复核。", styles: {} }] }], plainText: "8 个克隆中 6 个出现预期条带；2 号克隆条带偏弱，待复核。", status: "warning", stageId: "transform", group: "wetlab", authorId: "chen", createdAt: timestamp },
      { id: "l2", title: "动力学模型初稿", content: [{ type: "paragraph", content: [{ type: "text", text: "完成初步 Michaelis–Menten 拟合，下一步检查残差。", styles: {} }] }], plainText: "完成初步 Michaelis–Menten 拟合，下一步检查残差。", status: "success", stageId: "function", group: "modeling", authorId: "lin", createdAt: timestamp },
    ],
    canvasNodes: [
      { id: "goal", position: { x: 30, y: 220 }, data: { title: "iGEM-iZJU 项目总目标", notes: "统筹湿组、干组（建模/硬件/软件）与 HP 组（多媒体/联络商业）全流程推进。", group: "software", status: "active", linkedDocIds: ["doc-meeting"], linkedFileIds: [], linkedTaskId: "t6" } },
      { id: "plasmid", position: { x: 330, y: 0 }, data: { title: "质粒设计", notes: "核对载体、插入片段与测序峰图。", group: "wetlab", status: "active", linkedDocIds: ["doc-protocol"], linkedFileIds: ["sample-protocol"], linkedTaskId: "t1" } },
      { id: "pcr", position: { x: 630, y: 0 }, data: { title: "PCR 验证", notes: "设置阳性和阴性对照，记录克隆编号。", group: "wetlab", status: "todo", linkedDocIds: ["doc-protocol"], linkedFileIds: ["sample-protocol"], linkedTaskId: "t2" } },
      { id: "expression", position: { x: 930, y: 0 }, data: { title: "转化与表达", notes: "筛选克隆并比较诱导条件。", group: "wetlab", status: "todo", linkedDocIds: ["doc-protocol"], linkedFileIds: [], linkedTaskId: "t3" } },
      { id: "model", position: { x: 330, y: 170 }, data: { title: "干组 · 数学建模", notes: "拟合动力学参数并评估不确定性。", group: "modeling", status: "active", linkedDocIds: ["doc-model"], linkedFileIds: ["sample-parameters"], linkedTaskId: "t4" } },
      { id: "hardware", position: { x: 330, y: 340 }, data: { title: "干组 · 硬件微流控", notes: "整理物料清单与检测模块校准。", group: "hardware", status: "todo", linkedDocIds: ["doc-bom"], linkedFileIds: ["sample-bom"], linkedTaskId: "t5" } },
      { id: "software", position: { x: 630, y: 240 }, data: { title: "干组 · 软件与协作平台", notes: "构建数据解析工具与团队信息协同底座。", group: "software", status: "active", linkedDocIds: ["doc-meeting"], linkedFileIds: [], linkedTaskId: "t6" } },
      { id: "hp", position: { x: 630, y: 410 }, data: { title: "HP · 多媒体与商业联络", notes: "统筹专家访谈、商业化评估与多媒体视觉呈现。", group: "business", status: "active", linkedDocIds: ["doc-meeting"], linkedFileIds: [], linkedTaskId: "t8" } },
    ],
    canvasEdges: [
      { id: "e-goal-plasmid", source: "goal", target: "plasmid" }, { id: "e-plasmid-pcr", source: "plasmid", target: "pcr" },
      { id: "e-pcr-expression", source: "pcr", target: "expression" }, { id: "e-goal-model", source: "goal", target: "model" },
      { id: "e-goal-hardware", source: "goal", target: "hardware" }, { id: "e-model-software", source: "model", target: "software" },
      { id: "e-hardware-software", source: "hardware", target: "software" }, { id: "e-goal-hp", source: "goal", target: "hp" },
    ],
    docs: [
      { id: "doc-protocol", title: "质粒构建与菌落 PCR Protocol", folder: "实验 SOP", group: "wetlab", content: "目的：确认 pET-28a 插入片段。流程：设计引物、设置阴阳性对照、逐个编号克隆、扩增并记录预期条带。每次实验补充批次和原始结果。", plainText: "质粒构建与菌落 PCR Protocol。设计引物，设置阴阳性对照，编号克隆并记录条带。", linkedFileIds: ["sample-protocol"], authorId: "chen", updatedAt: timestamp },
      { id: "doc-model", title: "酶动力学模型参数说明", folder: "建模", group: "modeling", content: "使用 Michaelis–Menten 模型拟合初速度与底物浓度。记录 Vmax、Km、单位、重复测量和参数置信区间；示例数据仅用于演示。", plainText: "Michaelis–Menten 模型参数说明：Vmax、Km、单位、重复测量和置信区间。", linkedFileIds: ["sample-parameters"], authorId: "lin", updatedAt: timestamp },
      { id: "doc-meeting", title: "全队周会纪要（湿/干/HP）", folder: "会议纪要", group: "software", content: "议题：质粒测序核对、干组软硬件联调、HP 组临床访谈与多媒体视觉排期。", plainText: "全队周会纪要：质粒测序核对、干组软硬件联调、HP 组临床访谈与多媒体排期。", linkedFileIds: [], authorId: "zhou", updatedAt: timestamp },
      { id: "doc-bom", title: "微流控检测模块 BOM", folder: "硬件", group: "hardware", content: "模块：微流控芯片、LED 光源、光电探测器、控制板和标准液。采购前确认规格、数量、供应商与预算。", plainText: "微流控检测模块 BOM：芯片、LED、光电探测器、控制板、标准液。", linkedFileIds: ["sample-bom"], authorId: "wu", updatedAt: timestamp },
    ],
    files: [
      { id: "sample-protocol", name: "菌落PCR记录模板.txt", folder: "实验 SOP", group: "wetlab", mimeType: "text/plain", size: Buffer.byteLength(sampleFiles["sample-protocol.txt"]), storedName: "sample-protocol.txt", uploaderId: "chen", createdAt: timestamp },
      { id: "sample-parameters", name: "建模参数示例.csv", folder: "参数数据", group: "modeling", mimeType: "text/csv", size: Buffer.byteLength(sampleFiles["sample-parameters.csv"]), storedName: "sample-parameters.csv", uploaderId: "lin", createdAt: timestamp },
      { id: "sample-bom", name: "硬件BOM示例.csv", folder: "物料清单", group: "hardware", mimeType: "text/csv", size: Buffer.byteLength(sampleFiles["sample-bom.csv"]), storedName: "sample-bom.csv", uploaderId: "wu", createdAt: timestamp },
    ],
    driveFolders: [
      { group: "wetlab", path: "实验 SOP" },
      { group: "wetlab", path: "测序结果" },
      { group: "modeling", path: "参数数据" },
      { group: "hardware", path: "物料清单" },
      { group: "software", path: "接口文档" },
      { group: "media", path: "视觉素材" },
      { group: "business", path: "访谈与赞助" },
    ],
    calendarEvents: [
      { id: "cal-meeting", title: "全队项目周会", start: `${month}-10T14:00:00`, end: `${month}-10T15:00:00`, kind: "meeting", group: "wetlab", description: "湿组、干组、HP 组同步本周进展。", linkedDocId: "doc-meeting", createdBy: "admin" },
      { id: "cal-pcr", title: "菌落 PCR 排期", start: `${month}-12T09:00:00`, end: `${month}-12T12:00:00`, kind: "experiment", group: "wetlab", linkedDocId: "doc-protocol", linkedFileId: "sample-protocol", createdBy: "chen" },
      { id: "cal-ddl", title: "HP 访谈与多媒体初稿 DDL", start: `${month}-25`, allDay: true, kind: "ddl", group: "media", createdBy: "xu" },
    ],
    notifications: [
      { id: "notice-meeting", title: "本周全队组会", body: "湿组、干组与 HP 组同步本周进展和下周安排；请一键确认是否参加。", targetGroup: "all", senderId: "admin", category: "meeting", linkedType: "calendar", linkedId: "cal-meeting", readBy: [], responses: {}, createdAt: timestamp },
      { id: "notice-recruit", title: "菌落 PCR 实验协助招募", body: "需要同学协助记录克隆编号与电泳结果，感兴趣可直接报名。", targetGroup: "wet", senderId: "chen", category: "recruit", linkedType: "task", linkedId: "t2", readBy: [], responses: {}, createdAt: timestamp },
      { id: "notice-review-example", title: "系统提醒：里程碑审核流程", body: "子任务全部完成后，系统会自动在这里提醒管理员审核对应里程碑。", targetGroup: "all", senderId: "admin", category: "system", linkedType: "canvas", linkedId: "plasmid", readBy: [], responses: {}, createdAt: timestamp },
    ],
    personalPlans: [
      { id: "plan-chen-1", userId: "chen", title: "核对测序峰图并记录异常峰", horizon: "today", done: false, linkedType: "task", linkedId: "t1", createdAt: timestamp },
      { id: "plan-chen-2", userId: "chen", title: "复核菌落 PCR 对照与编号", horizon: "week", done: false, linkedType: "doc", linkedId: "doc-protocol", createdAt: timestamp },
      { id: "plan-lin-1", userId: "lin", title: "检查酶活拟合残差与置信区间", horizon: "today", done: false, linkedType: "task", linkedId: "t4", createdAt: timestamp },
    ],
    messages: [], audits: [], revision: 1,
  };
  const taskLinks: Record<string, string[]> = {
    goal: [], plasmid: ["t1"], pcr: ["t2"], expression: ["t3"],
    model: ["t4"], hardware: ["t5"], software: ["t6"], hp: ["t7", "t8"],
  };
  const progress: Record<string, { authorId: string; text: string }[]> = {
    plasmid: [{ authorId: "chen", text: "已开始核对 pET-28a 插入片段的测序峰图。" }],
    pcr: [{ authorId: "chen", text: "菌落 PCR 初筛记录已归档，待复核对照与克隆编号。" }],
    model: [{ authorId: "lin", text: "完成初步 Michaelis–Menten 拟合，下一步检查残差。" }],
    hardware: [{ authorId: "wu", text: "已整理检测模块物料清单，准备校准 LED 光强。" }],
    software: [{ authorId: "zhou", text: "已确定实验数据解析与可视化工具的输入格式。" }],
    hp: [{ authorId: "zhao", text: "已整理临床专家访谈提纲与赞助方案。" }],
  };
  for (const node of state.canvasNodes) {
    node.data.linkedTaskIds = taskLinks[node.id] ?? [];
    delete node.data.linkedTaskId;
    node.data.progressLog = (progress[node.id] ?? []).map((entry, index) => ({
      id: `${node.id}-progress-${index}`, authorId: entry.authorId, status: "progress", text: entry.text, createdAt: timestamp,
    }));
  }
  return state;
}
