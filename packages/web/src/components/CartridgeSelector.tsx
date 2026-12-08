import { ChevronDown } from "lucide-react";
import { useApp } from "../store/appStore";

export function CartridgeSelector() {
  const { index, cartridge, switchCartridge, status } = useApp();
  if (!index) return null;

  const fullSurgeries = index.cartridges.filter((c) => !c.synthetic && c.id !== "038-4min" && Boolean(c.path));
  const activeId = cartridge?.id ?? index.default;
  const activeEntry = index.cartridges.find((c) => c.id === activeId);

  const visibleEntries =
    fullSurgeries.length > 0
      ? activeEntry && !fullSurgeries.some((c) => c.id === activeEntry.id)
        ? [activeEntry, ...fullSurgeries]
        : fullSurgeries
      : index.cartridges;

  const realSurgeries = visibleEntries.filter((c) => !c.synthetic);
  const fixtures = visibleEntries.filter((c) => c.synthetic);

  return (
    <label className="relative inline-flex items-center text-xs text-[var(--fg-secondary)]">
      <span className="sr-only">Select surgery cartridge</span>
      <div className="relative inline-flex items-center">
        <select
          className="h-7 appearance-none rounded-[6px] border border-[var(--border-default)] bg-[var(--surface-0)] pr-7 pl-2.5 text-xs font-medium text-[var(--fg-primary)] transition-[border-color,background-color] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)] disabled:opacity-45"
          value={activeId}
          disabled={status === "booting"}
          onChange={(e) => void switchCartridge(e.target.value)}
          data-testid="cartridge-select"
        >
          {realSurgeries.length > 0 && (
            <optgroup label="MM-OR Surgeries">
              {realSurgeries.map((c) => (
                <option key={c.id} value={c.id} disabled={!c.path}>
                  {c.label}
                  {c.path ? "" : " (pending)"}
                </option>
              ))}
            </optgroup>
          )}
          {fixtures.length > 0 && (
            <optgroup label="Test Fixtures">
              {fixtures.map((c) => (
                <option key={c.id} value={c.id} disabled={!c.path}>
                  {c.id}
                  {c.path ? "" : " (pending)"}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-[var(--fg-muted)]" />
      </div>
    </label>
  );
}
