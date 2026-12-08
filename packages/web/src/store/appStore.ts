import { create } from "zustand";
import { runCausal, type Analysis } from "../domain/analysis";
import type { Scenario } from "../domain/oracle";
import { BenchFile, type CartridgeIndex, type SeedPayload } from "../domain/schema";
import { fetchJson, loadCartridge, loadIndex, type LoadedCartridge } from "../db/wasmClient";
import { Q0, Q1, Q4, type QueryId } from "../queries/cypher";

export type Tab = "lab" | "replay" | "whatif" | "diff" | "bench";

export interface TimeWindow {
  from: number;
  to: number;
}
export type LaneFilter = "chain" | "all";

/** Above this many contacts the swimlane opens on the causal chain only (1-hour cartridges). */
export const DENSE_CONTACTS = 150;
/** Above this duration the swimlane opens zoomed on the primary chain. */
const LONG_VIDEO_MS = 10 * 60_000;

/** Anchor breach matching focusWindow: deepest multi-hop chain origin, or latest confirmed breach. */
function anchorBreachId(analysis: Analysis, seed: SeedPayload): string | null {
  const deepest = [...analysis.contaminated].sort(
    (a, b) => b.witness_chain.length - a.witness_chain.length || b.contaminated_at_ms - a.contaminated_at_ms,
  )[0];
  return (
    (deepest && deepest.witness_chain.length > 1
      ? deepest.witness_chain[0]
      : analysis.breaches.at(-1)?.event_id) ??
    analysis.breaches[0]?.event_id ??
    seed.events[0]?.id ??
    null
  );
}

/** Window around the primary causal chain (or latest confirmed breach if contained), padded, at least 3 min. */
export function focusWindow(analysis: Analysis, durationMs: number): TimeWindow {
  const deepest = [...analysis.contaminated].sort(
    (a, b) => b.witness_chain.length - a.witness_chain.length || b.contaminated_at_ms - a.contaminated_at_ms,
  )[0];
  const anchorBreach =
    (deepest && deepest.witness_chain.length > 1
      ? analysis.breaches.find((b) => b.event_id === deepest.witness_chain[0])
      : analysis.breaches.at(-1)) ?? analysis.breaches[0];
  const first = anchorBreach?.t_ms;
  if (first === undefined) return { from: 0, to: durationMs };
  const primary = analysis.contaminated.filter((c) => c.witness_chain[0] === anchorBreach?.event_id);
  const last = Math.max(first, ...primary.map((c) => c.contaminated_at_ms));
  const pad = Math.max(30_000, (last - first) * 0.15);
  const minSpan = 180_000;
  let from = first - pad;
  let to = last + pad;
  if (to - from < minSpan) {
    const mid = (from + to) / 2;
    from = mid - minSpan / 2;
    to = mid + minSpan / 2;
  }
  return clampWindow({ from, to }, durationMs);
}

export function clampWindow(w: TimeWindow, durationMs: number): TimeWindow {
  const span = Math.min(durationMs, Math.max(20_000, w.to - w.from));
  const from = Math.min(Math.max(0, w.from), durationMs - span);
  return { from, to: from + span };
}

interface BootTimings {
  /** First boot: ms since navigation start. Later switches: switch duration. */
  wasmInitMs: number;
  fetchMs: number;
  hydrateMs: number;
  firstAnalysisMs: number;
  totalMs: number;
  /** True when switched to an already-hydrated :memory: cartridge (0 ms re-hydration). */
  cached: boolean;
}

export interface BenchSummary {
  relateAcc: string;
  llmAcc: string;
  relateP50: string;
  llmP50: string;
}

export interface LiveCypherSnapshot {
  id: QueryId;
  label: string;
  cypher: string;
  ms: number;
  summary: string;
}

function summarizeBench(file: BenchFile): BenchSummary | null {
  const t = file.tables[0];
  if (!t) return null;
  const col = (re: RegExp): number => t.columns.findIndex((c) => re.test(c));
  const accIdx = col(/accuracy/i);
  const p50Idx = col(/p50/i);
  const relateRow = t.rows.find((r) => /relate/i.test(r[0] ?? ""));
  const llmRow = t.rows.find((r) => /video_llm/i.test(r[0] ?? ""));
  if (!relateRow || !llmRow || accIdx < 0 || p50Idx < 0) return null;
  return {
    relateAcc: `${relateRow[accIdx]}%`,
    llmAcc: `${llmRow[accIdx]}%`,
    relateP50: `${relateRow[p50Idx]} ms`,
    llmP50: `${llmRow[p50Idx]} ms`,
  };
}

function buildLiveCypher(analysis: Analysis, sc: Scenario | null): LiveCypherSnapshot {
  const hasInterventions = Boolean(sc && (sc.cut.length > 0 || sc.virtual_resets.length > 0 || (sc.virtual_breaches?.length ?? 0) > 0));
  if (hasInterventions && sc) {
    return {
      id: "q4",
      label: "Q4 · Counterfactual What-If",
      cypher: Q4,
      ms: analysis.latencyMs.q0 + analysis.latencyMs.q1 + analysis.latencyMs.q3,
      summary: `${sc.cut.length} cut · ${sc.virtual_resets.length} virtual reset · ${analysis.contaminated.length} entities reached`,
    };
  }
  if (analysis.hops > 0 || analysis.contaminated.some((c) => c.witness_chain.length > 1)) {
    return {
      id: "q1",
      label: "Q1 · Monotonic Propagation",
      cypher: Q1,
      ms: analysis.latencyMs.q0 + analysis.latencyMs.q1,
      summary: `${analysis.breaches.length} origin · ${analysis.contaminated.length} reached (${analysis.hops} hops)`,
    };
  }
  return {
    id: "q0",
    label: "Q0 · Breach Origins",
    cypher: Q0,
    ms: analysis.latencyMs.q0,
    summary: `${analysis.breaches.length} non-sterile → sterile contact${analysis.breaches.length === 1 ? "" : "s"}`,
  };
}

interface AppState {
  status: "idle" | "booting" | "ready" | "error";
  error: string | null;
  index: CartridgeIndex | null;
  benchData: BenchFile | null;
  benchSummary: BenchSummary | null;
  cartridge: LoadedCartridge | null;
  boot: BootTimings | null;
  analysis: Analysis | null;
  lastLiveCypher: LiveCypherSnapshot | null;
  /** Lazily-loaded secondary cartridges (Diff tab). Each has its own :memory: DB. */
  loaded: Record<string, LoadedCartridge>;
  tab: Tab;
  selectedEventId: string | null;
  /** Event ids highlighted by the last Query Lab or live Cypher run. */
  highlight: Set<string>;
  scenario: Scenario;
  scenarioAnalysis: Analysis | null;
  /** Replay cursor (index into the witness chain of the focus entity). */
  replayStep: number;
  /** Visible time window of the swimlane. */
  viewWindow: TimeWindow;
  laneFilter: LaneFilter;
  init: () => Promise<void>;
  switchCartridge: (id: string) => Promise<void>;
  ensureLoaded: (id: string) => Promise<LoadedCartridge>;
  setTab: (t: Tab) => void;
  selectEvent: (id: string | null) => void;
  setHighlight: (ids: Iterable<string>) => void;
  setScenario: (sc: Scenario) => void;
  setReplayStep: (i: number) => void;
  setViewWindow: (w: TimeWindow) => void;
  setLaneFilter: (f: LaneFilter) => void;
}

const EMPTY: Scenario = { cut: [], virtual_resets: [] };

export const useApp = create<AppState>((set, get) => ({
  status: "idle",
  error: null,
  index: null,
  benchData: null,
  benchSummary: null,
  cartridge: null,
  boot: null,
  analysis: null,
  lastLiveCypher: null,
  loaded: {},
  tab: "replay",
  selectedEventId: null,
  highlight: new Set(),
  scenario: EMPTY,
  scenarioAnalysis: null,
  replayStep: 0,
  viewWindow: { from: 0, to: 1 },
  laneFilter: "all",

  init: async () => {
    if (get().status !== "idle") return;
    set({ status: "booting" });
    try {
      const index = await loadIndex();
      set({ index });
      if (index.bench) {
        void fetchJson(index.bench)
          .then((raw) => {
            const parsed = BenchFile.parse(raw);
            set({ benchData: parsed, benchSummary: summarizeBench(parsed) });
          })
          .catch(() => undefined);
      }
      const fromUrl = new URLSearchParams(window.location.search).get("cartridge");
      const target = index.cartridges.find((c) => c.id === fromUrl && c.path) ? fromUrl! : index.default;
      await get().switchCartridge(target);
    } catch (e) {
      console.warn("[boot] failed", e);
      set({ status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  },

  ensureLoaded: async (id) => {
    const have = get().loaded[id];
    if (have) return have;
    const entry = get().index?.cartridges.find((c) => c.id === id);
    if (!entry?.path) throw new Error(`cartridge ${id} is not available yet`);
    const c = await loadCartridge(id, entry.path);
    set((s) => ({ loaded: { ...s.loaded, [id]: c } }));
    return c;
  },

  switchCartridge: async (id) => {
    const t0 = performance.now();
    set({ status: "booting", error: null });
    try {
      const wasCached = Boolean(get().loaded[id]);
      const c = await get().ensureLoaded(id);
      const ta = performance.now();
      const analysis = runCausal(c.engine, c.seed, EMPTY);
      const firstAnalysisMs = performance.now() - ta;
      set({
        cartridge: c,
        analysis,
        lastLiveCypher: buildLiveCypher(analysis, null),
        status: "ready",
        boot: {
          wasmInitMs: c.timings.wasmInitMs,
          fetchMs: c.timings.fetchMs,
          hydrateMs: wasCached ? 0 : c.timings.hydration.wallMs,
          firstAnalysisMs,
          totalMs: get().boot ? performance.now() - t0 : performance.now(),
          cached: wasCached,
        },
        selectedEventId: anchorBreachId(analysis, c.seed),
        highlight: new Set(),
        scenario: EMPTY,
        scenarioAnalysis: null,
        replayStep: 0,
        viewWindow:
          c.seed.cartridge.duration_ms > LONG_VIDEO_MS
            ? focusWindow(analysis, c.seed.cartridge.duration_ms)
            : { from: 0, to: c.seed.cartridge.duration_ms },
        laneFilter: c.seed.contacts.length > DENSE_CONTACTS && analysis.breaches.length > 0 ? "chain" : "all",
      });
      const url = new URL(window.location.href);
      url.searchParams.set("cartridge", id);
      window.history.replaceState(null, "", url);
    } catch (e) {
      console.warn("[cartridge] failed", e);
      set({ status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  },

  setTab: (tab) => set({ tab }),
  selectEvent: (selectedEventId) => {
    // Keep the selection on screen: re-center the swimlane window when it falls outside.
    const c = get().cartridge;
    const ev = c?.seed.events.find((e) => e.id === selectedEventId);
    const vb = get().scenario.virtual_breaches?.find((v) => v.event_id === selectedEventId);
    const tMs = ev?.t_ms ?? vb?.t_ms;
    const w = get().viewWindow;
    if (c && tMs !== undefined && (tMs < w.from || tMs > w.to)) {
      const span = w.to - w.from;
      set({
        selectedEventId,
        viewWindow: clampWindow({ from: tMs - span / 2, to: tMs + span / 2 }, c.seed.cartridge.duration_ms),
      });
    } else {
      set({ selectedEventId });
    }
  },
  setHighlight: (ids) => set({ highlight: new Set(ids) }),
  setScenario: (scenario) => {
    const c = get().cartridge;
    const base = get().analysis;
    if (!c) return;
    const prevHadVirtual = (get().scenario.virtual_breaches?.length ?? 0) > 0;
    const hasVirtualBreaches = (scenario.virtual_breaches?.length ?? 0) > 0;
    const empty = scenario.cut.length === 0 && scenario.virtual_resets.length === 0 && !hasVirtualBreaches;
    const nextAnalysis = empty ? null : runCausal(c.engine, c.seed, scenario);
    let nextWindow = get().viewWindow;
    let nextSelected = get().selectedEventId;
    if (nextAnalysis && hasVirtualBreaches) {
      nextWindow = focusWindow(nextAnalysis, c.seed.cartridge.duration_ms);
      nextSelected = scenario.virtual_breaches?.[0]?.event_id ?? nextSelected;
    } else if (!nextAnalysis && prevHadVirtual && base) {
      nextWindow =
        c.seed.cartridge.duration_ms > LONG_VIDEO_MS
          ? focusWindow(base, c.seed.cartridge.duration_ms)
          : { from: 0, to: c.seed.cartridge.duration_ms };
      nextSelected = anchorBreachId(base, c.seed);
    }
    const activeAnalysis = nextAnalysis ?? base;
    set({
      scenario,
      scenarioAnalysis: nextAnalysis,
      lastLiveCypher: activeAnalysis ? buildLiveCypher(activeAnalysis, nextAnalysis ? scenario : null) : get().lastLiveCypher,
      viewWindow: nextWindow,
      selectedEventId: nextSelected,
      replayStep: 0,
    });
  },
  setReplayStep: (replayStep) => set({ replayStep }),
  setViewWindow: (w) => {
    const d = get().cartridge?.seed.cartridge.duration_ms;
    if (d) set({ viewWindow: clampWindow(w, d) });
  },
  setLaneFilter: (laneFilter) => set({ laneFilter }),
}));
