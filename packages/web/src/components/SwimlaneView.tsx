import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { classifyContacts, EDGE_STYLE, type EdgeState } from "../domain/analysis";
import type { EntityKind, SeedContact, SeedEntity } from "../domain/schema";
import { RESET_TYPES } from "../domain/schema";
import { mmss } from "../lib/time";
import { useApp } from "../store/appStore";

const KIND_ORDER: EntityKind[] = ["Actor", "Equipment", "Instrument"];
const ROW_H = 34;
const GROUP_H = 20;
const LABEL_W = 168;
const AXIS_H = 26;
const PHASE_H = 18;
const PAD_R = 16;

interface Row {
  entity: SeedEntity;
  y: number;
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(960);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setW(Math.max(560, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function niceStep(durationMs: number, widthPx: number): number {
  const target = durationMs / Math.max(1, widthPx / 90);
  const steps = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].map((s) => s * 1000);
  return steps.find((s) => s >= target) ?? 3600000;
}

export function SwimlaneView() {
  const { cartridge, analysis, scenario, scenarioAnalysis, selectedEventId, selectEvent, highlight } = useApp();
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);

  const layout = useMemo(() => {
    if (!cartridge) return null;
    const rows: Row[] = [];
    const groups: { kind: EntityKind; y: number }[] = [];
    let y = AXIS_H + PHASE_H;
    for (const kind of KIND_ORDER) {
      const ents = cartridge.seed.entities.filter((e) => e.kind === kind);
      if (ents.length === 0) continue;
      groups.push({ kind, y });
      y += GROUP_H;
      for (const entity of ents) {
        rows.push({ entity, y });
        y += ROW_H;
      }
    }
    return { rows, groups, height: y + 8 };
  }, [cartridge]);

  if (!cartridge || !analysis || !layout) return null;
  const { seed } = cartridge;
  const duration = seed.cartridge.duration_ms;
  const plotW = width - LABEL_W - PAD_R;
  const x = (t: number): number => LABEL_W + (t / duration) * plotW;
  const rowY = new Map(layout.rows.map((r) => [r.entity.id, r.y + ROW_H / 2]));
  const states = classifyContacts(seed, analysis, scenarioAnalysis, scenarioAnalysis ? scenario : null);
  const view = scenarioAnalysis ?? analysis;
  const chain = new Set(view.contaminated.flatMap((c) => c.witness_chain));
  // Hop number of each chain event (0 = breach origin), from the witness chains.
  const hopOf = new Map<string, number>();
  for (const c of view.contaminated) c.witness_chain.forEach((id, i) => hopOf.set(id, Math.min(i, hopOf.get(id) ?? i)));
  const step = niceStep(duration, plotW);
  const ticks: number[] = [];
  for (let t = 0; t <= duration; t += step) ticks.push(t);
  const phases = seed.events.filter((e) => e.type === "PHASE");
  const markers = seed.events.filter((e) => RESET_TYPES.includes(e.type) || e.type === "BREACH_SUSPECT");
  const virtual = scenario.virtual_resets;

  // Contaminated intervals per entity (until next real or virtual reset).
  const contaminatedBands = view.contaminated.map((c) => {
    const ent = seed.entities.find((e) => e.id === c.entity);
    const resets = [...(ent?.reset_ms ?? []), ...virtual.filter((v) => v.entity === c.entity).map((v) => v.t_ms)].sort(
      (a, b) => a - b,
    );
    const end = resets.find((r) => r > c.contaminated_at_ms) ?? duration;
    return { id: c.entity, from: c.contaminated_at_ms, to: end };
  });

  const order: EdgeState[] = ["sterile", "nonsterile", "cut", "saved", "propagation", "breach"];
  const contacts = [...seed.contacts].sort(
    (a, b) => order.indexOf(states.get(a) ?? "sterile") - order.indexOf(states.get(b) ?? "sterile"),
  );
  const selected = selectedEventId;
  const selT = seed.events.find((e) => e.id === selected)?.t_ms;

  const edgeTitle = (c: SeedContact, s: EdgeState): string => {
    const ev = seed.events.find((e) => e.id === c.event_id);
    return `${mmss(c.t_ms)} · ${EDGE_STYLE[s].label}\n${c.from} ↔ ${c.to}\n${ev?.description ?? ""}`;
  };

  return (
    <section className="min-w-0 rounded-xl border border-slate-800 bg-slate-900/40" aria-label="Causal swimlane">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-800 px-3 py-2">
        <h2 className="text-sm font-semibold text-slate-200">Causal swimlane</h2>
        <span className="text-xs text-slate-400">click any contact for its provenance</span>
        {scenarioAnalysis && (
          <span className="rounded-full bg-teal-500/15 px-2 py-0.5 text-[11px] font-semibold text-teal-300 ring-1 ring-teal-500/40" data-testid="scenario-banner">
            What-If scenario: {scenario.cut.length} cut · {scenario.virtual_resets.length} virtual reset
          </span>
        )}
        <Legend />
      </div>
      <div ref={wrapRef} className="w-full overflow-x-auto">
        <svg
          width={width}
          height={layout.height}
          role="img"
          aria-label="Timeline of entity contacts coloured by sterility state"
          data-testid="swimlane"
          className="block select-none"
        >
          {/* Axis */}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={AXIS_H - 4} y2={layout.height} stroke="#1e293b" />
              <text x={x(t)} y={AXIS_H - 10} textAnchor="middle" className="fill-slate-400 font-mono text-[10px]">
                {mmss(t)}
              </text>
            </g>
          ))}
          {/* Phases */}
          {phases.map((p, i) => {
            const next = phases[i + 1]?.t_ms ?? duration;
            const w = x(next) - x(p.t_ms) - 1;
            const text = p.description.replace(/^Phase:\s*/i, "").replace(/\s+phase\b.*$/i, "");
            const maxChars = Math.floor((w - 8) / 5.6);
            const shown = text.length <= maxChars ? text : maxChars > 3 ? `${text.slice(0, maxChars - 1)}…` : "";
            return (
              <g key={p.id}>
                <rect x={x(p.t_ms)} y={AXIS_H} width={Math.max(0, w)} height={PHASE_H - 4} rx={3} className="fill-slate-800/70">
                  <title>{p.description}</title>
                </rect>
                <text x={x(p.t_ms) + 4} y={AXIS_H + 10} className="pointer-events-none fill-slate-300 text-[10px]">
                  {shown}
                </text>
              </g>
            );
          })}
          {/* Groups + rows */}
          {layout.groups.map((g) => (
            <text key={g.kind} x={8} y={g.y + 14} className="fill-slate-500 text-[10px] font-semibold uppercase tracking-wider">
              {g.kind}
            </text>
          ))}
          {layout.rows.map(({ entity, y }) => {
            const sf = entity.sterile_from_ms;
            return (
              <g key={entity.id} data-entity={entity.id} className="pointer-events-none">
                <rect x={LABEL_W} y={y + 4} width={plotW} height={ROW_H - 8} rx={4} className="fill-slate-800/40" />
                {sf === null ? (
                  <rect x={LABEL_W} y={y + 4} width={plotW} height={ROW_H - 8} rx={4} fill="#3b82f6" opacity={0.1} />
                ) : sf > 0 ? (
                  <rect x={LABEL_W} y={y + 4} width={x(sf) - LABEL_W} height={ROW_H - 8} rx={4} fill="#3b82f6" opacity={0.1} />
                ) : null}
                <text x={16} y={y + ROW_H / 2 + (sf === null ? 0 : 4)} className="fill-slate-200 text-[12px]">
                  <title>{entity.id}</title>
                  {entity.label}
                </text>
                {sf === null && (
                  <text x={16} y={y + ROW_H / 2 + 11} className="fill-blue-300 text-[9px]">
                    never sterile
                  </text>
                )}
              </g>
            );
          })}
          {contaminatedBands.map((b) => {
            const cy = rowY.get(b.id);
            if (cy === undefined) return null;
            return (
              <rect
                key={`band-${b.id}`}
                x={x(b.from)}
                y={cy - ROW_H / 2 + 4}
                width={Math.max(2, x(b.to) - x(b.from))}
                height={ROW_H - 8}
                rx={4}
                fill="#f59e0b"
                opacity={0.18}
                data-testid={`band-${b.id}`}
              >
                <title>{`Contaminated from ${mmss(b.from)} until ${b.to >= duration ? "end of video (no reset)" : `reset at ${mmss(b.to)}`}`}</title>
              </rect>
            );
          })}
          {/* Reset & suspect markers */}
          {markers.map((ev) => {
            const who = ev.type === "REGLOVE" || ev.type === "REGOWN" || ev.type === "BREACH_SUSPECT" ? ev.actor : ev.targets[0];
            const cy = who ? rowY.get(who) : undefined;
            if (cy === undefined) return null;
            const isSuspect = ev.type === "BREACH_SUSPECT";
            return (
              <g key={ev.id} className="cursor-pointer" onClick={() => selectEvent(ev.id)} data-event={ev.id}>
                <title>{`${mmss(ev.t_ms)} · ${ev.type}\n${ev.description}`}</title>
                <rect
                  x={x(ev.t_ms) - 5}
                  y={cy - 5}
                  width={10}
                  height={10}
                  transform={`rotate(45 ${x(ev.t_ms)} ${cy})`}
                  fill={isSuspect ? "#ef4444" : "#a78bfa"}
                  stroke={selected === ev.id ? "#fff" : "#0f172a"}
                  strokeWidth={1.5}
                />
                {!isSuspect && (
                  <text x={x(ev.t_ms) + 8} y={cy - 7} className="fill-violet-300 text-[9px] font-semibold">
                    ↺ {ev.type}
                  </text>
                )}
              </g>
            );
          })}
          {virtual.map((v) => {
            const cy = rowY.get(v.entity);
            if (cy === undefined) return null;
            return (
              <g key={`v-${v.entity}-${v.t_ms}`}>
                <circle cx={x(v.t_ms)} cy={cy} r={6} fill="none" stroke="#2dd4bf" strokeWidth={2} strokeDasharray="2 2" />
                <text x={x(v.t_ms) + 8} y={cy - 7} className="fill-teal-300 text-[9px] font-semibold">
                  ↺ virtual reset
                </text>
              </g>
            );
          })}
          {/* Selection cursor */}
          {selT !== undefined && (
            <line x1={x(selT)} x2={x(selT)} y1={AXIS_H} y2={layout.height} stroke="#e2e8f0" strokeOpacity={0.35} strokeDasharray="3 3" />
          )}
          {/* Contacts */}
          {contacts.map((c, i) => {
            const s = states.get(c) ?? "sterile";
            const y1 = rowY.get(c.from);
            const y2 = rowY.get(c.to);
            if (y1 === undefined || y2 === undefined) return null;
            const cx = x(c.t_ms);
            const color = EDGE_STYLE[s].color;
            const inChain = chain.has(c.event_id) && (s === "breach" || s === "propagation");
            const isSel = selected === c.event_id;
            const isHi = highlight.has(c.event_id) || hover === c.event_id;
            const strong = s === "breach" || s === "propagation" || s === "saved";
            return (
              <g
                key={`${c.event_id}-${i}`}
                className="cursor-pointer outline-none"
                tabIndex={0}
                role="button"
                aria-label={`${mmss(c.t_ms)} ${EDGE_STYLE[s].label}: ${c.from} and ${c.to}`}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && selectEvent(c.event_id)}
                onFocus={() => setHover(c.event_id)}
                onBlur={() => setHover(null)}
                onClick={() => selectEvent(c.event_id)}
                onMouseEnter={() => setHover(c.event_id)}
                onMouseLeave={() => setHover(null)}
                data-testid="contact-edge"
                data-event={c.event_id}
                data-state={s}
              >
                <title>{edgeTitle(c, s)}</title>
                <rect x={cx - 7} y={Math.min(y1, y2) - 6} width={14} height={Math.abs(y2 - y1) + 12} fill="transparent" data-testid="edge-hit" />
                {(isSel || isHi) && <line x1={cx} x2={cx} y1={y1} y2={y2} stroke="#fff" strokeOpacity={0.35} strokeWidth={8} strokeLinecap="round" />}
                <line
                  x1={cx}
                  x2={cx}
                  y1={y1}
                  y2={y2}
                  stroke={color}
                  strokeWidth={strong ? 3 : 1.75}
                  strokeOpacity={strong || isSel ? 1 : 0.75}
                  strokeDasharray={s === "cut" ? "4 3" : undefined}
                  className={inChain ? "edge-flow" : undefined}
                />
                <circle cx={cx} cy={y1} r={strong ? 5 : 3.5} fill={color} stroke="#020617" strokeWidth={1.5} />
                <circle cx={cx} cy={y2} r={strong ? 5 : 3.5} fill={color} stroke="#020617" strokeWidth={1.5} />
                {s === "breach" && (
                  <text x={cx + 7} y={Math.min(y1, y2) - 8} className="fill-red-400 text-[10px] font-bold">
                    BREACH {mmss(c.t_ms)}
                  </text>
                )}
                {s === "propagation" && hopOf.has(c.event_id) && (
                  <g>
                    <circle cx={cx + 11} cy={(y1 + y2) / 2} r={7} fill="#f59e0b" />
                    <text x={cx + 11} y={(y1 + y2) / 2 + 3.5} textAnchor="middle" className="fill-slate-950 text-[10px] font-bold">
                      {hopOf.get(c.event_id)}
                    </text>
                  </g>
                )}
                {s === "cut" && (
                  <text x={cx + 6} y={(y1 + y2) / 2} className="fill-slate-400 text-[10px] font-bold">
                    ✂
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}

function Legend() {
  const items: EdgeState[] = ["sterile", "nonsterile", "breach", "propagation", "saved", "cut"];
  return (
    <ul className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300" data-testid="swimlane-legend">
      {items.map((s) => (
        <li key={s} className="flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: EDGE_STYLE[s].color }} />
          {EDGE_STYLE[s].label}
        </li>
      ))}
      <li className="flex items-center gap-1">
        <span className="inline-block h-2.5 w-2.5 rotate-45 bg-violet-400" />
        Reset
      </li>
      <li className="flex items-center gap-1">
        <span className="inline-block h-2.5 w-4 rounded-sm bg-amber-500/30" />
        Contaminated
      </li>
    </ul>
  );
}
