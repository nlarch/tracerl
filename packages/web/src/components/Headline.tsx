import { Clock, RotateCcw } from "lucide-react";
import { mmss, plural } from "../lib/time";
import { useApp } from "../store/appStore";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

/** Counterfactual timing stress-test on 038: what if the 34:13 Mako breach happened at 22:40 before resection? */
export const STRESS_038_VIRTUAL_BREACH = {
  event_id: "038-whatif-mako-2240",
  source: "circulator",
  target: "mako_robot",
  t_ms: 1_360_000,
  label: "Simulated timing shift: Mako breach at 22:40 (pre-resection)",
};

/** Single-row clinical verdict strip: immediate 10-second triage without vertical bloat. */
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
      <div className="flex min-h-9 items-center gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-1.5">
        <span className="h-2 w-2 shrink-0 rounded-[2px] bg-emerald-400" />
        <p className="text-xs text-[var(--fg-secondary)]" data-testid="headline">
          <span className="font-semibold text-emerald-300">Nominal surgery:</span> no intraoperative sterile breach detected across{" "}
          <span className="font-mono text-[var(--fg-primary)] tabular">{mmss(cartridge.seed.cartridge.duration_ms)}</span> (
          <span className="font-mono tabular">{cartridge.seed.contacts.length}</span> verified physical contacts).
        </p>
      </div>
    );
  }

  const latest = view.breaches.at(-1) ?? first;
  const downstream = view.contaminated.filter((c) => c.witness_chain.length > 1);
  const maxHops = Math.max(0, ...view.contaminated.map((c) => c.witness_chain.length - 1));

  return (
    <div className="flex min-h-9 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-1.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className={`h-2 w-2 shrink-0 rounded-[2px] ${isStress038 ? "bg-amber-400" : "bg-red-500"}`} />
        <p className="text-xs leading-snug text-[var(--fg-secondary)]" data-testid="headline">
          {isStress038 && (
            <Badge tone="propagation" className="mr-2 align-middle">
              What-If Shift
            </Badge>
          )}
          At{" "}
          <span className="font-mono font-semibold text-red-400 tabular">
            {mmss(isStress038 ? STRESS_038_VIRTUAL_BREACH.t_ms : latest.t_ms)}
          </span>{" "}
          the <span className="font-medium text-[var(--fg-primary)]">{label(latest.source).toLowerCase()}</span> touched the sterile{" "}
          <span className="font-medium text-red-300">{label(latest.target).toLowerCase()}</span>
          {view.breaches.length > 1 && !isStress038 && (
            <span className="text-[var(--fg-muted)]">
              {" "}
              ({plural(view.breaches.length, "incident")} total; 02:05 mitigated by DRAPE reset)
            </span>
          )}
          .{" "}
          {downstream.length > 0 ? (
            <>
              Contamination reached{" "}
              <span className="font-mono font-semibold text-amber-300 tabular">{plural(view.contaminated.length, "entity", "entities")}</span> over{" "}
              <span className="tabular">{plural(maxHops, "hop")}</span>
              {view.protocol.length > 0 ? (
                <>
                  , including <span className="font-mono font-semibold text-red-400 tabular">{plural(view.protocol.length, "critical contact")}</span>{" "}
                  with no reset in between.
                </>
              ) : (
                "."
              )}
            </>
          ) : (
            <>
              <span className="font-medium text-emerald-300">Contained (0 downstream spread):</span> no sterile contact afterward before undraping.
            </>
          )}
        </p>
      </div>

      {canStress038 && (
        <Button
          size="xs"
          variant={isStress038 ? "default" : "warning"}
          onClick={toggleStress038}
          data-testid="stress-038-btn"
        >
          {isStress038 ? <RotateCcw className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
          <span>{isStress038 ? "Exit 22:40 simulation" : "What if breach occurred at 22:40?"}</span>
        </Button>
      )}
    </div>
  );
}
