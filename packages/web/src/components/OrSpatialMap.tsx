import { Maximize2, Minimize2 } from "lucide-react";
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
  chainHops = [],
  activeStepIndex = 0,
  activeEdge = null,
  onSelectEntity,
}: Pick<
  OrSpatialMapProps,
  "seed" | "analysis" | "currentTimeMs" | "chainHops" | "activeStepIndex" | "activeEdge" | "onSelectEntity"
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

  return (
    <svg
      viewBox="0 0 620 310"
      className="h-full min-h-[340px] w-full rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-1)]"
      role="img"
      aria-label="2D operating room floorplan showing sterile boundary and contamination flow"
    >
      <defs>
        <marker id="arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#D63D2E" />
        </marker>
        <marker id="arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#C97A16" />
        </marker>
        <marker id="arrow-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#015E87" />
        </marker>
      </defs>

      <rect
        x="116"
        y="36"
        width="436"
        height="196"
        rx="10"
        fill="#EBF7F0"
        fillOpacity="0.45"
        stroke="#2E7D52"
        strokeOpacity="0.45"
        strokeWidth="1.2"
        strokeDasharray="5 4"
      />
      <text x="128" y="52" fill="#1B5636" className="font-mono text-[9px] font-medium">
        Sterile field
      </text>

      <rect x="146" y="126" width="78" height="44" rx="4" fill="#FFFFFF" stroke="#D2D0C8" strokeWidth="1.2" />

      {visibleHops.map((h, i) => {
        const p1 = posOf.get(h.fromId);
        const p2 = posOf.get(h.toId);
        if (!p1 || !p2) return null;
        const isCurrent = i === visibleHops.length - 1;
        const isBreach = h.hop === 0;
        const color = isBreach ? "#D63D2E" : "#C97A16";
        const { cx, cy, lx, ly } = arcControlPoint(p1, p2);
        return (
          <g key={`${h.id}-${i}`} data-testid="spatial-hop">
            <path
              d={`M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`}
              fill="none"
              stroke={color}
              strokeWidth={isCurrent ? 2.2 : 1.4}
              strokeOpacity={isCurrent ? 0.95 : 0.45}
              className={isCurrent ? "edge-flow" : undefined}
              markerEnd={isBreach ? "url(#arrow-red)" : "url(#arrow-amber)"}
            />
            {isCurrent && (
              <g transform={`translate(${lx}, ${ly})`}>
                <rect x="-24" y="-8" width="48" height="16" rx="8" fill="#FFFFFF" stroke={color} strokeWidth="1" />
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
          const color = activeEdge.isBreach ? "#D63D2E" : "#015E87";
          const { cx, cy } = arcControlPoint(p1, p2);
          return (
            <path
              d={`M ${p1.x} ${p1.y} Q ${cx} ${cy} ${p2.x} ${p2.y}`}
              fill="none"
              stroke={color}
              strokeWidth="2"
              className="edge-flow"
              markerEnd={activeEdge.isBreach ? "url(#arrow-red)" : "url(#arrow-blue)"}
            />
          );
        })()}

      {presentNodes.map((n) => {
        const st = nodeState.get(n.id) ?? "sterile";
        const fill =
          st === "breach"
            ? "#FDECEB"
            : st === "contaminated"
              ? "#FEF5E7"
              : st === "reset"
                ? "#EBF7F0"
                : st === "nonsterile"
                  ? "#ECEEF2"
                  : "#FFFFFF";
        const stroke =
          st === "breach"
            ? "#D63D2E"
            : st === "contaminated"
              ? "#C97A16"
              : st === "reset"
                ? "#2E7D52"
                : st === "nonsterile"
                  ? "#4A515B"
                  : "#2E7D52";
        const r = n.shape === "tool" ? 10 : n.shape === "person" ? 14 : 16;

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
            <circle r={r} fill={fill} stroke={stroke} strokeWidth="1.5" />
            <text y={r + 12} textAnchor="middle" fill="#0D0F12" className="pointer-events-none text-[9px] font-medium">
              {n.short}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function OrSpatialMap({
  seed,
  analysis,
  scenario,
  currentTimeMs,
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
    <div className="relative h-full min-h-[340px] w-full" data-testid="or-spatial-map">
      <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5">
        <div
          className="inline-flex overflow-hidden rounded-[5px] border border-[var(--border-default)] bg-[var(--surface-1)] p-0.5"
          role="group"
          aria-label="Graph or floorplan view"
        >
          <button
            type="button"
            onClick={() => setViewMode("graph")}
            data-testid="spatial-mode-graph"
            className={`cursor-pointer rounded-[3px] px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
              viewMode === "graph"
                ? "bg-[var(--fg-primary)] text-white"
                : "text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
            }`}
          >
            Graph
          </button>
          <button
            type="button"
            onClick={() => setViewMode("floorplan")}
            data-testid="spatial-mode-floorplan"
            className={`cursor-pointer rounded-[3px] px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
              viewMode === "floorplan"
                ? "bg-[var(--fg-primary)] text-white"
                : "text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
            }`}
          >
            Floorplan
          </button>
        </div>

        {onToggleExpand && (
          <button
            type="button"
            onClick={onToggleExpand}
            title={expanded ? "Restore split layout" : "Expand graph canvas"}
            aria-label={expanded ? "Restore split layout" : "Expand graph canvas"}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] border border-[var(--border-default)] bg-[var(--surface-1)] text-[var(--fg-secondary)] transition-colors hover:border-[var(--fg-primary)] hover:text-[var(--fg-primary)]"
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
          chainHops={chainHops}
          activeStepIndex={activeStepIndex}
          activeEdge={activeEdge}
          onSelectEntity={onSelectEntity}
        />
      )}
    </div>
  );
}
