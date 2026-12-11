/**
 * Scrubbable 47-minute axis: events above, sterility resets below, breach
 * markers, the number of contaminated entities over time as a thin step
 * curve, and a draggable playhead.
 */
import { useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { mmss } from "../lib/time";
import { activeAt, type TimeModel } from "./timeModel";

interface Props {
  model: TimeModel;
  t: number;
  focus: string | null;
  playing: boolean;
  speed: number;
  onSeek: (t: number) => void;
  onPlay: () => void;
  onPause: () => void;
  onSpeed: (s: number) => void;
}

const SPEEDS = [60, 240];

export function Timeline({
  model,
  t,
  focus,
  playing,
  speed,
  onSeek,
  onPlay,
  onPause,
  onSpeed,
}: Props) {
  const dur = model.duration;
  const track = useRef<HTMLDivElement>(null);
  const [ghost, setGhost] = useState<number | null>(null);
  const x = (v: number): string => ((v / dur) * 1000).toFixed(1);
  const pct = (v: number): string => `${((v / dur) * 100).toFixed(3)}%`;

  const marks = useMemo(() => {
    const step = dur > 30 * 60_000 ? 10 * 60_000 : 60_000;
    const out: number[] = [];
    for (let v = step; v < dur - step * 0.8; v += step) out.push(v);
    return out;
  }, [dur]);

  // Contaminated-entity count over time, sampled on 500 columns.
  const curve = useMemo(() => {
    const n = 500;
    const counts: number[] = [];
    for (let i = 0; i <= n; i++) counts.push(activeAt(model, (i / n) * dur).size);
    const max = Math.max(1, ...counts);
    const pts = counts.map(
      (c, i) => `${((i / n) * 1000).toFixed(1)},${(14 - (c / max) * 12).toFixed(1)}`,
    );
    return { d: `M0,14 L${pts.join(" L")} L1000,14 Z`, max };
  }, [model, dur]);

  const timeAt = (clientX: number): number => {
    const r = track.current?.getBoundingClientRect();
    if (!r) return t;
    return Math.max(0, Math.min(dur, ((clientX - r.left) / r.width) * dur));
  };
  const down = (e: RPointerEvent<HTMLDivElement>): void => {
    e.currentTarget.setPointerCapture(e.pointerId);
    onSeek(timeAt(e.clientX));
  };
  const move = (e: RPointerEvent<HTMLDivElement>): void => {
    const v = timeAt(e.clientX);
    setGhost(v);
    if (e.buttons === 1) onSeek(v);
  };

  const mine = (from: string, to: string): boolean =>
    focus !== null && (from === focus || to === focus);

  return (
    <div>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: "6px 12px",
          marginBottom: 8,
        }}
      >
        <button
          type="button"
          onClick={playing ? onPause : onPlay}
          aria-label={playing ? "Pause" : "Play the recording"}
          data-testid="timeline-play"
          style={{
            width: 36,
            height: 36,
            flex: "0 0 36px",
            borderRadius: "50%",
            border: 0,
            background: "#111111",
            display: "grid",
            placeItems: "center",
            boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.15), 0 6px 14px -6px rgb(17 17 17 / 0.6)",
          }}
        >
          {playing ? (
            <svg aria-hidden="true" width="10" height="12" viewBox="0 0 10 12">
              <rect x="0" y="0" width="3.5" height="12" fill="#FFFFFF" />
              <rect x="6.5" y="0" width="3.5" height="12" fill="#FFFFFF" />
            </svg>
          ) : (
            <svg
              aria-hidden="true"
              width="10"
              height="12"
              viewBox="0 0 10 12"
              style={{ marginLeft: 2 }}
            >
              <path d="M0 0 L10 6 L0 12 Z" fill="#FFFFFF" />
            </svg>
          )}
        </button>
        <div style={{ fontSize: 15, fontWeight: 500, minWidth: 104 }}>
          {mmss(t)} <span style={{ color: "var(--w-4)", fontWeight: 400 }}>/ {mmss(dur)}</span>
        </div>
        <div role="group" aria-label="Playback speed" style={{ display: "flex", gap: 2 }}>
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={speed === s}
              onClick={() => onSpeed(s)}
              style={{
                border: 0,
                borderRadius: 6,
                padding: "4px 8px",
                fontSize: 12.5,
                background: speed === s ? "#F0F0F0" : "transparent",
                color: speed === s ? "var(--w-ink)" : "var(--w-4)",
              }}
            >
              {s}×
            </button>
          ))}
        </div>
        <span
          style={{ marginLeft: "auto", fontSize: 12.5, color: "var(--w-4)", textAlign: "right" }}
        >
          Drag the axis · Space plays · ← → steps through events
        </span>
      </div>

      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="Video time"
        aria-valuemin={0}
        aria-valuemax={Math.round(dur / 1000)}
        aria-valuenow={Math.round(t / 1000)}
        aria-valuetext={mmss(t)}
        data-testid="timeline-track"
        onPointerDown={down}
        onPointerMove={move}
        onPointerLeave={() => setGhost(null)}
        style={{ position: "relative", cursor: "ew-resize", touchAction: "none" }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 1000 62"
          preserveAspectRatio="none"
          style={{ display: "block", width: "100%", height: 62 }}
        >
          <path
            d={curve.d}
            fill="#FAD4D0"
            stroke="#C81E1E"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
          <g transform="translate(0 16)">
            <line
              x1="0"
              y1="22"
              x2="1000"
              y2="22"
              stroke="#111111"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
            {model.contacts.map((c, i) => (
              <line
                key={i}
                x1={x(c.t_ms)}
                y1="6"
                x2={x(c.t_ms)}
                y2="20"
                stroke={mine(c.from, c.to) ? "#111111" : "#B8B8B8"}
                strokeOpacity={focus && !mine(c.from, c.to) ? 0.35 : 1}
                strokeWidth={mine(c.from, c.to) ? 1.6 : 1}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {model.resets.map((r, i) => (
              <line
                key={i}
                x1={x(r.t_ms)}
                y1="25"
                x2={x(r.t_ms)}
                y2="38"
                stroke={focus === r.entity ? "#1F45E0" : "#111111"}
                strokeOpacity={focus && focus !== r.entity ? 0.25 : 1}
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        </svg>
        {model.breaches.map((b) => (
          <button
            key={b.event_id}
            type="button"
            title={`${b.virtual ? "Simulated breach" : "Breach"} ${mmss(b.t_ms)}: ${b.source} → ${b.target}`}
            aria-label={`Jump to ${b.virtual ? "simulated breach" : "breach"} at ${mmss(b.t_ms)}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onSeek(b.t_ms)}
            style={{
              position: "absolute",
              left: pct(b.t_ms),
              top: 12,
              width: 14,
              height: 14,
              marginLeft: -7,
              padding: 0,
              border: b.virtual ? "1.5px dashed #C81E1E" : 0,
              background: b.virtual ? "#FFFFFF" : "#C81E1E",
              transform: "rotate(45deg)",
              boxShadow: "0 2px 5px -1px rgb(200 30 30 / 0.5)",
              cursor: "pointer",
            }}
          />
        ))}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 0,
            top: 16,
            bottom: 0,
            width: pct(t),
            background: "rgb(17 17 17 / 0.04)",
            pointerEvents: "none",
          }}
        />
        {ghost !== null && (
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              left: pct(ghost),
              top: 0,
              bottom: 0,
              width: 1,
              background: "rgb(17 17 17 / 0.25)",
              pointerEvents: "none",
            }}
          >
            <span
              style={{
                position: "absolute",
                top: -18,
                left: 4,
                fontSize: 11.5,
                color: "var(--w-3)",
                whiteSpace: "nowrap",
              }}
            >
              {mmss(ghost)}
            </span>
          </div>
        )}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: pct(t),
            top: 4,
            bottom: -4,
            width: 2,
            marginLeft: -1,
            background: "var(--w-red)",
            pointerEvents: "none",
          }}
        >
          <span
            style={{
              position: "absolute",
              left: -6,
              bottom: -7,
              width: 14,
              height: 14,
              borderRadius: "50%",
              background: "#FFFFFF",
              border: "2px solid var(--w-red)",
              boxSizing: "border-box",
              boxShadow: "0 2px 6px -1px rgb(17 17 17 / 0.35)",
            }}
          />
        </div>
      </div>

      <div
        style={{
          position: "relative",
          height: 16,
          fontSize: 12,
          color: "var(--w-4)",
          marginTop: 8,
        }}
      >
        <span style={{ position: "absolute", left: 0 }}>00:00</span>
        {marks.map((v) => (
          <span
            key={v}
            style={{ position: "absolute", left: pct(v), transform: "translateX(-50%)" }}
          >
            {mmss(v)}
          </span>
        ))}
        <span style={{ position: "absolute", right: 0 }}>{mmss(dur)}</span>
      </div>
      <div style={{ marginTop: 4, fontSize: 12, color: "var(--w-4)" }}>
        Pink curve: entities contaminated at each moment (max {curve.max}). Ticks:{" "}
        {model.contacts.length} contacts above, {model.resets.length} resets below
        {focus ? `; ${focus} in ink` : ""}.
      </div>
    </div>
  );
}
