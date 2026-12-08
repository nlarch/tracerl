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
    "border border-[var(--border-default)] bg-[var(--surface-1)] text-[var(--fg-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]",
  ghost:
    "border border-transparent bg-transparent text-[var(--fg-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--fg-primary)]",
  primary:
    "border border-[var(--accent)] bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] font-medium",
  danger:
    "border border-red-200 bg-red-50 text-red-700 hover:border-red-300 hover:bg-red-100 font-medium",
  warning:
    "border border-amber-300 bg-amber-50 text-amber-900 hover:border-amber-400 hover:bg-amber-100 font-medium",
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
        "inline-flex shrink-0 items-center justify-center rounded-[5px] whitespace-nowrap transition-[background-color,border-color,color]",
        "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]",
        "disabled:pointer-events-none disabled:opacity-45",
        VARIANT[variant],
        SIZE[size],
        active && "border-[var(--accent)] bg-[var(--accent-muted)] text-[var(--accent-hover)] font-medium",
        className,
      )}
      {...props}
    />
  );
}
