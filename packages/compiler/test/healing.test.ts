import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CanonicalGraphSchema,
  EMBEDDING_DIM,
  HealingReportSchema,
  msToAnchoredIso,
  type CanonicalGraph,
} from "@v2r/core";
import { runSelfHealing } from "../src/index.js";

const TOY_GRAPH_PATH = resolve(import.meta.dirname, "../../../fixtures/toy-or/graph.json");
const ANOMALIES_DIR = resolve(import.meta.dirname, "../../../queries/anomalies");

function loadToyOrCopy(): CanonicalGraph {
  return CanonicalGraphSchema.parse(
    JSON.parse(readFileSync(TOY_GRAPH_PATH, "utf8")) as unknown,
  );
}

describe("Graph-Guided Self-Healing P5 (T1.5)", () => {
  it("is an idempotent no-op on clean fixtures/toy-or", async () => {
    const clean = loadToyOrCopy();
    const { graph, report } = await runSelfHealing(clean, {
      anomaliesDir: ANOMALIES_DIR,
    });

    expect(HealingReportSchema.parse(report)).toEqual(report);
    expect(report.anomalies_before).toBe(0);
    expect(report.anomalies_after).toBe(0);
    expect(report.passes).toBe(0);
    expect(report.corrections).toHaveLength(0);
    expect(graph.cartridge.healing_fixes_count).toBe(0);
  });

  it("detects and heals temporal bounds, actor ubiquity, role overpopulation, and low-conf breach on corrupted toy-or", async () => {
    const corrupted = loadToyOrCopy();
    const zeroEmbedding = new Array<number>(EMBEDDING_DIM).fill(0);
    zeroEmbedding[0] = 1;

    // 1. Out-of-bounds event timestamp (A1)
    corrupted.events.push({
      id: "ev_oob",
      type: "PHASE",
      t_ms: 999_999,
      at: msToAnchoredIso(999_999),
      seq: 17,
      camera: "A",
      description: "Out of bounds phase marker",
      confidence: 0.9,
      embedding: zeroEmbedding,
      source: "vlm",
      window_id: "toy-or-w001",
    });

    // 2. Actor ubiquity (A2): circulator overlapping non_sterile_perimeter & sterile_field_zone
    //    Also tests inner-contained overlap [10_000, 30_000] inside [2_000, 70_000]
    corrupted.in_zones.push({
      entity_id: "circulator",
      zone_id: "sterile_field_zone",
      from_ms: 10_000,
      to_ms: 30_000,
      camera: "B",
    });

    // 3. Role overpopulation (A4): duplicate simultaneous CONTACT by scrub_nurse at t=30_000
    corrupted.events.push({
      id: "ev08_dup",
      type: "CONTACT",
      t_ms: 30_000,
      at: msToAnchoredIso(30_000),
      seq: 18,
      camera: "A",
      description: "Duplicate simultaneous scrub nurse contact",
      confidence: 0.85,
      embedding: zeroEmbedding,
      source: "vlm",
      window_id: "toy-or-w000",
    });
    corrupted.involves.push({
      event_id: "ev08_dup",
      entity_id: "scrub_nurse",
      role: "actor",
    });

    // 4. Isolated low-confidence breach (A5): confidence 0.35 far from any BREACH_SUSPECT
    corrupted.events.push({
      id: "ev_lowconf",
      type: "CONTACT",
      t_ms: 72_000,
      at: msToAnchoredIso(72_000),
      seq: 19,
      camera: "B",
      description: "False positive low confidence breach",
      confidence: 0.35,
      embedding: zeroEmbedding,
      source: "vlm",
      window_id: "toy-or-w001",
    });
    corrupted.contacts.push({
      from: "circulator",
      to: "mayo_stand",
      t_ms: 72_000,
      event_id: "ev_lowconf",
      camera: "B",
      confidence: 0.35,
    });

    // 5. Instrument teleport (A3): scalpel touched by scrub_nurse (t=50000) and surgeon_main (t=50500)
    //    within <1000ms without a HANDOVER within ±1000ms
    //    (Note: ev09 HANDOVER is at 40000, so 50000/50500 has no handover nearby)
    corrupted.events.push({
      id: "ev_tp1",
      type: "CONTACT",
      t_ms: 48_000,
      at: msToAnchoredIso(48_000),
      seq: 20,
      camera: "A",
      description: "Scrub nurse touches scalpel",
      confidence: 0.91,
      embedding: zeroEmbedding,
      source: "vlm",
      window_id: "toy-or-w001",
    });
    corrupted.contacts.push({
      from: "scrub_nurse",
      to: "scalpel",
      t_ms: 48_000,
      event_id: "ev_tp1",
      camera: "A",
      confidence: 0.91,
    });
    corrupted.events.push({
      id: "ev_tp2",
      type: "CONTACT",
      t_ms: 48_400,
      at: msToAnchoredIso(48_400),
      seq: 21,
      camera: "B",
      description: "Surgeon main touches scalpel 400ms later without handover",
      confidence: 0.55,
      embedding: zeroEmbedding,
      source: "vlm",
      window_id: "toy-or-w001",
    });
    corrupted.contacts.push({
      from: "surgeon_main",
      to: "scalpel",
      t_ms: 48_400,
      event_id: "ev_tp2",
      camera: "B",
      confidence: 0.55,
    });

    const { graph: healed, report } = await runSelfHealing(corrupted, {
      maxPasses: 2,
      rejectedUnknownIds: ["unknown_entity_x"],
      anomaliesDir: ANOMALIES_DIR,
    });

    expect(report.anomalies_before).toBe(5);
    expect(report.anomalies_after).toBe(0);
    expect(report.passes).toBe(1);
    expect(report.rejected_unknown_ids).toEqual(["unknown_entity_x"]);
    expect(report.corrections.length).toBe(5);
    expect(healed.cartridge.healing_fixes_count).toBe(5);
    expect(healed.corrections).toHaveLength(5);
    expect(healed.contacts.some((c) => c.event_id === "ev_tp2")).toBe(false);

    // Clamped event stays <= duration_ms
    const oobFixed = healed.events.find((e) => e.id === "ev_oob");
    expect(oobFixed?.t_ms).toBe(healed.cartridge.duration_ms);
    expect(oobFixed?.source).toBe("healed");

    // Low-confidence breach contact pruned
    expect(healed.contacts.some((c) => c.event_id === "ev_lowconf")).toBe(false);
    // Duplicate event removed
    expect(healed.events.some((e) => e.id === "ev08_dup")).toBe(false);
  });

  it("respects maxPasses=0 without mutating the graph", async () => {
    const corrupted = loadToyOrCopy();
    corrupted.contacts.push({
      from: "circulator",
      to: "mayo_stand",
      t_ms: 72_000,
      event_id: "ev15",
      camera: "B",
      confidence: 0.2,
    });

    const { graph, report } = await runSelfHealing(corrupted, {
      maxPasses: 0,
      anomaliesDir: ANOMALIES_DIR,
    });
    expect(report.anomalies_before).toBe(1);
    expect(report.anomalies_after).toBe(1);
    expect(report.passes).toBe(0);
    expect(graph.contacts.some((c) => c.event_id === "ev15")).toBe(true);
  });
});
