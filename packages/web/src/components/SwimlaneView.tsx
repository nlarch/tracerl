import { Crosshair, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { classifyContacts, EDGE_STYLE, type EdgeState } from "../domain/analysis";
import type { EntityKind, SeedContact, SeedEntity } from "../domain/schema";
import { RESET_TYPES } from "../domain/schema";
import { mmss, plural } from "../lib/time";
import { focusWindow, useApp, type TimeWindow } from "../store/appStore";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

const KIND_ORDER: EntityKind[] = ["Actor", "Equipment", "Instrument"];
const ROW_H = 26;
const GROUP_H = 18;
const LABEL_W = 196;
const AXIS_H = 22;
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
  const target = durationMs / Math.max(1, widthPx / 96);
  const steps = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].map((s) => s * 1000);
  return steps.find((s) => s >= target) ?? 3600000;
}

function truncateLabel(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, maxChars - 1)}…`;
}

export function SwimlaneView() {
  const { cartridge, analysis, scenario, scenarioAnalysis, selectedEventId, selectEvent, highlight, viewWindow, setViewWindow, laneFilter, setLaneFilter } =
    useApp();
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);

  const states = useMemo(() => {
    if (!cartridge || !analysis) return new Map<SeedContact, EdgeState>();
    return classifyContacts(cartridge.seed, analysis, scenarioAnalysis, scenarioAnalysis ? scenario : null);
  }, [cartridge, analysis, scenarioAnalysis, scenario]);

  const view = scenarioAnalysis ?? analysis;

  const { win, duration, visibleContacts, markers, healedMarkers, activeEntityIds } = useMemo(() => {
    if (!cartridge || !view) {
      return {
        win: { from: 0, to: 1 },
        duration: 1,
        visibleContacts: [] as SeedContact[],
        markers: [] as typeof cartridge extends null ? never : NonNullable<typeof cartridge>["seed"]["events"],
        healedMarkers: [] as typeof cartridge extends null ? never : NonNullable<typeof cartridge>["seed"]["events"],
        activeEntityIds: new Set<string>(),
      };
    }
    const { seed } = cartridge;
    const dur = seed.cartridge.duration_ms;
    const w: TimeWindow = viewWindow.to > viewWindow.from ? viewWindow : { from: 0, to: dur };
    const inW = (t: number): boolean => t >= w.from && t <= w.to;
    const critical = new Set<string>(view.protocol.map((p) => p.event_id));
    const vis = seed.contacts.filter((c) => {
      if (!inW(c.t_ms)) return false;
      if (laneFilter === "all") return true;
      const st = states.get(c);
      return (
        st === "breach" ||
        st === "propagation" ||
        st === "protocol" ||
        st === "saved" ||
        st === "cut" ||
        critical.has(c.event_id) ||
        c.event_id === selectedEventId ||
        highlight.has(c.event_id)
      );
    });
    const mks = seed.events.filter((e) => (RESET_TYPES.includes(e.type) || e.type === "BREACH_SUSPECT") && inW(e.t_ms));
    const hm = seed.events.filter((e) => e.healed && inW(e.t_ms));

    // Active entities for smart row compaction: include everything in visible edges/markers,
    // or in "all" mode everything that participates in at least one contact/reset across the cartridge.
    const act = new Set<string>();
    const edgeSource = laneFilter === "chain" ? vis : seed.contacts;
    for (const c of edgeSource) {
      act.add(c.from);
      act.add(c.to);
    }
    for (const e of laneFilter === "chain" ? [...mks, ...hm] : seed.events) {
      if (e.actor) act.add(e.actor);
      for (const t of e.targets) act.add(t);
    }
    for (const vb of scenario.virtual_breaches ?? []) {
      act.add(vb.source);
      act.add(vb.target);
    }
    for (const b of view.breaches) {
      act.add(b.source);
      act.add(b.target);
    }
    for (const c of view.contaminated) act.add(c.entity);

    return { win: w, duration: dur, visibleContacts: vis, markers: mks, healedMarkers: hm, activeEntityIds: act };
  }, [cartridge, view, viewWindow, laneFilter, states, selectedEventId, highlight, scenario.virtual_breaches]);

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

  if (!cartridge || !analysis || !view || !layout) return null;
  const { seed } = cartridge;
  const plotW = width - LABEL_W - PAD_R;
  const span = win.to - win.from;
  const x = (t: number): number => LABEL_W + ((t - win.from) / span) * plotW;
  const inWin = (t: number): boolean => t >= win.from && t <= win.to;
  const zoomed = span < duration - 1;
  const rowY = new Map(layout.rows.map((r) => [r.entity.id, r.y + ROW_H / 2]));
  const chain = new Set(view.contaminated.flatMap((c) => c.witness_chain));
  const hopOf = new Map<string, number>();
  for (const c of view.contaminated) c.witness_chain.forEach((id, i) => hopOf.set(id, Math.min(i, hopOf.get(id) ?? i)));

  const step = niceStep(span, plotW);
  const ticks: number[] = [];
  for (let t = Math.ceil(win.from / step) * step; t <= win.to; t += step) ticks.push(t);

  const phases = seed.events.filter((e) => e.type === "PHASE");
  const showMarkerLabels = markers.length <= Math.max(6, plotW / 80);
  const healedIds = new Set(seed.events.filter((e) => e.healed).map((e) => e.id));
  const correctionOf = new Map(seed.corrections.map((c) => [c.target_event_id, c]));
  const virtual = scenario.virtual_resets;

  const contaminatedBands = view.contaminated.map((c) => {
    const ent = seed.entities.find((e) => e.id === c.entity);
    const resets = [...(ent?.reset_ms ?? []), ...virtual.filter((v) => v.entity === c.entity).map((v) => v.t_ms)].sort((a, b) => a - b);
    const end = resets.find((r) => r > c.contaminated_at_ms) ?? duration;
    return { id: c.entity, from: c.contaminated_at_ms, to: end };
  });

  const order: EdgeState[] = ["sterile", "nonsterile", "cut", "saved", "protocol", "propagation", "breach"];
  const contacts = [...visibleContacts].sort((a, b) => order.indexOf(states.get(a) ?? "sterile") - order.indexOf(states.get(b) ?? "sterile"));
  const protocolCount = contacts.reduce((n, c) => n + (states.get(c) === "protocol" ? 1 : 0), 0);
  const denseProtocol = protocolCount > 15;

  const selected = selectedEventId;
  const selT =
    seed.events.find((e) => e.id === selected)?.t_ms ??
    scenario.virtual_breaches?.find((vb) => vb.event_id === selected)?.t_ms;

  const edgeTitle = (c: SeedContact, s: EdgeState): string => {
    const ev = seed.events.find((e) => e.id === c.event_id);
    return `${mmss(c.t_ms)} · ${EDGE_STYLE[s].label}\n${c.from} ↔ ${c.to}\n${ev?.description ?? ""}`;
  };

  // Track last rendered hop pill X per row-midpoint bucket so hop numbers never pile on top of each other.
  const lastHopPillX = new Map<number, number>();

  return (
    <section className="flex h-full min-w-0 flex-col bg-[var(--surface-0)]" aria-label="Causal swimlane">
      <div className="flex h-8 shrink-0 items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-1)] px-3">
        <h2 className="text-xs font-semibold tracking-tight text-[var(--fg-primary)]">Causal Swimlane</h2>
        {scenarioAnalysis && (
          <Badge tone="sterile" data-testid="scenario-banner">
            What-If: {plural(scenario.cut.length, "cut")} · {plural(scenario.virtual_resets.length, "virtual reset")}
            {(scenario.virtual_breaches?.length ?? 0) > 0 && ` · ${plural(scenario.virtual_breaches?.length ?? 0, "sim breach", "sim breaches")}`}
          </Badge>
        )}
        <Legend healed={healedIds.size > 0} />
      </div>

      <div
        className="flex h-8 shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 text-[11px]"
        data-testid="swimlane-toolbar"
      >
        <div className="inline-flex overflow-hidden rounded-[4px] border border-[var(--border-default)] bg-[var(--surface-1)]" role="group" aria-label="Contacts shown">
          {(["chain", "all"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setLaneFilter(f)}
              aria-pressed={laneFilter === f}
              data-testid={`lane-filter-${f}`}
              className={`px-2 py-0.5 text-[11px] transition-colors ${
                laneFilter === f ? "bg-[var(--accent-muted)] font-medium text-[var(--fg-primary)]" : "text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
              }`}
            >
              {f === "chain" ? "Causal chain" : "All contacts"}
            </button>
          ))}
        </div>

        <span className="font-mono text-[11px] text-[var(--fg-muted)] tabular" data-testid="lane-count">
          {contacts.length}/{seed.contacts.length} contacts · {mmss(win.from)}–{mmss(win.to)}
        </span>

        {inactiveCount >= 3 && (
          <Button size="xs" variant="ghost" onClick={() => setShowInactive((v) => !v)} data-testid="toggle-inactive-lanes" className="border border-[var(--border-subtle)]">
            {showInactive ? `Hide idle (${inactiveCount})` : `Show all lanes (+${inactiveCount})`}
          </Button>
        )}

        <div className="ml-auto inline-flex items-center gap-1">
          <Button size="xs" variant="default" data-testid="zoom-focus" onClick={() => setViewWindow(focusWindow(view, duration))}>
            <Crosshair className="h-3 w-3" />
            <span>Focus chain</span>
          </Button>
          <Button size="xs" variant="default" title="Zoom out" data-testid="zoom-out" onClick={() => setViewWindow({ from: win.from - span / 2, to: win.to + span / 2 })}>
            <ZoomOut className="h-3 w-3" />
          </Button>
          <Button size="xs" variant="default" title="Zoom in" data-testid="zoom-in" onClick={() => setViewWindow({ from: win.from + span / 4, to: win.to - span / 4 })}>
            <ZoomIn className="h-3 w-3" />
          </Button>
          <Button size="xs" variant="default" data-testid="zoom-all" onClick={() => setViewWindow({ from: 0, to: duration })}>
            <Maximize2 className="h-3 w-3" />
            <span>Whole video</span>
          </Button>
        </div>
      </div>

      <Overview
        seed={seed}
        win={win}
        width={width}
        chain={chain}
        breaches={new Set(view.breaches.map((b) => b.event_id))}
        healed={healedIds}
        selectedT={selT}
        onMove={(w) => setViewWindow(w)}
      />

      <div
        ref={wrapRef}
        className="min-h-0 flex-1 overflow-x-auto overflow-y-auto"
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
              <rect x={LABEL_W - 6} y={0} width={plotW + 12} height={layout.height} />
            </clipPath>
          </defs>

          {/* Time axis gridlines */}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={AXIS_H - 4} y2={layout.height} stroke="#1c1c22" />
              <text x={x(t)} y={AXIS_H - 8} textAnchor="middle" className="fill-zinc-500 font-mono text-[10px]">
                {mmss(t)}
              </text>
            </g>
          ))}

          {/* Surgical Phases */}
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
                  <rect x={left} y={AXIS_H} width={Math.max(0, w)} height={PHASE_H - 4} rx={2} fill="#18181c" stroke="#26262e" strokeWidth={0.5}>
                    <title>{p.description}</title>
                  </rect>
                  <text x={left + 5} y={AXIS_H + 10} className="pointer-events-none fill-zinc-400 text-[9.5px]">
                    {shown}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Group Headers & Entity Lanes */}
          {layout.groups.map((g) => (
            <text key={g.kind} x={10} y={g.y + 13} className="fill-zinc-500 font-mono text-[9.5px] font-semibold uppercase tracking-wider">
              {g.kind}
            </text>
          ))}

          {layout.rows.map(({ entity, y }) => {
            const sf = entity.sterile_from_ms;
            return (
              <g key={entity.id} data-entity={entity.id} className="pointer-events-none">
                <rect x={LABEL_W} y={y + 3} width={plotW} height={ROW_H - 6} rx={3} fill="#121216" />
                {sf === null ? (
                  <rect x={LABEL_W} y={y + 3} width={plotW} height={ROW_H - 6} rx={3} fill="#3f3f46" opacity={0.22} />
                ) : sf > win.from ? (
                  <rect x={LABEL_W} y={y + 3} width={Math.min(plotW, x(sf) - LABEL_W)} height={ROW_H - 6} rx={3} fill="#3f3f46" opacity={0.22} />
                ) : null}
                <text x={12} y={y + ROW_H / 2 + 3.5} className="fill-zinc-200 text-[11px]">
                  <title>{`${entity.label} (${entity.id})`}</title>
                  {truncateLabel(entity.label, sf === null ? 21 : 25)}
                </text>
                {sf === null && (
                  <text x={LABEL_W - 10} y={y + ROW_H / 2 + 3} textAnchor="end" className="fill-zinc-500 font-mono text-[8.5px]">
                    NS
                  </text>
                )}
              </g>
            );
          })}

          <g clipPath="url(#plot-clip)">
            {/* Contaminated intervals */}
            {contaminatedBands.map((b) => {
              const cy = rowY.get(b.id);
              if (cy === undefined) return null;
              return (
                <rect
                  key={`band-${b.id}`}
                  x={x(b.from)}
                  y={cy - ROW_H / 2 + 3}
                  width={Math.max(2, x(b.to) - x(b.from))}
                  height={ROW_H - 6}
                  rx={3}
                  fill="#f59e0b"
                  opacity={0.14}
                  data-testid={`band-${b.id}`}
                >
                  <title>{`Contaminated from ${mmss(b.from)} until ${b.to >= duration ? "end of video (no reset)" : `reset at ${mmss(b.to)}`}`}</title>
                </rect>
              );
            })}

            {/* Virtual simulated breaches */}
            {(scenario.virtual_breaches ?? [])
              .filter((vb) => inWin(vb.t_ms))
              .map((vb) => {
                const y1 = rowY.get(vb.source);
                const y2 = rowY.get(vb.target);
                if (y1 === undefined || y2 === undefined) return null;
                const vx = x(vb.t_ms);
                const isSel = selected === vb.event_id;
                return (
                  <g
                    key={vb.event_id}
                    className="cursor-pointer"
                    onClick={() => selectEvent(vb.event_id)}
                    data-testid="virtual-breach-marker"
                    data-event={vb.event_id}
                  >
                    <title>{`${mmss(vb.t_ms)} · SIMULATED BREACH\n${vb.label}`}</title>
                    <line
                      x1={vx}
                      x2={vx}
                      y1={y1}
                      y2={y2}
                      stroke="#ef4444"
                      strokeWidth={isSel ? 3 : 2.25}
                      strokeDasharray="4 3"
                    />
                    <circle cx={vx} cy={y1} r={4} fill="#ef4444" stroke="#09090b" strokeWidth={1.5} />
                    <circle cx={vx} cy={y2} r={4} fill="#ef4444" stroke="#09090b" strokeWidth={1.5} />
                    <rect x={vx + 6} y={Math.min(y1, y2) - 10} width={86} height={14} rx={3} fill="#450a0a" stroke="#ef4444" strokeWidth={0.75} />
                    <text x={vx + 10} y={Math.min(y1, y2)} className="fill-red-200 font-mono text-[8.5px] font-semibold">
                      SIM {mmss(vb.t_ms)}
                    </text>
                  </g>
                );
              })}

            {/* Reset & suspect markers */}
            {(() => {
              const lastLabelXByRow = new Map<string, number>();
              return markers.map((ev) => {
                const who = ev.type === "REGLOVE" || ev.type === "REGOWN" || ev.type === "BREACH_SUSPECT" ? ev.actor : ev.targets[0];
                const cy = who ? rowY.get(who) : undefined;
                if (cy === undefined || !who) return null;
                const isSuspect = ev.type === "BREACH_SUSPECT";
                const mx = x(ev.t_ms);
                const prevX = lastLabelXByRow.get(who) ?? -Infinity;
                const canLabel = !isSuspect && showMarkerLabels && mx - prevX >= 76;
                if (canLabel) lastLabelXByRow.set(who, mx);
                return (
                  <g key={ev.id} className="cursor-pointer" onClick={() => selectEvent(ev.id)} data-event={ev.id}>
                    <title>{`${mmss(ev.t_ms)} · ${ev.type}\n${ev.description}`}</title>
                    <rect
                      x={mx - 4.5}
                      y={cy - 4.5}
                      width={9}
                      height={9}
                      transform={`rotate(45 ${mx} ${cy})`}
                      fill={isSuspect ? "#ef4444" : "#10b981"}
                      stroke={selected === ev.id ? "#f4f4f5" : "#09090b"}
                      strokeWidth={1.5}
                    />
                    {canLabel && (
                      <text x={mx + 8} y={cy - 6} className="fill-emerald-400 font-mono text-[8.5px] font-medium">
                        {ev.type}
                      </text>
                    )}
                  </g>
                );
              });
            })()}

            {/* Self-healed markers */}
            {healedMarkers.map((ev) => {
              const cy = ev.actor ? rowY.get(ev.actor) : ev.targets[0] ? rowY.get(ev.targets[0]) : undefined;
              if (cy === undefined) return null;
              const fix = correctionOf.get(ev.id);
              const hx = x(ev.t_ms);
              return (
                <g key={`heal-${ev.id}`} className="cursor-pointer" onClick={() => selectEvent(ev.id)} data-testid="healed-marker" data-event={ev.id}>
                  <title>{`${mmss(ev.t_ms)} · Self-Healing${fix ? ` (${fix.anomaly_type}, pass ${fix.pass})` : ""}\n${fix?.rationale ?? ev.description}`}</title>
                  <circle cx={hx} cy={cy} r={6.5} fill="#38bdf8" fillOpacity={0.14} stroke="#38bdf8" strokeWidth={1.5} />
                  <path d={`M ${hx - 2.5} ${cy} H ${hx + 2.5} M ${hx} ${cy - 2.5} V ${cy + 2.5}`} stroke="#7dd3fc" strokeWidth={1.25} />
                </g>
              );
            })}

            {/* Virtual resets */}
            {virtual.map((v) => {
              const cy = rowY.get(v.entity);
              if (cy === undefined) return null;
              const vx = x(v.t_ms);
              return (
                <g key={`v-${v.entity}-${v.t_ms}`}>
                  <circle cx={vx} cy={cy} r={5.5} fill="none" stroke="#10b981" strokeWidth={1.75} strokeDasharray="2 2" />
                  <text x={vx + 8} y={cy - 6} className="fill-emerald-300 font-mono text-[8.5px] font-medium">
                    V-RESET
                  </text>
                </g>
              );
            })}

            {/* Selection cursor */}
            {selT !== undefined && (
              <line x1={x(selT)} x2={x(selT)} y1={AXIS_H} y2={layout.height} stroke="#e4e4e7" strokeOpacity={0.35} strokeDasharray="3 3" />
            )}

            {/* Physical contact edges */}
            {contacts.map((c, i) => {
              const s = states.get(c) ?? "sterile";
              const y1 = rowY.get(c.from);
              const y2 = rowY.get(c.to);
              if (y1 === undefined || y2 === undefined) return null;
              const cx = x(c.t_ms);
              const color = EDGE_STYLE[s].color;
              const isSel = selected === c.event_id;
              const isHi = highlight.has(c.event_id) || hover === c.event_id;
              const healed = healedIds.has(c.event_id);
              const isChainHop = s === "propagation" && hopOf.has(c.event_id);
              const isMutedProtocol = s === "protocol" && denseProtocol && !isSel && !isHi;
              const isMutedProp = s === "propagation" && !isChainHop && !isSel && !isHi;
              const strokeW = isSel || isHi ? 2.75 : s === "breach" || isChainHop ? 2.25 : s === "saved" ? 2 : isMutedProtocol ? 1.1 : 1.35;
              const strokeOp = isSel || isHi ? 1 : isMutedProtocol ? 0.25 : isMutedProp ? 0.45 : s === "breach" || isChainHop || s === "saved" ? 0.95 : 0.65;
              const dotR = isSel || isHi ? 4.5 : s === "breach" || isChainHop || s === "saved" ? 3.75 : isMutedProtocol ? 2 : 2.75;

              const midY = (y1 + y2) / 2;
              const bucket = Math.round(midY / 18);
              const prevPillX = lastHopPillX.get(bucket) ?? -Infinity;
              const showHopBadge = isChainHop && cx - prevPillX >= 18;
              if (showHopBadge) lastHopPillX.set(bucket, cx);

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
                  {(isSel || isHi) && <line x1={cx} x2={cx} y1={y1} y2={y2} stroke="#f4f4f5" strokeOpacity={0.28} strokeWidth={7} strokeLinecap="round" />}
                  <line
                    x1={cx}
                    x2={cx}
                    y1={y1}
                    y2={y2}
                    stroke={color}
                    strokeWidth={strokeW}
                    strokeOpacity={strokeOp}
                    strokeDasharray={s === "cut" ? "4 3" : undefined}
                    className={isSel ? "edge-flow" : undefined}
                  />
                  <circle cx={cx} cy={y1} r={dotR} fill={color} fillOpacity={strokeOp} stroke="#09090b" strokeWidth={1.25} />
                  <circle cx={cx} cy={y2} r={dotR} fill={color} fillOpacity={strokeOp} stroke="#09090b" strokeWidth={1.25} />

                  {s === "breach" && (
                    <text x={cx + 6} y={Math.min(y1, y2) - 5} className="fill-red-400 font-mono text-[9.5px] font-semibold">
                      BREACH {mmss(c.t_ms)}
                    </text>
                  )}

                  {showHopBadge && (
                    <g>
                      <circle cx={cx + 10} cy={midY} r={6.5} fill="#f59e0b" stroke="#09090b" strokeWidth={1} />
                      <text x={cx + 10} y={midY + 3} textAnchor="middle" className="fill-zinc-950 font-mono text-[9px] font-bold">
                        {hopOf.get(c.event_id)}
                      </text>
                    </g>
                  )}

                  {healed && <circle cx={cx} cy={Math.min(y1, y2) - 7} r={2.5} fill="#38bdf8" />}

                  {s === "cut" && (
                    <path
                      d={`M ${cx - 4} ${midY - 4} L ${cx + 4} ${midY + 4} M ${cx + 4} ${midY - 4} L ${cx - 4} ${midY + 4}`}
                      stroke="#a1a1aa"
                      strokeWidth={1.5}
                    />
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

const OV_H = 26;

/** Whole-video overview scrubber: contact density, breaches, chain hops, healed events, and draggable window. */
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
      className="block shrink-0 cursor-pointer select-none border-b border-[var(--border-subtle)] bg-[var(--surface-1)]"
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
      <text x={10} y={16} className="fill-zinc-500 font-mono text-[9.5px] font-semibold uppercase tracking-wider">
        Overview
      </text>
      {bins.map((b, i) =>
        b === 0 ? null : (
          <rect
            key={i}
            x={LABEL_W + (i * plotW) / bins.length}
            y={OV_H - 3 - (b / maxBin) * 16}
            width={Math.max(1, plotW / bins.length - 1)}
            height={(b / maxBin) * 16}
            fill="#3f3f46"
          />
        ),
      )}
      {marks.map((e) => (
        <rect
          key={e.id}
          x={ox(e.t_ms) - 1}
          y={breaches.has(e.id) ? 2 : healed.has(e.id) && !chain.has(e.id) ? OV_H - 7 : 5}
          width={2}
          height={breaches.has(e.id) ? OV_H - 4 : 7}
          fill={breaches.has(e.id) ? "#ef4444" : chain.has(e.id) ? "#f59e0b" : "#38bdf8"}
        />
      ))}
      {selectedT !== undefined && <line x1={ox(selectedT)} x2={ox(selectedT)} y1={0} y2={OV_H} stroke="#e4e4e7" strokeOpacity={0.7} />}
      <rect
        x={ox(win.from)}
        y={1}
        width={Math.max(4, ox(win.to) - ox(win.from))}
        height={OV_H - 2}
        rx={2}
        fill="#38bdf8"
        fillOpacity={0.12}
        stroke="#38bdf8"
        strokeOpacity={0.75}
        data-testid="overview-window"
      />
    </svg>
  );
}

function Legend({ healed }: { healed: boolean }) {
  const items: EdgeState[] = ["sterile", "breach", "propagation", "saved"];
  return (
    <ul className="ml-auto hidden flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--fg-muted)] sm:flex" data-testid="swimlane-legend">
      {items.map((s) => (
        <li key={s} className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: EDGE_STYLE[s].color }} />
          <span>{EDGE_STYLE[s].label}</span>
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span className="inline-block h-2 w-2 rotate-45 bg-emerald-500" />
        <span>Reset</span>
      </li>
      {healed && (
        <li className="flex items-center gap-1.5" data-testid="legend-healed">
          <span className="inline-block h-2 w-2 rounded-full ring-1 ring-sky-400" />
          <span>Self-healed</span>
        </li>
      )}
    </ul>
  );
}
