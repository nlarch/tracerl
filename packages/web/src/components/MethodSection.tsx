import { fmtBytes } from "../lib/time";
import { useApp } from "../store/appStore";

function SchematicCompile() {
  const grid = [];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      grid.push({ x: 20 + c * 11, y: 24 + r * 11, hot: r + c === 4 || r === 2, delay: `${(c * 0.25 + r * 0.1).toFixed(2)}s` });
    }
  }
  return (
    <svg viewBox="0 0 288 106" className="mt-5 h-[106px] w-full" aria-hidden="true">
      <rect x="8" y="12" width="68" height="72" rx="4" fill="#FFFFFF" stroke="#D2D0C8" strokeWidth="1" />
      {grid.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={p.hot ? 2.3 : 1.5} fill={p.hot ? "#0D0F12" : "#B5B2A8"}>
          {p.hot && <animate attributeName="opacity" values="0.35;1;0.35" dur="2.4s" begin={p.delay} repeatCount="indefinite" />}
        </circle>
      ))}

      <path id="m1-top" d="M 76 32 C 110 32, 114 48, 146 48" fill="none" stroke="#B5B2A8" strokeWidth="1.1" />
      <path id="m1-bot" d="M 76 64 C 110 64, 114 48, 146 48" fill="none" stroke="#B5B2A8" strokeWidth="1.1" />

      <circle r="2.4" fill="#015E87">
        <animateMotion dur="2.4s" repeatCount="indefinite">
          <mpath href="#m1-top" />
        </animateMotion>
      </circle>
      <circle r="2.4" fill="#015E87">
        <animateMotion dur="2.4s" begin="1.1s" repeatCount="indefinite">
          <mpath href="#m1-bot" />
        </animateMotion>
      </circle>

      <circle cx="164" cy="48" r="18" fill="none" stroke="#015E87" strokeWidth="1" className="animate-pulse-ring" />
      <circle cx="164" cy="48" r="18" fill="#EDF6FA" stroke="#015E87" strokeWidth="1.35" />
      <text x="164" y="51.5" textAnchor="middle" fill="#015E87" className="font-mono text-[10.5px] font-semibold">
        .rl
      </text>

      <path id="m1-out1" d="M 182 48 L 218 28" stroke="#9C9A90" strokeWidth="1.1" fill="none" />
      <path id="m1-out2" d="M 182 48 L 218 68" stroke="#9C9A90" strokeWidth="1.1" fill="none" />
      <line x1="230" y1="28" x2="258" y2="48" stroke="#9C9A90" strokeWidth="1.1" />
      <line x1="230" y1="68" x2="258" y2="48" stroke="#9C9A90" strokeWidth="1.1" />

      <circle r="2" fill="#3B62C4">
        <animateMotion dur="2.1s" begin="0.5s" repeatCount="indefinite">
          <mpath href="#m1-out1" />
        </animateMotion>
      </circle>
      <circle r="2" fill="#2E7D52">
        <animateMotion dur="2.1s" begin="1.3s" repeatCount="indefinite">
          <mpath href="#m1-out2" />
        </animateMotion>
      </circle>

      <circle cx="224" cy="26" r="8" fill="#EEF2FD" stroke="#3B62C4" strokeWidth="1.3" />
      <circle cx="224" cy="70" r="8" fill="#EBF7F0" stroke="#2E7D52" strokeWidth="1.3" />
      <circle cx="264" cy="48" r="8" fill="#FDECEB" stroke="#D63D2E" strokeWidth="1.3" />
    </svg>
  );
}

function SchematicSelfHeal() {
  return (
    <svg viewBox="0 0 288 106" className="mt-5 h-[106px] w-full" aria-hidden="true">
      <rect x="8" y="18" width="68" height="24" rx="3" fill="#FFFFFF" stroke="#D2D0C8" strokeWidth="1" />
      <text x="42" y="33" textAnchor="middle" fill="#3B4048" className="font-mono text-[9px]">
        RAW VLM
      </text>
      <rect x="8" y="56" width="68" height="24" rx="3" fill="#FDECEB" stroke="#E8B4AE" strokeWidth="1" />
      <text x="42" y="71" textAnchor="middle" fill="#A3261B" className="font-mono text-[9px]">
        ANOMALY
      </text>

      <path id="m2-raw" d="M 76 30 C 104 30, 104 49, 126 49" fill="none" stroke="#B5B2A8" strokeWidth="1.1" />
      <path id="m2-bad" d="M 76 68 C 104 68, 104 49, 126 49" fill="none" stroke="#D63D2E" strokeWidth="1.2" strokeDasharray="3 2" />
      <path id="m2-out" d="M 186 49 L 210 49" fill="none" stroke="#015E87" strokeWidth="1.3" />

      <circle r="2.4" fill="#D63D2E">
        <animateMotion dur="2.6s" repeatCount="indefinite">
          <mpath href="#m2-bad" />
        </animateMotion>
      </circle>
      <circle r="2.4" fill="#015E87">
        <animateMotion dur="2.6s" begin="1.3s" repeatCount="indefinite">
          <mpath href="#m2-out" />
        </animateMotion>
      </circle>

      <polygon points="156,26 186,49 156,72 126,49" fill="#FFFFFF" stroke="#0D0F12" strokeWidth="1.25" />
      <text x="156" y="52" textAnchor="middle" fill="#0D0F12" className="font-mono text-[8.5px] font-semibold">
        CYPHER
      </text>

      <rect x="210" y="35" width="70" height="28" rx="14" fill="#EDF6FA" stroke="#015E87" strokeWidth="1.3" />
      <text x="245" y="52" textAnchor="middle" fill="#015E87" className="font-mono text-[9px] font-semibold">
        :Correction
      </text>
    </svg>
  );
}

function SchematicAgents() {
  return (
    <svg viewBox="0 0 288 106" className="mt-5 h-[106px] w-full" aria-hidden="true">
      <circle cx="38" cy="52" r="20" fill="none" stroke="#015E87" strokeWidth="1" className="animate-pulse-ring" />
      <circle cx="38" cy="52" r="20" fill="#0D0F12" />
      <text x="38" y="55.5" textAnchor="middle" fill="#7CE3EA" className="font-mono text-[10.5px] font-semibold">
        .rl
      </text>

      <path id="m3-mcp" d="M 58 52 C 98 52, 102 22, 136 22" fill="none" stroke="#B5B2A8" strokeWidth="1.1" />
      <path id="m3-wasm" d="M 58 52 L 136 52" fill="none" stroke="#015E87" strokeWidth="1.3" />
      <path id="m3-cli" d="M 58 52 C 98 52, 102 82, 136 82" fill="none" stroke="#B5B2A8" strokeWidth="1.1" />

      <circle r="2.3" fill="#0D0F12">
        <animateMotion dur="2.2s" begin="0s" repeatCount="indefinite">
          <mpath href="#m3-mcp" />
        </animateMotion>
      </circle>
      <circle r="2.5" fill="#015E87">
        <animateMotion dur="1.9s" begin="0.5s" repeatCount="indefinite">
          <mpath href="#m3-wasm" />
        </animateMotion>
      </circle>
      <circle r="2.3" fill="#0D0F12">
        <animateMotion dur="2.2s" begin="1.0s" repeatCount="indefinite">
          <mpath href="#m3-cli" />
        </animateMotion>
      </circle>

      <rect x="136" y="11" width="142" height="22" rx="3" fill="#FFFFFF" stroke="#D2D0C8" strokeWidth="1" />
      <text x="146" y="25" fill="#0D0F12" className="font-mono text-[9.5px]">
        Claude / Cursor · MCP
      </text>
      <rect x="136" y="41" width="142" height="22" rx="3" fill="#EDF6FA" stroke="#015E87" strokeWidth="1.2" />
      <text x="146" y="55" fill="#014666" className="font-mono text-[9.5px] font-semibold">
        Browser · Relate WASM
      </text>
      <rect x="136" y="71" width="142" height="22" rx="3" fill="#FFFFFF" stroke="#D2D0C8" strokeWidth="1" />
      <text x="146" y="85" fill="#0D0F12" className="font-mono text-[9.5px]">
        Local CLI · Cypher 25
      </text>
    </svg>
  );
}

/**
 * Tight, visual-first 01 / 02 / 03 method strip with live kinetic schematics.
 */
export function MethodSection() {
  const { cartridge, benchSummary } = useApp();
  const m = cartridge?.manifest;
  const videoBytes = m?.video?.bytes ? fmtBytes(m.video.bytes) : "265 MB";
  const rlBytes = m?.artifacts.rl_bytes ? fmtBytes(m.artifacts.rl_bytes) : "11.5 MB";
  const heal = m?.healing;

  return (
    <section id="method" className="mx-auto w-full max-w-[1320px] scroll-mt-16 px-5 pb-12 lg:px-8 lg:pb-14">
      <div className="border-t border-[var(--fg-primary)] pt-7">
        <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-editorial text-[28px] leading-[1.15] font-normal tracking-[-0.015em] text-[var(--fg-primary)] sm:text-[34px]">
            How a video becomes agent memory.
          </h2>
          <span className="text-[13px] text-[var(--fg-secondary)]">General pipeline · shown live below on robotic surgery</span>
        </div>

        <div className="grid border-t border-[var(--border-subtle)] lg:grid-cols-3 lg:divide-x lg:divide-[var(--border-subtle)]">
          <article className="group flex flex-col justify-between py-5 transition-colors hover:bg-[var(--surface-1)]/60 lg:px-6 lg:first:pl-0">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-medium text-[var(--accent)]">01</span>
                <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular">
                  {videoBytes} → {rlBytes}
                </span>
              </div>
              <h3 className="font-editorial mt-1.5 text-[21px] leading-snug text-[var(--fg-primary)]">Compile .mp4 into .rl</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--fg-secondary)]">
                Multi-camera windows compress into entities, physical contacts, and state resets inside one local Relate file.
              </p>
            </div>
            <SchematicCompile />
          </article>

          <article className="group flex flex-col justify-between border-t border-[var(--border-subtle)] py-5 transition-colors hover:bg-[var(--surface-1)]/60 lg:border-t-0 lg:px-6">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-medium text-[var(--accent)]">02</span>
                {heal && (
                  <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular">
                    {heal.anomalies_before} → {heal.anomalies_after} anomalies
                  </span>
                )}
              </div>
              <h3 className="font-editorial mt-1.5 text-[21px] leading-snug text-[var(--fg-primary)]">Self-heal with Cypher 25</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--fg-secondary)]">
                Graph invariants detect impossible contacts and record every repair as an auditable <code className="font-mono text-[12px]">:Correction</code> node.
              </p>
            </div>
            <SchematicSelfHeal />
          </article>

          <article className="group flex flex-col justify-between border-t border-[var(--border-subtle)] py-5 transition-colors hover:bg-[var(--surface-1)]/60 lg:border-t-0 lg:pl-6">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-medium text-[var(--accent)]">03</span>
                {benchSummary && (
                  <span className="font-mono text-[11px] text-[#1f5c3b] tabular">
                    {benchSummary.relateAcc} · {benchSummary.relateP50}
                  </span>
                )}
              </div>
              <h3 className="font-editorial mt-1.5 text-[21px] leading-snug text-[var(--fg-primary)]">One file for every agent</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--fg-secondary)]">
                Claude Code (MCP), CLI, and browser WASM query the same offline <code className="font-mono text-[12px]">.rl</code> graph with zero query tokens.
              </p>
            </div>
            <SchematicAgents />
          </article>
        </div>
      </div>
    </section>
  );
}
