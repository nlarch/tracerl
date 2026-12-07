import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Database, type ParamValue } from "@relate/relate";
import { CanonicalGraphSchema, type CanonicalGraph } from "../schema.js";
import { ingestCanonicalGraph } from "./cypherIngest.js";

/**
 * Writes a validated `CanonicalGraph` into a Relate `.rl` bundle via `@relate/relate`
 * and checkpoints it to disk. Note: `@relate/relate@1.5.0` retains the writer lock until
 * process exit; use `writeCartridgeIsolated` if the same process must re-open the `.rl` read-only.
 */
export function writeCartridge(
  graphInput: CanonicalGraph,
  rlPath: string,
): { nodesCreated: number; relationshipsCreated: number } {
  const graph = CanonicalGraphSchema.parse(graphInput);
  mkdirSync(dirname(rlPath), { recursive: true });
  rmSync(rlPath, { force: true });

  const db = Database.open(rlPath);
  const conn = db.connect();

  const stats = ingestCanonicalGraph(
    {
      run(cypher: string, params?: Record<string, unknown>): void {
        conn.query(cypher, params as { [name: string]: ParamValue } | undefined);
      },
    },
    graph,
  );

  db.checkpoint();
  return stats;
}

/**
 * Spawns a short-lived worker process to write & checkpoint `rlPath` so the writer lock
 * is released deterministically on child exit before the caller opens `rlPath` read-only.
 */
export function writeCartridgeIsolated(graphInput: CanonicalGraph, rlPath: string): void {
  const graph = CanonicalGraphSchema.parse(graphInput);
  const tmpDir = mkdtempSync(join(tmpdir(), "v2r-write-rl-"));
  const graphJsonPath = join(tmpDir, "graph.json");
  const absRlPath = resolve(rlPath);
  const thisFile = fileURLToPath(import.meta.url);
  const runnerScript = join(tmpDir, "write_worker.ts");

  try {
    writeFileSync(graphJsonPath, JSON.stringify(graph), "utf8");
    const moduleImportPath = JSON.stringify(thisFile);
    writeFileSync(
      runnerScript,
      `import { readFileSync } from "node:fs";
import { writeCartridge } from ${moduleImportPath};
const graph = JSON.parse(readFileSync(process.argv[2], "utf8"));
writeCartridge(graph, process.argv[3]);
`,
      "utf8",
    );

    execFileSync("npx", ["tsx", runnerScript, graphJsonPath, absRlPath], {
      stdio: "pipe",
    });
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}
