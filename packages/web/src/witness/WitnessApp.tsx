import { useEffect, useRef, useState } from "react";
import { useApp } from "../store/appStore";
import { DebuggerSheet, type CaseRef } from "./DebuggerSheet";
import { BenchSheet } from "./BenchSheet";
import { PipelineSheet } from "./Sheets";
import "./witness.css";

const SHEETS = [
  ["01", "Debugger"],
  ["02", "Benchmark"],
  ["03", "Pipeline"],
] as const;
const SECTION = {
  minWidth: 0,
  overflow: "auto",
  boxSizing: "border-box",
  padding: "10px 32px 24px",
} as const;

export function WitnessApp() {
  const {
    status,
    error,
    init,
    cartridge,
    analysis,
    scenario,
    scenarioAnalysis,
    setScenario,
    benchData,
    index,
    switchCartridge,
  } = useApp();
  const [sheet, setSheet] = useState(0);
  const [seen, setSeen] = useState([true, false, false]);
  const [prev, setPrev] = useState<{ i: number; dir: "fwd" | "back"; k: number } | null>(null);
  const [loadingCase, setLoadingCase] = useState<string | null>(null);
  const timer = useRef(0);
  const cases: CaseRef[] = (index?.cartridges ?? [])
    .filter((c) => !c.synthetic && c.path && /^\d{3}$/.test(c.id))
    .map((c) => ({ id: c.id, label: c.label.replace(/\s*·\s*/, " · ") }));

  useEffect(() => {
    void init();
  }, [init]);

  const go = (i: number): void => {
    if (i === sheet) return;
    window.clearTimeout(timer.current);
    setPrev((p) => ({ i: sheet, dir: i > sheet ? "fwd" : "back", k: (p?.k ?? 0) + 1 }));
    setSheet(i);
    setSeen((s) => s.map((v, j) => v || j === i));
    timer.current = window.setTimeout(() => setPrev(null), 900);
  };
  const stateOf = (j: number): string =>
    j === sheet ? (prev ? `in-${prev.dir}` : "on") : prev?.i === j ? `out-${prev.dir}` : "off";
  const onCase = (id: string): void => {
    setLoadingCase(id);
    void switchCartridge(id).finally(() => setLoadingCase(null));
  };

  return (
    <div className="w-root">
      <header
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px 24px",
          padding: "14px 32px",
        }}
      >
        <a
          href="./"
          style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none" }}
        >
          <svg aria-hidden="true" width="34" height="14" viewBox="0 0 34 14">
            <path d="M5 7 H29" stroke="#111111" strokeWidth="1.4" />
            <circle cx="5" cy="7" r="4" fill="#111111" />
            <rect
              x="13"
              y="3"
              width="8"
              height="8"
              fill="#FFFFFF"
              stroke="#111111"
              strokeWidth="1.4"
            />
            <path d="M29 2 L34 7 L29 12 L24 7 Z" fill="#C81E1E" />
          </svg>
          <span
            style={{
              fontWeight: 700,
              fontStretch: "112%",
              fontSize: 19,
              letterSpacing: "-0.015em",
            }}
          >
            TraceRL
          </span>
        </a>
        <nav aria-label="Sheets" style={{ position: "relative", display: "flex" }}>
          {SHEETS.map(([num, name], i) => (
            <button
              key={num}
              type="button"
              aria-current={sheet === i ? "page" : undefined}
              onClick={() => go(i)}
              data-testid={`sheet-${name.toLowerCase()}`}
              style={{
                width: "var(--w-tab)",
                minHeight: 44,
                border: 0,
                background: "transparent",
                color: "var(--w-ink)",
                fontSize: 14.5,
                fontWeight: sheet === i ? 700 : 400,
              }}
            >
              <span style={{ fontStretch: "68%", fontWeight: 500, marginRight: 6 }}>{num}</span>
              {name}
            </button>
          ))}
          <span
            aria-hidden="true"
            className="w-slide"
            style={{
              position: "absolute",
              left: 0,
              bottom: 4,
              width: "var(--w-tab)",
              height: 2,
              background: "var(--w-ink)",
              transform: `translateX(calc(var(--w-tab) * ${sheet}))`,
            }}
          />
        </nav>
        <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 14 }}>
          <span
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "5px 12px",
              borderRadius: 999,
              boxShadow: "0 0 0 1px rgb(17 17 17 / 0.08), 0 4px 12px -6px rgb(17 17 17 / 0.2)",
              fontSize: 13,
              fontWeight: 500,
            }}
            title={
              status === "ready"
                ? "Relate WASM · graph loaded in browser"
                : status === "error"
                  ? "Relate WASM · failed to load"
                  : "Relate WASM · loading"
            }
            data-testid="engine-status"
          >
            <span
              aria-hidden="true"
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background:
                  status === "ready"
                    ? "var(--w-blue)"
                    : status === "error"
                      ? "var(--w-red)"
                      : "#CFCFCF",
              }}
            />
            {status === "ready"
              ? "Relate WASM"
              : status === "error"
                ? "WASM failed"
                : "Loading WASM…"}
          </span>
          <a href="https://github.com/nlarch/tracerl" style={{ textDecoration: "none" }}>
            Source ↗
          </a>
        </div>
      </header>

      <main
        className="w-main"
        data-testid="app-main"
        data-status={status}
        style={{ flex: "1 1 auto", minHeight: 0, overflow: "hidden" }}
      >
        <div className="w-stage">
          {prev && (
            <div key={prev.k} className="w-wipe" data-dir={prev.dir} aria-hidden="true">
              <i />
              <b>
                {SHEETS[sheet]?.[0]} · {SHEETS[sheet]?.[1]}
              </b>
            </div>
          )}
          <section
            className="w-sheet"
            aria-label="Sterility debugger"
            aria-hidden={sheet !== 0}
            inert={sheet !== 0}
            data-state={stateOf(0)}
            style={SECTION}
          >
            {cartridge && analysis ? (
              <DebuggerSheet
                key={cartridge.id}
                cases={cases}
                onCase={onCase}
                loadingCase={loadingCase}
                cartridge={cartridge}
                analysis={analysis}
                scenarioAnalysis={scenarioAnalysis}
                scenario={scenario}
                setScenario={setScenario}
                active={sheet === 0}
              />
            ) : (
              <div
                style={{
                  height: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {status === "error" ? (
                  <div role="alert" style={{ textAlign: "center" }}>
                    <p style={{ margin: 0, fontWeight: 600 }}>The graph could not be loaded.</p>
                    <p style={{ margin: "6px 0 0" }}>{error}</p>
                  </div>
                ) : (
                  <p className="w-rise" style={{ margin: 0 }}>
                    Loading Relate WASM and hydrating the graph…
                  </p>
                )}
              </div>
            )}
          </section>
          <section
            className="w-sheet"
            aria-label="Benchmark"
            aria-hidden={sheet !== 1}
            inert={sheet !== 1}
            data-state={stateOf(1)}
            style={SECTION}
          >
            {seen[1] && <BenchSheet bench={benchData} active={sheet === 1} />}
          </section>
          <section
            className="w-sheet"
            aria-label="Pipeline"
            aria-hidden={sheet !== 2}
            inert={sheet !== 2}
            data-state={stateOf(2)}
            style={SECTION}
          >
            {seen[2] && cartridge && <PipelineSheet cartridge={cartridge} />}
          </section>
        </div>
      </main>
    </div>
  );
}
