import { createHash } from "node:crypto";
import type { Registry } from "@v2r/core";
import type { WindowSpec } from "./windowing.js";

export interface BuiltPrompt {
  systemPrompt: string;
  userPrompt: string;
  promptHash: string;
}

/**
 * Builds the deterministic VLM perception prompt embedding the closed canonical registry,
 * visual uniform cues, dual-camera deduplication rule ("two angles of one room, never
 * duplicate actors"), and previous window caption continuity.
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
    "You are an orthopedic surgical telemetry extractor.",
    "You MUST emit strictly valid JSON matching VlmWindowOutputSchema.",
    "CRITICAL CAMERA RULE: CAM A (left) and CAM B (right) show two angles of one room, never duplicate actors or events seen simultaneously in both views; fuse them as camera='AB'.",
    "CLOSED REGISTRY RULE: Only use exact entity IDs and zone IDs listed below. Never invent new IDs.",
    "",
    "Entities:",
    entityLines,
    "",
    "Zones:",
    zoneLines,
  ].join("\n");

  const userPrompt = [
    `Window: ${window.window_id} [${window.t_start_ms} ms .. ${window.t_end_ms} ms]`,
    `Previous window caption: ${previousCaption ?? "(none — start of surgery)"}`,
    "Extract all observable sterile contacts, handovers, pickups, placements, draping, reglove/regown/sterilize/replace resets, zone entries/exits, suspected breaches, and surgical phases.",
    "Return JSON with keys: { window_id, t_start_ms, t_end_ms, caption, events: [{ type, t_ms, camera, actor, targets, zone, description, confidence }] }.",
  ].join("\n");

  const promptHash = createHash("sha256")
    .update(systemPrompt)
    .update("\n---\n")
    .update(registry.version)
    .digest("hex");

  return { systemPrompt, userPrompt, promptHash };
}
