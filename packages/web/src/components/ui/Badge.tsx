import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export type BadgeTone = "neutral" | "breach" | "propagation" | "sterile" | "accent";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

const TONE: Record<BadgeTone, string> = {
  neutral: "border-[var(--border-default)] bg-[var(--surface-2)] text-[var(--fg-secondary)]",
  breach: "border-red-500/35 bg-red-500/12 text-red-300",
  propagation: "border-amber-500/35 bg-amber-500/12 text-amber-300",
  sterile: "border-emerald-500/35 bg-emerald-500/12 text-emerald-300",
  accent: "border-sky-400/35 bg-sky-400/12 text-sky-300",
};

export function Badge({ tone = "neutral", className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-[3px] border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider leading-none",
        TONE[tone],
        className,
      )}
      {...props}
    />
  );
}
