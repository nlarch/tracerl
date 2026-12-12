import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Analysis } from "../domain/analysis";
import type { Scenario } from "../domain/oracle";
import type { LoadedCartridge } from "../db/wasmClient";
import { fmtBytes, fmtMs, mmss } from "../lib/time";
import { CypherConsole, type Answer } from "./CypherConsole";
import type { ConsoleQuery } from "./excerpts";
import { OrPlan, PlanKey, type Mark } from "./OrPlan";
import { EMPTY, RISK_STEP_MS, defaultWhatIf, hasWhatIf, useRisk, whatIf, whatIfId } from "./story";
import { buildTimeModel, lastAtOrBefore } from "./timeModel";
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
      ? `Contained — next contact (${v.nextTouch.other}, ${mmss(v.nextTouch.t_ms)}) is non-sterile.`
      : `Contained — no further contact before ${mmss(endMs)}.`;
  }
  return `${v.downstream.length} entities contaminated over ${v.hops} hops.`;
}

function CompressionFigure({ cartridge }: { cartridge: LoadedCartridge }) {
  const video = cartridge.manifest.video?.bytes ?? null;
  const rl = cartridge.manifest.artifacts.rl_bytes;
  const wallMs = Math.round(cartridge.timings.hydration.wallMs);
  if (!video || !rl) {
    return (
      <div style={{ marginTop: 10, fontSize: 13 }}>
        {cartridge.seed.contacts.length} contacts · loaded in {wallMs} ms
      </div>
    );
  }
  const big = 22;
  const small = Math.max(4, Math.round(big * Math.sqrt(rl / video)));
  return (
    <div
      style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: 13 }}
      title={`${fmtBytes(video)} of video compiled into a ${fmtBytes(rl)} Relate graph (areas to scale), hydrated from a ${fmtBytes(cartridge.manifest.artifacts.seed_bytes)} seed in ${wallMs} ms.`}
    >
      <div style={{ display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
        <span
          aria-hidden="true"
          style={{
            display: "block",
            width: big,
            height: big,
            boxSizing: "border-box",
            border: "1.4px solid var(--w-ink)",
            background: "repeating-linear-gradient(45deg, #DCDCDC 0 1px, transparent 1px 5px)",
          }}
        />
        <svg aria-hidden="true" width="16" height="8" viewBox="0 0 16 8">
          <path d="M0 4 H12" stroke="#111111" strokeWidth="1.2" strokeDasharray="2 2" />
          <path d="M11 1 L16 4 L11 7 Z" fill="#111111" />
        </svg>
        <span
          aria-hidden="true"
          className="w-shrink"
          style={{
            display: "block",
            width: small,
            height: small,
            background: "var(--w-ink)",
          }}
        />
      </div>
      <span>
        <b style={{ fontWeight: 600 }}>{fmtBytes(video)}</b> →{" "}
        <b style={{ fontWeight: 600 }}>{fmtBytes(rl)}</b> · {wallMs} ms
      </span>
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
    if (last === undefined) segs = [{ to: dur, ms: 9000 }];
    else if (first !== undefined && first < last)
      segs = [
        { to: first, ms: 2400 },
        { to: first, ms: 1400 },
        { to: last, ms: 6500 },
      ];
    else segs = [{ to: last, ms: 7000 }];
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
      { to: whatT + 1000, ms: 1600 },
      { to: whatT + 1000, ms: 900 },
      ...times.map((v) => ({ to: v + 1500, ms: 1500 })),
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
  };

  // A Run pins its answers on the plan: one pin per entity, at its first time.
  const marks = useMemo(() => {
    const m = new Map<string, Mark>();
    if (!answer || step !== 2) return m;
    const order = answer.meta
      .flatMap((x) =>
        x?.entity && Number.isFinite(x.t_ms) ? [x as { entity: string; t_ms: number }] : [],
      )
      .sort((a, b) => a.t_ms - b.t_ms);
    for (const x of order) if (!m.has(x.entity)) m.set(x.entity, { n: m.size + 1, t_ms: x.t_ms });
    return m;
  }, [answer, step]);
  const answerTimes = useMemo(() => [...marks.values()].map((m) => m.t_ms), [marks]);

  const onResult = (a: Answer): void => {
    setAnswer(a);
  };
  // Replay the pins in time order when a new answer arrives.
  useEffect(() => {
    const first = answerTimes[0];
    if (first === undefined) return;
    const rest = answerTimes.slice(1);
    run(Math.max(0, first - 40_000), [
      { to: first, ms: 1400 },
      ...rest.map((v) => ({ to: v, ms: 1200 })),
      { to: (answerTimes.at(-1) ?? first) + 2000, ms: 800 },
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

  // Keyboard: 1/2/3 (QWERTY + AZERTY physical digits) switch steps, space plays, arrows step events, Esc releases focus.
  useEffect(() => {
    if (!sheetActive) return;
    const onKey = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === "1" || e.code === "Digit1" || e.code === "Numpad1") {
          e.preventDefault();
          if (step !== 0) goStep(0);
          return;
        }
        if ((e.key === "2" || e.code === "Digit2" || e.code === "Numpad2") && canShift) {
          e.preventDefault();
          if (step !== 1) goStep(1);
          return;
        }
        if ((e.key === "3" || e.code === "Digit3" || e.code === "Numpad3") && canShift) {
          e.preventDefault();
          if (step !== 2) goStep(2);
          return;
        }
      }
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
  }, [sheetActive, playing, play, pause, seek, t, model, step, canShift]);

  const reached = incident ? incident.downstream.filter((d) => d.t_ms <= t).length : 0;
  const lastEv = model.events[lastAtOrBefore(model.events, t, (x) => x.t_ms)];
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
            Breach {analysis.breaches.length}/{analysis.breaches.length} · {recorded.event_id} ↦
          </button>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginTop: 4 }}>
            <span style={{ ...BIG, color: "var(--w-red)" }}>{mmss(recorded.t_ms)}</span>
            <span style={{ fontSize: 12.5 }}>
              cam {incident.camera} · {incident.confidence?.toFixed(2)}
            </span>
          </div>
          <p style={{ margin: "8px 0 0", fontSize: 14.5, fontWeight: 500 }}>
            Non-sterile {incident.source} touches {incident.target}.
          </p>
          <p style={{ margin: "3px 0 0", fontSize: 13.5 }}>{verdict(incident, dur)}</p>
        </div>
      ) : (
        <div data-testid="headline">
          <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
            <span style={BIG}>0</span>
            <span style={{ fontSize: 14.5, fontWeight: 500 }}>breaches in {minutes} min</span>
          </div>
          <p style={{ margin: "6px 0 0", fontSize: 13.5 }}>
            No non-sterile contact with the sterile field. Try a hypothetical one next.
          </p>
        </div>
      ),
    1: (
      <div data-testid={shifted ? "headline" : undefined}>
        {shifted && incident && whatT !== null ? (
          <>
            <div className="w-lbl" style={{ color: "var(--w-red)" }}>
              Simulated · {incident.event_id}
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginTop: 4 }}>
              <span key={whatT} className="w-rise" style={{ ...BIG, color: "var(--w-red)" }}>
                {mmss(whatT)}
              </span>
              <span style={{ fontSize: 12.5 }}>
                {recorded ? `was ${mmss(recorded.t_ms)}` : "hypothetical"}
              </span>
            </div>
            <p style={{ margin: "6px 0 0", fontSize: 14 }}>{verdict(incident, dur)}</p>
            <div style={{ display: "flex", gap: 22, marginTop: 10 }} data-testid="live-stats">
              {(
                [
                  ["Reached", `${reached}/${incident.downstream.length}`],
                  ["Critical", String(incident.criticalTargets.length)],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <div className="w-lbl">{k}</div>
                  <div style={{ fontSize: 24, fontWeight: 400, fontStretch: "85%" }}>{v}</div>
                </div>
              ))}
            </div>
          </>
        ) : null}
        <p style={{ margin: shifted ? "10px 0 0" : 0, fontSize: 12.5 }} aria-live="polite">
          {risk.done ? (
            <>
              Drag the red diamond ·{" "}
              <span title={`${risk.points.length} what-ifs in ${fmtMs(risk.ms)}`}>
                max {riskMax} reached
              </span>
            </>
          ) : (
            <span className="w-blink" style={{ fontWeight: 600, color: "var(--w-blue)" }}>
              Scanning {risk.points.length}/{risk.total} moments ({fmtMs(risk.ms)})…
            </span>
          )}
        </p>
      </div>
    ),
    2: (
      <div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
          <span style={{ ...BIG, color: "var(--w-blue)" }} data-testid="answer-count">
            {pinned.length}
          </span>
          <span style={{ fontSize: 14.5, fontWeight: 500 }}>
            critical {pinned.length === 1 ? "target" : "targets"} to re-sterilise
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
                fontSize: 12.5,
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

  const nextStep: Step | null =
    step === 0 && canShift ? 1 : step === 1 && shifted && whatT !== null ? 2 : null;

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 24, minHeight: "100%" }}>
      <div style={{ flex: "1 1 280px", maxWidth: 305, display: "flex", flexDirection: "column" }}>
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
            margin: "16px 0 0",
            fontSize: 25,
            lineHeight: 1.14,
            fontWeight: 500,
            letterSpacing: "-0.02em",
            textWrap: "balance",
          }}
        >
          Video compiled into a causal graph.
        </h1>
        <CompressionFigure cartridge={cartridge} />

        <ol style={{ listStyle: "none", margin: "22px 0 0", padding: 0, position: "relative" }}>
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
            const isNext = nextStep === i;
            const locked = i > 0 && !canShift;
            return (
              <li key={i} style={{ position: "relative", padding: "5px 0" }}>
                <button
                  type="button"
                  disabled={locked}
                  className="w-step-btn"
                  data-next={isNext ? "true" : undefined}
                  aria-current={on ? "step" : undefined}
                  data-testid={isNext ? "next-step" : `step-${i + 1}`}
                  title={locked ? undefined : `Step ${i + 1}: ${STEPS[i]} (press ${i + 1})`}
                  onClick={() => !on && goStep(i)}
                  style={{
                    fontSize: on ? 15.5 : 14,
                    fontWeight: on ? 700 : 500,
                    transition: "font-size .2s",
                  }}
                >
                  <span
                    className={isNext ? "w-pulse" : undefined}
                    style={{
                      display: "flex",
                      borderRadius: "50%",
                      background: "#FFFFFF",
                    }}
                  >
                    <StepGlyph i={i} on={on} done={step > i} />
                  </span>
                  <kbd
                    className="w-keycap"
                    data-state={on ? "active" : isNext ? "next" : "idle"}
                    aria-hidden="true"
                  >
                    {i + 1}
                  </kbd>
                  <span
                    style={{
                      textDecoration: isNext ? "underline" : "none",
                      textDecorationColor: "var(--w-red)",
                      textDecorationThickness: 1.5,
                      textUnderlineOffset: 4,
                    }}
                  >
                    {STEPS[i]}
                  </span>
                  {!on && !locked && (
                    <span className="w-step-arrow" aria-hidden="true">
                      →
                    </span>
                  )}
                </button>
                {on && (
                  <div
                    key={`${i}-${cartridge.id}`}
                    className="w-rise"
                    style={{ padding: "8px 0 8px 29px" }}
                  >
                    {stepBody[i]}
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
          flex: "999 1 560px",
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
            padding: "14px 20px 0",
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 600 }}>Operating room</span>
          {answer && marks.size > 0 ? (
            <span
              className="w-rise"
              style={{ fontSize: 12.5, fontWeight: 600, color: "var(--w-blue)" }}
            >
              {query.toUpperCase()} · {pinned.length}/{marks.size} pinned
            </span>
          ) : (
            <span style={{ fontSize: 12.5 }}>
              {seed.entities.length} entities · {seed.contacts.length} contacts
            </span>
          )}
        </div>
        <div
          style={{ padding: "6px 20px 0", minHeight: 24 }}
          aria-live="off"
          data-testid="event-caption"
        >
          {lastEv ? (
            <div style={{ display: "flex", gap: 8, fontSize: 13, alignItems: "baseline" }}>
              <span
                style={{
                  fontWeight: 600,
                  color: lastEv.id === breachId ? "var(--w-red)" : "var(--w-ink)",
                  whiteSpace: "nowrap",
                }}
              >
                {mmss(lastEv.t_ms)} · cam {lastEv.camera}
              </span>
              <span
                style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                title={lastEv.description}
              >
                {lastEv.description}
              </span>
            </div>
          ) : (
            <span style={{ fontSize: 13 }}>Start of recording</span>
          )}
        </div>
        <div
          className="w-dots"
          style={{ flex: "1 1 auto", minHeight: 280, margin: "8px 16px 0", position: "relative" }}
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
        <div style={{ padding: "10px 20px 0" }}>
          <PlanKey />
        </div>
        <div style={{ padding: "12px 20px 16px" }}>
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
            onClearFocus={() => setFocus(null)}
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

      <div style={{ flex: "1 1 330px", maxWidth: 380, minWidth: 0, display: "flex" }}>
        <div style={{ flex: "1 1 auto", display: "flex", flexDirection: "column", minWidth: 0 }}>
          <CypherConsole
            cartridge={cartridge}
            scenario={scenario}
            query={query}
            label={`Step 0${step + 1}`}
            defaultOpen
            onResult={onResult}
            cursor={cursor}
            playT={t}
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
