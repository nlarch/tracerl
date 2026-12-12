import { useEffect, useRef, useState } from "react";
import { runCausal } from "../domain/analysis";
import type { Scenario } from "../domain/oracle";
import { propagate } from "../domain/propagate";
import { decodeVector } from "../domain/vectors";
import { RelateQueryError } from "../db/engine";
import type { LoadedCartridge } from "../db/wasmClient";
import { fmtMs, mmss } from "../lib/time";
import { CANONICAL, Q2, Q2_LIMIT } from "../queries/cypher";
import { EXCERPTS, type ConsoleQuery } from "./excerpts";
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
  label,
  defaultOpen = true,
  onResult,
  cursor,
  playT,
  onHoverEntity,
  onSeek,
}: {
  cartridge: LoadedCartridge;
  scenario: Scenario;
  query: ConsoleQuery;
  /** Which step this query belongs to, shown in the console header. */
  label: string;
  /** Whether the Cypher 25 query drawer starts expanded for this step. */
  defaultOpen?: boolean;
  /** Every run reports its rows to the page. */
  onResult: (a: Answer) => void;
  /** Row the plan is currently showing. */
  cursor: number;
  /** Playhead time: rows already reached are shaded. */
  playT: number;
  onHoverEntity?: (id: string | null) => void;
  onSeek?: (t_ms: number, entity: string | null) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [full, setFull] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [runId, setRunId] = useState(0);
  const report = useRef(onResult);
  report.current = onResult;

  useEffect(() => {
    setOpen(defaultOpen);
    setFull(false);
  }, [defaultOpen, q]);

  useEffect(() => {
    const r = execute(q, cartridge, scenario);
    setResult(r);
    setRunId((n) => n + 1);
    if (!r.error) report.current({ query: q, meta: r.meta, ms: r.ms });
  }, [q, cartridge, scenario]);

  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (cursor < 0) return;
    body.current
      ?.querySelector(`[data-row="${cursor}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [cursor]);

  const ex = EXCERPTS[q];
  const shortFile = ex.file.replace(/^queries\//, "");

  return (
    <div
      className="w-dark"
      style={{ display: "flex", flexDirection: "column", overflow: "hidden", minWidth: 0 }}
    >
      <div
        style={{
          padding: "14px 16px 12px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: 10,
          borderBottom: "1px solid #262626",
        }}
        aria-live="polite"
      >
        <div style={{ fontSize: 12.5, color: "#D6D6D6", minWidth: 0 }}>
          <span style={{ color: "#FFFFFF", fontWeight: 600 }}>{label}</span> · {ex.tab}
        </div>
        <span
          key={runId}
          className="w-rise"
          style={{ fontSize: 16, fontWeight: 500, color: "#FFFFFF", whiteSpace: "nowrap" }}
          data-testid="query-ms"
          title="Executed live in Relate WASM in this browser tab"
        >
          {result && !result.error ? fmtMs(result.ms) : "—"}
        </span>
      </div>

      <div style={{ padding: "12px 16px 14px" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            gap: 8,
            fontSize: 11.5,
            color: "#D0D0D0",
            marginBottom: 8,
          }}
        >
          <span
            style={{
              fontStretch: "68%",
              textTransform: "uppercase",
              letterSpacing: "0.07em",
              fontWeight: 500,
            }}
          >
            {result?.param ?? "Live result"}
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
          <div ref={body} style={{ maxHeight: open ? 150 : 240, overflow: "auto" }}>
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
                        color: "#C8C8C8",
                        padding: "3px 8px 5px 8px",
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
                    aria-current={i === cursor ? "true" : undefined}
                    style={{
                      animationDelay: `${Math.min(i, 20) * 0.04}s`,
                      background:
                        (result.meta[i]?.t_ms ?? Infinity) <= playT
                          ? "rgb(147 168 255 / 0.16)"
                          : "transparent",
                      boxShadow: i === cursor ? "inset 3px 0 0 var(--w-blue-pale)" : "none",
                      transition: "background .25s",
                    }}
                    onPointerEnter={() => onHoverEntity?.(result.meta[i]?.entity ?? null)}
                    onPointerLeave={() => onHoverEntity?.(null)}
                    onClick={() => {
                      const m = result.meta[i];
                      if (m && Number.isFinite(m.t_ms)) onSeek?.(m.t_ms, m.entity);
                    }}
                    title="Jump to this moment on the plan"
                  >
                    {r.map((cell, j) => (
                      <td
                        key={j}
                        style={{
                          padding: j === 0 ? "4px 8px 4px 8px" : "4px 8px 4px 0",
                          color:
                            j === 0 && i === 0 && q !== "q2"
                              ? "#FF8A80"
                              : j === r.length - 1 && q !== "q2"
                                ? "#D6D6D6"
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
          <p style={{ margin: 0, fontSize: 13, color: "#D0D0D0" }}>No rows for this scenario.</p>
        )}
      </div>

      <div style={{ borderTop: "1px solid #262626" }}>
        <div
          style={{
            padding: "10px 16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            fontSize: 12.5,
          }}
        >
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="w-toggle"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              border: 0,
              padding: "2px 0",
              background: "transparent",
              color: "#ECECEC",
              fontSize: 12.5,
              textAlign: "left",
              minWidth: 0,
              flex: "1 1 auto",
            }}
          >
            <svg
              aria-hidden="true"
              width="10"
              height="10"
              viewBox="0 0 10 10"
              style={{
                flexShrink: 0,
                transform: open ? "rotate(90deg)" : "rotate(0deg)",
                transition: "transform .2s ease",
              }}
            >
              <path
                d="M3 1.5 L7.5 5 L3 8.5"
                fill="none"
                stroke="#ECECEC"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span style={{ fontWeight: 600, color: "#FFFFFF" }}>Cypher 25</span>
            <span
              className="w-code"
              style={{
                fontSize: 11.5,
                color: "#C8C8C8",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {shortFile}
            </span>
          </button>
          {open ? (
            <button
              type="button"
              onClick={() => setFull((f) => !f)}
              style={{
                border: 0,
                background: "transparent",
                color: "var(--w-blue-pale)",
                fontSize: 12,
                padding: 0,
                textDecoration: "underline",
                textUnderlineOffset: 3,
                whiteSpace: "nowrap",
              }}
            >
              {full ? "Excerpt" : "Full file"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setOpen(true)}
              style={{
                border: 0,
                background: "transparent",
                color: "var(--w-blue-pale)",
                fontSize: 12,
                padding: 0,
                whiteSpace: "nowrap",
              }}
            >
              View
            </button>
          )}
        </div>
        {open &&
          (full ? (
            <pre
              className="w-code"
              style={{
                margin: 0,
                padding: "4px 16px 14px",
                fontSize: 11.5,
                lineHeight: "18px",
                color: "#ECECEC",
                overflow: "auto",
                maxHeight: 320,
              }}
            >
              {CANONICAL[q]}
            </pre>
          ) : (
            <div
              key={q}
              className="w-code"
              style={{
                padding: "2px 0 14px",
                fontSize: 11,
                lineHeight: "18.5px",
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
                      padding: "0 14px",
                      animationDelay: `${i * 0.03}s`,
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
                          fontSize: 12,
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
          ))}
      </div>
    </div>
  );
}
