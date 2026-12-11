# Read-only MCP: interrogate the surgery cartridges with an agent

Each compiled surgery is a standalone Relate v1.5.0 graph (`cartridges/<id>/scene.rl`). `.mcp.json` exposes three of them to any MCP client (Claude Code, Claude Desktop, Cursor…) as **read-only** stdio servers:

| Server | Cartridge | Command |
|---|---|---|
| `or-038` | MM-OR surgery 038 (47 min) | `relate serve --database cartridges/038/scene.rl --mcp stdio --read-only --query-timeout-secs 30` |
| `or-007` | MM-OR surgery 007 (62 min) | same, `cartridges/007/scene.rl` |
| `or-008` | MM-OR surgery 008 (61 min) | same, `cartridges/008/scene.rl` |

- `--read-only` opens the `.rl` snapshot without a writer lock, so several agents (and the three servers) can read at once. Every write or DDL is rejected.
- Tools exposed (`relate-mcp v1.5.0`): `get_schema(sample_size)` and `read_cypher(statement, parameters, timeout_seconds)`.
- No API key, no network: the graph is a local file. Requires the `relate` v1.5.0 CLI on your `PATH`.

## Setup (1 minute)

```bash
relate --version                        # v1.5.0
npm run mcp:check --workspace=@v2r/web  # handshake every configured server: tools/list, get_schema,
                                        # read_cypher with queries/q0_breaches.cypher then queries/q1_propagation.cypher
                                        # (from the first breach Q0 finds), and a CREATE that must be rejected
```

**Claude Code** (from the repo root, so the relative cartridge paths resolve):

```bash
claude                                  # picks up .mcp.json, asks once to enable or-038 / or-007 / or-008
claude mcp list                         # the three servers should show as connected
```

Without the project file, the same server by hand:

```bash
claude mcp add --scope project or-038 -- relate serve --database cartridges/038/scene.rl --mcp stdio --read-only --query-timeout-secs 30
```

**Cursor**: Cursor reads `.cursor/mcp.json` with the same `mcpServers` format, and starts servers from the workspace root:

```bash
mkdir -p .cursor && cp .mcp.json .cursor/mcp.json   # then Settings → MCP: enable or-038 / or-007 / or-008
```

No compiled cartridge yet? Build the synthetic one and point a server at it:

```bash
npm run seed --workspace=@v2r/web
npm run cartridge:rl --workspace=@v2r/web -- public/cartridges/toy-or/scene.seed.json /tmp/toy-or.rl
relate serve --database /tmp/toy-or.rl --mcp stdio --read-only
```

## Graph cheat-sheet (give this to the agent if it does not call `get_schema` first)

- `(:Entity:Actor|Equipment|Instrument {id, role, sterile_field, sterile_from_ms, reset_ms})`. Sterile at `t` ⇔ `sterile_from_ms IS NOT NULL AND sterile_from_ms <= t`. `reset_ms` = re-glove, re-gown, swap, sterilize, drape times.
- `(:Event {id, type, t_ms, camera, description, confidence, source})`, `t_ms` = milliseconds from the start of the video. `camera` is `A` (overhead table & robot), `B` (instrument table & room) or `AB`.
- `(:Entity)-[:CONTACT {t_ms, event_id, camera, confidence}]->(:Entity)`: physical contact, traverse it **undirected**.
- `(:Event)-[:INVOLVES {role}]->(:Entity)`, `(:Event)-[:NEXT]->(:Event)` (timeline only, never causal), `(:Event)-[:OBSERVED_IN]->(:Window {caption})`.
- Causality rule: contamination only flows forward in time (`t1 <= t2`) and stops at a reset strictly between two contacts.
- Always start statements with `CYPHER 25`. Never `CYPHER 5`, never `COMBINE … USING WRRF`.

## Four investigation prompts (copy-paste)

Each prompt is followed by the reference Cypher the agent should end up sending through `read_cypher`. They are checked read-only on a real `.rl` by `packages/web/test/mcpPrompts.test.ts` (part of `make check`, on `fixtures/toy-or/scene.rl` against `fixtures/toy-or/expected.json`). To run them on a compiled surgery:

```bash
npm run mcp:prompts --workspace=@v2r/web -- cartridges/038/scene.rl   # prints every result + total ms
```

### 1. Root cause of the first sterility breach (`or-038`)

> Using only the `or-038` MCP server: call `get_schema`, then find the earliest CONTACT where a non-sterile entity touches an entity that is sterile at that moment (sterile ⇔ `sterile_from_ms IS NOT NULL AND sterile_from_ms <= c.t_ms`). Give the timestamp as MM:SS, both entities, the camera and the event description. Then list everything that entity touched in the next 2 minutes, strictly in time order, and say for each contact whether a reset (`reset_ms`) happened in between. Quote the Cypher you ran. Do not guess anything that is not in a query result.

Reference: `queries/q0_breaches.cypher` with `{"cut": []}`, then, with `$entity` = the first row's `sterile_entity` and `$t` = its `t_ms`:

```cypher
CYPHER 25
MATCH (x:Entity {id: $entity})-[c:CONTACT]-(y:Entity)
WHERE c.t_ms >= $t AND c.t_ms <= $t + 120000 AND y.id <> x.id
OPTIONAL MATCH (e:Event {id: c.event_id})
RETURN c.t_ms AS t_ms, c.event_id AS event_id, y.id AS other, c.camera AS camera, e.description AS description,
       any(rt IN x.reset_ms WHERE $t < rt AND rt < c.t_ms) AS reset_in_between
ORDER BY t_ms ASC, event_id ASC
```

### 2. Full contamination chain with witnesses (`or-038`)

> On `or-038`, starting from every breach origin, expand contamination hop by hop (max 6 hops): from an entity contaminated at `t`, follow undirected CONTACT edges with `r.t_ms >= t`, only into entities sterile at `r.t_ms`, and skip the hop if the carrier has a `reset_ms` value strictly between `t` and `r.t_ms`. Run one `read_cypher` per hop (keep the earliest arrival per entity) rather than one variable-length pattern. Report, for each contaminated entity, its first contamination time (MM:SS) and the witness chain of event ids with their descriptions, as a numbered timeline a nurse could follow.

Reference: `queries/q1_propagation.cypher` once per breach origin, with `{"src": <sterile_entity>, "t0": <t_ms>, "cut": [], "virtual_resets": []}` (it already expands hop by hop with a per-level dedupe, depth 6). On a 1-hour cartridge one run takes seconds natively, so stay under the server's `--query-timeout-secs 30` by running it per breach, not for all breaches at once.

### 3. Protocol breaches that should have triggered an intervention (`or-038`)

> On `or-038`: for every entity contaminated by a breach, find later contacts with a critical target (`patient_site`, `surgeon_main`, `surgeon_assist`, `mako_robot`) where NO reset of the contaminated entity happened in between. For each one give MM:SS, camera, the description, and the latest moment a re-glove or instrument swap would have prevented it. End with a 3-line incident summary. Read-only: never try to modify the graph.

Reference: `queries/q3_protocol_breach.cypher` for each contaminated entity from prompt 2, with `{"entity": <entity>, "t_contaminated": <contaminated_at_ms>, "cut": [], "virtual_resets": [], "critical_targets": ["patient_site", "surgeon_main", "surgeon_assist", "mako_robot"]}`.

### 4. Compare three surgeries (`or-038`, `or-007`, `or-008`)

> Query the three servers `or-038`, `or-007` and `or-008` with the same statements and build one comparison table: duration, number of PHASE events, number of breach origins, time to first breach, number of contacts between the circulator and sterile entities, number of resets (`REGLOVE`, `REGOWN`, `REPLACE`, `STERILIZE`, `DRAPE`), and the longest contamination chain. Then explain in 5 bullet points which surgery had the riskiest sterile-field discipline and why, citing event ids and MM:SS timestamps as evidence.

Reference, on each server: `queries/q5_signature.cypher` (no parameters), plus

```cypher
CYPHER 25
CALL () { MATCH (k:Cartridge) RETURN k.id AS cartridge_id, k.duration_ms AS duration_ms }
CALL () { MATCH (e:Event) WHERE e.type = 'PHASE' RETURN count(e) AS phases }
CALL () { MATCH (:Entity)-[c:CONTACT]->(:Entity) RETURN count(c) AS contacts }
RETURN cartridge_id, duration_ms, phases, contacts
```

## What the handshake test checks

`packages/web/test/mcp.test.ts` (part of `make check`):

1. `.mcp.json` declares exactly `or-038`, `or-007`, `or-008`, each `relate serve --database cartridges/<id>/scene.rl --mcp stdio --read-only` (never `--read-only=live`, which `.rl` refuses).
2. A toy-or `.rl` is written by the Node SDK in a short-lived child process (ADR-002) and reopened read-only.
3. The stdio client (`initialize` → `notifications/initialized` → `tools/list` → `get_schema` → `read_cypher` → a `CREATE` that must fail) is exercised offline against a protocol stand-in.
4. Several `read_cypher` calls per session (canonical Q0 then Q1) are exercised against the stand-in; `npm run mcp:check` runs exactly those against every built `cartridges/<id>/scene.rl`.
5. When the `relate` CLI is installed (`RELATE_BIN`, `PATH` or `~/.local/bin/relate`), three real servers run concurrently on that `.rl` with the exact `.mcp.json` flags and must expose `read_cypher` + `get_schema`, answer the read, and reject the write. Without the CLI this step is reported as skipped, never faked.
6. `test/mcpPrompts.test.ts`: the reference statements of the four prompts run read-only through the Node SDK (the engine `relate serve` embeds) on `fixtures/toy-or/scene.rl` and must give the answers in `fixtures/toy-or/expected.json`; the statements quoted above must match `scripts/mcpPrompts.ts` byte for byte.

**Verification status:** verified offline against all three committed surgery cartridges (`cartridges/038/scene.rl`, `cartridges/007/scene.rl`, `cartridges/008/scene.rl`) via `npm run mcp:check --workspace=@v2r/web` on `Relate v1.5.0` — all three servers expose `[read_cypher, get_schema]`, execute `Q0`/`Q1` read-only, and reject `CREATE` mutations (`writeRejected=true`).
