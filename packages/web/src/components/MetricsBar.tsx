import { useState } from "react";
import { useApp } from "../store/appStore";
import { fmtBytes, fmtMs, plural } from "../lib/time";

function Metric({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId?: string }) {
  return (
    <div className="flex flex-col px-3 py-1.5" title={hint} data-testid={testId}>
      <span className="text-[10px] font-medium uppercase tracking-wider text-slate-500">{label}</span>
      <span className="tabular font-mono text-xs text-slate-200">{value}</span>
    </div>
  );
}

/**
 * Surgical Black Box status pill + expandable telemetry panel.
 * Keeps the header uncluttered (1 live pill) while preserving full live WASM timings on click.
 */
export function MetricsBar() {
  const { cartridge, boot } = useApp();
  const [open, setOpen] = useState(false);
  if (!cartridge || !boot) return null;
  const m = cartridge.manifest;
  const ratio = m.compression_ratio !== null ? `${Math.round(m.compression_ratio).toLocaleString("en-US")}×` : "n/a";
  const ratioHint =
    m.video && m.video.bytes !== null && m.compression_ratio !== null
      ? `video ${fmtBytes(m.video.bytes)} → scene.rl ${m.artifacts.rl_bytes ? fmtBytes(m.artifacts.rl_bytes) : "?"} (manifest.json compression_ratio)`
      : "No source video size in manifest.json";
  const healLabel = m.healing
    ? `${plural(m.healing.corrections, "fix", "fixes")} · ${m.healing.anomalies_before}→${m.healing.anomalies_after}`
    : plural(m.healing_fixes_count, "fix", "fixes");
  const hydrateLabel = boot.cached ? "cached (0 ms)" : fmtMs(boot.hydrateMs);

  return (
    <div className="relative" data-testid="metrics-bar">
      <div className="flex items-center gap-2 rounded-full border border-slate-800 bg-[#0d121a] px-3 py-1 text-[11px]">
        <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
        <span className="font-mono text-slate-200 tabular" data-testid="metric-analysis">
          WASM · {fmtMs(boot.firstAnalysisMs)}
        </span>
        <span className="text-slate-700">|</span>
        <span className="font-mono text-slate-400 tabular" data-testid="metric-hydrate">
          {boot.cached ? "cached · 0 ms" : `hydrate ${fmtMs(boot.hydrateMs)}`}
        </span>
        <span className="hidden text-slate-700 sm:inline">|</span>
        <span className="hidden font-mono text-slate-400 sm:inline">0 API keys</span>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          data-testid="toggle-telemetry"
          className="ml-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-400 hover:bg-slate-800 hover:text-slate-200"
        >
          {open ? "Hide" : "Telemetry"}
        </button>
      </div>

      {open && (
        <div className="animate-pop absolute right-0 z-30 mt-2 grid w-[min(92vw,540px)] grid-cols-2 divide-x divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-[#0b0f17] shadow-2xl shadow-black/70 sm:grid-cols-4">
          <Metric label="Graph" value={`${m.counts.nodes}n · ${m.counts.edges}e`} hint="Measured by hydrating the cartridge" />
          <Metric label="Compression" value={ratio} hint={ratioHint} />
          <Metric label="Seed" value={fmtBytes(m.artifacts.seed_bytes)} hint="scene.seed.json size" />
          <Metric label="Self-healing" value={healLabel} hint="P5 Graph-Guided Self-Healing" testId="metric-healing" />
          <Metric label="WASM init" value={fmtMs(boot.wasmInitMs)} hint="Relate WASM init" testId="metric-wasm-init" />
          <Metric label="Hydrate" value={hydrateLabel} hint="Cypher UNWIND hydration into :memory:" />
          <Metric label="Q0+Q1+Q3" value={fmtMs(boot.firstAnalysisMs)} hint="Live Cypher 25 causal pass" />
          <Metric label={boot.cached ? "Switched in" : "Ready in"} value={fmtMs(boot.totalMs)} hint="Wall-clock" testId="metric-total" />
        </div>
      )}
    </div>
  );
}
