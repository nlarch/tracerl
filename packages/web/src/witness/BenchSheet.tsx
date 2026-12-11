/**
 * Benchmark sheet: what Witness does better, from the measured results only.
 * Every figure is read from bench.json (bench/results/summary.md) or
 * bench-questions.json; ratios are computed here, never typed in.
 */
import { useEffect, useRef, useState } from "react";
import type { BenchFile } from "../domain/schema";
import { fmtMs } from "../lib/time";
import { parseBench, type BenchRow } from "./model";
import { QuestionGrid, useBenchQuestions } from "./QuestionGrid";

const nf = new Intl.NumberFormat("en-US");
const isOurs = (r: BenchRow): boolean => /relate/i.test(r.runner);
const SHORT: Record<string, string> = {
  video_llm: "a VLM watching the video",
  frame_rag: "frame RAG",
};
const short = (r: BenchRow): string => SHORT[r.runner] ?? r.name;

function useCountUp(target: number, active: boolean, ms = 1300): number {
  const [v, setV] = useState(0);
  const done = useRef(false);
  useEffect(() => {
    if (!active || done.current) return;
    done.current = true;
    const t0 = performance.now();
    let raf = 0;
    const tick = (): void => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      setV(target * (1 - (1 - k) ** 3));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, target, ms]);
  return v;
}

function Hero({
  value,
  format,
  label,
  vs,
  active,
  delay,
}: {
  value: number;
  format: (v: number) => string;
  label: string;
  vs: string;
  active: boolean;
  delay: number;
}) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (!active) return;
    const id = window.setTimeout(() => setGo(true), delay);
    return () => window.clearTimeout(id);
  }, [active, delay]);
  const v = useCountUp(value, go);
  return (
    <div
      style={{
        flex: "1 1 180px",
        minWidth: 0,
        padding: "4px 0 4px 18px",
        borderLeft: "2px solid var(--w-blue)",
      }}
    >
      <div
        style={{
          fontSize: 50,
          lineHeight: 1,
          fontWeight: 300,
          fontStretch: "85%",
          letterSpacing: "-0.03em",
          color: "var(--w-blue)",
        }}
      >
        {format(go ? v : 0)}
      </div>
      <div style={{ marginTop: 8, fontSize: 15, fontWeight: 600 }}>{label}</div>
      <div style={{ marginTop: 2, fontSize: 13.5 }}>{vs}</div>
    </div>
  );
}

/** Median time to answer, replayed at real speed: the lanes fill in wall-clock time. */
function Race({ rows, active }: { rows: BenchRow[]; active: boolean }) {
  const order = [...rows].sort((a, b) => a.p50 - b.p50);
  const max = Math.max(...order.map((r) => r.p50));
  const [e, setE] = useState(0);
  const [round, setRound] = useState(0);
  const started = useRef(-1);
  useEffect(() => {
    if (!active || started.current === round) return;
    started.current = round;
    const t0 = performance.now();
    let raf = 0;
    const tick = (): void => {
      const v = performance.now() - t0;
      setE(Math.min(v, max));
      if (v < max) raf = requestAnimationFrame(tick);
    };
    setE(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, round, max]);

  return (
    <div
      className="w-plate"
      style={{ padding: "20px 22px 22px", display: "flex", flexDirection: "column", gap: 14 }}
      data-testid="race"
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: 12,
        }}
      >
        <span className="w-lbl">One question, replayed in real time</span>
        <span style={{ fontSize: 22, fontWeight: 500, fontStretch: "85%" }}>
          {(e / 1000).toFixed(2)} s
        </span>
      </div>
      {order.map((r) => {
        const ours = isOurs(r);
        const done = e >= r.p50;
        const col = ours ? "var(--w-blue)" : "var(--w-ink)";
        return (
          <div key={r.runner}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 10,
                fontSize: 14,
                marginBottom: 5,
              }}
            >
              <span
                style={{ fontWeight: ours ? 700 : 500, color: ours ? "var(--w-blue)" : undefined }}
              >
                {r.name}
              </span>
              <span style={{ fontWeight: 600, color: done ? col : "var(--w-ink)" }}>
                {done ? `answered in ${fmtMs(r.p50)}` : "reading the video…"}
              </span>
            </div>
            <div
              style={{ position: "relative", height: 10, borderRadius: 5, background: "#EFEFEF" }}
            >
              <div
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: `${Math.max(ours ? 1.2 : 0, (Math.min(e, r.p50) / max) * 100)}%`,
                  borderRadius: 5,
                  background: col,
                  boxShadow: done ? "none" : "0 0 0 3px rgb(17 17 17 / 0.06)",
                }}
              />
              {done && (
                <span
                  className="w-node"
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    left: `calc(${Math.max(ours ? 1.2 : 0, (r.p50 / max) * 100)}% - 7px)`,
                    top: -2,
                    width: 14,
                    height: 14,
                    background: col,
                    transform: "rotate(45deg)",
                    boxShadow: "0 0 0 3px #FFFFFF",
                  }}
                />
              )}
            </div>
          </div>
        );
      })}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          fontSize: 12.5,
        }}
      >
        <span>Median (p50) latency per question, bench/results/summary.md.</span>
        <button
          type="button"
          onClick={() => setRound((n) => n + 1)}
          disabled={e < max}
          style={{
            border: "1.5px solid var(--w-ink)",
            borderRadius: 999,
            background: "#FFFFFF",
            padding: "3px 12px",
            fontSize: 12.5,
            fontWeight: 600,
            opacity: e < max ? 0.4 : 1,
          }}
        >
          Replay
        </button>
      </div>
    </div>
  );
}

export function BenchSheet({ bench, active }: { bench: BenchFile | null; active: boolean }) {
  const perQuestion = useBenchQuestions();
  const table = bench?.tables[0];
  const rows = table ? parseBench(table) : [];
  const ours = rows.find(isOurs);
  const others = rows.filter((r) => !isOurs(r));
  const slowest = [...others].sort((a, b) => b.p50 - a.p50)[0];
  const q = ours?.questions ?? 0;
  const correct = (r: BenchRow): number => Math.round((r.accuracy / 100) * r.questions);
  const invented = (r: BenchRow): number => Math.round((r.hallucination / 100) * r.questions);
  const bestOther = Math.max(0, ...others.map(correct));

  if (!ours || !slowest || q === 0) {
    return <p>No benchmark results ship with this build.</p>;
  }
  const ratio = slowest.p50 / ours.p50;

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "28px 40px" }}>
      <div style={{ flex: "1 1 300px", maxWidth: 340 }}>
        <div className="w-lbl">02 · Benchmark · case 038</div>
        <h2
          style={{
            margin: "12px 0 0",
            fontSize: 31,
            lineHeight: 1.12,
            fontWeight: 500,
            letterSpacing: "-0.02em",
            textWrap: "balance",
          }}
        >
          {correct(ours) === q
            ? `Witness answers all ${q} questions. The best video baseline gets ${bestOther}.`
            : `Witness answers ${correct(ours)} of ${q} questions. The best video baseline gets ${bestOther}.`}
        </h2>
        <p style={{ margin: "14px 0 0", fontSize: 14.5 }}>
          Same {q} questions about who touched what, and when. An answer counts when its time is
          within 15 s of the reference. The baselines send the video to a vision model for every
          question. Witness compiles the video once, then answers with a Cypher 25 query.
        </p>
        <p style={{ margin: "14px 0 0", fontSize: 13 }}>
          Source: {table?.source}, scored by bench/src/scoring.ts.
        </p>
      </div>
      <div
        style={{
          flex: "999 1 640px",
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          gap: 24,
        }}
      >
        <div
          style={{ display: "flex", flexWrap: "wrap", gap: "18px 20px" }}
          data-testid="bench-heroes"
        >
          <Hero
            value={correct(ours)}
            format={(v) => `${Math.round(v)}/${q}`}
            label="correct answers"
            vs={others.map((r) => `${r.name}: ${correct(r)}/${q}`).join(" · ")}
            active={active}
            delay={150}
          />
          <Hero
            value={ratio}
            format={(v) => `${nf.format(Math.round(v))}×`}
            label="faster per question"
            vs={`${fmtMs(ours.p50)} against ${fmtMs(slowest.p50)} for ${short(slowest)}`}
            active={active}
            delay={300}
          />
          <Hero
            value={ours.tokens}
            format={(v) => nf.format(Math.round(v))}
            label="model tokens to answer"
            vs={`against ${nf.format(slowest.tokens)} for ${short(slowest)}`}
            active={active}
            delay={450}
          />
          <Hero
            value={invented(ours)}
            format={(v) => String(Math.round(v))}
            label="invented entities"
            vs={`against ${invented(slowest)} of ${q} answers for ${short(slowest)}`}
            active={active}
            delay={600}
          />
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
          {perQuestion && (
            <div style={{ flex: "2 1 520px", minWidth: 0 }}>
              <QuestionGrid data={perQuestion} active={active} />
            </div>
          )}
          <div style={{ flex: "1 1 300px", minWidth: 0 }}>
            <Race rows={rows} active={active} />
          </div>
        </div>
      </div>
    </div>
  );
}
