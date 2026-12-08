import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export type BadgeTone = "neutral" | "breach" | "propagation" | "sterile" | "accent" | "healed";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

const TONE: Record<BadgeTone, string> = {
  neutral: "border-slate-200 bg-slate-100 text-slate-700",
  breach: "border-red-200 bg-red-50 text-red-700",
  propagation: "border-amber-200 bg-amber-50 text-amber-800",
  sterile: "border-emerald-200 bg-emerald-50 text-emerald-700",
  accent: "border-teal-200 bg-teal-50 text-teal-800",
  healed: "border-blue-200 bg-blue-50 text-blue-700",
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
