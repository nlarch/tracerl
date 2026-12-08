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
 * - Right half (CAM B): Draped instrument_table, mayo_stand, scrub_nurse, outer perimeter (circulator, mako_console, c_arm)
 */
const LAYOUT: Record<string, Omit<SpatialNode, "id" | "label">> = {
  // CAM A — Sterile Surgical Field
  patient_site: { short: "Patient Site", x: 185, y: 150, shape: "table" },
  surgeon_main: { short: "Surgeon Main", x: 185, y: 84, shape: "person" },
  surgeon_assist: { short: "Surgeon Assist", x: 185, y: 218, shape: "person" },
  mako_robot: { short: "Mako Arm", x: 96, y: 218, shape: "robot" },
  // CAM A — Head of Table (Non-sterile)
  anesthesiologist: { short: "Anesthesia", x: 64, y: 120, shape: "person" },
  c_arm: { short: "C-Arm", x: 84, y: 52, shape: "console" },
  // CAM B — Sterile Instrument Zone
  mayo_stand: { short: "Mayo Stand", x: 318, y: 150, shape: "table" },
  scrub_nurse: { short: "Scrub Nurse", x: 416, y: 150, shape: "person" },
  instrument_table: { short: "Instrument Table", x: 478, y: 92, shape: "table" },
  // CAM B — Outer Non-Sterile Perimeter
  circulator: { short: "Circulator", x: 540, y: 242, shape: "person" },
  mako_console: { short: "Mako Console", x: 404, y: 256, shape: "console" },
  // Instruments (docked between Mayo stand & Instrument table)
  scalpel: { short: "Scalpel", x: 342, y: 94, shape: "tool" },
  saw_handpiece: { short: "Bone Saw", x: 382, y: 74, shape: "tool" },
  drill: { short: "Drill", x: 432, y: 54, shape: "tool" },
  retractor: { short: "Retractor", x: 326, y: 204, shape: "tool" },
  implant_tray: { short: "Implant Tray", x: 522, y: 152, shape: "tool" },
  suction_tube: { short: "Suction", x: 264, y: 216, shape: "tool" },
};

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
 * Animated 2D Operating Room Spatial Map synchronized with Causal Chain Replay,
 * Swimlane selection, and What-If counterfactual scenarios.
 * Pure architectural SVG — 100% compliant with MM-OR media redistribution restrictions.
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

  // Compute live sterility state of each entity at currentTimeMs
  const nodeState = useMemo(() => {
    const breachOriginTargets = new Set(analysis.breaches.filter((b) => b.t_ms <= currentTimeMs).map((b) => b.target));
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
      const cAt = contaminatedAtT.get(n.id);
      const hasResetAfter = cAt !== undefined && ent.reset_ms.some((rt) => cAt < rt && rt <= currentTimeMs);
      if (hasResetAfter) {
        map.set(n.id, "reset");
      } else if (breachOriginTargets.has(n.id) && cAt !== undefined) {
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
    <div className="rounded-lg border border-slate-800/90 bg-[#090d14] p-2.5" data-testid="or-spatial-map">
      <div className="mb-1.5 flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-slate-400">
            OR Spatial Twin · 2D Telemetry
          </span>
          <span className="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 tabular">
            T = {mmss(currentTimeMs)}
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[10px]">
          <span className={camAActive ? "text-teal-300" : "text-slate-600"}>CAM A</span>
          <span className="text-slate-700">|</span>
          <span className={camBActive ? "text-teal-300" : "text-slate-600"}>CAM B</span>
        </div>
      </div>

      <svg
        viewBox="0 0 620 310"
        className="w-full rounded border border-slate-800/80 bg-[#06090f]"
        role="img"
        aria-label="Animated 2D operating room spatial map showing sterile boundary and contamination flow"
      >
        <defs>
          <pattern id="or-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#111827" strokeWidth="1" />
          </pattern>
          <marker id="arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444" />
          </marker>
          <marker id="arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
          </marker>
          <marker id="arrow-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#14b8a6" />
          </marker>
        </defs>

        <rect width="620" height="310" fill="url(#or-grid)" />

        {/* CAM A / CAM B divider */}
        <line x1="292" y1="12" x2="292" y2="298" stroke="#1e293b" strokeDasharray="3 4" />
        <text x="14" y="22" className={`font-mono text-[9px] uppercase tracking-wider ${camAActive ? "fill-slate-400" : "fill-slate-700"}`}>
          CAM A · OVERHEAD TABLE & MAKO ARM
        </text>
        <text x="304" y="22" className={`font-mono text-[9px] uppercase tracking-wider ${camBActive ? "fill-slate-400" : "fill-slate-700"}`}>
          CAM B · INSTRUMENT ZONE & PERIMETER
        </text>

        {/* Sterile Field Zone boundary (dashed teal barrier) */}
        <rect
          x="114"
          y="42"
          width="436"
          height="194"
          rx="16"
          fill="#14b8a6"
          fillOpacity="0.035"
          stroke="#14b8a6"
          strokeOpacity="0.32"
          strokeWidth="1.25"
          strokeDasharray="6 4"
        />
        <text x="126" y="56" className="fill-teal-400/70 font-mono text-[8.5px] uppercase tracking-wider">
          STERILE BOUNDARY
        </text>
        <text x="454" y="294" className="fill-slate-600 font-mono text-[8.5px] uppercase tracking-wider">
          NON-STERILE PERIMETER
        </text>

        {/* Operating table silhouette */}
        <rect x="146" y="128" width="78" height="44" rx="6" fill="#0f172a" stroke="#1e293b" strokeWidth="1.5" />

        {/* Chain propagation arcs up to current replay step */}
        {visibleHops.map((h, i) => {
          const p1 = posOf.get(h.fromId);
          const p2 = posOf.get(h.toId);
          if (!p1 || !p2) return null;
          const isCurrent = i === visibleHops.length - 1;
          const isBreach = h.hop === 0;
          const color = isBreach ? "#ef4444" : "#f59e0b";
          const mx = (p1.x + p2.x) / 2;
          const my = (p1.y + p2.y) / 2 - 16;
          return (
            <g key={`${h.id}-${i}`} data-testid="spatial-hop">
              <path
                d={`M ${p1.x} ${p1.y} Q ${mx} ${my} ${p2.x} ${p2.y}`}
                fill="none"
                stroke={color}
                strokeWidth={isCurrent ? 2.75 : 1.75}
                strokeOpacity={isCurrent ? 0.95 : 0.45}
                className={isCurrent ? "edge-flow" : undefined}
                markerEnd={isBreach ? "url(#arrow-red)" : "url(#arrow-amber)"}
              />
              {isCurrent && (
                <g transform={`translate(${mx}, ${my})`}>
                  <rect x="-24" y="-9" width="48" height="16" rx="8" fill="#090d14" stroke={color} strokeWidth="1" />
                  <text y="2.5" textAnchor="middle" className="font-mono text-[8.5px] font-bold" fill={color}>
                    {isBreach ? "BREACH" : `HOP ${h.hop}`}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Fallback active edge when inspecting a single event outside a chain */}
        {visibleHops.length === 0 && activeEdge && (() => {
          const p1 = posOf.get(activeEdge.fromId);
          const p2 = posOf.get(activeEdge.toId);
          if (!p1 || !p2) return null;
          const color = activeEdge.isBreach ? "#ef4444" : "#14b8a6";
          const mx = (p1.x + p2.x) / 2;
          const my = (p1.y + p2.y) / 2 - 14;
          return (
            <path
              d={`M ${p1.x} ${p1.y} Q ${mx} ${my} ${p2.x} ${p2.y}`}
              fill="none"
              stroke={color}
              strokeWidth="2.5"
              className="edge-flow"
              markerEnd={activeEdge.isBreach ? "url(#arrow-red)" : "url(#arrow-teal)"}
            />
          );
        })()}

        {/* Entity nodes */}
        {presentNodes.map((n) => {
          const st = nodeState.get(n.id) ?? "sterile";
          const fill =
            st === "breach"
              ? "#450a0a"
              : st === "contaminated"
                ? "#451a03"
                : st === "reset"
                  ? "#042f2e"
                  : st === "nonsterile"
                    ? "#0f172a"
                    : "#0b1922";
          const stroke =
            st === "breach"
              ? "#ef4444"
              : st === "contaminated"
                ? "#f59e0b"
                : st === "reset"
                  ? "#2dd4bf"
                  : st === "nonsterile"
                    ? "#475569"
                    : "#14b8a6";
          const r = n.shape === "tool" ? 11 : n.shape === "person" ? 15 : 17;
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
              {(st === "breach" || (activeTarget && st === "contaminated")) && (
                <circle r={r + 5} fill="none" stroke={stroke} strokeWidth="1.5" className="pulse-ring" />
              )}
              {n.shape === "table" || n.shape === "console" ? (
                <rect
                  x={-r}
                  y={-12}
                  width={r * 2}
                  height={24}
                  rx={5}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={activeTarget ? 2.25 : 1.5}
                />
              ) : (
                <circle
                  r={r}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={activeTarget ? 2.25 : 1.5}
                />
              )}
              <text
                y="3"
                textAnchor="middle"
                className="pointer-events-none font-mono text-[8.5px] font-bold"
                fill={st === "breach" ? "#fca5a5" : st === "contaminated" ? "#fcd34d" : st === "nonsterile" ? "#94a3b8" : "#99f6e4"}
              >
                {st === "reset" ? "↺" : n.short.slice(0, 3).toUpperCase()}
              </text>
              <text
                y={n.shape === "table" || n.shape === "console" ? 23 : r + 11}
                textAnchor="middle"
                className="pointer-events-none fill-slate-300 text-[9px] font-medium"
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
