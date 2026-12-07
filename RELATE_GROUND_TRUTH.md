# Relate — Empirical Ground Truth

Verified empirically on macOS (`darwin/arm64`) against the installed binary, published npm `.d.ts` declarations, installed Antigravity skill (`SKILL.md` + `references/`), official docs (`relatedb.ai/docs/reference/api/wasm.md`), and `docs/limitations.md`.

## 1. Verified Versions

| Component | Exact Version | Source / Location |
|---|---|---|
| `relate` CLI | `v1.5.0` (Apache 2.0) | `/Users/nico/.local/bin/relate` (`~/.local/bin` in `~/.zshrc`) |
| Antigravity skill | `1.5.0` | `/Users/nico/.gemini/antigravity/skills/relate/SKILL.md` |
| `@relate/relate` (Node.js) | `1.5.0` (`latest`) | npm (`index.d.ts`, C ABI v2 via `koffi`, Node >= 18) |
| `@relate/relate-wasm` (Browser) | `1.5.0` (`latest`) | npm (`relate.d.ts`, `opfs.d.ts`, `trap.d.ts`, ESM `--target web`) |

---

## 2. Validated Cypher 25 Syntax (`relate v1.5.0`)

All statements below were executed against a real `.rl` bundle (Parquet codec v5) and passed.

### Indexes (Vector & Full-Text)
```cypher
CREATE VECTOR INDEX event_vec
FOR (e:Event) ON (e.embedding)
OPTIONS {indexConfig: {`vector.dimensions`: 3, `vector.similarity_function`: 'cosine'}};

CREATE FULLTEXT INDEX event_ft
FOR (e:Event) ON EACH [e.title, e.body];
```
- `vector.similarity_function`: `'cosine'` (rebounded to `[0, 1]`, where `1.0` = identical, `0.5` = orthogonal, `0.0` = opposite) or `'euclidean'` (`1 / (1 + d^2)`).
- Relate vector indexes perform an **exact scan** with a bounded top-k heap (no HNSW/ANN approximation; HNSW config keys are accepted for compatibility only).

### Temporal Multi-Hop Traversal
```cypher
CYPHER 25
MATCH (a:Event)-[r1:NEXT]->(b:Event)-[r2:NEXT]->(c:Event)
WHERE r1.t_end <= r2.t_start
RETURN a.id AS start_id, b.id AS mid_id, c.id AS end_id, r1.t_end, r2.t_start;
```
- `CYPHER 25` preamble is accepted (the only accepted version integer).
- `datetime('2025-01-10T00:00:00Z')` produces native `DATETIME` values comparable with `<=` / `<` / `>=`.

### Vector & Full-Text `SEARCH` Clause (Cypher 25)
```cypher
CYPHER 25
MATCH (e:Event)
SEARCH e IN (VECTOR INDEX event_vec FOR $qvec LIMIT 3)
SCORE AS score
RETURN e.id AS id, e.title AS title, score;

CYPHER 25
MATCH (e:Event)
SEARCH e IN (FULLTEXT INDEX event_ft FOR $qtext LIMIT 3)
SCORE AS score
RETURN e.id AS id, e.title AS title, score;
```
- Legacy procedures also work: `CALL db.index.vector.queryNodes('event_vec', 2, $qvec) YIELD node, score` and `CALL db.index.fulltext.queryNodes('event_ft', $qtext) YIELD node, score`.

### Hybrid Search (Vector + Full-Text WRRF)

**Option A — Portable Cypher 25 WRRF (no preview flag, future-proof):**
```cypher
CYPHER 25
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
RETURN e.id AS id, e.title AS title, (v_rrf + f_rrf) AS rrf_score
ORDER BY rrf_score DESC
LIMIT 3;
```

**Option B — Native `COMBINE` (`v1.5.0` preview-gated only; disabled on `main` / ADR-0756):**
Requires `--preview hybrid-search` or `RELATE_PREVIEW=hybrid-search` (without it, fails with exit code 6 `SemanticError: preview feature 'hybrid-search' is not enabled`). Produces identical WRRF scores to Option A, **but `docs/reference/cypher-syntax.md` on `main` notes `COMBINE` is disabled in post-1.5.0 builds (ADR-0756)** — prefer Option A for portability.
```cypher
CYPHER 25
MATCH (e:Event)
SEARCH e IN (
  COMBINE (
    VECTOR INDEX event_vec FOR $qvec LIMIT 3 WEIGHT 0.6,
    FULLTEXT INDEX event_ft FOR $qtext LIMIT 3 WEIGHT 0.4
  ) USING WRRF WITH CONSTANT 60
  LIMIT 3
) SCORE AS score
RETURN e.id AS id, e.title AS title, score;
```

---

## 3. Opening a Store: Node.js vs. Browser (WASM)

### Node.js (`@relate/relate@1.5.0`) — Opens `.rl` directly
```js
const { Database } = require("@relate/relate");

// Supports ":memory:", directory "./mydata", or single-file "./graph.rl"
const db = Database.open("./graph.rl", { readOnly: true }); // omit options for writable
const conn = db.connect(); // default namespace: "neo4j"

const res = conn.query("MATCH (n:Event) RETURN n.id AS id LIMIT $k", { k: 10 });
// res.columns: string[]
// res.rows: Array<Record<string, unknown>>
// res.stats, res.bookmark, res.queryType, res.notifications, res.plan
// Async form (runs on koffi worker thread): await conn.queryAsync(cypher, params)
// Explicit tx: conn.begin() / conn.commit() / conn.rollback()
// Statement timeout: conn.setStatementTimeout(ms)
```
- Key exports (`index.d.ts`): `Database`, `Connection`, `Result`, `ResultSummary`, `ResultGraph`, `RelateError`, `ResultNotSingleError`, `float`, `CypherFloat`, `CypherDate`, `CypherTime`, `CypherLocalTime`, `CypherDateTime`, `CypherLocalDateTime`, `CypherDuration`, `CypherPoint`, `CypherVector`.

### Browser (`@relate/relate-wasm@1.5.0`) — **CRITICAL: Cannot open `.rl` files directly**

Verified in `relate.d.ts`, `relate.js`, and `relatedb.ai/docs/reference/api/wasm.md`:
- `@relate/relate-wasm@1.5.0` **does NOT support opening `.rl` files** (neither via `fetch()` URL nor `Uint8Array` bytes) and has **no Parquet codec** (JSON snapshot codec only).
- Supported stores are **strictly**:
  1. **In-memory**: `new RelateDb(read_only?, preview?)` — works on main thread or worker.
  2. **Durable OPFS**: `await RelateDb.open("opfs://<name>", read_only?, preview?)` — **`<name>` must be 1–64 chars `[A-Za-z0-9_-]`**, and **MUST run inside a Dedicated Web Worker** (throws `storage error: OPFS needs a dedicated worker` on main/shared/service worker because it uses `FileSystemSyncAccessHandle` over `relate/<name>/catalog` + `slot-00..63`).
- To load a pre-built dataset from a URL into WASM, fetch JSON/Cypher data and hydrate via `execute()` / `executeScript()` (or serve `.rl` via `relate serve --database ./graph.rl --http <PORT>`):

```js
// Inside a Dedicated Module Worker (required for OPFS; optional for :memory:)
import init, { RelateDb } from "@relate/relate-wasm";
import { isWasmTrap } from "@relate/relate-wasm/trap.js";
// With Vite, pass the .wasm asset URL or serve relate.js + relate_bg.wasm + trap.js + snippets/ from public/
import wasmUrl from "@relate/relate-wasm/relate_bg.wasm?url";

await init({ module_or_path: wasmUrl });

// Durable OPFS store (dedicated worker only) — or `new RelateDb()` for :memory:
const db = await RelateDb.open("opfs://my_graph");

// Hydrate from a fetched JSON/Cypher payload (since .rl cannot be opened in WASM)
const payload = await fetch("/graph-seed.json").then((r) => r.json());
const env = JSON.parse(
  db.execute(
    "UNWIND $nodes AS n CREATE (:Event {id: n.id, title: n.title, embedding: n.embedding})",
    JSON.stringify({ nodes: payload.nodes }),
  ),
);
if (env.error) throw new Error(env.error); // engine errors return in envelope.error, never throw

// Always guard calls for fatal WASM traps (panic / stack overflow poisons the instance)
try {
  const res = JSON.parse(db.execute("MATCH (e:Event) RETURN count(e) AS n", null));
  // res: { columns, columnTypes, rows, stats, plan, notifications, elapsed_ms, ..., error }
} catch (err) {
  if (isWasmTrap(err)) {
    // Instance is poisoned — terminate and recreate the Web Worker
  }
  throw err;
}
```
- Key exports (`@relate/relate-wasm@1.5.0`):
  - `.`: `default` (`init`), `initSync`, `RelateDb` (`constructor(read_only?, preview?)`, `static open(uri, read_only?, preview?)`, `execute(query, params_json?)`, `executeScript(script, params_json?)`, `reset()`, `free()`, `[Symbol.dispose]()`), `renderResult(envelopes)`, `__start`.
  - `./trap.js`: `isWasmTrap(err)`.
  - `./opfs.js`: internal OPFS VFS helpers (`OPFS_SLOT_COUNT`, `prepareOpfs`, `slot*`).
  - Note: `1.5.0` has **no explicit transactions** (`BEGIN` is a syntax error; `begin`/`commit`/`rollback` & `classify` only exist on `main` post-1.5.0).

---

## 4. Read-Only MCP Server Command

Verified via `relate serve --help` and live JSON-RPC `initialize` + `tools/list` over stdio:

```bash
# Single .rl bundle (snapshot read-only; no writer lease; auth: none on stdio)
relate serve --database ./graph.rl --mcp stdio --read-only

# Directory store following a concurrent writer live (directory only; refused on .rl/:memory:)
relate serve --database ./mydata --mcp stdio --read-only=live

# Optional guardrails for agents:
relate serve --database ./graph.rl --mcp stdio --read-only --safe --query-timeout-secs 30
```
- Tools exposed in `--read-only` mode (`relate-mcp v1.5.0`): `read_cypher` (`statement`, `parameters`, `timeout_seconds`) and `get_schema` (`sample_size`). Every write/DDL statement is rejected.
- `--read-only=live` is **attached-form only** (`--read-only live` is a usage error) and **refused for `.rl` and `:memory:`**.
- CLI `relate serve --load https://.../graph.rl --mcp stdio` can load a remote `.rl` over HTTPS into `:memory:` (read-only, no lock).

---

## 5. Important Limits & Gotchas (`SKILL.md` + `docs/limitations.md`)

- **Whole graph in RAM:** No disk paging or spill-to-disk; the full working set must fit in memory (optional guard: `--logical-graph-size-limit`).
- **Single-process / single-writer:** One writer process per store. For `.rl` bundles, a `--read-only` reader **cannot** open it concurrently while a writer holds it (unlike a directory store, where `--read-only` / `--read-only=live` works beside a writer).
- **Fixed namespaces:** Only `neo4j` (user data), `system` (admin), and `system_ontologies` (only under `RELATE_PREVIEW=ontology`, non-queryable directly — use `CALL db.ontology.get()` on `neo4j`). No multi-db switching or composite graphs.
- **Strict parameters:** Every `$param` referenced must be supplied; missing parameters fail with `ParameterMissing` (never bind `null`).
- **No `CALL db.checkpoint()` on `neo4j`:** Calling `CALL db.checkpoint()` fails with `ProcedureNotFound` in query mode; use `.checkpoint` in REPL/script or `db.checkpoint()` in Node.js (closing a `.rl` store checkpoints automatically).
- **Piped CLI output & agent mode:** Piped stdout defaults to `toon` under an agent harness (capped at **100 rows**; pass `--max-rows 0` to disable cap, `--mode envelope` or `--mode jsonl` for strict JSON). A capped result still exits `0` (check `rowCap`).
- **WASM-specific limits (`1.5.0`):**
  - No `.rl` loading, no Parquet codec, no `LOAD CSV` from files, no explicit transactions (`BEGIN` fails), no statement timeout (terminate Web Worker to abort).
  - `execute()` returns a JSON string — `JSON.parse()` loses precision on int64 beyond `±(2^53 - 1)` (whereas Node.js `@relate/relate` returns lossless `bigint` automatically).
  - One OPFS handle per `opfs://<name>` across the origin (even read-only); a second open rejects with `storage locked: opfs://<name>`.
- **Traversal & safety caps:** Default explicit hop bound `*1..N` is **500** (`--max-traversal-depth`, max 2000; unbounded `*` uses stack-safe GPM walk). Query text max **4 MiB**, value nesting max **500**, per-expression allocation cap **256 MiB**, process-wide concurrent in-flight statements **256** (snapshot-pin table).
- **Bolt network exposure:** `relate serve --bolt PORT` ignores Bolt auth in v1 and has no TLS — keep bound to `127.0.0.1` unless behind an authenticating TLS proxy.

---

## 6. Empirical J0 Spikes Verification (`scripts/spikes_j0.ts` — U1–U7)

Executed via `npx tsx scripts/spikes_j0.ts` against `/Users/nico/.local/bin/relate` (`v1.5.0`), `@relate/relate@1.5.0`, and `@relate/relate-wasm@1.5.0` on `darwin/arm64`:

| Spike | Verification | Empirical Result |
|---|---|---|
| **U1** | 384-dim cosine `VECTOR INDEX` + `FULLTEXT INDEX` + `SEARCH` in Node (`.rl`) & CLI | **PASS** — `CREATE VECTOR INDEX ... OPTIONS {indexConfig: {\`vector.dimensions\`: 384, \`vector.similarity_function\`: 'cosine'}}` and `SEARCH e IN (VECTOR/FULLTEXT INDEX ...)` work identically via `@relate/relate` and `relate query --read-only --mode envelope`. |
| **U2** | Portable WRRF (`k = 60`) via two `CALL () { MATCH ... SEARCH ... }` subqueries | **PASS** — returns exact WRRF scores (`0.6/61 + 0.4/61 = 0.016393`); native `COMBINE (... USING WRRF)` is confirmed blocked without preview flag. |
| **U3** | WASM (`:memory:`) `VECTOR INDEX`, `FULLTEXT INDEX`, `SEARCH`, and Portable WRRF | **PASS** — identical top result and WRRF score (`0.016393`) to Node `.rl`. |
| **U4** | Path predicate performance on 5,000 dense edges (20 entities, avg degree 500) | **PASS (with frontier-pruned Cypher 25)** — naive `[:CONTACT*1..N]` explodes on dense graphs (`deg^N` paths before `WHERE`); frontier-pruned hop-by-hop Cypher (`WITH e, min(r.t_ms)` + per-hop `r.t_ms >= t_prev` and `reset_ms` checks) executes in **~127 ms (Node)** and **~332 ms (WASM)** with exact row-by-row parity. |
| **U5** | `DATETIME` creation (`datetime('2000-01-01T00:00:01Z')`) and `<=` / `<` in WASM | **PASS** — native `DATETIME` comparisons and `toString()` work identically in WASM and Node. |
| **U6** | COOP/COEP header requirement for `@relate/relate-wasm@1.5.0` | **PASS** — `relate.js` does **not** use `SharedArrayBuffer` or `Atomics`; COOP/COEP headers are **not required** for `:memory:` browser deployment. |
| **U7** | Concurrent multi-MCP `--read-only` instances (2 `.rl` files + 2 readers on same `.rl`) | **PASS** — all 3 concurrent stdio servers expose `read_cypher` + `get_schema`, serve reads concurrently, and reject `CREATE` mutations. |

### Additional Empirical SDK Findings (v1.5.0)
- **No `Database.close()` in `@relate/relate@1.5.0`:** `Database` only exposes `static open(uri, options?)`, `connect(namespace?)`, and `checkpoint()`. A writable `Database` holds the `.rl` writer lock until process exit. When writing a `.rl` bundle before opening it read-only or spawning `relate serve --read-only`, call `db.checkpoint()` in an isolated writer process (or query on the same connection).
- **Row shape parity across Node, WASM, and CLI `--mode envelope`:** All three return `rows` as `Array<Record<string, unknown>>` (objects keyed by column alias), not positional arrays.

