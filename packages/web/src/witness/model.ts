/**
 * Pure view model for the Witness landing page. Every number it returns is
 * derived from the hydrated seed and the WASM analysis (never hard-coded).
 */
import type { Analysis } from "../domain/analysis";
import { RESET_TYPES, type SeedContact, type SeedEntity, type SeedPayload } from "../domain/schema";

export interface PlanEdge {
  from: string;
  to: string;
  hop: number;
  t_ms: number;
}

export interface IncidentView {
  event_id: string;
  t_ms: number;
  source: string;
  target: string;
  /** VLM caption of the breach event, null for a virtual (what-if) breach. */
  caption: string | null;
  camera: string | null;
  confidence: number | null;
  /** Entities reached after the breach, excluding its sterile root. */
  downstream: { entity: string; t_ms: number; hop: number; via: string }[];
  hops: number;
  criticalTargets: string[];
  edges: PlanEdge[];
  /** First later contact with the breached entity, if any (null = untouched until the end). */
  nextTouch: { t_ms: number; other: string } | null;
}

/** Undirected key for a contact pair. */
export const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function contactPairs(contacts: SeedContact[]): [string, string][] {
  const seen = new Map<string, [string, string]>();
  for (const c of contacts) {
    if (c.from === c.to) continue;
    const k = pairKey(c.from, c.to);
    if (!seen.has(k)) seen.set(k, c.from < c.to ? [c.from, c.to] : [c.to, c.from]);
  }
  return [...seen.values()];
}

export function resetTimes(seed: SeedPayload): number[] {
  return seed.events.filter((e) => RESET_TYPES.includes(e.type)).map((e) => e.t_ms);
}

export function isSterile(e: SeedEntity | undefined): boolean {
  return e !== undefined && e.sterile_from_ms !== null;
}

export function deriveIncident(
  seed: SeedPayload,
  view: Analysis,
  breachId: string,
): IncidentView | null {
  const breach = view.breaches.find((b) => b.event_id === breachId);
  if (!breach) return null;
  const byEvent = new Map<string, SeedContact[]>();
  for (const c of seed.contacts) {
    const list = byEvent.get(c.event_id) ?? [];
    list.push(c);
    byEvent.set(c.event_id, list);
  }
  const downstream = view.contaminated
    .filter((c) => c.witness_chain[0] === breachId && c.witness_chain.length > 1)
    .map((c) => {
      const last = c.witness_chain.at(-1) ?? "";
      const contact = (byEvent.get(last) ?? []).find(
        (k) => k.from === c.entity || k.to === c.entity,
      );
      const via = contact ? (contact.from === c.entity ? contact.to : contact.from) : breach.target;
      return { entity: c.entity, t_ms: c.contaminated_at_ms, hop: c.witness_chain.length - 1, via };
    })
    .sort((a, b) => a.t_ms - b.t_ms || a.entity.localeCompare(b.entity));
  const reached = new Set([breach.target, ...downstream.map((d) => d.entity)]);
  const criticalTargets = [
    ...new Set(
      view.protocol.filter((p) => reached.has(p.contaminated)).map((p) => p.critical_target),
    ),
  ].sort();
  const ev = seed.events.find((e) => e.id === breachId);
  const later = seed.contacts
    .filter(
      (c) =>
        c.t_ms > breach.t_ms &&
        c.event_id !== breachId &&
        (c.from === breach.target || c.to === breach.target),
    )
    .sort((a, b) => a.t_ms - b.t_ms)[0];
  return {
    event_id: breach.event_id,
    t_ms: breach.t_ms,
    source: breach.source,
    target: breach.target,
    caption: ev?.description ?? null,
    camera: ev?.camera ?? null,
    confidence: ev?.confidence ?? null,
    downstream,
    hops: Math.max(0, ...downstream.map((d) => d.hop)),
    criticalTargets,
    edges: downstream.map((d) => ({ from: d.via, to: d.entity, hop: d.hop, t_ms: d.t_ms })),
    nextTouch: later
      ? { t_ms: later.t_ms, other: later.from === breach.target ? later.to : later.from }
      : null,
  };
}

export interface BenchRow {
  runner: string;
  name: string;
  questions: number;
  accuracy: number;
  f1: number;
  hallucination: number;
  p50: number;
  p95: number;
  tokens: number;
  cost: string;
}

const RUNNER_NAMES: Record<string, string> = {
  video_llm: "Whole video to a VLM",
  frame_rag: "Frame RAG",
  relate_template: "TraceRL, Cypher 25",
};

/** Parses the verbatim bench/results/summary.md table (public/bench.json). */
export function parseBench(table: { columns: string[]; rows: string[][] }): BenchRow[] {
  const col = (re: RegExp): number => table.columns.findIndex((c) => re.test(c));
  const idx = {
    q: col(/questions/i),
    acc: col(/accuracy/i),
    f1: col(/f1/i),
    hal: col(/hallucination/i),
    p50: col(/p50/i),
    p95: col(/p95/i),
    tok: col(/tokens/i),
    cost: col(/cost/i),
  };
  if (Object.values(idx).some((i) => i < 0)) return [];
  const num = (r: string[], i: number): number => Number((r[i] ?? "").replace(/[^0-9.]/g, ""));
  return table.rows.map((r) => {
    const runner = r[0] ?? "";
    return {
      runner,
      name: RUNNER_NAMES[runner] ?? runner,
      questions: num(r, idx.q),
      accuracy: num(r, idx.acc),
      f1: num(r, idx.f1),
      hallucination: num(r, idx.hal),
      p50: num(r, idx.p50),
      p95: num(r, idx.p95),
      tokens: num(r, idx.tok),
      cost: r[idx.cost] ?? "",
    };
  });
}

/** Position on a log10 axis from 1 ms to 10 s, in percent. */
export function logPct(ms: number): number {
  return Math.min(100, Math.max(0, (Math.log10(Math.max(1, ms)) / 4) * 100));
}

/** One row per contaminated entity: hop count and the entity it came from. */
export function contaminationRows(
  seed: SeedPayload,
  a: {
    breaches: { event_id: string; source: string }[];
    contaminated: { entity: string; contaminated_at_ms: number; witness_chain: string[] }[];
  },
): { entity: string; t_ms: number; hop: number; via: string }[] {
  const byEvent = new Map<string, SeedContact[]>();
  for (const c of seed.contacts) byEvent.set(c.event_id, [...(byEvent.get(c.event_id) ?? []), c]);
  return a.contaminated
    .map((c) => {
      const hop = c.witness_chain.length - 1;
      let via = a.breaches.find((b) => b.event_id === c.witness_chain[0])?.source ?? "";
      if (hop > 0) {
        const k = (byEvent.get(c.witness_chain.at(-1) ?? "") ?? []).find(
          (x) => x.from === c.entity || x.to === c.entity,
        );
        if (k) via = k.from === c.entity ? k.to : k.from;
      }
      return { entity: c.entity, t_ms: c.contaminated_at_ms, hop, via };
    })
    .sort((x, y) => x.t_ms - y.t_ms || x.entity.localeCompare(y.entity));
}
