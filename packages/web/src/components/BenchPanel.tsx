import { useEffect, useState } from "react";
import { fetchJson } from "../db/wasmClient";
import { BenchFile } from "../domain/schema";
import { useApp } from "../store/appStore";

/**
 * Benchmark proof (Video-LLM vs Frame-RAG vs Relate): bench/results copied
 * verbatim at build time. No value is typed in this file; the tab only exists
 * when bench results were present at build time.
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
  if (!path) return <p className="text-sm text-slate-400">No benchmark results were present at build time.</p>;
  if (error) return <p role="alert" className="text-sm text-red-300">{error}</p>;
  if (!data) return <p className="text-sm text-slate-400">Loading…</p>;
  return (
    <div className="space-y-4" data-testid="bench-panel">
      {data.tables.map((t) => (
        <div key={t.source} className="space-y-1">
          <div className="overflow-auto rounded border border-slate-800">
            <table className="w-full text-left text-sm" data-testid="bench-table">
              <thead className="bg-slate-900 text-xs text-slate-400">
                <tr>
                  {t.columns.map((c) => (
                    <th key={c} className="px-3 py-2 font-medium">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {t.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((v, j) => (
                      <td key={j} className={`px-3 py-1.5 font-mono tabular ${/relate/i.test(r[0] ?? "") ? "text-emerald-300" : "text-slate-200"}`}>
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-500">
            Source: <code>{t.source}</code> (measured live by the <code>bench/</code> harness with ±15 s temporal tolerance & Entity Set F1; copied verbatim at build time).
          </p>
        </div>
      ))}
    </div>
  );
}
