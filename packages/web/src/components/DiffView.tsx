import { useEffect, useState } from "react";
import { signatureOf, type Signature } from "../domain/signature";
import { fmtMs, mmss } from "../lib/time";
import { useApp } from "../store/appStore";

type Metric = { key: keyof Signature; label: string; fmt?: (v: number | null) => string; higherIsWorse?: boolean };

const METRICS: Metric[] = [
  { key: "duration_ms", label: "Duration", fmt: (v) => (v === null ? "—" : mmss(v)) },
  { key: "events", label: "Events" },
  { key: "phases", label: "Phases" },
  { key: "contacts", label: "Contacts" },
  { key: "breaches", label: "Breach origins (Q0)", higherIsWorse: true },
  { key: "first_breach_ms", label: "Time to first breach", fmt: (v) => (v === null ? "none" : mmss(v)) },
  { key: "contaminated", label: "Contaminated entities (Q1)", higherIsWorse: true },
  { key: "maxHops", label: "Longest chain (hops)", higherIsWorse: true },
  { key: "protocol", label: "Protocol breaches (Q3)", higherIsWorse: true },
  { key: "circulator_sterile_degree", label: "Circulator ↔ sterile contacts", higherIsWorse: true },
  { key: "total_resets", label: "Resets (reglove, swap…)" },
  { key: "healing_fixes", label: "Self-healing fixes" },
  { key: "healed_events", label: "Healed events" },
];

/** Q5 signatures side by side; each cartridge lives in its own :memory: RelateDb. */
export function DiffView() {
  const { index, ensureLoaded, cartridge } = useApp();
  const available = index?.cartridges.filter((c) => c.path) ?? [];
  const [picked, setPicked] = useState<string[]>(() => available.slice(0, 3).map((c) => c.id));
  const [sigs, setSigs] = useState<Record<string, Signature>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const out: Record<string, Signature> = {};
        for (const id of picked) {
          const c = await ensureLoaded(id);
          out[id] = signatureOf(c.engine, c.seed);
        }
        if (!cancelled) setSigs(out);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [picked, ensureLoaded]);

  const pending = index?.cartridges.filter((c) => !c.path) ?? [];
  return (
    <div className="space-y-3" data-testid="diff-view">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-400">Compare:</span>
        {available.map((c) => {
          const on = picked.includes(c.id);
          return (
            <button
              key={c.id}
              onClick={() => setPicked(on ? picked.filter((x) => x !== c.id) : [...picked, c.id])}
              className={`rounded-full px-2 py-0.5 ring-1 ${on ? "bg-sky-500/20 text-sky-200 ring-sky-500/50" : "text-slate-400 ring-slate-700 hover:text-slate-200"}`}
              aria-pressed={on}
            >
              {c.id}
            </button>
          );
        })}
        {pending.length > 0 && (
          <span className="text-slate-500">· pending backend cartridges: {pending.map((c) => c.id).join(", ")}</span>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {picked.length < 2 && <p className="text-sm text-slate-400">Pick at least two cartridges.</p>}
      {picked.length >= 1 && (
        <div className="overflow-auto rounded border border-slate-800">
          <table className="w-full text-left text-sm" data-testid="diff-table">
            <thead className="bg-slate-900 text-xs text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">Q5 signature</th>
                {picked.map((id) => (
                  <th key={id} className={`px-3 py-2 font-mono font-medium ${id === cartridge?.id ? "text-slate-100" : ""}`}>
                    {id}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {METRICS.map((m) => {
                const vals = picked.map((id) => sigs[id]?.[m.key] ?? null);
                const nums = vals.filter((v): v is number => typeof v === "number");
                const worst = m.higherIsWorse && nums.length > 1 && new Set(nums).size > 1 ? Math.max(...nums) : null;
                return (
                  <tr key={m.key}>
                    <td className="px-3 py-1.5 text-slate-300">{m.label}</td>
                    {vals.map((v, i) => (
                      <td key={picked[i]} className={`px-3 py-1.5 font-mono tabular ${worst !== null && v === worst ? "font-semibold text-red-300" : "text-slate-100"}`}>
                        {v === null && !sigs[picked[i] ?? ""] ? "…" : m.fmt ? m.fmt(v as number | null) : String(v)}
                      </td>
                    ))}
                  </tr>
                );
              })}
              <tr>
                <td className="px-3 py-1.5 text-xs text-slate-500">Q5 + Q0/Q1/Q3 latency (WASM)</td>
                {picked.map((id) => (
                  <td key={id} className="px-3 py-1.5 font-mono text-xs text-emerald-300">
                    {sigs[id] ? fmtMs(sigs[id].ms) : "…"}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
