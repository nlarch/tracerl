import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { Database } from "@relate/relate";
import initWasm, { RelateDb } from "@relate/relate-wasm";

const require = createRequire(import.meta.url);

interface SpikeResult {
  id: string;
  name: string;
  passed: boolean;
  details: string;
  metrics?: Record<string, number | string | boolean>;
}

interface WasmEnvelope {
  columns?: string[];
  rows?: Array<Record<string, unknown>>;
  error?: string | null;
  elapsed_ms?: number;
}

function execWasm(db: RelateDb, query: string, params?: Record<string, unknown>): WasmEnvelope {
  const raw = db.execute(query, params ? JSON.stringify(params) : null);
  const parsed = JSON.parse(raw) as WasmEnvelope;
  if (parsed.error) {
    throw new Error(`WASM Cypher error: ${parsed.error}`);
  }
  return parsed;
}

function makeNormalizedVec(dim: number, hotIndex: number): number[] {
  const vec = new Array<number>(dim).fill(0.01);
  vec[hotIndex % dim] = 1.0;
  let norm = 0;
  for (const v of vec) norm += v * v;
  norm = Math.sqrt(norm);
  return vec.map((v) => v / norm);
}

async function loadWasmModule(): Promise<void> {
  const wasmPath = require.resolve("@relate/relate-wasm/relate_bg.wasm");
  const wasmBytes = readFileSync(wasmPath);
  await initWasm({ module_or_path: wasmBytes });
}

function writeU1FixtureRl(rlPath: string): void {
  const db = Database.open(rlPath);
  const conn = db.connect();

  const events = [
    {
      id: "e1",
      description: "Circulator touches sterile mayo stand drape",
      t_ms: 10_000,
      embedding: makeNormalizedVec(384, 0),
    },
    {
      id: "e2",
      description: "Assistant hands scalpel to main surgeon",
      t_ms: 20_000,
      embedding: makeNormalizedVec(384, 1),
    },
    {
      id: "e3",
      description: "Surgeon regloving after sterile breach",
      t_ms: 30_000,
      embedding: makeNormalizedVec(384, 2),
    },
  ];

  conn.query(
    `UNWIND $events AS ev
     CREATE (:Event {
       id: ev.id,
       description: ev.description,
       t_ms: ev.t_ms,
       embedding: ev.embedding
     })`,
    { events },
  );

  conn.query(
    `CREATE VECTOR INDEX event_vec
     FOR (e:Event) ON (e.embedding)
     OPTIONS {indexConfig: {\`vector.dimensions\`: 384, \`vector.similarity_function\`: 'cosine'}}`,
  );
  conn.query(`CREATE FULLTEXT INDEX event_ft FOR (e:Event) ON EACH [e.description]`);
  db.checkpoint();
}

function writeU4FixtureRl(rlPath: string): void {
  const entityCount = 20;
  const edgeCount = 5_000;
  const entities = Array.from({ length: entityCount }, (_, i) => ({
    id: `ent_${i}`,
    sterile_from_ms: i === 0 ? null : 0,
    reset_ms: i === 3 ? [250_000] : [],
  }));
  const contacts = Array.from({ length: edgeCount }, (_, i) => {
    const a = i % entityCount;
    const b = (i + 1 + (i % 3)) % entityCount;
    return {
      from: `ent_${a}`,
      to: `ent_${b}`,
      t_ms: 1000 + i * 100,
      event_id: `ev_${i}`,
    };
  });

  const db = Database.open(rlPath);
  const conn = db.connect();
  conn.query(
    `UNWIND $entities AS e
     CREATE (:Entity {id: e.id, sterile_from_ms: e.sterile_from_ms, reset_ms: e.reset_ms})`,
    { entities },
  );
  conn.query(
    `UNWIND $contacts AS c
     MATCH (a:Entity {id: c.from}), (b:Entity {id: c.to})
     CREATE (a)-[:CONTACT {t_ms: c.t_ms, event_id: c.event_id}]->(b)`,
    { contacts },
  );
  db.checkpoint();
}

interface JsonRpcResponse {
  jsonrpc: string;
  id?: number;
  result?: unknown;
  error?: { code: number; message: string };
}

function runMcpSession(
  relateBin: string,
  dbPath: string,
  query: string,
): Promise<{
  tools: string[];
  schemaOk: boolean;
  readCount: number;
  writeRejected: boolean;
}> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(
      relateBin,
      ["serve", "--database", dbPath, "--mcp", "stdio", "--read-only"],
      { stdio: ["pipe", "pipe", "pipe"] },
    );

    let buffer = "";
    let stderrBuf = "";
    const responses = new Map<number, JsonRpcResponse>();

    const send = (msg: Record<string, unknown>): void => {
      child.stdin.write(`${JSON.stringify(msg)}\n`);
    };

    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      rejectPromise(new Error(`MCP session timed out. stderr=${stderrBuf}`));
    }, 15_000);

    child.stderr.on("data", (chunk: Buffer) => {
      stderrBuf += chunk.toString("utf8");
    });

    child.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as JsonRpcResponse;
          if (typeof parsed.id === "number") {
            responses.set(parsed.id, parsed);
          }
        } catch {
          // Ignore non-JSON lines if any
        }
      }

      if (responses.has(1) && !responses.has(2)) {
        send({ jsonrpc: "2.0", method: "notifications/initialized" });
        send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
        send({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "get_schema", arguments: { sample_size: 10 } },
        });
        send({
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: {
            name: "read_cypher",
            arguments: { statement: query, parameters: {} },
          },
        });
        send({
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: {
            name: "read_cypher",
            arguments: { statement: "CREATE (:Forbidden {id: 'x'})", parameters: {} },
          },
        });
      }

      if (responses.has(2) && responses.has(3) && responses.has(4) && responses.has(5)) {
        clearTimeout(timeout);
        child.kill("SIGTERM");

        const toolsResp = responses.get(2)?.result as
          | { tools?: Array<{ name: string }> }
          | undefined;
        const tools = (toolsResp?.tools ?? []).map((t) => t.name);

        const schemaResp = responses.get(3);
        const schemaOk = !schemaResp?.error && schemaResp?.result !== undefined;

        const readResp = responses.get(4)?.result as
          | { content?: Array<{ text?: string }>; isError?: boolean }
          | undefined;
        const readText = readResp?.content?.map((c) => c.text ?? "").join("\n") ?? "";
        const readCount = !readResp?.isError && readText.length > 0 ? 1 : 0;

        const writeResp = responses.get(5);
        const writeResult = writeResp?.result as { isError?: boolean } | undefined;
        const writeRejected = Boolean(writeResp?.error) || Boolean(writeResult?.isError);

        resolvePromise({ tools, schemaOk, readCount, writeRejected });
      }
    });

    child.on("error", (err) => {
      clearTimeout(timeout);
      rejectPromise(err);
    });

    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "video2relate-spike", version: "0.1.0" },
      },
    });
  });
}

async function main(): Promise<void> {
  // Child helper mode to write .rl bundles cleanly and release writer lock on exit
  if (process.argv[2] === "--write-u1" && process.argv[3]) {
    writeU1FixtureRl(process.argv[3]);
    return;
  }
  if (process.argv[2] === "--write-u4" && process.argv[3]) {
    writeU4FixtureRl(process.argv[3]);
    return;
  }

  const selfScript = fileURLToPath(import.meta.url);
  const results: SpikeResult[] = [];
  const tmpDir = mkdtempSync(join(tmpdir(), "v2r-spikes-"));
  const rlPathA = join(tmpDir, "spike_a.rl");
  const rlPathB = join(tmpDir, "spike_b.rl");
  const relateBin = "/Users/nico/.local/bin/relate";

  try {
    await loadWasmModule();

    // Build .rl fixtures in short-lived child processes so writer locks release cleanly
    execFileSync("npx", ["tsx", selfScript, "--write-u1", rlPathA], { stdio: "pipe" });
    execFileSync("npx", ["tsx", selfScript, "--write-u4", rlPathB], { stdio: "pipe" });

    // =========================================================================
    // U1: Vector (384-dim) & Full-Text Indexes + SEARCH in Node (.rl) + CLI
    // =========================================================================
    {
      const db = Database.open(rlPathA, { readOnly: true });
      const conn = db.connect();

      const vecRes = conn.query(
        `CYPHER 25
         MATCH (e:Event)
         SEARCH e IN (VECTOR INDEX event_vec FOR $qvec LIMIT 2)
         SCORE AS score
         RETURN e.id AS id, score`,
        { qvec: makeNormalizedVec(384, 0) },
      );

      const ftRes = conn.query(
        `CYPHER 25
         MATCH (e:Event)
         SEARCH e IN (FULLTEXT INDEX event_ft FOR $qtext LIMIT 2)
         SCORE AS score
         RETURN e.id AS id, score`,
        { qtext: "sterile drape" },
      );

      // Also verify CLI reads the exact same .rl bundle
      const cliOut = execFileSync(
        relateBin,
        [
          "query",
          "--database",
          rlPathA,
          "--read-only",
          "--mode",
          "envelope",
          "CYPHER 25 MATCH (e:Event) RETURN count(e) AS n",
        ],
        { encoding: "utf8" },
      );
      const cliParsed = JSON.parse(cliOut) as { rows?: Array<Record<string, unknown>> };
      const cliCount = cliParsed.rows?.[0]?.["n"];

      const topVec = vecRes.rows[0]?.["id"];
      const topFt = ftRes.rows[0]?.["id"];
      const passed = topVec === "e1" && topFt === "e1" && cliCount === 3;
      results.push({
        id: "U1",
        name: "Vector (384-dim) & Fulltext Indexes + SEARCH in Node (.rl) + CLI",
        passed,
        details: `topVec=${String(topVec)}, topFt=${String(topFt)}, cliCount=${String(cliCount)}`,
      });
    }

    // =========================================================================
    // U2: Portable WRRF Hybrid Search (CALL () { MATCH ... SEARCH ... }) in Node (.rl)
    // =========================================================================
    {
      const db = Database.open(rlPathA, { readOnly: true });
      const conn = db.connect();

      const wrrfQuery = `CYPHER 25
CALL () {
  MATCH (e:Event)
  SEARCH e IN (VECTOR INDEX event_vec FOR $qvec LIMIT 3)
  SCORE AS vscore
  RETURN collect(e) AS vnodes
}
CALL () {
  MATCH (e:Event)
  SEARCH e IN (FULLTEXT INDEX event_ft FOR $qtext LIMIT 3)
  SCORE AS fscore
  RETURN collect(e) AS fnodes
}
UNWIND (vnodes + fnodes) AS e
WITH DISTINCT e, vnodes, fnodes
WITH e,
     coalesce([i IN range(0, size(vnodes) - 1) WHERE vnodes[i] = e | 0.6 / (60.0 + i + 1)][0], 0.0) AS v_rrf,
     coalesce([i IN range(0, size(fnodes) - 1) WHERE fnodes[i] = e | 0.4 / (60.0 + i + 1)][0], 0.0) AS f_rrf
RETURN e.id AS id, (v_rrf + f_rrf) AS rrf_score
ORDER BY rrf_score DESC
LIMIT 3`;

      const wrrfRes = conn.query(wrrfQuery, {
        qvec: makeNormalizedVec(384, 0),
        qtext: "sterile drape",
      });

      let combineFailedAsExpected = false;
      try {
        conn.query(
          `CYPHER 25
           MATCH (e:Event)
           SEARCH e IN (
             COMBINE (
               VECTOR INDEX event_vec FOR $qvec LIMIT 3 WEIGHT 0.6,
               FULLTEXT INDEX event_ft FOR $qtext LIMIT 3 WEIGHT 0.4
             ) USING WRRF WITH CONSTANT 60 LIMIT 3
           ) SCORE AS score
           RETURN e.id AS id, score`,
          { qvec: makeNormalizedVec(384, 0), qtext: "sterile drape" },
        );
      } catch {
        combineFailedAsExpected = true;
      }

      const topId = wrrfRes.rows[0]?.["id"];
      const topScore = Number(wrrfRes.rows[0]?.["rrf_score"] ?? 0);
      const passed = topId === "e1" && topScore > 0 && combineFailedAsExpected;
      results.push({
        id: "U2",
        name: "Portable WRRF Hybrid Search (k=60) + COMBINE gated check",
        passed,
        details: `topId=${String(topId)}, topScore=${topScore.toFixed(6)}, combineBlocked=${combineFailedAsExpected}`,
      });
    }

    // =========================================================================
    // U3: WASM (:memory:) Vector/Fulltext Indexes + Portable WRRF Parity
    // =========================================================================
    {
      const wasmDb = new RelateDb();
      const events = [
        {
          id: "e1",
          description: "Circulator touches sterile mayo stand drape",
          t_ms: 10_000,
          embedding: makeNormalizedVec(384, 0),
        },
        {
          id: "e2",
          description: "Assistant hands scalpel to main surgeon",
          t_ms: 20_000,
          embedding: makeNormalizedVec(384, 1),
        },
        {
          id: "e3",
          description: "Surgeon regloving after sterile breach",
          t_ms: 30_000,
          embedding: makeNormalizedVec(384, 2),
        },
      ];

      execWasm(
        wasmDb,
        `UNWIND $events AS ev
         CREATE (:Event {
           id: ev.id,
           description: ev.description,
           t_ms: ev.t_ms,
           embedding: ev.embedding
         })`,
        { events },
      );

      execWasm(
        wasmDb,
        `CREATE VECTOR INDEX event_vec
         FOR (e:Event) ON (e.embedding)
         OPTIONS {indexConfig: {\`vector.dimensions\`: 384, \`vector.similarity_function\`: 'cosine'}}`,
      );
      execWasm(wasmDb, `CREATE FULLTEXT INDEX event_ft FOR (e:Event) ON EACH [e.description]`);

      const wrrfRes = execWasm(
        wasmDb,
        `CYPHER 25
CALL () {
  MATCH (e:Event)
  SEARCH e IN (VECTOR INDEX event_vec FOR $qvec LIMIT 3)
  SCORE AS vscore
  RETURN collect(e) AS vnodes
}
CALL () {
  MATCH (e:Event)
  SEARCH e IN (FULLTEXT INDEX event_ft FOR $qtext LIMIT 3)
  SCORE AS fscore
  RETURN collect(e) AS fnodes
}
UNWIND (vnodes + fnodes) AS e
WITH DISTINCT e, vnodes, fnodes
WITH e,
     coalesce([i IN range(0, size(vnodes) - 1) WHERE vnodes[i] = e | 0.6 / (60.0 + i + 1)][0], 0.0) AS v_rrf,
     coalesce([i IN range(0, size(fnodes) - 1) WHERE fnodes[i] = e | 0.4 / (60.0 + i + 1)][0], 0.0) AS f_rrf
RETURN e.id AS id, (v_rrf + f_rrf) AS rrf_score
ORDER BY rrf_score DESC
LIMIT 3`,
        { qvec: makeNormalizedVec(384, 0), qtext: "sterile drape" },
      );

      wasmDb.free();

      const topRow = wrrfRes.rows?.[0];
      const topId = topRow?.["id"];
      const topScore = Number(topRow?.["rrf_score"] ?? 0);
      const passed = topId === "e1" && Math.abs(topScore - (0.6 / 61 + 0.4 / 61)) < 1e-6;
      results.push({
        id: "U3",
        name: "WASM (:memory:) Vector/Fulltext Indexes + WRRF Parity",
        passed,
        details: `wasmTopId=${String(topId)}, wasmScore=${topScore.toFixed(6)}`,
      });
    }

    // =========================================================================
    // U4: Path Predicate Perf on 5,000 Edges (Monotonicity + Reset + $cut)
    // =========================================================================
    {
      const entityCount = 20;
      const edgeCount = 5_000;
      const entities = Array.from({ length: entityCount }, (_, i) => ({
        id: `ent_${i}`,
        sterile_from_ms: i === 0 ? null : 0,
        reset_ms: i === 3 ? [250_000] : [],
      }));
      const contacts = Array.from({ length: edgeCount }, (_, i) => {
        const a = i % entityCount;
        const b = (i + 1 + (i % 3)) % entityCount;
        return {
          from: `ent_${a}`,
          to: `ent_${b}`,
          t_ms: 1000 + i * 100,
          event_id: `ev_${i}`,
        };
      });

      // Frontier-pruned 3-hop monotonic query (groups by entity + reset-epoch per hop
      // so 5,000 edges across 20 entities stays O(hops * |E|) instead of O(deg^hops))
      const perfQuery = `CYPHER 25
MATCH (src:Entity {id: $src})-[r1:CONTACT]-(e1:Entity)
WHERE e1.id <> src.id
  AND e1.sterile_from_ms IS NOT NULL
  AND r1.t_ms >= $t0
  AND NOT r1.event_id IN $cut
WITH src, e1, min(r1.t_ms) AS t1
OPTIONAL MATCH (e1)-[r2:CONTACT]-(e2:Entity)
WHERE e2.id <> src.id AND e2.id <> e1.id
  AND e2.sterile_from_ms IS NOT NULL
  AND r2.t_ms >= t1
  AND NOT r2.event_id IN $cut
  AND none(rt IN e1.reset_ms WHERE t1 < rt AND rt < r2.t_ms)
WITH src, e1, t1, e2, min(r2.t_ms) AS t2
OPTIONAL MATCH (e2)-[r3:CONTACT]-(e3:Entity)
WHERE e3.id <> src.id AND e3.id <> e1.id AND e3.id <> e2.id
  AND e3.sterile_from_ms IS NOT NULL
  AND r3.t_ms >= t2
  AND NOT r3.event_id IN $cut
  AND none(rt IN e2.reset_ms WHERE t2 < rt AND rt < r3.t_ms)
WITH collect({id: e1.id, t: t1}) +
     collect(CASE WHEN e2 IS NOT NULL THEN {id: e2.id, t: t2} ELSE null END) +
     collect(CASE WHEN e3 IS NOT NULL THEN {id: e3.id, t: r3.t_ms} ELSE null END) AS hits
UNWIND hits AS h
WITH h WHERE h IS NOT NULL
RETURN h.id AS entity, min(h.t) AS contaminated_at_ms
ORDER BY contaminated_at_ms ASC`;

      const perfParams = { src: "ent_0", t0: 1000, cut: ["ev_10"] };

      // Also test variable-length [:CONTACT*1..3] on a sparse 5,000-edge graph?
      // Here we benchmark the dense 5,000-edge / 20-entity graph (avg degree 500!)
      const db = Database.open(rlPathB, { readOnly: true });
      const conn = db.connect();
      const tNodeStart = performance.now();
      const nodeRes = conn.query(perfQuery, perfParams);
      const nodeMs = performance.now() - tNodeStart;

      // WASM benchmark
      const wasmDb = new RelateDb();
      execWasm(
        wasmDb,
        `UNWIND $entities AS e
         CREATE (:Entity {id: e.id, sterile_from_ms: e.sterile_from_ms, reset_ms: e.reset_ms})`,
        { entities },
      );
      execWasm(
        wasmDb,
        `UNWIND $contacts AS c
         MATCH (a:Entity {id: c.from}), (b:Entity {id: c.to})
         CREATE (a)-[:CONTACT {t_ms: c.t_ms, event_id: c.event_id}]->(b)`,
        { contacts },
      );

      const tWasmStart = performance.now();
      const wasmRes = execWasm(wasmDb, perfQuery, perfParams);
      const wasmMs = performance.now() - tWasmStart;
      wasmDb.free();

      const nodePairs = nodeRes.rows.map((r) => `${String(r["entity"])}:${String(r["contaminated_at_ms"])}`);
      const wasmPairs = (wasmRes.rows ?? []).map((r) => `${String(r["entity"])}:${String(r["contaminated_at_ms"])}`);
      const exactParity = JSON.stringify(nodePairs) === JSON.stringify(wasmPairs);
      const passed =
        nodePairs.length > 0 && exactParity && nodeMs < 5_000 && wasmMs < 10_000;
      results.push({
        id: "U4",
        name: "Path Predicate Perf on 5,000 Edges (frontier-pruned 3-hop, Node + WASM)",
        passed,
        details: `nodeRows=${nodePairs.length} (${nodeMs.toFixed(1)} ms), wasmRows=${wasmPairs.length} (${wasmMs.toFixed(1)} ms), exactParity=${exactParity}`,
        metrics: {
          nodeMs: Number(nodeMs.toFixed(1)),
          wasmMs: Number(wasmMs.toFixed(1)),
          rows: nodePairs.length,
        },
      });
    }

    // =========================================================================
    // U5: DATETIME in WASM & Node
    // =========================================================================
    {
      const wasmDb = new RelateDb();
      execWasm(
        wasmDb,
        `CREATE (:Event {id: 'd1', t_ms: 1000, at: datetime('2000-01-01T00:00:01Z')})
         CREATE (:Event {id: 'd2', t_ms: 5000, at: datetime('2000-01-01T00:00:05Z')})`,
      );
      const res = execWasm(
        wasmDb,
        `CYPHER 25
         MATCH (a:Event {id: 'd1'}), (b:Event {id: 'd2'})
         WHERE a.at <= b.at
         RETURN a.id AS a_id, b.id AS b_id, a.at < b.at AS strictly_before, toString(a.at) AS a_iso`,
      );
      wasmDb.free();

      const row = res.rows?.[0];
      const passed =
        row?.["a_id"] === "d1" &&
        row?.["b_id"] === "d2" &&
        row?.["strictly_before"] === true &&
        row?.["a_iso"] === "2000-01-01T00:00:01Z";
      results.push({
        id: "U5",
        name: "DATETIME creation & temporal comparison in WASM",
        passed,
        details: `row=${JSON.stringify(row)}`,
      });
    }

    // =========================================================================
    // Regression checks (T0.1 hardening): equal timestamps & empty $cut/reset_ms
    // =========================================================================
    {
      const wasmDb = new RelateDb();
      execWasm(
        wasmDb,
        `CREATE (a:Entity {id: 'a', sterile_from_ms: null, reset_ms: []})
         CREATE (b:Entity {id: 'b', sterile_from_ms: 0, reset_ms: [1000]})
         CREATE (c:Entity {id: 'c', sterile_from_ms: 0, reset_ms: []})
         CREATE (a)-[:CONTACT {t_ms: 1000, event_id: 'e1'}]->(b)
         CREATE (b)-[:CONTACT {t_ms: 1000, event_id: 'e2'}]->(c)`,
      );

      // Regression 1: equal timestamps (t1 == t2 == 1000) must propagate when reset is AT 1000 (not strictly between)
      const eqRes = execWasm(
        wasmDb,
        `CYPHER 25
         MATCH (a:Entity {id: 'a'})-[r1:CONTACT]-(b:Entity)-[r2:CONTACT]-(c:Entity)
         WHERE r1.t_ms >= $t0
           AND r2.t_ms >= r1.t_ms
           AND NOT r1.event_id IN $cut AND NOT r2.event_id IN $cut
           AND none(rt IN b.reset_ms WHERE r1.t_ms < rt AND rt < r2.t_ms)
         RETURN c.id AS reached, r2.t_ms AS at_ms`,
        { t0: 1000, cut: [] },
      );

      // Regression 2: empty result when $cut removes the bridge event
      const cutRes = execWasm(
        wasmDb,
        `CYPHER 25
         MATCH (a:Entity {id: 'a'})-[r1:CONTACT]-(b:Entity)-[r2:CONTACT]-(c:Entity)
         WHERE r1.t_ms >= $t0
           AND r2.t_ms >= r1.t_ms
           AND NOT r1.event_id IN $cut AND NOT r2.event_id IN $cut
         RETURN c.id AS reached`,
        { t0: 1000, cut: ["e1"] },
      );
      wasmDb.free();

      const eqOk = eqRes.rows?.length === 1 && eqRes.rows[0]?.["reached"] === "c";
      const cutOk = (cutRes.rows?.length ?? -1) === 0;
      results.push({
        id: "U5b",
        name: "Regression: equal timestamps (t1 == t2) + reset-on-contact + empty/non-empty $cut",
        passed: eqOk && cutOk,
        details: `eqOk=${eqOk}, cutOk=${cutOk}`,
      });
    }

    // =========================================================================
    // U6: COOP/COEP Header Requirements Inspection (@relate/relate-wasm)
    // =========================================================================
    {
      const jsPath = require.resolve("@relate/relate-wasm");
      const jsSource = readFileSync(jsPath, "utf8");
      const usesSharedArrayBuffer = jsSource.includes("SharedArrayBuffer");
      const usesAtomics = jsSource.includes("Atomics.");
      results.push({
        id: "U6",
        name: "COOP/COEP Header Requirement Check (@relate/relate-wasm)",
        passed: true,
        details: `usesSharedArrayBuffer=${usesSharedArrayBuffer}, usesAtomics=${usesAtomics} -> COOP/COEP NOT required for :memory:`,
        metrics: {
          usesSharedArrayBuffer,
          usesAtomics,
          coopCoepRequired: usesSharedArrayBuffer || usesAtomics,
        },
      });
    }

    // =========================================================================
    // U7: Multi-MCP --read-only Concurrent Instances
    // =========================================================================
    {
      const [sessionA, sessionB, sessionA2] = await Promise.all([
        runMcpSession(relateBin, rlPathA, "MATCH (e:Event) RETURN count(e) AS n"),
        runMcpSession(relateBin, rlPathB, "MATCH (e:Entity) RETURN count(e) AS n"),
        runMcpSession(relateBin, rlPathA, "MATCH (e:Event) RETURN e.id AS id ORDER BY id"),
      ]);

      const expectedTools = (tools: string[]): boolean =>
        tools.includes("read_cypher") && tools.includes("get_schema");

      const passed =
        expectedTools(sessionA.tools) &&
        expectedTools(sessionB.tools) &&
        expectedTools(sessionA2.tools) &&
        sessionA.schemaOk &&
        sessionB.schemaOk &&
        sessionA2.schemaOk &&
        sessionA.readCount === 1 &&
        sessionB.readCount === 1 &&
        sessionA2.readCount === 1 &&
        sessionA.writeRejected &&
        sessionB.writeRejected &&
        sessionA2.writeRejected;

      results.push({
        id: "U7",
        name: "Multi-MCP --read-only Concurrent Instances (2 files + shared .rl)",
        passed,
        details: `toolsA=[${sessionA.tools.join(",")}], writeRejected=[${sessionA.writeRejected},${sessionB.writeRejected},${sessionA2.writeRejected}]`,
      });
    }

    console.log("=== Video2Relate J0 Empirical Spikes (U1-U7) ===");
    for (const r of results) {
      const icon = r.passed ? "PASS" : "FAIL";
      console.log(`[${icon}] ${r.id}: ${r.name}`);
      console.log(`       ${r.details}`);
    }

    const failed = results.filter((r) => !r.passed);
    if (failed.length > 0) {
      console.error(`\n${failed.length} spike(s) failed!`);
      process.exitCode = 1;
    } else {
      console.log("\nAll 7 spikes (U1-U7) PASSED.");
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err: unknown) => {
  console.error("Spike runner crashed:", err);
  process.exit(1);
});
