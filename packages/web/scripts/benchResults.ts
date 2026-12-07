/**
 * Reads bench/results (feat/backend-core, bench/ harness) VERBATIM for the web
 * Benchmark tab: the Markdown table of `summary.md` (formatSummaryMarkdown) and,
 * failing that, the `metrics` array of a results JSON. Nothing is computed or typed here.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { BenchFile } from "../src/domain/schema";

const cells = (l: string): string[] =>
  l
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

export function parseMarkdownTable(md: string, source: string): BenchFile["tables"][number] | null {
  const lines = md.split("\n").filter((l) => l.trim().startsWith("|"));
  const [head, sep, ...body] = lines;
  if (!head || !sep || !/^[\s|:-]+$/.test(sep) || body.length === 0) return null;
  return { source, columns: cells(head), rows: body.map(cells) };
}

export function readBenchResults(dir: string): BenchFile | null {
  if (!existsSync(dir)) return null;
  const tables: BenchFile["tables"] = [];
  const summary = join(dir, "summary.md");
  if (existsSync(summary)) {
    const t = parseMarkdownTable(readFileSync(summary, "utf8"), `bench/results/${basename(summary)}`);
    if (t) tables.push(t);
  }
  if (tables.length === 0) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
      try {
        const j = JSON.parse(readFileSync(join(dir, f), "utf8")) as { metrics?: unknown };
        const ms = Array.isArray(j.metrics) ? (j.metrics as Record<string, unknown>[]) : [];
        const first = ms[0];
        if (!first) continue;
        const columns = Object.keys(first);
        tables.push({ source: `bench/results/${f}`, columns, rows: ms.map((m) => columns.map((c) => String(m[c] ?? ""))) });
        break;
      } catch {
        // not a results file
      }
    }
  }
  return tables.length > 0 ? BenchFile.parse({ tables }) : null;
}
