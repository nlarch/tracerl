/**
 * The 4 investigation prompts of docs/mcp.md + the reference Cypher 25 an agent
 * should end up running through `read_cypher`. Verified read-only on a real
 * `.rl` with the Node SDK (same engine as `relate serve`):
 *   tsx scripts/mcpPrompts.ts [cartridges/038/scene.rl]   (default: fixtures/toy-or/scene.rl)
 * test/mcpPrompts.test.ts checks them against fixtures/toy-or/expected.json and
 * that docs/mcp.md quotes them verbatim.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const canonical = (f: string): string => readFileSync(join(REPO_ROOT, "queries", f), "utf8").trim();

export const CRITICAL = ["patient_site", "surgeon_main", "surgeon_assist", "mako_robot"];

/** Prompt 1, step 2: everything the breached entity touched in the next 2 minutes, with reset check. */
export const NEXT_TWO_MINUTES = `CYPHER 25
MATCH (x:Entity {id: $entity})-[c:CONTACT]-(y:Entity)
WHERE c.t_ms >= $t AND c.t_ms <= $t + 120000 AND y.id <> x.id
OPTIONAL MATCH (e:Event {id: c.event_id})
RETURN c.t_ms AS t_ms, c.event_id AS event_id, y.id AS other, c.camera AS camera, e.description AS description,
       any(rt IN x.reset_ms WHERE $t < rt AND rt < c.t_ms) AS reset_in_between
ORDER BY t_ms ASC, event_id ASC`;

/** Prompt 4, extras next to q5_signature.cypher. */
export const COMPARE_EXTRAS = `CYPHER 25
CALL () { MATCH (k:Cartridge) RETURN k.id AS cartridge_id, k.duration_ms AS duration_ms }
CALL () { MATCH (e:Event) WHERE e.type = 'PHASE' RETURN count(e) AS phases }
CALL () { MATCH (:Entity)-[c:CONTACT]->(:Entity) RETURN count(c) AS contacts }
RETURN cartridge_id, duration_ms, phases, contacts`;

export const REFERENCE = {
  q0: canonical("q0_breaches.cypher"),
  q1: canonical("q1_propagation.cypher"),
  q3: canonical("q3_protocol_breach.cypher"),
  q5: canonical("q5_signature.cypher"),
  nextTwoMinutes: NEXT_TWO_MINUTES,
  compareExtras: COMPARE_EXTRAS,
};

type Row = Record<string, unknown>;
interface Conn {
  query(q: string, p?: Record<string, unknown>): { rows: Row[] };
}

export interface PromptRun {
  breaches: Row[];
  nextTwoMinutes: Row[];
  chain: Row[];
  protocol: Row[];
  signature: Row;
  extras: Row;
}

/** Runs the reference statements of the 4 prompts, read-only, on one `.rl`. */
export function runPrompts(rlPath: string): PromptRun {
  const require = createRequire(import.meta.url);
  const { Database } = require("@relate/relate") as { Database: { open(p: string, o: { readOnly: boolean }): { connect(): Conn } } };
  const conn = Database.open(rlPath, { readOnly: true }).connect();
  const breaches = conn.query(REFERENCE.q0, { cut: [] }).rows;
  const first = breaches[0];
  const entity = first ? String(first.sterile_entity) : "";
  const t = first ? Number(first.t_ms) : 0;
  const nextTwoMinutes = first ? conn.query(NEXT_TWO_MINUTES, { entity, t }).rows : [];
  const chain = first ? conn.query(REFERENCE.q1, { src: entity, t0: t, cut: [], virtual_resets: [] }).rows : [];
  const protocol = (first ? [{ entity, contaminated_at_ms: t }, ...chain] : []).flatMap((r) =>
      conn.query(REFERENCE.q3, {
        entity: String(r.entity),
        t_contaminated: Number(r.contaminated_at_ms),
        cut: [],
        virtual_resets: [],
        critical_targets: CRITICAL,
      }).rows,
  );
  const signature = conn.query(REFERENCE.q5, {}).rows[0] ?? {};
  const extras = conn.query(COMPARE_EXTRAS, {}).rows[0] ?? {};
  return { breaches, nextTwoMinutes, chain, protocol, signature, extras };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rl = resolve(REPO_ROOT, process.argv[2] ?? "fixtures/toy-or/scene.rl");
  const t0 = Date.now();
  const r = runPrompts(rl);
  console.log(JSON.stringify({ rl, ms: Date.now() - t0, ...r }, null, 2));
}
