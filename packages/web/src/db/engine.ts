/**
 * Environment-agnostic wrapper around a Relate `RelateDb` handle: Zod-checked
 * wire envelopes, live wall-clock timing, trap detection. Used by the browser
 * client (wasmClient.ts) and by the Node tests.
 */
import { z } from "zod";
import type { SeedPayload } from "../domain/schema";
import { hydrationStatements } from "./hydrate";

export interface RelateHandle {
  execute(query: string, params_json?: string | null): string;
  free(): void;
}

const Envelope = z
  .object({
    columns: z.array(z.string()).default([]),
    rows: z.array(z.record(z.string(), z.unknown())).default([]),
    elapsed_ms: z.number().optional(),
    error: z.union([z.string(), z.record(z.string(), z.unknown())]).nullable().optional(),
  })
  .passthrough();

export interface QueryResult<Row = Record<string, unknown>> {
  columns: string[];
  rows: Row[];
  /** Wall-clock ms measured around execute() + JSON.parse in this runtime. */
  wallMs: number;
  /** Engine-reported elapsed_ms from the wire envelope, when present. */
  engineMs: number | null;
}

export class RelateQueryError extends Error {
  constructor(
    message: string,
    readonly query: string,
  ) {
    super(message);
    this.name = "RelateQueryError";
  }
}

export interface HydrationReport {
  wallMs: number;
  statements: { label: string; wallMs: number }[];
  nodes: number;
  edges: number;
}

const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

export class RelateEngine {
  constructor(private readonly db: RelateHandle) {}

  run<Row = Record<string, unknown>>(cypher: string, params?: Record<string, unknown> | null): QueryResult<Row> {
    const t0 = now();
    const raw = this.db.execute(cypher, params ? JSON.stringify(params) : null);
    const parsed = Envelope.parse(JSON.parse(raw));
    const wallMs = now() - t0;
    if (parsed.error) {
      const msg = typeof parsed.error === "string" ? parsed.error : JSON.stringify(parsed.error);
      throw new RelateQueryError(msg, cypher);
    }
    return {
      columns: parsed.columns,
      rows: parsed.rows as Row[],
      wallMs,
      engineMs: parsed.elapsed_ms ?? null,
    };
  }

  hydrate(seed: SeedPayload): HydrationReport {
    const t0 = now();
    const statements = hydrationStatements(seed).map((s) => {
      const r = this.run(s.cypher, s.params);
      return { label: s.label, wallMs: r.wallMs };
    });
    const counts = this.run<{ nodes: number; edges: number }>(
      "CALL () { MATCH (n) RETURN count(n) AS nodes } CALL () { MATCH ()-[r]->() RETURN count(r) AS edges } RETURN nodes, edges",
    ).rows[0];
    return { wallMs: now() - t0, statements, nodes: counts?.nodes ?? 0, edges: counts?.edges ?? 0 };
  }

  dispose(): void {
    this.db.free();
  }
}
