/**
 * T2.6 — read-only MCP config + stdio handshake.
 *  - .mcp.json contract (always).
 *  - .rl cartridge written by the Node SDK in a child process, reopened read-only (always).
 *  - Handshake client vs a protocol stand-in (always, offline).
 *  - Real `relate serve --mcp stdio --read-only` handshake on the toy-or .rl, 3 concurrent
 *    servers (runs whenever the relate v1.5.0 CLI is installed: RELATE_BIN, PATH or ~/.local/bin).
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalQuery, databaseOf, findRelateBin, firstBreach, handshake, loadMcpConfig } from "../scripts/mcpHandshake";
import { graphToWebSeed, mockPresets } from "../scripts/coreAdapter";
import { readFileSync } from "node:fs";

const webRoot = resolve(import.meta.dirname, "..");
const repoRoot = resolve(webRoot, "../..");
const tsx = resolve(repoRoot, "node_modules/.bin/tsx");

describe(".mcp.json", () => {
  const cfg = loadMcpConfig();
  it("declares exactly or-038, or-007, or-008", () => {
    expect(Object.keys(cfg.mcpServers).sort()).toEqual(["or-007", "or-008", "or-038"]);
  });
  for (const [name, s] of Object.entries(loadMcpConfig().mcpServers)) {
    it(`${name} is a read-only stdio relate server on its own .rl`, () => {
      expect(s.command).toBe("relate");
      expect(s.args[0]).toBe("serve");
      expect(s.args.join(" ")).toContain("--mcp stdio");
      expect(s.args).toContain("--read-only"); // snapshot mode; --read-only=live is refused on .rl
      expect(s.args.some((a) => a.startsWith("--read-only="))).toBe(false);
      expect(databaseOf(s.args)).toBe(`cartridges/${name.replace("or-", "")}/scene.rl`);
    });
  }
});

describe("toy-or .rl cartridge (Node SDK, ADR-002 child-process writer)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "v2r-mcp-"));
  const graph: unknown = JSON.parse(readFileSync(resolve(repoRoot, "fixtures/toy-or/graph.json"), "utf8"));
  const seed = graphToWebSeed(graph, await mockPresets([{ id: "p", label: "p", query_text: "breach" }]), { synthetic: true });
  const seedPath = join(dir, "seed.json");
  const rlPath = join(dir, "scene.rl");
  writeFileSync(seedPath, JSON.stringify(seed));

  it("is written by a short-lived writer and reopened read-only", () => {
    execFileSync(tsx, [resolve(webRoot, "scripts/buildRl.ts"), seedPath, rlPath], { cwd: webRoot, stdio: "pipe" });
    const r = spawnSync(
      process.execPath,
      ["-e", `const {Database}=require("@relate/relate");const c=Database.open(${JSON.stringify(rlPath)},{readOnly:true}).connect();process.stdout.write(JSON.stringify(c.query("MATCH (e:Event) RETURN count(e) AS n").rows))`],
      { cwd: webRoot, encoding: "utf8" },
    );
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual([{ n: seed.events.length }]);
  });

  it("handshake client speaks the MCP stdio protocol (offline stand-in)", async () => {
    const res = await handshake(process.execPath, [resolve(webRoot, "test/support/fakeMcpServer.mjs")], webRoot, "MATCH (e:Event) RETURN count(e) AS events");
    expect(res.tools).toEqual(["read_cypher", "get_schema"]);
    expect(res.schemaOk).toBe(true);
    expect(res.readText).toContain("16");
    expect(res.writeRejected).toBe(true);
  });

  it("handshake runs several reads (canonical Q0 + Q1) and parses the first breach", async () => {
    const res = await handshake(process.execPath, [resolve(webRoot, "test/support/fakeMcpServer.mjs")], webRoot, [
      { statement: canonicalQuery("q0_breaches.cypher"), parameters: { cut: [] } },
      { statement: canonicalQuery("q1_propagation.cypher"), parameters: { src: "mayo_stand", t0: 0, cut: [], virtual_resets: [] } },
    ]);
    expect(res.readTexts).toHaveLength(2);
    expect(res.readErrors).toEqual([null, null]);
    expect(res.writeRejected).toBe(true);
    expect(firstBreach('[{"event_id":"ev06","t_ms":20000,"non_sterile_entity":"circulator","sterile_entity":"mayo_stand"}]')).toEqual({ src: "mayo_stand", t0: 20000 });
    expect(firstBreach("not json")).toBeNull();
  });

  const bin = findRelateBin();
  it.skipIf(!bin)("real relate serve: 3 concurrent read-only stdio servers expose read_cypher + get_schema and reject writes", async () => {
    // The first test of this block builds the .rl; make sure it exists if run alone.
    execFileSync(tsx, [resolve(webRoot, "scripts/buildRl.ts"), seedPath, rlPath], { cwd: webRoot, stdio: "pipe" });
    const cfg = loadMcpConfig();
    const runs = Object.values(cfg.mcpServers).map((s) => {
      const args = [...s.args];
      args[args.indexOf("--database") + 1] = rlPath; // same flags as .mcp.json, toy-or cartridge
      return handshake(bin ?? "relate", args, repoRoot, "MATCH (e:Event) RETURN count(e) AS events");
    });
    for (const r of await Promise.all(runs)) {
      expect(r.tools).toEqual(expect.arrayContaining(["read_cypher", "get_schema"]));
      expect(r.schemaOk).toBe(true);
      expect(r.readText).toContain(String(seed.events.length));
      expect(r.writeRejected).toBe(true);
    }
  }, 60000);
  if (!bin) console.warn("[mcp] relate CLI not installed here: real-server handshake skipped (run `npm run mcp:check --workspace=@v2r/web` on a machine with relate v1.5.0)");
});
