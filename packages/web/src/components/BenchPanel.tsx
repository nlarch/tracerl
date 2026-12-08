import { useEffect, useState } from "react";
import { fetchJson } from "../db/wasmClient";
import { BenchFile } from "../domain/schema";
import { useApp } from "../store/appStore";

/**
 * Benchmark proof (Video-LLM vs Frame-RAG vs Relate): bench/results copied
 * verbatim at build time. No value is typed in this file.
 */
export function BenchPanel() {
  const path = useApp((s) => s.index?.bench ?? null);
  const [data, setData] = useState<BenchFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let off = false;
    fetchJson(path)
      .then((j) => !off && setData(BenchFile.parse(j)))
      .catch((e: unknown) => !off && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      off = true;
    };
  }, [path]);
  if (!path) return <p className="text-xs text-[var(--fg-muted)]">No benchmark results were present at build time.</p>;
  if (error)
    return (
      <p role="alert" className="text-xs text-red-300">
        {error}
      </p>
    );
  if (!data) return <p className="text-xs text-[var(--fg-muted)]">Loading…</p>;
  return (
    <div className="space-y-3" data-testid="bench-panel">
      {data.tables.map((t) => (
        <div key={t.source} className="space-y-1.5">
          <div className="overflow-auto rounded-[4px] border border-[var(--border-subtle)] bg-[var(--surface-1)]">
            <table className="w-full text-left text-xs" data-testid="bench-table">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--surface-2)] text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
                <tr>
                  {t.columns.map((c, j) => (
                    <th key={c} className={`px-3 py-1.5 font-medium ${j > 0 ? "text-right" : ""}`}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {t.rows.map((r, i) => {
                  const isRelate = /relate/i.test(r[0] ?? "");
                  return (
                    <tr key={i} className={isRelate ? "bg-emerald-500/8" : "hover:bg-[var(--surface-2)]/50"}>
                      {r.map((v, j) => (
                        <td
                          key={j}
                          className={`px-3 py-1.5 font-mono tabular ${j > 0 ? "text-right" : ""} ${
                            isRelate ? "font-semibold text-emerald-300" : "text-[var(--fg-primary)]"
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
            <code className="font-mono text-[var(--fg-secondary)]">bench/</code> harness with ±15 s temporal tolerance & Entity Set F1; copied
            verbatim at build time).
          </p>
        </div>
      ))}
    </div>
  );
}
