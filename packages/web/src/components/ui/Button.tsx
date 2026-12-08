import type { ButtonHTMLAttributes } from "react";
import { cn } from "./cn";

export type ButtonVariant = "default" | "ghost" | "primary" | "danger" | "warning";
export type ButtonSize = "xs" | "sm";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
}

const VARIANT: Record<ButtonVariant, string> = {
  default:
    "border border-[var(--border-default)] bg-[var(--surface-2)] text-[var(--fg-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-3)]",
  ghost:
    "border border-transparent bg-transparent text-[var(--fg-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--fg-primary)]",
  primary:
    "border border-[var(--fg-primary)] bg-[var(--fg-primary)] text-[var(--surface-0)] hover:bg-zinc-200 font-medium",
  danger:
    "border border-red-500/40 bg-red-500/15 text-red-200 hover:bg-red-500/25 font-medium",
  warning:
    "border border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 font-medium",
};

const SIZE: Record<ButtonSize, string> = {
  xs: "h-6 px-2 text-[11px] gap-1",
  sm: "h-7 px-2.5 text-xs gap-1.5",
};

export function Button({ variant = "default", size = "sm", active = false, className, type = "button", ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-[4px] whitespace-nowrap transition-colors",
        "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]",
        "disabled:pointer-events-none disabled:opacity-40",
        VARIANT[variant],
        SIZE[size],
        active && "border-[var(--accent)] bg-[var(--accent-muted)] text-[var(--fg-primary)]",
        className,
      )}
      {...props}
    />
  );
}
