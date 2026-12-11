import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Analysis } from "../domain/analysis";
import type { Scenario } from "../domain/oracle";
import type { LoadedCartridge } from "../db/wasmClient";
import { fmtBytes, fmtMs, mmss } from "../lib/time";
import { CypherConsole, type Answer } from "./CypherConsole";
import type { ConsoleQuery } from "./excerpts";
import { OrPlan, PlanKey, type Mark } from "./OrPlan";
import { EMPTY, RISK_STEP_MS, defaultWhatIf, hasWhatIf, useRisk, whatIf, whatIfId } from "./story";
import { activeAt, buildTimeModel, lastAtOrBefore } from "./timeModel";
import { usePlayhead, type Segment } from "./usePlayhead";
import { Timeline } from "./Timeline";
import { deriveIncident, type IncidentView } from "./model";

export interface CaseRef {
  id: string;
  label: string;
}

interface Props {
  cartridge: LoadedCartridge;
  analysis: Analysis;
  scenarioAnalysis: Analysis | null;
  scenario: Scenario;
  setScenario: (sc: Scenario) => void;
  /** Sheet is on screen (keyboard shortcuts only then). */
  active: boolean;
  cases: CaseRef[];
  onCase: (id: string) => void;
  loadingCase: string | null;
}

type Step = 0 | 1 | 2;
const STEP_QUERY: Record<Step, ConsoleQuery> = { 0: "q1", 1: "q4", 2: "q3" };
const STEPS = ["What the cameras saw", "Move the contact", "Ask the graph"] as const;

function verdict(v: IncidentView, endMs: number): string {
  if (v.downstream.length === 0) {
    return v.nextTouch
      ? `Contained: the next contact with ${v.target} (${v.nextTouch.other}, ${mmss(v.nextTouch.t_ms)}) reaches no sterile entity.`
      : `Contained: nobody touches ${v.target} again before ${mmss(endMs)}.`;
  }
  const first = v.downstream.filter((d) => d.hop === 1);
  const lastFirst = first.at(-1);
  const lead = lastFirst
    ? `Within ${Math.round((lastFirst.t_ms - v.t_ms) / 1000)} s, ${first.map((d) => d.entity).join(" and ")} touch ${v.target}. `
    : "";
  return `${lead}${v.downstream.length} entities contaminated over ${v.hops} hops.`;
}

function CompressionFigure({ cartridge }: { cartridge: LoadedCartridge }) {
  const video = cartridge.manifest.video?.bytes ?? null;
  const rl = cartridge.manifest.artifacts.rl_bytes;
  if (!video || !rl) return null;
  const big = 58;
  const small = Math.max(3, Math.round(big * Math.sqrt(rl / video)));
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 12, marginTop: 14 }}>
      <div
        aria-hidden="true"
        style={{
          width: big,
          height: big,
          flex: `0 0 ${big}px`,
          boxSizing: "border-box",
          border: "1.5px solid var(--w-ink)",
          background: "repeating-linear-gradient(45deg, #DCDCDC 0 1px, transparent 1px 6px)",
        }}
      />
      <svg
        aria-hidden="true"
        width="30"
        height="10"
        viewBox="0 0 30 10"
        style={{ marginBottom: 3 }}
      >
        <path d="M0 5 H26" stroke="#111111" strokeWidth="1.2" strokeDasharray="3 3" />
        <path d="M24 1 L30 5 L24 9 Z" fill="#111111" />
      </svg>
      <div
        aria-hidden="true"
        className="w-shrink"
        style={{
          width: small,
          height: small,
          flex: `0 0 ${small}px`,
          background: "var(--w-ink)",
          boxShadow: "0 3px 8px -2px rgb(17 17 17 / 0.35)",
        }}
      />
      <div style={{ fontSize: 13, lineHeight: 1.35 }}>
        <b style={{ fontWeight: 600 }}>{fmtBytes(video)}</b> of video
        <br />
        <b style={{ fontWeight: 600 }}>{fmtBytes(rl)}</b> of graph, areas to scale
      </div>
    </div>
  );
}

/** The three glyphs of the mark (circle, square, diamond) number the steps. */
function StepGlyph({ i, on, done }: { i: Step; on: boolean; done: boolean }) {
  const fill = on
    ? i === 1
      ? "#C81E1E"
      : i === 2
        ? "#1F45E0"
        : "#111111"
    : done
      ? "#111111"
      : "#FFFFFF";
  const stroke = on && i === 1 ? "#C81E1E" : on && i === 2 ? "#1F45E0" : "#111111";
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="-9 -9 18 18"
      style={{ flex: "0 0 18px" }}
    >
      {i === 0 && <circle r="6.5" fill={fill} stroke={stroke} strokeWidth="1.6" />}
      {i === 1 && (
        <rect x="-6" y="-6" width="12" height="12" fill={fill} stroke={stroke} strokeWidth="1.6" />
      )}
      {i === 2 && (
        <path d="M0 -8 L8 0 L0 8 L-8 0 Z" fill={fill} stroke={stroke} strokeWidth="1.6" />
      )}
    </svg>
  );
}

function NextButton({
  children,
  onClick,
  testId,
}: {
  children: ReactNode;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      style={{
        marginTop: 14,
        minHeight: 42,
        border: 0,
        borderRadius: 10,
        padding: "0 16px",
        background: "var(--w-ink)",
        color: "#FFFFFF",
        fontSize: 14,
        fontWeight: 600,
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.15), 0 8px 18px -10px rgb(17 17 17 / 0.8)",
      }}
    >
      {children}
      <span aria-hidden="true">→</span>
    </button>
  );
}

const BIG = {
  fontSize: 46,
  lineHeight: 1,
  fontWeight: 300,
  fontStretch: "85%",
  letterSpacing: "-0.02em",
} as const;

export function DebuggerSheet({
  cartridge,
  analysis,
  scenarioAnalysis,
  scenario,
  setScenario,
  active: sheetActive,
  cases,
  onCase,
  loadingCase,
}: Props) {
  const { seed } = cartridge;
  const dur = seed.cartridge.duration_ms;
  const minutes = Math.round(dur / 60_000);
  const canShift = hasWhatIf(cartridge);
  const [step, setStep] = useState<Step>(0);
  const [whatT, setWhatT] = useState<number | null>(null);
  const [moved, setMoved] = useState(false);
  const [query, setQuery] = useState<ConsoleQuery>("q1");
  const [runSignal, setRunSignal] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const risk = useRisk(cartridge, step >= 1 && canShift);

  const vid = whatIfId(cartridge.id);
  const shifted = Boolean(scenario.virtual_breaches?.some((b) => b.event_id === vid));
  const view = scenarioAnalysis ?? analysis;
  const recorded = analysis.breaches.at(-1);
  const breachId = shifted ? vid : recorded?.event_id;
  const incident = breachId ? deriveIncident(seed, view, breachId) : null;
  const model = useMemo(() => buildTimeModel(seed, view, scenario), [seed, view, scenario]);
  const ph = usePlayhead(dur, 0);
  const { run, t, playing, play, pause, seek } = ph;

  // Flash window follows the playhead's speed so a contact stays visible ~0.6 s.
  const vel = useRef({ t: 0, at: 0, v: 0 });
  const now = performance.now();
  const dt = now - vel.current.at;
  if (dt > 0 && dt < 200) {
    const inst = Math.abs(t - vel.current.t) / dt;
    vel.current.v = vel.current.v * 0.8 + inst * 0.2;
  } else if (!playing) vel.current.v = 0;
  vel.current.t = t;
  vel.current.at = now;
  const flashWindow = Math.min(150_000, Math.max(25_000, vel.current.v * 600));

  // Step 1 on load: play the recording to its last breach (or to the end).
  const playRecording = useRef(() => {});
  playRecording.current = () => {
    const first = analysis.breaches[0]?.t_ms;
    const last = recorded?.t_ms;
    let segs: Segment[];
    if (last === undefined) segs = [{ to: dur, ms: 6500 }];
    else if (first !== undefined && first < last)
      segs = [
        { to: first, ms: 1300 },
        { to: first, ms: 600 },
        { to: last, ms: 3800 },
      ];
    else segs = [{ to: last, ms: 4200 }];
    run(0, segs);
  };
  useEffect(() => {
    playRecording.current();
  }, []);

  // Scenario follows the step: recorded for step 1, the simulated contact after.
  const simT = scenario.virtual_breaches?.find((b) => b.event_id === vid)?.t_ms ?? null;
  useEffect(() => {
    if (step === 0 && simT !== null) setScenario(EMPTY);
    else if (step >= 1 && whatT !== null && simT !== whatT)
      setScenario(whatIf(cartridge.id, whatT));
  }, [step, whatT, simT, cartridge.id, setScenario]);

  // Step 2: once the risk profile is in, drop the contact at its default moment.
  useEffect(() => {
    if (step >= 1 && whatT === null) {
      const d = defaultWhatIf(cartridge, risk);
      if (d !== null && risk.done) setWhatT(d);
    }
  }, [step, whatT, risk, cartridge]);

  // Each new simulated moment: replay the spread one contamination at a time.
  const replayed = useRef<string>("");
  useEffect(() => {
    if (!shifted || !incident || whatT === null || step !== 1) return;
    const key = `${whatT}|${incident.downstream.length}`;
    if (replayed.current === key || incident.t_ms !== whatT) return;
    replayed.current = key;
    const times = [...new Set(incident.downstream.map((d) => d.t_ms))].sort((a, b) => a - b);
    run(Math.max(0, whatT - 60_000), [
      { to: whatT + 1000, ms: 900 },
      { to: whatT + 1000, ms: 400 },
      ...times.map((v) => ({ to: v + 1500, ms: 650 })),
    ]);
  }, [shifted, incident, whatT, step, run]);

  const goStep = (s: Step): void => {
    setStep(s);
    setQuery(STEP_QUERY[s]);
    setAnswer(null);
    setFocus(null);
    if (s === 0) {
      replayed.current = "";
      playRecording.current();
    }
    if (s === 1) replayed.current = "";
    if (s === 2) setRunSignal((n) => n + 1);
  };

  // A Run pins its answers on the plan: one pin per entity, at its first time.
  const marks = useMemo(() => {
    const m = new Map<string, Mark>();
    if (!answer) return m;
    const order = answer.meta
      .flatMap((x) =>
        x?.entity && Number.isFinite(x.t_ms) ? [x as { entity: string; t_ms: number }] : [],
      )
      .sort((a, b) => a.t_ms - b.t_ms);
    for (const x of order) if (!m.has(x.entity)) m.set(x.entity, { n: m.size + 1, t_ms: x.t_ms });
    return m;
  }, [answer]);
  const answerTimes = useMemo(() => [...marks.values()].map((m) => m.t_ms), [marks]);

  const onResult = (a: Answer, manual: boolean): void => {
    setAnswer(manual ? a : null);
  };
  // Replay the pins in time order when a new answer arrives.
  useEffect(() => {
    const first = answerTimes[0];
    if (first === undefined) return;
    const rest = answerTimes.slice(1);
    run(Math.max(0, first - 40_000), [
      { to: first, ms: 700 },
      ...rest.map((v) => ({ to: v, ms: Math.max(300, 2400 / answerTimes.length) })),
      { to: (answerTimes.at(-1) ?? first) + 2000, ms: 500 },
    ]);
  }, [answerTimes, run]);

  let cursor = -1;
  if (answer) {
    let best = -Infinity;
    answer.meta.forEach((m, i) => {
      if (m && m.t_ms <= t && m.t_ms >= best) {
        best = m.t_ms;
        cursor = i;
      }
    });
  }

  // Keyboard: space plays, arrows step through events, Esc releases focus.
  useEffect(() => {
    if (!sheetActive) return;
    const onKey = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === " " && tag !== "BUTTON") {
        e.preventDefault();
        if (playing) pause();
        else play();
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        const evs = model.events;
        const i = lastAtOrBefore(evs, t, (x) => x.t_ms);
        const next =
          e.key === "ArrowRight"
            ? evs.find((x) => x.t_ms > t)
            : evs[t === evs[i]?.t_ms ? i - 1 : i];
        if (next) seek(next.t_ms);
      } else if (e.key === "Escape") setFocus(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheetActive, playing, play, pause, seek, t, model]);

  const nowActive = activeAt(model, t);
  const reached = incident ? incident.downstream.filter((d) => d.t_ms <= t).length : 0;
  const lastEv = model.events[lastAtOrBefore(model.events, t, (x) => x.t_ms)];
  const phase = model.phases[lastAtOrBefore(model.phases, t, (x) => x.t_ms)];
  const riskMax = Math.max(0, ...risk.points.map((p) => p.n));
  const pinned = [...marks].filter(([, m]) => m.t_ms <= t);

  const stepBody: Record<Step, ReactNode> = {
    0:
      recorded && incident && !shifted ? (
        <div data-testid="headline">
          <button
            type="button"
            onClick={() => seek(recorded.t_ms)}
            className="w-lbl"
            style={{ border: 0, padding: 0, background: "transparent", color: "var(--w-red)" }}
          >
            Breach {analysis.breaches.length} of {analysis.breaches.length} · {recorded.event_id} ↦
          </button>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginTop: 4 }}>
            <span style={{ ...BIG, color: "var(--w-red)" }}>{mmss(recorded.t_ms)}</span>
            <span style={{ fontSize: 13 }}>
              camera {incident.camera} · confidence {incident.confidence?.toFixed(2)}
            </span>
          </div>
          <p style={{ margin: "8px 0 0", fontSize: 15, fontWeight: 500 }}>
            The non-sterile {incident.source} touches the draped {incident.target}.
          </p>
          <p style={{ margin: "4px 0 0", fontSize: 14 }}>{verdict(incident, dur)}</p>
        </div>
      ) : (
        <div data-testid="headline">
          <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <span style={BIG}>0</span>
            <span style={{ fontSize: 15, fontWeight: 500 }}>breaches in {minutes} minutes</span>
          </div>
          <p style={{ margin: "8px 0 0", fontSize: 14 }}>
            No non-sterile entity touches a sterile one in this recording. The graph still holds
            every contact, so it can test one that did not happen.
          </p>
        </div>
      ),
    1: (
      <div data-testid={shifted ? "headline" : undefined}>
        <p style={{ margin: 0, fontSize: 14 }}>
          Witness replays the same contact, <b>circulator → mako_robot</b>, at every{" "}
          {RISK_STEP_MS / 1000} s of the video and measures how far it spreads.
        </p>
        <div style={{ marginTop: 8, fontSize: 13, fontWeight: 500 }} aria-live="polite">
          <span
            style={{ color: risk.done ? "var(--w-ink)" : "var(--w-blue)" }}
            className={risk.done ? undefined : "w-blink"}
          >
            {risk.points.length}/{risk.total} what-ifs
          </span>{" "}
          · {fmtMs(risk.ms)} in Relate WASM{risk.done ? ` · worst: ${riskMax} entities` : ""}
        </div>
        {shifted && incident && whatT !== null ? (
          <>
            <div className="w-lbl" style={{ color: "var(--w-red)", marginTop: 14 }}>
              Simulated · {incident.event_id}
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginTop: 4 }}>
              <span key={whatT} className="w-rise" style={{ ...BIG, color: "var(--w-red)" }}>
                {mmss(whatT)}
              </span>
              <span style={{ fontSize: 13 }}>
                {recorded ? `instead of ${mmss(recorded.t_ms)}` : "hypothetical contact"}
              </span>
            </div>
            <p style={{ margin: "8px 0 0", fontSize: 14 }}>{verdict(incident, dur)}</p>
            <div style={{ display: "flex", gap: 22, marginTop: 12 }} data-testid="live-stats">
              {(
                [
                  ["Contaminated now", String(nowActive.size)],
                  ["Reached", `${reached}/${incident.downstream.length}`],
                  ["Critical", String(incident.criticalTargets.length)],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <div className="w-lbl">{k}</div>
                  <div style={{ fontSize: 26, fontWeight: 400, fontStretch: "85%" }}>{v}</div>
                </div>
              ))}
            </div>
            <p style={{ margin: "12px 0 0", fontSize: 14, fontWeight: 600, color: "var(--w-red)" }}>
              Drag the red diamond on the timeline to try another moment.
            </p>
          </>
        ) : null}
      </div>
    ),
    2: (
      <div>
        <p style={{ margin: 0, fontSize: 14 }}>
          Q3 lists every critical target that a contaminated entity touched afterwards. Each answer
          is pinned on the plan, in blue, when it happens.
        </p>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginTop: 10 }}>
          <span style={{ ...BIG, color: "var(--w-blue)" }} data-testid="answer-count">
            {pinned.length}
          </span>
          <span style={{ fontSize: 15, fontWeight: 500 }}>
            critical {pinned.length === 1 ? "target" : "targets"} to re-sterilise
            {answer ? ` · query ${fmtMs(answer.ms)}` : ""}
          </span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
          {pinned.map(([id, m]) => (
            <button
              key={id}
              type="button"
              className="w-rise"
              onClick={() => {
                seek(m.t_ms);
                setFocus(id);
              }}
              onPointerEnter={() => setHint(id)}
              onPointerLeave={() => setHint(null)}
              style={{
                border: "1.5px solid var(--w-blue)",
                borderRadius: 999,
                background: focus === id ? "var(--w-blue)" : "#FFFFFF",
                color: focus === id ? "#FFFFFF" : "var(--w-blue)",
                padding: "3px 10px",
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              {m.n} · {id} · {mmss(m.t_ms)}
            </button>
          ))}
        </div>
      </div>
    ),
  };

  const next: Record<Step, ReactNode> = {
    0: canShift ? (
      <NextButton onClick={() => goStep(1)} testId="next-step">
        {recorded ? "Move the contact earlier" : "Test one contact"}
      </NextButton>
    ) : null,
    1:
      shifted && whatT !== null ? (
        <NextButton onClick={() => goStep(2)} testId="next-step">
          Which items must be replaced?
        </NextButton>
      ) : null,
    2: (
      <NextButton onClick={() => goStep(0)} testId="next-step">
        Start over
      </NextButton>
    ),
  };

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 28, minHeight: "100%" }}>
      <div style={{ flex: "1 1 320px", maxWidth: 350, display: "flex", flexDirection: "column" }}>
        <div
          role="group"
          aria-label="Surgery"
          style={{ display: "flex", gap: 6, alignItems: "center" }}
        >
          {cases.map((c) => {
            const on = c.id === cartridge.id;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                data-testid={`case-${c.id}`}
                onClick={() => !on && onCase(c.id)}
                className={loadingCase === c.id ? "w-blink" : undefined}
                style={{
                  border: on ? "1.5px solid var(--w-ink)" : "1.5px solid #D6D6D6",
                  borderRadius: 999,
                  background: on ? "var(--w-ink)" : "#FFFFFF",
                  color: on ? "#FFFFFF" : "var(--w-ink)",
                  padding: "3px 10px",
                  fontSize: 12.5,
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                }}
              >
                {c.label}
              </button>
            );
          })}
        </div>
        <h1
          style={{
            margin: "14px 0 0",
            fontSize: 27,
            lineHeight: 1.12,
            fontWeight: 500,
            letterSpacing: "-0.02em",
            textWrap: "balance",
          }}
        >
          Witness compiles hours of video into a causal graph you can query.
        </h1>
        {step === 0 ? (
          <div key="intro" className="w-rise">
            <p style={{ margin: "10px 0 0", fontSize: 14, textWrap: "pretty" }}>
              Case {cartridge.id}: {minutes} minutes of robotic knee surgery from two cameras,
              hydrated into Relate WASM in this tab from a{" "}
              {fmtBytes(cartridge.manifest.artifacts.seed_bytes)} seed in{" "}
              {Math.round(cartridge.timings.hydration.wallMs)} ms.
            </p>
            <CompressionFigure cartridge={cartridge} />
          </div>
        ) : (
          <p style={{ margin: "8px 0 0", fontSize: 13.5 }}>
            Case {cartridge.id} · {minutes} min · {seed.contacts.length} contacts · graph in Relate
            WASM, in this tab.
          </p>
        )}

        <ol style={{ listStyle: "none", margin: "18px 0 0", padding: 0, position: "relative" }}>
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              left: 8.5,
              top: 18,
              bottom: 18,
              width: 1,
              background: "var(--w-ink)",
            }}
          />
          {([0, 1, 2] as const).map((i) => {
            const on = step === i;
            const locked = i > 0 && !canShift;
            return (
              <li key={i} style={{ position: "relative", padding: "6px 0" }}>
                <button
                  type="button"
                  disabled={locked}
                  aria-current={on ? "step" : undefined}
                  data-testid={`step-${i + 1}`}
                  onClick={() => !on && goStep(i)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    border: 0,
                    padding: "4px 0",
                    background: "#FFFFFF",
                    fontSize: on ? 16 : 14.5,
                    fontWeight: on ? 700 : 500,
                    textAlign: "left",
                    transition: "font-size .25s",
                  }}
                >
                  <StepGlyph i={i} on={on} done={step > i} />
                  <span style={{ fontStretch: "68%", fontWeight: 500, fontSize: 13 }}>
                    0{i + 1}
                  </span>
                  {STEPS[i]}
                </button>
                {on && (
                  <div
                    key={`${i}-${cartridge.id}`}
                    className="w-rise"
                    style={{ padding: "6px 0 6px 30px" }}
                  >
                    {stepBody[i]}
                    {next[i]}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      <div
        className="w-plate"
        style={{
          flex: "999 1 520px",
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: "4px 16px",
            padding: "12px 18px 0",
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 600 }}>
            Operating room{" "}
            <span style={{ fontWeight: 400 }}>
              · {seed.entities.length} entities · {seed.contacts.length} contacts · hover or click a
              node
            </span>
          </span>
          {answer && marks.size > 0 && (
            <span
              className="w-rise"
              style={{ fontSize: 13, fontWeight: 600, color: "var(--w-blue)" }}
            >
              {query.toUpperCase()} answer: {pinned.length}/{marks.size} pinned
            </span>
          )}
        </div>
        <div
          style={{ padding: "6px 18px 0", minHeight: 40 }}
          aria-live="off"
          data-testid="event-caption"
        >
          {lastEv ? (
            <div style={{ display: "flex", gap: 10, fontSize: 13.5, alignItems: "baseline" }}>
              <span
                style={{
                  fontWeight: 700,
                  color: lastEv.id === breachId ? "var(--w-red)" : "var(--w-ink)",
                  whiteSpace: "nowrap",
                }}
              >
                {mmss(lastEv.t_ms)} · cam {lastEv.camera} ·{" "}
                {lastEv.type.toLowerCase().replace("_", " ")}
              </span>
              <span
                style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                title={lastEv.description}
              >
                {lastEv.description}
              </span>
            </div>
          ) : (
            <span style={{ fontSize: 13.5 }}>Start of recording</span>
          )}
          {phase && (
            <div
              style={{
                fontSize: 12,
                fontStyle: "italic",
                marginTop: 2,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              Phase, as the video model captioned it: “{phase.description}”
            </div>
          )}
        </div>
        <div
          className="w-dots"
          style={{ flex: "1 1 auto", minHeight: 260, margin: "6px 14px 0", position: "relative" }}
        >
          <OrPlan
            seed={seed}
            model={model}
            t={t}
            window={flashWindow}
            marks={marks}
            focus={focus}
            onFocus={setFocus}
            hint={hint}
          />
        </div>
        <div style={{ padding: "8px 18px 0" }}>
          <PlanKey />
        </div>
        <div style={{ padding: "12px 18px 14px" }}>
          <Timeline
            model={model}
            t={t}
            focus={focus}
            playing={playing}
            speed={ph.speed}
            onSeek={seek}
            onPlay={play}
            onPause={pause}
            onSpeed={ph.setSpeed}
            risk={
              step >= 1 && canShift
                ? { points: risk.points, step: RISK_STEP_MS, done: risk.done }
                : null
            }
            whatIf={
              step === 1 && whatT !== null
                ? {
                    t_ms: whatT,
                    invite: !moved,
                    onDrop: (v) => {
                      setMoved(true);
                      setWhatT(v);
                    },
                  }
                : null
            }
            answers={answerTimes}
          />
        </div>
      </div>

      <div style={{ flex: "1 1 380px", maxWidth: 430, minWidth: 0, display: "flex" }}>
        <div style={{ flex: "1 1 auto", display: "flex", flexDirection: "column", minWidth: 0 }}>
          <CypherConsole
            cartridge={cartridge}
            scenario={scenario}
            query={query}
            onQuery={(q) => {
              setQuery(q);
              setAnswer(null);
            }}
            runSignal={runSignal}
            onResult={onResult}
            cursor={cursor}
            drawn={answer !== null}
            onHoverEntity={setHint}
            onSeek={(v, entity) => {
              seek(v);
              if (entity) setFocus(entity);
            }}
          />
        </div>
      </div>
    </div>
  );
}
