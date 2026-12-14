"use client";

import { WorkspaceHeading, ProgressReadout } from "@/components/WorkspaceHeading";
import { useEffect, useState, useLayoutEffect, useRef } from "react";
import { Search, UserRound, NotebookPen, CalendarDays, FileText, FolderOpen, LayoutGrid, Network, Sparkles } from "lucide-react";
import { HelixCoreLogo } from "./PlasmidOrbitLogo";
import { PersonalWorkspace } from "./workspaces/PersonalWorkspace";
import { computeTeamProgress } from "@/lib/progress";
import type { ModuleId, WorkspaceProps, WorkspaceState } from "@/components/workspaces/shared";

export const orbitModules = [
  { id: "canvas", name: "思维画布", icon: Network, color: "#0d9488" },
  { id: "table", name: "多维任务表", icon: LayoutGrid, color: "#4f46e5" },
  { id: "docs", name: "共享文档", icon: FileText, color: "#0284c7" },
  { id: "drive", name: "共享云盘", icon: FolderOpen, color: "#d97706" },
  { id: "calendar", name: "共享日历", icon: CalendarDays, color: "#db2777" },
  { id: "journal", name: "项目进展", icon: NotebookPen, color: "#237d70" },
  { id: "notifications", name: "通知与 Muse", icon: Sparkles, color: "#9333ea" },
] as const;

export function unreadNotices(state: WorkspaceState, actorId: string) {
  const group = state.currentUser.group;
  const division = state.groups.find((item) => item.id === group)?.division;
  return state.notifications.filter((item) => (item.targetGroup === "all" || item.targetGroup === group || item.targetGroup === division || state.currentUser.role === "admin") && !item.readBy.includes(actorId));
}

type HubProps = WorkspaceProps & {
  focused: boolean;
  active: ModuleId;
  onSearch: () => void;
};

// The moving lens samples towards its own center. Neutral center and
// perimeter keep the icon crisp and avoid pulling in pixels outside the lens.
const lensMap="data:image/svg+xml,"+encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
  <defs>
    <linearGradient id="x"><stop stop-color="#f00000"/><stop offset="1" stop-color="#100000"/></linearGradient>
    <linearGradient id="y" x2="0" y2="1"><stop stop-color="#00f000"/><stop offset="1" stop-color="#001000"/></linearGradient>
    <radialGradient id="rim">
      <stop offset=".35" stop-color="#808000"/>
      <stop offset=".78" stop-color="#808000" stop-opacity="0"/>
      <stop offset="1" stop-color="#808000"/>
    </radialGradient>
  </defs>
  <rect width="96" height="96" fill="url(#x)"/>
  <rect width="96" height="96" fill="url(#y)" style="mix-blend-mode:screen"/>
  <rect width="96" height="96" fill="url(#rim)"/>
</svg>`);

function DockLens(){
  return <svg className="dock-defs" aria-hidden="true" width="0" height="0">
    <defs><filter id="izju-moving-lens" primitiveUnits="objectBoundingBox" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
      <feImage href={lensMap} x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="edge"/>
      <feDisplacementMap in="SourceGraphic" in2="edge" scale=".115" xChannelSelector="R" yChannelSelector="G"/>
    </filter></defs>
  </svg>;
}

function useDockLens(active:ModuleId, openModule:WorkspaceProps["openModule"]){
  const rail=useRef<HTMLElement>(null);
  const lens=useRef<HTMLDivElement>(null);
  const drag=useRef<{id:number;start:number;moving:boolean}|null>(null);
  const suppressClick=useRef(false);

  function align(instant=false, hover?:HTMLElement){
    const nav=rail.current!, glass=lens.current!;
    const selected=hover??nav.querySelector<HTMLElement>('[aria-current="page"]');
    glass.hidden=!selected;
    if(!selected)return;
    if(instant)glass.style.transition="none";
    const offset=selected.getBoundingClientRect().top-nav.getBoundingClientRect().top;
    glass.style.transform="translateY("+offset+"px)";
    if(instant){glass.getBoundingClientRect();glass.style.transition=""}
  }
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(()=>align(true));
    observer.observe(rail.current!);
    align(true);
    return ()=>observer.disconnect();
  },[]);
  useLayoutEffect(()=>{align()},[active]);

  function track(e:React.PointerEvent<HTMLElement>){
    const contact=drag.current;
    if(!contact||contact.id!==e.pointerId)return;
    if(!contact.moving && Math.abs(e.clientY-contact.start)<5)return;
    contact.moving=true;
    const glass=lens.current!,nav=rail.current!;
    const buttons=nav.querySelectorAll<HTMLButtonElement>("[data-module-id]");
    const y=e.clientY-nav.getBoundingClientRect().top-buttons[0].offsetHeight/2;
    glass.hidden=false;
    glass.dataset.drag="true";
    glass.style.transform="translateY("+Math.max(buttons[0].offsetTop,Math.min(y,buttons[buttons.length-1].offsetTop))+"px)";
  }
  function release(e:React.PointerEvent<HTMLElement>){
    const contact=drag.current;
    if(!contact||contact.id!==e.pointerId)return;
    drag.current=null;
    if(!contact.moving)return;
    suppressClick.current=true;
    const nav=rail.current!,glass=lens.current!;
    const y=glass.getBoundingClientRect().top+glass.offsetHeight/2;
    delete glass.dataset.drag;
    const buttons=Array.from(nav.querySelectorAll<HTMLButtonElement>("[data-module-id]"));
    const nearest=buttons.reduce((best,b)=>Math.abs(b.getBoundingClientRect().top+b.offsetHeight/2-y)<Math.abs(best.getBoundingClientRect().top+best.offsetHeight/2-y)?b:best);
    const next=nearest.dataset.moduleId as ModuleId;
    if(e.type==="pointerup"&&next!==active)openModule(next);
    else align();
  }
  return {rail,lens,handlers:{
    onPointerOver(e:React.PointerEvent<HTMLElement>){
      if(e.pointerType!=="mouse"||drag.current||e.buttons)return;
      const target=(e.target as Element).closest<HTMLElement>("button");
      if(target&&(!(e.relatedTarget instanceof Node)||!target.contains(e.relatedTarget)))align(false,target);
    },
    onPointerLeave(e:React.PointerEvent<HTMLElement>){
      if(e.pointerType==="mouse"&&!drag.current)align();
    },
    onPointerDown(e:React.PointerEvent<HTMLElement>){
      suppressClick.current=false;
      const button=(e.target as Element).closest("button[data-module-id]");
      if(!button||!e.isPrimary||e.button!==0)return;
      drag.current={id:e.pointerId,start:e.clientY,moving:false};
      button.setPointerCapture(e.pointerId);
    },
    onPointerMove:track,onPointerUp:release,onPointerCancel:release,
    onClickCapture(e:React.MouseEvent<HTMLElement>){
      if(suppressClick.current&&e.detail){e.preventDefault();e.stopPropagation()}
      suppressClick.current=false;
    }
  }};
}

export function OrbitalHub(props: HubProps) {
  const {state,actorId,openModule,onSearch,focused,active}=props;
  const [today, setToday] = useState("");
  useEffect(() => {
    const tick = () => setToday(new Date().toISOString());
    tick();
    const timer = window.setInterval(tick, 60000);
    return () => window.clearInterval(timer);
  }, []);
  const progress = computeTeamProgress(state);
  const plans = (state.personalPlans ?? []).filter((item) => item.userId === actorId && item.horizon === "today" && !item.done);
  const tasks = state.tasks.filter((item) => item.status === "open" && item.assigneeIds.includes(actorId))
    .sort((a,b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
  const unread = unreadNotices(state, actorId).length;
  const reviews = state.currentUser.role === "admin" ? state.canvasNodes.filter((item) => item.data.status === "pending_review").length : 0;
  const summaries: Record<Exclude<ModuleId, "personal">, string> = {
    canvas: `总进度 ${progress.overall.percent}%`, table: `待办 ${tasks.length} 项`, docs: `${state.docs.length} 篇文档`,
    drive: `${state.files.length} 个文件`, calendar: `近期 ${today ? state.calendarEvents.filter((item) => item.kind !== "log" && item.start >= today.slice(0,10)).length : state.calendarEvents.length} 项`,
    journal: "团队工作时间线",
    notifications: unread ? `${unread} 条未读` : "消息已读完",
  };

  const date = today && new Date(today).toLocaleDateString("zh-CN",{month:"long",day:"numeric",weekday:"long"});
  const count = plans.length+tasks.length;
  const {rail,lens,handlers}=useDockLens(active,openModule);
  return <div className="paper-space" data-module={focused}>
    <DockLens/>
    <div className="paper-brand"><HelixCoreLogo size={34}/></div>
    <nav ref={rail} {...handlers} className="paper-nav" aria-label="工作区切换">
      <div className="dock-glass" aria-hidden="true"/>
      <button className="paper-search" onClick={onSearch} aria-label="全局搜索" ><Search/><span className="dock-label" aria-hidden="true">全局搜索 · Ctrl K</span></button>
      <button className="rail-personal" data-module-id="personal" aria-label="个人工作台" aria-current={!focused?"page":undefined}
        onClick={()=>{openModule("personal");window.scrollTo(0,0)}}><UserRound/><span className="dock-label" aria-hidden="true">个人工作台</span></button>
      <div className="rail-team" role="group" aria-label="团队空间">
      {orbitModules.filter(item=>item.id!=="notifications").map(({id,name,icon:Icon})=><button key={id} data-module-id={id} aria-label={name} aria-current={focused&&active===id?"page":undefined} onClick={()=>openModule(id)}>
        <Icon/><span className="dock-label" aria-hidden="true">{name} · {summaries[id]}</span>
      </button>)}
      </div>
      <div ref={lens} aria-hidden="true" className="dock-selection"
        onTransitionRun={e=>{if(e.propertyName==="transform")e.currentTarget.dataset.sliding="true"}}
        onTransitionEnd={e=>{if(e.propertyName==="transform")delete e.currentTarget.dataset.sliding}}
        onTransitionCancel={e=>{if(e.propertyName==="transform")delete e.currentTarget.dataset.sliding}}/>
    </nav>
    {!focused && <main className="paper-body">
      <header><WorkspaceHeading page="personal"/><time>{date}</time></header>
      <div className="paper-intro">
        <div><h2 className="welcome-name">{state.currentUser.name}，你好<span>.</span></h2>
        <p>{count ? <>{plans.length} 项今日计划　·　{tasks.length} 项待办任务</> : "今天暂无待办"}<button onClick={()=>openModule("notifications")}>　·　{unread} 条未读通知</button>{reviews>0&&<button onClick={()=>openModule("canvas")}>　·　{reviews} 项待审</button>}</p>
        <button className="paper-progress" onClick={()=>openModule("canvas")}><ProgressReadout summary={progress.overall} label="全队进度"/></button></div>
        <aside className="iris-garden" aria-hidden="true">
          <div className="iris-flowers"><i className="iris-roost"/></div>
          <i className="garden-perch"/>
        </aside>
      </div>
      <PersonalWorkspace {...props}/>
    </main>}
  </div>;
}
