#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Database } from "@relate/relate";
import {
  createLocalEmbedder,
  createMockEmbedder,
  createNodeQueryAdapter,
  runQ0Breaches,
  runQ1Propagation,
  runQ2Hybrid,
  runQ3ProtocolBreaches,
  runQ4WhatIf,
  runQ5Signature,
  verifyCartridge,
  type Embedder,
  type OracleSignature,
} from "@v2r/core";
import { buildFromCache, compileVideo } from "./buildPipeline.js";
import { loadDotEnv } from "./env.js";
import { createDefaultPerceptionProvider } from "./vlm.js";

function parseFlags(args: readonly string[]): {
  positional: string[];
  flags: Map<string, string>;
  multiParams: Record<string, string>;
} {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  const multiParams: Record<string, string> = {};

  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!token) continue;
    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        flags.set(token.slice(2, eqIdx), token.slice(eqIdx + 1));
      } else {
        const key = token.slice(2);
        const next = args[i + 1];
        if (next && !next.startsWith("--")) {
          if (key === "param") {
            const pIdx = next.indexOf("=");
            if (pIdx !== -1) {
              multiParams[next.slice(0, pIdx)] = next.slice(pIdx + 1);
            }
          } else {
            flags.set(key, next);
          }
          i++;
        } else {
          flags.set(key, "true");
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { positional, flags, multiParams };
}

export interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

function resolveCliEmbedder(flagValue?: string): Embedder {
  const mode = flagValue ?? (process.env["V2R_EMBEDDER"] === "mock" ? "mock" : "local");
  return mode === "mock" ? createMockEmbedder() : createLocalEmbedder();
}

/**
 * Pure programmatic CLI runner for `video2relate` commands (`compile`, `build`, `verify`, `query`, `diff`).
 */
export async function runCli(argv: readonly string[]): Promise<CliResult> {
  loadDotEnv();
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    return {
      exitCode: 0,
      stdout: [
        "Usage:",
        "  video2relate compile <video.mp4> --id <id> --registry <yaml> --out <dir> [--window 60 --overlap 15 --concurrency 6 --max-heal-passes 2 --model gemini-2.5-flash --embedder local|mock]",
        "  video2relate build   --from-cache <cacheDir> --registry <yaml> --out <dir> [--id <id> --embedder local|mock]",
        "  video2relate verify  <cartridgeDir> [--registry <yaml>]",
        "  video2relate query   <cartridgeDir> <q0|q1|q2|q3|q4|q5> [--param k=v] [--embedder local|mock]",
        "  video2relate diff    <cartridgeDirA> <cartridgeDirB> [...]",
      ].join("\n"),
      stderr: "",
    };
  }

  const { positional, flags, multiParams } = parseFlags(rest);

  try {
    if (command === "compile") {
      const videoPath = positional[0];
      const cartridgeId = flags.get("id");
      const outDir = flags.get("out");
      const registryPath = flags.get("registry") ?? resolve("registry/mmor-or.yaml");
      if (!videoPath || !cartridgeId || !outDir) {
        return {
          exitCode: 1,
          stdout: "",
          stderr: "compile requires <video.mp4> --id <id> --out <dir>",
        };
      }
      const res = await compileVideo({
        videoPath,
        cartridgeId,
        registryPath,
        outDir,
        windowSec: Number(flags.get("window") ?? 60),
        overlapSec: Number(flags.get("overlap") ?? 15),
        concurrency: Number(flags.get("concurrency") ?? 6),
        maxHealPasses: Number(flags.get("max-heal-passes") ?? 2),
        provider: createDefaultPerceptionProvider({ modelId: flags.get("model") }),
        embedder: resolveCliEmbedder(flags.get("embedder")),
      });
      return {
        exitCode: 0,
        stdout: JSON.stringify(res.manifest, null, 2),
        stderr: "",
      };
    }

    if (command === "build") {
      const cacheDir = flags.get("from-cache");
      const outDir = flags.get("out");
      const registryPath = flags.get("registry") ?? resolve("registry/mmor-or.yaml");
      if (!cacheDir || !outDir) {
        return {
          exitCode: 1,
          stdout: "",
          stderr: "build requires --from-cache <cacheDir> --out <dir>",
        };
      }
      const res = await buildFromCache({
        cacheDir,
        registryPath,
        outDir,
        cartridgeId: flags.get("id"),
        maxHealPasses: Number(flags.get("max-heal-passes") ?? 2),
        embedder: resolveCliEmbedder(flags.get("embedder")),
        preserveExistingMeta: flags.get("preserve-meta") === "true",
      });
      return {
        exitCode: 0,
        stdout: JSON.stringify(res.manifest, null, 2),
        stderr: "",
      };
    }

    if (command === "verify") {
      const cartridgeDir = positional[0];
      if (!cartridgeDir) {
        return { exitCode: 1, stdout: "", stderr: "verify requires <cartridgeDir>" };
      }
      const registryPath = flags.get("registry") ?? resolve("registry/mmor-or.yaml");
      const report = await verifyCartridge({ cartridgeDir, registryPath });
      return {
        exitCode: report.passed ? 0 : 1,
        stdout: JSON.stringify(report, null, 2),
        stderr: "",
      };
    }

    if (command === "query") {
      const cartridgeDir = positional[0];
      const qName = positional[1];
      if (!cartridgeDir || !qName) {
        return {
          exitCode: 1,
          stdout: "",
          stderr: "query requires <cartridgeDir> <q0|q1|q2|q3|q4|q5>",
        };
      }
      const db = Database.open(join(cartridgeDir, "scene.rl"), { readOnly: true });
      const adapter = createNodeQueryAdapter(db.connect());

      let out: unknown;
      if (qName === "q0") {
        const cut = multiParams["cut"] ? multiParams["cut"].split(",").filter(Boolean) : [];
        out = runQ0Breaches(adapter, { cut });
      } else if (qName === "q1") {
        const src = multiParams["src"] ?? "";
        const t0 = Number(multiParams["t0"] ?? 0);
        const cut = multiParams["cut"] ? multiParams["cut"].split(",").filter(Boolean) : [];
        out = runQ1Propagation(adapter, { src, t0, cut });
      } else if (qName === "q2") {
        const qtext = multiParams["qtext"] ?? "";
        const embedder = resolveCliEmbedder(flags.get("embedder"));
        const qvec = await embedder.embed(qtext);
        out = runQ2Hybrid(adapter, {
          qvec,
          qtext,
          limit: Number(multiParams["limit"] ?? 5),
        });
      } else if (qName === "q3") {
        const entity = multiParams["entity"] ?? "";
        const t_contaminated = Number(multiParams["t_contaminated"] ?? 0);
        const cut = multiParams["cut"] ? multiParams["cut"].split(",").filter(Boolean) : [];
        out = runQ3ProtocolBreaches(adapter, { entity, t_contaminated, cut });
      } else if (qName === "q4") {
        const cut = multiParams["cut"] ? multiParams["cut"].split(",").filter(Boolean) : [];
        out = runQ4WhatIf(adapter, { cut });
      } else if (qName === "q5") {
        out = runQ5Signature(adapter);
      } else {
        return { exitCode: 1, stdout: "", stderr: `Unknown query "${qName}"` };
      }

      return { exitCode: 0, stdout: JSON.stringify(out, null, 2), stderr: "" };
    }

    if (command === "diff") {
      if (positional.length < 2) {
        return {
          exitCode: 1,
          stdout: "",
          stderr: "diff requires at least 2 cartridge directories",
        };
      }
      const signatures: OracleSignature[] = positional.map((dir) => {
        const db = Database.open(join(dir, "scene.rl"), { readOnly: true });
        const adapter = createNodeQueryAdapter(db.connect());
        return runQ5Signature(adapter).data;
      });
      // Also attach manifest sizes if present
      const manifests = positional.map((dir) => {
        const mPath = join(dir, "manifest.json");
        try {
          return JSON.parse(readFileSync(mPath, "utf8")) as unknown;
        } catch {
          return null;
        }
      });
      return {
        exitCode: 0,
        stdout: JSON.stringify({ signatures, manifests }, null, 2),
        stderr: "",
      };
    }

    return { exitCode: 1, stdout: "", stderr: `Unknown command "${command}"` };
  } catch (err: unknown) {
    return {
      exitCode: 1,
      stdout: "",
      stderr: err instanceof Error ? err.message : String(err),
    };
  }
}

const isCliMain =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(import.meta.filename);

if (isCliMain) {
  runCli(process.argv.slice(2)).then((res) => {
    if (res.stdout) process.stdout.write(`${res.stdout}\n`);
    if (res.stderr) process.stderr.write(`${res.stderr}\n`);
    process.exitCode = res.exitCode;
  });
}
