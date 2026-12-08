import { Scissors, Wrench, X } from "lucide-react";
import { mmss } from "../lib/time";
import { useApp } from "../store/appStore";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

export function CameraBadge({ camera }: { camera: string }) {
  return (
    <Badge tone={camera === "A" ? "accent" : "neutral"} data-testid="camera-badge">
      CAM {camera}
    </Badge>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[84px_1fr] gap-2 py-1.5 text-xs">
      <dt className="text-[var(--fg-muted)]">{k}</dt>
      <dd className="min-w-0 break-words text-[var(--fg-primary)]">{children}</dd>
    </div>
  );
}

/** Docked provenance inspector for the selected event or simulated virtual breach. */
export function ProvenancePanel() {
  const { cartridge, analysis, scenario, scenarioAnalysis, selectedEventId, selectEvent, setTab } = useApp();
  if (!cartridge || !analysis) return null;
  const { seed } = cartridge;
  const view = scenarioAnalysis ?? analysis;
  const label = (id: string): string => seed.entities.find((e) => e.id === id)?.label ?? id;

  const ev = seed.events.find((e) => e.id === selectedEventId);
  const vb = !ev ? scenario.virtual_breaches?.find((v) => v.event_id === selectedEventId) : undefined;

  if (!ev && vb) {
    return (
      <aside className="flex h-full flex-col bg-[var(--surface-1)]" data-testid="provenance-panel" key={vb.event_id}>
        <div className="flex h-8 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">Provenance</span>
          <button
            type="button"
            className="rounded-[3px] p-1 text-[var(--fg-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--fg-primary)]"
            onClick={() => selectEvent(null)}
            aria-label="Close provenance"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-base font-semibold text-[var(--fg-primary)] tabular">{mmss(vb.t_ms)}</span>
            <Badge tone="propagation">SIMULATED</Badge>
            <Badge tone="breach">BREACH_SIM</Badge>
          </div>
          <p className="text-xs leading-relaxed text-[var(--fg-primary)]">{vb.label}</p>
          <div className="rounded-[4px] border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-200">
            Non-mutating Q4 counterfactual: shifts the {label(vb.source)} → {label(vb.target)} contact earlier to test downstream propagation before
            undraping.
          </div>
          <dl className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
            <Row k="Event">
              <code className="font-mono text-[11px] text-[var(--fg-secondary)]">{vb.event_id}</code>
            </Row>
            <Row k="Involves">
              {label(vb.source)} → {label(vb.target)}
            </Row>
            <Row k="Source">Q4 What-If injection (0 DB writes)</Row>
          </dl>
        </div>
      </aside>
    );
  }

  if (!ev) {
    return (
      <aside className="flex h-full flex-col bg-[var(--surface-1)]" data-testid="provenance-empty">
        <div className="flex h-8 shrink-0 items-center border-b border-[var(--border-subtle)] px-3">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">Provenance</span>
        </div>
        <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-[var(--fg-muted)]">
          Click a contact or marker in the swimlane to inspect its video provenance.
        </div>
      </aside>
    );
  }

  const win = seed.windows.find((w) => w.id === ev.window_id);
  const breach = view.breaches.find((b) => b.event_id === ev.id);
  const inChains = view.contaminated.filter((c) => c.witness_chain.includes(ev.id) && !breach);
  const protocol = view.protocol.filter((p) => p.event_id === ev.id);
  const confPct = Math.round(ev.confidence * 100);
  const fixes = seed.corrections.filter((c) => c.target_event_id === ev.id);
  const isContact = seed.contacts.some((c) => c.event_id === ev.id);

  return (
    <aside className="flex h-full flex-col bg-[var(--surface-1)]" data-testid="provenance-panel" key={ev.id}>
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">Provenance</span>
        <button
          type="button"
          className="rounded-[3px] p-1 text-[var(--fg-muted)] transition-colors hover:bg-[var(--surface-2)] hover:text-[var(--fg-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          onClick={() => selectEvent(null)}
          aria-label="Close provenance"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-base font-semibold text-[var(--fg-primary)] tabular">{mmss(ev.t_ms)}</span>
          <CameraBadge camera={ev.camera} />
          <Badge tone="neutral">{ev.type}</Badge>
        </div>

        <p className="text-xs leading-relaxed text-[var(--fg-primary)]">{ev.description}</p>

        {breach && (
          <div className="rounded-[4px] border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-200">
            Breach origin: non-sterile <span className="font-semibold">{label(breach.source)}</span> → sterile{" "}
            <span className="font-semibold">{label(breach.target)}</span>
          </div>
        )}

        {inChains.length > 0 && (
          <div className="rounded-[4px] border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200">
            Propagation hop toward {inChains.map((c) => label(c.entity)).join(", ")}
          </div>
        )}

        {protocol.length > 0 && (
          <div className="rounded-[4px] border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-200">
            Protocol breach: contaminated {protocol.map((p) => label(p.contaminated)).join(", ")} touched critical{" "}
            {protocol.map((p) => label(p.critical_target)).join(", ")} with no reset in between
          </div>
        )}

        {fixes.map((f) => (
          <div
            key={f.id}
            className="space-y-1 rounded-[4px] border border-sky-400/35 bg-sky-400/10 px-2.5 py-1.5 text-xs text-sky-200"
            data-testid="provenance-correction"
          >
            <div className="flex items-center gap-1.5 font-medium">
              <Wrench className="h-3 w-3 text-sky-300" />
              <span>
                Self-Healing · {f.anomaly_type.replace(/_/g, " ")} · pass {f.pass}
              </span>
            </div>
            <div className="text-[11px] text-sky-100/80">{f.rationale}</div>
            <div className="font-mono text-[10px] text-sky-300/80">
              {JSON.stringify(f.before)} → {JSON.stringify(f.after)}
            </div>
          </div>
        ))}

        <dl className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          <Row k="Event">
            <code className="font-mono text-[11px] text-[var(--fg-secondary)]">{ev.id}</code>
          </Row>
          <Row k="Involves">{[ev.actor, ...ev.targets].filter((x): x is string => !!x).map(label).join(" · ") || "—"}</Row>
          <Row k="Confidence">
            <span className="inline-flex items-center gap-2 font-mono text-[11px] tabular">
              <span className="inline-block h-1.5 w-20 overflow-hidden rounded-[2px] bg-[var(--surface-3)]">
                <span className="block h-full bg-emerald-400" style={{ width: `${confPct}%` }} />
              </span>
              {confPct}%
            </span>
          </Row>
          <Row k="Window">
            {win ? (
              <span className="font-mono text-[11px] tabular">
                <code className="text-[var(--fg-primary)]">{win.id}</code>{" "}
                <span className="text-[var(--fg-muted)]">
                  ({mmss(win.t_start_ms)}–{mmss(win.t_end_ms)})
                </span>
              </span>
            ) : (
              "—"
            )}
          </Row>
          <Row k="Source">
            <span className="font-mono text-[11px]">{ev.source}</span>
            {ev.healed ? (
              <Badge tone="accent" className="ml-2">
                self-healed
              </Badge>
            ) : (
              <span className="ml-2 text-[11px] text-[var(--fg-muted)]">raw VLM</span>
            )}
          </Row>
        </dl>

        {isContact && (
          <div className="pt-1">
            <Button size="xs" variant="default" onClick={() => setTab("whatif")} className="w-full justify-center">
              <Scissors className="h-3 w-3" />
              <span>Inspect in What-If</span>
            </Button>
          </div>
        )}
      </div>
    </aside>
  );
}
