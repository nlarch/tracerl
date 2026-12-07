import type { EventNode, EventType, InvolvesEdge, SterilePolicy } from "./schema.js";

export const RESET_EVENT_TYPES: ReadonlySet<EventType> = new Set<EventType>([
  "REPLACE",
  "STERILIZE",
  "REGLOVE",
  "REGOWN",
  "DRAPE",
]);

export const DEFAULT_CRITICAL_TARGETS = [
  "patient_site",
  "surgeon_main",
  "surgeon_assist",
  "mako_robot",
] as const;

export interface VirtualReset {
  entity: string;
  t_ms: number;
}

/**
 * Computes `sterile_from_ms` from a registry sterile policy and observed DRAPE timestamps.
 * Returns `0` for `always_sterile`, earliest `DRAPE` timestamp for `after_event:DRAPE`
 * (or `null` if never draped), and `null` for `never_sterile`.
 */
export function computeSterileFromMs(
  policy: SterilePolicy,
  drapeTimestampsMs: readonly number[],
): number | null {
  if (policy === "always_sterile") {
    return 0;
  }
  if (policy === "never_sterile") {
    return null;
  }
  if (drapeTimestampsMs.length === 0) {
    return null;
  }
  let earliest = Infinity;
  for (const ts of drapeTimestampsMs) {
    if (ts < earliest) {
      earliest = ts;
    }
  }
  return Number.isFinite(earliest) ? earliest : null;
}

/**
 * Returns true if an entity is inside the sterile field at timestamp `t_ms`.
 */
export function isSterileAt(
  entity: { sterile_from_ms: number | null },
  t_ms: number,
): boolean {
  return entity.sterile_from_ms !== null && t_ms >= entity.sterile_from_ms;
}

export interface BreachContactAssessment {
  breach: boolean;
  nonSterileSide?: "a" | "b";
  sterileSide?: "a" | "b";
}

/**
 * Determines whether a contact between `a` and `b` at `t_ms` is a primary sterility breach
 * (one entity non-sterile at `t_ms` touching one entity sterile at `t_ms`).
 */
export function isBreachContact(
  a: { sterile_from_ms: number | null },
  b: { sterile_from_ms: number | null },
  t_ms: number,
): BreachContactAssessment {
  const aSterile = isSterileAt(a, t_ms);
  const bSterile = isSterileAt(b, t_ms);
  if (aSterile === bSterile) {
    return { breach: false };
  }
  if (!aSterile && bSterile) {
    return { breach: true, nonSterileSide: "a", sterileSide: "b" };
  }
  return { breach: true, nonSterileSide: "b", sterileSide: "a" };
}

/**
 * Returns true iff there exists a reset timestamp `rt` strictly between `tStart` and `tEnd`
 * (`tStart < rt && rt < tEnd`). Resets at exact contact boundaries do NOT block propagation.
 */
export function hasResetBetween(
  resetMs: readonly number[],
  tStart: number,
  tEnd: number,
): boolean {
  if (tEnd <= tStart) {
    return false;
  }
  for (const rt of resetMs) {
    if (tStart < rt && rt < tEnd) {
      return true;
    }
  }
  return false;
}

const ACTOR_RESET_TYPES: ReadonlySet<EventType> = new Set<EventType>(["REGLOVE", "REGOWN"]);

/**
 * Extracts sorted, deduplicated reset timestamps (`REPLACE | STERILIZE | REGLOVE | REGOWN | DRAPE`)
 * per entity from canonical events and `INVOLVES` edges.
 * - `REGLOVE` / `REGOWN` reset the `actor` entity.
 * - `DRAPE` / `STERILIZE` / `REPLACE` reset `target` entities (or `actor` if no targets exist).
 */
export function extractEntityResets(
  events: readonly Pick<EventNode, "id" | "type" | "t_ms">[],
  involves: readonly InvolvesEdge[],
): Map<string, number[]> {
  const involvesByEvent = new Map<string, InvolvesEdge[]>();
  for (const inv of involves) {
    let list = involvesByEvent.get(inv.event_id);
    if (!list) {
      list = [];
      involvesByEvent.set(inv.event_id, list);
    }
    list.push(inv);
  }

  const perEntity = new Map<string, Set<number>>();
  const addReset = (entityId: string, t_ms: number): void => {
    let set = perEntity.get(entityId);
    if (!set) {
      set = new Set<number>();
      perEntity.set(entityId, set);
    }
    set.add(t_ms);
  };

  for (const ev of events) {
    if (!RESET_EVENT_TYPES.has(ev.type)) {
      continue;
    }
    const edges = involvesByEvent.get(ev.id) ?? [];
    const actors = edges.filter((e) => e.role === "actor");
    const targets = edges.filter((e) => e.role === "target");

    const recipients = ACTOR_RESET_TYPES.has(ev.type)
      ? actors
      : targets.length > 0
        ? targets
        : actors;

    for (const edge of recipients) {
      addReset(edge.entity_id, ev.t_ms);
    }
  }

  const result = new Map<string, number[]>();
  for (const [entityId, tsSet] of perEntity.entries()) {
    result.set(
      entityId,
      Array.from(tsSet).sort((x, y) => x - y),
    );
  }
  return result;
}

/**
 * Merges base `reset_ms` timestamps with virtual What-If resets for `entityId`
 * into a sorted, deduplicated array without mutating inputs.
 */
export function mergeVirtualResets(
  baseResets: readonly number[],
  virtualResets: readonly VirtualReset[],
  entityId: string,
): number[] {
  const merged = new Set<number>(baseResets);
  for (const vr of virtualResets) {
    if (vr.entity === entityId) {
      merged.add(vr.t_ms);
    }
  }
  return Array.from(merged).sort((x, y) => x - y);
}
