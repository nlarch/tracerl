/**
 * Time-indexed view of one analysis, so the plan can be scrubbed: which
 * entity is contaminated at time t, which contacts and resets just happened,
 * which event the video model was describing. Pure, derived from the seed and
 * the WASM analysis only.
 */
import type { Analysis } from "../domain/analysis";
import type { Scenario } from "../domain/oracle";
import { RESET_TYPES, type SeedContact, type SeedEvent, type SeedPayload } from "../domain/schema";

export interface Span {
  entity: string;
  /** Entity it came from (the non-sterile source for a breach root). */
  via: string;
  from: number;
  /** First reset strictly after `from`, null = until the end. */
  until: number | null;
  hop: number;
  chain: string[];
  breach: string;
}

export interface Reset {
  entity: string;
  t_ms: number;
}

export interface TimeModel {
  duration: number;
  spans: Span[];
  breaches: { event_id: string; t_ms: number; source: string; target: string; virtual: boolean }[];
  contacts: SeedContact[];
  events: SeedEvent[];
  phases: SeedEvent[];
  resets: Reset[];
}

/** Index of the last item with t <= at, -1 if none. Items sorted by t. */
export function lastAtOrBefore<T>(items: T[], at: number, t: (x: T) => number): number {
  let lo = 0;
  let hi = items.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (t(items[mid] as T) <= at) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

export function buildTimeModel(seed: SeedPayload, a: Analysis, sc: Scenario): TimeModel {
  const resetsOf = new Map<string, number[]>();
  for (const e of seed.entities) resetsOf.set(e.id, [...e.reset_ms]);
  for (const v of sc.virtual_resets) resetsOf.get(v.entity)?.push(v.t_ms);
  for (const list of resetsOf.values()) list.sort((x, y) => x - y);

  const breaches = a.breaches.map((b, i) => ({
    event_id: b.event_id,
    t_ms: b.t_ms,
    source: b.source,
    target: b.target,
    virtual: Boolean(sc.virtual_breaches?.some((v) => v.event_id === b.event_id)),
    i,
  }));

  const spans: Span[] = a.arrivals
    .map((r) => {
      const next = (resetsOf.get(r.entity) ?? []).find((rt) => rt > r.t_ms);
      return {
        entity: r.entity,
        via: r.path.length >= 2 ? (r.path[r.path.length - 2] ?? r.breach_source) : r.breach_source,
        from: r.t_ms,
        until: next ?? null,
        hop: r.chain.length - 1,
        chain: r.chain,
        breach: r.chain[0] ?? "",
      };
    })
    .sort((x, y) => x.from - y.from || x.entity.localeCompare(y.entity));

  const byT = <T extends { t_ms: number }>(xs: T[]): T[] => [...xs].sort((x, y) => x.t_ms - y.t_ms);
  const resets: Reset[] = [];
  for (const [entity, list] of resetsOf) for (const t_ms of list) resets.push({ entity, t_ms });

  return {
    duration: seed.cartridge.duration_ms,
    spans,
    breaches: breaches.map(({ i: _i, ...b }) => b),
    contacts: byT(seed.contacts.filter((c) => c.from !== c.to)),
    events: byT(seed.events.filter((e) => e.type !== "PHASE")),
    phases: byT(seed.events.filter((e) => e.type === "PHASE")),
    resets: byT(resets),
  };
}

/** Earliest still-active span per entity at time t. */
export function activeAt(m: TimeModel, t: number): Map<string, Span> {
  const out = new Map<string, Span>();
  for (const s of m.spans) {
    if (s.from > t) break;
    if (s.until !== null && t >= s.until) continue;
    if (!out.has(s.entity)) out.set(s.entity, s);
  }
  return out;
}

/** Items whose time is in (from, to]. */
export function between<T extends { t_ms: number }>(items: T[], from: number, to: number): T[] {
  const end = lastAtOrBefore(items, to, (x) => x.t_ms);
  const start = lastAtOrBefore(items, from, (x) => x.t_ms);
  return items.slice(start + 1, end + 1);
}

export function isReset(e: SeedEvent): boolean {
  return RESET_TYPES.includes(e.type);
}
