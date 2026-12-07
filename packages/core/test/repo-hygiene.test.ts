import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CORE_VERSION } from "../src/index.js";

describe("monorepo scaffold & guardrails (T0.3)", () => {
  it("exports core version", () => {
    expect(CORE_VERSION).toBe("0.1.0");
  });

  it("enforces required .gitignore entries", () => {
    const gitignore = readFileSync(resolve(import.meta.dirname, "../../../.gitignore"), "utf8");
    for (const required of [
      "STRATEGY_STORYTELLING.md",
      "DISPATCH_DUO.md",
      "*.mp4",
      "work/",
      ".env",
    ]) {
      expect(gitignore).toContain(required);
    }
  });

  it("enforces strict TypeScript base config", () => {
    const tsconfig = JSON.parse(
      readFileSync(resolve(import.meta.dirname, "../../../tsconfig.base.json"), "utf8"),
    ) as { compilerOptions: Record<string, unknown> };
    expect(tsconfig.compilerOptions["strict"]).toBe(true);
    expect(tsconfig.compilerOptions["noUncheckedIndexedAccess"]).toBe(true);
  });

  it("forbids explicit any in eslint config", () => {
    const eslintConfig = readFileSync(
      resolve(import.meta.dirname, "../../../eslint.config.mjs"),
      "utf8",
    );
    expect(eslintConfig).toContain('"@typescript-eslint/no-explicit-any": "error"');
  });

  it("wires offline guardrails into Makefile check target", () => {
    const makefile = readFileSync(resolve(import.meta.dirname, "../../../Makefile"), "utf8");
    expect(makefile).toContain("check: guard typecheck lint test");
    expect(makefile).toContain("git ls-files '*.mp4'");
    expect(makefile).toContain("CYPHER[[:space:]]+5");
  });
});
