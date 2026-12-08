import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { classifyContacts, EDGE_STYLE, type EdgeState } from "../domain/analysis";
import type { EntityKind, SeedContact, SeedEntity } from "../domain/schema";
import { RESET_TYPES } from "../domain/schema";
import { mmss, plural } from "../lib/time";
import { focusWindow, useApp, type TimeWindow } from "../store/appStore";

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
  const { cartridge, analysis, scenario, scenarioAnalysis, selectedEventId, selectEvent, highlight, viewWindow, setViewWindow, laneFilter, setLaneFilter } =
    useApp();
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);

  const activeEntityIds = useMemo(() => {
    const s = new Set<string>();
    if (!cartridge) return s;
    for (const c of cartridge.seed.contacts) {
      s.add(c.from);
      s.add(c.to);
    }
    for (const e of cartridge.seed.events) {
      if (RESET_TYPES.includes(e.type) || e.type === "BREACH_SUSPECT") {
        if (e.actor) s.add(e.actor);
        for (const t of e.targets) s.add(t);
      }
    }
    return s;
  }, [cartridge]);

  const inactiveCount = useMemo(() => {
    if (!cartridge) return 0;
    return cartridge.seed.entities.filter((e) => !activeEntityIds.has(e.id)).length;
  }, [cartridge, activeEntityIds]);

  const layout = useMemo(() => {
    if (!cartridge) return null;
    const hideUnused = !showInactive && inactiveCount >= 3;
    const rows: Row[] = [];
    const groups: { kind: EntityKind; y: number }[] = [];
    let y = AXIS_H + PHASE_H;
    for (const kind of KIND_ORDER) {
      const ents = cartridge.seed.entities.filter((e) => e.kind === kind && (!hideUnused || activeEntityIds.has(e.id)));
      if (ents.length === 0) continue;
      groups.push({ kind, y });
      y += GROUP_H;
      for (const entity of ents) {
        rows.push({ entity, y });
        y += ROW_H;
      }
    }
    return { rows, groups, height: y + 8 };
  }, [cartridge, showInactive, inactiveCount, activeEntityIds]);

  if (!cartridge || !analysis || !layout) return null;
  const { seed } = cartridge;
  const duration = seed.cartridge.duration_ms;
  const plotW = width - LABEL_W - PAD_R;
  const win: TimeWindow = viewWindow.to > viewWindow.from ? viewWindow : { from: 0, to: duration };
  const span = win.to - win.from;
  const x = (t: number): number => LABEL_W + ((t - win.from) / span) * plotW;
  const inWin = (t: number): boolean => t >= win.from && t <= win.to;
  const zoomed = span < duration - 1;
  const rowY = new Map(layout.rows.map((r) => [r.entity.id, r.y + ROW_H / 2]));
  const states = classifyContacts(seed, analysis, scenarioAnalysis, scenarioAnalysis ? scenario : null);
  const view = scenarioAnalysis ?? analysis;
  const chain = new Set(view.contaminated.flatMap((c) => c.witness_chain));
  // Hop number of each chain event (0 = breach origin), from the witness chains.
  const hopOf = new Map<string, number>();
  for (const c of view.contaminated) c.witness_chain.forEach((id, i) => hopOf.set(id, Math.min(i, hopOf.get(id) ?? i)));
  const step = niceStep(span, plotW);
  const ticks: number[] = [];
  for (let t = Math.ceil(win.from / step) * step; t <= win.to; t += step) ticks.push(t);
  const phases = seed.events.filter((e) => e.type === "PHASE");
  const markers = seed.events.filter((e) => (RESET_TYPES.includes(e.type) || e.type === "BREACH_SUSPECT") && inWin(e.t_ms));
  // Text labels only when markers are sparse enough to stay readable.
  const showMarkerLabels = markers.length <= Math.max(6, plotW / 70);
  const healedIds = new Set(seed.events.filter((e) => e.healed).map((e) => e.id));
  const correctionOf = new Map(seed.corrections.map((c) => [c.target_event_id, c]));
  const healedMarkers = seed.events.filter((e) => e.healed && inWin(e.t_ms));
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

  const order: EdgeState[] = ["sterile", "nonsterile", "cut", "saved", "protocol", "propagation", "breach"];
  const critical = new Set<string>(view.protocol.map((p) => p.event_id));
  const keep = (c: SeedContact): boolean => {
    if (!inWin(c.t_ms)) return false;
    if (laneFilter === "all") return true;
    const st = states.get(c);
    return st === "breach" || st === "propagation" || st === "protocol" || st === "saved" || st === "cut" || critical.has(c.event_id) || c.event_id === selectedEventId || highlight.has(c.event_id);
  };
  const visible = seed.contacts.filter(keep);
  const contacts = visible.sort((a, b) => order.indexOf(states.get(a) ?? "sterile") - order.indexOf(states.get(b) ?? "sterile"));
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
            What-If: {plural(scenario.cut.length, "cut")} · {plural(scenario.virtual_resets.length, "virtual reset")}
            {(scenario.virtual_breaches?.length ?? 0) > 0 && ` · ${plural(scenario.virtual_breaches?.length ?? 0, "simulated breach", "simulated breaches")}`}
          </span>
        )}
        <Legend healed={healedIds.size > 0} />
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 px-3 py-1.5 text-[11px]" data-testid="swimlane-toolbar">
        <div className="inline-flex overflow-hidden rounded-md ring-1 ring-slate-700" role="group" aria-label="Contacts shown">
          {(["chain", "all"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setLaneFilter(f)}
              aria-pressed={laneFilter === f}
              data-testid={`lane-filter-${f}`}
              className={`px-2 py-0.5 ${laneFilter === f ? "bg-sky-500/20 text-sky-200" : "text-slate-400 hover:text-slate-200"}`}
            >
              {f === "chain" ? "Causal chain" : "All contacts"}
            </button>
          ))}
        </div>
        <span className="text-slate-500" data-testid="lane-count">
          {contacts.length} of {seed.contacts.length} contacts · {mmss(win.from)}–{mmss(win.to)}
        </span>
        {inactiveCount >= 3 && (
          <button
            type="button"
            onClick={() => setShowInactive((v) => !v)}
            className="rounded px-2 py-0.5 text-slate-400 ring-1 ring-slate-700 hover:bg-slate-800 hover:text-slate-200"
            data-testid="toggle-inactive-lanes"
          >
            {showInactive ? `Hide inactive (${inactiveCount})` : `Show inactive (${inactiveCount})`}
          </button>
        )}
        <div className="ml-auto inline-flex items-center gap-1">
          <ZoomBtn label="Focus chain" testId="zoom-focus" onClick={() => setViewWindow(focusWindow(view, duration))} />
          <ZoomBtn label="−" title="Zoom out" testId="zoom-out" onClick={() => setViewWindow({ from: win.from - span / 2, to: win.to + span / 2 })} />
          <ZoomBtn label="+" title="Zoom in" testId="zoom-in" onClick={() => setViewWindow({ from: win.from + span / 4, to: win.to - span / 4 })} />
          <ZoomBtn label="Whole video" testId="zoom-all" onClick={() => setViewWindow({ from: 0, to: duration })} />
        </div>
      </div>
      <Overview
        seed={seed}
        win={win}
        width={width}
        chain={chain}
        breaches={new Set(view.breaches.map((b) => b.event_id))}
        healed={healedIds}
        selectedT={seed.events.find((e) => e.id === selectedEventId)?.t_ms}
        onMove={(w) => setViewWindow(w)}
      />
      <div
        ref={wrapRef}
        className="w-full overflow-x-auto"
        onWheel={(e) => {
          if (!(e.ctrlKey || e.metaKey || e.shiftKey)) return;
          e.preventDefault();
          if (e.shiftKey) {
            const d = (e.deltaY + e.deltaX) * (span / plotW);
            setViewWindow({ from: win.from + d, to: win.to + d });
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          const tAt = win.from + ((e.clientX - rect.left - LABEL_W) / plotW) * span;
          const k = e.deltaY > 0 ? 1.25 : 0.8;
          setViewWindow({ from: tAt - (tAt - win.from) * k, to: tAt + (win.to - tAt) * k });
        }}
      >
        <svg
          width={width}
          height={layout.height}
          role="img"
          aria-label="Timeline of entity contacts coloured by sterility state"
          data-testid="swimlane"
          className="block select-none"
          data-zoomed={zoomed ? "true" : "false"}
        >
          <defs>
            <clipPath id="plot-clip">
              <rect x={LABEL_W - 8} y={0} width={plotW + 16} height={layout.height} />
            </clipPath>
          </defs>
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
          <g clipPath="url(#plot-clip)">
          {phases.map((p, i) => {
            const next = phases[i + 1]?.t_ms ?? duration;
            if (next < win.from || p.t_ms > win.to) return null;
            const left = Math.max(x(p.t_ms), LABEL_W);
            const w = Math.min(x(next), LABEL_W + plotW) - left - 1;
            const text = p.description.replace(/^Phase:\s*/i, "").replace(/\s+phase\b.*$/i, "");
            const maxChars = Math.floor((w - 8) / 5.6);
            const shown = text.length <= maxChars ? text : maxChars > 3 ? `${text.slice(0, maxChars - 1)}…` : "";
            return (
              <g key={p.id}>
                <rect x={left} y={AXIS_H} width={Math.max(0, w)} height={PHASE_H - 4} rx={3} className="fill-slate-800/70">
                  <title>{p.description}</title>
                </rect>
                <text x={left + 4} y={AXIS_H + 10} className="pointer-events-none fill-slate-300 text-[10px]">
                  {shown}
                </text>
              </g>
            );
          })}
          </g>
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
                ) : sf > win.from ? (
                  <rect x={LABEL_W} y={y + 4} width={Math.min(plotW, x(sf) - LABEL_W)} height={ROW_H - 8} rx={4} fill="#3b82f6" opacity={0.1} />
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
          <g clipPath="url(#plot-clip)">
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
          {/* Reset & suspect markers (collision-guarded text labels) */}
          {(() => {
            const lastLabelXByRow = new Map<string, number>();
            return markers.map((ev) => {
              const who = ev.type === "REGLOVE" || ev.type === "REGOWN" || ev.type === "BREACH_SUSPECT" ? ev.actor : ev.targets[0];
              const cy = who ? rowY.get(who) : undefined;
              if (cy === undefined || !who) return null;
              const isSuspect = ev.type === "BREACH_SUSPECT";
              const mx = x(ev.t_ms);
              const prevX = lastLabelXByRow.get(who) ?? -Infinity;
              const canLabel = !isSuspect && showMarkerLabels && mx - prevX >= 72;
              if (canLabel) lastLabelXByRow.set(who, mx);
              return (
                <g key={ev.id} className="cursor-pointer" onClick={() => selectEvent(ev.id)} data-event={ev.id}>
                  <title>{`${mmss(ev.t_ms)} · ${ev.type}\n${ev.description}`}</title>
                  <rect
                    x={mx - 5}
                    y={cy - 5}
                    width={10}
                    height={10}
                    transform={`rotate(45 ${mx} ${cy})`}
                    fill={isSuspect ? "#ef4444" : "#14b8a6"}
                    stroke={selected === ev.id ? "#fff" : "#080b10"}
                    strokeWidth={1.5}
                  />
                  {canLabel && (
                    <text x={mx + 8} y={cy - 7} className="fill-teal-300 text-[9px] font-semibold">
                      ↺ {ev.type}
                    </text>
                  )}
                </g>
              );
            });
          })()}
          {healedMarkers.map((ev) => {
            const cy = ev.actor ? rowY.get(ev.actor) : ev.targets[0] ? rowY.get(ev.targets[0]) : undefined;
            if (cy === undefined) return null;
            const fix = correctionOf.get(ev.id);
            return (
              <g key={`heal-${ev.id}`} className="cursor-pointer" onClick={() => selectEvent(ev.id)} data-testid="healed-marker" data-event={ev.id}>
                <title>{`${mmss(ev.t_ms)} · corrected by Self-Healing${fix ? ` (${fix.anomaly_type}, pass ${fix.pass})` : ""}\n${fix?.rationale ?? ev.description}`}</title>
                <circle cx={x(ev.t_ms)} cy={cy} r={8} fill="#22d3ee" fillOpacity={0.12} stroke="#22d3ee" strokeWidth={2} />
                <text x={x(ev.t_ms)} y={cy - 11} textAnchor="middle" className="fill-cyan-300 text-[10px] font-bold">
                  ✚
                </text>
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
            const healed = healedIds.has(c.event_id);
            const strong = s === "breach" || s === "propagation" || s === "saved" || s === "protocol";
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
                data-healed={healed ? "true" : undefined}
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
                {healed && <circle cx={cx} cy={Math.min(y1, y2) - 9} r={3} fill="#22d3ee" />}
                {s === "cut" && (
                  <text x={cx + 6} y={(y1 + y2) / 2} className="fill-slate-400 text-[10px] font-bold">
                    ✂
                  </text>
                )}
              </g>
            );
          })}
          </g>
        </svg>
      </div>
    </section>
  );
}

function ZoomBtn({ label, title, testId, onClick }: { label: string; title?: string; testId: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      title={title ?? label}
      data-testid={testId}
      className="rounded px-2 py-0.5 text-slate-300 ring-1 ring-slate-700 hover:bg-slate-800 focus-visible:outline focus-visible:outline-sky-400"
    >
      {label}
    </button>
  );
}

const OV_H = 30;

/** Whole-video overview: contact density, breaches, chain hops, healed events, and a draggable window. */
function Overview(props: {
  seed: { cartridge: { duration_ms: number }; contacts: SeedContact[]; events: { id: string; t_ms: number; type: string }[] };
  win: TimeWindow;
  width: number;
  chain: Set<string>;
  breaches: Set<string>;
  healed: Set<string>;
  selectedT: number | undefined;
  onMove: (w: TimeWindow) => void;
}) {
  const { seed, win, width, chain, breaches, healed, selectedT, onMove } = props;
  const duration = seed.cartridge.duration_ms;
  const plotW = width - LABEL_W - PAD_R;
  const ox = (t: number): number => LABEL_W + (t / duration) * plotW;
  const drag = useRef<{ startX: number; from: number } | null>(null);
  const bins = useMemo(() => {
    const n = Math.max(20, Math.floor(plotW / 4));
    const counts = new Array<number>(n).fill(0);
    for (const c of seed.contacts) counts[Math.min(n - 1, Math.floor((c.t_ms / duration) * n))]! += 1;
    return counts;
  }, [seed, duration, plotW]);
  const maxBin = Math.max(1, ...bins);
  const span = win.to - win.from;
  const toT = (clientX: number, el: SVGSVGElement): number => ((clientX - el.getBoundingClientRect().left - LABEL_W) / plotW) * duration;
  const marks = seed.events.filter((e) => breaches.has(e.id) || chain.has(e.id) || healed.has(e.id));
  return (
    <svg
      width={width}
      height={OV_H}
      className="block cursor-pointer select-none border-b border-slate-800 bg-slate-950/40"
      data-testid="swimlane-overview"
      role="slider"
      aria-label="Swimlane time window"
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={Math.round(win.from)}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onMove({ from: win.from - span / 4, to: win.to - span / 4 });
        if (e.key === "ArrowRight") onMove({ from: win.from + span / 4, to: win.to + span / 4 });
      }}
      onPointerDown={(e) => {
        const t = toT(e.clientX, e.currentTarget);
        if (t < win.from || t > win.to) onMove({ from: t - span / 2, to: t + span / 2 });
        drag.current = { startX: e.clientX, from: t < win.from || t > win.to ? t - span / 2 : win.from };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const dt = ((e.clientX - drag.current.startX) / plotW) * duration;
        onMove({ from: drag.current.from + dt, to: drag.current.from + dt + span });
      }}
      onPointerUp={() => (drag.current = null)}
    >
      <text x={8} y={19} className="fill-slate-500 text-[10px] font-semibold uppercase tracking-wider">
        Overview
      </text>
      {bins.map((b, i) =>
        b === 0 ? null : (
          <rect key={i} x={LABEL_W + (i * plotW) / bins.length} y={OV_H - 4 - (b / maxBin) * 18} width={Math.max(1, plotW / bins.length - 1)} height={(b / maxBin) * 18} fill="#334155" />
        ),
      )}
      {marks.map((e) => (
        <rect
          key={e.id}
          x={ox(e.t_ms) - 1}
          y={breaches.has(e.id) ? 2 : healed.has(e.id) && !chain.has(e.id) ? OV_H - 8 : 6}
          width={2}
          height={breaches.has(e.id) ? OV_H - 4 : 8}
          fill={breaches.has(e.id) ? "#ef4444" : chain.has(e.id) ? "#f59e0b" : "#22d3ee"}
        />
      ))}
      {selectedT !== undefined && <line x1={ox(selectedT)} x2={ox(selectedT)} y1={0} y2={OV_H} stroke="#e2e8f0" strokeOpacity={0.6} />}
      <rect
        x={ox(win.from)}
        y={1}
        width={Math.max(4, ox(win.to) - ox(win.from))}
        height={OV_H - 2}
        rx={3}
        fill="#38bdf8"
        fillOpacity={0.12}
        stroke="#38bdf8"
        strokeOpacity={0.8}
        data-testid="overview-window"
      />
    </svg>
  );
}

function Legend({ healed }: { healed: boolean }) {
  const items: EdgeState[] = ["sterile", "breach", "propagation", "saved"];
  return (
    <ul className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400" data-testid="swimlane-legend">
      {items.map((s) => (
        <li key={s} className="flex items-center gap-1">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: EDGE_STYLE[s].color }} />
          {EDGE_STYLE[s].label}
        </li>
      ))}
      <li className="flex items-center gap-1">
        <span className="inline-block h-2 w-2 rotate-45 bg-teal-400" />
        Reset
      </li>
      {healed && (
        <li className="flex items-center gap-1" data-testid="legend-healed">
          <span className="inline-block h-2 w-2 rounded-full ring-2 ring-cyan-400" />
          Self-healed
        </li>
      )}
    </ul>
  );
}
