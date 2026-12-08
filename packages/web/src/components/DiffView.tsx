import { useEffect, useState } from "react";
import { signatureOf, type Signature } from "../domain/signature";
import type { Manifest } from "../domain/schema";
import { fmtBytes, fmtMs, mmss } from "../lib/time";
import { useApp } from "../store/appStore";
import { Button } from "./ui/Button";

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

const ARTIFACTS: { label: string; get: (m: Manifest) => string }[] = [
  { label: "scene.rl size", get: (m) => (m.artifacts.rl_bytes ? fmtBytes(m.artifacts.rl_bytes) : "n/a") },
  { label: "scene.seed.json size", get: (m) => fmtBytes(m.artifacts.seed_bytes) },
  { label: "Video → .rl compression", get: (m) => (m.compression_ratio !== null ? `${Math.round(m.compression_ratio).toLocaleString("en-US")}×` : "n/a") },
  { label: "Anomalies before → after healing", get: (m) => (m.healing ? `${m.healing.anomalies_before} → ${m.healing.anomalies_after}` : "n/a") },
];

/** Q5 signatures side by side; each cartridge lives in its own :memory: RelateDb. */
export function DiffView() {
  const { index, ensureLoaded, cartridge } = useApp();
  const available = index?.cartridges.filter((c) => c.path) ?? [];
  const fullSurgeries = available.filter((c) => !c.synthetic && c.id !== "038-4min");
  const selectable = fullSurgeries.length >= 2 ? fullSurgeries : available;
  const [picked, setPicked] = useState<string[]>(() =>
    selectable.filter((c) => c.id !== "sim-1h").slice(0, 3).map((c) => c.id),
  );
  const [sigs, setSigs] = useState<Record<string, Signature>>({});
  const [mans, setMans] = useState<Record<string, Manifest>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const out: Record<string, Signature> = {};
        const ms: Record<string, Manifest> = {};
        for (const id of picked) {
          const c = await ensureLoaded(id);
          out[id] = signatureOf(c.engine, c.seed);
          ms[id] = c.manifest;
        }
        if (!cancelled) {
          setSigs(out);
          setMans(ms);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [picked, ensureLoaded]);

  const pending = index?.cartridges.filter((c) => !c.path && !c.synthetic && c.id !== "038-4min") ?? [];
  return (
    <div className="space-y-3" data-testid="diff-view">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="font-medium text-[var(--fg-secondary)]">Compare surgeries:</span>
        {selectable.map((c) => {
          const on = picked.includes(c.id);
          return (
            <Button
              key={c.id}
              size="xs"
              variant="default"
              active={on}
              onClick={() => setPicked(on ? picked.filter((x) => x !== c.id) : [...picked, c.id])}
              aria-pressed={on}
              className="font-mono"
            >
              {c.id}
            </Button>
          );
        })}
        {pending.length > 0 && <span className="text-[11px] text-[var(--fg-muted)]">· pending: {pending.map((c) => c.id).join(", ")}</span>}
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
      {picked.length < 2 && <p className="text-xs text-[var(--fg-muted)]">Select at least two cartridges to compare.</p>}
      {picked.length >= 1 && (
        <div className="overflow-auto rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-1)]">
          <table className="w-full text-left text-xs" data-testid="diff-table">
            <thead className="border-b border-[var(--border-subtle)] bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--fg-secondary)]">
              <tr>
                <th className="px-3 py-2 font-medium">Q5 Structural Signature</th>
                {picked.map((id) => (
                  <th
                    key={id}
                    className={`px-3 py-2 text-right font-mono font-semibold ${id === cartridge?.id ? "text-[var(--accent)]" : "text-[var(--fg-primary)]"}`}
                  >
                    {id}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {METRICS.map((m) => {
                const vals = picked.map((id) => sigs[id]?.[m.key] ?? null);
                const nums = vals.filter((v): v is number => typeof v === "number");
                const worst = m.higherIsWorse && nums.length > 1 && new Set(nums).size > 1 ? Math.max(...nums) : null;
                return (
                  <tr key={m.key} className="hover:bg-[var(--surface-0)]">
                    <td className="px-3 py-1.5 text-[var(--fg-secondary)]">{m.label}</td>
                    {vals.map((v, i) => (
                      <td
                        key={picked[i]}
                        className={`px-3 py-1.5 text-right font-mono tabular ${
                          worst !== null && v === worst ? "font-semibold text-red-700" : "text-[var(--fg-primary)]"
                        }`}
                      >
                        {v === null && !sigs[picked[i] ?? ""] ? "…" : m.fmt ? m.fmt(v as number | null) : String(v)}
                      </td>
                    ))}
                  </tr>
                );
              })}
              {ARTIFACTS.map((a) => (
                <tr key={a.label} className="hover:bg-[var(--surface-0)]">
                  <td className="px-3 py-1.5 text-[var(--fg-secondary)]">{a.label}</td>
                  {picked.map((id) => (
                    <td key={id} className="px-3 py-1.5 text-right font-mono text-[var(--fg-primary)] tabular">
                      {mans[id] ? a.get(mans[id]) : "…"}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="bg-[var(--surface-0)]">
                <td className="px-3 py-1.5 text-[11px] font-medium text-[var(--fg-secondary)]">Q5 + Q0/Q1/Q3 latency (WASM)</td>
                {picked.map((id) => (
                  <td key={id} className="px-3 py-1.5 text-right font-mono text-[11px] font-semibold text-emerald-700 tabular">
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
