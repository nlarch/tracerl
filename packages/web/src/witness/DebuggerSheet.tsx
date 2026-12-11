import { STRESS_038_VIRTUAL_BREACH } from "../components/Headline";
import type { Analysis } from "../domain/analysis";
import type { Scenario } from "../domain/oracle";
import type { LoadedCartridge } from "../db/wasmClient";
import { fmtBytes, mmss } from "../lib/time";
import { CypherConsole } from "./CypherConsole";
import { OrPlan, PlanKey } from "./OrPlan";
import { Timeline } from "./Timeline";
import { deriveIncident, type IncidentView } from "./model";

interface Props {
  cartridge: LoadedCartridge;
  analysis: Analysis;
  scenarioAnalysis: Analysis | null;
  scenario: Scenario;
  setScenario: (sc: Scenario) => void;
}

const EMPTY: Scenario = { cut: [], virtual_resets: [] };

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
  const big = 92;
  const small = Math.max(4, Math.round(big * Math.sqrt(rl / video)));
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 14, marginTop: 18 }}>
      <div
        aria-hidden="true"
        style={{
          width: big,
          height: big,
          flex: `0 0 ${big}px`,
          boxSizing: "border-box",
          border: "1.5px solid var(--w-ink)",
          background: "repeating-linear-gradient(45deg, #E6E6E6 0 1px, transparent 1px 7px)",
        }}
      />
      <svg
        aria-hidden="true"
        width="40"
        height="10"
        viewBox="0 0 40 10"
        style={{ flex: "0 0 40px", marginBottom: 4 }}
      >
        <path d="M0 5 H36" stroke="#111111" strokeWidth="1.2" strokeDasharray="3 3" />
        <path d="M34 1 L40 5 L34 9 Z" fill="#111111" />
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
      <div style={{ fontSize: 13, color: "var(--w-2)", lineHeight: 1.35 }}>
        <b style={{ fontWeight: 600, color: "var(--w-ink)" }}>{fmtBytes(video)}</b> video
        <br />
        <b style={{ fontWeight: 600, color: "var(--w-ink)" }}>{fmtBytes(rl)}</b> scene.rl
        <br />
        <span style={{ color: "var(--w-4)" }}>areas to scale</span>
      </div>
    </div>
  );
}

export function DebuggerSheet({
  cartridge,
  analysis,
  scenarioAnalysis,
  scenario,
  setScenario,
}: Props) {
  const { seed } = cartridge;
  const canShift = cartridge.id === "038";
  const shifted = Boolean(
    scenario.virtual_breaches?.some((b) => b.event_id === STRESS_038_VIRTUAL_BREACH.event_id),
  );
  const view = scenarioAnalysis ?? analysis;
  const breachId = shifted
    ? STRESS_038_VIRTUAL_BREACH.event_id
    : analysis.breaches.at(-1)?.event_id;
  const incident = breachId ? deriveIncident(seed, view, breachId) : null;
  const dur = seed.cartridge.duration_ms;
  const minutes = Math.round(dur / 60_000);
  const recordedT = analysis.breaches.at(-1)?.t_ms;
  const toggle = (on: boolean): void =>
    setScenario(on ? { ...EMPTY, virtual_breaches: [STRESS_038_VIRTUAL_BREACH] } : EMPTY);

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 28, minHeight: "100%" }}>
      <div style={{ flex: "1 1 340px", maxWidth: 370, display: "flex", flexDirection: "column" }}>
        <div className="w-lbl">Case {cartridge.id} · MM-OR · robotic knee surgery</div>
        <h1
          style={{
            margin: "12px 0 0",
            fontSize: 31,
            lineHeight: 1.12,
            fontWeight: 500,
            letterSpacing: "-0.02em",
            textWrap: "balance",
          }}
        >
          Witness compiles hours of video into a causal graph you can query.
        </h1>
        <p style={{ margin: "14px 0 0", color: "var(--w-2)", textWrap: "pretty" }}>
          Below, {minutes} minutes of surgery from two cameras. The compiled graph is hydrated into
          Relate WASM in this tab from its {fmtBytes(cartridge.manifest.artifacts.seed_bytes)} seed,
          in {Math.round(cartridge.timings.hydration.wallMs)} ms. No server, no API key.
        </p>
        <CompressionFigure cartridge={cartridge} />

        {incident ? (
          <div
            style={{ marginTop: 22, paddingTop: 16, borderTop: "1px solid var(--w-line)" }}
            data-testid="headline"
          >
            <div className="w-lbl" style={{ color: "var(--w-red)" }}>
              {shifted
                ? `Simulated · ${incident.event_id}`
                : `Breach ${analysis.breaches.length} of ${analysis.breaches.length} · ${incident.event_id}`}
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 14, marginTop: 4 }}>
              <span
                key={incident.event_id}
                className="w-rise"
                style={{
                  fontSize: 52,
                  lineHeight: 1,
                  fontWeight: 300,
                  fontStretch: "85%",
                  color: "var(--w-red)",
                  letterSpacing: "-0.02em",
                }}
              >
                {mmss(incident.t_ms)}
              </span>
              <span style={{ fontSize: 13, color: "var(--w-3)" }}>
                {shifted
                  ? "before resection"
                  : `camera ${incident.camera} · confidence ${incident.confidence?.toFixed(2)}`}
              </span>
            </div>
            <p style={{ margin: "10px 0 0", fontSize: 15.5, fontWeight: 500 }}>
              {shifted
                ? `Same contact, ${incident.source} → ${incident.target}.`
                : `The non-sterile ${incident.source} touches the draped ${incident.target}.`}
            </p>
            <p style={{ margin: "6px 0 0", fontSize: 14, color: "var(--w-2)" }}>
              {verdict(incident, dur)}
            </p>
          </div>
        ) : (
          <p style={{ marginTop: 22 }} data-testid="headline">
            No non-sterile to sterile contact in this recording.
          </p>
        )}

        {canShift && recordedT !== undefined && (
          <div style={{ marginTop: 18 }}>
            <div className="w-lbl" style={{ marginBottom: 8 }}>
              What if the same contact happened earlier?
            </div>
            <div
              role="group"
              aria-label="Scenario"
              style={{
                position: "relative",
                display: "flex",
                padding: 3,
                borderRadius: 12,
                background: "#F2F2F2",
              }}
            >
              <span
                aria-hidden="true"
                className="w-slide"
                style={{
                  position: "absolute",
                  left: 3,
                  top: 3,
                  bottom: 3,
                  width: "calc(50% - 3px)",
                  borderRadius: 9,
                  background: "#FFFFFF",
                  boxShadow: "0 1px 2px rgb(17 17 17 / 0.08), 0 4px 10px -4px rgb(17 17 17 / 0.25)",
                  transform: `translateX(${shifted ? "100%" : "0%"})`,
                }}
              />
              {[false, true].map((on) => (
                <button
                  key={String(on)}
                  type="button"
                  aria-pressed={shifted === on}
                  data-testid={on ? "scenario-shift" : "scenario-recorded"}
                  onClick={() => toggle(on)}
                  style={{
                    position: "relative",
                    flex: "1 1 0",
                    minHeight: 40,
                    border: 0,
                    background: "transparent",
                    color: shifted === on ? "var(--w-ink)" : "var(--w-3)",
                    fontSize: 14,
                    fontWeight: 500,
                  }}
                >
                  {on
                    ? `At ${mmss(STRESS_038_VIRTUAL_BREACH.t_ms)}`
                    : `As recorded, ${mmss(recordedT)}`}
                </button>
              ))}
            </div>
          </div>
        )}

        {incident && (
          <div style={{ display: "flex", gap: 28, marginTop: 18 }}>
            {[
              ["Reached", incident.downstream.length],
              ["Hops", incident.hops],
              ["Critical targets", incident.criticalTargets.length],
            ].map(([k, v]) => (
              <div key={k}>
                <div className="w-lbl">{k}</div>
                <div style={{ fontSize: 28, fontWeight: 400, fontStretch: "85%" }}>{v}</div>
              </div>
            ))}
          </div>
        )}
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
            justifyContent: "space-between",
            gap: "4px 16px",
            padding: "14px 18px 0",
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 600 }}>
            Operating room{" "}
            <span style={{ fontWeight: 400, color: "var(--w-3)" }}>
              · {seed.entities.length} entities · {seed.contacts.length} contacts
            </span>
          </span>
          <span style={{ fontSize: 13, color: "var(--w-3)" }}>
            t = {incident ? mmss(incident.t_ms) : "—"}
          </span>
        </div>
        <div
          className="w-dots"
          style={{ flex: "1 1 auto", minHeight: 300, margin: "6px 14px 0", position: "relative" }}
        >
          {incident && (
            <OrPlan seed={seed} incident={incident} playKey={shifted ? "shift" : "base"} />
          )}
        </div>
        <div style={{ padding: "10px 18px 0" }}>
          <PlanKey />
        </div>
        <div style={{ padding: "12px 18px 16px" }}>
          <Timeline seed={seed} cursorMs={incident?.t_ms ?? 0} />
        </div>
      </div>

      <div style={{ flex: "1 1 380px", maxWidth: 430, minWidth: 0, display: "flex" }}>
        <div style={{ flex: "1 1 auto", display: "flex", flexDirection: "column", minWidth: 0 }}>
          <CypherConsole cartridge={cartridge} scenario={scenario} />
        </div>
      </div>
    </div>
  );
}
