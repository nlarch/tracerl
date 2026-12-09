import { fmtBytes } from "../lib/time";
import { useApp } from "../store/appStore";

function SchematicCompile() {
  const grid = [];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      grid.push({ x: 18 + c * 11, y: 22 + r * 11, hot: r + c === 4 || r === 2 });
    }
  }
  return (
    <svg viewBox="0 0 280 92" className="mt-6 h-[92px] w-full" aria-hidden="true">
      <rect x="8" y="10" width="66" height="68" rx="3" fill="none" stroke="#D2D0C8" strokeWidth="1" />
      {grid.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={p.hot ? 2.2 : 1.5} fill={p.hot ? "#0D0F12" : "#B5B2A8"} />
      ))}
      <path d="M 74 30 C 110 30, 114 44, 146 44" fill="none" stroke="#9C9A90" strokeWidth="1" />
      <path d="M 74 58 C 110 58, 114 44, 146 44" fill="none" stroke="#9C9A90" strokeWidth="1" />
      <circle cx="164" cy="44" r="17" fill="#EDF6FA" stroke="#015E87" strokeWidth="1.25" />
      <text x="164" y="47.5" textAnchor="middle" fill="#015E87" className="font-mono text-[10px] font-semibold">
        .rl
      </text>
      <line x1="181" y1="44" x2="214" y2="26" stroke="#9C9A90" strokeWidth="1" />
      <line x1="181" y1="44" x2="214" y2="62" stroke="#9C9A90" strokeWidth="1" />
      <line x1="226" y1="26" x2="254" y2="44" stroke="#9C9A90" strokeWidth="1" />
      <line x1="226" y1="62" x2="254" y2="44" stroke="#9C9A90" strokeWidth="1" />
      <circle cx="220" cy="24" r="7" fill="#EEF2FD" stroke="#3B62C4" strokeWidth="1.2" />
      <circle cx="220" cy="64" r="7" fill="#EBF7F0" stroke="#2E7D52" strokeWidth="1.2" />
      <circle cx="260" cy="44" r="7" fill="#FDECEB" stroke="#D63D2E" strokeWidth="1.2" />
    </svg>
  );
}

function SchematicSelfHeal() {
  return (
    <svg viewBox="0 0 280 92" className="mt-6 h-[92px] w-full" aria-hidden="true">
      <rect x="8" y="16" width="66" height="24" rx="2" fill="#FFFFFF" stroke="#D2D0C8" strokeWidth="1" />
      <text x="41" y="31" textAnchor="middle" fill="#3B4048" className="font-mono text-[9px]">
        RAW VLM
      </text>
      <rect x="8" y="50" width="66" height="24" rx="2" fill="#FDECEB" stroke="#E8B4AE" strokeWidth="1" />
      <text x="41" y="65" textAnchor="middle" fill="#A3261B" className="font-mono text-[9px]">
        ANOMALY
      </text>
      <path d="M 74 28 C 102 28, 102 45, 126 45" fill="none" stroke="#9C9A90" strokeWidth="1" />
      <path d="M 74 62 C 102 62, 102 45, 126 45" fill="none" stroke="#D63D2E" strokeWidth="1" strokeDasharray="3 2" />
      <polygon points="152,24 182,45 152,66 122,45" fill="#FFFFFF" stroke="#0D0F12" strokeWidth="1.15" />
      <text x="152" y="48" textAnchor="middle" fill="#0D0F12" className="font-mono text-[8.5px] font-medium">
        CYPHER
      </text>
      <line x1="182" y1="45" x2="206" y2="45" stroke="#015E87" strokeWidth="1.2" />
      <rect x="206" y="32" width="66" height="26" rx="13" fill="#EDF6FA" stroke="#015E87" strokeWidth="1.2" />
      <text x="239" y="48" textAnchor="middle" fill="#015E87" className="font-mono text-[9px] font-medium">
        :Correction
      </text>
    </svg>
  );
}

function SchematicAgents() {
  return (
    <svg viewBox="0 0 280 92" className="mt-6 h-[92px] w-full" aria-hidden="true">
      <circle cx="38" cy="46" r="20" fill="#0D0F12" />
      <text x="38" y="49.5" textAnchor="middle" fill="#7CE3EA" className="font-mono text-[10.5px] font-semibold">
        .rl
      </text>
      <path d="M 58 46 C 98 46, 102 18, 134 18" fill="none" stroke="#9C9A90" strokeWidth="1" />
      <path d="M 58 46 L 134 46" fill="none" stroke="#015E87" strokeWidth="1.25" />
      <path d="M 58 46 C 98 46, 102 74, 134 74" fill="none" stroke="#9C9A90" strokeWidth="1" />
      <rect x="134" y="8" width="136" height="20" rx="2" fill="#FFFFFF" stroke="#D2D0C8" strokeWidth="1" />
      <text x="144" y="21" fill="#0D0F12" className="font-mono text-[9px]">
        Claude / Cursor · MCP
      </text>
      <rect x="134" y="36" width="136" height="20" rx="2" fill="#EDF6FA" stroke="#015E87" strokeWidth="1.1" />
      <text x="144" y="49" fill="#014666" className="font-mono text-[9px] font-medium">
        Browser · Relate WASM
      </text>
      <rect x="134" y="64" width="136" height="20" rx="2" fill="#FFFFFF" stroke="#D2D0C8" strokeWidth="1" />
      <text x="144" y="77" fill="#0D0F12" className="font-mono text-[9px]">
        Local CLI · Cypher 25
      </text>
    </svg>
  );
}

/**
 * Editorial 01 / 02 / 03 method architecture (inspired by Zep's architectural columns).
 * Grounds the project as a general Relate by Neo4j + AI agent method before the live viewer.
 */
export function MethodSection() {
  const { cartridge, benchSummary } = useApp();
  const m = cartridge?.manifest;
  const videoBytes = m?.video?.bytes ? fmtBytes(m.video.bytes) : "265 MB";
  const rlBytes = m?.artifacts.rl_bytes ? fmtBytes(m.artifacts.rl_bytes) : "11.5 MB";
  const heal = m?.healing;

  return (
    <section id="method" className="mx-auto w-full max-w-[1320px] scroll-mt-16 px-5 pb-14 lg:px-8 lg:pb-16">
      <div className="border-t border-[var(--fg-primary)] pt-8">
        <div className="mb-8 max-w-[680px]">
          <h2 className="font-editorial text-[30px] leading-[1.15] font-normal tracking-[-0.015em] text-[var(--fg-primary)] sm:text-[36px]">
            A compiled memory layer for video-native agents.
          </h2>
          <p className="mt-2.5 text-[14.5px] leading-relaxed text-[var(--fg-secondary)]">
            Instead of feeding millions of pixels into a model on every question, compile the video once into an embedded Relate database. The surgical
            case below is one proof-of-concept; the pipeline applies to any multi-camera operational video.
          </p>
        </div>

        <div className="grid border-t border-[var(--border-subtle)] lg:grid-cols-3 lg:divide-x lg:divide-[var(--border-subtle)]">
          <article className="flex flex-col justify-between py-6 lg:pr-8">
            <div>
              <span className="font-mono text-[11px] font-medium text-[var(--accent)]">01</span>
              <h3 className="font-editorial mt-2 text-[22px] leading-snug text-[var(--fg-primary)]">Compile .mp4 into .rl</h3>
              <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--fg-secondary)]">
                Conditioned multi-camera windows extract entities, physical contacts, and state resets into a portable single-file Relate graph (
                <span className="font-mono text-[12px] text-[var(--fg-primary)] tabular">
                  {videoBytes} → {rlBytes}
                </span>
                ).
              </p>
            </div>
            <SchematicCompile />
          </article>

          <article className="flex flex-col justify-between border-t border-[var(--border-subtle)] py-6 lg:border-t-0 lg:px-8">
            <div>
              <span className="font-mono text-[11px] font-medium text-[var(--accent)]">02</span>
              <h3 className="font-editorial mt-2 text-[22px] leading-snug text-[var(--fg-primary)]">Self-heal with Cypher 25</h3>
              <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--fg-secondary)]">
                Structural graph invariants catch impossible contacts and missing resets after VLM extraction
                {heal ? (
                  <>
                    {" "}
                    (
                    <span className="font-mono text-[12px] text-[var(--fg-primary)] tabular">
                      {heal.anomalies_before} → {heal.anomalies_after}
                    </span>{" "}
                    anomalies)
                  </>
                ) : null}
                , recording every repair as an auditable <code className="font-mono text-[12px]">:Correction</code> node.
              </p>
            </div>
            <SchematicSelfHeal />
          </article>

          <article className="flex flex-col justify-between border-t border-[var(--border-subtle)] py-6 lg:border-t-0 lg:pl-8">
            <div>
              <span className="font-mono text-[11px] font-medium text-[var(--accent)]">03</span>
              <h3 className="font-editorial mt-2 text-[22px] leading-snug text-[var(--fg-primary)]">One file for every agent</h3>
              <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--fg-secondary)]">
                Query the same <code className="font-mono text-[12px]">.rl</code> file offline from Claude Code via MCP, from the CLI, or in this
                browser via WASM with zero query tokens
                {benchSummary ? (
                  <>
                    {" "}
                    (
                    <span className="font-mono text-[12px] font-medium text-[var(--fg-primary)] tabular">
                      {benchSummary.relateAcc}
                    </span>{" "}
                    accuracy at <span className="font-mono text-[12px] text-[var(--fg-primary)] tabular">{benchSummary.relateP50}</span>).
                  </>
                ) : (
                  "."
                )}
              </p>
            </div>
            <SchematicAgents />
          </article>
        </div>
      </div>
    </section>
  );
}
