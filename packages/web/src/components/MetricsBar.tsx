import { Popover } from "@base-ui/react/popover";
import { ChevronDown, Cpu } from "lucide-react";
import { fmtBytes, fmtMs, plural } from "../lib/time";
import { useApp } from "../store/appStore";

function Metric({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId?: string }) {
  return (
    <div className="flex flex-col gap-0.5 bg-[var(--surface-1)] px-3 py-2" title={hint} data-testid={testId}>
      <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--fg-muted)]">{label}</span>
      <span className="tabular font-mono text-xs font-medium text-[var(--fg-primary)]">{value}</span>
    </div>
  );
}

/**
 * Compact header telemetry strip + Base UI Popover inspector.
 * All numbers come directly from manifest.json and live WASM performance timers.
 */
export function MetricsBar() {
  const { cartridge, boot } = useApp();
  if (!cartridge || !boot) return null;
  const m = cartridge.manifest;
  const ratio = m.compression_ratio !== null ? `${Math.round(m.compression_ratio).toLocaleString("en-US")}×` : "n/a";
  const ratioHint =
    m.video && m.video.bytes !== null && m.compression_ratio !== null
      ? `video ${fmtBytes(m.video.bytes)} → scene.rl ${m.artifacts.rl_bytes ? fmtBytes(m.artifacts.rl_bytes) : "?"}`
      : "No source video size in manifest.json";
  const healLabel = m.healing
    ? `${plural(m.healing.corrections, "fix", "fixes")} (${m.healing.anomalies_before}→${m.healing.anomalies_after})`
    : plural(m.healing_fixes_count, "fix", "fixes");
  const hydrateLabel = boot.cached ? "cached (0 ms)" : fmtMs(boot.hydrateMs);

  return (
    <div className="flex items-center" data-testid="metrics-bar">
      <Popover.Root>
        <div className="inline-flex h-6 items-center divide-x divide-[var(--border-subtle)] rounded-[4px] border border-[var(--border-default)] bg-[var(--surface-2)] text-[11px]">
          <div className="flex items-center gap-1.5 px-2 font-mono text-[var(--fg-primary)] tabular" data-testid="metric-analysis">
            <Cpu className="h-3 w-3 text-emerald-400" />
            <span>WASM {fmtMs(boot.firstAnalysisMs)}</span>
          </div>
          <div className="hidden px-2 font-mono text-[var(--fg-secondary)] tabular sm:block" data-testid="metric-hydrate">
            {boot.cached ? "cached 0 ms" : `hydrate ${fmtMs(boot.hydrateMs)}`}
          </div>
          <div className="hidden px-2 font-mono text-[var(--fg-muted)] md:block">0 API keys</div>
          <Popover.Trigger
            data-testid="toggle-telemetry"
            className="inline-flex h-full items-center gap-1 px-2 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--surface-3)] hover:text-[var(--fg-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]"
          >
            <span>Telemetry</span>
            <ChevronDown className="h-3 w-3 text-[var(--fg-muted)]" />
          </Popover.Trigger>
        </div>

        <Popover.Portal>
          <Popover.Positioner sideOffset={6} align="end" className="z-50">
            <Popover.Popup className="w-[min(92vw,520px)] overflow-hidden rounded-[6px] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-xl shadow-black/60 outline-none">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-2)] px-3 py-1.5">
                <Popover.Title className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">
                  Relate WASM Runtime Telemetry
                </Popover.Title>
                <span className="font-mono text-[10px] text-[var(--fg-muted)]">{cartridge.id}</span>
              </div>
              <div className="grid grid-cols-2 gap-px bg-[var(--border-subtle)] sm:grid-cols-4">
                <Metric label="Graph" value={`${m.counts.nodes}n · ${m.counts.edges}e`} hint="Measured by hydrating the cartridge" />
                <Metric label="Compression" value={ratio} hint={ratioHint} />
                <Metric label="Seed" value={fmtBytes(m.artifacts.seed_bytes)} hint="scene.seed.json size" />
                <Metric label="Self-healing" value={healLabel} hint="P5 Graph-Guided Self-Healing" testId="metric-healing" />
                <Metric label="WASM init" value={fmtMs(boot.wasmInitMs)} hint="Relate WASM init" testId="metric-wasm-init" />
                <Metric label="Hydrate" value={hydrateLabel} hint="Cypher UNWIND hydration into :memory:" />
                <Metric label="Q0+Q1+Q3" value={fmtMs(boot.firstAnalysisMs)} hint="Live Cypher 25 causal pass" />
                <Metric label={boot.cached ? "Switched in" : "Ready in"} value={fmtMs(boot.totalMs)} hint="Wall-clock" testId="metric-total" />
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
