import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Database } from "@relate/relate";
import { RelateDb } from "@relate/relate-wasm";
import {
  oracleAllContaminated,
  oracleBreaches,
  oraclePropagation,
  oracleProtocolBreaches,
  oracleSignature,
  oracleWhatIf,
  type OracleProtocolBreach,
  type OracleWhatIfResult,
} from "../oracle.js";
import { isKnownEntity, loadRegistry } from "../registry.js";
import {
  CanonicalGraphSchema,
  ManifestSchema,
  SeedPayloadSchema,
  type CanonicalGraph,
} from "../schema.js";
import { hasResetBetween, mergeVirtualResets } from "../sterility.js";
import { initRelateWasmNode, hydrateWasm } from "../db/hydrateWasm.js";
import {
  createNodeQueryAdapter,
  createWasmQueryAdapter,
  runQ0Breaches,
  runQ1Propagation,
  runQ3ProtocolBreaches,
  runQ4WhatIf,
  runQ5Signature,
} from "../db/runner.js";

export interface InvariantCheckResult {
  id: number;
  name: string;
  passed: boolean;
  details: string;
}

export interface VerifyCartridgeReport {
  cartridgeDir: string;
  passed: boolean;
  invariants: InvariantCheckResult[];
}

function deepEqualJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function normalizeWhatIfOrder(res: OracleWhatIfResult): OracleWhatIfResult {
  const sortBreaches = (arr: readonly OracleProtocolBreach[]): OracleProtocolBreach[] =>
    [...arr].sort((a, b) => {
      if (a.t_ms !== b.t_ms) return a.t_ms - b.t_ms;
      if (a.entity !== b.entity) return a.entity.localeCompare(b.entity);
      if (a.event_id !== b.event_id) return a.event_id.localeCompare(b.event_id);
      return a.critical_target.localeCompare(b.critical_target);
    });
  return {
    ...res,
    baseline_protocol_breaches: sortBreaches(res.baseline_protocol_breaches),
    counterfactual_protocol_breaches: sortBreaches(res.counterfactual_protocol_breaches),
  };
}

/**
 * Verifies all 6 mandatory invariants on a compiled cartridge directory
 * (`scene.rl`, `scene.seed.json`, `manifest.json`, and optional `graph.json`):
 * 1. Schema & manifest integrity
 * 2. Closed registry compliance
 * 3. Temporal bounds & `:NEXT` monotonicity
 * 4. Causal monotonicity (`t1 <= t2`) in Q1 witness chains
 * 5. Reset-blocking integrity (no Q1/Q3 path crosses an interior `reset_ms`)
 * 6. Strict Node (`.rl`) === WASM (`:memory:`) === TS Oracle parity across Q0, Q1, Q3, Q4, Q5
 */
export async function verifyCartridge(options: {
  cartridgeDir: string;
  registryPath: string;
  queriesDir?: string;
}): Promise<VerifyCartridgeReport> {
  const { cartridgeDir, registryPath, queriesDir } = options;
  const invariants: InvariantCheckResult[] = [];

  const rlPath = join(cartridgeDir, "scene.rl");
  const seedPath = join(cartridgeDir, "scene.seed.json");
  const manifestPath = join(cartridgeDir, "manifest.json");
  const graphPath = join(cartridgeDir, "graph.json");

  // 1. Schema & Manifest Integrity
  let graph: CanonicalGraph | null = null;
  let seedRaw: ReturnType<typeof SeedPayloadSchema.parse> | null = null;
  try {
    if (!existsSync(rlPath) || !existsSync(seedPath) || !existsSync(manifestPath)) {
      throw new Error("Missing one or more required files: scene.rl, scene.seed.json, manifest.json");
    }
    seedRaw = SeedPayloadSchema.parse(JSON.parse(readFileSync(seedPath, "utf8")) as unknown);
    const manifest = ManifestSchema.parse(JSON.parse(readFileSync(manifestPath, "utf8")) as unknown);

    if (existsSync(graphPath)) {
      graph = CanonicalGraphSchema.parse(JSON.parse(readFileSync(graphPath, "utf8")) as unknown);
    } else if (seedRaw.graph) {
      // Reconstruct from seed payload
      const { unpackSeedGraph } = await import("../db/hydrateWasm.js");
      graph = unpackSeedGraph(seedRaw);
    } else {
      throw new Error("Neither graph.json nor seed.graph present");
    }

    const countsMatch =
      manifest.counts.entities === graph.entities.length &&
      manifest.counts.events === graph.events.length &&
      manifest.counts.contacts === graph.contacts.length &&
      manifest.counts.windows === graph.windows.length;

    if (!countsMatch) {
      throw new Error("Manifest counts do not match canonical graph counts");
    }

    invariants.push({
      id: 1,
      name: "Schema & Manifest Integrity",
      passed: true,
      details: `events=${graph.events.length}, entities=${graph.entities.length}, contacts=${graph.contacts.length}`,
    });
  } catch (err: unknown) {
    invariants.push({
      id: 1,
      name: "Schema & Manifest Integrity",
      passed: false,
      details: err instanceof Error ? err.message : String(err),
    });
    return { cartridgeDir, passed: false, invariants };
  }

  // 2. Closed Registry Compliance
  try {
    const registry = loadRegistry(registryPath);
    const unknownEntities = graph.entities
      .filter((e) => !isKnownEntity(registry, e.id))
      .map((e) => e.id);
    const entitySet = new Set(graph.entities.map((e) => e.id));
    const danglingContacts = graph.contacts.filter(
      (c) => !entitySet.has(c.from) || !entitySet.has(c.to),
    );
    const passed = unknownEntities.length === 0 && danglingContacts.length === 0;
    invariants.push({
      id: 2,
      name: "Closed Registry Compliance",
      passed,
      details: passed
        ? `All ${graph.entities.length} entities verified against ${registry.domain}`
        : `unknown=[${unknownEntities.join(",")}], danglingContacts=${danglingContacts.length}`,
    });
  } catch (err: unknown) {
    invariants.push({
      id: 2,
      name: "Closed Registry Compliance",
      passed: false,
      details: err instanceof Error ? err.message : String(err),
    });
  }

  // 3. Temporal Bounds & Chronological Ordering
  {
    const outOfBounds = graph.events.filter(
      (ev) => ev.t_ms < 0 || ev.t_ms > graph.cartridge.duration_ms,
    );
    const bySeq = [...graph.events].sort((a, b) => a.seq - b.seq);
    let seqInversions = 0;
    for (let i = 0; i < bySeq.length - 1; i++) {
      const a = bySeq[i];
      const b = bySeq[i + 1];
      if (a && b && a.t_ms > b.t_ms) {
        seqInversions++;
      }
    }
    const passed = outOfBounds.length === 0 && seqInversions === 0;
    invariants.push({
      id: 3,
      name: "Temporal Bounds & Chronological Ordering",
      passed,
      details: passed
        ? `All events within [0, ${graph.cartridge.duration_ms}] ms`
        : `outOfBounds=${outOfBounds.length}, seqInversions=${seqInversions}`,
    });
  }

  // 4. Causal Monotonicity (t1 <= t2 across all Q1 witness chains)
  const eventTimeById = new Map<string, number>();
  for (const ev of graph.events) {
    eventTimeById.set(ev.id, ev.t_ms);
  }
  const allContaminated = oracleAllContaminated(graph);
  {
    let violations = 0;
    for (const hit of allContaminated) {
      let prev = -1;
      for (const eid of hit.witness_chain) {
        const t = eventTimeById.get(eid) ?? -1;
        if (t < prev) {
          violations++;
        }
        prev = t;
      }
    }
    invariants.push({
      id: 4,
      name: "Causal Monotonicity Invariant (t1 <= t2)",
      passed: violations === 0,
      details: `Checked ${allContaminated.length} contaminated chains, violations=${violations}`,
    });
  }

  // 5. Reset-Blocking Integrity
  {
    const contactByEventId = new Map(graph.contacts.map((c) => [c.event_id, c]));
    const entityMap = new Map(graph.entities.map((e) => [e.id, e]));
    let resetViolations = 0;

    for (const hit of allContaminated) {
      if (hit.witness_chain.length < 2) continue;
      // Walk chain and verify no intermediate node has a reset strictly between consecutive edges
      let currentEntity: string | null = null;
      const firstEdge = contactByEventId.get(hit.witness_chain[0] ?? "");
      if (!firstEdge) continue;
      const breaches = oracleBreaches(graph);
      const rootBreach = breaches.find((b) => b.event_id === firstEdge.event_id);
      currentEntity = rootBreach?.sterile_entity ?? null;

      for (let i = 1; i < hit.witness_chain.length; i++) {
        const prevEdge = contactByEventId.get(hit.witness_chain[i - 1] ?? "");
        const curEdge = contactByEventId.get(hit.witness_chain[i] ?? "");
        if (!prevEdge || !curEdge || !currentEntity) continue;
        const node = entityMap.get(currentEntity);
        if (node && hasResetBetween(mergeVirtualResets(node.reset_ms, [], node.id), prevEdge.t_ms, curEdge.t_ms)) {
          resetViolations++;
        }
        currentEntity = curEdge.from === currentEntity ? curEdge.to : curEdge.from;
      }
    }

    invariants.push({
      id: 5,
      name: "Reset-Blocking Integrity",
      passed: resetViolations === 0,
      details: `resetViolations=${resetViolations}`,
    });
  }

  // 6. Node (.rl) === WASM (:memory:) === TS Oracle Strict Parity
  try {
    await initRelateWasmNode();
    const nodeDb = Database.open(rlPath, { readOnly: true });
    const nodeAdapter = createNodeQueryAdapter(nodeDb.connect());
    const wasmDb = new RelateDb();
    hydrateWasm(wasmDb, seedRaw);
    const wasmAdapter = createWasmQueryAdapter(wasmDb);

    const oracleQ0 = oracleBreaches(graph);
    const nodeQ0 = runQ0Breaches(nodeAdapter, { queriesDir }).data;
    const wasmQ0 = runQ0Breaches(wasmAdapter, { queriesDir }).data;
    const q0Ok = deepEqualJson(oracleQ0, nodeQ0) && deepEqualJson(oracleQ0, wasmQ0);

    let q1Ok = true;
    let q3Ok = true;
    if (oracleQ0[0]) {
      const b0 = oracleQ0[0];
      const oracleQ1 = oraclePropagation(graph, { sourceEntity: b0.sterile_entity, t0: b0.t_ms });
      const nodeQ1 = runQ1Propagation(nodeAdapter, {
        src: b0.sterile_entity,
        t0: b0.t_ms,
        queriesDir,
      }).data;
      const wasmQ1 = runQ1Propagation(wasmAdapter, {
        src: b0.sterile_entity,
        t0: b0.t_ms,
        queriesDir,
      }).data;
      q1Ok = deepEqualJson(oracleQ1, nodeQ1) && deepEqualJson(oracleQ1, wasmQ1);

      const sampleHit = oracleQ1[1] ?? oracleQ1[0];
      if (sampleHit) {
        const oracleQ3 = oracleProtocolBreaches(graph, {
          entity: sampleHit.entity,
          t_contaminated: sampleHit.contaminated_at_ms,
        });
        const nodeQ3 = runQ3ProtocolBreaches(nodeAdapter, {
          entity: sampleHit.entity,
          t_contaminated: sampleHit.contaminated_at_ms,
          queriesDir,
        }).data;
        const wasmQ3 = runQ3ProtocolBreaches(wasmAdapter, {
          entity: sampleHit.entity,
          t_contaminated: sampleHit.contaminated_at_ms,
          queriesDir,
        }).data;
        q3Ok = deepEqualJson(oracleQ3, nodeQ3) && deepEqualJson(oracleQ3, wasmQ3);
      }
    }

    const cutIds = oracleQ0[0] ? [oracleQ0[0].event_id] : [];
    const oracleQ4 = normalizeWhatIfOrder(oracleWhatIf(graph, { cut: cutIds }));
    const nodeQ4 = normalizeWhatIfOrder(runQ4WhatIf(nodeAdapter, { cut: cutIds, queriesDir }).data);
    const wasmQ4 = normalizeWhatIfOrder(runQ4WhatIf(wasmAdapter, { cut: cutIds, queriesDir }).data);
    const q4Ok = deepEqualJson(oracleQ4, nodeQ4) && deepEqualJson(oracleQ4, wasmQ4);

    const oracleQ5 = oracleSignature(graph);
    const nodeQ5 = runQ5Signature(nodeAdapter, { queriesDir }).data;
    const wasmQ5 = runQ5Signature(wasmAdapter, { queriesDir }).data;
    const q5Ok = deepEqualJson(oracleQ5, nodeQ5) && deepEqualJson(oracleQ5, wasmQ5);

    wasmDb.free();

    const passed = q0Ok && q1Ok && q3Ok && q4Ok && q5Ok;
    invariants.push({
      id: 6,
      name: "Node (.rl) === WASM (:memory:) === TS Oracle Parity",
      passed,
      details: `q0=${q0Ok}, q1=${q1Ok}, q3=${q3Ok}, q4=${q4Ok}, q5=${q5Ok}`,
    });
  } catch (err: unknown) {
    invariants.push({
      id: 6,
      name: "Node (.rl) === WASM (:memory:) === TS Oracle Parity",
      passed: false,
      details: err instanceof Error ? err.message : String(err),
    });
  }

  return {
    cartridgeDir,
    passed: invariants.every((inv) => inv.passed),
    invariants,
  };
}
