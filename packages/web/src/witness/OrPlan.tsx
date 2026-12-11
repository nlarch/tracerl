/**
 * The operating room as a small architectural model: the room plan lies on
 * the floor, the contact graph floats on a glass plane above it, each node on
 * a stem over its footprint. Everything is a function of the playhead time t.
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

export type PlanView = "plan" | "model";

type P = { x: number; y: number };
const LABEL = {
  fontFamily: "'Archivo Variable', sans-serif",
  fontStretch: "68%",
  fontSize: 11,
  letterSpacing: "0.07em",
} as const;

const VIEW = {
  plan: { ax: 0, az: 0, sc: 1, lift: 16, tilt: 3 },
  model: { ax: 50, az: -18, sc: 1.1, lift: 58, tilt: 5 },
} as const;

interface Props {
  seed: SeedPayload;
  model: TimeModel;
  t: number;
  /** Video milliseconds a flash stays visible. */
  window: number;
  view: PlanView;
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
  if (isSterile(ent)) return { fill: "#111111", stroke: "#111111", ink: "#3A3A3A", bold: false };
  return { fill: "#FFFFFF", stroke: "#111111", ink: "#3A3A3A", bold: false };
}

export function OrPlan({ seed, model, t, window: win, view, focus, onFocus, hint }: Props) {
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
  const v = VIEW[view];
  const sx = size.w / PLAN_W;
  const sy = size.h / vh;

  const onMove = (e: RPointerEvent<HTMLDivElement>): void => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = tiltRef.current;
    const r = box.current?.getBoundingClientRect();
    if (!el || !r) return;
    const nx = (e.clientX - r.left) / r.width - 0.5;
    const ny = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(-ny * v.tilt).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${(nx * v.tilt * 1.3).toFixed(2)}deg`);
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
      style={{ position: "absolute", inset: 0, perspective: 1500, perspectiveOrigin: "50% 35%" }}
    >
      <div
        ref={tiltRef}
        className="w-model"
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: size.w,
          height: size.h,
          marginLeft: -size.w / 2,
          marginTop: -size.h / 2,
          transformStyle: "preserve-3d",
          transform: `rotateX(calc(${v.ax}deg + var(--rx, 0deg))) rotateY(var(--ry, 0deg)) rotateZ(${v.az}deg) scale(${v.sc})`,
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
            fill="#FFFFFF"
            fillOpacity={view === "model" ? 1 : 0}
            stroke="#B5B5B5"
            strokeDasharray="2 5"
            style={{ transition: "fill-opacity .6s" }}
          />
          <text x="26" y="33" style={LABEL} fill="#8C8C8C">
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
              <text x={z.x + 10} y={stretchY(z.y, vh) + 18} style={LABEL} fill="#5A5A5A">
                {z.label.toUpperCase()}
              </text>
            </g>
          ))}
          {seed.entities.map((e) => {
            const p = at(e.id);
            return (
              <ellipse
                key={e.id}
                cx={p.x}
                cy={p.y}
                rx={view === "model" ? 14 : 9}
                ry={view === "model" ? 9 : 6}
                fill="url(#w-foot)"
              />
            );
          })}
        </svg>

        {/* Stems from footprint to node. */}
        {seed.entities.map((e) => {
          const p = at(e.id);
          return (
            <div
              key={e.id}
              aria-hidden="true"
              style={{
                position: "absolute",
                left: p.x * sx,
                top: p.y * sy,
                width: 1,
                height: v.lift,
                background: "linear-gradient(#111111aa, #11111122)",
                transformOrigin: "top center",
                transform: "rotateX(90deg)",
                transition: "height .9s cubic-bezier(.3,0,.2,1)",
                pointerEvents: "none",
              }}
            />
          );
        })}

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
            transform: `translateZ(${v.lift}px)`,
            transition: "transform .9s cubic-bezier(.3,0,.2,1)",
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
            fill="#FFFFFF"
            fillOpacity={view === "model" ? 0.28 : 0}
            stroke="#1F45E0"
            strokeOpacity={view === "model" ? 0.25 : 0}
            style={{ transition: "fill-opacity .6s, stroke-opacity .6s" }}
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
                    fontWeight: s.bold || lit ? 700 : 400,
                    paintOrder: "stroke",
                    stroke: "#FFFFFF",
                    strokeWidth: 3,
                  }}
                  fill={lit ? "#1F45E0" : s.ink}
                >
                  {ent.id}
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

const KEY: [string, string, string, string][] = [
  ["Actor", "Actor", "#111111", "#111111"],
  ["Equipment", "Equipment", "#111111", "#111111"],
  ["Instrument", "Instrument", "#111111", "#111111"],
  ["Actor", "Non-sterile", "#FFFFFF", "#111111"],
  ["Equipment", "Breached", "#C81E1E", "#C81E1E"],
  ["Equipment", "Contaminated", "#FAD4D0", "#C81E1E"],
];

export function PlanKey() {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "4px 16px",
        fontSize: 12.5,
        color: "var(--w-3)",
      }}
    >
      {KEY.map(([kind, label, fill, stroke]) => (
        <span key={label} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <svg aria-hidden="true" width="14" height="14" viewBox="-9 -9 18 18">
            <path
              d={glyph(kind, 0, 0)}
              fill={fill}
              stroke={stroke}
              strokeWidth="1.6"
              transform="scale(0.8)"
            />
          </svg>
          {label}
        </span>
      ))}
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <svg aria-hidden="true" width="18" height="10" viewBox="0 0 18 10">
          <path d="M1 7 Q9 1 17 7" fill="none" stroke="#111111" strokeWidth="2.2" />
        </svg>
        Contact now
      </span>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
          <circle cx="7" cy="7" r="5.5" fill="none" stroke="#1F45E0" strokeWidth="1.6" />
        </svg>
        Sterility reset
      </span>
    </div>
  );
}
