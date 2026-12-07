/**
 * Seed → in-memory Relate graph. Pure Cypher 25 over `execute()` (WASM cannot
 * open `.rl`, see RELATE_GROUND_TRUTH.md §3). Shared by the browser and the
 * Node parity tests so both hydrate byte-identical graphs.
 */
import type { EntityKind, SeedPayload } from "../domain/schema";
import { decodeVector } from "../domain/vectors";

export interface Statement {
  label: string;
  cypher: string;
  params: Record<string, unknown> | null;
}

const KINDS: EntityKind[] = ["Actor", "Equipment", "Instrument"];

export function hydrationStatements(seed: SeedPayload): Statement[] {
  const enc = seed.embedding.encoding;
  const out: Statement[] = [
    {
      label: "cartridge",
      cypher:
        "CREATE (:Cartridge {id: $c.id, title: $c.title, duration_ms: $c.duration_ms, synthetic: $c.synthetic, healing_fixes_count: $c.healing_fixes_count})",
      params: { c: seed.cartridge },
    },
  ];
  for (const kind of KINDS) {
    const rows = seed.entities.filter((e) => e.kind === kind);
    if (rows.length === 0) continue;
    // Labels cannot be parameterized; `kind` comes from a closed Zod enum.
    out.push({
      label: `entities:${kind}`,
      cypher: `UNWIND $rows AS n CREATE (:Entity:${kind} {id: n.id, kind: n.kind, role: n.role, label: n.label, sterile_field: n.sterile_field, sterile_from_ms: n.sterile_from_ms, reset_ms: n.reset_ms})`,
      params: { rows },
    });
  }
  out.push({
    label: "windows",
    cypher:
      "UNWIND $rows AS w CREATE (:Window {id: w.id, t_start_ms: w.t_start_ms, t_end_ms: w.t_end_ms, caption: w.caption})",
    params: { rows: seed.windows },
  });
  out.push({
    label: "events",
    cypher:
      "UNWIND $rows AS e CREATE (:Event {id: e.id, type: e.type, t_ms: e.t_ms, seq: e.seq, camera: e.camera, description: e.description, confidence: e.confidence, source: e.source, healed: e.healed, embedding: e.embedding})",
    params: {
      rows: seed.events.map((e) => ({
        id: e.id,
        type: e.type,
        t_ms: e.t_ms,
        seq: e.seq,
        camera: e.camera,
        description: e.description,
        confidence: e.confidence,
        source: e.source,
        healed: e.healed,
        embedding: decodeVector(e.embedding, enc),
      })),
    },
  });
  const involves = seed.events.flatMap((e) => [
    ...(e.actor ? [{ ev: e.id, ent: e.actor, role: "actor" }] : []),
    ...e.targets.map((t) => ({ ev: e.id, ent: t, role: "target" })),
  ]);
  if (involves.length > 0) {
    out.push({
      label: "involves",
      cypher:
        "UNWIND $rows AS r MATCH (e:Event {id: r.ev}), (x:Entity {id: r.ent}) CREATE (e)-[:INVOLVES {role: r.role}]->(x)",
      params: { rows: involves },
    });
  }
  if (seed.contacts.length > 0) {
    out.push({
      label: "contacts",
      cypher:
        "UNWIND $rows AS r MATCH (a:Entity {id: r.from}), (b:Entity {id: r.to}) CREATE (a)-[:CONTACT {t_ms: r.t_ms, event_id: r.event_id, camera: r.camera, confidence: r.confidence}]->(b)",
      params: { rows: seed.contacts },
    });
  }
  const sorted = [...seed.events].sort((a, b) => a.t_ms - b.t_ms || a.seq - b.seq);
  const next = sorted.slice(1).map((e, i) => ({ a: sorted[i]?.id ?? "", b: e.id }));
  if (next.length > 0) {
    out.push({
      label: "next",
      cypher: "UNWIND $rows AS r MATCH (a:Event {id: r.a}), (b:Event {id: r.b}) CREATE (a)-[:NEXT]->(b)",
      params: { rows: next },
    });
  }
  const observed = seed.events.filter((e) => e.window_id).map((e) => ({ ev: e.id, w: e.window_id }));
  if (observed.length > 0) {
    out.push({
      label: "observed_in",
      cypher: "UNWIND $rows AS r MATCH (e:Event {id: r.ev}), (w:Window {id: r.w}) CREATE (e)-[:OBSERVED_IN]->(w)",
      params: { rows: observed },
    });
  }
  out.push({
    label: "vector_index",
    cypher: `CREATE VECTOR INDEX event_vec FOR (e:Event) ON (e.embedding) OPTIONS {indexConfig: {\`vector.dimensions\`: ${Number(seed.embedding.dim)}, \`vector.similarity_function\`: 'cosine'}}`,
    params: null,
  });
  out.push({
    label: "fulltext_index",
    cypher: "CREATE FULLTEXT INDEX event_ft FOR (e:Event) ON EACH [e.description]",
    params: null,
  });
  return out;
}
