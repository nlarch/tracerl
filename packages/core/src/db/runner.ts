import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Connection, ParamValue } from "@relate/relate";
import type { RelateDb } from "@relate/relate-wasm";
import type {
  OracleBreach,
  OraclePropagationHit,
  OracleProtocolBreach,
  OracleSignature,
  OracleWhatIfResult,
} from "../oracle.js";
import type { Camera, EventType } from "../schema.js";
import { DEFAULT_CRITICAL_TARGETS, type VirtualReset } from "../sterility.js";
import { execWasmCypher } from "./hydrateWasm.js";

export type QueryKey =
  | "q0_breaches"
  | "q1_propagation"
  | "q2_hybrid"
  | "q3_protocol_breach"
  | "q4_whatif"
  | "q5_signature";

export interface QueryAdapter {
  readonly runtime: "node" | "wasm";
  query(cypher: string, params?: Record<string, unknown>): Array<Record<string, unknown>>;
}

export function createNodeQueryAdapter(conn: Connection): QueryAdapter {
  return {
    runtime: "node",
    query(cypher: string, params?: Record<string, unknown>): Array<Record<string, unknown>> {
      const res = conn.query(cypher, params as { [name: string]: ParamValue } | undefined);
      return res.rows;
    },
  };
}

export function createWasmQueryAdapter(db: RelateDb): QueryAdapter {
  return {
    runtime: "wasm",
    query(cypher: string, params?: Record<string, unknown>): Array<Record<string, unknown>> {
      const env = execWasmCypher(db, cypher, params);
      return env.rows ?? [];
    },
  };
}

const queryCache = new Map<QueryKey, string>();

/**
 * Loads one of the shared parameterized Cypher 25 files from `queries/`.
 */
export function loadQueryFile(key: QueryKey, queriesDir?: string): string {
  if (!queriesDir) {
    const cached = queryCache.get(key);
    if (cached) return cached;
  }
  const baseDir = queriesDir ?? resolve(import.meta.dirname, "../../../../queries");
  const sql = readFileSync(resolve(baseDir, `${key}.cypher`), "utf8");
  if (!queriesDir) {
    queryCache.set(key, sql);
  }
  return sql;
}

export interface TimedResult<T> {
  data: T;
  elapsedMs: number;
}

export interface HybridSearchHit {
  event_id: string;
  t_ms: number;
  type: EventType;
  camera: Camera;
  description: string;
  confidence: number;
  rrf_score: number;
}

function asString(val: unknown, field: string): string {
  if (typeof val !== "string") {
    throw new Error(`Expected string for "${field}", got ${typeof val}`);
  }
  return val;
}

function asNumber(val: unknown, field: string): number {
  if (typeof val === "bigint") {
    return Number(val);
  }
  if (typeof val !== "number" || !Number.isFinite(val)) {
    throw new Error(`Expected finite number for "${field}", got ${String(val)}`);
  }
  return val;
}

function asStringArray(val: unknown, field: string): string[] {
  if (!Array.isArray(val)) {
    throw new Error(`Expected array for "${field}", got ${typeof val}`);
  }
  return val.map((item, idx) => asString(item, `${field}[${idx}]`));
}

export function runQ0Breaches(
  adapter: QueryAdapter,
  options: { cut?: readonly string[]; queriesDir?: string } = {},
): TimedResult<OracleBreach[]> {
  const cypher = loadQueryFile("q0_breaches", options.queriesDir);
  const tStart = performance.now();
  const rows = adapter.query(cypher, { cut: [...(options.cut ?? [])] });
  const elapsedMs = Number((performance.now() - tStart).toFixed(3));

  const data: OracleBreach[] = rows.map((row) => ({
    event_id: asString(row["event_id"], "event_id"),
    t_ms: asNumber(row["t_ms"], "t_ms"),
    non_sterile_entity: asString(row["non_sterile_entity"], "non_sterile_entity"),
    sterile_entity: asString(row["sterile_entity"], "sterile_entity"),
    camera: asString(row["camera"], "camera") as Camera,
    confidence: asNumber(row["confidence"], "confidence"),
  }));
  return { data, elapsedMs };
}

export function runQ1Propagation(
  adapter: QueryAdapter,
  params: {
    src: string;
    t0: number;
    cut?: readonly string[];
    virtual_resets?: readonly VirtualReset[];
    queriesDir?: string;
  },
): TimedResult<OraclePropagationHit[]> {
  const cypher = loadQueryFile("q1_propagation", params.queriesDir);
  const tStart = performance.now();
  const rows = adapter.query(cypher, {
    src: params.src,
    t0: params.t0,
    cut: [...(params.cut ?? [])],
    virtual_resets: (params.virtual_resets ?? []).map((vr) => ({
      entity: vr.entity,
      t_ms: vr.t_ms,
    })),
  });
  const elapsedMs = Number((performance.now() - tStart).toFixed(3));

  const data: OraclePropagationHit[] = rows.map((row) => ({
    entity: asString(row["entity"], "entity"),
    contaminated_at_ms: asNumber(row["contaminated_at_ms"], "contaminated_at_ms"),
    witness_chain: asStringArray(row["witness_chain"], "witness_chain"),
  }));
  return { data, elapsedMs };
}

export function runQ2Hybrid(
  adapter: QueryAdapter,
  params: {
    qvec: readonly number[];
    qtext: string;
    limit?: number;
    queriesDir?: string;
  },
): TimedResult<HybridSearchHit[]> {
  const cypher = loadQueryFile("q2_hybrid", params.queriesDir);
  const tStart = performance.now();
  const rows = adapter.query(cypher, {
    qvec: [...params.qvec],
    qtext: params.qtext,
    limit: params.limit ?? 5,
  });
  const elapsedMs = Number((performance.now() - tStart).toFixed(3));

  const data: HybridSearchHit[] = rows.map((row) => ({
    event_id: asString(row["event_id"], "event_id"),
    t_ms: asNumber(row["t_ms"], "t_ms"),
    type: asString(row["type"], "type") as EventType,
    camera: asString(row["camera"], "camera") as Camera,
    description: asString(row["description"], "description"),
    confidence: asNumber(row["confidence"], "confidence"),
    rrf_score: asNumber(row["rrf_score"], "rrf_score"),
  }));
  return { data, elapsedMs };
}

export function runQ3ProtocolBreaches(
  adapter: QueryAdapter,
  params: {
    entity: string;
    t_contaminated: number;
    cut?: readonly string[];
    virtual_resets?: readonly VirtualReset[];
    critical_targets?: readonly string[];
    queriesDir?: string;
  },
): TimedResult<OracleProtocolBreach[]> {
  const cypher = loadQueryFile("q3_protocol_breach", params.queriesDir);
  const tStart = performance.now();
  const rows = adapter.query(cypher, {
    entity: params.entity,
    t_contaminated: params.t_contaminated,
    cut: [...(params.cut ?? [])],
    virtual_resets: (params.virtual_resets ?? []).map((vr) => ({
      entity: vr.entity,
      t_ms: vr.t_ms,
    })),
    critical_targets: [...(params.critical_targets ?? DEFAULT_CRITICAL_TARGETS)],
  });
  const elapsedMs = Number((performance.now() - tStart).toFixed(3));

  const data: OracleProtocolBreach[] = rows.map((row) => ({
    entity: asString(row["entity"], "entity"),
    critical_target: asString(row["critical_target"], "critical_target"),
    event_id: asString(row["event_id"], "event_id"),
    t_ms: asNumber(row["t_ms"], "t_ms"),
  }));
  return { data, elapsedMs };
}

function parseWhatIfRows(rows: Array<Record<string, unknown>>): {
  contaminated: string[];
  protocolBreaches: OracleProtocolBreach[];
} {
  const contaminatedSet = new Set<string>();
  const seenBreaches = new Set<string>();
  const protocolBreaches: OracleProtocolBreach[] = [];

  for (const row of rows) {
    const entity = asString(row["entity"], "entity");
    contaminatedSet.add(entity);
    const pb = row["protocol_breach"] as Record<string, unknown> | null | undefined;
    if (pb && typeof pb === "object") {
      const breach: OracleProtocolBreach = {
        entity: asString(pb["entity"], "pb.entity"),
        critical_target: asString(pb["critical_target"], "pb.critical_target"),
        event_id: asString(pb["event_id"], "pb.event_id"),
        t_ms: asNumber(pb["t_ms"], "pb.t_ms"),
      };
      const key = `${breach.entity}:${breach.critical_target}:${breach.event_id}`;
      if (!seenBreaches.has(key)) {
        seenBreaches.add(key);
        protocolBreaches.push(breach);
      }
    }
  }

  protocolBreaches.sort((a, b) => {
    if (a.t_ms !== b.t_ms) return a.t_ms - b.t_ms;
    if (a.entity !== b.entity) return a.entity.localeCompare(b.entity);
    if (a.event_id !== b.event_id) return a.event_id.localeCompare(b.event_id);
    return a.critical_target.localeCompare(b.critical_target);
  });

  return {
    contaminated: Array.from(contaminatedSet).sort(),
    protocolBreaches,
  };
}

export function runQ4WhatIf(
  adapter: QueryAdapter,
  params: {
    cut?: readonly string[];
    virtual_resets?: readonly VirtualReset[];
    critical_targets?: readonly string[];
    queriesDir?: string;
  } = {},
): TimedResult<OracleWhatIfResult> {
  const cypher = loadQueryFile("q4_whatif", params.queriesDir);
  const targets = [...(params.critical_targets ?? DEFAULT_CRITICAL_TARGETS)];

  const tStart = performance.now();
  const baseRows = adapter.query(cypher, {
    cut: [],
    virtual_resets: [],
    critical_targets: targets,
  });
  const cfRows = adapter.query(cypher, {
    cut: [...(params.cut ?? [])],
    virtual_resets: (params.virtual_resets ?? []).map((vr) => ({
      entity: vr.entity,
      t_ms: vr.t_ms,
    })),
    critical_targets: targets,
  });
  const elapsedMs = Number((performance.now() - tStart).toFixed(3));

  const base = parseWhatIfRows(baseRows);
  const cf = parseWhatIfRows(cfRows);
  const cfSet = new Set(cf.contaminated);
  const entitiesSaved = base.contaminated.filter((id) => !cfSet.has(id));

  return {
    data: {
      baseline_contaminated: base.contaminated,
      counterfactual_contaminated: cf.contaminated,
      entities_saved: entitiesSaved,
      baseline_protocol_breaches: base.protocolBreaches,
      counterfactual_protocol_breaches: cf.protocolBreaches,
      protocol_breaches_prevented: Math.max(
        0,
        base.protocolBreaches.length - cf.protocolBreaches.length,
      ),
    },
    elapsedMs,
  };
}

export function runQ5Signature(
  adapter: QueryAdapter,
  options: { queriesDir?: string } = {},
): TimedResult<OracleSignature> {
  const q5Cypher = loadQueryFile("q5_signature", options.queriesDir);
  const q0Cypher = loadQueryFile("q0_breaches", options.queriesDir);
  const q4Cypher = loadQueryFile("q4_whatif", options.queriesDir);

  const tStart = performance.now();
  const sigRows = adapter.query(q5Cypher, {});
  const breachRows = adapter.query(q0Cypher, { cut: [] });
  const whatIfRows = adapter.query(q4Cypher, {
    cut: [],
    virtual_resets: [],
    critical_targets: [...DEFAULT_CRITICAL_TARGETS],
  });
  const elapsedMs = Number((performance.now() - tStart).toFixed(3));

  const row = sigRows[0];
  if (!row) {
    throw new Error("q5_signature returned zero rows");
  }

  const rawPhases = Array.isArray(row["phases"])
    ? (row["phases"] as Array<Record<string, unknown>>)
    : [];
  const phases = rawPhases.map((p) => ({
    event_id: asString(p["event_id"], "phase.event_id"),
    t_ms: asNumber(p["t_ms"], "phase.t_ms"),
    description: asString(p["description"], "phase.description"),
  }));

  const parsedWhatIf = parseWhatIfRows(whatIfRows);
  const firstBreachMs =
    breachRows.length > 0 ? asNumber(breachRows[0]?.["t_ms"], "t_ms") : null;

  return {
    data: {
      cartridge_id: asString(row["cartridge_id"], "cartridge_id"),
      phases,
      breach_count: breachRows.length,
      time_to_first_breach_ms: firstBreachMs,
      contaminated_entities: parsedWhatIf.contaminated,
      protocol_breaches_count: parsedWhatIf.protocolBreaches.length,
      circulator_sterile_boundary_degree: asNumber(
        row["circulator_sterile_boundary_degree"],
        "circulator_sterile_boundary_degree",
      ),
      total_resets: asNumber(row["total_resets"], "total_resets"),
      healing_fixes_count: asNumber(row["healing_fixes_count"], "healing_fixes_count"),
    },
    elapsedMs,
  };
}
