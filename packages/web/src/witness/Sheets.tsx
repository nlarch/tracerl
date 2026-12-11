import type { BenchFile } from "../domain/schema";
import type { LoadedCartridge } from "../db/wasmClient";
import { fmtMs } from "../lib/time";
import { logPct, parseBench, type BenchRow } from "./model";
import { QuestionGrid, useBenchQuestions } from "./QuestionGrid";

const H2 = {
  margin: "12px 0 0",
  fontSize: 31,
  lineHeight: 1.12,
  fontWeight: 500,
  letterSpacing: "-0.02em",
} as const;
const isOurs = (r: BenchRow): boolean => /relate/i.test(r.runner);
const nf = new Intl.NumberFormat("en-US");

function Squares({
  rows,
  pick,
  color,
  label,
  row0,
}: {
  rows: BenchRow[];
  pick: (r: BenchRow) => number;
  color: (r: BenchRow) => string;
  label: string;
  row0: number;
}) {
  return (
    <>
      <div className="w-lbl" style={{ color: "var(--w-ink)", marginTop: row0 ? 12 : 0 }}>
        {label}
      </div>
      {rows.map((r, ri) => {
        const n = Math.round((pick(r) / 100) * r.questions);
        return (
          <div
            key={r.runner}
            style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 14px" }}
          >
            <div style={{ width: 150, fontSize: 14, fontWeight: isOurs(r) ? 700 : 400 }}>
              {r.name}
            </div>
            <div
              style={{ display: "flex", gap: 5 }}
              role="img"
              aria-label={`${n} of ${r.questions}`}
            >
              {Array.from({ length: r.questions }, (_, i) => (
                <span
                  key={i}
                  className="w-node"
                  style={{
                    width: 17,
                    height: 17,
                    boxSizing: "border-box",
                    borderRadius: 4,
                    border: `1.5px solid ${i < n ? color(r) : "#CFCFCF"}`,
                    background: i < n ? color(r) : "#FFFFFF",
                    boxShadow: i < n ? "0 2px 4px -1px rgb(17 17 17 / 0.3)" : "none",
                    animationDelay: `${0.2 + (row0 + ri) * 0.25 + i * 0.045}s`,
                  }}
                />
              ))}
            </div>
            <div style={{ fontSize: 14, fontWeight: isOurs(r) ? 700 : 400 }}>
              {n} / {r.questions}
            </div>
          </div>
        );
      })}
    </>
  );
}

export function BenchSheet({ bench, active }: { bench: BenchFile | null; active: boolean }) {
  const perQuestion = useBenchQuestions();
  const table = bench?.tables[0];
  const rows = table ? parseBench(table) : [];
  const q = rows[0]?.questions;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "28px 40px" }}>
      <div style={{ flex: "1 1 300px", maxWidth: 360 }}>
        <div className="w-lbl">02 · Benchmark</div>
        <h2 style={H2}>{q ? `${q} questions about case 038` : "Benchmark"}</h2>
        <p style={{ margin: "14px 0 0", color: "var(--w-2)" }}>
          Each question asks who touched what, and when. An answer counts when its time is within 15
          s of the reference. The two baselines read the video for every question. Witness runs a
          Cypher 25 query on the compiled graph.
        </p>
        <p style={{ margin: "14px 0 0", fontSize: 13, color: "var(--w-4)" }}>
          Source: {table?.source ?? "bench/results"}. Each answer is scored by the harness in
          bench/src/scoring.ts.
        </p>
      </div>
      {rows.length === 0 ? (
        <p style={{ flex: "999 1 640px" }}>No benchmark results ship with this build.</p>
      ) : (
        <div
          style={{
            flex: "999 1 640px",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: 24,
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 24 }}>
            {perQuestion ? (
              <div style={{ flex: "2 1 520px", minWidth: 0 }}>
                <QuestionGrid data={perQuestion} active={active} />
              </div>
            ) : (
              <div
                className="w-plate"
                style={{
                  flex: "1 1 380px",
                  padding: "22px 24px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                <Squares
                  rows={rows}
                  pick={(r) => r.accuracy}
                  color={(r) => (isOurs(r) ? "var(--w-blue)" : "var(--w-ink)")}
                  label="Correct answers, one square per question"
                  row0={0}
                />
                <Squares
                  rows={rows}
                  pick={(r) => r.hallucination}
                  color={() => "var(--w-red)"}
                  label="Answers naming an entity absent from the video"
                  row0={rows.length}
                />
              </div>
            )}
            <div
              className="w-plate"
              style={{
                flex: "1 1 380px",
                padding: "22px 24px",
                display: "flex",
                flexDirection: "column",
                gap: 14,
              }}
            >
              <div className="w-lbl" style={{ color: "var(--w-ink)" }}>
                Median time to answer, log scale
              </div>
              <div
                style={{
                  position: "relative",
                  height: 20,
                  borderBottom: "1px solid var(--w-ink)",
                  fontSize: 12,
                  color: "var(--w-4)",
                }}
              >
                {["1 ms", "10 ms", "100 ms", "1 s", "10 s"].map((t, i) => (
                  <span
                    key={t}
                    style={{
                      position: "absolute",
                      bottom: 5,
                      whiteSpace: "nowrap",
                      left: `${i * 25}%`,
                      transform:
                        i === 0 ? "none" : i === 4 ? "translateX(-100%)" : "translateX(-50%)",
                    }}
                  >
                    {t}
                  </span>
                ))}
              </div>
              {rows.map((r, i) => {
                const col = isOurs(r) ? "var(--w-blue)" : "var(--w-ink)";
                return (
                  <div key={r.runner}>
                    <div
                      style={{ display: "flex", alignItems: "baseline", gap: 12, marginBottom: 4 }}
                    >
                      <span style={{ fontSize: 14, fontWeight: isOurs(r) ? 700 : 400 }}>
                        {r.name}
                      </span>
                      <span style={{ fontSize: 15, fontWeight: 600, color: col }}>
                        {fmtMs(r.p50)}
                      </span>
                    </div>
                    <div
                      className="w-grow"
                      style={{
                        position: "relative",
                        height: 22,
                        width: `${logPct(r.p50)}%`,
                        animationDelay: `${0.3 + i * 0.2}s`,
                      }}
                    >
                      <div
                        style={{
                          position: "absolute",
                          left: 0,
                          right: 0,
                          top: 11,
                          borderTop: `1.5px solid ${col}`,
                        }}
                      />
                      <div
                        style={{
                          position: "absolute",
                          left: 0,
                          top: 3,
                          height: 16,
                          borderLeft: `1.5px solid ${col}`,
                        }}
                      />
                      <div
                        style={{
                          position: "absolute",
                          right: 0,
                          top: 3,
                          height: 16,
                          borderLeft: `1.5px solid ${col}`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                borderCollapse: "separate",
                borderSpacing: 0,
                overflow: "clip",
                width: "100%",
                minWidth: 560,
                fontSize: 14,
              }}
            >
              <thead>
                <tr>
                  {["Method", "Entity F1", "p95", "Tokens", "Cost"].map((h, i) => (
                    <th
                      key={h}
                      scope="col"
                      style={{
                        width: i === 0 ? "34%" : "16.5%",
                        textAlign: i === 0 ? "left" : "right",
                        fontWeight: 500,
                        padding: "8px 0",
                        borderBottom: "1px solid var(--w-ink)",
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const st = {
                    padding: "8px 0",
                    borderBottom: i < rows.length - 1 ? "1px solid var(--w-line)" : "0",
                    fontWeight: isOurs(r) ? 600 : 400,
                    color: isOurs(r) ? "var(--w-blue)" : "var(--w-ink)",
                  } as const;
                  return (
                    <tr key={r.runner}>
                      <th scope="row" style={{ ...st, textAlign: "left" }}>
                        {r.name}
                      </th>
                      <td style={{ ...st, textAlign: "right" }}>{r.f1}%</td>
                      <td style={{ ...st, textAlign: "right" }}>{fmtMs(r.p95)}</td>
                      <td style={{ ...st, textAlign: "right" }}>{nf.format(r.tokens)}</td>
                      <td style={{ ...st, textAlign: "right" }}>{r.cost}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function medianWindowS(ws: { t_start_ms: number; t_end_ms: number }[]): number {
  const d = ws.map((w) => w.t_end_ms - w.t_start_ms).sort((a, b) => a - b);
  return Math.round((d[Math.floor(d.length / 2)] ?? 0) / 1000);
}

const SCHEMATIC = {
  display: "block",
  width: "100%",
  height: 84,
  fill: "none",
  stroke: "#111111",
  strokeWidth: 1.2,
  overflow: "visible",
} as const;

export function PipelineSheet({ cartridge }: { cartridge: LoadedCartridge }) {
  const { seed, manifest } = cartridge;
  const corrections = manifest.healing?.corrections ?? seed.corrections.length;
  const files: [string, number | null][] = [
    ["video (not in the repository)", manifest.video?.bytes ?? null],
    ["scene.rl", manifest.artifacts.rl_bytes],
    ["scene.seed.json (this page)", manifest.artifacts.seed_bytes],
  ];
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "28px 40px" }}>
      <div style={{ flex: "1 1 300px", maxWidth: 360 }}>
        <div className="w-lbl">03 · Pipeline</div>
        <h2 style={H2}>How scene.rl is built</h2>
        <p style={{ margin: "14px 0 0", color: "var(--w-2)" }}>
          The video model runs at compile time, window by window. Every answer on this page comes
          from queries on the resulting graph.
        </p>
        <p style={{ margin: "14px 0 0", fontSize: 13, color: "var(--w-4)" }}>
          Video: MM-OR, Özsoy et al., CVPR 2025. Videos and reference annotations are not stored in
          the repository. Not a medical device.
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
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: 24,
          }}
        >
          <div className="w-plate w-rise" style={{ padding: "20px 22px", animationDelay: "0.05s" }}>
            <svg aria-hidden="true" viewBox="0 0 280 96" style={SCHEMATIC}>
              <rect className="w-draw" pathLength={1} x="4" y="18" width="92" height="60" rx="4" />
              <path d="M40 36 L60 48 L40 60 Z" fill="#111111" stroke="none" />
              <path d="M104 48 H134" strokeDasharray="3 3" />
              <path d="M134 44 L140 48 L134 52" fill="#111111" stroke="none" />
              {[148, 170, 192, 214, 236, 258].map((x) => (
                <rect key={x} x={x} y="18" width="18" height="60" rx="2" fill="#F0F0F0" />
              ))}
              <path className="w-scan" d="M150 10 V86" stroke="var(--w-blue)" strokeWidth="1.5" />
            </svg>
            <div className="w-lbl" style={{ marginTop: 14 }}>
              01 · Compile
            </div>
            <p style={{ margin: "6px 0 0", fontSize: 14, color: "var(--w-2)" }}>
              Camera A (table, Mako arm) and camera B (instrument table, perimeter) are cut into{" "}
              {seed.windows.length} windows of about {medianWindowS(seed.windows)} s. A VLM captions
              each one; raw responses are cached in cache/{cartridge.id}/vlm/. Output:{" "}
              {seed.events.length} events, {seed.contacts.length} contacts.
            </p>
          </div>
          <div className="w-plate w-rise" style={{ padding: "20px 22px", animationDelay: "0.2s" }}>
            <svg aria-hidden="true" viewBox="0 0 280 96" style={SCHEMATIC}>
              <path
                className="w-draw"
                pathLength={1}
                d="M10 70 L70 30 L130 62 L190 24 L250 58"
                style={{ animationDelay: "0.3s" }}
              />
              {[
                [10, 70],
                [70, 30],
                [190, 24],
                [250, 58],
              ].map(([x, y]) => (
                <circle key={x} cx={x} cy={y} r="5" fill="#111111" />
              ))}
              <circle
                cx="130"
                cy="62"
                r="5"
                fill="#FFFFFF"
                stroke="var(--w-red)"
                strokeWidth="1.6"
              />
              <path
                className="w-draw"
                pathLength={1}
                d="M120 50 L140 74 M140 50 L120 74"
                stroke="var(--w-red)"
                strokeWidth="1"
                style={{ animationDelay: "1.1s" }}
              />
            </svg>
            <div className="w-lbl" style={{ marginTop: 14 }}>
              02 · Repair
            </div>
            <p style={{ margin: "6px 0 0", fontSize: 14, color: "var(--w-2)" }}>
              Physical invariants flag impossible states, such as one actor in two zones at once or
              a duplicated role. {corrections} corrections, each logged with its rationale in
              healing_report.json.
            </p>
          </div>
          <div className="w-plate w-rise" style={{ padding: "20px 22px", animationDelay: "0.35s" }}>
            <svg aria-hidden="true" viewBox="0 0 280 96" style={SCHEMATIC}>
              <path className="w-draw" pathLength={1} d="M8 14 H72 L84 26 V84 H8 Z" />
              <path d="M72 14 V26 H84" />
              <text
                x="24"
                y="60"
                style={{
                  fontFamily: "'Archivo Variable', sans-serif",
                  fontWeight: 700,
                  fontSize: 16,
                }}
                fill="#111111"
                stroke="none"
              >
                .rl
              </text>
              <path d="M96 48 H126" strokeDasharray="3 3" />
              <path d="M126 44 L132 48 L126 52" fill="#111111" stroke="none" />
              <rect x="140" y="14" width="132" height="70" rx="6" />
              <path d="M140 30 H272" />
              <circle cx="150" cy="22" r="2.5" fill="var(--w-blue)" stroke="none" />
              {[
                ["M152 46 H220", "0.6s"],
                ["M152 58 H250", "0.8s"],
                ["M152 70 H200", "1s"],
              ].map(([d, delay]) => (
                <path
                  key={d}
                  className="w-draw"
                  pathLength={1}
                  d={d}
                  stroke="#A8A8A8"
                  style={{ animationDelay: delay }}
                />
              ))}
            </svg>
            <div className="w-lbl" style={{ marginTop: 14 }}>
              03 · Query
            </div>
            <p style={{ margin: "6px 0 0", fontSize: 14, color: "var(--w-2)" }}>
              The graph loads into @relate/relate-wasm in the browser. Spread, temporal negation and
              hybrid search are the Cypher 25 files in queries/.
            </p>
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 24 }}>
          <div style={{ flex: "1 1 280px" }}>
            <div className="w-lbl" style={{ color: "var(--w-ink)", marginBottom: 8 }}>
              cartridges/{cartridge.id}/
            </div>
            <table
              style={{
                borderCollapse: "separate",
                borderSpacing: 0,
                overflow: "clip",
                width: "100%",
                fontSize: 14,
              }}
            >
              <thead>
                <tr>
                  <th
                    scope="col"
                    style={{
                      width: "62%",
                      textAlign: "left",
                      fontWeight: 500,
                      padding: "7px 0",
                      borderBottom: "1px solid var(--w-ink)",
                    }}
                  >
                    File
                  </th>
                  <th
                    scope="col"
                    style={{
                      width: "38%",
                      textAlign: "right",
                      fontWeight: 500,
                      padding: "7px 0",
                      borderBottom: "1px solid var(--w-ink)",
                    }}
                  >
                    Bytes
                  </th>
                </tr>
              </thead>
              <tbody>
                {files.map(([f, b], i) => (
                  <tr key={f}>
                    <th
                      scope="row"
                      style={{
                        textAlign: "left",
                        fontWeight: i === 1 ? 600 : 400,
                        padding: "7px 0",
                        borderBottom: i < files.length - 1 ? "1px solid var(--w-line)" : "0",
                      }}
                    >
                      {f}
                    </th>
                    <td
                      style={{
                        textAlign: "right",
                        fontWeight: i === 1 ? 600 : 400,
                        padding: "7px 0",
                        borderBottom: i < files.length - 1 ? "1px solid var(--w-line)" : "0",
                      }}
                    >
                      {b === null ? "—" : nf.format(b)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ flex: "2 1 420px", minWidth: 0 }}>
            <div className="w-lbl" style={{ color: "var(--w-ink)", marginBottom: 8 }}>
              Reproduce offline
            </div>
            <pre
              className="w-code w-dark"
              style={{
                margin: 0,
                padding: "16px 18px",
                fontSize: 12.5,
                lineHeight: "21px",
                overflowX: "auto",
              }}
            >
              {`npm ci
make check
npx tsx packages/compiler/src/cli.ts verify cartridges/038 \\
  --registry registry/mmor-or.yaml
npx tsx packages/compiler/src/cli.ts query cartridges/038 q4 \\
  --param cut=038-ev-0021
npx tsx packages/compiler/src/cli.ts build --from-cache cache/038 \\
  --id 038 --out /tmp/repro-038`}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
