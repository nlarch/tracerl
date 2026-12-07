/**
 * Stdio MCP handshake against `relate serve --mcp stdio --read-only`
 * (protocol per RELATE_GROUND_TRUTH.md §4 / spike U7):
 * initialize → notifications/initialized → tools/list → get_schema →
 * read_cypher → a CREATE that must be rejected.
 *
 * CLI:  tsx scripts/mcpHandshake.ts            (every server in .mcp.json)
 *       RELATE_BIN=/path/to/relate tsx scripts/mcpHandshake.ts
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

export const McpConfig = z.object({
  mcpServers: z.record(
    z.string(),
    z.object({ command: z.string(), args: z.array(z.string()), env: z.record(z.string(), z.string()).optional() }),
  ),
});
export type McpConfig = z.infer<typeof McpConfig>;

export const REPO_ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

export function loadMcpConfig(path = join(REPO_ROOT, ".mcp.json")): McpConfig {
  return McpConfig.parse(JSON.parse(readFileSync(path, "utf8")));
}

/** $RELATE_BIN, then `relate` on PATH, then ~/.local/bin/relate (install location in RELATE_GROUND_TRUTH.md). */
export function findRelateBin(): string | null {
  const candidates = [process.env.RELATE_BIN, "relate", join(homedir(), ".local/bin/relate")].filter((x): x is string => !!x);
  for (const c of candidates) {
    if (c.includes("/") && !existsSync(c)) continue;
    const r = spawnSync(c, ["--version"], { encoding: "utf8" });
    if (r.status === 0) return c;
  }
  return null;
}

export interface HandshakeResult {
  serverName: string;
  protocolVersion: string | null;
  tools: string[];
  schemaOk: boolean;
  /** Text of the first read (back-compat). */
  readText: string;
  /** Text of every read, in order ("" when that read errored). */
  readTexts: string[];
  /** Error text per read (null when it succeeded). */
  readErrors: (string | null)[];
  writeRejected: boolean;
}

export interface ReadSpec {
  statement: string;
  parameters?: Record<string, unknown>;
}

interface RpcResponse {
  id?: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

export function handshake(
  command: string,
  args: string[],
  cwd: string,
  statement: string | ReadSpec[],
  timeoutMs = 20000,
): Promise<HandshakeResult> {
  const reads: ReadSpec[] = typeof statement === "string" ? [{ statement, parameters: {} }] : statement;
  const readIds = reads.map((_, i) => 4 + i);
  const writeId = 4 + reads.length;
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
    const responses = new Map<number, RpcResponse>();
    let buf = "";
    let stderr = "";
    let sentBatch = false;
    const send = (msg: Record<string, unknown>): void => {
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`MCP handshake timed out (${timeoutMs} ms). stderr: ${stderr.slice(0, 500)}`));
    }, timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.stderr.on("data", (c: Buffer) => (stderr += c.toString("utf8")));
    child.stdout.on("data", (c: Buffer) => {
      buf += c.toString("utf8");
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line) as RpcResponse;
          if (typeof msg.id === "number") responses.set(msg.id, msg);
        } catch {
          /* non-JSON log line */
        }
      }
      if (responses.has(1) && !sentBatch) {
        sentBatch = true;
        send({ method: "notifications/initialized" });
        send({ id: 2, method: "tools/list", params: {} });
        send({ id: 3, method: "tools/call", params: { name: "get_schema", arguments: { sample_size: 10 } } });
        reads.forEach((r, i) =>
          send({ id: readIds[i], method: "tools/call", params: { name: "read_cypher", arguments: { statement: r.statement, parameters: r.parameters ?? {} } } }),
        );
        send({ id: writeId, method: "tools/call", params: { name: "read_cypher", arguments: { statement: "CREATE (:Forbidden {id: 'x'})", parameters: {} } } });
      }
      if ([2, 3, ...readIds, writeId].every((i) => responses.has(i))) {
        clearTimeout(timer);
        child.kill("SIGTERM");
        const init = responses.get(1)?.result ?? {};
        const tools = ((responses.get(2)?.result?.tools as { name: string }[] | undefined) ?? []).map((t) => t.name);
        const schema = responses.get(3);
        const readOf = (id: number): { text: string; error: string | null } => {
          const r = responses.get(id);
          const res = r?.result as { content?: { text?: string }[]; isError?: boolean } | undefined;
          const text = (res?.content ?? []).map((x) => x.text ?? "").join("\n");
          if (r?.error) return { text: "", error: r.error.message };
          if (res?.isError) return { text: "", error: text || "isError" };
          return { text, error: null };
        };
        const outs = readIds.map(readOf);
        const write = responses.get(writeId);
        resolvePromise({
          serverName: String((init.serverInfo as { name?: string } | undefined)?.name ?? ""),
          protocolVersion: typeof init.protocolVersion === "string" ? init.protocolVersion : null,
          tools,
          schemaOk: !schema?.error && !(schema?.result as { isError?: boolean } | undefined)?.isError,
          readText: outs[0]?.text ?? "",
          readTexts: outs.map((o) => o.text),
          readErrors: outs.map((o) => o.error),
          writeRejected: Boolean(write?.error) || Boolean((write?.result as { isError?: boolean } | undefined)?.isError),
        });
      }
    });
    send({
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "v2r-web-handshake", version: "0.1.0" } },
    });
  });
}

/** `--database <path>` from a server entry. */
export function databaseOf(args: string[]): string | null {
  const i = args.indexOf("--database");
  return i >= 0 ? (args[i + 1] ?? null) : null;
}

/** Canonical backend queries read verbatim from queries/ (Q0 + Q1 are checked over MCP). */
export function canonicalQuery(name: string): string {
  return readFileSync(join(REPO_ROOT, "queries", name), "utf8");
}

/** First breach origin from a Q0 read_cypher text (JSON rows), for a real Q1 run. Null when the text is not JSON rows. */
export function firstBreach(text: string): { src: string; t0: number } | null {
  try {
    const parsed: unknown = JSON.parse(text);
    const rows = Array.isArray(parsed) ? parsed : (parsed as { rows?: unknown[] }).rows;
    const r = (rows ?? [])[0] as { sterile_entity?: unknown; t_ms?: unknown } | undefined;
    if (r && typeof r.sterile_entity === "string" && typeof r.t_ms === "number") return { src: r.sterile_entity, t0: r.t_ms };
  } catch {
    /* not JSON */
  }
  return null;
}

// CLI
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bin = findRelateBin();
  if (!bin) {
    console.error("relate CLI not found (set RELATE_BIN or install relate v1.5.0)");
    process.exit(1);
  }
  const cfg = loadMcpConfig();
  const params = JSON.parse(readFileSync(join(REPO_ROOT, "queries/params.json"), "utf8")) as { q1_propagation: Record<string, unknown> };
  let failed = 0;
  let ran = 0;
  for (const [name, s] of Object.entries(cfg.mcpServers)) {
    const db = databaseOf(s.args);
    if (db && !existsSync(join(REPO_ROOT, db))) {
      console.log(`- ${name}: ${db} not built yet, skipped`);
      continue;
    }
    ran++;
    const cmd = s.command === "relate" ? bin : s.command;
    try {
      // Pass 1: count + canonical Q0 + mutation rejection.
      const r = await handshake(cmd, s.args, REPO_ROOT, [
        { statement: "CYPHER 25 MATCH (e:Event) RETURN count(e) AS events" },
        { statement: canonicalQuery("q0_breaches.cypher"), parameters: { cut: [] } },
      ], 60_000);
      // Pass 2: canonical Q1 from the first breach found by Q0 (params.json defaults otherwise).
      const fb = firstBreach(r.readTexts[1] ?? "");
      const q1Params = { ...params.q1_propagation, ...(fb ? { src: fb.src, t0: fb.t0 } : {}), cut: [], virtual_resets: [] };
      const r1 = await handshake(cmd, s.args, REPO_ROOT, [{ statement: canonicalQuery("q1_propagation.cypher"), parameters: q1Params }], 60_000);
      const ok =
        r.tools.includes("read_cypher") && r.tools.includes("get_schema") && r.schemaOk && r.readErrors.every((e) => e === null) && r1.readErrors[0] === null && r.writeRejected;
      console.log(
        `${ok ? "✓" : "✗"} ${name}: tools=[${r.tools.join(", ")}] events=${r.readTexts[0]?.replace(/\s+/g, " ").slice(0, 60)} ` +
          `Q0=${r.readErrors[1] ?? r.readTexts[1]?.replace(/\s+/g, " ").slice(0, 80)} ` +
          `Q1(src=${String(q1Params.src)}, t0=${String(q1Params.t0)})=${r1.readErrors[0] ?? r1.readTexts[0]?.replace(/\s+/g, " ").slice(0, 80)} writeRejected=${r.writeRejected}`,
      );
      if (!ok) failed++;
    } catch (e) {
      failed++;
      console.log(`✗ ${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (ran === 0) console.log("No cartridge .rl built yet: nothing was handshaken (this is NOT a pass on real data).");
  process.exit(failed ? 1 : 0);
}
