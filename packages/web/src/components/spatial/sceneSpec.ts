import type { Analysis } from "../../domain/analysis";
import type { SeedPayload } from "../../domain/schema";

export interface SpatialHop {
  id: string;
  fromId: string;
  toId: string;
  t_ms: number;
  camera: string;
  hop: number;
}

export type SpatialNodeState = "nonsterile" | "sterile" | "breach" | "contaminated" | "reset";
export type CameraPreset = "iso" | "camA" | "camB" | "top";

export type Entity3DShape = "table" | "robot" | "console" | "mayo" | "inst_table" | "c_arm" | "person" | "tool";
export type UniformRole = "surgeon" | "scrub" | "nonsterile" | "equipment";

export interface Entity3DSpec {
  short: string;
  x: number;
  z: number;
  shape: Entity3DShape;
  uniform: UniformRole;
  /** Y anchor height for projected HTML labels and causal arc endpoints. */
  anchorY: number;
}

/**
 * Metric 3D coordinates (meters, Y-up, floor at Y = 0) of the MM-OR robotic orthopedic suite.
 * Matches registry/mmor-or.yaml:
 * - Left half (x < -0.35, CAM A): operating table, patient_site, surgeons, draped Mako robot, anesthesiologist, C-arm
 * - Right half (x > -0.35, CAM B): Mayo stand, scrub nurse, back instrument table, outer perimeter (circulator, Mako console)
 */
export const OR_ENTITIES_3D: Record<string, Entity3DSpec> = {
  // CAM A — Sterile Surgical Field
  patient_site: { short: "Patient Site", x: -2.0, z: 0.0, shape: "table", uniform: "equipment", anchorY: 1.05 },
  surgeon_main: { short: "Surgeon Main", x: -2.0, z: -1.15, shape: "person", uniform: "surgeon", anchorY: 1.72 },
  surgeon_assist: { short: "Surgeon Assist", x: -2.0, z: 1.15, shape: "person", uniform: "surgeon", anchorY: 1.72 },
  mako_robot: { short: "Mako Arm", x: -3.5, z: 1.05, shape: "robot", uniform: "equipment", anchorY: 1.78 },
  // CAM A — Head of Table (Non-sterile)
  anesthesiologist: { short: "Anesthesia", x: -4.2, z: -0.55, shape: "person", uniform: "nonsterile", anchorY: 1.72 },
  c_arm: { short: "C-Arm", x: -3.8, z: -2.0, shape: "c_arm", uniform: "equipment", anchorY: 1.82 },
  // CAM B — Sterile Instrument Zone
  mayo_stand: { short: "Mayo Stand", x: 0.2, z: 0.1, shape: "mayo", uniform: "equipment", anchorY: 1.02 },
  scrub_nurse: { short: "Scrub Nurse", x: 1.65, z: 0.15, shape: "person", uniform: "scrub", anchorY: 1.72 },
  instrument_table: { short: "Instrument Table", x: 2.85, z: -0.95, shape: "inst_table", uniform: "equipment", anchorY: 1.02 },
  // CAM B — Outer Non-Sterile Perimeter
  circulator: { short: "Circulator", x: 4.1, z: 2.05, shape: "person", uniform: "nonsterile", anchorY: 1.72 },
  mako_console: { short: "Mako Console", x: 1.85, z: 2.25, shape: "console", uniform: "equipment", anchorY: 1.62 },
  // Instruments (docked cleanly at surgical / table zone)
  scalpel: { short: "Scalpel", x: 0.55, z: -0.95, shape: "tool", uniform: "equipment", anchorY: 1.05 },
  saw_handpiece: { short: "Bone Saw", x: 1.25, z: -1.35, shape: "tool", uniform: "equipment", anchorY: 1.05 },
  drill: { short: "Drill", x: 2.15, z: -1.5, shape: "tool", uniform: "equipment", anchorY: 1.05 },
  retractor: { short: "Retractor", x: 0.35, z: 1.05, shape: "tool", uniform: "equipment", anchorY: 1.05 },
  implant_tray: { short: "Implant Tray", x: 3.35, z: 0.35, shape: "tool", uniform: "equipment", anchorY: 1.05 },
  suction_tube: { short: "Suction", x: -0.75, z: 1.05, shape: "tool", uniform: "equipment", anchorY: 1.05 },
};

export const CORE_OR_ENTITY_IDS: readonly string[] = [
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
];

export const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number]; label: string }> = {
  iso: { pos: [0.5, 6.2, 8.0], target: [0.0, 0.45, 0.2], label: "Iso 3D" },
  camA: { pos: [-5.6, 4.9, 4.0], target: [-2.1, 0.65, 0.2], label: "CAM A" },
  camB: { pos: [6.4, 5.2, 4.8], target: [1.3, 0.55, 0.2], label: "CAM B" },
  top: { pos: [0.0, 10.4, 0.01], target: [0.0, 0.0, 0.0], label: "Top" },
};

export const STATE_COLOR: Record<SpatialNodeState, string> = {
  breach: "#ef4444",
  contaminated: "#f59e0b",
  reset: "#10b981",
  sterile: "#10b981",
  nonsterile: "#52525b",
};

/** Collect the entity IDs that should be visible in the Spatial Twin for the current context. */
export function collectPresentEntityIds(
  seed: SeedPayload,
  analysis: Analysis,
  chainHops: readonly SpatialHop[],
  activeEdge: { fromId: string; toId: string } | null,
): string[] {
  const entIds = new Set(seed.entities.map((e) => e.id));
  const used = new Set<string>(CORE_OR_ENTITY_IDS);
  for (const h of chainHops) {
    used.add(h.fromId);
    used.add(h.toId);
  }
  if (activeEdge) {
    used.add(activeEdge.fromId);
    used.add(activeEdge.toId);
  }
  for (const c of analysis.contaminated) used.add(c.entity);
  const out: string[] = [];
  for (const id of used) {
    if (entIds.has(id) && OR_ENTITIES_3D[id]) out.push(id);
  }
  return out;
}

/**
 * Epoch-aware sterility state per entity at `currentTimeMs`.
 * Shared verbatim by both the 3D CAD Twin and 2D SVG Twin.
 */
export function computeEntityStates(
  presentIds: readonly string[],
  seed: SeedPayload,
  analysis: Analysis,
  currentTimeMs: number,
): Map<string, SpatialNodeState> {
  const entById = new Map(seed.entities.map((e) => [e.id, e]));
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
  const map = new Map<string, SpatialNodeState>();
  for (const id of presentIds) {
    const ent = entById.get(id);
    if (!ent || ent.sterile_from_ms === null || currentTimeMs < ent.sterile_from_ms) {
      map.set(id, "nonsterile");
      continue;
    }
    const bAt = latestBreachAt.get(id);
    const cAt = contaminatedAtT.get(id);
    const latestT = bAt !== undefined && cAt !== undefined ? Math.max(bAt, cAt) : (bAt ?? cAt);
    const hasResetAfter = latestT !== undefined && ent.reset_ms.some((rt) => latestT < rt && rt <= currentTimeMs);
    if (hasResetAfter) {
      map.set(id, "reset");
    } else if (bAt !== undefined) {
      map.set(id, "breach");
    } else if (cAt !== undefined) {
      map.set(id, "contaminated");
    } else {
      map.set(id, "sterile");
    }
  }
  return map;
}
