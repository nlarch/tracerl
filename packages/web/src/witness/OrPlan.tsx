/**
 * The operating room plan with the contact graph drawn over it. Everything
 * is a function of the playhead time t; console answers are pinned in blue.
 */
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as RPointerEvent,
} from "react";
import type { SeedEntity, SeedPayload } from "../domain/schema";
import { mmss } from "../lib/time";
import { PLAN_H, PLAN_W, ZONES, curve, glyph, positions, stretchY } from "./layout";
import { contactPairs, isSterile, pairKey } from "./model";
import { activeAt, between, type Span, type TimeModel } from "./timeModel";

/** A console answer pinned on the plan: its order and the time it is drawn. */
export interface Mark {
  n: number;
  t_ms: number;
}

type P = { x: number; y: number };
const LABEL = {
  fontFamily: "'Archivo Variable', sans-serif",
  fontStretch: "68%",
  fontSize: 11,
  letterSpacing: "0.07em",
} as const;

const TILT = 3;

interface Props {
  seed: SeedPayload;
  model: TimeModel;
  t: number;
  /** Video milliseconds a flash stays visible. */
  window: number;
  /** Entities returned by the console query, pinned once t reaches them. */
  marks: Map<string, Mark>;
  focus: string | null;
  onFocus: (id: string | null) => void;
  /** Node to emphasise from outside (console row hover). */
  hint: string | null;
}

const StaticEdges = memo(function StaticEdges({
  pairs,
  at,
  focus,
}: {
  pairs: [string, string][];
  at: (id: string) => P;
  focus: string | null;
}) {
  return (
    <g>
      {pairs.map(([a, b], i) => {
        const on = focus !== null && (a === focus || b === focus);
        const dim = focus !== null && !on;
        return (
          <path
            key={`${a}|${b}`}
            className="w-draw"
            pathLength={1}
            d={curve(at(a), at(b))}
            fill="none"
            stroke={on ? "#111111" : "#BDBDBD"}
            strokeOpacity={dim ? 0.3 : 1}
            strokeWidth={on ? 1.4 : 1}
            style={{
              animationDelay: `${0.5 + i * 0.03}s`,
              transition: "stroke .3s, stroke-opacity .3s",
            }}
          />
        );
      })}
    </g>
  );
});

function statusOf(
  ent: SeedEntity,
  span: Span | undefined,
): { fill: string; stroke: string; ink: string; bold: boolean } {
  if (span && span.hop === 0)
    return { fill: "#C81E1E", stroke: "#C81E1E", ink: "#C81E1E", bold: true };
  if (span) return { fill: "#FAD4D0", stroke: "#C81E1E", ink: "#C81E1E", bold: true };
  if (isSterile(ent)) return { fill: "#111111", stroke: "#111111", ink: "#111111", bold: false };
  return { fill: "#FFFFFF", stroke: "#111111", ink: "#111111", bold: false };
}

export function OrPlan({ seed, model, t, window: win, marks, focus, onFocus, hint }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 470, vh: PLAN_H });
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (!e || e.contentRect.width === 0) return;
      const bw = e.contentRect.width;
      const bh = e.contentRect.height;
      const vh = Math.round(Math.min(760, Math.max(PLAN_H, (PLAN_W * bh) / bw)));
      let w = bw;
      let h = (bw * vh) / PLAN_W;
      if (h > bh) {
        h = bh;
        w = (bh * PLAN_W) / vh;
      }
      setSize({ w, h, vh });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { vh } = size;
  const pos = useMemo(
    () =>
      positions(
        seed.entities.map((e) => e.id),
        vh,
      ),
    [seed, vh],
  );
  const at = useMemo(() => {
    const fallback = { x: PLAN_W / 2, y: vh / 2 };
    return (id: string): P => pos.get(id) ?? fallback;
  }, [pos, vh]);
  const pairs = useMemo(() => contactPairs(seed.contacts), [seed]);
  const byId = useMemo(() => new Map(seed.entities.map((e) => [e.id, e])), [seed]);

  const active = activeAt(model, t);
  const recent = between(model.contacts, t - win, t);
  const resets = between(model.resets, t - win, t);
  const flashPairs = new Map<string, number>();
  for (const c of recent) {
    const k = pairKey(c.from, c.to);
    flashPairs.set(k, Math.max(flashPairs.get(k) ?? 0, 1 - (t - c.t_ms) / win));
  }
  const breachEdges = model.breaches.filter(
    (b) => b.t_ms <= t && active.get(b.target)?.breach === b.event_id,
  );

  const onMove = (e: RPointerEvent<HTMLDivElement>): void => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = tiltRef.current;
    const r = box.current?.getBoundingClientRect();
    if (!el || !r) return;
    const nx = (e.clientX - r.left) / r.width - 0.5;
    const ny = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(-ny * TILT).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${(nx * TILT * 1.3).toFixed(2)}deg`);
  };
  const onLeave = (): void => {
    tiltRef.current?.style.setProperty("--rx", "0deg");
    tiltRef.current?.style.setProperty("--ry", "0deg");
    setHover(null);
  };

  const hovered = hover ? byId.get(hover.id) : undefined;
  const hoveredSpan = hover ? active.get(hover.id) : undefined;
  const nextReset = hover
    ? model.resets.find((r) => r.entity === hover.id && r.t_ms > t)
    : undefined;
  const contactsOf = hover
    ? model.contacts.filter((c) => c.from === hover.id || c.to === hover.id).length
    : 0;

  return (
    <div
      ref={box}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      style={{ position: "absolute", inset: 0, perspective: 1500 }}
    >
      <div
        ref={tiltRef}
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: size.w,
          height: size.h,
          marginLeft: -size.w / 2,
          marginTop: -size.h / 2,
          transformStyle: "preserve-3d",
          transform: "rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg))",
          transition: "transform .5s cubic-bezier(.2,.7,.2,1)",
        }}
      >
        {/* Floor: the room. */}
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${PLAN_W} ${vh}`}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            overflow: "visible",
            pointerEvents: "none",
          }}
        >
          <defs>
            <pattern
              id="w-hatch"
              width="7"
              height="7"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line x1="0" y1="0" x2="0" y2="7" stroke="#E6E6E6" strokeWidth="2" />
            </pattern>
            <radialGradient id="w-foot">
              <stop offset="0" stopColor="#111111" stopOpacity="0.35" />
              <stop offset="1" stopColor="#111111" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect
            x="12"
            y="12"
            width="776"
            height={vh - 24}
            rx="8"
            fill="none"
            stroke="#111111"
            strokeOpacity="0.5"
            strokeDasharray="2 5"
          />
          <text x="26" y="33" style={LABEL} fill="#111111">
            NON-STERILE PERIMETER
          </text>
          {ZONES.map((z) => (
            <g key={z.id}>
              <rect
                x={z.x}
                y={stretchY(z.y, vh)}
                width={z.w}
                height={stretchY(z.y + z.h, vh) - stretchY(z.y, vh)}
                rx="6"
                fill="url(#w-hatch)"
                stroke="#111111"
                strokeOpacity="0.45"
              />
              <text x={z.x + 10} y={stretchY(z.y, vh) + 18} style={LABEL} fill="#111111">
                {z.label.toUpperCase()}
              </text>
            </g>
          ))}
          {seed.entities.map((e) => {
            const p = at(e.id);
            return <ellipse key={e.id} cx={p.x} cy={p.y} rx={9} ry={6} fill="url(#w-foot)" />;
          })}
        </svg>

        {/* Graph plane. */}
        <svg
          role="img"
          aria-label={`Contact graph at ${mmss(t)}: ${active.size} contaminated entities.`}
          viewBox={`0 0 ${PLAN_W} ${vh}`}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            overflow: "visible",
          }}
        >
          <defs>
            <filter id="w-soft" x="-50%" y="-50%" width="200%" height="200%">
              <feDropShadow
                dx="0"
                dy="1.5"
                stdDeviation="1.4"
                floodColor="#111111"
                floodOpacity="0.28"
              />
            </filter>
          </defs>
          <rect
            x="4"
            y="4"
            width="792"
            height={vh - 8}
            rx="10"
            fill="transparent"
            onClick={() => onFocus(null)}
          />
          <StaticEdges pairs={pairs} at={at} focus={focus} />
          {[...flashPairs].map(([k, a]) => {
            const [x, y] = k.split("|") as [string, string];
            return (
              <path
                key={`f${k}`}
                d={curve(at(x), at(y))}
                fill="none"
                stroke="#111111"
                strokeWidth={1 + 2 * a}
                strokeOpacity={0.15 + 0.75 * a}
              />
            );
          })}
          {breachEdges.map((b) => (
            <path
              key={`b${b.event_id}`}
              d={curve(at(b.source), at(b.target))}
              fill="none"
              stroke="#C81E1E"
              strokeWidth="2.6"
              strokeDasharray={b.virtual ? "6 4" : undefined}
            />
          ))}
          {[...active.values()]
            .filter((s) => s.hop > 0)
            .map((s) => {
              const d = curve(at(s.via), at(s.entity));
              const k = Math.min(1, (t - s.from) / (win * 0.5));
              return (
                <g key={`p${s.entity}${s.from}`}>
                  <path
                    d={d}
                    pathLength={1}
                    fill="none"
                    stroke="#C81E1E"
                    strokeWidth="1.9"
                    strokeDasharray="1"
                    strokeDashoffset={1 - k}
                  />
                  {k >= 1 && (
                    <circle r="2.8" fill="#C81E1E">
                      <animateMotion dur="1.8s" repeatCount="indefinite" path={d} />
                    </circle>
                  )}
                </g>
              );
            })}
          {[...active.values()]
            .filter((s) => t - s.from < win)
            .map((s) => {
              const p = at(s.entity);
              const a = (t - s.from) / win;
              return (
                <circle
                  key={`r${s.entity}${s.from}`}
                  cx={p.x}
                  cy={p.y}
                  r={10 + a * 30}
                  fill="none"
                  stroke="#C81E1E"
                  strokeWidth="1.6"
                  strokeOpacity={1 - a}
                />
              );
            })}
          {resets.map((r) => {
            const p = at(r.entity);
            const a = (t - r.t_ms) / win;
            return (
              <circle
                key={`z${r.entity}${r.t_ms}`}
                cx={p.x}
                cy={p.y}
                r={10 + a * 22}
                fill="none"
                stroke="#1F45E0"
                strokeWidth="1.6"
                strokeOpacity={1 - a}
              />
            );
          })}
          {seed.entities.map((ent, i) => {
            const p = at(ent.id);
            const s = statusOf(ent, active.get(ent.id));
            const pinned = (marks.get(ent.id)?.t_ms ?? Infinity) <= t;
            const lit = focus === ent.id || hint === ent.id || hover?.id === ent.id;
            const dim =
              focus !== null &&
              focus !== ent.id &&
              !pairs.some(
                ([a, b]) => (a === focus && b === ent.id) || (b === focus && a === ent.id),
              );
            return (
              <g
                key={ent.id}
                className="w-node"
                data-entity={ent.id}
                style={{
                  animationDelay: `${0.15 + i * 0.05}s`,
                  cursor: "pointer",
                  opacity: dim ? 0.35 : 1,
                  transition: "opacity .3s",
                }}
                onPointerEnter={(e) => {
                  const r = box.current?.getBoundingClientRect();
                  if (r) setHover({ id: ent.id, x: e.clientX - r.left, y: e.clientY - r.top });
                }}
                onPointerLeave={() => setHover(null)}
                onClick={() => onFocus(focus === ent.id ? null : ent.id)}
              >
                <circle cx={p.x} cy={p.y} r="20" fill="transparent" />
                {lit && (
                  <circle cx={p.x} cy={p.y} r="15" fill="none" stroke="#1F45E0" strokeWidth="1.5" />
                )}
                <path
                  d={glyph(ent.kind, p.x, p.y)}
                  fill={s.fill}
                  stroke={s.stroke}
                  strokeWidth="1.6"
                  filter="url(#w-soft)"
                  style={{ transition: "fill .35s, stroke .35s" }}
                />
                <text
                  x={p.x}
                  y={p.y + 25}
                  textAnchor="middle"
                  style={{
                    fontFamily: "'Archivo Variable', sans-serif",
                    fontStretch: "72%",
                    fontSize: 11.5,
                    fontWeight: s.bold || lit || pinned ? 700 : 400,
                    paintOrder: "stroke",
                    stroke: "#FFFFFF",
                    strokeWidth: 3,
                  }}
                  fill={lit || pinned ? "#1F45E0" : s.ink}
                >
                  {ent.id}
                </text>
              </g>
            );
          })}
          {[...marks].map(([id, m]) => {
            if (m.t_ms > t) return null;
            const p = at(id);
            return (
              <g key={`m${id}`} className="w-node" style={{ pointerEvents: "none" }}>
                <circle cx={p.x} cy={p.y} r="17" fill="none" stroke="#1F45E0" strokeWidth="2" />
                <circle cx={p.x + 14} cy={p.y - 14} r="8.5" fill="#1F45E0" />
                <text
                  x={p.x + 14}
                  y={p.y - 10.5}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  style={{
                    fontFamily: "'Archivo Variable', sans-serif",
                    fontSize: 10.5,
                    fontWeight: 700,
                  }}
                >
                  {m.n}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {hover && hovered && (
        <div
          className="w-plate w-rise"
          role="tooltip"
          style={{
            position: "absolute",
            left: Math.min(hover.x + 16, (box.current?.clientWidth ?? 600) - 250),
            top: Math.max(8, hover.y - 20),
            width: 234,
            padding: "12px 14px",
            fontSize: 13,
            pointerEvents: "none",
            zIndex: 5,
          }}
        >
          <div style={{ fontWeight: 600, fontSize: 14 }}>{hovered.id}</div>
          <div style={{ color: "var(--w-3)" }}>
            {hovered.role} · {hovered.kind}
          </div>
          <div
            style={{
              marginTop: 8,
              color: hoveredSpan ? "var(--w-red)" : "var(--w-ink)",
              fontWeight: 500,
            }}
          >
            {hoveredSpan
              ? hoveredSpan.hop === 0
                ? `Breached at ${mmss(hoveredSpan.from)} by ${hoveredSpan.via}`
                : `Contaminated at ${mmss(hoveredSpan.from)} via ${hoveredSpan.via}, hop ${hoveredSpan.hop}`
              : isSterile(hovered)
                ? `Sterile at ${mmss(t)}`
                : "Non-sterile"}
          </div>
          <div style={{ marginTop: 4, color: "var(--w-3)" }}>
            {contactsOf} contacts · {hovered.reset_ms.length} resets
            {nextReset ? ` · next reset ${mmss(nextReset.t_ms)}` : ""}
          </div>
          <div style={{ marginTop: 8, color: "var(--w-blue)", fontSize: 12.5 }}>
            {focus === hovered.id ? "Click to release" : "Click to follow its contacts"}
          </div>
        </div>
      )}
    </div>
  );
}

const STATE_KEY: [string, string, string, string][] = [
  ["Actor", "Non-sterile", "#FFFFFF", "#111111"],
  ["Equipment", "Breach", "#C81E1E", "#C81E1E"],
  ["Equipment", "Spread", "#FAD4D0", "#C81E1E"],
];

const KIND_KEY: [string, string, string][] = [
  ["Actor", "Actor", "Actor"],
  ["Equipment", "Equip.", "Equipment"],
  ["Instrument", "Instr.", "Instrument"],
];

export function PlanKey() {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "4px 14px",
        fontSize: 12,
        color: "var(--w-ink)",
      }}
    >
      {STATE_KEY.map(([kind, label, fill, stroke]) => (
        <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <svg aria-hidden="true" width="12" height="12" viewBox="-9 -9 18 18">
            <path
              d={glyph(kind, 0, 0)}
              fill={fill}
              stroke={stroke}
              strokeWidth="1.8"
              transform="scale(0.8)"
            />
          </svg>
          {label}
        </span>
      ))}
      <span
        style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
        title="Sterility reset (re-glove, re-drape, or instrument replacement)"
      >
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 14 14">
          <circle cx="7" cy="7" r="5.2" fill="none" stroke="#1F45E0" strokeWidth="1.8" />
        </svg>
        Reset
      </span>
      <span
        aria-hidden="true"
        style={{ width: 1, height: 11, background: "var(--w-line)", margin: "0 2px" }}
      />
      {KIND_KEY.map(([kind, label, title]) => (
        <span
          key={kind}
          title={title}
          style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
        >
          <svg aria-hidden="true" width="12" height="12" viewBox="-9 -9 18 18">
            <path
              d={glyph(kind, 0, 0)}
              fill="#111111"
              stroke="#111111"
              strokeWidth="1.6"
              transform="scale(0.75)"
            />
          </svg>
          {label}
        </span>
      ))}
    </div>
  );
}
