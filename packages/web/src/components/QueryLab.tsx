import { useState } from "react";
import { RelateQueryError } from "../db/engine";
import { propagate } from "../domain/propagate";
import { decodeVector } from "../domain/vectors";
import { fmtMs, mmss, plural } from "../lib/time";
import { CRITICAL_TARGETS, Q0, Q1, Q2, Q2_LIMIT, Q3, Q4, Q5, QUERY_META, type QueryId } from "../queries/cypher";
import { useApp } from "../store/appStore";

interface LabRun {
  id: QueryId;
  title: string;
  cypher: string;
  params: Record<string, unknown>;
  /** Live WASM wall-clock for every statement of this run. */
  ms: number;
  statements: number;
  columns: string[];
  rows: Record<string, unknown>[];
  error: string | null;
}

const VEC_PREVIEW = 4;

/** Params shown in the inspector: long vectors are abbreviated, never the query itself. */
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

/** First breach origin event id (Q0), used as the default cut of the canonical Q4 demo run. */
function p0First(engine: { run: (q: string, p?: Record<string, unknown> | null) => { rows: Record<string, unknown>[] } }): string | null {
  const r = engine.run(Q0, { cut: [] });
  const id = r.rows[0]?.event_id;
  return typeof id === "string" ? id : null;
}

/** Canonical q1/q4 files explode on 1-hour graphs in WASM (see SYNC_NOTES.md): run them verbatim only on small cartridges. */
const CANONICAL_Q4_MAX_CONTACTS = 300;

export function QueryLab() {
  const { cartridge, setHighlight, selectEvent } = useApp();
  const [run, setRun] = useState<LabRun | null>(null);
  const [showCypher, setShowCypher] = useState(false);
  if (!cartridge) return null;
  const { engine, seed } = cartridge;

  const exec = (id: QueryId, presetId?: string): void => {
    const base = { id, title: QUERY_META[id].title };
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
          params: { frontier: "[{key, entity, t_ms, until}] — Q0 origins, then the previous hop's arrivals", cut: [], virtual_resets: [] },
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
        // Causal expansion: entities involved in each hit (from the seed's INVOLVES edges).
        const byId = new Map(seed.events.map((e) => [e.id, e]));
        const rows = r.rows.map((row) => {
          const ev = byId.get(String(row.event_id));
          return { ...row, entities: ev ? [ev.actor, ...ev.targets].filter((x): x is string => !!x) : [] };
        });
        setRun({ ...base, title: `${base.title} — “${preset.label}”`, cypher: Q2, params, ms: r.wallMs, statements: 1, columns: [...r.columns, "entities"], rows, error: null });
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
        // Canonical queries/q4_whatif.cypher, verbatim: cut the first breach, zero mutation.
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

  const btn =
    "group flex flex-col items-start rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-left transition hover:border-slate-500 hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400";
  const active = (id: QueryId): string => (run?.id === id ? " border-sky-500/70 bg-sky-500/10" : "");

  return (
    <div className="space-y-3" data-testid="query-lab">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {(["q0", "q1"] as const).map((id) => (
          <button key={id} className={btn + active(id)} onClick={() => exec(id)} data-testid={`run-${id}`}>
            <span className="text-sm font-semibold text-slate-100">{QUERY_META[id].title}</span>
            <span className="text-[11px] text-slate-400">{QUERY_META[id].subtitle}</span>
          </button>
        ))}
        <div className={`${btn} cursor-default${active("q2")}`}>
          <span className="text-sm font-semibold text-slate-100">{QUERY_META.q2.title}</span>
          <span className="mb-1 text-[11px] text-slate-400">Preset embeddings · 0 model download</span>
          <div className="flex flex-wrap gap-1">
            {seed.preset_embeddings.map((p) => (
              <button
                key={p.id}
                onClick={() => exec("q2", p.id)}
                className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-sky-200 ring-1 ring-slate-600 hover:bg-sky-900/50 focus-visible:outline focus-visible:outline-sky-400"
                title={p.text}
                data-testid={`run-q2-${p.id}`}
              >
                {p.label}
              </button>
            ))}
            {seed.preset_embeddings.length === 0 && <span className="text-[11px] text-slate-500">no presets in this cartridge</span>}
          </div>
        </div>
        <button className={btn + active("q3")} onClick={() => exec("q3")} data-testid="run-q3">
          <span className="text-sm font-semibold text-slate-100">{QUERY_META.q3.title}</span>
          <span className="text-[11px] text-slate-400">{QUERY_META.q3.subtitle}</span>
        </button>
        {seed.contacts.length <= CANONICAL_Q4_MAX_CONTACTS && (
          <button className={btn + active("q4")} onClick={() => exec("q4")} data-testid="run-q4">
            <span className="text-sm font-semibold text-slate-100">{QUERY_META.q4.title}</span>
            <span className="text-[11px] text-slate-400">queries/q4_whatif.cypher verbatim · cut breach #1</span>
          </button>
        )}
        <button className={btn + active("q5")} onClick={() => exec("q5")} data-testid="run-q5">
          <span className="text-sm font-semibold text-slate-100">{QUERY_META.q5.title}</span>
          <span className="text-[11px] text-slate-400">queries/q5_signature.cypher verbatim</span>
        </button>
      </div>

      {!run && <p className="text-sm text-slate-400">Pick a query: it runs as real Cypher 25 inside Relate WASM, in this tab, and lights up the swimlane.</p>}

      {run && (
        <div className="animate-pop space-y-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3" data-testid="lab-result" key={`${run.title}-${run.ms}`}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{run.title}</h3>
            {!run.error && (
              <span
                className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/40"
                title="Wall-clock time of execute() in Relate WASM, measured in this browser"
                data-testid="latency-badge"
              >
                ⚡ {fmtMs(run.ms)} WASM{run.statements > 1 ? ` · ${run.statements} statements` : ""}
              </span>
            )}
            <span className="text-[11px] text-slate-400">{plural(run.rows.length, "row")}</span>
            <button
              className="ml-auto rounded px-2 py-0.5 text-[11px] text-slate-300 ring-1 ring-slate-700 hover:bg-slate-800"
              onClick={() => setShowCypher((v) => !v)}
              aria-expanded={showCypher}
              data-testid="toggle-cypher"
            >
              {showCypher ? "Hide" : "Show"} Cypher 25
            </button>
          </div>
          {run.error && (
            <p role="alert" className="rounded bg-red-950/60 p-2 font-mono text-xs text-red-300">
              {run.error}
            </p>
          )}
          {showCypher && (
            <p className="text-[11px] text-slate-400" data-testid="cypher-source">
              {run.id === "q1" || run.id === "q3"
                ? `Web statement with the exact predicates of queries/${run.id === "q1" ? "q1_propagation" : "q3_protocol_breach"}.cypher (ADR-001 frontier batching; parity-tested in test/canonicalParity.test.ts).`
                : `Executed verbatim from queries/${{ q0: "q0_breaches", q2: "q2_hybrid", q4: "q4_whatif", q5: "q5_signature" }[run.id as "q0" | "q2" | "q4" | "q5"]}.cypher.`}
            </p>
          )}
          {showCypher && (
            <div className="grid gap-2 lg:grid-cols-[2fr_1fr]" data-testid="cypher-viewer">
              <pre className="max-h-72 overflow-auto rounded bg-slate-900 p-2 font-mono text-[11px] leading-relaxed text-sky-100">{run.cypher}</pre>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-900 p-2 font-mono text-[11px] text-amber-100">{paramsForDisplay(run.params)}</pre>
            </div>
          )}
          {run.rows.length > 0 && (
            <div className="max-h-64 overflow-auto rounded border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-900 text-slate-400">
                  <tr>
                    {run.columns.map((c) => (
                      <th key={c} className="px-2 py-1 font-medium">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {run.rows.map((r, i) => {
                    const ev = typeof r.event_id === "string" ? r.event_id : Array.isArray(r.witness_chain) ? String(r.witness_chain.at(-1)) : null;
                    return (
                      <tr key={i} className="cursor-pointer hover:bg-slate-800/60" onClick={() => ev && selectEvent(ev)}>
                        {run.columns.map((c) => (
                          <td key={c} className="px-2 py-1 font-mono text-slate-200">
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
          {!run.error && run.rows.length === 0 && <p className="text-xs text-slate-400">No rows: nothing matches in this cartridge.</p>}
        </div>
      )}
    </div>
  );
}
