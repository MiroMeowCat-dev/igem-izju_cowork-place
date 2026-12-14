import { randomUUID } from "node:crypto";
import type { DivisionId, GroupId, State, TeamNotification, User } from "@/lib/types";
import { callIrisJson } from "./client";
import type { IrisActionKind, IrisActionOption, IrisProposalCard } from "./types";

const GROUP_KEYWORDS: { pattern: RegExp; id: GroupId; label: string }[] = [
  { pattern: /湿组|湿实验|pcr|质粒|转化|菌落|电泳|测序|诱导|培养基/i, id: "wetlab", label: "湿组" },
  { pattern: /建模|模型|仿真|微分方程|参数拟合/i, id: "modeling", label: "建模组" },
  { pattern: /硬件|电路|传感器|pcb|3d打印|嵌入式|单片机/i, id: "hardware", label: "硬件组" },
  { pattern: /软件|前端|后端|网站|wiki代码|部署|api|mcp|服务器/i, id: "software", label: "软件组" },
  { pattern: /多媒体|美工|宣传|海报|视频|拍照|摄影|设计|ui/i, id: "media", label: "多媒体组" },
  { pattern: /商业|联络|赞助|访谈|问卷|hp|调研|外联/i, id: "business", label: "联络/商业组" },
];

const ALLOWED_KINDS: IrisActionKind[] = [
  "reply_schedule_plan",
  "reply_notification",
  "approve_and_archive",
  "create_task",
  "send_notification",
  "create_calendar_event",
  "add_personal_plan",
  "append_node_progress",
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toLocalIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function extractDateTimeHint(text: string, now = new Date()): { start: string; label: string } | null {
  const base = new Date(now);
  let dateMatched = false;

  const explicitDate = text.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  const monthDay = !explicitDate ? text.match(/(\d{1,2})月(\d{1,2})[日号]?/) : null;
  if (explicitDate) {
    base.setFullYear(Number(explicitDate[1]), Number(explicitDate[2]) - 1, Number(explicitDate[3]));
    dateMatched = true;
  } else if (monthDay) {
    base.setMonth(Number(monthDay[1]) - 1, Number(monthDay[2]));
    dateMatched = true;
  } else if (/后天/.test(text)) {
    base.setDate(base.getDate() + 2);
    dateMatched = true;
  } else if (/明天|明日/.test(text)) {
    base.setDate(base.getDate() + 1);
    dateMatched = true;
  } else if (/今天|今晚|今日/.test(text)) {
    dateMatched = true;
  } else {
    const weekdayMap: Record<string, number> = { "日": 0, "天": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6 };
    const wk = text.match(/(下)?(?:周|星期)([一二三四五六日天])/);
    if (wk) {
      const targetDay = weekdayMap[wk[2]];
      let delta = (targetDay - base.getDay() + 7) % 7;
      if (wk[1] === "下") delta += 7;
      else if (delta === 0) delta = 7;
      base.setDate(base.getDate() + delta);
      dateMatched = true;
    }
  }

  let hour: number | null = null;
  let minute = 0;
  const hhmm = text.match(/(\d{1,2})[:：](\d{2})/);
  const chineseHour = !hhmm ? text.match(/(上午|早上|中午|下午|晚上|晚)?\s*([0-9一二两三四五六七八九十]{1,2})\s*点(半|([0-5]?\d)分?)?/) : null;
  if (hhmm) {
    hour = Number(hhmm[1]);
    minute = Number(hhmm[2]);
  } else if (chineseHour) {
    const cnMap: Record<string, number> = { "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10, "十一": 11, "十二": 12 };
    const rawH = chineseHour[2];
    let parsed = /^\d+$/.test(rawH) ? Number(rawH) : (cnMap[rawH] ?? NaN);
    if (!Number.isNaN(parsed)) {
      const period = chineseHour[1] ?? "";
      if ((period === "下午" || period === "晚上" || period === "晚") && parsed < 12) parsed += 12;
      hour = parsed;
      minute = chineseHour[3] === "半" ? 30 : chineseHour[4] ? Number(chineseHour[4]) : 0;
    }
  }

  if (!dateMatched && hour === null) return null;
  const datePart = toLocalIsoDate(base);
  if (hour !== null && hour >= 0 && hour <= 23) {
    return { start: `${datePart}T${pad2(hour)}:${pad2(minute)}:00`, label: `${datePart.slice(5)} ${pad2(hour)}:${pad2(minute)}` };
  }
  return { start: datePart, label: datePart.slice(5) };
}

function detectGroups(text: string, fallback: GroupId): { groups: GroupId[]; target: GroupId | DivisionId | "all"; label: string } {
  if (/全员|全体|全队|大家/.test(text) && !GROUP_KEYWORDS.some((g) => g.pattern.test(text))) {
    return { groups: [fallback], target: "all", label: "全员" };
  }
  const matched = GROUP_KEYWORDS.filter((item) => item.pattern.test(text));
  if (matched.length === 1) {
    return { groups: [matched[0].id], target: matched[0].id, label: matched[0].label };
  }
  if (matched.length > 1) {
    return { groups: matched.map((m) => m.id), target: "all", label: matched.map((m) => m.label).join(" & ") };
  }
  if (/干组/.test(text)) return { groups: ["software"], target: "dry", label: "干组" };
  if (/hp组/i.test(text)) return { groups: ["business"], target: "hp", label: "HP 组" };
  return { groups: [fallback], target: fallback, label: GROUP_KEYWORDS.find((g) => g.id === fallback)?.label ?? "本组" };
}

function isRelevantNotice(n: TeamNotification, state: State, actor: User): boolean {
  const division = state.groups.find((g) => g.id === actor.group)?.division;
  return (
    actor.role === "admin" ||
    n.targetGroup === "all" ||
    n.targetGroup === actor.group ||
    n.targetGroup === division
  );
}

export function buildProactiveCards(state: State, actor: User): IrisProposalCard[] {
  const cards: IrisProposalCard[] = [];
  const now = new Date();
  const actorGroup: GroupId = actor.group ?? "wetlab";

  // 1. 场景：待回执通知 -> 「一键三连」提案卡
  const pendingNotices = state.notifications
    .filter((n) => isRelevantNotice(n, state, actor) && n.category !== "system" && !n.responses?.[actor.id])
    .slice(0, 2);

  for (const notice of pendingNotices) {
    const dt = extractDateTimeHint(`${notice.title} ${notice.body}`, now);
    const isMeeting = notice.category === "meeting" || /开会|例会|彩排|答辩|汇报|培训|拍照|集合/.test(`${notice.title} ${notice.body}`);
    const responseLabel = notice.category === "recruit" ? "报名参与" : isMeeting ? "确认参加" : "已收到";
    const comboLabel = isMeeting || dt
      ? `${responseLabel} + 加日历 + 加今日计划`
      : `${responseLabel} + 加今日计划`;

    cards.push({
      id: `notice_combo:${notice.id}`,
      category: "notice_combo",
      title: notice.title,
      summary: dt ? `识别到时间 ${dt.label}，可一键同步回执、日历与今日待办` : "待你回复的团队通知，可一键回执并加入今日计划",
      source: "rule",
      options: [
        {
          id: `opt_combo_${notice.id}`,
          label: comboLabel,
          kind: "reply_schedule_plan",
          primary: true,
          payload: {
            notificationId: notice.id,
            response: responseLabel,
            addCalendar: Boolean(isMeeting || dt),
            calendarStart: dt?.start ?? toLocalIsoDate(now),
            calendarKind: isMeeting ? "meeting" : "arrangement",
            planTitle: notice.title,
            group: actorGroup,
          },
        },
        {
          id: `opt_ack_${notice.id}`,
          label: `仅回复「${responseLabel}」`,
          kind: "reply_notification",
          payload: {
            notificationId: notice.id,
            response: responseLabel,
          },
        },
      ],
    });
  }

  // 2. 场景：管理员待审核里程碑 -> 「一键审核通过 + 沉淀共享文档」
  if (actor.role === "admin") {
    const reviewNode = state.canvasNodes.find((n) => n.data.status === "pending_review");
    if (reviewNode) {
      cards.push({
        id: `review_archive:${reviewNode.id}`,
        category: "review_archive",
        title: `里程碑待审：${reviewNode.data.title}`,
        summary: "该节点下子任务已推进完成，可一键审核通过并将进度汇总归档为共享文档",
        source: "rule",
        options: [
          {
            id: `opt_approve_doc_${reviewNode.id}`,
            label: "审核通过 + 存为阶段总结文档",
            kind: "approve_and_archive",
            primary: true,
            payload: { nodeId: reviewNode.id, archiveDoc: true },
          },
          {
            id: `opt_approve_only_${reviewNode.id}`,
            label: "仅审核通过",
            kind: "approve_and_archive",
            payload: { nodeId: reviewNode.id, archiveDoc: false },
          },
        ],
      });
    }
  }

  // 3. 场景：异常实验日志 -> 「一键建高优复检任务」
  const anomalyLog = state.logs.find(
    (log) =>
      (log.status === "failed" || log.status === "warning") &&
      (actor.role === "admin" || log.group === actor.group) &&
      !state.tasks.some((t) => t.title.includes(log.title) && t.status === "open"),
  );
  if (anomalyLog) {
    const tomorrow = new Date(now.getTime() + 86_400_000);
    cards.push({
      id: `anomaly_recheck:${anomalyLog.id}`,
      category: "anomaly_recheck",
      title: `实验异常：${anomalyLog.title}`,
      summary: `检测到 ${anomalyLog.status === "failed" ? "失败" : "异常"} 实验日志，建议尽快安排复检并同步同组`,
      source: "rule",
      options: [
        {
          id: `opt_recheck_${anomalyLog.id}`,
          label: "一键建高优复检任务",
          kind: "create_task",
          primary: true,
          payload: {
            title: `复检排查：${anomalyLog.title}`,
            description: `源自异常日志（${anomalyLog.id}）：${anomalyLog.plainText.slice(0, 180)}`,
            group: anomalyLog.group,
            priority: "high",
            dueDate: toLocalIsoDate(tomorrow),
            stageId: anomalyLog.stageId,
          },
        },
        {
          id: `opt_notify_anomaly_${anomalyLog.id}`,
          label: "通知本组协同排查",
          kind: "send_notification",
          payload: {
            title: `实验异常协同排查：${anomalyLog.title}`,
            body: `实验室记录到异常情况：${anomalyLog.plainText.slice(0, 160)}，请同组同学协助核查原因。`,
            targetGroup: anomalyLog.group,
            category: "urgent",
          },
        },
      ],
    });
  }

  // 4. 场景：48 小时内临期且无人认领的高优任务 -> 「一键发小组提醒」
  const soonDeadline = now.getTime() + 48 * 3_600_000;
  const urgentUnclaimed = state.tasks.find(
    (t) =>
      t.status === "open" &&
      t.assigneeIds.length === 0 &&
      Boolean(t.dueDate) &&
      Date.parse(`${t.dueDate}T23:59:59Z`) <= soonDeadline &&
      Date.parse(`${t.dueDate}T23:59:59Z`) >= now.getTime() - 86_400_000 &&
      (actor.role === "admin" || t.group === actor.group),
  );
  if (urgentUnclaimed) {
    cards.push({
      id: `ddl_alert:${urgentUnclaimed.id}`,
      category: "ddl_alert",
      title: `临期未认领：${urgentUnclaimed.title}`,
      summary: `截止日期 ${urgentUnclaimed.dueDate} 已临近但尚无人认领`,
      source: "rule",
      options: [
        {
          id: `opt_recruit_${urgentUnclaimed.id}`,
          label: "向对应小组发认领提醒",
          kind: "send_notification",
          primary: true,
          payload: {
            title: `临期任务急需认领：${urgentUnclaimed.title}`,
            body: `该任务将于 ${urgentUnclaimed.dueDate} 截止，目前暂无人认领，请有空余时间的同学尽快认领推进。`,
            targetGroup: urgentUnclaimed.group,
            category: "recruit",
          },
        },
      ],
    });
  }

  return cards.slice(0, 4);
}

function buildRuleParsedCard(state: State, actor: User, rawText: string): IrisProposalCard {
  const now = new Date();
  const actorGroup: GroupId = actor.group ?? "wetlab";
  const dt = extractDateTimeHint(rawText, now);
  const groupInfo = detectGroups(rawText, actorGroup);
  const shortTitle = rawText.replace(/\s+/g, " ").trim().slice(0, 34);
  const options: IrisActionOption[] = [];

  const wantsMeetingOrCalendar = Boolean(dt) || /开会|例会|彩排|答辩|拍照|实验|排期|日程|日历|明天|后天|周[一二三四五六日天]/.test(rawText);
  const wantsNotify = /通知|提醒|大家|全体|全员|告诉|记得|来|带/.test(rawText) || groupInfo.groups.length > 1;
  const wantsTask = /准备|完成|任务|提交|整理|排查|复检|顺便|需要|负责|做/.test(rawText);
  const wantsProgress = /进度|进展|完成|测序|跑通|通过|节点/.test(rawText);

  if (wantsNotify) {
    options.push({
      id: `opt_ntf_${randomUUID().slice(0, 6)}`,
      label: `发通知给 ${groupInfo.label}${dt ? `（${dt.label}）` : ""}`,
      kind: "send_notification",
      primary: true,
      payload: {
        title: shortTitle,
        body: rawText.trim(),
        targetGroup: groupInfo.target,
        category: wantsMeetingOrCalendar ? "meeting" : "announcement",
      },
    });
  }

  if (wantsMeetingOrCalendar) {
    options.push({
      id: `opt_cal_${randomUUID().slice(0, 6)}`,
      label: `写入日历：${dt ? dt.label : "近期"} ${shortTitle.slice(0, 14)}`,
      kind: "create_calendar_event",
      primary: options.length === 0,
      payload: {
        title: shortTitle,
        start: dt?.start ?? toLocalIsoDate(now),
        kind: /实验|pcr|转化|样本/i.test(rawText) ? "experiment" : "meeting",
        group: groupInfo.groups[0] ?? actorGroup,
        description: rawText.trim(),
      },
    });
  }

  if (wantsTask) {
    const taskClause = rawText.match(/(?:顺便|记得|需要|请)(?:把)?([^，。；！\n]{3,32})/)?.[1] ?? shortTitle;
    options.push({
      id: `opt_task_${randomUUID().slice(0, 6)}`,
      label: `建任务（${GROUP_KEYWORDS.find((g) => g.id === groupInfo.groups[0])?.label ?? "本组"}）：${taskClause.slice(0, 16)}`,
      kind: "create_task",
      primary: options.length === 0,
      payload: {
        title: taskClause.trim(),
        description: rawText.trim(),
        group: groupInfo.groups[0] ?? actorGroup,
        priority: /紧急|高优|立刻|马上|答辩/.test(rawText) ? "high" : "normal",
        dueDate: dt ? dt.start.slice(0, 10) : null,
      },
    });
  }

  if (wantsProgress && state.canvasNodes.length > 0 && options.length < 3) {
    const matchedNode =
      state.canvasNodes.find((n) => rawText.includes(n.data.title) || n.data.group === groupInfo.groups[0]) ??
      state.canvasNodes[0];
    options.push({
      id: `opt_prog_${randomUUID().slice(0, 6)}`,
      label: `追加到画布节点「${matchedNode.data.title.slice(0, 12)}」`,
      kind: "append_node_progress",
      payload: {
        nodeId: matchedNode.id,
        text: rawText.trim(),
        status: /失败|异常|报错|卡住/.test(rawText) ? "issue" : /完成|通过|成功/.test(rawText) ? "completed" : "progress",
      },
    });
  }

  if (options.length < 2) {
    options.push({
      id: `opt_plan_${randomUUID().slice(0, 6)}`,
      label: `加入我的今日计划`,
      kind: "add_personal_plan",
      primary: options.length === 0,
      payload: {
        title: shortTitle,
        horizon: /本周|这周/.test(rawText) ? "week" : /以后|后续/.test(rawText) ? "later" : "today",
        note: rawText.trim(),
      },
    });
  }

  return {
    id: `parsed:${randomUUID().slice(0, 8)}`,
    category: "parsed_intent",
    title: "Iris 已为你拆解出可执行选项",
    summary: "点击下方按钮即可直接联动对应模块，无需手动切页填表：",
    source: "rule",
    options: options.slice(0, 3),
  };
}

export async function parseMessageToOptions(state: State, actor: User, rawText: string): Promise<IrisProposalCard> {
  const ruleCard = buildRuleParsedCard(state, actor, rawText);
  const today = toLocalIsoDate(new Date());

  const context = {
    today,
    actor: { name: actor.name, role: actor.role, group: actor.group ?? "wetlab" },
    groups: state.groups.map((g) => ({ id: g.id, name: g.name, division: g.division })),
    canvasNodes: state.canvasNodes.slice(0, 12).map((n) => ({ id: n.id, title: n.data.title, group: n.data.group })),
  };

  const aiParsed = await callIrisJson<{
    summary?: string;
    options?: { label?: string; kind?: string; primary?: boolean; payload?: Record<string, unknown> }[];
  }>({
    userId: actor.id,
    system: [
      "你是 iGEM-iZJU 协作平台的 Iris 编排引擎。严禁输出闲聊，必须只输出严格 JSON。",
      "根据用户输入的一段话和真实上下文，拆解出 1 到 3 个最贴合的一键执行按钮。",
      "kind 只能从以下白名单中选：send_notification, create_calendar_event, create_task, add_personal_plan, append_node_progress。",
      "严格使用上下文里真实存在的 group ID 和 canvasNodes ID，不得编造 ID。",
      '输出格式：{"summary":"一句话说明","options":[{"label":"简短按钮文案(<=24字)","kind":"...","primary":true,"payload":{...}}]}',
      "各 kind 必填 payload：",
      "- send_notification: { title, body, targetGroup(all|wet|dry|hp|具体groupId), category(announcement|meeting|recruit|urgent) }",
      "- create_calendar_event: { title, start(YYYY-MM-DD或YYYY-MM-DDTHH:mm:00), kind(meeting|experiment|arrangement|ddl), group, description }",
      "- create_task: { title, description, group, priority(low|normal|high), dueDate(YYYY-MM-DD或null) }",
      "- add_personal_plan: { title, horizon(today|week|later), note }",
      "- append_node_progress: { nodeId, text, status(progress|issue|completed) }",
    ].join("\n"),
    prompt: `上下文：${JSON.stringify(context)}\n用户输入：${rawText}`,
  });

  if (!aiParsed || !Array.isArray(aiParsed.options)) {
    return ruleCard;
  }

  const sanitized: IrisActionOption[] = [];
  for (const item of aiParsed.options.slice(0, 3)) {
    if (!item || typeof item.label !== "string" || !item.label.trim()) continue;
    if (!ALLOWED_KINDS.includes(item.kind as IrisActionKind)) continue;
    if (!item.payload || typeof item.payload !== "object") continue;
    if (item.kind === "append_node_progress") {
      const nodeId = String(item.payload.nodeId ?? "");
      if (!state.canvasNodes.some((n) => n.id === nodeId)) continue;
    }
    sanitized.push({
      id: `opt_ai_${randomUUID().slice(0, 6)}`,
      label: item.label.trim().slice(0, 32),
      kind: item.kind as IrisActionKind,
      primary: Boolean(item.primary),
      payload: item.payload,
    });
  }

  if (!sanitized.length) return ruleCard;
  if (!sanitized.some((o) => o.primary)) sanitized[0].primary = true;

  return {
    id: `parsed:${randomUUID().slice(0, 8)}`,
    category: "parsed_intent",
    title: "Iris 已为你拆解出可执行选项",
    summary: typeof aiParsed.summary === "string" && aiParsed.summary.trim() ? aiParsed.summary.trim().slice(0, 80) : ruleCard.summary,
    source: "ai",
    options: sanitized,
  };
}
