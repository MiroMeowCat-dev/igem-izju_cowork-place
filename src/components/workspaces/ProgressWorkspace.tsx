"use client";

import { WorkspaceHeading } from "@/components/WorkspaceHeading";
import { useState } from "react";
import { NotebookPen, Paperclip } from "lucide-react";
import type { DriveFile, GroupId, LabLog, ProgressEntry } from "@/lib/types";
import { dateLabel, downloadHref, groupName, type WorkspaceProps } from "./shared";

function FilePicker({ files, selected, onChange }: { files: DriveFile[]; selected: string[]; onChange: (ids: string[]) => void }) {
  return <details className="lab-file-picker"><summary>关联云盘文件 · 已选 {selected.length}</summary><div>{files.length ? files.map((file) => <label key={file.id}><input type="checkbox" checked={selected.includes(file.id)} onChange={(event) => onChange(event.target.checked ? [...selected, file.id] : selected.filter((id) => id !== file.id))} />{file.name}</label>) : <small>云盘暂无文件</small>}</div></details>;
}

const labels={success:"顺利",warning:"异常",failed:"失败",progress:"进展",issue:"问题",completed:"完成记录"};
export function ProgressWorkspace({state,actorId,request,runAction,notify}:WorkspaceProps){
  const [writing,setWriting]=useState(false);
  const [scope,setScope]=useState("全部");
  const [target,setTarget]=useState("");
  const [tag,setTag]=useState<ProgressEntry["status"]>("progress");
  const [group,setGroup]=useState<GroupId>(state.currentUser.group??state.groups[0].id);
  const allowed=(id:GroupId)=>state.currentUser.role==="admin"||id===state.currentUser.group;
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);
  const [editLogTitle, setEditLogTitle] = useState("");
  const [editLogText, setEditLogText] = useState("");
  const [editLogStatus, setEditLogStatus] = useState<LabLog["status"]>("success");
  const [editLogFileIds, setEditLogFileIds] = useState<string[]>([]);
  const [logTitle, setLogTitle] = useState("");
  const [logText, setLogText] = useState("");
  const [logStatus, setLogStatus] = useState<LabLog["status"]>("success");
  const [logFileIds, setLogFileIds] = useState<string[]>([]);
  const [logStage, setLogStage] = useState(state.stages[0]?.id ?? "");
  const [busy, setBusy] = useState(false);

  const selectedLog = state.logs.find((log) => log.id === selectedLogId);
  const canEditLog = selectedLog && (state.currentUser.role === "admin" || selectedLog.authorId === state.currentUser.id);
  const openLog = (log: LabLog) => { setSelectedLogId(log.id); setEditLogTitle(log.title); setEditLogText(log.plainText); setEditLogStatus(log.status); setEditLogFileIds(log.linkedFileIds ?? []); };
  const saveLog = async () => {
    if (!selectedLog || !editLogTitle.trim() || !editLogText.trim()) return;
    setBusy(true);
    try { const result = await runAction("updateLabLog", { logId: selectedLog.id, title: editLogTitle, plainText: editLogText, status: editLogStatus, linkedFileIds: editLogFileIds }); if (result) { setSelectedLogId(null); notify("团队记录已更新"); } }
    finally { setBusy(false); }
  };

  const entries=[
    ...state.logs.map(log=>({id:log.id,source:"团队记录",title:log.title,text:log.plainText,status:log.status,group:log.group,author:log.authorId,at:log.createdAt,log})),
    ...state.tasks.flatMap(task=>(task.progressLog??[]).map(row=>({id:row.id,source:"任务",title:task.title,text:row.text,status:row.status,group:task.group,author:row.authorId,at:row.createdAt,log:null}))),
    ...state.canvasNodes.flatMap(node=>(node.data.progressLog??[]).map(row=>({id:row.id,source:"里程碑",title:node.data.title,text:row.text,status:row.status,group:node.data.group,author:row.authorId,at:row.createdAt,log:null}))),
    ...state.calendarEvents.filter(e=>e.kind==="log").map(e=>({id:e.id,source:"团队记录",title:e.title,text:e.description??"",status:null,group:e.group,author:e.createdBy,at:e.start,log:null}))
  ].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  const visible=entries.filter(e=>scope==="全部"||(scope==="我的"?e.author===actorId:e.source===scope));
  const write=async()=>{
    if(busy||!logText.trim()||(!target&&!logTitle.trim()))return;
    setBusy(true);
    try{
      const addProgress={status:tag,text:logText.trim()};
      if(target.startsWith("task:")){
        if(!await runAction("updateTaskDetails",{taskId:target.slice(5),addProgress}))return;
      }else if(target.startsWith("node:")){
        await request("/api/canvas","PATCH",{nodeId:target.slice(5),addProgress});
      }else if(!await runAction("writeLabLog",{title:logTitle,plainText:logText,status:logStatus,group,stageId:logStage,linkedFileIds:logFileIds}))return;
      notify(!target&&logStatus!=="success"?"已记录，Muse 已生成待确认的复核建议":"已记录进展");
      setScope("全部");setWriting(false);setLogTitle("");setLogText("");setLogStatus("success");setLogFileIds([]);setTarget("");setTag("progress");
    }catch(error){notify(error instanceof Error?error.message:"记录失败")}
    finally{setBusy(false)}
  };
  return <div className="module-content journal">
    <div className="module-heading"><div><WorkspaceHeading page="journal"/><p>按时间回看团队记录、任务和画布里程碑的更新。</p></div>
      <button className="glass-button primary-button" onClick={()=>setWriting(true)}><NotebookPen size={16}/>记录进展</button>
    </div>
    <div className="journal-tabs">{["全部","团队记录","任务","里程碑","我的"].map(tab=><button key={tab} aria-pressed={scope===tab} onClick={()=>setScope(tab)}>{tab}</button>)}</div>
    <div className="journal-feed">
      {!visible.length&&<p className="empty-state">暂无进展。点击「记录进展」写下成果或问题。</p>}
      {visible.map((entry,i)=><div key={entry.source+entry.id}>
        {(!i||new Date(visible[i-1].at).toDateString()!==new Date(entry.at).toDateString())&&<h2>{new Date(entry.at).toLocaleDateString("zh-CN",{year:"numeric",month:"long",day:"numeric",weekday:"short"})}</h2>}
        <article><header><small>{entry.source}</small><b data-status={entry.status}>{entry.status?labels[entry.status]:"历史记录"}</b><span>{groupName(state,entry.group)} · {state.users.find(u=>u.id===entry.author)?.name??"成员"}</span><time>{new Date(entry.at).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit"})}</time></header>
        <h3>{entry.title}</h3>{entry.text.trim() !== entry.title.trim() && <p>{entry.text}</p>}
        {entry.log&&<footer>{entry.log.linkedFileIds?.length?<span><Paperclip size={13}/>{entry.log.linkedFileIds.length} 个附件</span>:null}<button onClick={()=>openLog(entry.log!)}>查看记录 ↗</button></footer>}
        </article>
      </div>)}
    </div>
    {writing&&<div className="modal-scrim"><section className="glass-modal journal-form" role="dialog" aria-label="记录进展">
      <div className="modal-heading"><h2>记录进展</h2><button className="icon-close" onClick={()=>setWriting(false)}>×</button></div>
      <label className="field-label">记录到<select value={target} onChange={e=>setTarget(e.target.value)}>
        <option value="">独立团队记录</option>
        <optgroup label="任务">{state.tasks.filter(t=>allowed(t.group)).map(t=><option key={t.id} value={"task:"+t.id}>{t.title}</option>)}</optgroup>
        <optgroup label="里程碑">{state.canvasNodes.filter(n=>allowed(n.data.group)).map(n=><option key={n.id} value={"node:"+n.id}>{n.data.title}</option>)}</optgroup>
      </select></label>
      {!target&&<>
        <label className="field-label">标题<input value={logTitle} onChange={e=>setLogTitle(e.target.value)} placeholder="这次推进了什么？"/></label>
        <div className="form-grid"><label className="field-label">分组<select value={group} onChange={e=>setGroup(e.target.value as GroupId)}>{state.groups.filter(g=>allowed(g.id)).map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
        <label className="field-label">阶段<select value={logStage} onChange={e=>setLogStage(e.target.value)}>{state.stages.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
      </>}
      <label className="field-label">进展内容<textarea rows={5} value={logText} onChange={e=>setLogText(e.target.value)} placeholder="已完成的工作、结果或遇到的问题…"/></label>
      {target?<><label className="field-label">标注<select value={tag} onChange={e=>setTag(e.target.value as ProgressEntry["status"])}><option value="progress">进展</option><option value="issue">问题</option><option value="completed">完成记录</option></select></label><small>同步显示在所选对象的进展记录中，不改变任务或节点状态。</small></>:<>
      <div className="status-picker"><span className="field-label">结果标注</span><div>{(["success", "warning", "failed"] as const).map((item) => <button key={item} className={logStatus === item ? "active" : ""} onClick={() => setLogStatus(item)}><span className={`status-dot ${item}`} />{item === "success" ? "顺利" : item === "warning" ? "异常" : "失败"}</button>)}</div></div><FilePicker files={state.files} selected={logFileIds} onChange={setLogFileIds} />
      {logStatus!=="success"&&<small>Muse 将生成待确认的复核建议。</small>}</>}
      <div className="modal-footer"><button className="glass-button primary-button" disabled={busy||!logText.trim()||(!target&&!logTitle.trim())} onClick={write}>保存进展</button></div>
    </section></div>}
    {selectedLog && <div className="modal-scrim" onClick={() => setSelectedLogId(null)}><div className="glass-modal" role="dialog" aria-modal="true" aria-label="团队记录详情" onClick={(event) => event.stopPropagation()}><div className="modal-heading"><div><span className="section-index">团队记录 / {groupName(state, selectedLog.group)}</span><h2>{selectedLog.title}</h2></div><button className="icon-close" onClick={() => setSelectedLogId(null)}>×</button></div><p>作者：{state.users.find((user) => user.id === selectedLog.authorId)?.name ?? "未知成员"} · {dateLabel(selectedLog.createdAt)}</p>{canEditLog ? <><label className="field-label">标题<input value={editLogTitle} onChange={(event) => setEditLogTitle(event.target.value)} /></label><label className="field-label">完整内容<textarea rows={10} value={editLogText} onChange={(event) => setEditLogText(event.target.value)} /></label><label className="field-label">状态<select value={editLogStatus} onChange={(event) => setEditLogStatus(event.target.value as LabLog["status"])}><option value="success">顺利</option><option value="warning">异常</option><option value="failed">失败</option></select></label><FilePicker files={state.files} selected={editLogFileIds} onChange={setEditLogFileIds} /><div className="modal-footer"><button className="glass-button primary-button" disabled={busy || !editLogTitle.trim() || !editLogText.trim()} onClick={saveLog}>保存修改</button></div></> : <><p>状态：{selectedLog.status === "success" ? "顺利" : selectedLog.status === "warning" ? "异常" : "失败"}</p><p className="lab-log-fulltext">{selectedLog.plainText}</p></>}<div className="lab-file-list"><strong>关联云盘文件</strong>{(selectedLog.linkedFileIds ?? []).map((id) => { const file = state.files.find((item) => item.id === id); return file && <div key={id} className="lab-file-item">{file.mimeType.startsWith("image/") && <img src={downloadHref(id)} alt={file.name} />}<span>{file.name}</span><a href={downloadHref(id)} download={file.name}>下载 ↓</a></div>; })}{!selectedLog.linkedFileIds?.length && <small>暂无附件</small>}</div></div></div>}
  </div>
}
