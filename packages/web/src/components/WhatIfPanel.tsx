import { useMemo } from "react";
import { diffScenario, runCausal } from "../domain/analysis";
import type { Scenario, VirtualReset } from "../domain/oracle";
import { fmtMs, mmss, plural } from "../lib/time";
import { useApp } from "../store/appStore";
import { STRESS_038_VIRTUAL_BREACH } from "./Headline";
import { AnimatedNumber } from "./AnimatedNumber";

interface Link {
  event_id: string;
  t_ms: number;
  from: string;
  to: string;
  hop: number;
  /** Midpoint between the source's arrival and this hop: where a virtual reset would block it. */
  resetAt: number | null;
}

function Counter({ label, value, tone, testId }: { label: string; value: number; tone: string; testId: string }) {
  return (
    <div className={`rounded-lg border p-3 ${tone}`}>
      <div className="text-3xl font-bold">
        <AnimatedNumber value={value} testId={testId} />
      </div>
      <div className="text-[11px] uppercase tracking-wider opacity-80">{label}</div>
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
  const isStress038 = Boolean(scenario.virtual_breaches?.some((vb) => vb.event_id === STRESS_038_VIRTUAL_BREACH.event_id));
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
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" data-testid="whatif-panel">
      <div className="space-y-2">
        <p className="text-sm text-slate-300">
          What if this link had not happened? <b>Cut</b> a contact, or insert a <b>virtual reset</b> (re-glove, swap instrument) on the
          carrier just before it passes contamination on. Each click re-runs Q0 + Q1 + Q3 in Relate WASM with <code>$cut</code> /{" "}
          <code>$virtual_resets</code>: nothing is written to the graph.
        </p>
        {selectedContact && !selectedInLinks && (
          <div className="flex items-center gap-2 rounded border border-slate-700 bg-slate-900 p-2 text-xs">
            <span className="text-slate-400">Selected in swimlane:</span>
            <span className="font-mono">{mmss(selectedContact.t_ms)}</span>
            <span>
              {label(selectedContact.from)} ↔ {label(selectedContact.to)}
            </span>
            <button onClick={() => toggleCut(selectedContact.event_id)} className="ml-auto rounded bg-slate-800 px-2 py-0.5 ring-1 ring-slate-600 hover:bg-slate-700">
              {isCut(selectedContact.event_id) ? "Restore" : "✂ Cut"}
            </button>
          </div>
        )}
        {cartridge.id === "038" && !isStress038 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-200">
            <span>
              <b>Counterfactual Timing Stress-Test:</b> What if the 34:13 Mako breach happened at 22:40 before robotic resection?
            </span>
            <button
              type="button"
              onClick={() => setScenario({ cut: [], virtual_resets: [], virtual_breaches: [STRESS_038_VIRTUAL_BREACH] })}
              className="rounded border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-100 hover:bg-amber-500/25"
            >
              Inject 22:40 breach →
            </button>
          </div>
        )}
        {links.length === 0 && <p className="text-sm text-slate-400">No contamination chain in this cartridge: nothing to counterfactual.</p>}
        <ul className="max-h-[28rem] space-y-1.5 overflow-auto pr-1">
          {links.map((l) => {
            const cut = isCut(l.event_id);
            const rs = hasReset(l);
            const saved = !cut && scenarioAnalysis && !scenarioAnalysis.contaminated.some((c) => c.witness_chain.includes(l.event_id));
            return (
              <li
                key={`${l.event_id}>${l.to}`}
                className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm transition ${
                  cut ? "border-slate-600 bg-slate-800/50 line-through decoration-slate-500" : saved ? "border-teal-500/50 bg-teal-500/10" : l.hop === 0 ? "border-red-500/40 bg-red-500/5" : "border-amber-500/30 bg-amber-500/5"
                } ${selectedEventId === l.event_id ? "ring-1 ring-slate-300/50" : ""}`}
                data-testid="whatif-link"
                data-event={l.event_id}
                onMouseEnter={() => selectEvent(l.event_id)}
              >
                <span className="font-mono text-xs text-slate-400">{mmss(l.t_ms)}</span>
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold no-underline ${l.hop === 0 ? "bg-red-500/20 text-red-300" : "bg-amber-500/20 text-amber-200"}`}>
                  {l.hop === 0 ? "BREACH" : `HOP ${l.hop}`}
                </span>
                <span className="text-slate-200">
                  {label(l.from)} → <b>{label(l.to)}</b>
                </span>
                {saved && <span className="text-[11px] font-semibold text-teal-300 no-underline">saved</span>}
                <span className="ml-auto flex gap-1 no-underline">
                  <button
                    onClick={() => toggleCut(l.event_id)}
                    className={`rounded px-2 py-0.5 text-xs ring-1 ${cut ? "bg-slate-200 text-slate-900 ring-slate-200" : "bg-slate-800 text-slate-200 ring-slate-600 hover:bg-slate-700"}`}
                    aria-pressed={cut}
                    data-testid="whatif-cut"
                  >
                    ✂ {cut ? "Restore" : "Cut"}
                  </button>
                  {l.hop > 0 && (
                    <button
                      onClick={() => toggleReset(l)}
                      disabled={l.resetAt === null}
                      title={
                        l.resetAt === null
                          ? "Same timestamp as the previous hop: no room for a reset"
                          : `Virtual reset of ${label(l.from)} at ${mmss(l.resetAt)}`
                      }
                      className={`rounded px-2 py-0.5 text-xs ring-1 disabled:opacity-40 ${rs ? "bg-teal-300 text-slate-900 ring-teal-300" : "bg-slate-800 text-teal-200 ring-slate-600 hover:bg-slate-700"}`}
                      aria-pressed={rs}
                      data-testid="whatif-reset"
                    >
                      ↺ Virtual reset
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <Counter label="Entities saved" value={diff?.saved.length ?? 0} tone="border-teal-500/40 bg-teal-500/10 text-teal-200" testId="whatif-saved" />
          <Counter
            label="Protocol breaches prevented"
            value={diff?.protocolPrevented ?? 0}
            tone="border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
            testId="whatif-prevented"
          />
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3 text-xs text-slate-300">
          {diff ? (
            <>
              <p>
                Still contaminated: <b>{scenarioAnalysis?.contaminated.length ?? 0}</b> / {plural(simBaseline.contaminated.length, "entity", "entities")}
                {diff.breachesPrevented > 0 && <> · breach origins removed: {diff.breachesPrevented}</>}
              </p>
              {diff.saved.length > 0 && <p className="mt-1 text-teal-300">Saved: {diff.saved.map(label).join(", ")}</p>}
              <p className="mt-1 font-mono text-[11px] text-emerald-300" data-testid="whatif-latency">
                ⚡ recomputed in {fmtMs(diff.ms)} WASM
              </p>
            </>
          ) : (
            <p>
              Baseline: {plural(simBaseline.contaminated.length, "contaminated entity", "contaminated entities")},{" "}
              {plural(simBaseline.protocol.length, "protocol breach", "protocol breaches")}. Pick a link to simulate.
            </p>
          )}
        </div>
        <button
          onClick={reset}
          disabled={!diff}
          className="w-full rounded-md px-3 py-1.5 text-sm text-slate-200 ring-1 ring-slate-600 hover:bg-slate-800 disabled:opacity-40"
          data-testid="whatif-clear"
        >
          Back to what really happened
        </button>
      </div>
    </div>
  );
}
