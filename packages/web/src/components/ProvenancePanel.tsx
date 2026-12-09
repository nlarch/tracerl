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
    <div className="grid grid-cols-[88px_1fr] gap-2 py-1.5 text-[11.5px]">
      <dt className="text-[var(--fg-muted)]">{k}</dt>
      <dd className="min-w-0 break-words text-[var(--fg-primary)]">{children}</dd>
    </div>
  );
}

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
        className="space-y-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3.5"
        data-testid="provenance-panel"
        key={vb.event_id}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[12.5px] font-semibold text-[var(--fg-primary)] tabular">{mmss(vb.t_ms)}</span>
            <Badge tone="propagation">Simulated timing shift</Badge>
          </div>
          <Button size="xs" variant="default" onClick={() => setTab("whatif")}>
            <Scissors className="h-3 w-3" />
            <span>Open in What-If</span>
          </Button>
        </div>
        <p className="text-[12.5px] leading-relaxed text-[var(--fg-secondary)]">{vb.label}</p>
      </section>
    );
  }

  if (!ev) {
    return (
      <section
        className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3.5 text-[12px] text-[var(--fg-secondary)]"
        data-testid="provenance-empty"
      >
        Select any node, edge, or timeline contact to inspect its source video evidence.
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
      className="space-y-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3.5"
      data-testid="provenance-panel"
      key={ev.id}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[12.5px] font-semibold text-[var(--fg-primary)] tabular">{mmss(ev.t_ms)}</span>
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

      <p className="text-[12.5px] leading-relaxed text-[var(--fg-primary)]">{ev.description}</p>

      {breach && (
        <div className="rounded-[5px] border border-[#f0c0ba] bg-[#fdeceb] px-2.5 py-1.5 text-[12px] text-[#7c1d15]">
          Breach origin: non-sterile <span className="font-semibold">{label(breach.source)}</span> → sterile{" "}
          <span className="font-semibold">{label(breach.target)}</span>
        </div>
      )}

      {inChains.length > 0 && (
        <div className="rounded-[5px] border border-[#edd2a4] bg-[#fef5e7] px-2.5 py-1.5 text-[12px] text-[#734206]">
          Propagation hop reaching {inChains.map((c) => label(c.entity)).join(", ")}
        </div>
      )}

      {protocol.length > 0 && (
        <div className="rounded-[5px] border border-[#f0c0ba] bg-[#fdeceb] px-2.5 py-1.5 text-[12px] text-[#7c1d15]">
          Protocol breach: {protocol.map((p) => label(p.contaminated)).join(", ")} → {protocol.map((p) => label(p.critical_target)).join(", ")} (no
          reset)
        </div>
      )}

      {fixes.map((f) => (
        <div
          key={f.id}
          className="space-y-1 rounded-[5px] border border-[#b7dce9] bg-[#edf6fa] px-2.5 py-2 text-[11.5px] text-[#013952]"
          data-testid="provenance-correction"
        >
          <div className="flex items-center gap-1.5 font-semibold text-[#014666]">
            <Wrench className="h-3 w-3" />
            <span>
              Self-Healing (:Correction) · {f.anomaly_type.replace(/_/g, " ")} (pass {f.pass})
            </span>
          </div>
          <div className="text-[#013952]">{f.rationale}</div>
          <div className="font-mono text-[10.5px] text-[#015e87]">
            {JSON.stringify(f.before)} → {JSON.stringify(f.after)}
          </div>
        </div>
      ))}

      <details className="border-t border-[var(--border-subtle)] pt-2 text-[11.5px]">
        <summary className="flex cursor-pointer items-center justify-between font-medium text-[var(--fg-secondary)] select-none hover:text-[var(--fg-primary)]">
          <span>Node &amp; window record</span>
          <ChevronDown className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
        </summary>
        <dl className="mt-1.5 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          <MetaRow k="Event ID">
            <code className="font-mono text-[11px]">{ev.id}</code>
          </MetaRow>
          <MetaRow k="Entities">{[ev.actor, ...ev.targets].filter((x): x is string => !!x).map(label).join(", ") || "—"}</MetaRow>
          <MetaRow k="Confidence">
            <span className="font-mono text-[11px] tabular">{confPct}%</span>
          </MetaRow>
          <MetaRow k="Window">
            {win ? (
              <span className="font-mono text-[11px] tabular">
                {win.id} ({mmss(win.t_start_ms)}–{mmss(win.t_end_ms)})
              </span>
            ) : (
              "—"
            )}
          </MetaRow>
          <MetaRow k="Source">
            <span className="font-mono text-[11px]">{ev.source}</span>
          </MetaRow>
        </dl>
      </details>
    </section>
  );
}
