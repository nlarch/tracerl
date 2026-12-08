import { ChevronDown } from "lucide-react";
import { useApp } from "../store/appStore";

export function CartridgeSelector() {
  const { index, cartridge, switchCartridge, status } = useApp();
  if (!index) return null;
  return (
    <label className="relative inline-flex items-center gap-1.5 text-[11px] text-[var(--fg-muted)]">
      <span className="hidden sm:inline">Cartridge</span>
      <div className="relative inline-flex items-center">
        <select
          className="h-6 appearance-none rounded-[4px] border border-[var(--border-default)] bg-[var(--surface-2)] pr-6 pl-2 font-mono text-[11px] text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)] disabled:opacity-40"
          value={cartridge?.id ?? index.default}
          disabled={status === "booting"}
          onChange={(e) => void switchCartridge(e.target.value)}
          data-testid="cartridge-select"
        >
          {index.cartridges.map((c) => (
            <option key={c.id} value={c.id} disabled={!c.path} className="bg-[var(--surface-1)] text-[var(--fg-primary)]">
              {c.label}
              {c.path ? "" : " — pending"}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 text-[var(--fg-muted)]" />
      </div>
    </label>
  );
}
