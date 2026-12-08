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

const KNOWN_MAP_IDS = new Set([
  "patient_site",
  "surgeon_main",
  "surgeon_assist",
  "mako_robot",
  "anesthesiologist",
  "c_arm",
  "mayo_stand",
  "scrub_nurse",
  "instrument_table",
  "circulator",
  "mako_console",
  "scalpel",
  "saw_handpiece",
  "drill",
  "retractor",
  "implant_tray",
  "suction_tube",
]);

/** Collect the entity IDs that should be visible in the 2D OR Floorplan for the current context. */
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
    if (entIds.has(id) && KNOWN_MAP_IDS.has(id)) out.push(id);
  }
  return out;
}

/**
 * Epoch-aware sterility state per entity at `currentTimeMs`.
 * Shared by both the Relate Causal Graph and the 2D OR Floorplan.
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
