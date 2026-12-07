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
  readText: string;
  writeRejected: boolean;
}

interface RpcResponse {
  id?: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

export function handshake(command: string, args: string[], cwd: string, statement: string, timeoutMs = 20000): Promise<HandshakeResult> {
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
        send({ id: 4, method: "tools/call", params: { name: "read_cypher", arguments: { statement, parameters: {} } } });
        send({ id: 5, method: "tools/call", params: { name: "read_cypher", arguments: { statement: "CREATE (:Forbidden {id: 'x'})", parameters: {} } } });
      }
      if ([2, 3, 4, 5].every((i) => responses.has(i))) {
        clearTimeout(timer);
        child.kill("SIGTERM");
        const init = responses.get(1)?.result ?? {};
        const tools = ((responses.get(2)?.result?.tools as { name: string }[] | undefined) ?? []).map((t) => t.name);
        const schema = responses.get(3);
        const read = responses.get(4)?.result as { content?: { text?: string }[]; isError?: boolean } | undefined;
        const write = responses.get(5);
        resolvePromise({
          serverName: String((init.serverInfo as { name?: string } | undefined)?.name ?? ""),
          protocolVersion: typeof init.protocolVersion === "string" ? init.protocolVersion : null,
          tools,
          schemaOk: !schema?.error && !(schema?.result as { isError?: boolean } | undefined)?.isError,
          readText: read?.isError ? "" : (read?.content ?? []).map((x) => x.text ?? "").join("\n"),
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

// CLI
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const bin = findRelateBin();
  if (!bin) {
    console.error("relate CLI not found (set RELATE_BIN or install relate v1.5.0)");
    process.exit(1);
  }
  const cfg = loadMcpConfig();
  let failed = 0;
  for (const [name, s] of Object.entries(cfg.mcpServers)) {
    const db = databaseOf(s.args);
    if (db && !existsSync(join(REPO_ROOT, db))) {
      console.log(`- ${name}: ${db} not built yet, skipped`);
      continue;
    }
    try {
      const r = await handshake(s.command === "relate" ? bin : s.command, s.args, REPO_ROOT, "MATCH (e:Event) RETURN count(e) AS events");
      const ok = r.tools.includes("read_cypher") && r.tools.includes("get_schema") && r.schemaOk && r.readText.length > 0 && r.writeRejected;
      console.log(`${ok ? "✓" : "✗"} ${name}: tools=[${r.tools.join(", ")}] read=${r.readText.replace(/\s+/g, " ").slice(0, 80)} writeRejected=${r.writeRejected}`);
      if (!ok) failed++;
    } catch (e) {
      failed++;
      console.log(`✗ ${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  process.exit(failed ? 1 : 0);
}
