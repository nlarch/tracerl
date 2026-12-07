/**
 * Browser boot layer: init Relate WASM once, fetch a cartridge's static
 * `scene.seed.json` + `manifest.json`, hydrate a fresh `new RelateDb()`
 * (`:memory:`, main thread — no OPFS, so no worker/COOP/COEP needed).
 */
import init, { RelateDb } from "@relate/relate-wasm";
import { isWasmTrap } from "@relate/relate-wasm/trap.js";
import wasmUrl from "@relate/relate-wasm/relate_bg.wasm?url";
import { CartridgeIndex, Manifest, SeedPayload } from "../domain/schema";
import { RelateEngine, type HydrationReport } from "./engine";

let initPromise: Promise<number> | null = null;

/** Resolves to the measured WASM init time (ms). */
export function initRelate(): Promise<number> {
  initPromise ??= (async () => {
    const t0 = performance.now();
    await init({ module_or_path: wasmUrl });
    return performance.now() - t0;
  })();
  return initPromise;
}

const base = (): string => import.meta.env.BASE_URL.replace(/\/$/, "");

export async function fetchJson(path: string): Promise<unknown> {
  const res = await fetch(`${base()}/${path}`);
  if (!res.ok) throw new Error(`GET ${path} → HTTP ${res.status}`);
  return res.json();
}

export async function loadIndex(): Promise<CartridgeIndex> {
  return CartridgeIndex.parse(await fetchJson("cartridges/index.json"));
}

export interface LoadedCartridge {
  id: string;
  seed: SeedPayload;
  manifest: Manifest;
  engine: RelateEngine;
  timings: { wasmInitMs: number; fetchMs: number; hydration: HydrationReport };
}

export async function loadCartridge(id: string, path: string): Promise<LoadedCartridge> {
  const wasmInitMs = await initRelate();
  const t0 = performance.now();
  const [seedRaw, manRaw] = await Promise.all([fetchJson(`${path}/scene.seed.json`), fetchJson(`${path}/manifest.json`)]);
  const seed = SeedPayload.parse(seedRaw);
  const manifest = Manifest.parse(manRaw);
  const fetchMs = performance.now() - t0;
  const engine = new RelateEngine(new RelateDb());
  const hydration = engine.hydrate(seed);
  return { id, seed, manifest, engine, timings: { wasmInitMs, fetchMs, hydration } };
}

export { isWasmTrap };
