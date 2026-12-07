import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/**
 * Loads key-value pairs from a `.env` file (walking upward from `startDir` up to 4 levels)
 * into `process.env` without overwriting already-defined variables or logging secrets.
 */
export function loadDotEnv(startDir = process.cwd()): void {
  let current = resolve(startDir);
  for (let depth = 0; depth < 5; depth++) {
    const candidate = join(current, ".env");
    if (existsSync(candidate)) {
      const content = readFileSync(candidate, "utf8");
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eqIdx = line.indexOf("=");
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).replace(/^export\s+/, "").trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (key && process.env[key] === undefined) {
          process.env[key] = val;
        }
      }
      return;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
}
