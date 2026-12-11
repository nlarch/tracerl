import { useMemo } from "react";
import { mmss } from "../lib/time";
import type { SeedPayload } from "../domain/schema";
import { resetTimes } from "./model";

export function Timeline({ seed, cursorMs }: { seed: SeedPayload; cursorMs: number }) {
  const dur = seed.cartridge.duration_ms;
  const x = (t: number): string => ((t / dur) * 1000).toFixed(1);
  const resets = useMemo(() => resetTimes(seed), [seed]);
  const marks = useMemo(() => {
    const step = dur > 30 * 60_000 ? 10 * 60_000 : 60_000;
    const out: number[] = [];
    for (let t = step; t < dur - step * 0.8; t += step) out.push(t);
    return out;
  }, [dur]);
  const pct = `${((cursorMs / dur) * 100).toFixed(2)}%`;
  const cameras = [...new Set(seed.events.flatMap((e) => e.camera.split("")))].sort().join(" + ");

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 6,
          fontSize: 12.5,
          color: "var(--w-3)",
        }}
      >
        <span>
          {seed.events.length} events above the axis, {resets.length} sterility resets below
        </span>
        <span>cameras {cameras}</span>
      </div>
      <div style={{ position: "relative" }}>
        <svg
          aria-hidden="true"
          viewBox="0 0 1000 44"
          preserveAspectRatio="none"
          style={{ display: "block", width: "100%", height: 44 }}
        >
          <line
            x1="0"
            y1="22"
            x2="1000"
            y2="22"
            stroke="#111111"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
          {seed.events.map((e) => (
            <line
              key={e.id}
              x1={x(e.t_ms)}
              y1="6"
              x2={x(e.t_ms)}
              y2="20"
              stroke="#A8A8A8"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {resets.map((t, i) => (
            <line
              key={i}
              x1={x(t)}
              y1="25"
              x2={x(t)}
              y2="38"
              stroke="#111111"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        <div
          aria-hidden="true"
          className="w-sweep"
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            bottom: 0,
            width: pct,
            background: "rgb(200 30 30 / 0.07)",
          }}
        />
        <div
          aria-hidden="true"
          className="w-sweep"
          style={{
            position: "absolute",
            left: pct,
            top: -6,
            bottom: -6,
            width: 2,
            marginLeft: -1,
            background: "var(--w-red)",
          }}
        />
      </div>
      <div
        style={{
          position: "relative",
          height: 16,
          fontSize: 12,
          color: "var(--w-4)",
          marginTop: 4,
        }}
      >
        <span style={{ position: "absolute", left: 0 }}>00:00</span>
        {marks.map((t) => (
          <span
            key={t}
            style={{
              position: "absolute",
              left: `${(t / dur) * 100}%`,
              transform: "translateX(-50%)",
            }}
          >
            {mmss(t)}
          </span>
        ))}
        <span style={{ position: "absolute", right: 0 }}>{mmss(dur)}</span>
      </div>
    </div>
  );
}
