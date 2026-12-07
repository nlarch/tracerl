import { mmss } from "../lib/time";
import { useApp } from "../store/appStore";

export function CameraBadge({ camera }: { camera: string }) {
  const style =
    camera === "A"
      ? "bg-sky-500/15 text-sky-300 ring-sky-500/40"
      : camera === "B"
        ? "bg-fuchsia-500/15 text-fuchsia-300 ring-fuchsia-500/40"
        : "bg-slate-500/15 text-slate-300 ring-slate-500/40";
  return (
    <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ring-1 ${style}`} data-testid="camera-badge">
      CAM {camera}
    </span>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[92px_1fr] gap-2 py-1 text-xs">
      <dt className="text-slate-400">{k}</dt>
      <dd className="min-w-0 break-words text-slate-200">{children}</dd>
    </div>
  );
}

/** Provenance card for the selected event: where in the video, which camera, how confident, healed or not. */
export function ProvenancePanel() {
  const { cartridge, analysis, selectedEventId, selectEvent } = useApp();
  if (!cartridge || !analysis) return null;
  const { seed } = cartridge;
  const ev = seed.events.find((e) => e.id === selectedEventId);
  if (!ev) {
    return (
      <aside className="rounded-xl border border-dashed border-slate-700 p-4 text-sm text-slate-400" data-testid="provenance-empty">
        Click a contact or a marker in the swimlane to see where it comes from in the video.
      </aside>
    );
  }
  const win = seed.windows.find((w) => w.id === ev.window_id);
  const label = (id: string): string => seed.entities.find((e) => e.id === id)?.label ?? id;
  const breach = analysis.breaches.find((b) => b.event_id === ev.id);
  const inChains = analysis.contaminated.filter((c) => c.witness_chain.includes(ev.id) && !breach);
  const protocol = analysis.protocol.filter((p) => p.event_id === ev.id);
  const confPct = Math.round(ev.confidence * 100);
  const fixes = seed.corrections.filter((c) => c.target_event_id === ev.id);
  return (
    <aside className="animate-pop rounded-xl border border-slate-800 bg-slate-900/70 p-4" data-testid="provenance-panel" key={ev.id}>
      <div className="mb-2 flex items-center gap-2">
        <span className="font-mono text-lg font-semibold text-slate-100">{mmss(ev.t_ms)}</span>
        <CameraBadge camera={ev.camera} />
        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">{ev.type}</span>
        <button
          className="ml-auto rounded px-1 text-slate-500 hover:text-slate-200 focus-visible:outline focus-visible:outline-slate-400"
          onClick={() => selectEvent(null)}
          aria-label="Close provenance"
        >
          ✕
        </button>
      </div>
      <p className="mb-3 text-sm leading-snug text-slate-100">{ev.description}</p>
      {breach && (
        <p className="mb-2 rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-300 ring-1 ring-red-500/30">
          Breach origin: non-sterile <b>{label(breach.source)}</b> → sterile <b>{label(breach.target)}</b>
        </p>
      )}
      {inChains.length > 0 && (
        <p className="mb-2 rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-200 ring-1 ring-amber-500/30">
          Propagation hop toward {inChains.map((c) => label(c.entity)).join(", ")}
        </p>
      )}
      {protocol.length > 0 && (
        <p className="mb-2 rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-300 ring-1 ring-red-500/30">
          Protocol breach: contaminated {protocol.map((p) => label(p.contaminated)).join(", ")} touched critical{" "}
          {protocol.map((p) => label(p.critical_target)).join(", ")} with no reset in between
        </p>
      )}
      {fixes.map((f) => (
        <div key={f.id} className="mb-2 rounded-md bg-cyan-500/10 px-2 py-1 text-xs text-cyan-200 ring-1 ring-cyan-500/30" data-testid="provenance-correction">
          <b>✚ Self-Healing</b> · {f.anomaly_type.replace(/_/g, " ")} · pass {f.pass}
          <div className="text-cyan-100/80">{f.rationale}</div>
          <div className="font-mono text-[10px] text-cyan-300/80">
            {JSON.stringify(f.before)} → {JSON.stringify(f.after)}
          </div>
        </div>
      ))}
      <dl className="divide-y divide-slate-800">
        <Row k="Event">
          <code className="text-slate-300">{ev.id}</code>
        </Row>
        <Row k="Involves">
          {[ev.actor, ...ev.targets].filter((x): x is string => !!x).map(label).join(" · ") || "—"}
        </Row>
        <Row k="Confidence">
          <span className="inline-flex items-center gap-2">
            <span className="inline-block h-1.5 w-20 overflow-hidden rounded bg-slate-800">
              <span className="block h-full bg-emerald-400" style={{ width: `${confPct}%` }} />
            </span>
            {confPct}%
          </span>
        </Row>
        <Row k="Window">
          {win ? (
            <>
              <code className="text-slate-300">{win.id}</code>{" "}
              <span className="text-slate-400">
                ({mmss(win.t_start_ms)}–{mmss(win.t_end_ms)})
              </span>
            </>
          ) : (
            "—"
          )}
        </Row>
        <Row k="Source">
          {ev.source}
          {ev.healed && <span className="ml-2 rounded bg-teal-500/15 px-1 text-teal-300">self-healed</span>}
          {!ev.healed && <span className="ml-2 text-slate-500">not modified by self-healing</span>}
        </Row>
      </dl>
    </aside>
  );
}
