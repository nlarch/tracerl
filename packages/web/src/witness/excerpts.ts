/**
 * Short excerpts of the canonical queries shown in the console. Each line is
 * checked against the canonical file by test/witnessExcerpts.test.ts: text
 * around "…" must appear verbatim (whitespace-normalised). Lines starting
 * with "⋮" are commentary, not Cypher.
 */
import type { QueryId } from "../queries/cypher";

export interface ExcerptLine {
  t: string;
  /** Plain-English note shown under a highlighted line. */
  note?: string;
}

export type ConsoleQuery = Extract<QueryId, "q4" | "q1" | "q3" | "q2">;

export const EXCERPTS: Record<ConsoleQuery, { file: string; tab: string; lines: ExcerptLine[] }> = {
  q4: {
    file: "queries/q4_whatif.cypher",
    tab: "Q4 What-if",
    lines: [
      { t: "CYPHER 25" },
      { t: "MATCH (a:Entity)-[c:CONTACT]->(b:Entity)" },
      { t: "WHERE NOT c.event_id IN $cut" },
      { t: "⋮ breach: non-sterile to sterile contact" },
      { t: "OPTIONAL MATCH (src)-[r1:CONTACT]-(e1:Entity)" },
      { t: "  AND r1.t_ms >= t0", note: "time only moves forward: t1 ≤ t2" },
      { t: "  AND NOT r1.event_id IN $cut" },
      { t: "  AND none(rt IN (src.reset_ms + …)" },
      {
        t: "       WHERE t0 < rt AND rt < r1.t_ms)",
        note: "temporal negation: no reset in between",
      },
      { t: "⋮ ×6 hops, one frontier per epoch" },
      { t: "RETURN entity, epoch, t_contaminated," },
      { t: "       … AS protocol_breach" },
    ],
  },
  q1: {
    file: "queries/q1_propagation.cypher",
    tab: "Q1 Spread",
    lines: [
      { t: "CYPHER 25" },
      { t: "MATCH (src:Entity {id: $src})" },
      { t: "OPTIONAL MATCH (src)-[r1:CONTACT]-(e1:Entity)" },
      { t: "WHERE e1.id <> src.id" },
      { t: "  AND r1.t_ms >= $t0", note: "time only moves forward: t1 ≤ t2" },
      { t: "  AND NOT r1.event_id IN $cut" },
      { t: "  AND none(rt IN src_resets" },
      { t: "       WHERE $t0 < rt AND rt < r1.t_ms)", note: "a reset breaks the chain" },
      { t: "⋮ repeated over 6 hops" },
      { t: "RETURN hit.entity AS entity," },
      { t: "       collect(hit.t)[0] AS contaminated_at_ms," },
      { t: "       collect(hit.chain)[0] AS witness_chain" },
    ],
  },
  q3: {
    file: "queries/q3_protocol_breach.cypher",
    tab: "Q3 Protocol",
    lines: [
      { t: "CYPHER 25" },
      { t: "MATCH (x:Entity {id: $entity})" },
      { t: "      -[u:CONTACT]-(target:Entity)" },
      { t: "WHERE target.id IN $critical_targets" },
      { t: "  AND u.t_ms > $t_contaminated", note: "only contacts after contamination" },
      { t: "  AND NOT u.event_id IN $cut" },
      { t: "  AND none(rt IN (x.reset_ms + …)" },
      {
        t: "       WHERE $t_contaminated < rt AND rt < u.t_ms)",
        note: "temporal negation: no re-glove in between",
      },
      { t: "RETURN x.id AS entity," },
      { t: "       target.id AS critical_target," },
    ],
  },
  q2: {
    file: "queries/q2_hybrid.cypher",
    tab: "Q2 Hybrid",
    lines: [
      { t: "CYPHER 25" },
      { t: "CALL () {" },
      { t: "  MATCH (e:Event)" },
      { t: "  SEARCH e IN (VECTOR INDEX event_vec" },
      { t: "               FOR $qvec LIMIT 10)" },
      { t: "  SCORE AS vscore RETURN collect(e) AS vnodes }" },
      { t: "CALL () {" },
      { t: "  MATCH (e:Event)" },
      { t: "  SEARCH e IN (FULLTEXT INDEX event_ft" },
      { t: "               FOR $qtext LIMIT 10)" },
      { t: "  SCORE AS fscore RETURN collect(e) AS fnodes }" },
      { t: "… | 0.6 / (60.0 + i + 1)] …", note: "weighted reciprocal rank fusion, k = 60" },
    ],
  },
};

export const CONSOLE_ORDER: ConsoleQuery[] = ["q4", "q1", "q3", "q2"];

/** Fragments of a line that must appear verbatim in the canonical file. */
export function excerptFragments(line: string): string[] {
  if (line.trim().startsWith("⋮")) return [];
  return line
    .split("…")
    .map((f) => f.replace(/\s+/g, " ").trim())
    .filter((f) => f.length > 1);
}
