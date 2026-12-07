/**
 * Writes a `.rl` bundle from a web seed with the Node SDK (@relate/relate),
 * using the exact hydration statements the browser runs. Run it in a
 * short-lived child process (ADR-002: no Database.close(), the writer lock is
 * released at process exit).
 *   tsx scripts/buildRl.ts <seed.json> <out.rl>
 */
import { readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { SeedPayload } from "../src/domain/schema";
import { hydrationStatements } from "../src/db/hydrate";

interface RelateNode {
  Database: {
    open(path: string, opts?: { readOnly?: boolean }): {
      connect(): { query(q: string, p?: Record<string, unknown>): unknown };
      checkpoint(): void;
    };
  };
}

const [seedPath, outPath] = process.argv.slice(2);
if (!seedPath || !outPath) {
  console.error("usage: tsx scripts/buildRl.ts <seed.json> <out.rl>");
  process.exit(2);
}
const require = createRequire(import.meta.url);
const { Database } = require("@relate/relate") as RelateNode;
const seed = SeedPayload.parse(JSON.parse(readFileSync(seedPath, "utf8")));
// Rebuild from scratch: re-running CREATE ... INDEX on an existing bundle throws IndexAlreadyExists.
rmSync(outPath, { recursive: true, force: true });
const db = Database.open(outPath);
const conn = db.connect();
for (const s of hydrationStatements(seed)) conn.query(s.cypher, s.params ?? {});
db.checkpoint();
console.log(`[buildRl] ${outPath} written`);
