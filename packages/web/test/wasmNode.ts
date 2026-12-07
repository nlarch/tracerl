import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { initSync, RelateDb } from "@relate/relate-wasm";
import { RelateEngine } from "../src/db/engine";

const require = createRequire(import.meta.url);
let ready = false;

/** Fresh in-memory Relate WASM engine running inside Node (same binary as the browser). */
export function newEngine(): RelateEngine {
  if (!ready) {
    initSync({ module: readFileSync(require.resolve("@relate/relate-wasm/relate_bg.wasm")) });
    ready = true;
  }
  return new RelateEngine(new RelateDb());
}
