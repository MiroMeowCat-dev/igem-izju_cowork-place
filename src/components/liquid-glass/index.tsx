"use client";

import { AnimatePresence, motion, type HTMLMotionProps } from "framer-motion";
import type { HTMLAttributes, ReactNode } from "react";

const spring = { type: "spring" as const, stiffness: 440, damping: 30 };

export function GlassSurface({ children, className = "", refract = false, ...props }: HTMLAttributes<HTMLDivElement> & { refract?: boolean }) {
  return <div className={`glass-surface ${refract ? "glass-refract" : ""} ${className}`} {...props}>{children}</div>;
}

export function GlassPill({ children, className = "", ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={`glass-pill ${className}`} {...props}>{children}</span>;
}

export function GlassButton({ children, className = "", ...props }: HTMLMotionProps<"button">) {
  return <motion.button whileTap={{ scale: 0.94 }} transition={spring} className={`glass-button ${className}`} {...props}>{children}</motion.button>;
}

export function GlassDock({ children, visible }: { children: ReactNode; visible: boolean }) {
  return <AnimatePresence>{visible && <motion.div initial={{ opacity: 0, y: 32, scale: .94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 25, scale: .95 }} transition={spring} className="glass-dock">{children}</motion.div>}</AnimatePresence>;
}

export function GlassModal({ children, open, onClose, className = "" }: { children: ReactNode; open: boolean; onClose: () => void; className?: string }) {
  return <AnimatePresence>{open && <motion.div className="modal-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={onClose}><motion.div className={`glass-modal ${className}`} initial={{ opacity: 0, y: 28, scale: .96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 20, scale: .97 }} transition={spring} onMouseDown={(event) => event.stopPropagation()}>{children}</motion.div></motion.div>}</AnimatePresence>;
}
