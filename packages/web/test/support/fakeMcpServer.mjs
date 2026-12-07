/* global process */
// Minimal stdio JSON-RPC stand-in for `relate serve --mcp stdio --read-only`,
// used ONLY to test the handshake client offline. Real-server coverage is the
// `relate` test below, which runs whenever the relate CLI is installed.
import { createInterface } from "node:readline";
const rl = createInterface({ input: process.stdin });
const out = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
rl.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.method === "initialize") out({ id: msg.id, result: { protocolVersion: msg.params.protocolVersion, serverInfo: { name: "fake-relate-mcp" }, capabilities: { tools: {} } } });
  else if (msg.method === "tools/list") out({ id: msg.id, result: { tools: [{ name: "read_cypher" }, { name: "get_schema" }] } });
  else if (msg.method === "tools/call" && msg.params.name === "get_schema") out({ id: msg.id, result: { content: [{ type: "text", text: "{\"labels\":[\"Event\"]}" }] } });
  else if (msg.method === "tools/call" && /^\s*CREATE/i.test(msg.params.arguments.statement)) out({ id: msg.id, result: { isError: true, content: [{ type: "text", text: "read-only" }] } });
  else if (msg.method === "tools/call") out({ id: msg.id, result: { content: [{ type: "text", text: "[{\"events\":16}]" }] } });
});
