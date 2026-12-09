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
    "border border-[var(--border-default)] bg-[var(--surface-1)] text-[var(--fg-primary)] hover:border-[var(--fg-primary)] hover:bg-[var(--surface-2)]",
  ghost:
    "border border-transparent bg-transparent text-[var(--fg-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--fg-primary)]",
  primary:
    "border border-[var(--fg-primary)] bg-[var(--fg-primary)] text-white hover:bg-[#232730] font-medium",
  danger:
    "border border-[#e8b4ae] bg-[#fdeceb] text-[#a3261b] hover:border-[#d63d2e] hover:bg-[#fbdad7] font-medium",
  warning:
    "border border-[#e5c490] bg-[#fef5e7] text-[#8a5108] hover:border-[#c97a16] hover:bg-[#fcebd0] font-medium",
};

const SIZE: Record<ButtonSize, string> = {
  xs: "h-7 px-2.5 text-[11.5px] gap-1.5",
  sm: "h-8 px-3 text-xs gap-1.5",
};

export function Button({ variant = "default", size = "sm", active = false, className, type = "button", ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[5px] whitespace-nowrap transition-[background-color,border-color,color]",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]",
        "disabled:pointer-events-none disabled:opacity-45",
        VARIANT[variant],
        SIZE[size],
        active && "border-[var(--fg-primary)] bg-[var(--fg-primary)] text-white hover:bg-[#232730] font-medium",
        className,
      )}
      {...props}
    />
  );
}
