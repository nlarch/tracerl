import { Map as MapIcon, Maximize2, Minimize2, Network } from "lucide-react";
import { useMemo, useState } from "react";
import type { Analysis } from "../domain/analysis";
import type { Scenario } from "../domain/oracle";
import type { SeedPayload } from "../domain/schema";
import { RelateCausalGraph } from "./graph/RelateCausalGraph";
import { collectPresentEntityIds, computeEntityStates, type SpatialHop } from "./spatial/sceneSpec";

export type { SpatialHop };

interface SpatialNode2D {
  id: string;
  label: string;
  short: string;
  x: number;
  y: number;
  shape: "person" | "table" | "robot" | "console" | "tool";
}

const LAYOUT_2D: Record<string, Omit<SpatialNode2D, "id" | "label">> = {
  patient_site: { short: "Patient Site", x: 185, y: 148, shape: "table" },
  surgeon_main: { short: "Lead Surgeon", x: 185, y: 78, shape: "person" },
  surgeon_assist: { short: "Assist Surgeon", x: 185, y: 206, shape: "person" },
  mako_robot: { short: "Mako Arm", x: 94, y: 196, shape: "robot" },
  anesthesiologist: { short: "Anesthesia", x: 64, y: 118, shape: "person" },
  c_arm: { short: "C-Arm", x: 84, y: 50, shape: "console" },
  mayo_stand: { short: "Mayo Stand", x: 320, y: 142, shape: "table" },
  scrub_nurse: { short: "Scrub Nurse", x: 422, y: 142, shape: "person" },
  instrument_table: { short: "Inst. Table", x: 492, y: 84, shape: "table" },
  circulator: { short: "Circulator", x: 544, y: 254, shape: "person" },
  mako_console: { short: "Mako Console", x: 424, y: 268, shape: "console" },
  scalpel: { short: "Scalpel", x: 344, y: 88, shape: "tool" },
  saw_handpiece: { short: "Bone Saw", x: 386, y: 66, shape: "tool" },
  drill: { short: "Drill", x: 438, y: 52, shape: "tool" },
  retractor: { short: "Retractor", x: 326, y: 196, shape: "tool" },
  implant_tray: { short: "Implant Tray", x: 526, y: 152, shape: "tool" },
  suction_tube: { short: "Suction", x: 256, y: 196, shape: "tool" },
};

function arcControlPoint(p1: { x: number; y: number }, p2: { x: number; y: number }): { cx: number; cy: number; lx: number; ly: number } {
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy);
  if (my >= 180 && Math.abs(dx) > 160) {
    const bow = Math.min(64, Math.max(36, dist * 0.16));
    const cy = Math.min(296, my + bow);
    return { cx: mx, cy, lx: mx, ly: (my + cy) / 2 + 8 };
  }
  const nx = dist > 1 ? -dy / dist : 0;
  const ny = dist > 1 ? dx / dist : -1;
  const sign = (mx - 310) * nx + (my - 155) * ny >= 0 ? 1 : -1;
  const offset = Math.min(38, Math.max(16, dist * 0.18));
  const cx = mx + sign * nx * offset;
  const cy = Math.max(28, Math.min(294, my + sign * ny * offset));
  const lx = 0.25 * p1.x + 0.5 * cx + 0.25 * p2.x;
  const ly = 0.25 * p1.y + 0.5 * cy + 0.25 * p2.y;
  return { cx, cy, lx, ly };
}

interface OrSpatialMapProps {
  seed: SeedPayload;
  analysis: Analysis;
  scenario: Scenario;
  currentTimeMs: number;
  activeCamera?: string;
  chainHops?: SpatialHop[];
  activeStepIndex?: number;
  activeEdge?: { fromId: string; toId: string; isBreach: boolean; eventId?: string } | null;
  selectedEventId: string | null;
  highlightEventIds?: Set<string>;
  onSelectEvent: (eventId: string) => void;
  onSelectEntity: (entityId: string) => void;
  expanded?: boolean;
  onToggleExpand?: () => void;
}

function OrSpatialTwin2D({
  seed,
  analysis,
  currentTimeMs,
  activeCamera = "AB",
  chainHops = [],
  activeStepIndex = 0,
  activeEdge = null,
  onSelectEntity,
}: Pick<
  OrSpatialMapProps,
  "seed" | "analysis" | "currentTimeMs" | "activeCamera" | "chainHops" | "activeStepIndex" | "activeEdge" | "onSelectEntity"
>) {
  const entById = useMemo(() => new Map(seed.entities.map((e) => [e.id, e])), [seed.entities]);
  const presentIds = useMemo(
    () => collectPresentEntityIds(seed, analysis, chainHops, activeEdge),
    [seed, analysis, chainHops, activeEdge],
  );
  const presentNodes = useMemo<SpatialNode2D[]>(() => {
    const out: SpatialNode2D[] = [];
    for (const id of presentIds) {
      const spec = LAYOUT_2D[id];
      const ent = entById.get(id);
      if (spec && ent) out.push({ id, label: ent.label, ...spec });
    }
    return out;
  }, [presentIds, entById]);

  const posOf = useMemo(() => new Map(presentNodes.map((n) => [n.id, { x: n.x, y: n.y }])), [presentNodes]);
  const nodeState = useMemo(
    () => computeEntityStates(presentIds, seed, analysis, currentTimeMs),
    [presentIds, seed, analysis, currentTimeMs],
  );

  const visibleHops = chainHops.slice(0, Math.min(chainHops.length, activeStepIndex + 1));
  const camAActive = activeCamera === "A" || activeCamera === "AB";
  const camBActive = activeCamera === "B" || activeCamera === "AB";

  return (
    <svg
      viewBox="0 0 620 310"
      className="h-full w-full rounded-[8px] border border-[var(--border-subtle)] bg-[#f8fafc]"
      role="img"
      aria-label="2D operating room floorplan showing sterile boundary and contamination flow"
    >
      <defs>
        <pattern id="or-grid-light" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#e2e8f0" strokeWidth="0.8" />
        </pattern>
        <marker id="arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#dc2626" />
        </marker>
        <marker id="arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706" />
        </marker>
        <marker id="arrow-teal" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#0d7a6f" />
        </marker>
      </defs>

      <rect width="620" height="310" fill="url(#or-grid-light)" />

      <line x1="290" y1="12" x2="290" y2="298" stroke="#cbd5e1" strokeDasharray="4 4" />
      <text x="14" y="21" className={`font-mono text-[8.5px] font-medium uppercase tracking-wider ${camAActive ? "fill-slate-700" : "fill-slate-400"}`}>
        CAM A · Overhead Table &amp; Mako
      </text>
      <text x="302" y="21" className={`font-mono text-[8.5px] font-medium uppercase tracking-wider ${camBActive ? "fill-slate-700" : "fill-slate-400"}`}>
        CAM B · Instrument Zone &amp; Perimeter
      </text>

      <rect
        x="116"
        y="38"
        width="436"
        height="194"
        rx="12"
        fill="#0d7a6f"
        fillOpacity="0.05"
        stroke="#0d7a6f"
        strokeOpacity="0.4"
        strokeWidth="1.25"
        strokeDasharray="5 4"
      />
      <text x="128" y="53" className="fill-teal-800 font-mono text-[8.5px] font-semibold uppercase tracking-wider">
        Sterile boundary
      </text>
      <text x="454" y="298" className="fill-slate-500 font-mono text-[8.5px] uppercase tracking-wider">
        Non-sterile perimeter
      </text>

      <rect x="146" y="126" width="78" height="44" rx="4" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.25" />

      {visibleHops.map((h, i) => {
        const p1 = posOf.get(h.fromId);
        const p2 = posOf.get(h.toId);
        if (!p1 || !p2) return null;
        const isCurrent = i === visibleHops.length - 1;
        const isBreach = h.hop === 0;
        const color = isBreach ? "#dc2626" : "#d97706";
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
                <rect x="-24" y="-8" width="48" height="16" rx="3" fill="#ffffff" stroke={color} strokeWidth="1" />
                <text y="3" textAnchor="middle" className="font-mono text-[8px] font-semibold" fill={color}>
                  {isBreach ? "BREACH" : `HOP ${h.hop}`}
                </text>
              </g>
            )}
          </g>
        );
      })}

      {visibleHops.length === 0 &&
        activeEdge &&
        (() => {
          const p1 = posOf.get(activeEdge.fromId);
          const p2 = posOf.get(activeEdge.toId);
          if (!p1 || !p2) return null;
          const color = activeEdge.isBreach ? "#dc2626" : "#0d7a6f";
          const { cx, cy } = arcControlPoint(p1, p2);
          return (
            <path
              d={`M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`}
              fill="none"
              stroke={color}
              strokeWidth="2.25"
              className="edge-flow"
              markerEnd={activeEdge.isBreach ? "url(#arrow-red)" : "url(#arrow-teal)"}
            />
          );
        })()}

      {presentNodes.map((n) => {
        const st = nodeState.get(n.id) ?? "sterile";
        const fill =
          st === "breach"
            ? "#fef2f2"
            : st === "contaminated"
              ? "#fffbeb"
              : st === "reset"
                ? "#ecfdf5"
                : st === "nonsterile"
                  ? "#f1f5f9"
                  : "#ffffff";
        const stroke =
          st === "breach"
            ? "#dc2626"
            : st === "contaminated"
              ? "#d97706"
              : st === "reset"
                ? "#059669"
                : st === "nonsterile"
                  ? "#64748b"
                  : "#0d7a6f";
        const textFill =
          st === "breach"
            ? "#991b1b"
            : st === "contaminated"
              ? "#92400e"
              : st === "nonsterile"
                ? "#475569"
                : "#065f46";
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
            onClick={() => onSelectEntity(n.id)}
            data-testid={`spatial-node-${n.id}`}
            data-state={st}
          >
            <title>{`${n.label} (${st})`}</title>
            {activeTarget && (
              <circle r={r + 4} fill="none" stroke={stroke} strokeOpacity={0.65} strokeWidth="1.5" strokeDasharray="3 2" />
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
            <text y="3" textAnchor="middle" className="pointer-events-none font-mono text-[8px] font-semibold" fill={textFill}>
              {st === "reset" ? "RST" : n.short.slice(0, 3).toUpperCase()}
            </text>
            <text
              y={n.shape === "table" || n.shape === "console" ? 21 : r + 11}
              textAnchor="middle"
              className="pointer-events-none fill-slate-700 text-[8.5px] font-medium"
            >
              {n.short}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/**
 * Full-bleed visual stage with floating mode pill (Graph | Floorplan + expand) — zero nested card headers.
 */
export function OrSpatialMap({
  seed,
  analysis,
  scenario,
  currentTimeMs,
  activeCamera = "AB",
  chainHops = [],
  activeStepIndex = 0,
  activeEdge = null,
  selectedEventId,
  highlightEventIds,
  onSelectEvent,
  onSelectEntity,
  expanded = false,
  onToggleExpand,
}: OrSpatialMapProps) {
  const [viewMode, setViewMode] = useState<"graph" | "floorplan">("graph");

  return (
    <div className="relative h-full min-h-[260px] w-full" data-testid="or-spatial-map">
      {/* Floating mode switch — single subtle overlay pill, no full-width header bar */}
      <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1">
        <div
          className="inline-flex overflow-hidden rounded-[6px] border border-[var(--border-default)] bg-white/95 p-0.5 shadow-xs"
          role="group"
          aria-label="Graph or floorplan view"
        >
          <button
            type="button"
            onClick={() => setViewMode("graph")}
            data-testid="spatial-mode-graph"
            className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-medium transition-[background-color,color] ${
              viewMode === "graph"
                ? "bg-[var(--accent)] text-white"
                : "text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
            }`}
          >
            <Network className="h-3 w-3" />
            <span>Graph</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("floorplan")}
            data-testid="spatial-mode-floorplan"
            className={`inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-medium transition-[background-color,color] ${
              viewMode === "floorplan"
                ? "bg-[var(--accent)] text-white"
                : "text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
            }`}
          >
            <MapIcon className="h-3 w-3" />
            <span>Floorplan</span>
          </button>
        </div>

        {onToggleExpand && (
          <button
            type="button"
            onClick={onToggleExpand}
            title={expanded ? "Restore split layout" : "Expand graph canvas"}
            aria-label={expanded ? "Restore split layout" : "Expand graph canvas"}
            className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border border-[var(--border-default)] bg-white/95 text-[var(--fg-secondary)] shadow-xs transition-[background-color,color] hover:bg-[var(--surface-2)] hover:text-[var(--fg-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          >
            {expanded ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>
        )}
      </div>

      {viewMode === "graph" ? (
        <RelateCausalGraph
          seed={seed}
          analysis={analysis}
          scenario={scenario}
          currentTimeMs={currentTimeMs}
          chainHops={chainHops}
          activeStepIndex={activeStepIndex}
          activeEdge={activeEdge}
          selectedEventId={selectedEventId}
          highlightEventIds={highlightEventIds}
          onSelectEvent={onSelectEvent}
          onSelectEntity={onSelectEntity}
        />
      ) : (
        <OrSpatialTwin2D
          seed={seed}
          analysis={analysis}
          currentTimeMs={currentTimeMs}
          activeCamera={activeCamera}
          chainHops={chainHops}
          activeStepIndex={activeStepIndex}
          activeEdge={activeEdge}
          onSelectEntity={onSelectEntity}
        />
      )}
    </div>
  );
}
