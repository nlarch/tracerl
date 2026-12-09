import { Popover } from "@base-ui/react/popover";
import { ChevronDown } from "lucide-react";
import { fmtBytes, fmtMs, plural } from "../lib/time";
import { useApp } from "../store/appStore";

function Metric({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId?: string }) {
  return (
    <div className="flex flex-col gap-0.5 bg-[var(--surface-1)] px-3.5 py-2.5" title={hint} data-testid={testId}>
      <span className="text-[11px] font-medium text-[var(--fg-muted)]">{label}</span>
      <span className="tabular font-mono text-[12.5px] font-semibold text-[var(--fg-primary)]">{value}</span>
    </div>
  );
}

/**
 * Calm runtime inspection popover — keeps real manifest & WASM numbers 1 click away
 * without cluttering the header with robotic telemetry strings.
 */
export function MetricsBar() {
  const { cartridge, boot } = useApp();
  if (!cartridge || !boot) return null;
  const m = cartridge.manifest;
  const ratio = m.compression_ratio !== null ? `${Math.round(m.compression_ratio).toLocaleString("en-US")}×` : null;
  const ratioHint =
    m.video && m.video.bytes !== null && m.compression_ratio !== null
      ? `${fmtBytes(m.video.bytes)} MP4 compiled into ${m.artifacts.rl_bytes ? fmtBytes(m.artifacts.rl_bytes) : "?"} .rl`
      : "No source video size in manifest.json";
  const healLabel = m.healing
    ? `${plural(m.healing.corrections, "fix", "fixes")} (${m.healing.anomalies_before}→${m.healing.anomalies_after})`
    : plural(m.healing_fixes_count, "fix", "fixes");
  const hydrateLabel = boot.cached ? "cached (0 ms)" : fmtMs(boot.hydrateMs);

  return (
    <div className="flex items-center" data-testid="metrics-bar">
      <Popover.Root>
        <Popover.Trigger
          data-testid="toggle-telemetry"
          title="Inspect measured Relate WASM runtime & cartridge artifact metrics"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[5px] border border-[var(--border-default)] bg-[var(--surface-1)] px-3 text-[12px] font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--fg-primary)] hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          <span>Runtime metrics</span>
          <span className="sr-only" data-testid="metric-hydrate">
            {boot.cached ? "cached 0 ms" : `hydrate ${fmtMs(boot.hydrateMs)}`}
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
        </Popover.Trigger>

        <Popover.Portal>
          <Popover.Positioner sideOffset={6} align="end" className="z-50">
            <Popover.Popup className="w-[min(92vw,540px)] overflow-hidden rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-1)] shadow-lg shadow-black/10 outline-none">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-2.5">
                <Popover.Title className="text-[12.5px] font-semibold text-[var(--fg-primary)]">
                  Measured Relate WASM &amp; Cartridge Stats
                </Popover.Title>
                <span className="font-mono text-[11px] text-[var(--fg-muted)]">offline · 0 API keys</span>
              </div>
              <div className="grid grid-cols-2 gap-px bg-[var(--border-subtle)] sm:grid-cols-4">
                <Metric label="Graph size" value={`${m.counts.nodes}n · ${m.counts.edges}e`} hint="Measured in Relate :memory:" />
                <Metric label="MP4 → .rl" value={ratio ?? "n/a"} hint={ratioHint} />
                <Metric label="Seed payload" value={fmtBytes(m.artifacts.seed_bytes)} hint="scene.seed.json size" />
                <Metric label="Self-healing" value={healLabel} hint="Graph-guided Cypher anomaly fixes" testId="metric-healing" />
                <Metric label="WASM init" value={fmtMs(boot.wasmInitMs)} hint="Relate WASM engine boot" testId="metric-wasm-init" />
                <Metric label="Hydrate" value={hydrateLabel} hint="Cypher UNWIND hydration into :memory:" />
                <Metric label="Q0+Q1+Q3" value={fmtMs(boot.firstAnalysisMs)} hint="Live Cypher 25 causal pass" />
                <Metric label={boot.cached ? "Switched in" : "Ready in"} value={fmtMs(boot.totalMs)} hint="End-to-end wall clock" testId="metric-total" />
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
