"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { createIris } from "./irisWing";
import "./butterfly.css";

import { IrisDetails, extent, texture } from "./IrisDetails";
const mix = (a:number,b:number,t:number) => a+(b-a)*t;
function ease(t:number,a:number,b:number) {
  const u = Math.max(0, Math.min(1, (t-a)/(b-a)));
  return u*u*(3-2*u);
}

// Hermite tangents carry velocity across the turn and the closest approach.
function path(t:number, keys:number[][]) {
  const i = keys.findIndex(k=>k[0]>=t);
  if (i<=0) return keys[i===0 ? 0 : keys.length-1][1];
  const [a,x,m]=keys[i-1], [b,y,n]=keys[i];
  const u=(t-a)/(b-a);
  return mix(x,y,u*u*(3-2*u))+(b-a)*u*(1-u)*((1-u)*m-u*n);
}

type Model = ReturnType<typeof createIris>;

export function ButterflyEntrance({ flying, finish }: { flying:boolean; finish:()=>void }) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const model = useRef<Model>(null);
  const art = useRef<HTMLImageElement | null>(null);

  useEffect(()=>{
    let live=true, warmFrame=0;
    const surface=canvas.current!;
    const sheet=new Image();
    art.current=sheet;
    sheet.onload=()=>{
      if (!live) return;
      const resolution=Math.min(1600,Math.ceil(Math.min(innerWidth*1.5,innerHeight*2.2)*devicePixelRatio));
      surface.width=surface.height=resolution;
      model.current=createIris(surface,sheet);
      // Prime GPU compositing while the account picker is visible.
      let passes=0;
      function prime() {
        if (!model.current || !stage.current?.classList.contains("iris-preload")) return;
        model.current.draw(0,0,0,1,extent);
        if (++passes<8) warmFrame=requestAnimationFrame(prime);
      }
      prime();
    };
    sheet.src=texture;
    return ()=>{
      live=false;
      cancelAnimationFrame(warmFrame);
      sheet.onload=null;
      model.current?.dispose();
      model.current=null;
    };
  },[]);

  useLayoutEffect(()=>{
    if (!flying) return;
    const root=stage.current!;
    const login=document.querySelector<HTMLElement>(".helix-login")!;
    const logo=login.querySelector<SVGSVGElement>(".iorbit-mark svg")!;
    const mark=login.querySelector<HTMLElement>(".iorbit-mark b")!;
    const form=login.querySelector<HTMLElement>(".helix-terminal")!;
    const corners=login.querySelectorAll<HTMLElement>(".helix-login-chrome > *, .helix-login-footer > *");
    const dot=document.querySelector<HTMLElement>(".dot-orb")!;
    const garden=document.querySelector<HTMLElement>(".iris-flowers");
    const flight=root.querySelector<HTMLElement>(".iris-flight")!;
    const body=root.querySelector<SVGSVGElement>(".iris-body")!;
    const backup=root.querySelectorAll<SVGSVGElement>(".iris-fold");
    const loops=logo.querySelectorAll("g");
    const stem=logo.querySelector<SVGPathElement>("svg > path")!;
    const seed=logo.querySelector("circle")!;
    const head=body.querySelector("circle")!;
    const pigment=logo.querySelector("radialGradient")!;
    let w=0,h=0,x0=0,y0=0,x1=0,y1=0,initial=0,rest=0;
    const measure=()=>{
      logo.style.transform="";
      const from=logo.getBoundingClientRect(), to=dot.getBoundingClientRect();
      w=innerWidth; h=innerHeight;
      x0=from.left+from.width/2; y0=from.top+from.height/2;
      x1=to.left+to.width*.24; y1=to.top+to.height*.091;
      rest=to.width*.88; initial=from.width;
    };
    measure();
    let frame=0,previous=0,elapsed=0,readyFrames=0;
    const exit=(e:KeyboardEvent)=>{if(e.key==="Escape")finish()};
    window.addEventListener("resize",measure);
    window.addEventListener("keydown",exit);
    const waiting=performance.now();
    function draw(now:number) {
      if (!art.current?.complete) {
        if (now-waiting>850) {finish();return}
        frame=requestAnimationFrame(draw);
        return;
      }
      if (!art.current.naturalWidth) {finish();return}
      if (!previous) {
        previous=now;
        root.classList.toggle("iris-webgl",!!model.current);
      }
      // Wait for the first workspace paint, without charging it to the flight.
      if (readyFrames<6 && now-waiting<1500) {
        readyFrames=now-previous>45 ? 0 : readyFrames+1;
        previous=now;
        flight.style.opacity=".002";
        flight.style.transform=`translate3d(${x0}px,${y0}px,0) scale(${initial/900})`;
        model.current?.draw(0,0,0,1,extent);
        frame=requestAnimationFrame(draw);
        return;
      }
      // Avoid jumping straight past the transformation if first paint stalls.
      elapsed+=Math.min(40,now-previous);
      previous=now;
      const t=elapsed/5100;
      if (t>.74 && t<.95) {
        const target=dot.getBoundingClientRect();
        x1=target.left+target.width*.24;
        y1=target.top+target.height*.091;
        rest=target.width*.88;
      }
      const morph=ease(t,0,.157), land=ease(t,.833,.956);
      const peak=Math.min(w*1.09,h*1.49);
      const mid=Math.min(w*.38,h*.345);
      const x=path(t,[[0,x0,0],[.208,w*.472,0],[.413,w*.255,0],
        [.602,w*.5,w*1.84],[.797,w*.795,w*.92],[.935,x1,0]]);
      const y=path(t,[[0,y0,0],[.152,h*.373,h*.06],[.31,h*.56,h*1.3],
        [.432,h*.686,0],[.605,h*.525,-h*1.35],[.813,h*.19,-h*1.32],
        [.907,Math.max(16,y1-5),0],[.947,y1,0]]);
      const span=path(t,[[0,initial,0],[.2,mid,mid*.4],[.374,mid*1.06,mid],
        [.604,peak,0],[.82,mid*.59,-mid*3],[.941,rest,0]]);
      const bank=path(t,[[0,0,0],[.112,.29,0],[.28,-.5,0],[.416,-.09,3.8],
        [.55,.52,0],[.735,.39,0],[.865,.62,0],[.953,.65,0]]);
      const strength=morph*(1-.18*land);
      const pitch=mix(-(.08+.15*Math.sin(t*11)**2)*strength,-.10,land);
      const phase=mix(54*(t-.604)+.53-1.38*Math.sin((t-.604)*10),22.95,land);
      const bob=Math.sin(phase)*strength*span*.014*(1-land);

      if (t<.19) {
        logo.style.transform=`translate(${x-x0}px,${y-y0+bob}px) rotate(${bank}rad) scale(${span/initial})`;
        loops.forEach((loop,i)=>{
          loop.style.transformOrigin="0px 160px";
          loop.style.transform=`scale(${i?-1:1},${1-.26*ease(t,0,.12)}) rotate(${-8*morph}deg)`;
        });
        const bloom=ease(t,0,.124);
        pigment.setAttribute("r",String(1+410*bloom));
        // Both SVGs use the same screen origin. Match the seed to the
        // butterfly head (-50 / 300 of the rendered span) before the crossfade.
        const meet=ease(t,.004,.085);
        seed.style.transform=`translateY(${(132-320/6)*meet}px) scale(${1-.75*meet})`;
        head.style.opacity=String(ease(t,.08,.108));
        // Reveal the actual textured wings from the light at the head.
        const radius=82*ease(t,.021,.147);
        flight.style.maskImage=t<.147
          ? `radial-gradient(circle at 50% ${22.5+16.4*meet}%, black ${Math.max(0,radius-12)}%, transparent ${radius+5}%)`
          : "";
        stem.style.transform=`scale(${1-.72*morph},${1-.6*morph})`;
      }
      logo.style.opacity=String(1-ease(t,.046,.117));
      mark.style.opacity=String(1-ease(t,.046,.153));

      const zoom=span/900;
      flight.style.transform=`translate3d(${x}px,${y+bob}px,0) scale(${zoom})`;
      flight.style.opacity=String(ease(t,.031,.096));
      body.style.transform=`rotate(${bank}rad) scaleY(${Math.cos(pitch)})`;
      if (model.current) {
        model.current.draw(phase,bank,pitch,strength,extent,land);
      } else {
        backup.forEach((part,i)=>{
          const fold=strength*(.55-.46*Math.cos(phase-.45));
          part.style.transform=`rotate(${bank}rad) perspective(750px) rotateY(${(i?1:-1)*fold}rad)`;
        });
      }

      // Keep the form visible until the near wing actually crosses it.
      const narrow=w<=780;
      form.style.opacity=String(1-ease(t,narrow ? .427 : .536,narrow ? .535 : .61));
      corners.forEach((el,i)=>{
        const leave=[.547,.657,.48,.571][i];
        el.style.opacity=String(1-ease(t,leave,leave+.058));
      });
      if (t>.49 && t<.78) {
        const edge=mix(-20,120,ease(t,.49,.78));
        login.style.maskImage=`linear-gradient(to top right, transparent ${edge-20}%, black ${edge+20}%)`;
      } else if (t>=.78) login.style.visibility="hidden";
      if(garden){
        const edge=mix(-20,120,ease(t,.54,.915));
        garden.style.maskImage=`linear-gradient(108deg,black ${edge-17}%,transparent ${edge+17}%)`;
      }
      if (t<1) frame=requestAnimationFrame(draw);
      else finish();
    }
    frame=requestAnimationFrame(draw);
    return ()=>{
      cancelAnimationFrame(frame);
      window.removeEventListener("resize",measure);
      window.removeEventListener("keydown",exit);
      login.style.maskImage=login.style.visibility=logo.style.transform=logo.style.opacity=mark.style.opacity="";
      if(garden)garden.style.maskImage="";
      form.style.opacity="";
      corners.forEach(el=>{el.style.opacity=""});
      pigment.setAttribute("r","1");
      flight.style.maskImage=head.style.opacity="";
      seed.style.transform=stem.style.transform="";
      loops.forEach(loop=>{loop.style.transform=loop.style.transformOrigin=""});
    };
  },[flying,finish]);

  return <div ref={stage} className={flying?"pond-stage":"iris-preload"} aria-hidden={!flying}>
    <div className="iris-flight" aria-hidden="true">
      <canvas ref={canvas}/>
      <IrisDetails/>
    </div>
    {flying && <button type="button" onClick={finish}>跳过动画 ↗</button>}
  </div>;
}
