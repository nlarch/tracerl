import { Clock, Code2 } from "lucide-react";
import { useState } from "react";
import { RelateQueryError } from "../db/engine";
import { propagate } from "../domain/propagate";
import { decodeVector } from "../domain/vectors";
import { fmtMs, mmss, plural } from "../lib/time";
import { CRITICAL_TARGETS, Q0, Q1, Q2, Q2_LIMIT, Q3, Q4, Q5, QUERY_META, type QueryId } from "../queries/cypher";
import { useApp } from "../store/appStore";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { CypherCode } from "./ui/CypherCode";

interface LabRun {
  id: QueryId;
  title: string;
  question: string;
  cypher: string;
  params: Record<string, unknown>;
  ms: number;
  statements: number;
  columns: string[];
  rows: Record<string, unknown>[];
  error: string | null;
}

const AGENT_QUESTIONS: Record<QueryId, { code: string; label: string; question: string }> = {
  q0: {
    code: "Q0",
    label: "Breach origins",
    question: "Which non-sterile contacts broke the sterile field?",
  },
  q1: {
    code: "Q1",
    label: "Downstream spread",
    question: "Which sterile entities were reached monotonically from a breach?",
  },
  q2: {
    code: "Q2",
    label: "Hybrid search",
    question: "Find relevant moments combining vector embeddings and full-text search (WRRF).",
  },
  q3: {
    code: "Q3",
    label: "Patient impact",
    question: "Did any contaminated entity touch the patient incision without a reset?",
  },
  q4: {
    code: "Q4",
    label: "Counterfactual cut",
    question: "What happens if we cut the first breach contact without mutating the graph?",
  },
  q5: {
    code: "Q5",
    label: "Surgery signature",
    question: "Summarize this surgery's structural counts and sterility profile.",
  },
};

const VEC_PREVIEW = 4;

function paramsForDisplay(p: Record<string, unknown>): string {
  return JSON.stringify(
    p,
    (_k, v: unknown) =>
      Array.isArray(v) && v.length > 16 && typeof v[0] === "number"
        ? [...v.slice(0, VEC_PREVIEW).map((n) => Number((n as number).toFixed(4))), `… ${v.length} dims`]
        : v,
    2,
  );
}

function formatItem(item: unknown): string {
  if (item === null || item === undefined) return "—";
  if (typeof item !== "object") return String(item);
  const rec = item as Record<string, unknown>;
  if (typeof rec.t_ms === "number" && typeof rec.description === "string") {
    return `${mmss(rec.t_ms)} ${rec.description}`;
  }
  return JSON.stringify(rec);
}

function cell(col: string, v: unknown): string {
  if (Array.isArray(v)) {
    if (v.length === 0) return "—";
    if (typeof v[0] === "object" && v[0] !== null) {
      const first = formatItem(v[0]);
      const last = v.length > 1 ? formatItem(v[v.length - 1]) : null;
      return v.length <= 2 ? v.map(formatItem).join(" · ") : `${plural(v.length, col.replace(/s$/, ""))} (${first} → ${last})`;
    }
    return v.join(/chain|path/.test(col) ? " → " : ", ");
  }
  if (typeof v === "number" && !Number.isInteger(v)) return v.toFixed(5);
  if (v === null || v === undefined) return "—";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

function p0First(engine: { run: (q: string, p?: Record<string, unknown> | null) => { rows: Record<string, unknown>[] } }): string | null {
  const r = engine.run(Q0, { cut: [] });
  const id = r.rows[0]?.event_id;
  return typeof id === "string" ? id : null;
}

const CANONICAL_Q4_MAX_CONTACTS = 300;

/**
 * Agent Question -> Live Relate Cypher 25 -> WASM Result Table.
 * Explains concretely what an AI agent asks the compiled .rl file via MCP or CLI.
 */
export function QueryLab() {
  const { cartridge, setHighlight, selectEvent } = useApp();
  const [run, setRun] = useState<LabRun | null>(null);
  const [showCypher, setShowCypher] = useState(false);
  if (!cartridge) return null;
  const { engine, seed } = cartridge;

  const exec = (id: QueryId, presetId?: string): void => {
    const meta = AGENT_QUESTIONS[id];
    const base = { id, title: `${meta.code} · ${meta.label}`, question: meta.question };
    try {
      if (id === "q0") {
        const params = { cut: [] as string[] };
        const r = engine.run(Q0, params);
        setRun({ ...base, cypher: Q0, params, ms: r.wallMs, statements: 1, columns: r.columns, rows: r.rows, error: null });
        setHighlight(r.rows.map((x) => String(x.event_id)));
      } else if (id === "q1") {
        const p = propagate(engine, seed, { cut: [], virtual_resets: [] });
        const rows = p.contaminated.map((c) => ({ ...c }));
        setRun({
          ...base,
          cypher: Q1,
          params: { frontier: "[{key, entity, t_ms, until}] — Q0 origins, then previous hop arrivals", cut: [], virtual_resets: [] },
          ms: p.ms.q0 + p.ms.q1,
          statements: 1 + p.hops,
          columns: ["entity", "contaminated_at_ms", "witness_chain", "breach_source"],
          rows,
          error: null,
        });
        setHighlight(p.contaminated.flatMap((c) => c.witness_chain));
      } else if (id === "q2") {
        const preset = seed.preset_embeddings.find((x) => x.id === presetId) ?? seed.preset_embeddings[0];
        if (!preset) throw new Error("This cartridge ships no preset embeddings.");
        const params = { qvec: decodeVector(preset.vector, seed.embedding.encoding), qtext: preset.text, limit: Q2_LIMIT };
        const r = engine.run(Q2, params);
        const byId = new Map(seed.events.map((e) => [e.id, e]));
        const rows = r.rows.map((row) => {
          const ev = byId.get(String(row.event_id));
          return { ...row, entities: ev ? [ev.actor, ...ev.targets].filter((x): x is string => !!x) : [] };
        });
        setRun({
          ...base,
          title: `${base.title} — “${preset.label}”`,
          question: `Hybrid vector + full-text search for “${preset.text}”`,
          cypher: Q2,
          params,
          ms: r.wallMs,
          statements: 1,
          columns: [...r.columns, "entities"],
          rows,
          error: null,
        });
        setHighlight(r.rows.map((x) => String(x.event_id)));
        const top = r.rows[0]?.event_id;
        if (typeof top === "string") selectEvent(top);
      } else if (id === "q3") {
        const p = propagate(engine, seed, { cut: [], virtual_resets: [] });
        const params = {
          contaminated: p.states.map((a) => ({ entity: a.entity, t_ms: a.t_ms, until: a.until })),
          critical_targets: [...CRITICAL_TARGETS],
          cut: [] as string[],
        };
        const r = engine.run(Q3, params);
        setRun({ ...base, cypher: Q3, params, ms: p.ms.q0 + p.ms.q1 + r.wallMs, statements: 2 + p.hops, columns: r.columns, rows: r.rows, error: null });
        setHighlight(r.rows.map((x) => String(x.event_id)));
      } else if (id === "q4") {
        const first = p0First(engine);
        const params = { cut: first ? [first] : [], virtual_resets: [] as { entity: string; t_ms: number }[], critical_targets: [...CRITICAL_TARGETS] };
        const r = engine.run(Q4, params);
        setRun({ ...base, title: `${base.title} — cut ${first ?? "nothing"}`, cypher: Q4, params, ms: r.wallMs, statements: 1, columns: r.columns, rows: r.rows, error: null });
      } else if (id === "q5") {
        const r = engine.run(Q5, {});
        setRun({ ...base, cypher: Q5, params: {}, ms: r.wallMs, statements: 1, columns: r.columns, rows: r.rows, error: null });
      }
    } catch (e) {
      const msg = e instanceof RelateQueryError ? `Relate: ${e.message}` : e instanceof Error ? e.message : String(e);
      console.warn("[query-lab]", msg);
      setRun({ ...base, cypher: QUERY_META[id].cypher, params: {}, ms: 0, statements: 0, columns: [], rows: [], error: msg });
    }
  };

  const mainQueries: QueryId[] = seed.contacts.length <= CANONICAL_Q4_MAX_CONTACTS ? ["q0", "q1", "q3", "q4", "q5"] : ["q0", "q1", "q3", "q5"];

  return (
    <div className="space-y-4" data-testid="query-lab">
      <div className="space-y-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-4">
        <div className="space-y-1">
          <h3 className="text-[13.5px] font-semibold text-[var(--fg-primary)]">What an AI agent asks this .rl file</h3>
          <p className="text-[12.5px] text-[var(--fg-secondary)]">
            Pick a question to execute its canonical Cypher 25 query directly in Relate WASM — the same queries exposed over MCP to Claude Code and
            Cursor.
          </p>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {mainQueries.map((id) => {
            const active = run?.id === id;
            const meta = AGENT_QUESTIONS[id];
            return (
              <button
                key={id}
                type="button"
                onClick={() => exec(id)}
                title={QUERY_META[id].subtitle}
                data-testid={`run-${id}`}
                className={`flex cursor-pointer flex-col gap-1 rounded-[7px] border p-3 text-left transition-colors ${
                  active
                    ? "border-[var(--fg-primary)] bg-[var(--fg-primary)] text-white"
                    : "border-[var(--border-default)] bg-[var(--surface-1)] text-[var(--fg-primary)] hover:border-[var(--fg-primary)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold">{meta.label}</span>
                  <span className={`font-mono text-[10.5px] ${active ? "text-[#7ce3ea]" : "text-[var(--accent)]"}`}>{meta.code}</span>
                </div>
                <span className={`text-[11.5px] leading-snug ${active ? "text-slate-200" : "text-[var(--fg-secondary)]"}`}>{meta.question}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3 text-[12px]">
          <span className="font-medium text-[var(--fg-secondary)]">Hybrid vector + full-text search (WRRF):</span>
          {seed.preset_embeddings.map((p) => (
            <Button
              key={p.id}
              size="xs"
              variant="default"
              active={run?.id === "q2" && run.title.includes(p.label)}
              onClick={() => exec("q2", p.id)}
              title={p.text}
              data-testid={`run-q2-${p.id}`}
            >
              {p.label}
            </Button>
          ))}
          {seed.preset_embeddings.length === 0 && <span className="text-[var(--fg-muted)]">No preset embeddings in this cartridge</span>}
        </div>
      </div>

      {!run && (
        <p className="text-[13px] text-[var(--fg-secondary)]">
          Select any agent question above to run live Cypher 25 against <code className="font-mono text-[var(--fg-primary)]">scene.rl</code> in
          WASM and inspect both the query source and returned rows.
        </p>
      )}

      {run && (
        <div
          className="space-y-3 rounded-[8px] border border-[var(--border-default)] bg-[var(--surface-1)] p-4"
          data-testid="lab-result"
          key={`${run.title}-${run.ms}`}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <div>
              <h3 className="text-[13.5px] font-semibold text-[var(--fg-primary)]">{run.title}</h3>
              <p className="text-[12px] text-[var(--fg-secondary)]">{run.question}</p>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {!run.error && (
                <Badge tone="sterile" title="Measured wall-clock time of execute() in Relate WASM" data-testid="latency-badge">
                  <Clock className="h-3 w-3" />
                  <span className="font-mono tabular">
                    {fmtMs(run.ms)} WASM{run.statements > 1 ? ` · ${run.statements} stmts` : ""}
                  </span>
                </Badge>
              )}
              <span className="font-mono text-[11.5px] text-[var(--fg-muted)] tabular">{plural(run.rows.length, "row")}</span>
              <Button
                size="xs"
                variant="default"
                onClick={() => setShowCypher((v) => !v)}
                aria-expanded={showCypher}
                data-testid="toggle-cypher"
              >
                <Code2 className="h-3 w-3" />
                <span>{showCypher ? "Hide Cypher 25" : "Show Cypher 25"}</span>
              </Button>
            </div>
          </div>

          {run.error && (
            <p role="alert" className="rounded-[6px] border border-[#f0c0ba] bg-[#fdeceb] p-2.5 font-mono text-xs text-[#7c1d15]">
              {run.error}
            </p>
          )}

          {showCypher && (
            <p className="text-[11.5px] text-[var(--fg-secondary)]" data-testid="cypher-source">
              {run.id === "q1" || run.id === "q3"
                ? `Web statement with the exact predicates of queries/${run.id === "q1" ? "q1_propagation" : "q3_protocol_breach"}.cypher (ADR-001 frontier batching; parity-tested in test/canonicalParity.test.ts).`
                : `Executed verbatim from queries/${{ q0: "q0_breaches", q2: "q2_hybrid", q4: "q4_whatif", q5: "q5_signature" }[run.id as "q0" | "q2" | "q4" | "q5"]}.cypher.`}
            </p>
          )}

          {showCypher && (
            <div className="grid gap-3 lg:grid-cols-[2fr_1fr]" data-testid="cypher-viewer">
              <CypherCode code={run.cypher} />
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-[6px] border border-[var(--code-border)] bg-[var(--code-bg)] p-3 font-mono text-[11px] text-[#7ce3ea]">
                {paramsForDisplay(run.params)}
              </pre>
            </div>
          )}

          {run.rows.length > 0 && (
            <div className="max-h-64 overflow-auto rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-1)]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[var(--border-subtle)] bg-[var(--surface-0)] text-[11px] font-semibold text-[var(--fg-secondary)]">
                  <tr>
                    {run.columns.map((c) => (
                      <th key={c} className="px-3 py-2 font-mono text-[11px] font-medium">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {run.rows.map((r, i) => {
                    const ev = typeof r.event_id === "string" ? r.event_id : Array.isArray(r.witness_chain) ? String(r.witness_chain.at(-1)) : null;
                    return (
                      <tr key={i} className="cursor-pointer transition-colors hover:bg-[var(--surface-0)]" onClick={() => ev && selectEvent(ev)}>
                        {run.columns.map((c) => (
                          <td key={c} className="px-3 py-2 font-mono text-[11.5px] text-[var(--fg-primary)] tabular">
                            {/_ms$/.test(c) && typeof r[c] === "number" ? `${mmss(r[c] as number)}` : cell(c, r[c])}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!run.error && run.rows.length === 0 && <p className="text-xs text-[var(--fg-muted)]">No rows matched in this cartridge.</p>}
        </div>
      )}
    </div>
  );
}
