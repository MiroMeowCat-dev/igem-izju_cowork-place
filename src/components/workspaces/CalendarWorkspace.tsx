"use client";

import { WorkspaceHeading } from "@/components/WorkspaceHeading";
import { useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import type { CalendarEvent, GroupId } from "@/lib/types";
import { dateLabel, downloadHref, groupName, type WorkspaceProps } from "./shared";

const kindNames = { meeting: "会议", experiment: "实验安排", arrangement:"一般安排", ddl: "截止日期", log: "历史记录" };
export function CalendarWorkspace({ state, request, openDoc, openModule, notify }: WorkspaceProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [kind, setKind] = useState<CalendarEvent["kind"]>("arrangement");
  const [group, setGroup] = useState<GroupId>(state.currentUser.group ?? "wetlab");
  const [description, setDescription] = useState("");
  const [linkedDocId, setLinkedDocId] = useState("");
  const [linkedFileId, setLinkedFileId] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = state.calendarEvents.find((event) => event.id === selectedId);
  const selectedTask = selectedId?.startsWith("task-ddl:") ? state.tasks.find((task) => task.id === selectedId.slice(9)) : undefined;

  const [allDay,setAllDay]=useState(false);
  const [day,setDay]=useState(()=>new Date().toLocaleDateString("sv-SE"));
  const [view,setView]=useState("全部");
  const openForm=(date?:string)=>{
    const now=new Date();
    const local=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,16);
    setAllDay(date?.length===10);setStart(date??local);setEnd("");setFormOpen(true);
  };
  const create = async () => {
    if (!title.trim() || !start) return;
    setBusy(true);
    try { await request("/api/calendar", "POST", { title, start, ...(end ? { end } : {}), kind, group, description, ...(linkedDocId ? { linkedDocId } : {}), ...(linkedFileId ? { linkedFileId } : {}), allDay }); setView("全部"); setFormOpen(false); setTitle(""); setDescription(""); setEnd("");setLinkedDocId("");setLinkedFileId(""); notify("日程已创建"); }
    catch (error) { notify(error instanceof Error ? error.message : "创建失败"); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!selected || !window.confirm(`删除日程「${selected.title}」？`)) return;
    try { await request("/api/calendar", "DELETE", { id: selected.id }); setSelectedId(null); notify("日程已删除"); }
    catch (error) { notify(error instanceof Error ? error.message : "删除失败"); }
  };

  const user=state.currentUser;
  const division=state.groups.find(g=>g.id===user.group)?.division;
  const linked=(type:"calendar"|"task",id:string)=>state.notifications.filter(n=>n.linkedType===type&&n.linkedId===id&&
    (user.role==="admin"||n.targetGroup==="all"||n.targetGroup===user.group||n.targetGroup===division));
  const notices=selected?linked("calendar",selected.id):selectedTask?linked("task",selectedTask.id):[];
  const reminder=notices.length>0&&<section className="event-notices"><strong>关联通知</strong>
    {notices.map(n=><p key={n.id}>{n.title} · {n.responses?.[user.id]??(n.readBy.includes(user.id)?"已读":"未读")}</p>)}
    <button className="glass-button" onClick={()=>openModule("notifications")}>查看通知与回执 ↗</button>
  </section>;
  const events=[
    ...state.calendarEvents.filter(e=>e.kind!=="log").map(e=>({
      id:e.id,title:kindNames[e.kind]+" · "+e.title.replace(/\s+DDL$/i,""),start:e.start,end:e.end,allDay:e.allDay,
      category:e.kind==="ddl"?"截止日期":e.kind==="meeting"?"会议":"安排",notified:linked("calendar",e.id).length>0,
      classNames:["cal-"+e.kind]
    })),
    ...state.tasks.filter(t=>t.dueDate).map(t=>({
      id:"task-ddl:"+t.id,title:(t.status==="done"?"已完成":"任务截止")+" · "+t.title,start:t.dueDate!,allDay:true,editable:false,
      category:"截止日期",notified:linked("task",t.id).length>0,classNames:[t.status==="done"?"cal-done":"cal-task-ddl"]
    }))
  ].filter(e=>view==="全部"||view===e.category||(view==="有通知"&&e.notified)).map(e=>({...e,title:(e.notified?"通知 · ":"")+e.title}));
  const daily=events.filter(e=>e.start.slice(0,10)===day||("end" in e&&e.end&&e.start.slice(0,10)<day&&(e.allDay?e.end.slice(0,10)>day:e.end.slice(0,10)>=day))).sort((a,b)=>a.start.localeCompare(b.start));
  return <div className="module-content schedule"><div className="module-heading"><div><WorkspaceHeading page="calendar"/><p>查看会议、团队安排和截止日期。任务截止日期随任务表更新。</p></div><button className="glass-button primary-button" onClick={()=>openForm(matchMedia("(max-width:780px)").matches?day:undefined)}>＋ 新建日程</button></div>
    <div className="journal-tabs">{["全部","会议","安排","截止日期","有通知"].map(tab=><button key={tab} aria-pressed={view===tab} onClick={()=>setView(tab)}>{tab}</button>)}</div>
    <section className="calendar-board glass-surface"><FullCalendar plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]} initialView="dayGridMonth" headerToolbar={{ left: "prev,next today", center: "title", right: "dayGridMonth,timeGridWeek" }} buttonText={{ today: "今天", month: "月", week: "周" }} locale="zh-cn" height="auto" firstDay={1} dayMaxEvents={4} moreLinkText={n=>"另 "+n+" 项"} dayCellClassNames={arg=>arg.date.toLocaleDateString("sv-SE")===day?["chosen-day"]:[]} displayEventTime={true} editable dateClick={info=>{
      if(info.view.type==="dayGridMonth"&&matchMedia("(max-width:780px)").matches)setDay(info.dateStr.slice(0,10));
      else openForm(info.dateStr.slice(0,16));
    }} datesSet={info=>{
      const start=info.view.currentStart.toLocaleDateString("sv-SE"),end=info.view.currentEnd.toLocaleDateString("sv-SE");
      setDay(old=>old>=start&&old<end?old:start);
    }} eventClick={info=>setSelectedId(info.event.id)} eventDurationEditable={false} eventDrop={async (info) => { if (info.event.id.startsWith("task-ddl:")) { info.revert(); return; } try { await request("/api/calendar", "PUT", { id: info.event.id, start: info.event.startStr, end: info.event.endStr || "", allDay: info.event.allDay }); notify("日程已改期"); } catch (error) { info.revert(); notify(error instanceof Error ? error.message : "改期失败"); } }} events={events} />
      <div className="day-agenda"><header><strong>{day} · {daily.length} 项</strong><button onClick={()=>openForm(day)}>＋ 添加日程</button></header>
        {daily.map(e=><button key={e.id} onClick={()=>setSelectedId(e.id)}><time>{e.allDay||e.start.length===10?"全天":e.start.slice(11,16)}</time>{e.title}</button>)}
      </div>
    </section>
    {selectedTask && <div className="modal-scrim" onClick={() => setSelectedId(null)}><div className="glass-modal" role="dialog" aria-modal="true" aria-label="任务截止日期" onClick={(event) => event.stopPropagation()}><div className="modal-heading"><div><span className="section-index">任务截止日期 / {groupName(state, selectedTask.group)}</span><h2>{selectedTask.title}</h2></div><button className="icon-close" onClick={() => setSelectedId(null)}>×</button></div><p>截止日期：{selectedTask.dueDate}</p><p>{selectedTask.description || "暂无任务说明"}</p><p>状态：{selectedTask.status === "done" ? "已完成" : "进行中"}</p><p>认领人：{selectedTask.assigneeIds.map((id) => state.users.find((user) => user.id === id)?.name).filter(Boolean).join("、") || "待认领"}（{selectedTask.assigneeIds.length}/{selectedTask.capacity}）</p>{reminder}<div className="row-actions"><button className="glass-button primary-button" onClick={() => { setSelectedId(null); openModule("table"); }}>前往多维任务表 ↗</button></div></div></div>}
    {selected && <div className="modal-scrim" onClick={() => setSelectedId(null)}><div className="glass-modal" onClick={(event) => event.stopPropagation()}><div className="modal-heading"><div><span className="section-index">{kindNames[selected.kind]} / {groupName(state, selected.group)}</span><h2>{selected.title}</h2></div><button className="icon-close" onClick={() => setSelectedId(null)}>×</button></div><p>{selected.allDay?selected.start.slice(0,10):dateLabel(selected.start)}{selected.end && ` — ${dateLabel(selected.end)}`}</p><p>{selected.description}</p>{reminder}<div className="row-actions">{selected.linkedDocId && <button onClick={() => openDoc(selected.linkedDocId!)}>打开关联文档 ↗</button>}{selected.linkedFileId && <a href={downloadHref(selected.linkedFileId)}>下载关联文件 ↓</a>}<button className="danger-text" onClick={remove}>删除日程</button></div></div></div>}
    {formOpen && <div className="modal-scrim" onClick={() => setFormOpen(false)}><div className="glass-modal" onClick={(event) => event.stopPropagation()}><div className="modal-heading"><div><span className="section-index">NEW EVENT</span><h2>新建日程</h2></div><button className="icon-close" onClick={() => setFormOpen(false)}>×</button></div><label className="field-label">标题<input value={title} onChange={(event) => setTitle(event.target.value)} /></label><label className="all-day"><input type="checkbox" checked={allDay} onChange={e=>{setAllDay(e.target.checked);setStart(e.target.checked?start.slice(0,10):start.slice(0,10)+"T09:00");setEnd("")}}/> 全天</label><div className="form-grid"><label>开始<input type={allDay?"date":"datetime-local"} value={start} onChange={(event) => setStart(event.target.value)} /></label>{!allDay&&<label>结束<input type="datetime-local" value={end} onChange={(event) => setEnd(event.target.value)} /></label>}<label>类型<select value={kind} onChange={(event) => setKind(event.target.value as CalendarEvent["kind"])}>{Object.entries(kindNames).filter(([key]) => key !== "log").map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label>分组<select value={group} onChange={(event) => setGroup(event.target.value as GroupId)}>{state.groups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div><label className="field-label">说明<textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} /></label><div className="form-grid"><label>关联文档<select value={linkedDocId} onChange={(event) => setLinkedDocId(event.target.value)}><option value="">无</option>{state.docs.map((doc) => <option key={doc.id} value={doc.id}>{doc.title}</option>)}</select></label><label>关联文件<select value={linkedFileId} onChange={(event) => setLinkedFileId(event.target.value)}><option value="">无</option>{state.files.map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}</select></label></div><div className="modal-footer"><span>仅建立日程。需要回执时，请在通知中关联此日程。</span><button className="glass-button primary-button" disabled={busy || !title.trim()} onClick={create}>创建日程</button></div></div></div>}
  </div>;
}




