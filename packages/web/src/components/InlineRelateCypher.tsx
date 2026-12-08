import { Play, Terminal } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { RelateQueryError } from "../db/engine";
import type { Scenario } from "../domain/oracle";
import { fmtMs, mmss, plural } from "../lib/time";
import { CRITICAL_TARGETS, Q0, Q4 } from "../queries/cypher";
import { useApp } from "../store/appStore";
import { Badge } from "./ui/Badge";

interface CypherResultState {
  columns: string[];
  rows: Record<string, unknown>[];
  ms: number;
  error: string | null;
}

function buildParamsForQuery(cypher: string, scenario: Scenario): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  if (/\$cut\b/.test(cypher)) out.cut = scenario.cut;
  if (/\$virtual_resets\b/.test(cypher)) out.virtual_resets = scenario.virtual_resets;
  if (/\$critical_targets\b/.test(cypher)) out.critical_targets = [...CRITICAL_TARGETS];
  return Object.keys(out).length > 0 ? out : null;
}

function formatCell(col: string, val: unknown): string {
  if (val === null || val === undefined) return "—";
  if (/t_ms$|_ms$/.test(col) && typeof val === "number") return mmss(val);
  if (Array.isArray(val)) return val.join(", ");
  if (typeof val === "number" && !Number.isInteger(val)) return val.toFixed(2);
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

/**
 * Single quiet, live-executable Relate Cypher 25 block synced with the active cartridge & scenario.
 * Runs directly on `@relate/relate-wasm` (`cartridge.engine.run`) — zero extra preset chrome.
 */
export function InlineRelateCypher() {
  const { cartridge, scenario, scenarioAnalysis, selectEvent, setHighlight } = useApp();
  const hasWhatIf = Boolean(scenarioAnalysis);
  const canonicalCypher = hasWhatIf && cartridge && cartridge.seed.contacts.length <= 300 ? Q4 : Q0;

  const [cypher, setCypher] = useState(canonicalCypher);
  const [result, setResult] = useState<CypherResultState | null>(null);

  const executeQuery = useCallback(
    (queryText: string, syncHighlights: boolean) => {
      if (!cartridge) return;
      try {
        const params = buildParamsForQuery(queryText, scenario);
        const res = cartridge.engine.run(queryText, params);
        setResult({
          columns: res.columns,
          rows: res.rows,
          ms: res.wallMs,
          error: null,
        });
        if (syncHighlights) {
          const evIds = res.rows
            .map((r) => r.event_id)
            .filter((v): v is string => typeof v === "string");
          setHighlight(evIds);
        }
      } catch (e) {
        const msg = e instanceof RelateQueryError ? e.message : e instanceof Error ? e.message : String(e);
        setResult({ columns: [], rows: [], ms: 0, error: msg });
      }
    },
    [cartridge, scenario, setHighlight],
  );

  // Sync & auto-run when cartridge or What-If scenario changes
  const scenarioKey = `${cartridge?.id ?? ""}|${hasWhatIf}|${scenario.cut.join(",")}|${scenario.virtual_resets.length}`;
  useEffect(() => {
    setCypher(canonicalCypher);
    executeQuery(canonicalCypher, false);
  }, [scenarioKey, canonicalCypher, executeQuery]);

  if (!cartridge) return null;

  return (
    <section
      className="flex shrink-0 flex-col overflow-hidden rounded-[8px] border border-[var(--code-border)] bg-[var(--code-bg)]"
      aria-label="Live Relate Cypher 25 query"
      data-testid="live-cypher-panel"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-2.5 py-1.5">
        <div className="flex items-center gap-1.5">
          <Terminal className="h-3.5 w-3.5 text-teal-400" />
          <span className="text-[11px] font-semibold text-slate-100">Relate Cypher 25</span>
        </div>

        <div className="flex items-center gap-1.5">
          {result && !result.error && (
            <Badge tone="sterile" className="border-emerald-800/80 bg-emerald-950/70 font-mono text-[10px] text-emerald-300 tabular">
              {fmtMs(result.ms)} · {plural(result.rows.length, "row")}
            </Badge>
          )}
          <button
            type="button"
            onClick={() => executeQuery(cypher, true)}
            data-testid="live-cypher-run"
            title="Run Cypher 25 in Relate WASM (⌘/Ctrl + Enter)"
            className="inline-flex h-5 items-center gap-1 rounded-[4px] bg-[var(--accent)] px-2 text-[10.5px] font-medium text-white transition-[background-color] hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-300"
          >
            <Play className="h-2.5 w-2.5 fill-current" />
            <span>Run</span>
          </button>
        </div>
      </div>

      <textarea
        value={cypher}
        onChange={(e) => setCypher(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            executeQuery(cypher, true);
          }
        }}
        rows={5}
        spellCheck={false}
        aria-label="Relate Cypher 25 query editor"
        data-testid="live-cypher-editor"
        className="w-full resize-none bg-transparent px-2.5 py-2 font-mono text-[10.5px] leading-relaxed text-slate-200 focus:outline-none"
      />

      {result?.error && (
        <div role="alert" className="border-t border-red-900/60 bg-red-950/70 px-2.5 py-1.5 font-mono text-[10px] text-red-200">
          {result.error}
        </div>
      )}

      {result && !result.error && result.rows.length > 0 && (
        <div className="max-h-[96px] overflow-auto border-t border-slate-800 bg-slate-950/60">
          <table className="w-full text-left font-mono text-[10px]">
            <thead className="sticky top-0 bg-slate-900 text-slate-400">
              <tr>
                {result.columns.slice(0, 4).map((col) => (
                  <th key={col} className="px-2 py-1 font-medium">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {result.rows.slice(0, 8).map((r, i) => {
                const ev = typeof r.event_id === "string" ? r.event_id : null;
                return (
                  <tr
                    key={i}
                    onClick={() => ev && selectEvent(ev)}
                    className={ev ? "cursor-pointer hover:bg-slate-800/70" : undefined}
                  >
                    {result.columns.slice(0, 4).map((col) => (
                      <td key={col} className="px-2 py-1 text-slate-200 tabular">
                        {formatCell(col, r[col])}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
