import { useId } from "react";

export function HelixCoreLogo({size=220,showWordmark=false}:{size?:number;showWordmark?:boolean}) {
  const id = useId();
  return <span className="iorbit-mark">
    <svg width={size} height={size} viewBox="-160 0 320 320" role="img" aria-label="iGEM · iZJU 基因双环">
      <defs>
        <linearGradient id={id+"seed"} x1="0" y1=".15" x2=".86" y2=".88">
          <stop stopColor="#ffba47"/><stop offset=".25" stopColor="#fa7088"/>
          <stop offset=".57" stopColor="#8050ea"/><stop offset=".8" stopColor="#3767e6"/><stop offset="1" stopColor="#42d2cb"/>
        </linearGradient>
        {showWordmark && <radialGradient id={id+"wash"} gradientUnits="userSpaceOnUse" cx="0" cy="28" r="1">
          <stop stopColor="#fdaa40"/><stop offset=".23" stopColor="#f47290"/>
          <stop offset=".5" stopColor="#8954df"/><stop offset=".76" stopColor="#466aef"/>
          <stop offset=".89" stopColor="#50bfc8"/><stop offset="1" stopColor="#18191e"/>
        </radialGradient>}
      </defs>
      {[1,-1].map(direction=><g key={direction} transform={"scale("+direction+" 1)"}>
        <path fill={showWordmark ? `url(#${id}wash)` : "currentColor"} d="M24 69 C84 33 132 24 146 49 C170 91 86 200 0 257 C-67 300 -130 318 -147 287 C-171 246 -99 149 -24 99 L-24 111 C-100 167 -152 253 -136 277 C-121 300 -55 269 0 234 C79 179 153 86 133 55 C120 36 67 56 24 81 Z"/>
      </g>)}
      <path fill={showWordmark ? `url(#${id}wash)` : "currentColor"} d="M-14 65H14V211L0 222L-14 211Z M-14 278L0 269L14 278V310H-14Z"/>
      <circle cx="0" cy="28" r="21" className="iris-seed" fill={`url(#${id}seed)`}/>
    </svg>
    {showWordmark && <b>iGEM · iZJU</b>}
  </span>;
}
export const PlasmidOrbitLogo = HelixCoreLogo;
