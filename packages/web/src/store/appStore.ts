import { create } from "zustand";
import { runCausal, type Analysis } from "../domain/analysis";
import type { Scenario } from "../domain/oracle";
import type { CartridgeIndex } from "../domain/schema";
import { loadCartridge, loadIndex, type LoadedCartridge } from "../db/wasmClient";

export type Tab = "lab" | "replay" | "whatif" | "diff";

interface BootTimings {
  /** First boot: ms since navigation start. Later switches: switch duration. */
  wasmInitMs: number;
  fetchMs: number;
  hydrateMs: number;
  firstAnalysisMs: number;
  totalMs: number;
}

interface AppState {
  status: "idle" | "booting" | "ready" | "error";
  error: string | null;
  index: CartridgeIndex | null;
  cartridge: LoadedCartridge | null;
  boot: BootTimings | null;
  analysis: Analysis | null;
  /** Lazily-loaded secondary cartridges (Diff tab). Each has its own :memory: DB. */
  loaded: Record<string, LoadedCartridge>;
  tab: Tab;
  selectedEventId: string | null;
  /** Event ids highlighted by the last Query Lab run. */
  highlight: Set<string>;
  scenario: Scenario;
  scenarioAnalysis: Analysis | null;
  /** Replay cursor (index into the witness chain of the focus entity). */
  replayStep: number;
  init: () => Promise<void>;
  switchCartridge: (id: string) => Promise<void>;
  ensureLoaded: (id: string) => Promise<LoadedCartridge>;
  setTab: (t: Tab) => void;
  selectEvent: (id: string | null) => void;
  setHighlight: (ids: Iterable<string>) => void;
  setScenario: (sc: Scenario) => void;
  setReplayStep: (i: number) => void;
}

const EMPTY: Scenario = { cut: [], virtual_resets: [] };

export const useApp = create<AppState>((set, get) => ({
  status: "idle",
  error: null,
  index: null,
  cartridge: null,
  boot: null,
  analysis: null,
  loaded: {},
  tab: "replay",
  selectedEventId: null,
  highlight: new Set(),
  scenario: EMPTY,
  scenarioAnalysis: null,
  replayStep: 0,

  init: async () => {
    if (get().status !== "idle") return;
    set({ status: "booting" });
    try {
      const index = await loadIndex();
      set({ index });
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
      const c = await get().ensureLoaded(id);
      const ta = performance.now();
      const analysis = runCausal(c.engine, c.seed, EMPTY);
      const firstAnalysisMs = performance.now() - ta;
      const firstChainEvent = analysis.contaminated.at(-1)?.witness_chain[0] ?? analysis.breaches[0]?.event_id ?? null;
      set({
        cartridge: c,
        analysis,
        status: "ready",
        boot: {
          wasmInitMs: c.timings.wasmInitMs,
          fetchMs: c.timings.fetchMs,
          hydrateMs: c.timings.hydration.wallMs,
          firstAnalysisMs,
          // first boot: time since navigation start (what a visitor waits); switches: switch duration
          totalMs: get().boot ? performance.now() - t0 : performance.now(),
        },
        selectedEventId: firstChainEvent,
        highlight: new Set(),
        scenario: EMPTY,
        scenarioAnalysis: null,
        replayStep: 0,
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
  selectEvent: (selectedEventId) => set({ selectedEventId }),
  setHighlight: (ids) => set({ highlight: new Set(ids) }),
  setScenario: (scenario) => {
    const c = get().cartridge;
    if (!c) return;
    const empty = scenario.cut.length === 0 && scenario.virtual_resets.length === 0;
    set({ scenario, scenarioAnalysis: empty ? null : runCausal(c.engine, c.seed, scenario) });
  },
  setReplayStep: (replayStep) => set({ replayStep }),
}));
