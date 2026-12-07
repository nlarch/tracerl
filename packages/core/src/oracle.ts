import type { CanonicalGraph, ContactEdge, EntityNode } from "./schema.js";
import {
  DEFAULT_CRITICAL_TARGETS,
  hasResetBetween,
  isBreachContact,
  isSterileAt,
  mergeVirtualResets,
  type VirtualReset,
} from "./sterility.js";

export interface OracleBreach {
  event_id: string;
  t_ms: number;
  non_sterile_entity: string;
  sterile_entity: string;
  camera: ContactEdge["camera"];
  confidence: number;
}

export interface OraclePropagationHit {
  entity: string;
  contaminated_at_ms: number;
  witness_chain: string[];
}

export interface OracleProtocolBreach {
  entity: string;
  critical_target: string;
  event_id: string;
  t_ms: number;
}

export interface OracleWhatIfResult {
  baseline_contaminated: string[];
  counterfactual_contaminated: string[];
  entities_saved: string[];
  baseline_protocol_breaches: OracleProtocolBreach[];
  counterfactual_protocol_breaches: OracleProtocolBreach[];
  protocol_breaches_prevented: number;
}

export interface OracleSignature {
  cartridge_id: string;
  phases: Array<{ event_id: string; t_ms: number; description: string }>;
  breach_count: number;
  time_to_first_breach_ms: number | null;
  contaminated_entities: string[];
  protocol_breaches_count: number;
  circulator_sterile_boundary_degree: number;
  total_resets: number;
  healing_fixes_count: number;
}

function buildEntityMap(graph: CanonicalGraph): Map<string, EntityNode> {
  const map = new Map<string, EntityNode>();
  for (const ent of graph.entities) {
    if (map.has(ent.id)) {
      throw new Error(`Duplicate entity "${ent.id}" in canonical graph`);
    }
    map.set(ent.id, ent);
  }
  return map;
}

function assertGraphIntegrity(graph: CanonicalGraph, entityMap: Map<string, EntityNode>): void {
  for (const contact of graph.contacts) {
    if (!entityMap.has(contact.from)) {
      throw new Error(
        `Contact "${contact.event_id}" references unknown entity "${contact.from}"`,
      );
    }
    if (!entityMap.has(contact.to)) {
      throw new Error(
        `Contact "${contact.event_id}" references unknown entity "${contact.to}"`,
      );
    }
  }
  for (const inv of graph.involves) {
    if (!entityMap.has(inv.entity_id)) {
      throw new Error(
        `Involves edge for "${inv.event_id}" references unknown entity "${inv.entity_id}"`,
      );
    }
  }
}

function buildAdjacency(
  contacts: readonly ContactEdge[],
  cutSet: ReadonlySet<string>,
): Map<string, Array<{ neighbor: string; edge: ContactEdge }>> {
  const adj = new Map<string, Array<{ neighbor: string; edge: ContactEdge }>>();
  const push = (from: string, neighbor: string, edge: ContactEdge): void => {
    let list = adj.get(from);
    if (!list) {
      list = [];
      adj.set(from, list);
    }
    list.push({ neighbor, edge });
  };

  for (const edge of contacts) {
    if (cutSet.has(edge.event_id)) {
      continue;
    }
    push(edge.from, edge.to, edge);
    if (edge.from !== edge.to) {
      push(edge.to, edge.from, edge);
    }
  }

  for (const list of adj.values()) {
    list.sort((a, b) => {
      if (a.edge.t_ms !== b.edge.t_ms) return a.edge.t_ms - b.edge.t_ms;
      if (a.neighbor !== b.neighbor) return a.neighbor.localeCompare(b.neighbor);
      return a.edge.event_id.localeCompare(b.edge.event_id);
    });
  }

  return adj;
}

/**
 * Computes the reset epoch index for `(entityResets, t_ms)`:
 * counts how many resets `rt` satisfy `rt < t_ms` (equivalently, the first index `i` with `rt[i] >= t_ms`).
 * Two contaminations of the same entity in the same reset epoch share downstream reset behavior;
 * a contamination after a reset starts a new epoch.
 */
function getResetEpoch(resets: readonly number[], t_ms: number): number {
  let count = 0;
  for (const rt of resets) {
    if (rt < t_ms) {
      count++;
    } else {
      break;
    }
  }
  return count;
}

/**
 * Q0: Finds all primary sterility breach contacts where a non-sterile entity at `t_ms`
 * contacts an entity sterile at `t_ms`, excluding events in `cut`.
 */
export function oracleBreaches(
  graph: CanonicalGraph,
  options: { cut?: readonly string[] } = {},
): OracleBreach[] {
  const entityMap = buildEntityMap(graph);
  assertGraphIntegrity(graph, entityMap);
  const cutSet = new Set(options.cut ?? []);

  const breaches: OracleBreach[] = [];
  for (const contact of graph.contacts) {
    if (cutSet.has(contact.event_id)) {
      continue;
    }
    const a = entityMap.get(contact.from);
    const b = entityMap.get(contact.to);
    if (!a || !b) {
      continue;
    }
    const assessment = isBreachContact(a, b, contact.t_ms);
    if (!assessment.breach) {
      continue;
    }
    const nonSterile = assessment.nonSterileSide === "a" ? a : b;
    const sterile = assessment.sterileSide === "a" ? a : b;
    breaches.push({
      event_id: contact.event_id,
      t_ms: contact.t_ms,
      non_sterile_entity: nonSterile.id,
      sterile_entity: sterile.id,
      camera: contact.camera,
      confidence: contact.confidence,
    });
  }

  breaches.sort((x, y) => {
    if (x.t_ms !== y.t_ms) return x.t_ms - y.t_ms;
    return x.event_id.localeCompare(y.event_id);
  });
  return breaches;
}

export interface OraclePropagationEpochHit extends OraclePropagationHit {
  epoch: number;
}

/**
 * Internal helper that propagates from `sourceEntity` at `t0` and returns the earliest
 * contamination per `(entity, resetEpoch)` so downstream protocol-breach checks accurately
 * evaluate re-contamination after a reset.
 */
function propagateEpochs(
  graph: CanonicalGraph,
  params: {
    sourceEntity: string;
    t0: number;
    cut?: readonly string[];
    virtualResets?: readonly VirtualReset[];
    maxHops?: number;
  },
): OraclePropagationEpochHit[] {
  const entityMap = buildEntityMap(graph);
  assertGraphIntegrity(graph, entityMap);

  const source = entityMap.get(params.sourceEntity);
  if (!source) {
    throw new Error(`Unknown sourceEntity "${params.sourceEntity}" in propagation query`);
  }

  const maxHops = params.maxHops ?? 6;
  const cutSet = new Set(params.cut ?? []);
  const virtualResets = params.virtualResets ?? [];
  const adj = buildAdjacency(graph.contacts, cutSet);

  const resetsByEntity = new Map<string, number[]>();
  for (const ent of graph.entities) {
    resetsByEntity.set(ent.id, mergeVirtualResets(ent.reset_ms, virtualResets, ent.id));
  }

  interface QueueState {
    entity: string;
    t_ms: number;
    hops: number;
    chain: string[];
  }

  const startResets = resetsByEntity.get(params.sourceEntity) ?? [];
  const bestEpochTime = new Map<string, number>();
  bestEpochTime.set(`${params.sourceEntity}#${getResetEpoch(startResets, params.t0)}`, params.t0);

  const earliestByEpoch = new Map<string, OraclePropagationEpochHit>();
  const queue: QueueState[] = [
    {
      entity: params.sourceEntity,
      t_ms: params.t0,
      hops: 0,
      chain: [],
    },
  ];

  while (queue.length > 0) {
    queue.sort((a, b) => {
      if (a.t_ms !== b.t_ms) return a.t_ms - b.t_ms;
      if (a.hops !== b.hops) return a.hops - b.hops;
      return a.entity.localeCompare(b.entity);
    });
    const cur = queue.shift();
    if (!cur) break;

    if (cur.hops >= maxHops) {
      continue;
    }

    const curResets = resetsByEntity.get(cur.entity) ?? [];
    const neighbors = adj.get(cur.entity) ?? [];

    for (const { neighbor, edge } of neighbors) {
      if (neighbor === params.sourceEntity) {
        continue;
      }
      if (edge.t_ms < cur.t_ms) {
        continue;
      }
      const targetNode = entityMap.get(neighbor);
      if (!targetNode || !isSterileAt(targetNode, edge.t_ms)) {
        continue;
      }
      if (hasResetBetween(curResets, cur.t_ms, edge.t_ms)) {
        continue;
      }

      const nextChain = [...cur.chain, edge.event_id];
      const neighborResets = resetsByEntity.get(neighbor) ?? [];
      const epoch = getResetEpoch(neighborResets, edge.t_ms);
      const epochKey = `${neighbor}#${epoch}`;

      const existingEpoch = earliestByEpoch.get(epochKey);
      if (!existingEpoch || edge.t_ms < existingEpoch.contaminated_at_ms) {
        earliestByEpoch.set(epochKey, {
          entity: neighbor,
          contaminated_at_ms: edge.t_ms,
          witness_chain: nextChain,
          epoch,
        });
      }

      const prevBest = bestEpochTime.get(epochKey);
      if (prevBest === undefined || edge.t_ms < prevBest) {
        bestEpochTime.set(epochKey, edge.t_ms);
        queue.push({
          entity: neighbor,
          t_ms: edge.t_ms,
          hops: cur.hops + 1,
          chain: nextChain,
        });
      }
    }
  }

  return Array.from(earliestByEpoch.values()).sort((a, b) => {
    if (a.contaminated_at_ms !== b.contaminated_at_ms) {
      return a.contaminated_at_ms - b.contaminated_at_ms;
    }
    return a.entity.localeCompare(b.entity);
  });
}

/**
 * Q1: Multi-hop strictly non-decreasing monotonic propagation (`t0 <= t1 <= t2 <= ...`)
 * from `sourceEntity` starting at `t0`, respecting entity `reset_ms` + `virtualResets`
 * and excluding `$cut` events.
 */
export function oraclePropagation(
  graph: CanonicalGraph,
  params: {
    sourceEntity: string;
    t0: number;
    cut?: readonly string[];
    virtualResets?: readonly VirtualReset[];
    maxHops?: number;
  },
): OraclePropagationHit[] {
  const epochHits = propagateEpochs(graph, params);
  const earliestByEntity = new Map<string, OraclePropagationHit>();
  for (const hit of epochHits) {
    const existing = earliestByEntity.get(hit.entity);
    if (!existing || hit.contaminated_at_ms < existing.contaminated_at_ms) {
      earliestByEntity.set(hit.entity, {
        entity: hit.entity,
        contaminated_at_ms: hit.contaminated_at_ms,
        witness_chain: hit.witness_chain,
      });
    }
  }
  return Array.from(earliestByEntity.values()).sort((a, b) => {
    if (a.contaminated_at_ms !== b.contaminated_at_ms) {
      return a.contaminated_at_ms - b.contaminated_at_ms;
    }
    return a.entity.localeCompare(b.entity);
  });
}

/**
 * Q3: Temporal negation — checks if an entity contaminated at `t_contaminated`
 * contacts any critical target at `u.t_ms > t_contaminated` without an intervening reset.
 */
export function oracleProtocolBreaches(
  graph: CanonicalGraph,
  params: {
    entity: string;
    t_contaminated: number;
    cut?: readonly string[];
    virtualResets?: readonly VirtualReset[];
    criticalTargets?: readonly string[];
  },
): OracleProtocolBreach[] {
  const entityMap = buildEntityMap(graph);
  assertGraphIntegrity(graph, entityMap);

  const ent = entityMap.get(params.entity);
  if (!ent) {
    throw new Error(`Unknown entity "${params.entity}" in protocol breach query`);
  }

  const cutSet = new Set(params.cut ?? []);
  const targetSet = new Set<string>(params.criticalTargets ?? DEFAULT_CRITICAL_TARGETS);
  const resets = mergeVirtualResets(ent.reset_ms, params.virtualResets ?? [], ent.id);

  const hits: OracleProtocolBreach[] = [];
  for (const contact of graph.contacts) {
    if (cutSet.has(contact.event_id)) {
      continue;
    }
    if (contact.t_ms <= params.t_contaminated) {
      continue;
    }
    let other: string | null = null;
    if (contact.from === params.entity) {
      other = contact.to;
    } else if (contact.to === params.entity) {
      other = contact.from;
    }
    if (!other || other === params.entity || !targetSet.has(other)) {
      continue;
    }
    const otherNode = entityMap.get(other);
    if (!otherNode || !isSterileAt(otherNode, contact.t_ms)) {
      continue;
    }
    if (hasResetBetween(resets, params.t_contaminated, contact.t_ms)) {
      continue;
    }
    hits.push({
      entity: params.entity,
      critical_target: other,
      event_id: contact.event_id,
      t_ms: contact.t_ms,
    });
  }

  hits.sort((a, b) => {
    if (a.t_ms !== b.t_ms) return a.t_ms - b.t_ms;
    if (a.critical_target !== b.critical_target) {
      return a.critical_target.localeCompare(b.critical_target);
    }
    return a.event_id.localeCompare(b.event_id);
  });
  return hits;
}

function collectAllContaminatedEpochs(
  graph: CanonicalGraph,
  options: {
    cut?: readonly string[];
    virtualResets?: readonly VirtualReset[];
    maxHops?: number;
  } = {},
): OraclePropagationHit[] {
  const breaches = oracleBreaches(graph, { cut: options.cut });
  const entityMap = buildEntityMap(graph);
  const virtualResets = options.virtualResets ?? [];
  const earliestByEpoch = new Map<string, OraclePropagationHit>();

  for (const breach of breaches) {
    const rootNode = entityMap.get(breach.sterile_entity);
    const rootResets = mergeVirtualResets(
      rootNode?.reset_ms ?? [],
      virtualResets,
      breach.sterile_entity,
    );
    const rootKey = `${breach.sterile_entity}#${getResetEpoch(rootResets, breach.t_ms)}`;
    const existingRoot = earliestByEpoch.get(rootKey);
    if (!existingRoot || breach.t_ms < existingRoot.contaminated_at_ms) {
      earliestByEpoch.set(rootKey, {
        entity: breach.sterile_entity,
        contaminated_at_ms: breach.t_ms,
        witness_chain: [breach.event_id],
      });
    }

    const propagated = propagateEpochs(graph, {
      sourceEntity: breach.sterile_entity,
      t0: breach.t_ms,
      cut: options.cut,
      virtualResets: options.virtualResets,
      maxHops: options.maxHops,
    });

    for (const hit of propagated) {
      const epochKey = `${hit.entity}#${hit.epoch}`;
      const existing = earliestByEpoch.get(epochKey);
      const fullChain = [breach.event_id, ...hit.witness_chain];
      if (!existing || hit.contaminated_at_ms < existing.contaminated_at_ms) {
        earliestByEpoch.set(epochKey, {
          entity: hit.entity,
          contaminated_at_ms: hit.contaminated_at_ms,
          witness_chain: fullChain,
        });
      }
    }
  }

  return Array.from(earliestByEpoch.values()).sort((a, b) => {
    if (a.contaminated_at_ms !== b.contaminated_at_ms) {
      return a.contaminated_at_ms - b.contaminated_at_ms;
    }
    return a.entity.localeCompare(b.entity);
  });
}

/**
 * Evaluates full contamination across all primary Q0 breaches + Q1 downstream hops.
 */
export function oracleAllContaminated(
  graph: CanonicalGraph,
  options: {
    cut?: readonly string[];
    virtualResets?: readonly VirtualReset[];
    maxHops?: number;
  } = {},
): OraclePropagationHit[] {
  const epochHits = collectAllContaminatedEpochs(graph, options);
  const earliestByEntity = new Map<string, OraclePropagationHit>();

  for (const hit of epochHits) {
    const existing = earliestByEntity.get(hit.entity);
    if (!existing || hit.contaminated_at_ms < existing.contaminated_at_ms) {
      earliestByEntity.set(hit.entity, hit);
    }
  }

  return Array.from(earliestByEntity.values()).sort((a, b) => {
    if (a.contaminated_at_ms !== b.contaminated_at_ms) {
      return a.contaminated_at_ms - b.contaminated_at_ms;
    }
    return a.entity.localeCompare(b.entity);
  });
}

function collectAllProtocolBreaches(
  graph: CanonicalGraph,
  contaminated: readonly OraclePropagationHit[],
  options: {
    cut?: readonly string[];
    virtualResets?: readonly VirtualReset[];
    criticalTargets?: readonly string[];
  },
): OracleProtocolBreach[] {
  const seen = new Set<string>();
  const all: OracleProtocolBreach[] = [];

  for (const hit of contaminated) {
    const breaches = oracleProtocolBreaches(graph, {
      entity: hit.entity,
      t_contaminated: hit.contaminated_at_ms,
      cut: options.cut,
      virtualResets: options.virtualResets,
      criticalTargets: options.criticalTargets,
    });
    for (const b of breaches) {
      const key = `${b.entity}:${b.critical_target}:${b.event_id}`;
      if (!seen.has(key)) {
        seen.add(key);
        all.push(b);
      }
    }
  }

  return all.sort((a, b) => {
    if (a.t_ms !== b.t_ms) return a.t_ms - b.t_ms;
    if (a.entity !== b.entity) return a.entity.localeCompare(b.entity);
    return a.event_id.localeCompare(b.event_id);
  });
}

/**
 * Q4: Counterfactual What-If simulation without mutating `graph`.
 */
export function oracleWhatIf(
  graph: CanonicalGraph,
  params: {
    cut?: readonly string[];
    virtualResets?: readonly VirtualReset[];
    maxHops?: number;
    criticalTargets?: readonly string[];
  } = {},
): OracleWhatIfResult {
  const baselineHits = oracleAllContaminated(graph, { maxHops: params.maxHops });
  const baselineEpochHits = collectAllContaminatedEpochs(graph, { maxHops: params.maxHops });
  const counterfactualHits = oracleAllContaminated(graph, {
    cut: params.cut,
    virtualResets: params.virtualResets,
    maxHops: params.maxHops,
  });
  const counterfactualEpochHits = collectAllContaminatedEpochs(graph, {
    cut: params.cut,
    virtualResets: params.virtualResets,
    maxHops: params.maxHops,
  });

  const baselineIds = baselineHits.map((h) => h.entity).sort();
  const counterfactualIds = counterfactualHits.map((h) => h.entity).sort();
  const cfSet = new Set(counterfactualIds);
  const entitiesSaved = baselineIds.filter((id) => !cfSet.has(id));

  const baselineProtocol = collectAllProtocolBreaches(graph, baselineEpochHits, {
    criticalTargets: params.criticalTargets,
  });
  const counterfactualProtocol = collectAllProtocolBreaches(graph, counterfactualEpochHits, {
    cut: params.cut,
    virtualResets: params.virtualResets,
    criticalTargets: params.criticalTargets,
  });

  return {
    baseline_contaminated: baselineIds,
    counterfactual_contaminated: counterfactualIds,
    entities_saved: entitiesSaved,
    baseline_protocol_breaches: baselineProtocol,
    counterfactual_protocol_breaches: counterfactualProtocol,
    protocol_breaches_prevented: Math.max(
      0,
      baselineProtocol.length - counterfactualProtocol.length,
    ),
  };
}

/**
 * Q5: Structural cartridge profile for cross-surgery diff (`007` vs `008` vs `038`).
 */
export function oracleSignature(graph: CanonicalGraph): OracleSignature {
  const breaches = oracleBreaches(graph);
  const contaminated = oracleAllContaminated(graph);
  const contaminatedEpochs = collectAllContaminatedEpochs(graph);
  const protocolBreaches = collectAllProtocolBreaches(graph, contaminatedEpochs, {});

  const phases = graph.events
    .filter((ev) => ev.type === "PHASE")
    .sort((a, b) => (a.t_ms !== b.t_ms ? a.t_ms - b.t_ms : a.seq - b.seq))
    .map((ev) => ({
      event_id: ev.id,
      t_ms: ev.t_ms,
      description: ev.description,
    }));

  const entityMap = buildEntityMap(graph);
  let circulatorBoundaryDegree = 0;
  for (const contact of graph.contacts) {
    if (contact.from === "circulator" || contact.to === "circulator") {
      const otherId = contact.from === "circulator" ? contact.to : contact.from;
      const other = entityMap.get(otherId);
      if (other && isSterileAt(other, contact.t_ms)) {
        circulatorBoundaryDegree++;
      }
    }
  }

  let totalResets = 0;
  for (const ent of graph.entities) {
    totalResets += ent.reset_ms.length;
  }

  return {
    cartridge_id: graph.cartridge.id,
    phases,
    breach_count: breaches.length,
    time_to_first_breach_ms: breaches[0]?.t_ms ?? null,
    contaminated_entities: contaminated.map((h) => h.entity).sort(),
    protocol_breaches_count: protocolBreaches.length,
    circulator_sterile_boundary_degree: circulatorBoundaryDegree,
    total_resets: totalResets,
    healing_fixes_count: graph.cartridge.healing_fixes_count,
  };
}
