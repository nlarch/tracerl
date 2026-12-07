import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Database, type ParamValue } from "@relate/relate";
import {
  CanonicalGraphSchema,
  HealingReportSchema,
  computeSterileFromMs,
  extractEntityResets,
  ingestCanonicalGraph,
  msToAnchoredIso,
  type CanonicalGraph,
  type CorrectionNode,
  type HealingAnomaly,
  type HealingReport,
  type Registry,
} from "@v2r/core";

const ANOMALY_FILES = [
  "a1_temporal_bounds.cypher",
  "a2_actor_ubiquity.cypher",
  "a3_instrument_teleport.cypher",
  "a4_role_overpopulation.cypher",
  "a5_isolated_low_conf_breach.cypher",
] as const;

interface RawAnomalyRow {
  anomaly_type: string;
  [key: string]: unknown;
}

function runAuditPass(graph: CanonicalGraph, anomaliesDir: string): RawAnomalyRow[] {
  const db = Database.open(":memory:");
  const conn = db.connect();

  ingestCanonicalGraph(
    {
      run(cypher: string, params?: Record<string, unknown>): void {
        conn.query(cypher, params as { [name: string]: ParamValue } | undefined);
      },
    },
    graph,
  );

  const rows: RawAnomalyRow[] = [];
  for (const file of ANOMALY_FILES) {
    const cypher = readFileSync(resolve(anomaliesDir, file), "utf8");
    const res = conn.query(cypher, {});
    for (const row of res.rows) {
      if (typeof row["anomaly_type"] === "string") {
        rows.push(row as RawAnomalyRow);
      }
    }
  }
  return rows;
}

function asStr(v: unknown): string {
  return typeof v === "string" ? v : String(v ?? "");
}

function asNum(v: unknown): number {
  return typeof v === "bigint" ? Number(v) : Number(v ?? 0);
}

export type ReperceiveAnomalyHook = (
  anomaly: RawAnomalyRow,
  graph: CanonicalGraph,
) => Promise<{
  resolved: boolean;
  dropEventId?: string;
  updatedTimestampMs?: number;
  rationale?: string;
} | null>;

/**
 * Recomputes denormalized `reset_ms`, `sterile_from_ms`, `sterile_field`, `seq`,
 * and `in_zones` order after P5 mutations.
 */
function recomputeEntitySterilityAndOrder(
  graph: CanonicalGraph,
  registry?: Registry,
): CanonicalGraph {
  graph.events.sort((a, b) => {
    if (a.t_ms !== b.t_ms) return a.t_ms - b.t_ms;
    return a.id.localeCompare(b.id);
  });
  graph.events = graph.events.map((ev, idx) => ({ ...ev, seq: idx + 1 }));

  graph.in_zones.sort((a, b) => {
    if (a.from_ms !== b.from_ms) return a.from_ms - b.from_ms;
    if (a.entity_id !== b.entity_id) return a.entity_id.localeCompare(b.entity_id);
    return a.zone_id.localeCompare(b.zone_id);
  });

  const resetsByEntity = extractEntityResets(graph.events, graph.involves);
  const drapesByEntity = new Map<string, number[]>();
  for (const ev of graph.events) {
    if (ev.type !== "DRAPE") continue;
    for (const inv of graph.involves) {
      if (inv.event_id === ev.id && inv.role === "target") {
        const list = drapesByEntity.get(inv.entity_id) ?? [];
        list.push(ev.t_ms);
        drapesByEntity.set(inv.entity_id, list);
      }
    }
  }

  const regById = new Map(registry?.entities.map((e) => [e.id, e]) ?? []);
  graph.entities = graph.entities.map((ent) => {
    const reg = regById.get(ent.id);
    const sterileFrom = reg
      ? computeSterileFromMs(reg.sterile_policy, drapesByEntity.get(ent.id) ?? [])
      : ent.sterile_from_ms;
    return {
      ...ent,
      sterile_field: sterileFrom !== null,
      sterile_from_ms: sterileFrom,
      reset_ms: resetsByEntity.get(ent.id) ?? [],
    };
  });

  return graph;
}

/**
 * Graph-Guided Self-Healing loop (P5):
 * Executes the 5 Cypher 25 anomaly audits on an in-memory Relate staging graph,
 * applies deterministic fixes (and optional targeted VLM re-perception) for up to
 * `maxPasses` (default 2), recomputes entity sterility & reset invariants, records
 * `:Correction` nodes, and emits a validated `HealingReport`.
 */
export async function runSelfHealing(
  graphInput: CanonicalGraph,
  options: {
    maxPasses?: number;
    rejectedUnknownIds?: readonly string[];
    anomaliesDir?: string;
    registry?: Registry;
    reperceiveAnomaly?: ReperceiveAnomalyHook;
  } = {},
): Promise<{ graph: CanonicalGraph; report: HealingReport }> {
  const maxPasses = Math.max(0, options.maxPasses ?? 2);
  const anomaliesDir =
    options.anomaliesDir ?? resolve(import.meta.dirname, "../../../queries/anomalies");

  let current = CanonicalGraphSchema.parse(structuredClone(graphInput));
  const initialAnomalies = runAuditPass(current, anomaliesDir);
  const anomaliesBefore = initialAnomalies.length;

  const corrections: CorrectionNode[] = [...current.corrections];
  const recordedAnomalies: HealingAnomaly[] = [];
  let passesExecuted = 0;

  let pending = initialAnomalies;
  for (let pass = 1; pass <= maxPasses && pending.length > 0; pass++) {
    passesExecuted = pass;
    let fixedInPass = 0;

    for (const item of pending) {
      const aType = item.anomaly_type;

      if (aType === "TEMPORAL_BOUNDS") {
        const eventId = asStr(item["event_id"]);
        const evIdx = current.events.findIndex((e) => e.id === eventId);
        const ev = current.events[evIdx];
        if (ev) {
          const clamped = Math.max(0, Math.min(current.cartridge.duration_ms, ev.t_ms));
          const before = { t_ms: ev.t_ms };
          current.events[evIdx] = {
            ...ev,
            t_ms: clamped,
            at: msToAnchoredIso(clamped),
            source: "healed",
          };
          current.contacts = current.contacts.map((c) =>
            c.event_id === eventId ? { ...c, t_ms: clamped } : c,
          );
          const corId = `cor-${String(corrections.length + 1).padStart(4, "0")}`;
          corrections.push({
            id: corId,
            anomaly_type: aType,
            pass,
            before,
            after: { t_ms: clamped },
            rationale: `Clamped out-of-bounds event "${eventId}" timestamp to [0, ${current.cartridge.duration_ms}] ms`,
            target_event_id: eventId,
          });
          recordedAnomalies.push({
            anomaly_type: aType,
            event_id: eventId,
            description: `Event "${eventId}" timestamp ${before.t_ms} ms exceeded cartridge bounds`,
            resolved: true,
          });
          fixedInPass++;
        }
      } else if (aType === "ACTOR_UBIQUITY") {
        const entityId = asStr(item["entity_id"]);
        const zone1 = asStr(item["zone1"]);
        const zone2 = asStr(item["zone2"]);
        const from2 = asNum(item["from2"]);
        const to2 = asNum(item["to2"]);
        const izIdx = current.in_zones.findIndex(
          (iz) =>
            iz.entity_id === entityId &&
            iz.zone_id === zone1 &&
            iz.from_ms < to2 &&
            from2 < iz.to_ms,
        );
        const iz = current.in_zones[izIdx];
        if (iz) {
          const before = { zone_id: iz.zone_id, from_ms: iz.from_ms, to_ms: iz.to_ms };
          let after: Record<string, unknown>;
          if (iz.from_ms < from2) {
            current.in_zones[izIdx] = { ...iz, to_ms: from2 };
            after = { zone_id: iz.zone_id, from_ms: iz.from_ms, to_ms: from2 };
          } else if (to2 < iz.to_ms) {
            current.in_zones[izIdx] = { ...iz, from_ms: to2 };
            after = { zone_id: iz.zone_id, from_ms: to2, to_ms: iz.to_ms };
          } else {
            current.in_zones.splice(izIdx, 1);
            after = { removed: true };
          }
          const fallbackEventId =
            current.events.find((e) => e.t_ms >= iz.from_ms)?.id ??
            current.events[0]?.id ??
            "none";
          const corId = `cor-${String(corrections.length + 1).padStart(4, "0")}`;
          corrections.push({
            id: corId,
            anomaly_type: aType,
            pass,
            before,
            after,
            rationale: `Resolved overlapping IN_ZONE interval (${zone1} vs ${zone2}) for "${entityId}"`,
            target_event_id: fallbackEventId,
          });
          recordedAnomalies.push({
            anomaly_type: aType,
            entity_id: entityId,
            description: `Actor "${entityId}" overlapped zones "${zone1}" and "${zone2}"`,
            resolved: true,
          });
          fixedInPass++;
        }
      } else if (aType === "INSTRUMENT_TELEPORT") {
        const eid1 = asStr(item["event_id_1"]);
        const eid2 = asStr(item["event_id_2"]);
        const conf1 = asNum(item["conf_1"]);
        const conf2 = asNum(item["conf_2"]);
        const dropId = conf1 <= conf2 ? eid1 : eid2;
        const hadContact = current.contacts.some((c) => c.event_id === dropId);
        if (hadContact) {
          current.contacts = current.contacts.filter((c) => c.event_id !== dropId);
          current.events = current.events.map((e) =>
            e.id === dropId ? { ...e, source: "healed" } : e,
          );
          const corId = `cor-${String(corrections.length + 1).padStart(4, "0")}`;
          corrections.push({
            id: corId,
            anomaly_type: aType,
            pass,
            before: { contact_event_id: dropId, removed: false },
            after: { contact_event_id: dropId, removed: true },
            rationale: `Removed lower-confidence teleportation contact "${dropId}"`,
            target_event_id: dropId,
          });
          recordedAnomalies.push({
            anomaly_type: aType,
            event_id: dropId,
            entity_id: asStr(item["entity_id"]),
            description: `Impossible instrument teleportation across "${eid1}" and "${eid2}"`,
            resolved: true,
          });
          fixedInPass++;
        }
      } else if (aType === "ROLE_OVERPOPULATION") {
        const dropId = asStr(item["event_id_2"]);
        const exists = current.events.some((e) => e.id === dropId);
        if (exists) {
          current.events = current.events.filter((e) => e.id !== dropId);
          current.contacts = current.contacts.filter((c) => c.event_id !== dropId);
          current.involves = current.involves.filter((inv) => inv.event_id !== dropId);
          const corId = `cor-${String(corrections.length + 1).padStart(4, "0")}`;
          const surviveId = asStr(item["event_id_1"]);
          corrections.push({
            id: corId,
            anomaly_type: aType,
            pass,
            before: { duplicate_event_id: dropId },
            after: { deduplicated_into: surviveId },
            rationale: `Deduplicated simultaneous identical-role event "${dropId}" into "${surviveId}"`,
            target_event_id: surviveId,
          });
          recordedAnomalies.push({
            anomaly_type: aType,
            event_id: dropId,
            entity_id: asStr(item["entity_id"]),
            description: `Simultaneous duplicate event "${dropId}" for entity "${asStr(item["entity_id"])}"`,
            resolved: true,
          });
          fixedInPass++;
        }
      } else if (aType === "ISOLATED_LOW_CONF_BREACH") {
        const eventId = asStr(item["event_id"]);
        const conf = asNum(item["confidence"]);
        const hadContact = current.contacts.some((c) => c.event_id === eventId);
        if (hadContact) {
          current.contacts = current.contacts.filter((c) => c.event_id !== eventId);
          current.events = current.events.map((e) =>
            e.id === eventId ? { ...e, source: "healed" } : e,
          );
          const corId = `cor-${String(corrections.length + 1).padStart(4, "0")}`;
          corrections.push({
            id: corId,
            anomaly_type: aType,
            pass,
            before: { contact_active: true, confidence: conf },
            after: { contact_active: false },
            rationale: `Pruned isolated low-confidence (${conf}) uncorroborated breach contact "${eventId}"`,
            target_event_id: eventId,
          });
          recordedAnomalies.push({
            anomaly_type: aType,
            event_id: eventId,
            description: `Isolated low-confidence (${conf}) breach contact "${eventId}"`,
            resolved: true,
          });
          fixedInPass++;
        }
      }
    }

    if (fixedInPass === 0 && options.reperceiveAnomaly) {
      for (const unresolved of pending) {
        const outcome = await options.reperceiveAnomaly(unresolved, current);
        if (!outcome || !outcome.resolved) continue;
        if (outcome.dropEventId) {
          const dropId = outcome.dropEventId;
          if (current.events.some((e) => e.id === dropId)) {
            current.events = current.events.filter((e) => e.id !== dropId);
            current.contacts = current.contacts.filter((c) => c.event_id !== dropId);
            current.involves = current.involves.filter((inv) => inv.event_id !== dropId);
            const corId = `cor-${String(corrections.length + 1).padStart(4, "0")}`;
            const fallbackTarget = current.events[0]?.id ?? dropId;
            corrections.push({
              id: corId,
              anomaly_type: unresolved.anomaly_type,
              pass,
              before: { event_id: dropId, active: true },
              after: { event_id: dropId, active: false },
              rationale:
                outcome.rationale ??
                `Targeted VLM micro-re-perception pruned contradicted event "${dropId}"`,
              target_event_id: fallbackTarget,
            });
            recordedAnomalies.push({
              anomaly_type: unresolved.anomaly_type,
              event_id: dropId,
              description: `Targeted VLM re-perception resolved ${unresolved.anomaly_type} on "${dropId}"`,
              resolved: true,
            });
            fixedInPass++;
          }
        }
      }
    }

    // Re-normalize chronological seq, sterile_from_ms, and reset_ms after any fixes
    current = recomputeEntitySterilityAndOrder(current, options.registry);
    current.corrections = corrections;
    current.cartridge = {
      ...current.cartridge,
      healing_fixes_count: corrections.length,
    };
    current = CanonicalGraphSchema.parse(current);

    if (fixedInPass === 0) {
      break;
    }
    pending = runAuditPass(current, anomaliesDir);
  }

  for (const unresolved of pending) {
    recordedAnomalies.push({
      anomaly_type: unresolved.anomaly_type,
      event_id:
        typeof unresolved["event_id"] === "string" ? unresolved["event_id"] : undefined,
      entity_id:
        typeof unresolved["entity_id"] === "string" ? unresolved["entity_id"] : undefined,
      description: `Unresolved anomaly after ${passesExecuted} pass(es): ${unresolved.anomaly_type}`,
      resolved: false,
    });
  }

  const report = HealingReportSchema.parse({
    cartridge_id: current.cartridge.id,
    passes: passesExecuted,
    anomalies_before: anomaliesBefore,
    anomalies_after: pending.length,
    rejected_unknown_ids: [...(options.rejectedUnknownIds ?? [])],
    anomalies: recordedAnomalies,
    corrections,
  });

  return { graph: current, report };
}
