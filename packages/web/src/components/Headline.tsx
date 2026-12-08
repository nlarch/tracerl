import { Clock, RotateCcw } from "lucide-react";
import { shortEntityLabel } from "../lib/labels";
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

/**
 * Slim single-row clinical verdict strip + ONE contextual stress-test action.
 */
export function Headline() {
  const { cartridge, analysis, scenario, scenarioAnalysis, setScenario, setTab } = useApp();
  if (!cartridge || !analysis) return null;
  const view = scenarioAnalysis ?? analysis;
  const label = (id: string): string => {
    const raw = cartridge.seed.entities.find((e) => e.id === id)?.label;
    return shortEntityLabel(id, raw);
  };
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
  const latest = view.breaches.at(-1) ?? first;
  const downstream = view.contaminated.filter((c) => c.witness_chain.length > 1);
  const maxHops = Math.max(0, ...view.contaminated.map((c) => c.witness_chain.length - 1));

  return (
    <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-4 py-1 lg:flex-nowrap">
      <div className="flex min-w-0 items-center gap-2">
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${
            !first ? "bg-emerald-600" : isStress038 ? "bg-amber-500" : "bg-red-600"
          }`}
          aria-hidden="true"
        />
        {!first ? (
          <p className="text-[12.5px] text-[var(--fg-secondary)]" data-testid="headline">
            <span className="font-semibold text-emerald-800">Nominal surgery:</span> no intraoperative sterile breach detected across{" "}
            <span className="font-mono font-medium text-[var(--fg-primary)] tabular">{mmss(cartridge.seed.cartridge.duration_ms)}</span> (
            <span className="font-mono tabular">{cartridge.seed.contacts.length}</span> physical contacts).
          </p>
        ) : (
          <p className="min-w-0 text-[12.5px] leading-snug text-[var(--fg-secondary)]" data-testid="headline">
            {isStress038 && (
              <Badge tone="propagation" className="mr-2 align-middle">
                Simulated shift
              </Badge>
            )}
            At{" "}
            <span className="font-mono font-semibold text-red-700 tabular">
              {mmss(isStress038 ? STRESS_038_VIRTUAL_BREACH.t_ms : latest!.t_ms)}
            </span>
            , <span className="font-semibold text-[var(--fg-primary)]">{label(latest!.source)}</span> touched the sterile{" "}
            <span className="font-semibold text-red-700">{label(latest!.target)}</span>
            {view.breaches.length > 1 && !isStress038 && (
              <span className="text-[var(--fg-muted)]">
                {" "}
                ({plural(view.breaches.length, "incident")}; 02:05 mitigated by drape)
              </span>
            )}
            .{" "}
            {downstream.length > 0 ? (
              <>
                Spread reached{" "}
                <span className="font-mono font-semibold text-amber-800 tabular">{plural(view.contaminated.length, "entity", "entities")}</span>{" "}
                over <span className="font-medium text-[var(--fg-primary)] tabular">{plural(maxHops, "hop")}</span>
                {view.protocol.length > 0 ? (
                  <>
                    , with{" "}
                    <span className="font-mono font-semibold text-red-700 tabular">{plural(view.protocol.length, "critical contact")}</span> (no reset).
                  </>
                ) : (
                  "."
                )}
              </>
            ) : (
              <>
                <span className="font-semibold text-emerald-800">Contained (0 downstream spread):</span> no sterile contact before undraping.
              </>
            )}
          </p>
        )}
      </div>

      {canStress038 && (
        <Button
          size="xs"
          variant={isStress038 ? "default" : "warning"}
          onClick={toggleStress038}
          data-testid="stress-038-btn"
          className="shrink-0"
        >
          {isStress038 ? <RotateCcw className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
          <span>{isStress038 ? "Back to real 038" : "Simulate 22:40 Cascade (4 hops)"}</span>
        </Button>
      )}
    </div>
  );
}
