/**
 * Prepares `public/cartridges/` for the static app:
 *  1. Synthetic fixtures (toy-or, toy-or-b) → scene.seed.json + manifest.json,
 *     with counts measured by hydrating the real Relate WASM engine in Node.
 *  2. Real cartridges from the repo-root `cartridges/<id>/` (feat/backend-core)
 *     are picked up automatically when present and schema-valid.
 *  3. Writes `public/cartridges/index.json` (default = best real cartridge).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FIXTURES, buildSeed } from "../fixtures/toyOr";
import { CartridgeIndex, Manifest, SeedPayload, type CartridgeIndexEntry } from "../src/domain/schema";
import { newEngine } from "../test/wasmNode";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");
const repoRoot = resolve(webRoot, "../..");
const outRoot = join(webRoot, "public/cartridges");

rmSync(outRoot, { recursive: true, force: true });
mkdirSync(outRoot, { recursive: true });

const entries: CartridgeIndexEntry[] = [];

for (const def of FIXTURES) {
  const seed = SeedPayload.parse(buildSeed(def));
  const dir = join(outRoot, def.id);
  mkdirSync(dir, { recursive: true });
  const seedJson = JSON.stringify(seed);
  writeFileSync(join(dir, "scene.seed.json"), seedJson);
  const eng = newEngine();
  const rep = eng.hydrate(seed);
  eng.dispose();
  const manifest = Manifest.parse({
    id: def.id,
    title: def.title,
    synthetic: true,
    video: null,
    artifacts: { seed_bytes: Buffer.byteLength(seedJson), rl_bytes: null },
    counts: { nodes: rep.nodes, edges: rep.edges, events: seed.events.length, entities: seed.entities.length },
    healing_fixes_count: seed.cartridge.healing_fixes_count,
    generated_by: "packages/web/scripts/build-fixtures.ts",
  });
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
  entries.push({ id: def.id, label: `${def.id} (synthetic)`, path: `cartridges/${def.id}`, synthetic: true });
}

const REAL = [
  { id: "038", label: "038 · 47 min" },
  { id: "007", label: "007 · 62 min" },
  { id: "008", label: "008 · 61 min" },
  { id: "038-4min", label: "038 · 4-min clip" },
];
for (const r of REAL) {
  const src = join(repoRoot, "cartridges", r.id);
  const seedPath = join(src, "scene.seed.json");
  const manPath = join(src, "manifest.json");
  let path: string | null = null;
  if (existsSync(seedPath) && existsSync(manPath)) {
    const seedOk = SeedPayload.safeParse(JSON.parse(readFileSync(seedPath, "utf8")));
    const manOk = Manifest.safeParse(JSON.parse(readFileSync(manPath, "utf8")));
    if (seedOk.success && manOk.success) {
      const dir = join(outRoot, r.id);
      mkdirSync(dir, { recursive: true });
      copyFileSync(seedPath, join(dir, "scene.seed.json"));
      copyFileSync(manPath, join(dir, "manifest.json"));
      path = `cartridges/${r.id}`;
      console.log(`[cartridges] ${r.id}: real cartridge linked (${statSync(seedPath).size} B seed)`);
    } else {
      console.warn(
        `[cartridges] ${r.id}: present but does not match the web seed contract — see SYNC_NOTES.md`,
        seedOk.error?.issues.slice(0, 3) ?? manOk.error?.issues.slice(0, 3),
      );
    }
  }
  entries.push({ id: r.id, label: r.label, path, synthetic: false });
}

const firstReal = ["038", "038-4min", "007", "008"].find((id) => entries.find((e) => e.id === id)?.path);
const index = CartridgeIndex.parse({ default: firstReal ?? "toy-or", cartridges: entries });
writeFileSync(join(outRoot, "index.json"), JSON.stringify(index, null, 2));
console.log(`[cartridges] default=${index.default}; available=${entries.filter((e) => e.path).map((e) => e.id).join(", ")}`);
