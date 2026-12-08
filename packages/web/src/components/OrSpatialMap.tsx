import { Box, Maximize2, Minimize2 } from "lucide-react";
import { lazy, Suspense, useMemo, useState } from "react";
import type { Analysis } from "../domain/analysis";
import type { SeedPayload } from "../domain/schema";
import { mmss } from "../lib/time";
import {
  CAMERA_PRESETS,
  collectPresentEntityIds,
  computeEntityStates,
  type CameraPreset,
  type SpatialHop,
} from "./spatial/sceneSpec";

export type { SpatialHop };

const OrSpatialTwin3D = lazy(() =>
  import("./spatial/OrSpatialTwin3D").then((m) => ({ default: m.OrSpatialTwin3D })),
);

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
  surgeon_main: { short: "Surgeon Main", x: 185, y: 80, shape: "person" },
  surgeon_assist: { short: "Surgeon Assist", x: 185, y: 204, shape: "person" },
  mako_robot: { short: "Mako Arm", x: 94, y: 196, shape: "robot" },
  anesthesiologist: { short: "Anesthesia", x: 64, y: 118, shape: "person" },
  c_arm: { short: "C-Arm", x: 84, y: 50, shape: "console" },
  mayo_stand: { short: "Mayo Stand", x: 320, y: 142, shape: "table" },
  scrub_nurse: { short: "Scrub Nurse", x: 422, y: 142, shape: "person" },
  instrument_table: { short: "Instrument Table", x: 486, y: 86, shape: "table" },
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
}: Omit<OrSpatialMapProps, "expanded" | "onToggleExpand">) {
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

      <line x1="290" y1="12" x2="290" y2="298" stroke="#202026" strokeDasharray="3 4" />
      <text x="14" y="21" className={`font-mono text-[8.5px] uppercase tracking-wider ${camAActive ? "fill-zinc-400" : "fill-zinc-600"}`}>
        CAM A · OVERHEAD TABLE & MAKO ARM
      </text>
      <text x="302" y="21" className={`font-mono text-[8.5px] uppercase tracking-wider ${camBActive ? "fill-zinc-400" : "fill-zinc-600"}`}>
        CAM B · INSTRUMENT ZONE & PERIMETER
      </text>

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

      <rect x="146" y="126" width="78" height="44" rx="4" fill="#141418" stroke="#27272e" strokeWidth="1.25" />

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
  );
}

/**
 * Unified 3D CAD + 2D SVG Operating Room Spatial Twin synchronized with Causal Chain Replay,
 * Swimlane selection, and What-If counterfactual scenarios.
 * Automatically falls back to 2D SVG when WebGL is unavailable.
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
  expanded = false,
  onToggleExpand,
}: OrSpatialMapProps) {
  const [mode, setMode] = useState<"3d" | "2d">("3d");
  const [webglAvailable, setWebglAvailable] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("iso");
  const [presetTick, setPresetTick] = useState(0);

  const effectiveMode = mode === "3d" && webglAvailable ? "3d" : "2d";
  const camAActive = activeCamera === "A" || activeCamera === "AB";
  const camBActive = activeCamera === "B" || activeCamera === "AB";

  const fallback2D = (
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
  );

  return (
    <div
      className="flex h-full min-h-0 flex-col rounded-[4px] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-2"
      data-testid="or-spatial-map"
    >
      <div className="mb-1.5 flex shrink-0 flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-secondary)]">
            <Box className="h-3 w-3 text-[var(--accent)]" />
            OR Spatial Twin
          </span>
          <span className="rounded-[3px] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--fg-primary)] tabular">
            T = {mmss(currentTimeMs)}
          </span>
          <div className="hidden items-center gap-1.5 font-mono text-[10px] sm:flex">
            <span className={camAActive ? "text-emerald-400" : "text-[var(--fg-muted)]"}>CAM A</span>
            <span className="text-[var(--border-default)]">|</span>
            <span className={camBActive ? "text-emerald-400" : "text-[var(--fg-muted)]"}>CAM B</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {effectiveMode === "3d" && (
            <div
              className="inline-flex overflow-hidden rounded-[3px] border border-[var(--border-default)] bg-[var(--surface-0)]"
              role="group"
              aria-label="3D camera presets"
            >
              {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setCameraPreset(key);
                    setPresetTick((n) => n + 1);
                  }}
                  data-testid={`cam-preset-${key}`}
                  className={`px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                    cameraPreset === key
                      ? "bg-[var(--accent-muted)] font-medium text-[var(--fg-primary)]"
                      : "text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                  }`}
                >
                  {CAMERA_PRESETS[key].label}
                </button>
              ))}
            </div>
          )}

          {webglAvailable && (
            <div
              className="inline-flex overflow-hidden rounded-[3px] border border-[var(--border-default)] bg-[var(--surface-0)]"
              role="group"
              aria-label="Spatial dimension mode"
            >
              {(["3d", "2d"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  data-testid={`spatial-mode-${m}`}
                  className={`px-1.5 py-0.5 font-mono text-[10px] uppercase transition-colors ${
                    effectiveMode === m
                      ? "bg-[var(--surface-3)] font-semibold text-[var(--fg-primary)]"
                      : "text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          )}

          {onToggleExpand && (
            <button
              type="button"
              onClick={onToggleExpand}
              title={expanded ? "Restore split layout" : "Expand spatial viewport"}
              aria-label={expanded ? "Restore split layout" : "Expand spatial viewport"}
              className="inline-flex h-5 w-5 items-center justify-center rounded-[3px] border border-[var(--border-default)] bg-[var(--surface-2)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
            >
              {expanded ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1">
        {effectiveMode === "3d" ? (
          <Suspense fallback={fallback2D}>
            <OrSpatialTwin3D
              seed={seed}
              analysis={analysis}
              currentTimeMs={currentTimeMs}
              activeCamera={activeCamera}
              chainHops={chainHops}
              activeStepIndex={activeStepIndex}
              activeEdge={activeEdge}
              cameraPreset={cameraPreset}
              presetTick={presetTick}
              onSelectEntity={onSelectEntity}
              onWebglUnavailable={() => setWebglAvailable(false)}
            />
          </Suspense>
        ) : (
          fallback2D
        )}
      </div>
    </div>
  );
}
