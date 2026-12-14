"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { createIris } from "./irisWing";
import { extent, IrisDetails, texture } from "./IrisDetails";

// The real button remains fixed so Muse stays accessible below the fold.
// Its large position and both landing points come from the illustrated header.
export function useGarden(panel:RefObject<HTMLDivElement|null>,home:boolean) {
  useLayoutEffect(()=>{
    const el=panel.current!;
    const perch=document.querySelector<HTMLElement>(".garden-perch");
    const flower=document.querySelector<HTMLElement>(".iris-roost");
    if(!home || !perch || !flower) return;
    function align(){
      const ball=perch!.getBoundingClientRect(), iris=flower!.getBoundingClientRect();
      const expanded=ball.top>Math.max(15,ball.width*.36) && ball.bottom<innerHeight-145;
      el.classList.toggle("in-garden",expanded);
      if (!expanded) return;
      const clearance=Math.min(iris.top,ball.top)-ball.width*.62;
      el.style.setProperty("--lift",Math.max(0,Math.min(clearance,ball.width*.25))+"px");
      el.style.setProperty("--ball-size",ball.width+"px");
      el.style.setProperty("--ball-top",ball.top+"px");
      el.style.setProperty("--ball-right",(innerWidth-ball.right)+"px");
      el.style.setProperty("--flight-x",(iris.left-ball.left-ball.width*.24)+"px");
      el.style.setProperty("--flight-y",(iris.top-ball.top-ball.height*.091)+"px");
    }
    align();
    const observer=new ResizeObserver(align);
    observer.observe(perch.parentElement!);
    observer.observe(perch);
    window.addEventListener("scroll",align,{passive:true});
    window.addEventListener("resize",align);
    return ()=>{
      observer.disconnect();
      window.removeEventListener("scroll",align);
      window.removeEventListener("resize",align);
      el.classList.remove("in-garden");
    };
  },[panel,home]);
}

export function GardenButterfly({open,count}:{open:boolean;count:number}){
  const anchor=useRef<HTMLSpanElement>(null);
  const render=useRef<((t:number)=>void)|null>(null);
  const progress=useRef(0);
  const lastCount=useRef(count);

  useEffect(()=>{
    const el=anchor.current!;
    const panel=el.closest(".dot-companion")!;
    const canvas=el.querySelector("canvas")!;
    const body=el.querySelector<SVGSVGElement>(".iris-body")!;
    const fallback=el.querySelectorAll<SVGElement>(".iris-fold");
    const image=new Image();
    const reduced=matchMedia("(prefers-reduced-motion: reduce)");
    let model:ReturnType<typeof createIris>=null;
    let frame=0, idle=0, last=0, flutter=0;
    const hover=()=>{ flutter=performance.now(); wake() };
    const target=()=>panel.querySelector(".dot-orb")?.getAttribute("aria-expanded")==="true"?1:0;
    function draw(now:number) {
      frame=0;
      const end=target(), delta=Math.max(0,Math.min(40,now-last))/820;
      last=now;
      const t=progress.current=reduced.matches?end:Math.max(0,Math.min(1,progress.current+(end?delta:-delta)));
      const u=t*t*(3-2*t);
      const arc=Math.sin(u*Math.PI);
      const age=(now-flutter)/800;
      const pulse=!reduced.matches && flutter && age>=0 && age<1 ? Math.sin(age*Math.PI)**2 : 0;
      const phase=22.95+Math.PI*6*t-pulse*2.25;
      const fold=1-.93*arc-.32*pulse;
      const bank=.65-1.49*arc;
      const pitch=-.10+.05*arc;
      el.style.transform=`translate3d(calc(var(--flight-x) * ${u}),calc(var(--flight-y) * ${u} - var(--lift) * ${arc}),0) scale(${1+arc*.32})`;
      body.style.transform=`rotate(${bank}rad) scaleY(${Math.cos(pitch)})`;
      if(model)model.draw(phase,bank,pitch,.82+.18*arc,extent,fold);
      else fallback.forEach((part,i)=>{
        part.style.transform=`rotate(${bank}rad) perspective(600px) rotateY(${(i?1:-1)*(.55-.47*Math.cos(phase)) + fold*.58}rad)`;
      });
      if(t!==end || (flutter && age<1 && !reduced.matches))frame=requestAnimationFrame(draw);
    }
    function wake(){
      if(!frame){
        last=performance.now();
        frame=requestAnimationFrame(draw);
      }
    }
    image.onload=()=>{
      model=createIris(canvas,image);
      el.classList.toggle("iris-webgl",!!model);
      wake();
    };
    image.src=texture;
    const button=panel.querySelector("button")!;
    button.addEventListener("pointerenter",hover);
    if(!reduced.matches)idle=window.setInterval(()=>{
      if(!document.hidden && !target() && panel.classList.contains("in-garden"))hover();
    },14500);
    render.current=(alert)=>alert?hover():wake();
    draw(performance.now());
    return ()=>{
      render.current=null;
      image.onload=null;
      button.removeEventListener("pointerenter",hover);
      clearInterval(idle);
      cancelAnimationFrame(frame);
      model?.dispose();
    };
  },[]);
  useEffect(()=>{
    render.current?.(count>lastCount.current?1:0);
    lastCount.current=count;
  },[open,count]);
  return <span className="garden-butterfly" aria-hidden="true" ref={anchor}>
    <span className="iris-flight"><canvas width="340" height="340"/><IrisDetails/></span>
  </span>;
}
