import { Clock, RotateCcw, Scissors } from "lucide-react";
import { useMemo } from "react";
import { diffScenario, runCausal } from "../domain/analysis";
import type { Scenario, VirtualReset } from "../domain/oracle";
import { fmtMs, mmss, plural } from "../lib/time";
import { useApp } from "../store/appStore";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

interface Link {
  event_id: string;
  t_ms: number;
  from: string;
  to: string;
  hop: number;
  /** Midpoint between the source's arrival and this hop: where a virtual reset would block it. */
  resetAt: number | null;
}

function Counter({ label, value, testId }: { label: string; value: number; testId: string }) {
  return (
    <div className="rounded-[4px] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3">
      <div className="font-mono text-2xl font-semibold text-emerald-400 tabular" data-testid={testId} data-value={value}>
        {value}
      </div>
      <div className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-[var(--fg-muted)]">{label}</div>
    </div>
  );
}

/** Q4 counterfactuals: cut a contact or inject a virtual reset, re-run Q0/Q1/Q3 in WASM, zero mutation. */
export function WhatIfPanel() {
  const { cartridge, analysis, scenario, scenarioAnalysis, setScenario, selectedEventId, selectEvent } = useApp();

  const simBaseline = useMemo(() => {
    if (!cartridge || !analysis) return null;
    if (!scenario.virtual_breaches || scenario.virtual_breaches.length === 0) return analysis;
    return runCausal(cartridge.engine, cartridge.seed, {
      cut: [],
      virtual_resets: [],
      virtual_breaches: scenario.virtual_breaches,
    });
  }, [cartridge, analysis, scenario.virtual_breaches]);

  const activeView = scenarioAnalysis ?? analysis;
  const links = useMemo<Link[]>(() => {
    if (!cartridge || !simBaseline) return [];
    const evT = new Map(cartridge.seed.events.map((e) => [e.id, e.t_ms]));
    for (const vb of scenario.virtual_breaches ?? []) evT.set(vb.event_id, vb.t_ms);
    const seen = new Map<string, Link>();
    for (const c of simBaseline.contaminated) {
      c.witness_chain.forEach((id, i) => {
        const key = `${id}>${c.witness_path[i] ?? ""}`;
        if (seen.has(key)) return;
        const t = evT.get(id) ?? 0;
        const prev = i > 0 ? (evT.get(c.witness_chain[i - 1] ?? "") ?? null) : null;
        seen.set(key, {
          event_id: id,
          t_ms: t,
          from: i === 0 ? c.breach_source : (c.witness_path[i - 1] ?? "?"),
          to: c.witness_path[i] ?? "?",
          hop: i,
          resetAt: prev !== null && t - prev >= 2 ? Math.floor((prev + t) / 2) : null,
        });
      });
    }
    return [...seen.values()].sort((a, b) => a.t_ms - b.t_ms || a.hop - b.hop);
  }, [cartridge, simBaseline, scenario.virtual_breaches]);

  if (!cartridge || !analysis || !simBaseline || !activeView) return null;
  const label = (id: string): string => cartridge.seed.entities.find((e) => e.id === id)?.label ?? id;
  const diff = scenarioAnalysis ? diffScenario(simBaseline, scenarioAnalysis) : null;
  const isCut = (id: string): boolean => scenario.cut.includes(id);
  const hasReset = (l: Link): boolean => scenario.virtual_resets.some((v) => v.entity === l.from && v.t_ms === l.resetAt);

  const toggleCut = (id: string): void => {
    const cut = isCut(id) ? scenario.cut.filter((x) => x !== id) : [...scenario.cut, id];
    setScenario({ ...scenario, cut });
  };
  const toggleReset = (l: Link): void => {
    if (l.resetAt === null) return;
    const v: VirtualReset = { entity: l.from, t_ms: l.resetAt };
    const virtual_resets = hasReset(l)
      ? scenario.virtual_resets.filter((x) => !(x.entity === v.entity && x.t_ms === v.t_ms))
      : [...scenario.virtual_resets, v];
    setScenario({ ...scenario, virtual_resets });
  };
  const reset = (): void => setScenario({ cut: [], virtual_resets: [] } satisfies Scenario);
  const selectedContact = selectedEventId ? cartridge.seed.contacts.find((c) => c.event_id === selectedEventId) : undefined;
  const selectedInLinks = links.some((l) => l.event_id === selectedEventId);

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" data-testid="whatif-panel">
      <div className="space-y-2">
        <p className="text-xs text-[var(--fg-secondary)]">
          Cut a contact (<code className="font-mono text-[var(--fg-primary)]">$cut</code>) or insert a virtual reset (
          <code className="font-mono text-[var(--fg-primary)]">$virtual_resets</code>). Each intervention re-runs Q0 + Q1 + Q3 in Relate WASM with
          zero database mutation.
        </p>

        {selectedContact && !selectedInLinks && (
          <div className="flex items-center gap-2 rounded-[4px] border border-[var(--border-default)] bg-[var(--surface-1)] px-2.5 py-1.5 text-xs">
            <span className="text-[var(--fg-muted)]">Selected contact:</span>
            <span className="font-mono text-[var(--fg-primary)] tabular">{mmss(selectedContact.t_ms)}</span>
            <span className="text-[var(--fg-secondary)]">
              {label(selectedContact.from)} ↔ {label(selectedContact.to)}
            </span>
            <Button size="xs" className="ml-auto" onClick={() => toggleCut(selectedContact.event_id)}>
              <Scissors className="h-3 w-3" />
              <span>{isCut(selectedContact.event_id) ? "Restore" : "Cut"}</span>
            </Button>
          </div>
        )}

        {links.length === 0 && <p className="text-xs text-[var(--fg-muted)]">No contamination chain in this cartridge.</p>}

        <ul className="max-h-[260px] divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-[4px] border border-[var(--border-subtle)] bg-[var(--surface-1)]">
          {links.map((l) => {
            const cut = isCut(l.event_id);
            const rs = hasReset(l);
            const saved = !cut && scenarioAnalysis && !scenarioAnalysis.contaminated.some((c) => c.witness_chain.includes(l.event_id));
            return (
              <li
                key={`${l.event_id}>${l.to}`}
                className={`flex flex-wrap items-center gap-2 px-2.5 py-1.5 text-xs transition-colors ${
                  cut
                    ? "bg-[var(--surface-2)] text-[var(--fg-muted)] line-through"
                    : saved
                      ? "bg-emerald-500/8"
                      : selectedEventId === l.event_id
                        ? "bg-[var(--surface-2)]"
                        : "hover:bg-[var(--surface-2)]/60"
                }`}
                data-testid="whatif-link"
                data-event={l.event_id}
                onMouseEnter={() => selectEvent(l.event_id)}
              >
                <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular">{mmss(l.t_ms)}</span>
                <Badge tone={l.hop === 0 ? "breach" : "propagation"}>{l.hop === 0 ? "BREACH" : `HOP ${l.hop}`}</Badge>
                <span className="text-[var(--fg-secondary)]">
                  {label(l.from)} → <span className="font-medium text-[var(--fg-primary)]">{label(l.to)}</span>
                </span>
                {saved && (
                  <Badge tone="sterile" className="no-underline">
                    saved
                  </Badge>
                )}
                <div className="ml-auto flex items-center gap-1 no-underline">
                  <Button
                    size="xs"
                    variant={cut ? "primary" : "default"}
                    onClick={() => toggleCut(l.event_id)}
                    aria-pressed={cut}
                    data-testid="whatif-cut"
                  >
                    <Scissors className="h-3 w-3" />
                    <span>{cut ? "Restore" : "Cut"}</span>
                  </Button>
                  {l.hop > 0 && (
                    <Button
                      size="xs"
                      variant={rs ? "primary" : "default"}
                      onClick={() => toggleReset(l)}
                      disabled={l.resetAt === null}
                      title={
                        l.resetAt === null
                          ? "Same timestamp as the previous hop: no room for a reset"
                          : `Virtual reset of ${label(l.from)} at ${mmss(l.resetAt)}`
                      }
                      aria-pressed={rs}
                      data-testid="whatif-reset"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Virtual reset</span>
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-2">
          <Counter label="Entities saved" value={diff?.saved.length ?? 0} testId="whatif-saved" />
          <Counter label="Protocol breaches prevented" value={diff?.protocolPrevented ?? 0} testId="whatif-prevented" />
        </div>

        <div className="rounded-[4px] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-2.5 text-xs text-[var(--fg-secondary)]">
          {diff ? (
            <div className="space-y-1">
              <p>
                Still contaminated:{" "}
                <span className="font-mono font-semibold text-[var(--fg-primary)] tabular">
                  {scenarioAnalysis?.contaminated.length ?? 0}
                </span>{" "}
                / {plural(simBaseline.contaminated.length, "entity", "entities")}
                {diff.breachesPrevented > 0 && <> · breach origins removed: {diff.breachesPrevented}</>}
              </p>
              {diff.saved.length > 0 && <p className="text-emerald-300">Saved: {diff.saved.map(label).join(", ")}</p>}
              <p className="flex items-center gap-1 font-mono text-[11px] text-emerald-400 tabular" data-testid="whatif-latency">
                <Clock className="h-3 w-3" />
                <span>Recomputed in {fmtMs(diff.ms)} WASM</span>
              </p>
            </div>
          ) : (
            <p>
              Baseline: {plural(simBaseline.contaminated.length, "contaminated entity", "contaminated entities")},{" "}
              {plural(simBaseline.protocol.length, "protocol breach", "protocol breaches")}. Select a link to simulate.
            </p>
          )}
        </div>

        <Button size="sm" variant="default" onClick={reset} disabled={!diff} className="w-full" data-testid="whatif-clear">
          Back to what really happened
        </Button>
      </div>
    </div>
  );
}
