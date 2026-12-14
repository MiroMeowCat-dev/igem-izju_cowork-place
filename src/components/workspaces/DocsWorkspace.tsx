"use client";

import { WorkspaceHeading } from "@/components/WorkspaceHeading";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSchema, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { DOMParser as ProseParser } from "@tiptap/pm/model";
import { PanelLeft, Download, Upload, Plus, Settings2, X, FileText, ChevronDown } from "lucide-react";
import { LabEditor } from "@/components/LabEditor";
import { markdownToTiptap, tiptapToMarkdown } from "@/lib/markdown";
import type { GroupId, SharedDoc } from "@/lib/types";
import { DIVISIONS, downloadHref, groupFullName, groupName, matchesGroupFilter, type WorkspaceProps } from "./shared";

type Props = WorkspaceProps & { requestedDocId: string | null };
type Draft = Pick<SharedDoc, "title" | "folder" | "group" | "linkedFileIds" | "content" | "plainText">;
type SaveStatus = "saved" | "dirty" | "saving";

export function DocsWorkspace({ state, request, notify, requestedDocId }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(requestedDocId ?? state.docs[0]?.id ?? null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");
  const [showCreate, setShowCreate] = useState(false);
  const [newFolder, setNewFolder] = useState("默认");
  const [newGroup, setNewGroup] = useState<GroupId>(state.currentUser.group ?? "wetlab");
  const [creating, setCreating] = useState(false);
  const [directory,setDirectory]=useState(true);
  const [drawer,setDrawer]=useState(false);
  const [info,setInfo]=useState(false);
  const [download,setDownload]=useState(false);
  const editorRef=useRef<Editor|null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const draftRef = useRef<Draft | null>(null);
  const selectedIdRef = useRef(selectedId);
  const savedSignatureRef = useRef("");
  const savingRef = useRef<Promise<boolean>|null>(null);
  selectedIdRef.current = selectedId;
  const selected = state.docs.find((doc) => doc.id === selectedId);


  useEffect(() => {
    setInfo(false); setDownload(false); setDrawer(false);
    if (!selected) { setDraft(null); draftRef.current = null; return; }
    const initial: Draft = { title: selected.title, folder: selected.folder, group: selected.group, linkedFileIds: selected.linkedFileIds, content: selected.content, plainText: selected.plainText };
    draftRef.current = initial;
    savedSignatureRef.current = JSON.stringify(initial);
    setDraft(initial);
    setStatus("saved");
    setSavedAt(null);
  }, [selectedId, selected?.id]);

  const visibleDocs = useMemo(() => state.docs.filter((doc) => matchesGroupFilter(state, doc.group, filter)), [state, filter]);
  const folders = useMemo(() => [...new Set(visibleDocs.map((doc) => doc.folder))].sort(), [visibleDocs]);
  const folderOptions = useMemo(() => [...new Set(state.docs.filter((doc) => doc.group === newGroup).map((doc) => doc.folder))].sort(), [state.docs, newGroup]);
  const images = useMemo(() => state.files.filter((file) => file.mimeType.startsWith("image/")).map((file) => ({ name: file.name, url: downloadHref(file.id) })), [state.files]);
  const patchDraft = useCallback((change: Partial<Draft>) => {
    if (!draftRef.current) return;
    const next = { ...draftRef.current, ...change };
    draftRef.current = next;
    setDraft(next);
    setStatus("dirty");
  }, []);

  const save = useCallback(async (showNotice = false):Promise<boolean> => {
    if(savingRef.current && !(await savingRef.current))return false;
    const id=selectedIdRef.current, current=draftRef.current;
    if(!id||!current)return true;
    if(!current.title.trim()||!current.folder.trim()){
      notify("请先填写文档标题和文件夹");
      setInfo(!current.folder.trim());
      return false;
    }
    const signature=JSON.stringify(current);
    if(signature===savedSignatureRef.current){
      setStatus("saved");
      if(showNotice)notify("文档已保存");
      return true;
    }
    setStatus("saving");
    const pending=request("/api/docs","PUT",{id,...current}).then(()=>{
      if(selectedIdRef.current===id){
        savedSignatureRef.current=signature;
        setStatus(JSON.stringify(draftRef.current)===signature?"saved":"dirty");
        setSavedAt(new Intl.DateTimeFormat("zh-CN",{hour:"2-digit",minute:"2-digit"}).format(new Date()));
      }
      if(showNotice)notify("文档已保存");
      return true;
    }).catch(error=>{
      if(selectedIdRef.current===id)setStatus("dirty");
      notify(error instanceof Error?error.message:"保存失败");
      return false;
    }).finally(()=>{savingRef.current=null});
    savingRef.current=pending;
    return pending;
  },[request,notify]);
  const switchTo=async(id:string)=>{
    if(id===selectedId){setDrawer(false);return;}
    if(await save() && (!draftRef.current || JSON.stringify(draftRef.current)===savedSignatureRef.current))setSelectedId(id);
  };
  useEffect(()=>{
    if(!showCreate&&!drawer&&!download&&!info)return;
    const close=(e:KeyboardEvent)=>{
      if(e.key!=="Escape")return;
      e.preventDefault();
      setShowCreate(false);setInfo(false);setDrawer(false);setDownload(false);
    };
    document.addEventListener("keydown",close);
    return ()=>document.removeEventListener("keydown",close);
  },[showCreate,drawer,info,download]);
  const previousRequest=useRef(requestedDocId);
  useEffect(()=>{
    if(requestedDocId && requestedDocId!==previousRequest.current)void switchTo(requestedDocId);
    previousRequest.current=requestedDocId;
  },[requestedDocId]);
  useEffect(() => {
    if (status !== "dirty" || !draft?.title.trim() || !draft.folder.trim()) return;
    const timer = window.setTimeout(() => { void save(); }, 1900);
    return () => window.clearTimeout(timer);
  }, [draft, status, save]);

  const create = async (folder: string, group: GroupId, content: unknown = "", title = "未命名文档", plainText = "") => {
    if(creating || !(await save()))return;
    setCreating(true);
    try {
      const { doc } = await request<{ doc: SharedDoc }>("/api/docs", "POST", { title, folder: folder.trim() || "默认", group, content, plainText, linkedFileIds: [] });
      if(await save())setSelectedId(doc.id);
      setShowCreate(false);
      notify("文档已创建");
    } catch (error) { notify(error instanceof Error ? error.message : "创建失败"); }
    finally { setCreating(false); }
  };
  const importFile = async (file:File)=>{
    if(!/\.(md|markdown|txt|html?)$/i.test(file.name)){notify("仅支持 Markdown、TXT 或 HTML 文档");return;}
    try{
      const text=await file.text();
      const title=file.name.replace(/\.[^.]+$/,"")||"导入文档";
      const folder=selected?.folder??newFolder, group=selected?.group??newGroup;
      if(/\.html?$/i.test(file.name)){
        const template=document.createElement("template");
        template.innerHTML=text;
        template.content.querySelectorAll("head,title,style,script,iframe,object,embed,svg,template,base,link,meta").forEach(el=>el.remove());
        const doc=ProseParser.fromSchema(getSchema([StarterKit])).parse(template.content);
        await create(folder,group,doc.toJSON(),title,doc.textBetween(0,doc.content.size,"\n"));
      }else if(/\.txt$/i.test(file.name)){
        const content=text.split(/\r\n?|\n/).map(line=>({type:"paragraph",content:line?[{type:"text",text:line}]:[]}));
        await create(folder,group,{type:"doc",content},title,text);
      }else{
        await create(folder,group,markdownToTiptap(text),title,text.replace(/[#>*_`]/g,""));
      }
    }catch{notify("无法读取文档，请检查文件格式");}
  };
  const exportFile=(format:"md"|"html"|"txt")=>{
    const editor=editorRef.current;
    if(!draft||!editor||editor.isDestroyed)return;
    setDownload(false);
    const references = draft.linkedFileIds.map((id) => state.files.find((file) => file.id === id)).filter((file) => file !== undefined);
    const markdown = [`# ${draft.title}`, "", `分组：${groupFullName(state, draft.group)}`, `文件夹：${draft.folder}`, "", tiptapToMarkdown(editor.getJSON()), "", "## 引用的云盘文件", "", ...references.map((file) => `- ${file.name}（${groupName(state, file.group)} / ${file.folder || "根目录"}）`)].join("\n");
    const body=format==="html"?'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body>'+editor.getHTML()+"</body></html>":
      format==="txt"?editor.getText({blockSeparator:"\n"}):markdown;
    const mime={md:"text/markdown",txt:"text/plain",html:"text/html"}[format];
    const url=URL.createObjectURL(new Blob([body],{type:mime+";charset=utf-8"}));
    const anchor=document.createElement("a");
    anchor.href=url;
    anchor.download=(draft.title.replace(/[\\/:*?"<>|]/g,"_")||"文档")+"."+format;
    anchor.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const remove = async () => {
    if (!selected || !window.confirm(`删除「${selected.title}」？`)) return;
    try { await request("/api/docs", "DELETE", { id: selected.id }); setSelectedId(state.docs.find((doc) => doc.id !== selected.id)?.id ?? null); notify("文档已删除"); }
    catch (error) { notify(error instanceof Error ? error.message : "删除失败"); }
  };
  const sendNotice = async () => {
    if (!selected || !draft) return;
    try { await request("/api/notifications", "POST", { title: `请查看：${draft.title}`, body: `${state.currentUser.name} 分享了文档「${draft.title}」。`, targetGroup: draft.group, linkedType: "doc", linkedId: selected.id }); notify("已通知本组"); }
    catch (error) { notify(error instanceof Error ? error.message : "通知失败"); }
  };


  return <div className="module-content writing-room" data-directory={directory}>
    <header className="writing-head">
      <WorkspaceHeading page="docs"/>
      <button aria-label="切换文档目录" title="切换文档目录" onClick={()=>matchMedia("(max-width: 980px)").matches?setDrawer(!drawer):setDirectory(!directory)}><PanelLeft/></button>
      <input ref={importRef} type="file" accept=".md,.markdown,.txt,.html,.htm" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value="";if (file) void importFile(file); }} />
      <button aria-label="导入文档" title="导入 Markdown、TXT 或 HTML" onClick={()=>importRef.current?.click()}><Upload/><span>导入</span></button>
      <button className="new-doc" aria-label="新建文档" onClick={() => { setNewFolder(selected?.folder ?? "默认"); setNewGroup(selected?.group ?? state.currentUser.group ?? "wetlab"); setShowCreate(true); }}><Plus/><span>新建文档</span></button>
    </header>
    <div className="docs-layout">
      {drawer&&<button className="outline-mask" aria-label="关闭目录" onClick={()=>setDrawer(false)}/>}
      <aside className="docs-tree" data-open={drawer}><div className="tree-title">全部文档 <span>{visibleDocs.length}</span></div><select aria-label="按分组筛选文档" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">全部分组</option>{DIVISIONS.map((division) => <optgroup key={division.id} label={division.name}><option value={`div:${division.id}`}>{division.name}全部</option>{state.groups.filter((group) => group.division === division.id).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</optgroup>)}</select>{folders.map((folder) => <div key={folder} className="tree-folder"><div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}><strong title={folder}>{folder}</strong><button type="button" aria-label={`在${folder}新建文档`} title={`在${folder}新建文档`} onClick={() => void create(folder, selected?.folder === folder ? selected.group : state.currentUser.group ?? "wetlab")}>＋</button></div>{visibleDocs.filter((doc) => doc.folder === folder).map((doc) => <button key={doc.id} className={selectedId === doc.id ? "active" : ""} title={doc.title} onClick={() => void switchTo(doc.id)}><FileText size={15}/><span>{doc.title}</span><small>{groupName(state, doc.group)}</small></button>)}</div>)}</aside>
      <section className="doc-sheet">{selected&&draft?<>
        <div className="doc-strip">
          <button aria-label="文档属性" title="文件夹、分组与引用" onClick={()=>{setInfo(!info);setDownload(false)}}><Settings2/><span>{draft.folder} / {groupName(state,draft.group)}</span><ChevronDown/></button>
          <div className="doc-sheet-top"><span aria-live="polite">{status === "saving" ? "保存中…" : status === "dirty" ? "有未保存修改" : savedAt ? `已自动保存 ${savedAt}` : "已保存"}</span></div>
          <button aria-label="下载文档" onClick={()=>{setDownload(!download);setInfo(false)}}><Download/><span>下载</span></button>
          <button disabled={status==="saving"} onClick={()=>void save(true)}>保存</button>
        </div>
        {(info||download)&&<button className="outline-mask" aria-label="关闭面板" onClick={()=>{setInfo(false);setDownload(false)}}/>}
        {download&&<div className="download-list">{(["md","txt","html"] as const).map(ext=><button key={ext} onClick={()=>exportFile(ext)}>{{md:"Markdown (.md)",txt:"纯文本 (.txt)",html:"网页 (.html)"}[ext]}</button>)}</div>}
        {info&&<div className="doc-info"><header>文档属性<button aria-label="关闭属性" onClick={()=>setInfo(false)}><X/></button></header><div className="doc-fields"><label>文件夹<input value={draft.folder} onChange={(event) => patchDraft({ folder: event.target.value })} /></label><label>分组<select value={draft.group} onChange={(event) => patchDraft({ group: event.target.value as GroupId })}>{state.groups.map((group) => <option key={group.id} value={group.id}>{groupFullName(state, group.id)}</option>)}</select></label></div>
        <div className="attached-files"><strong>引用的云盘文件</strong><div>{draft.linkedFileIds.map((id) => { const file = state.files.find((item) => item.id === id); return file && <a key={id} href={downloadHref(id)}>↧ {file.name}</a>; })}{!draft.linkedFileIds.length && <span className="muted-hint">尚无引用</span>}</div><details><summary>＋ 引用云盘文件</summary><div className="file-picker">{state.files.map((file) => <label key={file.id}><input type="checkbox" checked={draft.linkedFileIds.includes(file.id)} onChange={() => patchDraft({ linkedFileIds: draft.linkedFileIds.includes(file.id) ? draft.linkedFileIds.filter((id) => id !== file.id) : [...draft.linkedFileIds, file.id] })} />{file.name}</label>)}</div></details></div>

          <div className="doc-actions"><button className="danger-button" onClick={remove}>删除文档</button><button className="glass-button" onClick={sendNotice}>通知本组</button></div>
        </div>}
        <div className="doc-scroll" key={selected.id}><LabEditor onReady={e=>{editorRef.current=e}} titleField={<textarea rows={1} ref={el=>{if(el){el.style.height="auto";el.style.height=el.scrollHeight+"px"}}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();editorRef.current?.commands.focus("start")}}} className="doc-title-input" aria-label="文档标题" value={draft.title} onChange={(event) => patchDraft({ title: event.target.value.replace(/[\r\n]+/g," ") })} />} key={selected.id} content={selected.content} onChange={patchDraft} images={images} placeholder="开始写文档…" />{[...draft.plainText.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)].map((match, index) => <div key={`${match[2]}-${index}`} className="attached-files"><img src={match[2]} alt={match[1]} style={{ maxWidth: "100%", maxHeight: 320 }} /><span>{match[1]}</span></div>)}</div>
      </>:<div className="empty-state">请选择或新建文档。</div>}</section>
    </div>
    {showCreate && <div className="modal-scrim" onClick={() => setShowCreate(false)}><div className="glass-modal" onClick={(event) => event.stopPropagation()}><div className="modal-heading"><h2>新建文档</h2><button className="icon-close" onClick={() => setShowCreate(false)}>×</button></div><div className="doc-fields"><label>文件夹<select value={folderOptions.includes(newFolder) ? newFolder : "__new"} onChange={(event) => setNewFolder(event.target.value === "__new" ? "" : event.target.value)}>{folderOptions.map((folder) => <option key={folder} value={folder}>{folder}</option>)}<option value="__new">新文件夹…</option></select></label><label>文件夹名<input value={newFolder} onChange={(event) => setNewFolder(event.target.value)} placeholder="输入已有或新文件夹名" /></label><label>所属分组<select value={newGroup} onChange={(event) => setNewGroup(event.target.value as GroupId)}>{DIVISIONS.map((division) => <optgroup key={division.id} label={division.name}>{state.groups.filter((group) => group.division === division.id).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</optgroup>)}</select></label></div><div className="modal-footer"><button className="glass-button" onClick={() => setShowCreate(false)}>取消</button><button className="glass-button primary-button" disabled={creating || !newFolder.trim()} onClick={() => void create(newFolder, newGroup)}>{creating ? "创建中…" : "创建并编辑"}</button></div></div></div>}
  </div>;
}




