import { ChevronDown, Scissors, Wrench } from "lucide-react";
import { humanCamera, humanEventType, shortEntityLabel } from "../lib/labels";
import { mmss } from "../lib/time";
import { useApp } from "../store/appStore";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

export function CameraBadge({ camera }: { camera: string }) {
  return (
    <Badge tone={camera === "A" ? "accent" : "neutral"} data-testid="camera-badge" title={`Source camera: CAM ${camera}`}>
      {humanCamera(camera)}
    </Badge>
  );
}

function MetaRow({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[84px_1fr] gap-2 py-1 text-[11px]">
      <dt className="text-[var(--fg-muted)]">{k}</dt>
      <dd className="min-w-0 break-words text-[var(--fg-primary)]">{children}</dd>
    </div>
  );
}

/**
 * Compact inline evidence card synced with the selected node, edge, timeline contact, or replay step.
 */
export function ProvenancePanel() {
  const { cartridge, analysis, scenario, scenarioAnalysis, selectedEventId, setTab } = useApp();
  if (!cartridge || !analysis) return null;
  const { seed } = cartridge;
  const view = scenarioAnalysis ?? analysis;
  const label = (id: string): string => {
    const raw = seed.entities.find((e) => e.id === id)?.label;
    return shortEntityLabel(id, raw);
  };

  const ev = seed.events.find((e) => e.id === selectedEventId);
  const vb = !ev ? scenario.virtual_breaches?.find((v) => v.event_id === selectedEventId) : undefined;

  if (!ev && vb) {
    return (
      <section
        className="shrink-0 space-y-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-2.5"
        data-testid="provenance-panel"
        key={vb.event_id}
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-semibold text-[var(--fg-primary)] tabular">{mmss(vb.t_ms)}</span>
            <Badge tone="propagation">Simulated timing shift</Badge>
          </div>
          <Button size="xs" variant="default" onClick={() => setTab("whatif")}>
            <Scissors className="h-3 w-3" />
            <span>Cut in What-If</span>
          </Button>
        </div>
        <p className="text-[11.5px] leading-snug text-[var(--fg-secondary)]">{vb.label}</p>
      </section>
    );
  }

  if (!ev) {
    return (
      <section
        className="shrink-0 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-2.5 text-[11px] text-[var(--fg-muted)]"
        data-testid="provenance-empty"
      >
        Select any node, edge, or timeline contact to inspect its video provenance.
      </section>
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
    <section
      className="shrink-0 space-y-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-2.5"
      data-testid="provenance-panel"
      key={ev.id}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-xs font-semibold text-[var(--fg-primary)] tabular">{mmss(ev.t_ms)}</span>
          <CameraBadge camera={ev.camera} />
          <Badge tone="neutral">{humanEventType(ev.type)}</Badge>
        </div>
        {isContact && (
          <Button size="xs" variant="default" onClick={() => setTab("whatif")}>
            <Scissors className="h-3 w-3" />
            <span>What-If</span>
          </Button>
        )}
      </div>

      <p className="text-[11.5px] leading-snug text-[var(--fg-primary)]">{ev.description}</p>

      {breach && (
        <div className="rounded-[5px] border border-red-200 bg-red-50 px-2 py-1 text-[11px] text-red-900">
          Breach origin: non-sterile <span className="font-semibold">{label(breach.source)}</span> → sterile{" "}
          <span className="font-semibold">{label(breach.target)}</span>
        </div>
      )}

      {inChains.length > 0 && (
        <div className="rounded-[5px] border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
          Propagation hop reaching {inChains.map((c) => label(c.entity)).join(", ")}
        </div>
      )}

      {protocol.length > 0 && (
        <div className="rounded-[5px] border border-red-200 bg-red-50 px-2 py-1 text-[11px] text-red-900">
          Protocol breach: {protocol.map((p) => label(p.contaminated)).join(", ")} → {protocol.map((p) => label(p.critical_target)).join(", ")} (no
          reset)
        </div>
      )}

      {fixes.map((f) => (
        <div
          key={f.id}
          className="space-y-0.5 rounded-[5px] border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] text-blue-950"
          data-testid="provenance-correction"
        >
          <div className="flex items-center gap-1.5 font-semibold text-blue-800">
            <Wrench className="h-3 w-3" />
            <span>
              Self-Healing (:Correction) · {f.anomaly_type.replace(/_/g, " ")} (pass {f.pass})
            </span>
          </div>
          <div className="text-[10.5px] text-blue-900">{f.rationale}</div>
          <div className="font-mono text-[10px] text-blue-700">
            {JSON.stringify(f.before)} → {JSON.stringify(f.after)}
          </div>
        </div>
      ))}

      <details className="rounded-[5px] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2 py-1 text-[11px]">
        <summary className="flex cursor-pointer items-center justify-between font-medium text-[var(--fg-secondary)] select-none">
          <span>Technical metadata</span>
          <ChevronDown className="h-3 w-3 text-[var(--fg-muted)]" />
        </summary>
        <dl className="mt-1 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          <MetaRow k="Event ID">
            <code className="font-mono text-[10.5px]">{ev.id}</code>
          </MetaRow>
          <MetaRow k="Entities">{[ev.actor, ...ev.targets].filter((x): x is string => !!x).map(label).join(", ") || "—"}</MetaRow>
          <MetaRow k="Confidence">
            <span className="font-mono text-[10.5px] tabular">{confPct}%</span>
          </MetaRow>
          <MetaRow k="Window">
            {win ? (
              <span className="font-mono text-[10.5px] tabular">
                {win.id} ({mmss(win.t_start_ms)}–{mmss(win.t_end_ms)})
              </span>
            ) : (
              "—"
            )}
          </MetaRow>
          <MetaRow k="Perception">
            <span className="font-mono text-[10.5px]">{ev.source}</span>
          </MetaRow>
        </dl>
      </details>
    </section>
  );
}
