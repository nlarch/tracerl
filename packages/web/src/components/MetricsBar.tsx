import { useApp } from "../store/appStore";
import { fmtBytes, fmtMs } from "../lib/time";

function Metric({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId?: string }) {
  return (
    <div className="flex flex-col px-3 py-1" title={hint} data-testid={testId}>
      <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">{label}</span>
      <span className="tabular font-mono text-sm text-slate-100">{value}</span>
    </div>
  );
}

export function MetricsBar() {
  const { cartridge, boot } = useApp();
  if (!cartridge || !boot) return null;
  const m = cartridge.manifest;
  const ratio =
    m.video && m.artifacts.rl_bytes ? `${Math.round(m.video.bytes / m.artifacts.rl_bytes).toLocaleString("en-US")}×` : "n/a";
  const ratioHint = m.video
    ? `video ${fmtBytes(m.video.bytes)} → cartridge ${m.artifacts.rl_bytes ? fmtBytes(m.artifacts.rl_bytes) : "?"} (manifest.json)`
    : "Synthetic fixture: no source video, so no compression ratio";
  return (
    <div
      className="flex flex-wrap items-center divide-x divide-slate-800 rounded-lg border border-slate-800 bg-slate-900/70"
      data-testid="metrics-bar"
    >
      <Metric label="Graph" value={`${m.counts.nodes} nodes · ${m.counts.edges} edges`} hint="Measured by hydrating the cartridge (manifest.json)" />
      <Metric label="Video → graph" value={ratio} hint={ratioHint} />
      <Metric label="Seed" value={fmtBytes(m.artifacts.seed_bytes)} hint="scene.seed.json size (manifest.json)" />
      <Metric label="Self-healing fixes" value={String(m.healing_fixes_count)} />
      <Metric label="WASM boot" value={fmtMs(boot.wasmInitMs)} hint="Relate WASM init, measured live in this browser" testId="metric-wasm-init" />
      <Metric
        label="Hydrate :memory:"
        value={fmtMs(boot.hydrateMs)}
        hint="new RelateDb() + Cypher UNWIND hydration of scene.seed.json, measured live"
        testId="metric-hydrate"
      />
      <Metric label="Q0+Q1+Q3" value={fmtMs(boot.firstAnalysisMs)} hint="Breach + propagation + protocol queries, measured live" testId="metric-analysis" />
      <Metric label="Ready in" value={fmtMs(boot.totalMs)} hint="From page navigation start (first load) or cartridge switch" testId="metric-total" />
    </div>
  );
}
