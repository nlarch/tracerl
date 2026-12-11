/**
 * The what-if step: the recorded contact (non-sterile circulator touching the
 * draped robot) replayed at another moment, and the risk profile, i.e. how
 * far that contact would spread if it happened at each point of the video.
 * Every number here is computed in the tab by the same causal pass.
 */
import { useEffect, useRef, useState } from "react";
import { runCausal } from "../domain/analysis";
import type { Scenario } from "../domain/oracle";
import type { LoadedCartridge } from "../db/wasmClient";
import { deriveIncident } from "./model";

export const EMPTY: Scenario = { cut: [], virtual_resets: [] };
/** Same values as STRESS_038_VIRTUAL_BREACH in components/Headline.tsx (the
 * explorer's preset); repeated here so this module stays free of JSX. */
const STRESS_038_VIRTUAL_BREACH = {
  event_id: "038-whatif-mako-2240",
  source: "circulator",
  target: "mako_robot",
  t_ms: 1_360_000,
} as const;
const SOURCE = STRESS_038_VIRTUAL_BREACH.source;
const TARGET = STRESS_038_VIRTUAL_BREACH.target;

export const whatIfId = (caseId: string): string =>
  caseId === "038" ? STRESS_038_VIRTUAL_BREACH.event_id : `${caseId}-whatif`;

export function whatIf(caseId: string, t_ms: number): Scenario {
  return {
    ...EMPTY,
    virtual_breaches: [{ event_id: whatIfId(caseId), source: SOURCE, target: TARGET, t_ms }],
  };
}

export function hasWhatIf(c: Pick<LoadedCartridge, "seed">): boolean {
  const ids = new Set(c.seed.entities.map((e) => e.id));
  return ids.has(SOURCE) && ids.has(TARGET);
}

export interface RiskPoint {
  t_ms: number;
  /** Entities contaminated downstream if the contact happened at t_ms. */
  n: number;
}
export interface Risk {
  points: RiskPoint[];
  /** Number of samples planned. */
  total: number;
  /** Wall time spent in the causal pass so far. */
  ms: number;
  done: boolean;
}

export const RISK_STEP_MS = 30_000;

export function spreadAt(c: Pick<LoadedCartridge, "id" | "engine" | "seed">, t_ms: number): number {
  const a = runCausal(c.engine, c.seed, whatIf(c.id, t_ms));
  return deriveIncident(c.seed, a, whatIfId(c.id))?.downstream.length ?? 0;
}

/** Default moment: 22:40 on 038 (before resection), else the first peak. */
export function defaultWhatIf(c: Pick<LoadedCartridge, "id">, risk: Risk): number | null {
  if (c.id === "038") return STRESS_038_VIRTUAL_BREACH.t_ms;
  if (!risk.done || risk.points.length === 0) return null;
  const max = Math.max(...risk.points.map((p) => p.n));
  if (max === 0) return null;
  return (risk.points.find((p) => p.n === max)?.t_ms ?? 0) + 10_000;
}

/** Computes the profile in small chunks so the strip fills in as it runs. */
export function useRisk(c: LoadedCartridge, enabled: boolean): Risk {
  const dur = c.seed.cartridge.duration_ms;
  const total = Math.floor((dur - 1) / RISK_STEP_MS);
  const [risk, setRisk] = useState<Risk>({ points: [], total, ms: 0, done: false });

  useEffect(() => {
    setRisk({ points: [], total, ms: 0, done: false });
  }, [c, total]);

  const acc = useRef<Risk>({ points: [], total, ms: 0, done: false });
  useEffect(() => {
    acc.current = { points: [], total, ms: 0, done: false };
  }, [c, total]);

  useEffect(() => {
    if (!enabled) return;
    let timer = 0;
    const tick = (): void => {
      const r = acc.current;
      if (r.done) return;
      const t0 = performance.now();
      let i = r.points.length;
      const points = r.points.slice();
      while (i < total && performance.now() - t0 < 24) {
        const t_ms = (i + 1) * RISK_STEP_MS;
        points.push({ t_ms, n: spreadAt(c, t_ms) });
        i++;
      }
      acc.current = { points, total, ms: r.ms + performance.now() - t0, done: i >= total };
      setRisk(acc.current);
      if (!acc.current.done) timer = window.setTimeout(tick, 16);
    };
    timer = window.setTimeout(tick, 60);
    return () => window.clearTimeout(timer);
  }, [c, enabled, total]);

  return risk;
}
