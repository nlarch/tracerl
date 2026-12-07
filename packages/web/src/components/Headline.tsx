import { useApp } from "../store/appStore";
import { mmss } from "../lib/time";

/** One sentence a judge can read in 10 seconds: what broke, when, how far it spread. */
export function Headline() {
  const { cartridge, analysis } = useApp();
  if (!cartridge || !analysis) return null;
  const label = (id: string): string => cartridge.seed.entities.find((e) => e.id === id)?.label ?? id;
  const first = analysis.breaches[0];
  if (!first) {
    return (
      <p className="text-lg text-emerald-300" data-testid="headline">
        No sterility breach detected in this cartridge.
      </p>
    );
  }
  const downstream = analysis.contaminated.filter((c) => c.witness_chain.length > 1);
  const maxHops = Math.max(0, ...analysis.contaminated.map((c) => c.witness_chain.length - 1));
  return (
    <p className="text-lg leading-snug text-slate-200" data-testid="headline">
      At <span className="font-mono font-semibold text-red-400">{mmss(first.t_ms)}</span> the{" "}
      <b className="text-blue-300">{label(first.source).toLowerCase()}</b> touched the sterile{" "}
      <b className="text-red-300">{label(first.target).toLowerCase()}</b>
      {analysis.breaches.length > 1 && <> (+{analysis.breaches.length - 1} more breach{analysis.breaches.length > 2 ? "es" : ""})</>}.
      {" "}
      Contamination reached <b className="text-amber-300">{analysis.contaminated.length} entities</b>
      {downstream.length > 0 && <> over {maxHops} hop{maxHops > 1 ? "s" : ""}</>}
      {analysis.protocol.length > 0 ? (
        <>
          , including <b className="text-red-400">{analysis.protocol.length} critical contact{analysis.protocol.length > 1 ? "s" : ""}</b>{" "}
          with no reset in between.
        </>
      ) : (
        "."
      )}
    </p>
  );
}
