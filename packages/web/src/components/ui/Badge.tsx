import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export type BadgeTone = "neutral" | "breach" | "propagation" | "sterile" | "accent" | "healed";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

const TONE: Record<BadgeTone, string> = {
  neutral: "border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--fg-secondary)]",
  breach: "border-[#f0c0ba] bg-[#fdeceb] text-[#a3261b]",
  propagation: "border-[#edd2a4] bg-[#fef5e7] text-[#8a5108]",
  sterile: "border-[#b8dfc8] bg-[#ebf7f0] text-[#1f5c3b]",
  accent: "border-[#b7dce9] bg-[#edf6fa] text-[#014666]",
  healed: "border-[#b7dce9] bg-[#edf6fa] text-[#014666]",
};

export function Badge({ tone = "neutral", className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[11px] font-medium leading-none",
        TONE[tone],
        className,
      )}
      {...props}
    />
  );
}
