import { useCallback, useEffect, useRef, useState } from "react";
import { runCausal } from "../domain/analysis";
import type { Scenario } from "../domain/oracle";
import { propagate } from "../domain/propagate";
import { decodeVector } from "../domain/vectors";
import { RelateQueryError } from "../db/engine";
import type { LoadedCartridge } from "../db/wasmClient";
import { fmtMs, mmss } from "../lib/time";
import { CANONICAL, Q2, Q2_LIMIT } from "../queries/cypher";
import { CONSOLE_ORDER, EXCERPTS, type ConsoleQuery } from "./excerpts";
import { contaminationRows } from "./model";

export interface Answer {
  query: ConsoleQuery;
  meta: ({ entity: string | null; t_ms: number } | null)[];
  ms: number;
}

interface Result {
  columns: string[];
  rows: string[][];
  /** Entity and time behind each row, to link the row to the plan. */
  meta: ({ entity: string | null; t_ms: number } | null)[];
  ms: number;
  how: string;
  param?: string;
  error?: string;
}

const HOW: Record<ConsoleQuery, string> = {
  q4: "Run here as Q0, then Q1 per hop, then Q3. Parity with this file is tested.",
  q1: "Run here hop by hop, frontier-pruned. Parity with this file is tested.",
  q3: "Run here over every contaminated state.",
  q2: "Run verbatim.",
};

function execute(id: ConsoleQuery, c: LoadedCartridge, sc: Scenario): Result {
  const { engine, seed } = c;
  const t0 = performance.now();
  try {
    if (id === "q4" || id === "q1") {
      const a = id === "q4" ? runCausal(engine, seed, sc) : propagate(engine, seed, sc);
      const ms = performance.now() - t0;
      const list = contaminationRows(seed, a);
      const rows = list.map((r) => [r.entity, mmss(r.t_ms), String(r.hop), r.via]);
      const meta = list.map((r) => ({ entity: r.entity, t_ms: r.t_ms }));
      return { columns: ["entity", "t", "hop", "via"], rows, meta, ms, how: HOW[id] };
    }
    if (id === "q3") {
      const a = runCausal(engine, seed, sc);
      const ms = performance.now() - t0;
      const rows = a.protocol.map((p) => [p.contaminated, p.critical_target, mmss(p.t_ms)]);
      const meta = a.protocol.map((p) => ({ entity: p.critical_target, t_ms: p.t_ms }));
      return { columns: ["entity", "critical target", "t"], rows, meta, ms, how: HOW[id] };
    }
    const preset = seed.preset_embeddings[0];
    if (!preset)
      return {
        columns: [],
        rows: [],
        meta: [],
        ms: 0,
        how: HOW[id],
        error: "This cartridge ships no preset embedding.",
      };
    const params = {
      qvec: decodeVector(preset.vector, seed.embedding.encoding),
      qtext: preset.text,
      limit: Q2_LIMIT,
    };
    const r = engine.run(Q2, params);
    const rows = r.rows.map((x) => [mmss(Number(x.t_ms)), String(x.type), String(x.description)]);
    const actorOf = new Map(seed.events.map((e) => [e.id, e.actor]));
    const meta = r.rows.map((x) => ({
      entity: actorOf.get(String(x.event_id)) ?? null,
      t_ms: Number(x.t_ms),
    }));
    return {
      columns: ["t", "type", "event"],
      rows,
      meta,
      ms: r.wallMs,
      how: HOW[id],
      param: `$qtext = “${preset.text}”`,
    };
  } catch (e) {
    const msg =
      e instanceof RelateQueryError
        ? `Relate: ${e.message}`
        : e instanceof Error
          ? e.message
          : String(e);
    return { columns: [], rows: [], meta: [], ms: 0, how: HOW[id], error: msg };
  }
}

export function CypherConsole({
  cartridge,
  scenario,
  query: q,
  onQuery,
  runSignal,
  onResult,
  cursor,
  drawn,
  onHoverEntity,
  onSeek,
}: {
  cartridge: LoadedCartridge;
  scenario: Scenario;
  query: ConsoleQuery;
  onQuery: (q: ConsoleQuery) => void;
  /** Bumped by the page to run the current query as if Run was pressed. */
  runSignal: number;
  /** Every run reports its rows; `manual` is true for Run and runSignal. */
  onResult: (a: Answer, manual: boolean) => void;
  /** Row the plan is currently showing. */
  cursor: number;
  /** The plan is drawing this result. */
  drawn: boolean;
  onHoverEntity?: (id: string | null) => void;
  onSeek?: (t_ms: number, entity: string | null) => void;
}) {
  const [full, setFull] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [runId, setRunId] = useState(0);
  const report = useRef(onResult);
  report.current = onResult;

  const run = useCallback(
    (manual: boolean) => {
      const r = execute(q, cartridge, scenario);
      setResult(r);
      setRunId((n) => n + 1);
      if (!r.error) report.current({ query: q, meta: r.meta, ms: r.ms }, manual);
    },
    [q, cartridge, scenario],
  );

  useEffect(() => {
    run(false);
  }, [run]);

  const lastSignal = useRef(runSignal);
  useEffect(() => {
    if (lastSignal.current === runSignal) return;
    lastSignal.current = runSignal;
    run(true);
  }, [runSignal, run]);

  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (cursor < 0) return;
    body.current
      ?.querySelector(`[data-row="${cursor}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [cursor]);

  const ex = EXCERPTS[q];
  const qi = CONSOLE_ORDER.indexOf(q);

  return (
    <div
      className="w-dark"
      style={{ display: "flex", flexDirection: "column", overflow: "hidden", minWidth: 0 }}
    >
      <div
        role="tablist"
        aria-label="Cypher 25 queries"
        style={{ position: "relative", display: "flex", padding: "0 8px" }}
      >
        {CONSOLE_ORDER.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={q === id}
            onClick={() => {
              onQuery(id);
              setFull(false);
            }}
            style={{
              flex: "1 1 0",
              minHeight: 46,
              border: 0,
              background: "transparent",
              color: q === id ? "#FFFFFF" : "#E4E4E4",
              fontSize: 13.5,
              fontWeight: q === id ? 700 : 400,
              fontStretch: "85%",
              padding: "4px",
            }}
          >
            {EXCERPTS[id].tab}
          </button>
        ))}
        <span
          aria-hidden="true"
          className="w-slide"
          style={{
            position: "absolute",
            left: 8,
            bottom: 0,
            width: "calc((100% - 16px) / 4)",
            height: 2,
            background: "var(--w-blue-pale)",
            transform: `translateX(${qi * 100}%)`,
          }}
        />
      </div>
      <div
        style={{
          padding: "12px 16px 4px",
          display: "flex",
          justifyContent: "space-between",
          gap: 8,
          fontSize: 12.5,
          color: "#E4E4E4",
          borderTop: "1px solid #2A2A2A",
        }}
      >
        <span>{ex.file}</span>
        <button
          type="button"
          onClick={() => setFull((f) => !f)}
          style={{
            border: 0,
            background: "transparent",
            color: "#FFFFFF",
            fontSize: 12.5,
            padding: 0,
            textDecoration: "underline",
            textUnderlineOffset: 3,
          }}
        >
          {full ? "Show excerpt" : "Show full file"}
        </button>
      </div>
      {full ? (
        <pre
          className="w-code"
          style={{
            margin: 0,
            padding: "6px 16px 12px",
            fontSize: 11.5,
            lineHeight: "18px",
            color: "#ECECEC",
            overflow: "auto",
            flex: "1 1 auto",
            maxHeight: 340,
          }}
        >
          {CANONICAL[q]}
        </pre>
      ) : (
        <div
          key={q}
          className="w-code"
          style={{
            padding: "4px 0 12px",
            fontSize: 11.5,
            lineHeight: "19px",
            flex: "1 1 auto",
            overflowX: "auto",
          }}
        >
          {ex.lines.map((l, i) => {
            const comment = l.t.trim().startsWith("⋮");
            return (
              <div
                key={i}
                className="w-rise"
                style={{
                  padding: "0 16px",
                  animationDelay: `${i * 0.025}s`,
                  background: l.note ? "rgb(147 168 255 / 0.10)" : "transparent",
                  boxShadow: `inset 2px 0 0 ${l.note ? "var(--w-blue-pale)" : "transparent"}`,
                }}
              >
                <span
                  style={{
                    whiteSpace: "pre",
                    color: l.t.startsWith("CYPHER")
                      ? "var(--w-blue-pale)"
                      : comment
                        ? "var(--w-blue-pale)"
                        : "#ECECEC",
                  }}
                >
                  {l.t}
                </span>
                {l.note && (
                  <div
                    style={{
                      fontFamily: "'Archivo Variable', sans-serif",
                      color: "var(--w-blue-pale)",
                      fontSize: 12.5,
                      paddingBottom: 2,
                    }}
                  >
                    ↑ {l.note}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div
        style={{
          padding: "12px 16px",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          borderTop: "1px solid #2A2A2A",
        }}
      >
        <button
          type="button"
          onClick={() => run(true)}
          data-testid="run-query"
          style={{
            minHeight: 44,
            display: "flex",
            alignItems: "center",
            gap: 10,
            border: 0,
            borderRadius: 10,
            background: "var(--w-blue)",
            color: "#FFFFFF",
            fontSize: 14,
            fontWeight: 600,
            padding: "0 18px",
            boxShadow:
              "inset 0 1px 0 rgb(255 255 255 / 0.18), 0 6px 16px -8px rgb(31 69 224 / 0.8)",
          }}
        >
          <svg aria-hidden="true" width="10" height="12" viewBox="0 0 10 12">
            <path d="M0 0 L10 6 L0 12 Z" fill="#FFFFFF" />
          </svg>
          Run, draw on the plan
        </button>
        <div style={{ textAlign: "right" }} aria-live="polite">
          <div
            key={runId}
            className="w-rise"
            style={{ fontSize: 20, fontWeight: 500, color: "#FFFFFF" }}
            data-testid="query-ms"
          >
            {result && !result.error ? fmtMs(result.ms) : "—"}
          </div>
          <div style={{ fontSize: 12, color: "#E4E4E4" }}>measured in this tab, run {runId}</div>
        </div>
      </div>
      <div style={{ padding: "10px 16px 16px", borderTop: "1px solid #2A2A2A" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 8,
            fontSize: 12.5,
            color: "#E4E4E4",
            marginBottom: 6,
          }}
        >
          <span style={{ color: drawn ? "var(--w-blue-pale)" : undefined }}>
            {drawn && result && result.rows.length > 0
              ? "Rows pinned on the plan, in time order"
              : (result?.param ?? result?.how ?? "Result")}
          </span>
          <span style={{ whiteSpace: "nowrap" }}>
            {result && !result.error
              ? `${result.rows.length} ${result.rows.length === 1 ? "row" : "rows"}`
              : ""}
          </span>
        </div>
        {result?.error ? (
          <p role="alert" style={{ margin: 0, fontSize: 13, color: "#FF8A80" }}>
            {result.error}
          </p>
        ) : result && result.rows.length > 0 ? (
          <div ref={body} style={{ maxHeight: 150, overflow: "auto" }}>
            <table
              className="w-code"
              style={{
                borderCollapse: "separate",
                borderSpacing: 0,
                width: "100%",
                fontSize: 11.5,
              }}
            >
              <thead>
                <tr>
                  {result.columns.map((c) => (
                    <th
                      key={c}
                      scope="col"
                      style={{
                        textAlign: "left",
                        fontWeight: 400,
                        color: "#E4E4E4",
                        padding: "3px 8px 3px 8px",
                        position: "sticky",
                        top: 0,
                        background: "#111111",
                      }}
                    >
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody key={runId}>
                {result.rows.map((r, i) => (
                  <tr
                    key={i}
                    className="w-rise w-row"
                    data-row={i}
                    aria-current={drawn && i === cursor ? "true" : undefined}
                    style={{
                      animationDelay: `${Math.min(i, 20) * 0.05}s`,
                      background: drawn && i <= cursor ? "rgb(147 168 255 / 0.16)" : "transparent",
                      boxShadow:
                        drawn && i === cursor ? "inset 3px 0 0 var(--w-blue-pale)" : "none",
                      transition: "background .3s",
                    }}
                    onPointerEnter={() => onHoverEntity?.(result.meta[i]?.entity ?? null)}
                    onPointerLeave={() => onHoverEntity?.(null)}
                    onClick={() => {
                      const m = result.meta[i];
                      if (m && Number.isFinite(m.t_ms)) onSeek?.(m.t_ms, m.entity);
                    }}
                    title="Show this moment on the plan"
                  >
                    {r.map((cell, j) => (
                      <td
                        key={j}
                        style={{
                          padding: j === 0 ? "3px 8px 3px 8px" : "3px 8px 3px 0",
                          color:
                            j === 0 && i === 0 && q !== "q2"
                              ? "#FF8A80"
                              : j === r.length - 1 && q !== "q2"
                                ? "#E4E4E4"
                                : "#ECECEC",
                          maxWidth: q === "q2" && j === 2 ? 200 : undefined,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                        title={cell}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p style={{ margin: 0, fontSize: 13, color: "#E4E4E4" }}>No rows for this scenario.</p>
        )}
      </div>
    </div>
  );
}
