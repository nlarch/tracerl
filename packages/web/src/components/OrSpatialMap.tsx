import { useMemo } from "react";
import type { Analysis } from "../domain/analysis";
import type { SeedPayload } from "../domain/schema";
import { mmss } from "../lib/time";

interface SpatialNode {
  id: string;
  label: string;
  short: string;
  x: number;
  y: number;
  shape: "person" | "table" | "robot" | "console" | "tool";
}

/**
 * Architectural top-down coordinates of the MM-OR dual-camera robotic orthopedic suite
 * (620 × 310 SVG viewport):
 * - Left half (CAM A): Operating table, patient_site, surgeons, draped mako_robot arm, anesthesiologist
 * - Right half (CAM B): Draped instrument_table, mayo_stand, scrub_nurse, outer perimeter (circulator, mako_console)
 */
const LAYOUT: Record<string, Omit<SpatialNode, "id" | "label">> = {
  // CAM A — Sterile Surgical Field
  patient_site: { short: "Patient Site", x: 185, y: 148, shape: "table" },
  surgeon_main: { short: "Surgeon Main", x: 185, y: 80, shape: "person" },
  surgeon_assist: { short: "Surgeon Assist", x: 185, y: 204, shape: "person" },
  mako_robot: { short: "Mako Arm", x: 94, y: 196, shape: "robot" },
  // CAM A — Head of Table (Non-sterile)
  anesthesiologist: { short: "Anesthesia", x: 64, y: 118, shape: "person" },
  c_arm: { short: "C-Arm", x: 84, y: 50, shape: "console" },
  // CAM B — Sterile Instrument Zone
  mayo_stand: { short: "Mayo Stand", x: 320, y: 142, shape: "table" },
  scrub_nurse: { short: "Scrub Nurse", x: 422, y: 142, shape: "person" },
  instrument_table: { short: "Instrument Table", x: 486, y: 86, shape: "table" },
  // CAM B — Outer Non-Sterile Perimeter
  circulator: { short: "Circulator", x: 544, y: 254, shape: "person" },
  mako_console: { short: "Mako Console", x: 424, y: 268, shape: "console" },
  // Instruments
  scalpel: { short: "Scalpel", x: 344, y: 88, shape: "tool" },
  saw_handpiece: { short: "Bone Saw", x: 386, y: 66, shape: "tool" },
  drill: { short: "Drill", x: 438, y: 52, shape: "tool" },
  retractor: { short: "Retractor", x: 326, y: 196, shape: "tool" },
  implant_tray: { short: "Implant Tray", x: 526, y: 152, shape: "tool" },
  suction_tube: { short: "Suction", x: 256, y: 196, shape: "tool" },
};

/** Compute a quadratic Bezier control point that routes around the busy center band without colliding with labels. */
function arcControlPoint(p1: { x: number; y: number }, p2: { x: number; y: number }): { cx: number; cy: number; lx: number; ly: number } {
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy);
  // Long horizontal arcs in the lower half bow cleanly downward into the outer perimeter lane.
  if (my >= 180 && Math.abs(dx) > 160) {
    const bow = Math.min(64, Math.max(36, dist * 0.16));
    const cy = Math.min(296, my + bow);
    return { cx: mx, cy, lx: mx, ly: (my + cy) / 2 + 8 };
  }
  const nx = dist > 1 ? -dy / dist : 0;
  const ny = dist > 1 ? dx / dist : -1;
  // Bias outward away from the viewport center (310, 155)
  const sign = (mx - 310) * nx + (my - 155) * ny >= 0 ? 1 : -1;
  const offset = Math.min(38, Math.max(16, dist * 0.18));
  const cx = mx + sign * nx * offset;
  const cy = Math.max(28, Math.min(294, my + sign * ny * offset));
  // Midpoint on quadratic Bezier at t=0.5 is 0.25*P0 + 0.5*C + 0.25*P1
  const lx = 0.25 * p1.x + 0.5 * cx + 0.25 * p2.x;
  const ly = 0.25 * p1.y + 0.5 * cy + 0.25 * p2.y;
  return { cx, cy, lx, ly };
}

export interface SpatialHop {
  id: string;
  fromId: string;
  toId: string;
  t_ms: number;
  camera: string;
  hop: number;
}

interface OrSpatialMapProps {
  seed: SeedPayload;
  analysis: Analysis;
  /** Active timestamp cursor (ms) synchronized with Replay or Swimlane selection. */
  currentTimeMs: number;
  /** Active camera ("A" | "B" | "AB") to highlight the corresponding viewport zone. */
  activeCamera?: string;
  /** Ordered hops of the active replay chain (optional). */
  chainHops?: SpatialHop[];
  /** Current step index within chainHops (0-based). */
  activeStepIndex?: number;
  /** Directly selected single contact (fallback when not playing a multi-hop chain). */
  activeEdge?: { fromId: string; toId: string; isBreach: boolean } | null;
  onSelectEntity?: (entityId: string) => void;
}

/**
 * 2D Operating Room Spatial Twin synchronized with Causal Chain Replay,
 * Swimlane selection, and What-If counterfactual scenarios.
 */
export function OrSpatialMap({
  seed,
  analysis,
  currentTimeMs,
  activeCamera = "AB",
  chainHops = [],
  activeStepIndex = 0,
  activeEdge = null,
  onSelectEntity,
}: OrSpatialMapProps) {
  const entById = useMemo(() => new Map(seed.entities.map((e) => [e.id, e])), [seed.entities]);

  const presentNodes = useMemo<SpatialNode[]>(() => {
    const usedIds = new Set<string>([
      "patient_site",
      "surgeon_main",
      "surgeon_assist",
      "mako_robot",
      "anesthesiologist",
      "mayo_stand",
      "scrub_nurse",
      "instrument_table",
      "circulator",
      "mako_console",
    ]);
    for (const h of chainHops) {
      usedIds.add(h.fromId);
      usedIds.add(h.toId);
    }
    if (activeEdge) {
      usedIds.add(activeEdge.fromId);
      usedIds.add(activeEdge.toId);
    }
    for (const c of analysis.contaminated) usedIds.add(c.entity);
    const out: SpatialNode[] = [];
    for (const id of usedIds) {
      const spec = LAYOUT[id];
      const ent = entById.get(id);
      if (!spec || !ent) continue;
      out.push({ id, label: ent.label, ...spec });
    }
    return out;
  }, [entById, chainHops, activeEdge, analysis.contaminated]);

  const posOf = useMemo(() => new Map(presentNodes.map((n) => [n.id, { x: n.x, y: n.y }])), [presentNodes]);

  const nodeState = useMemo(() => {
    const latestBreachAt = new Map<string, number>();
    for (const b of analysis.breaches) {
      if (b.t_ms <= currentTimeMs) {
        latestBreachAt.set(b.target, Math.max(latestBreachAt.get(b.target) ?? -1, b.t_ms));
      }
    }
    const contaminatedAtT = new Map<string, number>();
    for (const c of analysis.contaminated) {
      if (c.contaminated_at_ms <= currentTimeMs) {
        contaminatedAtT.set(c.entity, c.contaminated_at_ms);
      }
    }
    const map = new Map<string, "nonsterile" | "sterile" | "breach" | "contaminated" | "reset">();
    for (const n of presentNodes) {
      const ent = entById.get(n.id);
      if (!ent || ent.sterile_from_ms === null || currentTimeMs < ent.sterile_from_ms) {
        map.set(n.id, "nonsterile");
        continue;
      }
      const bAt = latestBreachAt.get(n.id);
      const cAt = contaminatedAtT.get(n.id);
      const latestT = bAt !== undefined && cAt !== undefined ? Math.max(bAt, cAt) : (bAt ?? cAt);
      const hasResetAfter = latestT !== undefined && ent.reset_ms.some((rt) => latestT < rt && rt <= currentTimeMs);
      if (hasResetAfter) {
        map.set(n.id, "reset");
      } else if (bAt !== undefined) {
        map.set(n.id, "breach");
      } else if (cAt !== undefined) {
        map.set(n.id, "contaminated");
      } else {
        map.set(n.id, "sterile");
      }
    }
    return map;
  }, [presentNodes, entById, analysis, currentTimeMs]);

  const visibleHops = chainHops.slice(0, Math.min(chainHops.length, activeStepIndex + 1));
  const camAActive = activeCamera === "A" || activeCamera === "AB";
  const camBActive = activeCamera === "B" || activeCamera === "AB";

  return (
    <div className="rounded-[4px] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-2" data-testid="or-spatial-map">
      <div className="mb-1.5 flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">
            OR Spatial Twin
          </span>
          <span className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-primary)] tabular">
            T = {mmss(currentTimeMs)}
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[10px]">
          <span className={camAActive ? "text-emerald-400" : "text-[var(--fg-muted)]"}>CAM A</span>
          <span className="text-[var(--border-default)]">|</span>
          <span className={camBActive ? "text-emerald-400" : "text-[var(--fg-muted)]"}>CAM B</span>
        </div>
      </div>

      <svg
        viewBox="0 0 620 310"
        className="mx-auto max-h-[245px] w-full rounded-[3px] border border-[var(--border-subtle)] bg-[var(--surface-0)]"
        role="img"
        aria-label="2D operating room spatial map showing sterile boundary and contamination flow"
      >
        <defs>
          <pattern id="or-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#15151a" strokeWidth="1" />
          </pattern>
          <marker id="arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444" />
          </marker>
          <marker id="arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
          </marker>
          <marker id="arrow-emerald" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
          </marker>
        </defs>

        <rect width="620" height="310" fill="url(#or-grid)" />

        {/* CAM A / CAM B divider */}
        <line x1="290" y1="12" x2="290" y2="298" stroke="#202026" strokeDasharray="3 4" />
        <text x="14" y="21" className={`font-mono text-[8.5px] uppercase tracking-wider ${camAActive ? "fill-zinc-400" : "fill-zinc-600"}`}>
          CAM A · OVERHEAD TABLE & MAKO ARM
        </text>
        <text x="302" y="21" className={`font-mono text-[8.5px] uppercase tracking-wider ${camBActive ? "fill-zinc-400" : "fill-zinc-600"}`}>
          CAM B · INSTRUMENT ZONE & PERIMETER
        </text>

        {/* Sterile Field Zone boundary */}
        <rect
          x="116"
          y="38"
          width="436"
          height="194"
          rx="12"
          fill="#10b981"
          fillOpacity="0.03"
          stroke="#10b981"
          strokeOpacity="0.3"
          strokeWidth="1"
          strokeDasharray="5 4"
        />
        <text x="128" y="52" className="fill-emerald-400/75 font-mono text-[8px] uppercase tracking-wider">
          STERILE BOUNDARY
        </text>
        <text x="462" y="298" className="fill-zinc-600 font-mono text-[8px] uppercase tracking-wider">
          NON-STERILE PERIMETER
        </text>

        {/* Operating table silhouette */}
        <rect x="146" y="126" width="78" height="44" rx="4" fill="#141418" stroke="#27272e" strokeWidth="1.25" />

        {/* Chain propagation arcs up to current replay step */}
        {visibleHops.map((h, i) => {
          const p1 = posOf.get(h.fromId);
          const p2 = posOf.get(h.toId);
          if (!p1 || !p2) return null;
          const isCurrent = i === visibleHops.length - 1;
          const isBreach = h.hop === 0;
          const color = isBreach ? "#ef4444" : "#f59e0b";
          const { cx, cy, lx, ly } = arcControlPoint(p1, p2);
          return (
            <g key={`${h.id}-${i}`} data-testid="spatial-hop">
              <path
                d={`M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`}
                fill="none"
                stroke={color}
                strokeWidth={isCurrent ? 2.5 : 1.5}
                strokeOpacity={isCurrent ? 0.95 : 0.45}
                className={isCurrent ? "edge-flow" : undefined}
                markerEnd={isBreach ? "url(#arrow-red)" : "url(#arrow-amber)"}
              />
              {isCurrent && (
                <g transform={`translate(${lx}, ${ly})`}>
                  <rect x="-23" y="-8" width="46" height="15" rx="3" fill="#09090b" stroke={color} strokeWidth="1" />
                  <text y="2.5" textAnchor="middle" className="font-mono text-[8px] font-semibold" fill={color}>
                    {isBreach ? "BREACH" : `HOP ${h.hop}`}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Fallback active edge when inspecting a single event outside a chain */}
        {visibleHops.length === 0 &&
          activeEdge &&
          (() => {
            const p1 = posOf.get(activeEdge.fromId);
            const p2 = posOf.get(activeEdge.toId);
            if (!p1 || !p2) return null;
            const color = activeEdge.isBreach ? "#ef4444" : "#10b981";
            const { cx, cy } = arcControlPoint(p1, p2);
            return (
              <path
                d={`M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`}
                fill="none"
                stroke={color}
                strokeWidth="2.25"
                className="edge-flow"
                markerEnd={activeEdge.isBreach ? "url(#arrow-red)" : "url(#arrow-emerald)"}
              />
            );
          })()}

        {/* Entity nodes */}
        {presentNodes.map((n) => {
          const st = nodeState.get(n.id) ?? "sterile";
          const fill =
            st === "breach"
              ? "#3b0d0d"
              : st === "contaminated"
                ? "#3b2307"
                : st === "reset"
                  ? "#062e23"
                  : st === "nonsterile"
                    ? "#141418"
                    : "#0b2019";
          const stroke =
            st === "breach"
              ? "#ef4444"
              : st === "contaminated"
                ? "#f59e0b"
                : st === "reset"
                  ? "#10b981"
                  : st === "nonsterile"
                    ? "#52525b"
                    : "#10b981";
          const r = n.shape === "tool" ? 10 : n.shape === "person" ? 14 : 16;
          const activeTarget =
            visibleHops.at(-1)?.toId === n.id ||
            visibleHops.at(-1)?.fromId === n.id ||
            activeEdge?.toId === n.id ||
            activeEdge?.fromId === n.id;

          return (
            <g
              key={n.id}
              transform={`translate(${n.x}, ${n.y})`}
              className="cursor-pointer"
              onClick={() => onSelectEntity?.(n.id)}
              data-testid={`spatial-node-${n.id}`}
              data-state={st}
            >
              <title>{`${n.label} (${st})`}</title>
              {activeTarget && (
                <circle r={r + 4} fill="none" stroke={stroke} strokeOpacity={0.55} strokeWidth="1.25" strokeDasharray="3 2" />
              )}
              {n.shape === "table" || n.shape === "console" ? (
                <rect
                  x={-r}
                  y={-11}
                  width={r * 2}
                  height={22}
                  rx={4}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={activeTarget ? 2 : 1.25}
                />
              ) : (
                <circle r={r} fill={fill} stroke={stroke} strokeWidth={activeTarget ? 2 : 1.25} />
              )}
              <text
                y="3"
                textAnchor="middle"
                className="pointer-events-none font-mono text-[8px] font-semibold"
                fill={st === "breach" ? "#fca5a5" : st === "contaminated" ? "#fcd34d" : st === "nonsterile" ? "#a1a1aa" : "#6ee7b7"}
              >
                {st === "reset" ? "RST" : n.short.slice(0, 3).toUpperCase()}
              </text>
              <text
                y={n.shape === "table" || n.shape === "console" ? 21 : r + 10}
                textAnchor="middle"
                className="pointer-events-none fill-zinc-300 text-[8.5px] font-medium"
              >
                {n.short}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
