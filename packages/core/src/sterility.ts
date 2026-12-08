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

const PASSIVE_RESET_RE =
  /\b(remains?\s+(fully\s+)?(prepped\s+and\s+)?(sterile[- ]?)?draped|is\s+(visibly\s+)?covered\s+in|confirmed\s+as\s+(fully\s+)?draped|verified\s+as\s+(fully\s+)?draped|already\s+draped|maintained\s+in\s+sterile\s+position|are\s+pre-draped|are\s+covered\s+with\s+sterile|at\s+the\s+start\s+of\s+the\s+(window|video|recording|procedure)|removes?\s+(her|his|their)\s+sterile\s+gown|lead\s+apron)\b/i;

const POSTOP_START_RE =
  /\b(transitions?\s+to\s+postoperative|postoperative\s+phase\s+is\s+(ongoing|in\s+progress)|removing\s+the\s+sterile\s+drapes\s+from\s+the\s+patient)\b/i;

const MAKO_CONSOLE_RE =
  /\b(console|monitor|screen|terminal|computer|workstation|display|navigation\s+display|non-sterile\s+base|non-sterile\s+side|non-sterile\s+portion|non-sterile\s+inner|non-sterile\s+robotic|bottom\s+non-sterile|lower\s+portion\s+of\s+the\s+plastic\s+drape|base\/drape\s+setup|robot\s+base|cables\s+near\s+the\s+mako|outer\s+bay|near\s+bay|near\s+the\s+perimeter|peripheral\s+equipment|equipment\s+controls)\b/i;

const ASEPTIC_GOWN_TIE_RE =
  /\b(tying|ties|secures?\s+the\s+back|securing.*gown|from\s+behind.*gown|gown\/hood|adjusts?\s+sterile\s+surgical\s+gown)\b/i;

const ASEPTIC_PRESENTATION_RE =
  /\b(presents?\s+a?\s*sterile|unboxes?\s+and\s+presents|opens?\s+(and\s+hands\s+over|a\s+sterile\s+package)|hands\s+a\s+sterile\s+pack|hands\s+item\s+or\s+interacts\s+near|additional\s+sterile\s+drapes\s+or\s+items\s+near|assisting\s+the\s+scrub\s+nurse\s+with\s+securing.*drape)\b/i;

const PROXIMITY_ONLY_RE =
  /\b(walks?\s+(near|past)|stands?\s+near|standing\s+near|moves?\s+near|approaches|remains?\s+near|monitors?\s+.*\s+near|supervising|attends?\s+to\s+the\s+mako|moving\s+supply\s+trays\s+near|handling\s+equipment\s+container\s+at\s+room\s+perimeter|unsterile\s+table\s+cart|lower\s+shelf|onto\s+the\s+shelf|supply\s+area|peripheral\s+equipment|equipment\s+in\s+the\s+peripheral|suction\s+tubing\s+along\s+the\s+floor|unsterile\s+drape\s+components|non-sterile\s+side|non-sterile\s+perimeter|computer\s+workstation|computer\s+console)\b/i;

const C_ARM_IMAGING_RE = /\bc-arm\b/i;

export type BoundaryInteractionClass =
  | "physical_contact"
  | "aseptic_assist"
  | "proximity"
  | "pre_drape_setup"
  | "postop_undraping";

/**
 * Returns true if a DRAPE/REGOWN/REGLOVE event description is merely a passive
 * status observation ("remains draped", "is covered in sterile drapes") or a
 * de-gowning / lead-apron event rather than an active restorative sterility reset.
 */
export function isPassiveResetDescription(description?: string): boolean {
  if (!description) return false;
  return PASSIVE_RESET_RE.test(description);
}

/**
 * Returns true when an event referencing `mako_robot` actually describes interaction
 * with the non-sterile Mako navigation console, monitor, cables, or base.
 */
export function shouldRemapToMakoConsole(description: string): boolean {
  return MAKO_CONSOLE_RE.test(description);
}

/**
 * Detects the earliest postoperative undraping timestamp (in ms) from surgical events,
 * or `null` if the recording does not enter a postoperative undraping phase.
 */
export function detectPostopStartMs(
  events: readonly Pick<EventNode, "type" | "t_ms" | "description">[],
): number | null {
  let earliest = Infinity;
  for (const ev of events) {
    if (POSTOP_START_RE.test(ev.description)) {
      if (ev.t_ms < earliest) {
        earliest = ev.t_ms;
      }
    }
  }
  return Number.isFinite(earliest) ? earliest : null;
}

/**
 * Classifies a candidate contact between two entities when one side is non-sterile
 * and the other side is sterile, separating true intraoperative physical sterile-field
 * breaches from routine clinical duties, proximity observations, pre-drape setup,
 * and post-operative undraping.
 */
export function classifyBoundaryInteraction(options: {
  eventType: EventType;
  description: string;
  nonSterileId: string;
  sterileId: string;
  nonSterilePolicy: SterilePolicy;
  t_ms: number;
  postopStartMs: number | null;
}): BoundaryInteractionClass {
  const { eventType, description, nonSterilePolicy, t_ms, postopStartMs } = options;
  if (postopStartMs !== null && t_ms >= postopStartMs) {
    return "postop_undraping";
  }
  if (eventType === "BREACH_SUSPECT") {
    return "physical_contact";
  }
  // Pre-drape setup: undraped after_event:DRAPE equipment (e.g., mako_robot / c_arm)
  // positioned by surgical staff prior to draping is setup, not a sterile breach.
  if (nonSterilePolicy === "after_event:DRAPE") {
    return "pre_drape_setup";
  }
  if (ASEPTIC_GOWN_TIE_RE.test(description) || ASEPTIC_PRESENTATION_RE.test(description)) {
    return "aseptic_assist";
  }
  if (PROXIMITY_ONLY_RE.test(description) || C_ARM_IMAGING_RE.test(description)) {
    return "proximity";
  }
  // Routine outer-bay / non-sterile positioning of Mako unit near end of setup/procedure
  if (/\binteracts\s+with\s+the\s+mako\s+robotic\s+arm\s+positioning\b/i.test(description)) {
    return "proximity";
  }
  return "physical_contact";
}

/**
 * Extracts sorted, deduplicated reset timestamps (`REPLACE | STERILIZE | REGLOVE | REGOWN | DRAPE`)
 * per entity from canonical events and `INVOLVES` edges.
 * - `REGLOVE` / `REGOWN` reset the `actor` entity.
 * - `DRAPE` / `STERILIZE` / `REPLACE` reset `target` entities (or `actor` if no targets exist).
 * - Passive status confirmations ("remains draped", "is visibly covered") and de-gowning are excluded.
 */
export function extractEntityResets(
  events: readonly (Pick<EventNode, "id" | "type" | "t_ms"> & { description?: string })[],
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
    if (isPassiveResetDescription(ev.description)) {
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
