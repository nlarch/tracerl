import { Clock, Code2, Sparkles } from "lucide-react";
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
  cypher: string;
  params: Record<string, unknown>;
  ms: number;
  statements: number;
  columns: string[];
  rows: Record<string, unknown>[];
  error: string | null;
}

const HUMAN_QUERY_LABELS: Record<QueryId, { code: string; label: string }> = {
  q0: { code: "Q0", label: "Breach origins" },
  q1: { code: "Q1", label: "Contamination propagation" },
  q2: { code: "Q2", label: "Hybrid search" },
  q3: { code: "Q3", label: "Protocol violations" },
  q4: { code: "Q4", label: "Counterfactual What-If" },
  q5: { code: "Q5", label: "Surgery profile" },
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

export function QueryLab() {
  const { cartridge, setHighlight, selectEvent } = useApp();
  const [run, setRun] = useState<LabRun | null>(null);
  const [showCypher, setShowCypher] = useState(false);
  if (!cartridge) return null;
  const { engine, seed } = cartridge;

  const exec = (id: QueryId, presetId?: string): void => {
    const base = { id, title: `${HUMAN_QUERY_LABELS[id].code} · ${HUMAN_QUERY_LABELS[id].label}` };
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
    <div className="space-y-3" data-testid="query-lab">
      <div className="flex flex-col gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {mainQueries.map((id) => (
            <Button
              key={id}
              size="sm"
              variant="default"
              active={run?.id === id}
              onClick={() => exec(id)}
              title={QUERY_META[id].subtitle}
              data-testid={`run-${id}`}
            >
              <span className="font-mono text-[10px] text-[var(--fg-muted)]">{HUMAN_QUERY_LABELS[id].code}</span>
              <span>{HUMAN_QUERY_LABELS[id].label}</span>
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2 text-[11px]">
          <span className="inline-flex items-center gap-1 font-medium text-[var(--fg-secondary)]">
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            Q2 Hybrid Search (WRRF):
          </span>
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
        <p className="text-xs text-[var(--fg-secondary)]">
          Execute any Cypher 25 query directly against Relate WASM (<code className="font-mono text-[var(--fg-primary)]">:memory:</code>) in this
          browser tab. Click any returned row to focus its event on the timeline.
        </p>
      )}

      {run && (
        <div className="space-y-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3" data-testid="lab-result" key={`${run.title}-${run.ms}`}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-semibold text-[var(--fg-primary)]">{run.title}</h3>
            {!run.error && (
              <Badge tone="sterile" title="Measured wall-clock time of execute() in Relate WASM" data-testid="latency-badge">
                <Clock className="h-3 w-3" />
                <span className="font-mono tabular">
                  {fmtMs(run.ms)} WASM{run.statements > 1 ? ` · ${run.statements} stmts` : ""}
                </span>
              </Badge>
            )}
            <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular">{plural(run.rows.length, "row")}</span>
            <Button
              size="xs"
              variant="default"
              className="ml-auto"
              onClick={() => setShowCypher((v) => !v)}
              aria-expanded={showCypher}
              data-testid="toggle-cypher"
            >
              <Code2 className="h-3 w-3" />
              <span>{showCypher ? "Hide Cypher 25" : "Show Cypher 25"}</span>
            </Button>
          </div>

          {run.error && (
            <p role="alert" className="rounded-[6px] border border-red-200 bg-red-50 p-2 font-mono text-xs text-red-800">
              {run.error}
            </p>
          )}

          {showCypher && (
            <p className="text-[11px] text-[var(--fg-secondary)]" data-testid="cypher-source">
              {run.id === "q1" || run.id === "q3"
                ? `Web statement with the exact predicates of queries/${run.id === "q1" ? "q1_propagation" : "q3_protocol_breach"}.cypher (ADR-001 frontier batching; parity-tested in test/canonicalParity.test.ts).`
                : `Executed verbatim from queries/${{ q0: "q0_breaches", q2: "q2_hybrid", q4: "q4_whatif", q5: "q5_signature" }[run.id as "q0" | "q2" | "q4" | "q5"]}.cypher.`}
            </p>
          )}

          {showCypher && (
            <div className="grid gap-2 lg:grid-cols-[2fr_1fr]" data-testid="cypher-viewer">
              <CypherCode code={run.cypher} />
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-[6px] border border-[var(--code-border)] bg-[var(--code-bg)] p-2.5 font-mono text-[11px] text-amber-300">
                {paramsForDisplay(run.params)}
              </pre>
            </div>
          )}

          {run.rows.length > 0 && (
            <div className="max-h-60 overflow-auto rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-1)]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[var(--border-subtle)] bg-[var(--surface-2)] text-[11px] font-semibold text-[var(--fg-secondary)]">
                  <tr>
                    {run.columns.map((c) => (
                      <th key={c} className="px-2.5 py-1.5 font-mono text-[11px] font-medium">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {run.rows.map((r, i) => {
                    const ev = typeof r.event_id === "string" ? r.event_id : Array.isArray(r.witness_chain) ? String(r.witness_chain.at(-1)) : null;
                    return (
                      <tr key={i} className="cursor-pointer transition-[background-color] hover:bg-[var(--surface-0)]" onClick={() => ev && selectEvent(ev)}>
                        {run.columns.map((c) => (
                          <td key={c} className="px-2.5 py-1.5 font-mono text-[11px] text-[var(--fg-primary)] tabular">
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
