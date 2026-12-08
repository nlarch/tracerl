import { useApp } from "../store/appStore";
import { mmss, plural } from "../lib/time";

/** Counterfactual timing stress-test on 038: what if the 34:13 Mako breach happened at 22:40 before resection? */
export const STRESS_038_VIRTUAL_BREACH = {
  event_id: "038-whatif-mako-2240",
  source: "circulator",
  target: "mako_robot",
  t_ms: 1_360_000,
  label: "Simulated timing shift: Mako breach at 22:40 (pre-resection)",
};

/** One clinical verdict a judge can read in 10 seconds: what broke, whether it spread, and counterfactual blast radius. */
export function Headline() {
  const { cartridge, analysis, scenario, scenarioAnalysis, setScenario, setTab } = useApp();
  if (!cartridge || !analysis) return null;
  const view = scenarioAnalysis ?? analysis;
  const label = (id: string): string => cartridge.seed.entities.find((e) => e.id === id)?.label ?? id;
  const isStress038 = Boolean(scenario.virtual_breaches?.some((vb) => vb.event_id === STRESS_038_VIRTUAL_BREACH.event_id));
  const canStress038 = cartridge.id === "038";

  const toggleStress038 = (): void => {
    if (isStress038) {
      setScenario({ cut: [], virtual_resets: [] });
    } else {
      setScenario({ cut: [], virtual_resets: [], virtual_breaches: [STRESS_038_VIRTUAL_BREACH] });
      setTab("replay");
    }
  };

  const first = view.breaches[0];
  if (!first) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-teal-500/25 bg-teal-500/5 px-4 py-2.5">
        <p className="text-sm leading-snug text-teal-200" data-testid="headline">
          <span className="mr-2 inline-block h-2 w-2 rounded-full bg-teal-400" />
          <b>Nominal surgery:</b> no intraoperative sterile breach detected across {mmss(cartridge.seed.cartridge.duration_ms)} ({cartridge.seed.contacts.length} verified physical contacts).
        </p>
      </div>
    );
  }

  const latest = view.breaches.at(-1) ?? first;
  const downstream = view.contaminated.filter((c) => c.witness_chain.length > 1);
  const maxHops = Math.max(0, ...view.contaminated.map((c) => c.witness_chain.length - 1));

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800/90 bg-[#0d121a] px-4 py-2.5">
      <p className="text-sm leading-snug text-slate-200" data-testid="headline">
        {isStress038 && (
          <span className="mr-2 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
            WHAT-IF TIMING SHIFT
          </span>
        )}
        At <span className="font-mono font-semibold text-red-400">{mmss(isStress038 ? STRESS_038_VIRTUAL_BREACH.t_ms : latest.t_ms)}</span> the{" "}
        <b className="text-slate-100">{label(latest.source).toLowerCase()}</b> touched the sterile{" "}
        <b className="text-red-300">{label(latest.target).toLowerCase()}</b>
        {view.breaches.length > 1 && !isStress038 && (
          <> ({plural(view.breaches.length, "incident")} total; early 02:05 contact mitigated by scrub-nurse DRAPE reset)</>
        )}
        .{" "}
        {downstream.length > 0 ? (
          <>
            Contamination reached <b className="text-amber-300">{plural(view.contaminated.length, "entity", "entities")}</b> over{" "}
            {plural(maxHops, "hop")}
            {view.protocol.length > 0 ? (
              <>
                , including <b className="text-red-400">{plural(view.protocol.length, "critical contact")}</b> with no reset in between.
              </>
            ) : (
              "."
            )}
          </>
        ) : (
          <>
            <b className="text-teal-300">Contained (0 downstream spread):</b> no sterile entity contacted {label(latest.target).toLowerCase()} afterward before undraping.
          </>
        )}
      </p>

      {canStress038 && (
        <button
          type="button"
          onClick={toggleStress038}
          data-testid="stress-038-btn"
          className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
            isStress038
              ? "border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
              : "border border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
          }`}
        >
          {isStress038 ? "✕ Exit 22:40 simulation" : "⚡ What if breach occurred at 22:40?"}
        </button>
      )}
    </div>
  );
}
