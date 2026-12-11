/**
 * Prepares `public/cartridges/` for the static app:
 *  1. Canonical `fixtures/toy-or/graph.json` (Track 0, @v2r/core contract).
 *  2. Extra web fixtures (toy-chain, toy-contained) from fixtures/synthetic.ts.
 *  3. Real cartridges `cartridges/<id>/{scene.seed.json,manifest.json,healing_report.json}`
 *     (feat/backend-core, exportSeed format), linked automatically when present and valid.
 *  4. `V2R_STRESS=1` only: synthetic 1-hour `sim-1h` (core exportSeed) for scale work.
 *  5. Benchmark proof: `bench/results/summary.md` and/or `bench/results/*.json`
 *     (`metrics: RunnerMetrics[]`) → `public/bench.json`, verbatim, when present.
 * Counts are measured by hydrating the real Relate WASM engine in Node.
 * Writes `public/cartridges/index.json` (default = best real cartridge).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FIXTURES, buildSeed } from "../fixtures/synthetic";
import {
  CartridgeIndex,
  Manifest,
  SeedPayload,
  type CartridgeIndexEntry,
} from "../src/domain/schema";
import { newEngine } from "../test/wasmNode";
import { coreCartridgeToWeb, graphToWebSeed, mockPresets } from "./coreAdapter";
import { buildStressCartridge } from "../fixtures/stressOr";
import { readBenchResults } from "./benchResults";
import { buildBenchQuestions } from "./benchQuestions";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");
const repoRoot = resolve(webRoot, "../..");
const outRoot = join(webRoot, "public/cartridges");

rmSync(outRoot, { recursive: true, force: true });
mkdirSync(outRoot, { recursive: true });

const entries: CartridgeIndexEntry[] = [];

function measure(seed: SeedPayload): { nodes: number; edges: number } {
  const eng = newEngine();
  const rep = eng.hydrate(seed);
  eng.dispose();
  return { nodes: rep.nodes, edges: rep.edges };
}

function emit(
  seed: SeedPayload,
  manifestFor: (m: { seed_bytes: number; nodes: number; edges: number }) => Manifest,
  label: string,
): void {
  const id = seed.cartridge.id;
  const dir = join(outRoot, id);
  mkdirSync(dir, { recursive: true });
  const seedJson = JSON.stringify(seed);
  writeFileSync(join(dir, "scene.seed.json"), seedJson);
  const manifest = manifestFor({ seed_bytes: Buffer.byteLength(seedJson), ...measure(seed) });
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
  entries.push({ id, label, path: `cartridges/${id}`, synthetic: seed.cartridge.synthetic });
}

const syntheticManifest =
  (seed: SeedPayload, generatedBy: string) =>
  (m: { seed_bytes: number; nodes: number; edges: number }): Manifest =>
    Manifest.parse({
      id: seed.cartridge.id,
      title: seed.cartridge.title,
      synthetic: true,
      video: null,
      artifacts: { seed_bytes: m.seed_bytes, rl_bytes: null },
      counts: {
        nodes: m.nodes,
        edges: m.edges,
        events: seed.events.length,
        entities: seed.entities.length,
      },
      healing_fixes_count: seed.cartridge.healing_fixes_count,
      generated_by: generatedBy,
    });

// 1. Canonical toy-or (Track 0).
const toyGraphPath = join(repoRoot, "fixtures/toy-or/graph.json");
if (existsSync(toyGraphPath)) {
  const expected = JSON.parse(
    readFileSync(join(repoRoot, "fixtures/toy-or/expected.json"), "utf8"),
  ) as {
    q2_preset_top_match?: { query_text: string };
  };
  const presets = await mockPresets([
    ...(expected.q2_preset_top_match
      ? [
          {
            id: "sleeve_breach",
            label: "Sleeve touches sterile stand",
            query_text: expected.q2_preset_top_match.query_text,
          },
        ]
      : []),
    {
      id: "scalpel_handover",
      label: "Scalpel handover",
      query_text: "scrub nurse hands scalpel to surgeon",
    },
    { id: "reglove", label: "Reglove / reset", query_text: "scrub nurse performs sterile reglove" },
  ]);
  const seed = graphToWebSeed(JSON.parse(readFileSync(toyGraphPath, "utf8")), presets, {
    synthetic: true,
    title: "toy-or — canonical synthetic fixture",
  });
  emit(
    seed,
    syntheticManifest(
      seed,
      "fixtures/toy-or/graph.json via packages/web/scripts/build-fixtures.ts",
    ),
    "toy-or (synthetic)",
  );
}

// 2. Extra web fixtures.
for (const def of FIXTURES) {
  const seed = SeedPayload.parse(buildSeed(def));
  emit(
    seed,
    syntheticManifest(seed, "packages/web/fixtures/synthetic.ts"),
    `${def.id} (synthetic)`,
  );
}

// 3. Real cartridges.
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
  if (!existsSync(seedPath) || !existsSync(manPath)) {
    entries.push({ id: r.id, label: r.label, path: null, synthetic: false });
    continue;
  }
  try {
    const healPath = join(src, "healing_report.json");
    const { seed, manifest } = coreCartridgeToWeb(
      JSON.parse(readFileSync(seedPath, "utf8")),
      JSON.parse(readFileSync(manPath, "utf8")),
      existsSync(healPath) ? JSON.parse(readFileSync(healPath, "utf8")) : null,
    );
    emit(seed, manifest, r.label);
    console.log(`[cartridges] ${r.id}: real cartridge linked`);
  } catch (e) {
    console.warn(
      `[cartridges] ${r.id}: present but not loadable by the web — see SYNC_NOTES.md\n`,
      e instanceof Error ? e.message.slice(0, 800) : e,
    );
    entries.push({ id: r.id, label: r.label, path: null, synthetic: false });
  }
}

// 4. Synthetic 1-hour scale cartridge (opt-in, never the default).
if (process.env.V2R_STRESS === "1") {
  const {
    seed: core,
    manifest,
    report,
  } = await buildStressCartridge(join(repoRoot, "registry/mmor-or.yaml"));
  const web = coreCartridgeToWeb(JSON.parse(JSON.stringify(core)), manifest, report);
  const seed = SeedPayload.parse({
    ...web.seed,
    cartridge: {
      ...web.seed.cartridge,
      synthetic: true,
      title: "sim-1h — synthetic 1-hour scale fixture",
    },
  });
  emit(
    seed,
    (m) => ({
      ...web.manifest(m),
      synthetic: true,
      video: null,
      compression_ratio: null,
      title: seed.cartridge.title,
      generated_by: "packages/web/fixtures/stressOr.ts via core exportSeed",
    }),
    "sim-1h (synthetic, 1 h)",
  );
}

// 5. Benchmark results, verbatim (never typed by hand).
const benchOut = join(webRoot, "public/bench.json");
rmSync(benchOut, { force: true });
const bench = readBenchResults(process.env.V2R_BENCH_DIR ?? join(repoRoot, "bench/results"));
let benchPath: string | null = null;
if (bench) {
  writeFileSync(benchOut, JSON.stringify(bench, null, 2));
  benchPath = "bench.json";
  console.log(`[bench] ${bench.tables.map((t) => t.source).join(", ")} → public/bench.json`);
}
const bqOut = join(webRoot, "public/bench-questions.json");
rmSync(bqOut, { force: true });
const manifest038 = join(repoRoot, "cartridges/038/manifest.json");
if (bench && existsSync(manifest038)) {
  // Same duration the bench CLI scores against (graph.cartridge.duration_ms = manifest duration_ms).
  const dur = Number(
    (JSON.parse(readFileSync(manifest038, "utf8")) as { duration_ms?: unknown }).duration_ms,
  );
  const bq = await buildBenchQuestions(repoRoot, bench.tables[0], dur);
  if (bq) {
    writeFileSync(bqOut, JSON.stringify(bq));
    console.log(
      `[bench] ${bq.questions.length} questions with scored raw answers → public/bench-questions.json`,
    );
  }
}

const firstReal = ["038", "038-4min", "007", "008"].find(
  (id) => entries.find((e) => e.id === id)?.path,
);
const firstAny = ["toy-or", "toy-chain"].find((id) => entries.find((e) => e.id === id)?.path);
const index = CartridgeIndex.parse({
  default: firstReal ?? firstAny ?? entries[0]?.id,
  cartridges: entries,
  bench: benchPath,
});
writeFileSync(join(outRoot, "index.json"), JSON.stringify(index, null, 2));
console.log(
  `[cartridges] default=${index.default}; available=${entries
    .filter((e) => e.path)
    .map((e) => e.id)
    .join(", ")}`,
);
