/**
 * The 12 benchmark questions as a grid: one column per question, one row per
 * method. Hover or click a column to read the question and the three answers.
 * Scores come from bench-questions.json (bench harness scorer, build time).
 */
import { useEffect, useState } from "react";
import { fetchJson } from "../db/wasmClient";
import { BenchQuestions } from "../domain/schema";
import { fmtMs } from "../lib/time";

const NAMES: Record<string, string> = {
  video_llm: "Whole video to a VLM",
  frame_rag: "Frame RAG",
  relate_template: "Witness, Cypher 25",
};
const ORDER = ["video_llm", "frame_rag", "relate_template"];
const CATEGORY: Record<string, string> = {
  Q0: "Breach detection",
  Q1: "Propagation over time",
  Q2: "Hybrid search",
  Q3: "Temporal negation",
  Q4: "What-if",
};
const catOf = (c: string): string => CATEGORY[c.slice(0, 2)] ?? c;

export function useBenchQuestions(): BenchQuestions | null {
  const [data, setData] = useState<BenchQuestions | null>(null);
  useEffect(() => {
    let live = true;
    fetchJson("bench-questions.json")
      .then((raw) => {
        if (live) setData(BenchQuestions.parse(raw));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return data;
}

export function QuestionGrid({ data, active }: { data: BenchQuestions; active: boolean }) {
  const [sel, setSel] = useState(4);
  const [touched, setTouched] = useState(false);
  const qs = data.questions;

  // Until the visitor touches the grid, walk through the questions on its own.
  useEffect(() => {
    if (!active || touched) return;
    const id = window.setInterval(() => setSel((s) => (s + 1) % qs.length), 4200);
    return () => window.clearInterval(id);
  }, [active, touched, qs.length]);

  const q = qs[sel];
  const pick = (i: number): void => {
    setTouched(true);
    setSel(i);
  };

  return (
    <div
      className="w-plate"
      style={{ padding: "20px 22px 22px", display: "flex", flexDirection: "column", gap: 14 }}
      data-testid="question-grid"
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          alignItems: "baseline",
        }}
      >
        <span className="w-lbl" style={{ color: "var(--w-ink)" }}>
          One column per question · hover to read the answers
        </span>
        <span style={{ fontSize: 12.5, color: "var(--w-4)" }}>
          ■ correct · □ wrong · <span style={{ color: "var(--w-red)" }}>●</span> cites an entity or
          time not in the video
        </span>
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `150px repeat(${qs.length}, minmax(22px, 1fr))`,
          alignItems: "center",
          rowGap: 8,
        }}
      >
        <span />
        {qs.map((x, i) => (
          <button
            key={x.id}
            type="button"
            onPointerEnter={() => pick(i)}
            onFocus={() => pick(i)}
            onClick={() => pick(i)}
            aria-pressed={sel === i}
            aria-label={`Question ${i + 1}: ${catOf(x.category)}`}
            style={{
              border: 0,
              background: "transparent",
              fontSize: 12.5,
              fontWeight: sel === i ? 700 : 400,
              color: sel === i ? "var(--w-ink)" : "var(--w-4)",
              padding: "2px 0",
            }}
          >
            {i + 1}
          </button>
        ))}
        {ORDER.map((runner, ri) => (
          <Row key={runner} runner={runner} ri={ri} qs={qs} sel={sel} onPick={pick} />
        ))}
      </div>

      {q && (
        <div
          key={q.id}
          className="w-rise"
          style={{ borderTop: "1px solid var(--w-line)", paddingTop: 14, minHeight: 210 }}
        >
          <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
            <span className="w-lbl" style={{ color: "var(--w-blue)" }}>
              Question {sel + 1} · {catOf(q.category)}
            </span>
          </div>
          <p
            style={{
              margin: "6px 0 10px",
              fontSize: 14.5,
              fontWeight: 500,
              display: "-webkit-box",
              WebkitLineClamp: 3,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
            title={q.prompt}
          >
            {q.prompt}
          </p>
          {ORDER.map((runner) => {
            const a = q.answers.find((x) => x.runner === runner);
            if (!a) return null;
            const ours = runner === "relate_template";
            return (
              <div
                key={runner}
                style={{
                  display: "grid",
                  gridTemplateColumns: "150px 1fr 70px",
                  gap: 12,
                  padding: "5px 0",
                  fontSize: 13.5,
                  alignItems: "baseline",
                }}
              >
                <span
                  style={{
                    fontWeight: ours ? 700 : 500,
                    color: ours ? "var(--w-blue)" : "var(--w-ink)",
                  }}
                >
                  {a.correct ? "✓" : "✗"} {NAMES[runner] ?? runner}
                </span>
                <span
                  style={{
                    color: a.hallucinated ? "var(--w-red)" : "var(--w-2)",
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden",
                  }}
                  title={a.answer}
                >
                  {a.answer}
                </span>
                <span style={{ textAlign: "right", color: "var(--w-3)", whiteSpace: "nowrap" }}>
                  {fmtMs(a.latency_ms)}
                </span>
              </div>
            );
          })}
        </div>
      )}
      <div style={{ fontSize: 12, color: "var(--w-4)" }}>Source: {data.source}.</div>
    </div>
  );
}

function Row({
  runner,
  ri,
  qs,
  sel,
  onPick,
}: {
  runner: string;
  ri: number;
  qs: BenchQuestions["questions"];
  sel: number;
  onPick: (i: number) => void;
}) {
  const ours = runner === "relate_template";
  const col = ours ? "var(--w-blue)" : "var(--w-ink)";
  const n = qs.filter((q) => q.answers.find((a) => a.runner === runner)?.correct).length;
  return (
    <>
      <span style={{ fontSize: 14, fontWeight: ours ? 700 : 400 }}>
        {NAMES[runner] ?? runner}{" "}
        <span style={{ color: "var(--w-4)", fontWeight: 400 }}>
          {n}/{qs.length}
        </span>
      </span>
      {qs.map((q, i) => {
        const a = q.answers.find((x) => x.runner === runner);
        const on = sel === i;
        return (
          <button
            key={q.id}
            type="button"
            tabIndex={-1}
            onPointerEnter={() => onPick(i)}
            onClick={() => onPick(i)}
            aria-label={`${NAMES[runner]}, question ${i + 1}: ${a?.correct ? "correct" : "wrong"}${a?.hallucinated ? ", cites something not in the video" : ""}`}
            style={{
              border: 0,
              background: "transparent",
              padding: 0,
              display: "grid",
              placeItems: "center",
              height: 30,
            }}
          >
            <span
              className="w-node"
              style={{
                position: "relative",
                width: 18,
                height: 18,
                boxSizing: "border-box",
                borderRadius: 4,
                border: `1.5px solid ${a?.correct ? col : "#CFCFCF"}`,
                background: a?.correct ? col : "#FFFFFF",
                boxShadow: on
                  ? "0 0 0 3px rgb(31 69 224 / 0.18), 0 6px 10px -4px rgb(17 17 17 / 0.4)"
                  : a?.correct
                    ? "0 2px 4px -1px rgb(17 17 17 / 0.3)"
                    : "none",
                transform: on ? "translateY(-2px) scale(1.12)" : "none",
                transition: "transform .2s, box-shadow .2s",
                animationDelay: `${0.15 + ri * 0.2 + i * 0.04}s`,
              }}
            >
              {a?.hallucinated && (
                <span
                  style={{
                    position: "absolute",
                    right: -4,
                    top: -4,
                    width: 7,
                    height: 7,
                    borderRadius: "50%",
                    background: "var(--w-red)",
                    border: "1.5px solid #FFFFFF",
                  }}
                />
              )}
            </span>
          </button>
        );
      })}
    </>
  );
}
