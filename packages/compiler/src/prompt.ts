import { createHash } from "node:crypto";
import type { Registry } from "@v2r/core";
import type { WindowSpec } from "./windowing.js";

export interface BuiltPrompt {
  systemPrompt: string;
  userPrompt: string;
  promptHash: string;
}

const VALID_EVENT_TYPES = [
  "CONTACT",
  "HANDOVER",
  "PICKUP",
  "PLACE",
  "DRAPE",
  "REPLACE",
  "STERILIZE",
  "REGLOVE",
  "REGOWN",
  "ENTER_ZONE",
  "EXIT_ZONE",
  "BREACH_SUSPECT",
  "PHASE",
] as const;

/**
 * Builds the deterministic VLM perception prompt embedding the closed canonical registry,
 * visual uniform cues, dual-camera deduplication rule ("two angles of one room, never
 * duplicate actors"), strict EventType/camera enums, and global timestamp rules.
 */
export function buildWindowPrompt(options: {
  registry: Registry;
  window: WindowSpec;
  previousCaption?: string;
}): BuiltPrompt {
  const { registry, window, previousCaption } = options;

  const entityLines = registry.entities
    .map(
      (e) =>
        `- ${e.id} (${e.kind}, policy=${e.sterile_policy}): ${e.role}. Visual cue: ${e.visual_signature}`,
    )
    .join("\n");

  const zoneLines = registry.zones
    .map((z) => `- ${z.id} (sterile=${z.sterile}): ${z.description ?? z.id}`)
    .join("\n");

  const systemPrompt = [
    "You are an orthopedic surgical telemetry extractor analyzing split-screen robotic knee surgery video.",
    "You MUST emit strictly valid JSON matching the schema.",
    "CRITICAL CAMERA RULE: CAM A (left) and CAM B (right) show two angles of one room, never duplicate actors or events seen simultaneously in both views; fuse them as camera='AB'.",
    "CLOSED REGISTRY RULE: Only use exact entity IDs and zone IDs listed below. Never invent new IDs.",
    `EVENT TYPES (exact enum): ${VALID_EVENT_TYPES.join(" | ")}.`,
    "CAMERAS (exact enum): A | B | AB.",
    "GLOBAL TIMESTAMP RULE: Every event t_ms MUST be in GLOBAL video milliseconds within [t_start_ms, t_end_ms] (matching the yellow GLOBAL TC banner at the bottom), NEVER relative to 0 for later windows.",
    "TARGET RULE: Every CONTACT, HANDOVER, PICKUP, PLACE, and BREACH_SUSPECT event MUST include at least one valid target entity ID in `targets` (e.g. actor=circulator, targets=['mayo_stand']).",
    "STERILITY FOCUS: Pay close attention to non-sterile personnel (circulator, anesthesiologist) approaching or touching sterile surfaces/instruments (mayo_stand, instrument_table, mako_robot, patient_site, scrub_nurse, surgeon_main, surgeon_assist), instrument handovers, and any sterile resets (DRAPE, REGLOVE, REGOWN, REPLACE, STERILIZE).",
    "",
    "Entities:",
    entityLines,
    "",
    "Zones:",
    zoneLines,
  ].join("\n");

  const userPrompt = [
    `Window: ${window.window_id} (GLOBAL bounds: ${window.t_start_ms} ms .. ${window.t_end_ms} ms)`,
    `Previous window caption: ${previousCaption ?? "(none — start of surgery)"}`,
    `Extract all observable sterile contacts, handovers, pickups, placements, draping, reglove/regown/sterilize/replace resets, zone entries/exits, suspected breaches, and surgical phases occurring between ${window.t_start_ms} ms and ${window.t_end_ms} ms.`,
    `Return JSON with keys: { window_id: "${window.window_id}", t_start_ms: ${window.t_start_ms}, t_end_ms: ${window.t_end_ms}, caption, events: [{ type, t_ms, camera, actor, targets, zone, description, confidence }] }.`,
  ].join("\n");

  const promptHash = createHash("sha256")
    .update(systemPrompt)
    .update("\n---\n")
    .update(registry.version)
    .digest("hex");

  return { systemPrompt, userPrompt, promptHash };
}
