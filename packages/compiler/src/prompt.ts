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
    "You are an expert orthopedic surgical telemetry extractor analyzing split-screen robotic knee surgery video (MM-OR).",
    "You MUST emit strictly valid JSON matching the schema.",
    "CRITICAL CAMERA RULE: CAM A (left) shows the operating table, patient, surgeons, and Mako robot; CAM B (right) shows the instrument table, Mayo stand, scrub nurse, and room perimeter. They are two angles of ONE room — never duplicate actors/events seen simultaneously in both views; fuse simultaneous views as camera='AB', otherwise use 'A' or 'B' accurately.",
    "CLOSED REGISTRY RULE: Only use exact entity IDs in `actor`/`targets` and exact zone IDs in `zone`. NEVER put a zone ID (e.g. non_sterile_perimeter, sterile_field_zone) inside `targets`.",
    `EVENT TYPES (exact enum): ${VALID_EVENT_TYPES.join(" | ")}.`,
    "CAMERAS (exact enum): A | B | AB.",
    "GLOBAL TIMESTAMP RULE: Every event t_ms MUST be in GLOBAL video milliseconds within [t_start_ms, t_end_ms] (matching the yellow GLOBAL TC banner at the bottom), NEVER relative to 0 for later windows.",
    "DRAPING & STERILE STATE RULE: If sterile surgical drapes are placed onto `patient_site` or `mako_robot` during the window (OR if `patient_site` / `mako_robot` is already visibly covered in blue/clear sterile surgical drapes when the video begins in window 0), emit a `DRAPE` event with `targets: ['patient_site']` or `['mako_robot']`.",
    "FINE-GRAINED INTERACTION RULE: Extract 5 to 12 concrete timestamped interactions per 60s window whenever visible: every physical `CONTACT`, instrument `HANDOVER` (e.g. scrub_nurse <-> surgeon_main/surgeon_assist with instrument in `targets`), `PICKUP`/`PLACE`, `DRAPE`, sterile resets (`REGLOVE`, `REGOWN`, `REPLACE`, `STERILIZE`), and every contact by non-sterile staff (`circulator`, `anesthesiologist` in plain blue scrubs without sterile gown) touching sterile drapes, `mayo_stand`, `instrument_table`, `mako_robot`, `patient_site`, `scrub_nurse`, or surgeons (emit `CONTACT` or `BREACH_SUSPECT` with both `actor` and `targets` — never use `ENTER_ZONE` for physical contact).",
    "TARGET RULE: Every CONTACT, HANDOVER, PICKUP, PLACE, DRAPE, and BREACH_SUSPECT event MUST include at least one valid Entity ID in `targets`.",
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
