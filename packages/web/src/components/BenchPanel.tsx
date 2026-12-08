import { useEffect, useState } from "react";
import { fetchJson } from "../db/wasmClient";
import { BenchFile, type BenchFile as BenchFileType } from "../domain/schema";
import { useApp } from "../store/appStore";

function RunnerLabel(raw: string): string {
  if (/relate/i.test(raw)) return "Relate Cypher 25 (.rl)";
  if (/frame_rag/i.test(raw)) return "Frame-RAG (MiniLM + LLM)";
  if (/video_llm/i.test(raw)) return "Raw Video-LLM (47 min)";
  return raw;
}

function runnerRank(raw: string): number {
  if (/relate/i.test(raw)) return 0;
  if (/frame_rag/i.test(raw)) return 1;
  if (/video_llm/i.test(raw)) return 2;
  return 3;
}

function BarGroup({
  title,
  subtitle,
  items,
  maxValue,
  format,
}: {
  title: string;
  subtitle: string;
  items: { name: string; value: number; isRelate: boolean }[];
  maxValue: number;
  format: (v: number) => string;
}) {
  return (
    <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3">
      <div className="text-xs font-semibold text-[var(--fg-primary)]">{title}</div>
      <div className="mb-2.5 text-[11px] text-[var(--fg-muted)]">{subtitle}</div>
      <div className="space-y-2">
        {items.map((it) => {
          const pct = maxValue > 0 ? Math.max(3, Math.min(100, (it.value / maxValue) * 100)) : 0;
          return (
            <div key={it.name} className="space-y-0.5">
              <div className="flex items-baseline justify-between gap-2 text-[11px]">
                <span className={it.isRelate ? "font-semibold text-[var(--fg-primary)]" : "text-[var(--fg-secondary)]"}>{it.name}</span>
                <span className={`font-mono tabular ${it.isRelate ? "font-semibold text-emerald-700" : "text-[var(--fg-secondary)]"}`}>
                  {format(it.value)}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full ${it.isRelate ? "bg-emerald-600" : "bg-slate-400"}`}
                  style={{ width: `${it.value === 0 ? 0 : pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Benchmark proof (Video-LLM vs Frame-RAG vs Relate): bench/results copied
 * verbatim at build time. Zero values are hardcoded here.
 */
export function BenchPanel() {
  const path = useApp((s) => s.index?.bench ?? null);
  const storeBench = useApp((s) => s.benchData);
  const [data, setData] = useState<BenchFileType | null>(storeBench);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (storeBench) {
      setData(storeBench);
      return;
    }
    if (!path) return;
    let off = false;
    fetchJson(path)
      .then((j) => !off && setData(BenchFile.parse(j)))
      .catch((e: unknown) => !off && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      off = true;
    };
  }, [path, storeBench]);

  if (!path) return <p className="text-xs text-[var(--fg-muted)]">No benchmark results were present at build time.</p>;
  if (error)
    return (
      <p role="alert" className="text-xs text-red-700">
        {error}
      </p>
    );
  if (!data) return <p className="text-xs text-[var(--fg-muted)]">Loading benchmark results…</p>;

  const primary = data.tables[0];
  const sortedPrimaryRows = primary
    ? [...primary.rows].sort((a, b) => runnerRank(a[0] ?? "") - runnerRank(b[0] ?? ""))
    : [];
  const colIdx = (re: RegExp): number => (primary ? primary.columns.findIndex((c) => re.test(c)) : -1);
  const accCol = colIdx(/accuracy/i);
  const hallCol = colIdx(/hallucination/i);
  const p50Col = colIdx(/p50/i);

  const accItems =
    primary && accCol >= 0
      ? sortedPrimaryRows.map((r) => ({ name: RunnerLabel(r[0] ?? ""), value: Number(r[accCol] ?? 0), isRelate: /relate/i.test(r[0] ?? "") }))
      : [];
  const hallItems =
    primary && hallCol >= 0
      ? sortedPrimaryRows.map((r) => ({ name: RunnerLabel(r[0] ?? ""), value: Number(r[hallCol] ?? 0), isRelate: /relate/i.test(r[0] ?? "") }))
      : [];
  const p50Items =
    primary && p50Col >= 0
      ? sortedPrimaryRows.map((r) => ({ name: RunnerLabel(r[0] ?? ""), value: Number(r[p50Col] ?? 0), isRelate: /relate/i.test(r[0] ?? "") }))
      : [];

  return (
    <div className="space-y-3" data-testid="bench-panel">
      {primary && accItems.length > 0 && hallItems.length > 0 && p50Items.length > 0 && (
        <div className="grid gap-3 md:grid-cols-3">
          <BarGroup
            title="Causal Task Accuracy"
            subtitle="Higher is better (±15s temporal match)"
            items={accItems}
            maxValue={100}
            format={(v) => `${v.toFixed(1)}%`}
          />
          <BarGroup
            title="Hallucination Rate"
            subtitle="Lower is better (schema or temporal violations)"
            items={hallItems}
            maxValue={Math.max(50, ...hallItems.map((i) => i.value))}
            format={(v) => `${v.toFixed(1)}%`}
          />
          <BarGroup
            title="Median Query Latency (p50)"
            subtitle="Lower is better (ms per question)"
            items={p50Items}
            maxValue={Math.max(1, ...p50Items.map((i) => i.value))}
            format={(v) => `${v >= 100 ? Math.round(v).toLocaleString("en-US") : v.toFixed(2)} ms`}
          />
        </div>
      )}

      {data.tables.map((t) => {
        const sortedRows = [...t.rows].sort((a, b) => runnerRank(a[0] ?? "") - runnerRank(b[0] ?? ""));
        return (
          <div key={t.source} className="space-y-1.5">
            <div className="overflow-auto rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-1)]">
              <table className="w-full text-left text-xs" data-testid="bench-table">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--fg-secondary)]">
                  <tr>
                    {t.columns.map((c, j) => (
                      <th key={c} className={`px-3 py-2 font-medium ${j > 0 ? "text-right" : ""}`}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {sortedRows.map((r, i) => {
                    const isRelate = /relate/i.test(r[0] ?? "");
                    return (
                      <tr key={i} className={isRelate ? "bg-emerald-50/75" : "hover:bg-[var(--surface-0)]"}>
                        {r.map((v, j) => (
                          <td
                            key={j}
                            className={`px-3 py-2 font-mono tabular ${j > 0 ? "text-right" : ""} ${
                              isRelate ? "font-semibold text-emerald-800" : "text-[var(--fg-primary)]"
                            }`}
                          >
                            {v}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-[var(--fg-muted)]">
              Source: <code className="font-mono text-[var(--fg-secondary)]">{t.source}</code> (measured live by the{" "}
              <code className="font-mono text-[var(--fg-secondary)]">bench/</code> harness with ±15 s temporal tolerance &amp; Entity Set F1; copied
              verbatim at build time). Hallucination flags answers citing entity IDs outside{" "}
              <code className="font-mono text-[var(--fg-secondary)]">registry/mmor-or.yaml</code>, out-of-bounds timestamps, or backward-in-time
              propagation (<code className="font-mono text-[var(--fg-secondary)]">bench/src/scoring.ts</code>).
            </p>
          </div>
        );
      })}
    </div>
  );
}
