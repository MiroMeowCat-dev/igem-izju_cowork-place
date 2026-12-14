"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, CalendarPlus, Check, Copy, FileText, Link2, Plus, Sparkles, Trash2 } from "lucide-react";
import { AgentConnectPanel } from "@/components/AgentConnectPanel";
import { GlassModal } from "@/components/liquid-glass";
import { computeContributions } from "@/lib/progress";
import type { PersonalPlanItem, TeamNotification } from "@/lib/types";
import { downloadHref, type WorkspaceProps } from "./shared";

type Horizon = PersonalPlanItem["horizon"];
type LinkedType = NonNullable<PersonalPlanItem["linkedType"]>;
type AiResult = { mode: string; brief?: string; suggestions?: Pick<PersonalPlanItem, "title" | "horizon" | "note" | "linkedType" | "linkedId">[]; title?: string; summary?: string; message?: string; source?: string };
const horizons: { id: Horizon; label: string }[] = [{ id: "today", label: "今日聚焦" }, { id: "week", label: "本周计划" }, { id: "later", label: "后续安排" }];
const linkedTypes: { id: LinkedType; label: string }[] = [{ id: "task", label: "任务" }, { id: "doc", label: "文档" }, { id: "file", label: "文件" }, { id: "canvas", label: "画布" }, { id: "calendar", label: "日程" }];

export function PersonalWorkspace({ state, actorId, request, runAction, openDoc, openModule, notify }: WorkspaceProps) {
  const [horizon, setHorizon] = useState<Horizon>("today");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [linkedType, setLinkedType] = useState<"" | LinkedType>("");
  const [linkedId, setLinkedId] = useState("");
  const [busy, setBusy] = useState(false);
  const [today, setToday] = useState("");
  const [schedule,setSchedule]=useState<PersonalPlanItem|null>(null);
  const [scheduleDate,setScheduleDate]=useState("");
  const [weekEnd, setWeekEnd] = useState("");
  const [aiResult, setAiResult] = useState<AiResult | null>(null);
  const [command, setCommand] = useState("");
  useEffect(() => { const now = new Date(); setToday(now.toLocaleDateString("sv-SE")); now.setDate(now.getDate()+7); setWeekEnd(now.toLocaleDateString("sv-SE")); }, []);

  const actor = state.currentUser;
  const contribution = computeContributions(state)[actorId];
  const division = state.groups.find((group) => group.id === actor.group)?.division;
  const plans = (state.personalPlans ?? []).filter((item) => item.userId === actorId);
  const visiblePlans = plans.filter((item) => item.horizon === horizon);
  const mine = state.tasks.filter((item) => item.assigneeIds.includes(actorId) && item.status === "open");
  const available = state.tasks.filter((item) => item.group === actor.group && item.status === "open" && !item.assigneeIds.includes(actorId) && item.assigneeIds.length < item.capacity);
  const inbox = state.notifications.filter((item) => item.targetGroup === "all" || item.targetGroup === actor.group || item.targetGroup === division || actor.role === "admin");
  const pendingNotices = inbox.filter((item) => !item.readBy.includes(actorId) || (item.category !== "system" && !item.responses?.[actorId]));
  const reviews = actor.role === "admin" ? state.canvasNodes.filter((item) => item.data.status === "pending_review") : [];
  const upcomingEvents = state.calendarEvents.filter((item) => item.kind!=="log" && today && item.start.slice(0, 10) >= today && item.start.slice(0, 10) <= weekEnd && (actor.role === "admin" || item.group === actor.group || item.createdBy === actorId || state.notifications.some((notice) => notice.linkedType === "calendar" && notice.linkedId === item.id && notice.targetGroup === "all"))).sort((left, right) => left.start.localeCompare(right.start)).slice(0, 3);
  const dueTasks = state.tasks.filter((item) => today && item.status === "open" && item.dueDate && item.dueDate >= today && item.dueDate <= weekEnd && (item.assigneeIds.includes(actorId) || item.group === actor.group)).slice(0, 3);
  const myDocs = state.docs.filter((item) => item.authorId === actorId || item.group === actor.group || state.tasks.some((task) => task.assigneeIds.includes(actorId) && task.linkedDocIds?.includes(item.id))).slice(0, 4);
  const myFiles = state.files.filter((item) => item.uploaderId === actorId || state.tasks.some((task) => task.assigneeIds.includes(actorId) && task.linkedFileIds?.includes(item.id)) || state.docs.some((doc) => doc.authorId === actorId && doc.linkedFileIds.includes(item.id))).slice(0, 4);
  const linkedItems = linkedType === "task" ? state.tasks.map((item) => ({ id: item.id, label: item.title })) : linkedType === "doc" ? state.docs.map((item) => ({ id: item.id, label: item.title })) : linkedType === "file" ? state.files.map((item) => ({ id: item.id, label: item.name })) : linkedType === "canvas" ? state.canvasNodes.map((item) => ({ id: item.id, label: item.data.title })) : linkedType === "calendar" ? state.calendarEvents.filter(e=>e.kind!=="log").map((item) => ({ id: item.id, label: item.title })) : [];

  const act = async (operation: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try { await operation(); notify(success); } catch (error) { notify(error instanceof Error ? error.message : "操作失败"); } finally { setBusy(false); }
  };
  const addPlan = async () => {
    if (!title.trim()) return;
    await act(async () => { await request("/api/personal-plans", "POST", { title, horizon, note, ...(linkedType && linkedId ? { linkedType, linkedId } : {}) }); setTitle(""); setNote(""); setLinkedType(""); setLinkedId(""); }, "已加入个人计划");
  };
  const openLink = (type?: LinkedType, id?: string) => {
    if (!type || !id) return;
    if (type === "doc") openDoc(id);
    else if (type === "file") window.location.href = downloadHref(id);
    else if (type === "canvas") { sessionStorage.setItem("canvas:focus-node", id); openModule("canvas"); }
    else openModule(type === "task" ? "table" : "calendar");
  };
  const syncCalendar = (item: PersonalPlanItem) => act(async()=>{
    await request("/api/calendar","POST",{title:item.title,start:scheduleDate,allDay:true,kind:"arrangement",sourcePlanId:item.id,group:actor.group??"software",description:"来自"+actor.name+"的个人计划"});
    setSchedule(null);
  },"已加入共享日历");
  const respond = (item: TeamNotification, response: string) => act(async () => {
    if (item.category === "recruit" && response === "已报名" && item.linkedType === "task" && item.linkedId && !state.tasks.find((task) => task.id === item.linkedId)?.assigneeIds.includes(actorId)) {
      const claimed = await runAction("claimTask", { taskId: item.linkedId });
      if (!claimed) throw new Error("任务认领失败");
    }
    await request("/api/notifications", "PATCH", { id: item.id, response });
  }, "回执已记录");
  const askAi = (mode: "plan_today" | "weekly_summary" | "command") => act(async () => {
    const result = await request<AiResult>("/api/personal-ai", "POST", { mode, ...(mode === "command" ? { command } : {}) });
    setAiResult(result);
    if (mode === "command") setCommand("");
  }, "个人助手已更新");
  const importSuggestion = (item: NonNullable<AiResult["suggestions"]>[number]) => act(() => request("/api/personal-plans", "POST", item), "已导入今日计划");
  const saveSummary = () => { if (aiResult?.summary) void act(async () => { const result = await request<{ doc: { id: string } }>("/api/docs", "POST", { title: aiResult.title, folder: "个人进展", group: actor.group ?? "software", content: aiResult.summary, plainText: aiResult.summary, linkedFileIds: [] }); openDoc(result.doc.id); }, "已存为共享文档"); };
  const [agentOpen, setAgentOpen] = useState(false);
  return <div className="personal-workspace module-content">
    <GlassModal open={agentOpen} onClose={() => setAgentOpen(false)} className="profile-modal">
      <div className="modal-heading"><div><span className="section-index">REMOTE MCP</span><h2>连接我的本地 AI</h2></div><button className="icon-close" onClick={() => setAgentOpen(false)}>×</button></div>
      <AgentConnectPanel notify={notify} />
    </GlassModal>
    {schedule&&<div className="modal-scrim"><div className="glass-modal" role="dialog" aria-label="加入共享日历">
      <div className="modal-heading"><h2>加入共享日历</h2><button className="icon-close" onClick={()=>setSchedule(null)}>×</button></div>
      <p>{schedule.title}</p><label className="field-label">安排日期<input type="date" value={scheduleDate} onChange={e=>setScheduleDate(e.target.value)}/></label>
      <p>团队将看到这项全天安排。不会同步个人备注，任务截止日期不变。</p>
      <div className="modal-footer"><button className="glass-button primary-button" disabled={busy||!scheduleDate} onClick={()=>void syncCalendar(schedule)}>确认加入</button></div>
    </div></div>}
    <div className="personal-grid"><div className="personal-main">
      <section className="personal-card glass-surface"><div className="personal-card-head"><div><span className="section-index">01 / EXECUTE</span><h2>个人计划</h2></div><button className="personal-text-button" onClick={e=>{const details=e.currentTarget.closest("section")!.querySelector("details")!;details.open=!details.open;if(details.open)details.querySelector("input")?.focus();}}><Plus size={15}/> 新建计划</button></div><div className="personal-tabs" role="tablist" aria-label="个人计划时段">{horizons.map((item) => <button key={item.id} role="tab" aria-selected={horizon === item.id} className={horizon === item.id ? "active" : ""} onClick={() => setHorizon(item.id)}>{item.label}<small>{plans.filter((plan) => plan.horizon === item.id && !plan.done).length}</small></button>)}</div><details className="plan-add"><summary>＋ 新建计划</summary><form className="personal-entry" onSubmit={(event) => { event.preventDefault(); void addPlan(); }}><input aria-label="计划内容" placeholder="下一件要做的事…" value={title} onChange={(event) => setTitle(event.target.value)} /><select aria-label="计划时段" value={horizon} onChange={(event) => setHorizon(event.target.value as Horizon)}>{horizons.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select><button className="glass-button primary-button" disabled={busy || !title.trim()} type="submit"><Plus size={15} /> 添加</button><input className="personal-note-input" aria-label="计划备注" placeholder="备注（可选）" value={note} onChange={(event) => setNote(event.target.value)} /><select aria-label="关联模块" value={linkedType} onChange={(event) => { setLinkedType(event.target.value as "" | LinkedType); setLinkedId(""); }}><option value="">不关联团队内容</option>{linkedTypes.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>{linkedType && <select aria-label="关联对象" value={linkedId} onChange={(event) => setLinkedId(event.target.value)}><option value="">选择对象</option>{linkedItems.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select>}</form></details><div className="personal-list">{visiblePlans.map((item) => <article key={item.id} className={`personal-plan-row${item.done ? " done" : ""}`}><button className="personal-check" aria-label={item.done ? "标记未完成" : "标记完成"} disabled={busy} onClick={() => void act(() => request("/api/personal-plans", "PATCH", { id: item.id, done: !item.done }), item.done ? "已恢复计划" : "计划已完成")}>{item.done && <Check size={14} />}</button><div className="personal-plan-copy"><strong>{item.title}</strong>{item.note && <small>{item.note}</small>}{item.linkedType && item.linkedId && <button className="personal-linked" onClick={() => openLink(item.linkedType, item.linkedId)}><Link2 size={12} /> {linkedTypes.find((entry) => entry.id === item.linkedType)?.label} · 查看 ↗</button>}</div><button className="personal-icon-button" title="加入共享日历" aria-label="加入共享日历" disabled={busy} onClick={()=>{
    const existing=state.calendarEvents.find(e=>e.sourcePlanId===item.id||(item.linkedType==="calendar"&&e.id===item.linkedId));
    if(existing){notify("已有日程 · "+existing.start.slice(0,10));openModule("calendar");return}
    setScheduleDate(item.horizon==="today"?new Date().toLocaleDateString("sv-SE"):"");setSchedule(item);
  }}><CalendarPlus size={16}/></button><button className="personal-icon-button" title="删除计划" aria-label="删除计划" disabled={busy} onClick={() => void act(() => request("/api/personal-plans", "DELETE", { id: item.id }), "计划已删除")}><Trash2 size={15} /></button></article>)}{!visiblePlans.length && <p className="personal-empty">暂无计划，点击右上方「新建计划」开始安排。</p>}</div></section>
      <section className="personal-card glass-surface"><div className="personal-card-head"><div><span className="section-index">02 / TEAM TASKS</span><h2>我的任务</h2></div><button className="personal-text-button" onClick={() => openModule("table")}>查看任务表 <ArrowUpRight size={14} /></button></div><h3>我已认领 <small>{mine.length}</small></h3>{mine.map((task) => { const node = state.canvasNodes.find((entry) => (entry.data.linkedTaskIds ?? []).includes(task.id)); return <div className="personal-task-row" key={task.id}><div><strong>{task.title}</strong><small>{task.dueDate ? `截止 ${task.dueDate}` : "暂无截止日期"}{task.priority === "high" ? " · 高优先级" : ""}</small>{node && <button className="personal-linked" onClick={() => openLink("canvas", node.id)}>画布里程碑：{node.data.title} ↗</button>}</div><button disabled={busy} onClick={() => void act(async () => { const result = await runAction("toggleTaskStatus", { taskId: task.id, status: "done" }); if (!result) throw new Error("任务更新失败"); }, "任务已标记完成")}>✓ 标记完成</button></div>; })}{!mine.length && <p className="personal-empty">目前没有已认领的待办任务。</p>}<h3>本组待认领 <small>{available.length}</small></h3>{available.slice(0, 5).map((task) => <div className="personal-task-row" key={task.id}><div><strong>{task.title}</strong><small>{task.priority === "high" ? "高优先级 · " : ""}{task.assigneeIds.length}/{task.capacity} 人已认领</small></div><button disabled={busy} onClick={() => void act(async () => { const result = await runAction("claimTask", { taskId: task.id }); if (!result) throw new Error("认领失败"); }, "任务已认领")}>一键认领</button></div>)}{!available.length && <p className="personal-empty">本组暂无可认领任务。</p>}</section>
      <section className="personal-card glass-surface"><div className="personal-card-head"><div><span className="section-index">03 / MATERIALS</span><h2>相关资料</h2></div><FileText size={19} /></div><div className="personal-materials"><div><h3>共享文档</h3>{myDocs.map((doc) => <button key={doc.id} onClick={() => openDoc(doc.id)}>{doc.title}<ArrowUpRight size={13} /></button>)}{!myDocs.length && <p className="personal-empty">暂无相关文档</p>}</div><div><h3>云盘资料</h3>{myFiles.map((file) => <a key={file.id} href={downloadHref(file.id)}>{file.name}<span>↓</span></a>)}{!myFiles.length && <p className="personal-empty">暂无相关文件</p>}</div></div></section>
    </div><aside className="personal-side">
      <section className="personal-card glass-surface"><div className="personal-card-head"><h2>近期日程</h2><button className="personal-text-button" onClick={()=>openModule("calendar")}>查看日历 <ArrowUpRight size={14}/></button></div>{upcomingEvents.map((item) => <button className="personal-date-row" key={item.id} onClick={() => openModule("calendar")}><time>{item.start.slice(5, 10)}</time><span>{item.title}</span><ArrowUpRight size={13} /></button>)}{dueTasks.map((item) => <button className="personal-date-row" key={item.id} onClick={() => openModule("calendar")}><time>{item.dueDate?.slice(5, 10)}</time><span>截止 · {item.title}</span><ArrowUpRight size={13} /></button>)}{!upcomingEvents.length && !dueTasks.length && <p className="personal-empty">未来七天暂无相关日程。</p>}</section>
      <section className="personal-card glass-surface"><div className="personal-card-head"><div><span className="section-index">04 / INBOX</span><h2>待处理消息</h2></div><span className="personal-count">{reviews.length + pendingNotices.length}</span></div>{reviews.map((node) => <article key={node.id} className="personal-alert"><strong>待审核 · {node.data.title}</strong><p>关联任务已完成，请确认里程碑。</p><div className="personal-row-actions"><button disabled={busy} onClick={() => void act(async () => { const result = await runAction("reviewCanvasNode", { nodeId: node.id, decision: "approve" }); if (!result) throw new Error("审核失败"); }, "里程碑已通过")}>✓ 审核通过</button><button disabled={busy} onClick={() => void act(async () => { const result = await runAction("reviewCanvasNode", { nodeId: node.id, decision: "reject" }); if (!result) throw new Error("打回失败"); }, "已打回里程碑")}>↩ 打回</button><button onClick={() => openLink("canvas", node.id)}>去画布 ↗</button></div></article>)}{pendingNotices.slice(0, 5).map((item) => <article key={item.id} className="personal-notice"><strong>{item.title}</strong><p>{item.body}</p><div className="personal-row-actions">{item.category === "meeting" ? <><button disabled={busy} onClick={() => void respond(item, "参加")}>✓ 准时参加</button><button disabled={busy} onClick={() => void respond(item, "请假")}>请假</button></> : item.category === "recruit" ? <><button disabled={busy} onClick={() => void respond(item, "已报名")}>✓ 一键报名</button><button disabled={busy} onClick={() => void respond(item, "这次没空")}>这次没空</button></> : item.category === "system" ? <button disabled={busy} onClick={() => void act(() => request("/api/notifications", "PATCH", { id: item.id }), "已标记为已读")}>✓ 已知晓</button> : <button disabled={busy} onClick={() => void respond(item, "已知晓")}>✓ 已知晓</button>}{item.linkedType && item.linkedId && <button onClick={() => openLink(item.linkedType, item.linkedId)}>查看关联 ↗</button>}</div></article>)}{!reviews.length && !pendingNotices.length && <p className="personal-empty">重要消息都已处理。</p>}</section>
      <section className="personal-card personal-ai glass-surface glass-refract"><div className="personal-card-head"><div><span className="section-index">05 / PERSONAL AI</span><h2>Iris 个人助手</h2></div><Sparkles size={20} /></div><p className="personal-ai-intro">基于你的任务、通知与团队记录，整理下一步。</p><button className="personal-ai-action" disabled={busy} onClick={() => void askAi("plan_today")}><Sparkles size={17} /><span>智能生成今日计划建议<small>汇总优先事项与未来七天截止任务</small></span><ArrowUpRight size={16} /></button><button className="personal-ai-action" disabled={busy} onClick={() => void askAi("weekly_summary")}><FileText size={17} /><span>一键汇总我的近期进展<small>任务、项目进展与文档</small></span><ArrowUpRight size={16} /></button>{aiResult && <div className="personal-ai-result"><div className="personal-ai-result-head"><strong>{aiResult.mode === "plan_today" ? "个人行动简报" : aiResult.mode === "weekly_summary" ? "近期进展" : "指令结果"}</strong><span>{aiResult.source === "ai" ? "AI 整理" : "团队数据整理"}</span></div><div className="personal-ai-text">{aiResult.brief || aiResult.summary || aiResult.message}</div>{aiResult.suggestions?.map((item, index) => <div className="personal-suggestion" key={`${item.title}-${index}`}><span>{item.title}</span><button disabled={busy || plans.some((plan) => plan.horizon === "today" && plan.title === item.title)} onClick={() => void importSuggestion(item)}>{plans.some((plan) => plan.horizon === "today" && plan.title === item.title) ? "已导入" : "+ 导入到我的今日计划"}</button></div>)}{aiResult.summary && <div className="personal-row-actions"><button disabled={busy} onClick={saveSummary}>📄 存为共享文档</button><button onClick={() => void act(() => navigator.clipboard.writeText(aiResult.summary ?? ""), "已复制进展总结")}><Copy size={13} /> 复制</button></div>}</div>}<details className="personal-command"><summary>向个人 AI 下达指令</summary><form onSubmit={(event) => { event.preventDefault(); if (command.trim()) void askAi("command"); }}><input aria-label="个人 AI 指令" placeholder="例如：把做 PCR 加到今日计划" value={command} onChange={(event) => setCommand(event.target.value)} /><button disabled={busy || !command.trim()}>发送</button></form></details><button className="personal-cli" onClick={() => setAgentOpen(true)}><Sparkles size={13} /> 连接我的本地 AI (Remote MCP)</button></section>
    </aside></div>
    <section className="personal-contribution glass-surface" aria-label="我的进度贡献"><div className="personal-contribution-main"><span className="section-index">MY CONTRIBUTION</span><h2>我的进度贡献</h2><p>我已推进全队进度 <strong>+{contribution.overallPercentDelta.toFixed(1)}%</strong></p><div className="personal-contribution-track" role="meter" aria-label="我推进的全队进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={contribution.overallPercentDelta}><span style={{ width: `${Math.min(100, contribution.overallPercentDelta)}%` }} /></div><small>组内占比 {contribution.divisionSharePercent}%</small></div><div className="personal-contribution-output"><div className="personal-contribution-stats"><span><b>{contribution.completedTasks}</b>已完成任务</span><span><b>{contribution.activeTasks}</b>进行中</span><span><b>{contribution.docsCount}</b>文档</span><span><b>{contribution.filesCount}</b>云盘</span><span><b>{contribution.logsCount}</b>记录</span></div><p>{contribution.potentialPercentDelta > 0 ? `完成手头 ${contribution.activeTasks} 个进行中任务，还可为全队再推进 +${contribution.potentialPercentDelta.toFixed(1)}%` : "当前认领任务已全部闭环，可前往任务表或画布认领新任务"}</p></div></section>

  </div>;
}







