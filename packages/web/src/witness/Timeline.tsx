/**
 * Scrubbable 47-minute axis: events above, sterility resets below, breach
 * markers, the number of contaminated entities over time as a thin step
 * curve, and a draggable playhead.
 */
import { useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { mmss } from "../lib/time";
import type { RiskPoint } from "./story";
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
  onClearFocus?: () => void;
  /** What-if step: spread if the contact happened at each sample. */
  risk?: { points: RiskPoint[]; step: number; done: boolean } | null;
  /** What-if step: the simulated contact, draggable along the axis. */
  whatIf?: { t_ms: number; onDrop: (t: number) => void; invite: boolean } | null;
  /** Times of the console answer rows, drawn as blue marks. */
  answers?: number[];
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
  onClearFocus,
  risk,
  whatIf,
  answers = [],
}: Props) {
  const dur = model.duration;
  const track = useRef<HTMLDivElement>(null);
  const [ghost, setGhost] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const riskMax = Math.max(1, ...(risk?.points.map((p) => p.n) ?? [0]));
  const riskAt = (v: number): number | null => {
    if (!risk || risk.points.length === 0) return null;
    let best = risk.points[0]!;
    for (const p of risk.points) if (Math.abs(p.t_ms - v) < Math.abs(best.t_ms - v)) best = p;
    return best.n;
  };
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
          {mmss(t)} <span style={{ fontWeight: 400, fontSize: 13 }}>/ {mmss(dur)}</span>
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
                color: "var(--w-ink)",
                fontWeight: speed === s ? 600 : 400,
              }}
            >
              {s}×
            </button>
          ))}
        </div>
        {focus && (
          <button
            type="button"
            onClick={onClearFocus}
            style={{
              marginLeft: "auto",
              border: "1.5px solid var(--w-blue)",
              borderRadius: 999,
              background: "#FFFFFF",
              color: "var(--w-blue)",
              padding: "2px 10px",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {focus} ×
          </button>
        )}
      </div>

      {risk && (
        <div style={{ position: "relative", height: 30, marginBottom: 2 }} aria-hidden="true">
          <svg
            viewBox="0 0 1000 30"
            preserveAspectRatio="none"
            style={{ display: "block", width: "100%", height: 30 }}
          >
            {risk.points.map((p) => {
              const h = (p.n / riskMax) * 26;
              return (
                <rect
                  key={p.t_ms}
                  className="w-dotp"
                  x={((p.t_ms - risk.step / 2) / dur) * 1000}
                  y={30 - h}
                  width={(risk.step / dur) * 1000 * 0.82}
                  height={h}
                  fill="#C81E1E"
                  fillOpacity={0.2 + 0.55 * (p.n / riskMax)}
                />
              );
            })}
            {!risk.done && risk.points.length > 0 && (
              <line
                x1={x(risk.points.at(-1)!.t_ms)}
                y1="0"
                x2={x(risk.points.at(-1)!.t_ms)}
                y2="30"
                stroke="#1F45E0"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            )}
            <line
              x1="0"
              y1="29.5"
              x2="1000"
              y2="29.5"
              stroke="#C81E1E"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>
      )}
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
                stroke={mine(c.from, c.to) ? "#111111" : "#B0B0B0"}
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
        {answers.map((v, i) => (
          <span
            key={`a${i}`}
            aria-hidden="true"
            className="w-node"
            style={{
              position: "absolute",
              left: pct(v),
              top: 48,
              width: 8,
              height: 8,
              marginLeft: -4,
              borderRadius: "50%",
              background: v <= t ? "var(--w-blue)" : "#FFFFFF",
              border: "1.5px solid var(--w-blue)",
              boxSizing: "border-box",
              pointerEvents: "none",
            }}
          />
        ))}
        {whatIf && (
          <button
            type="button"
            aria-label={`Simulated contact at ${mmss(drag ?? whatIf.t_ms)}. Drag along the axis to move it.`}
            data-testid="whatif-handle"
            className={whatIf.invite && drag === null ? "w-pulse" : undefined}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag(whatIf.t_ms);
            }}
            onPointerMove={(e) => {
              if (drag !== null) setDrag(timeAt(e.clientX));
            }}
            onPointerUp={() => {
              if (drag !== null) whatIf.onDrop(Math.round(drag / 1000) * 1000);
              setDrag(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                e.stopPropagation();
                const d = (e.key === "ArrowRight" ? 1 : -1) * 30_000;
                whatIf.onDrop(Math.max(0, Math.min(dur, whatIf.t_ms + d)));
              }
            }}
            style={{
              position: "absolute",
              left: pct(drag ?? whatIf.t_ms),
              top: 10,
              width: 18,
              height: 18,
              marginLeft: -9,
              padding: 0,
              border: "2px dashed #C81E1E",
              background: "#FFFFFF",
              transform: "rotate(45deg)",
              boxShadow: "0 3px 8px -2px rgb(200 30 30 / 0.6)",
              cursor: drag !== null ? "grabbing" : "grab",
              touchAction: "none",
              zIndex: 2,
              transition: drag !== null ? "none" : "left .45s cubic-bezier(.3,0,.2,1)",
            }}
          >
            {drag !== null && (
              <span
                style={{
                  position: "absolute",
                  left: 20,
                  top: -30,
                  transform: "rotate(-45deg)",
                  transformOrigin: "left bottom",
                  whiteSpace: "nowrap",
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: "var(--w-red)",
                  background: "#FFFFFF",
                  padding: "2px 6px",
                  borderRadius: 6,
                  boxShadow: "0 0 0 1px rgb(200 30 30 / 0.3)",
                }}
              >
                {mmss(drag)}
                {riskAt(drag) !== null ? ` · ${riskAt(drag)} reached` : ""}
              </span>
            )}
          </button>
        )}
        {model.breaches
          .filter((b) => !(whatIf && b.virtual))
          .map((b) => (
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
      {risk && (
        <div style={{ marginTop: 6, fontSize: 12 }}>
          Red bars: entities reached if the contact happened at each moment.
        </div>
      )}
    </div>
  );
}
