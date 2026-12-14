import { useId } from "react";

export const texture = "/iris-wings.webp";
export const extent = 450;

export function IrisDetails() {
  const id=useId();
  return <>
      {[1,-1].map(side=><svg key={side} className="iris-fold" viewBox="-225 -225 450 450">
        <defs><clipPath id={`petal${id}${side}`}><path d="M0 0C19 -67 135 -165 148 -95C161 -48 121 21 79 9C134 33 111 99 63 91C26 85 7 46 0 0"/></clipPath></defs>
        <g transform={`scale(${side} 1)`} clipPath={`url(#petal${id}${side})`}>
          <image href={texture} x="-810" y="-211" width="972" height="648"/>
        </g>
      </svg>)}
      <svg className="iris-body" viewBox="-225 -225 450 450">
        <defs>
          <linearGradient id={id+"ink"}><stop stopColor="#123956"/><stop offset="1" stopColor="#3082a6"/></linearGradient>
          <linearGradient id={id+"prism"} x2="0" y2="1"><stop stopColor="#ffbb50"/><stop offset=".38" stopColor="#fa7490"/><stop offset=".67" stopColor="#8750e8"/><stop offset="1" stopColor="#3e7ce4"/></linearGradient>
        </defs>
        <path fill="none" stroke={`url(#${id}ink)`} strokeWidth=".62" d="M-2 -54 C-9 -97 -40 -135 -51 -119 Q-56 -108 -44 -111 M2 -54 C9 -97 40 -135 51 -119 Q56 -108 44 -111"/>
        <path fill={`url(#${id}ink)`} d="M0 2 C-1 -11 -7 -41 0 -41 C6 -41 1 -15 0 2"/>
        <circle className="iris-seed" cy="-50" r="4.9" fill={`url(#${id}prism)`}/>
      </svg>

  </>;
}
