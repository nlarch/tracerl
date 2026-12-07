import { EMBEDDING_DIM, type CanonicalGraph, type EntityKind } from "../schema.js";

export interface CypherExecutor {
  run(cypher: string, params?: Record<string, unknown>): void;
}

const VALID_ENTITY_KINDS: ReadonlySet<EntityKind> = new Set<EntityKind>([
  "Actor",
  "Equipment",
  "Instrument",
]);

/**
 * Executes the deterministic Cypher 25 ingestion sequence (nodes, edges, and indexes)
 * against either `@relate/relate` (Node `.rl`) or `@relate/relate-wasm` (`:memory:`).
 */
export function ingestCanonicalGraph(
  executor: CypherExecutor,
  graph: CanonicalGraph,
): { nodesCreated: number; relationshipsCreated: number } {
  executor.run(
    `CYPHER 25
     CREATE (:Cartridge {
       id: $c.id,
       video_file: $c.video_file,
       video_sha256: $c.video_sha256,
       duration_ms: $c.duration_ms,
       fps: $c.fps,
       compiler_version: $c.compiler_version,
       vlm_model: $c.vlm_model,
       prompt_hash: $c.prompt_hash,
       registry_version: $c.registry_version,
       compiled_at: $c.compiled_at,
       healing_fixes_count: $c.healing_fixes_count
     })`,
    { c: graph.cartridge },
  );

  for (const kind of VALID_ENTITY_KINDS) {
    const group = graph.entities.filter((e) => e.kind === kind);
    if (group.length === 0) continue;
    executor.run(
      `CYPHER 25
       UNWIND $entities AS e
       CREATE (:Entity:${kind} {
         id: e.id,
         kind: e.kind,
         role: e.role,
         visual_signature: e.visual_signature,
         sterile_field: e.sterile_field,
         sterile_from_ms: e.sterile_from_ms,
         reset_ms: e.reset_ms
       })`,
      { entities: group },
    );
  }

  if (graph.zones.length > 0) {
    executor.run(
      `CYPHER 25
       UNWIND $zones AS z
       CREATE (:Zone {id: z.id, sterile: z.sterile})`,
      { zones: graph.zones },
    );
  }

  if (graph.windows.length > 0) {
    executor.run(
      `CYPHER 25
       UNWIND $windows AS w
       CREATE (:Window {
         id: w.id,
         t_start_ms: w.t_start_ms,
         t_end_ms: w.t_end_ms,
         caption: w.caption
       })`,
      { windows: graph.windows },
    );
  }

  if (graph.events.length > 0) {
    executor.run(
      `CYPHER 25
       UNWIND $events AS ev
       CREATE (:Event {
         id: ev.id,
         type: ev.type,
         t_ms: ev.t_ms,
         at: datetime(ev.at),
         seq: ev.seq,
         camera: ev.camera,
         description: ev.description,
         confidence: ev.confidence,
         embedding: ev.embedding,
         source: ev.source,
         window_id: ev.window_id
       })`,
      { events: graph.events },
    );

    executor.run(
      `CYPHER 25
       MATCH (ev:Event), (w:Window)
       WHERE w.id = ev.window_id
       CREATE (ev)-[:OBSERVED_IN]->(w)`,
    );
  }

  if (graph.corrections.length > 0) {
    executor.run(
      `CYPHER 25
       UNWIND $corrections AS cor
       CREATE (:Correction {
         id: cor.id,
         anomaly_type: cor.anomaly_type,
         pass: cor.pass,
         before_json: cor.before_json,
         after_json: cor.after_json,
         rationale: cor.rationale,
         target_event_id: cor.target_event_id
       })`,
      {
        corrections: graph.corrections.map((c) => ({
          id: c.id,
          anomaly_type: c.anomaly_type,
          pass: c.pass,
          before_json: JSON.stringify(c.before),
          after_json: JSON.stringify(c.after),
          rationale: c.rationale,
          target_event_id: c.target_event_id,
        })),
      },
    );

    executor.run(
      `CYPHER 25
       MATCH (c:Correction), (ev:Event)
       WHERE ev.id = c.target_event_id
       CREATE (c)-[:FIXED]->(ev)`,
    );
  }

  if (graph.contacts.length > 0) {
    executor.run(
      `CYPHER 25
       UNWIND $contacts AS c
       MATCH (a:Entity {id: c.from}), (b:Entity {id: c.to})
       CREATE (a)-[:CONTACT {
         t_ms: c.t_ms,
         event_id: c.event_id,
         camera: c.camera,
         confidence: c.confidence
       }]->(b)`,
      { contacts: graph.contacts },
    );
  }

  if (graph.involves.length > 0) {
    executor.run(
      `CYPHER 25
       UNWIND $involves AS inv
       MATCH (ev:Event {id: inv.event_id}), (ent:Entity {id: inv.entity_id})
       CREATE (ev)-[:INVOLVES {role: inv.role}]->(ent)`,
      { involves: graph.involves },
    );
  }

  if (graph.in_zones.length > 0) {
    executor.run(
      `CYPHER 25
       UNWIND $in_zones AS iz
       MATCH (ent:Entity {id: iz.entity_id}), (z:Zone {id: iz.zone_id})
       CREATE (ent)-[:IN_ZONE {
         from_ms: iz.from_ms,
         to_ms: iz.to_ms,
         camera: iz.camera
       }]->(z)`,
      { in_zones: graph.in_zones },
    );
  }

  // Chronological :NEXT timeline (never used for causal reasoning)
  const sortedEvents = [...graph.events].sort((a, b) => {
    if (a.t_ms !== b.t_ms) return a.t_ms - b.t_ms;
    if (a.seq !== b.seq) return a.seq - b.seq;
    return a.id.localeCompare(b.id);
  });
  const nextPairs: Array<{ from: string; to: string; dt_ms: number }> = [];
  for (let i = 0; i < sortedEvents.length - 1; i++) {
    const cur = sortedEvents[i];
    const nxt = sortedEvents[i + 1];
    if (cur && nxt) {
      nextPairs.push({ from: cur.id, to: nxt.id, dt_ms: nxt.t_ms - cur.t_ms });
    }
  }
  if (nextPairs.length > 0) {
    executor.run(
      `CYPHER 25
       UNWIND $pairs AS p
       MATCH (a:Event {id: p.from}), (b:Event {id: p.to})
       CREATE (a)-[:NEXT {dt_ms: p.dt_ms}]->(b)`,
      { pairs: nextPairs },
    );
  }

  // Indexes (Vector 384 cosine + Full-Text on Event.description)
  executor.run(
    `CREATE VECTOR INDEX event_vec
     FOR (e:Event) ON (e.embedding)
     OPTIONS {indexConfig: {\`vector.dimensions\`: ${EMBEDDING_DIM}, \`vector.similarity_function\`: 'cosine'}}`,
  );
  executor.run(`CREATE FULLTEXT INDEX event_ft FOR (e:Event) ON EACH [e.description]`);

  const nodesCreated =
    1 +
    graph.entities.length +
    graph.zones.length +
    graph.windows.length +
    graph.events.length +
    graph.corrections.length;
  const relationshipsCreated =
    graph.events.length +
    graph.corrections.length +
    graph.contacts.length +
    graph.involves.length +
    graph.in_zones.length +
    nextPairs.length;

  return { nodesCreated, relationshipsCreated };
}
