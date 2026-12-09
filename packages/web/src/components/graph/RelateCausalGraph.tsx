import { useMemo, useState } from "react";
import type { Analysis } from "../../domain/analysis";
import type { Scenario } from "../../domain/oracle";
import type { SeedPayload } from "../../domain/schema";
import { shortEntityLabel } from "../../lib/labels";
import { mmss } from "../../lib/time";
import type { SpatialHop } from "../spatial/sceneSpec";

interface RelateCausalGraphProps {
  seed: SeedPayload;
  analysis: Analysis;
  scenario: Scenario;
  currentTimeMs: number;
  chainHops: SpatialHop[];
  activeStepIndex: number;
  activeEdge: { fromId: string; toId: string; isBreach: boolean; eventId?: string } | null;
  selectedEventId: string | null;
  highlightEventIds?: Set<string>;
  onSelectEvent: (eventId: string) => void;
  onSelectEntity: (entityId: string) => void;
}

type NodeTone = "breach" | "contaminated" | "nonsterile" | "actor" | "equipment" | "reset";

interface GraphNode {
  id: string;
  label: string;
  shortCode: string;
  kind: string;
  tone: NodeTone;
  hop: number | null;
  resets: number;
  x: number;
  y: number;
  r: number;
  active: boolean;
}

interface GraphEdge {
  id: string;
  eventId: string;
  from: string;
  to: string;
  kind: "breach" | "propagation" | "cut" | "context";
  label: string;
  selected: boolean;
  curveOffset: number;
}

const NODE_PALETTE: Record<NodeTone, { fill: string; stroke: string; ink: string }> = {
  breach: { fill: "#FDECEB", stroke: "#D63D2E", ink: "#9F1D12" },
  contaminated: { fill: "#FEF5E7", stroke: "#C97A16", ink: "#8A5108" },
  nonsterile: { fill: "#ECEEF2", stroke: "#4A515B", ink: "#1F242B" },
  actor: { fill: "#EBF1FE", stroke: "#3B62C4", ink: "#24428F" },
  equipment: { fill: "#EBF7F0", stroke: "#2E7D52", ink: "#1B5636" },
  reset: { fill: "#EBF7F0", stroke: "#2E7D52", ink: "#1B5636" },
};

function monogramOf(label: string): string {
  const words = label.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0]![0]}${words[1]![0]}`.toUpperCase();
  return label.slice(0, 2).toUpperCase();
}

/**
 * Pure mathematical circular graph visualization modeled after Neo4j / Relate graph grammar.
 * Crisp circular nodes, clean directed edges, zero React Flow boxes or watermarks.
 */
export function RelateCausalGraph({
  seed,
  analysis,
  scenario,
  currentTimeMs,
  chainHops,
  activeStepIndex,
  activeEdge,
  selectedEventId,
  highlightEventIds,
  onSelectEvent,
  onSelectEntity,
}: RelateCausalGraphProps) {
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null);

  const { nodes, edges, canvasW, canvasH } = useMemo(() => {
    const entById = new Map(seed.entities.map((e) => [e.id, e]));
    const cutSet = new Set(scenario.cut);

    const breachOrigins = new Set<string>();
    const breachTargets = new Set<string>();
    const contaminatedHop = new Map<string, number>();

    for (const b of analysis.breaches) {
      breachOrigins.add(b.source);
      breachTargets.add(b.target);
    }
    for (const c of analysis.contaminated) {
      const hop = c.witness_chain.length - 1;
      contaminatedHop.set(c.entity, Math.min(hop, contaminatedHop.get(c.entity) ?? hop));
      if (c.breach_source) breachOrigins.add(c.breach_source);
    }

    const activeIds = new Set<string>();
    for (const id of breachOrigins) activeIds.add(id);
    for (const id of breachTargets) activeIds.add(id);
    for (const c of analysis.contaminated) {
      for (const p of c.witness_path) activeIds.add(p);
    }
    for (const h of chainHops) {
      activeIds.add(h.fromId);
      activeIds.add(h.toId);
    }
    if (activeEdge) {
      activeIds.add(activeEdge.fromId);
      activeIds.add(activeEdge.toId);
    }

    // Aggregate physical contacts so we can show real connected 1-hop context
    const pairContacts = new Map<string, { a: string; b: string; count: number; latestEventId: string }>();
    const degree = new Map<string, number>();
    for (const c of seed.contacts) {
      const key = c.from < c.to ? `${c.from}|${c.to}` : `${c.to}|${c.from}`;
      const existing = pairContacts.get(key);
      if (!existing) {
        pairContacts.set(key, { a: c.from, b: c.to, count: 1, latestEventId: c.event_id });
      } else {
        existing.count += 1;
        existing.latestEventId = c.event_id;
      }
      degree.set(c.from, (degree.get(c.from) ?? 0) + 1);
      degree.set(c.to, (degree.get(c.to) ?? 0) + 1);
    }

    const displayIds = new Set<string>(activeIds);

    // Add strongest connected neighbors (up to 7 total nodes for calm mathematical clarity)
    const neighborScores = new Map<string, number>();
    for (const pair of pairContacts.values()) {
      if (activeIds.has(pair.a) && !activeIds.has(pair.b)) {
        neighborScores.set(pair.b, (neighborScores.get(pair.b) ?? 0) + pair.count);
      } else if (activeIds.has(pair.b) && !activeIds.has(pair.a)) {
        neighborScores.set(pair.a, (neighborScores.get(pair.a) ?? 0) + pair.count);
      }
    }
    const topNeighbors = [...neighborScores.entries()]
      .sort((x, y) => y[1] - x[1])
      .map(([id]) => id);

    const maxNodes = Math.max(activeIds.size, 6);
    for (const id of topNeighbors) {
      if (displayIds.size >= maxNodes) break;
      displayIds.add(id);
    }

    if (displayIds.size === 0) {
      const topByDegree = [...degree.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([id]) => id);
      for (const id of topByDegree) displayIds.add(id);
    }

    // Assign topological columns cleanly
    const colOf = new Map<string, number>();
    for (const id of displayIds) {
      const ent = entById.get(id);
      if (breachOrigins.has(id) || (ent && !ent.sterile_field && ent.sterile_from_ms === null)) {
        colOf.set(id, 0);
      } else if (breachTargets.has(id) || contaminatedHop.get(id) === 0) {
        colOf.set(id, 1);
      } else if (contaminatedHop.has(id)) {
        colOf.set(id, Math.min(4, (contaminatedHop.get(id) ?? 1) + 1));
      } else {
        // Connected sterile context neighbor
        const touchesTarget = [...pairContacts.values()].some(
          (p) => (p.a === id && breachTargets.has(p.b)) || (p.b === id && breachTargets.has(p.a)),
        );
        colOf.set(id, touchesTarget ? 2 : 3);
      }
    }

    // Normalize column indices to dense 0..K-1
    const distinctCols = [...new Set(colOf.values())].sort((a, b) => a - b);
    const denseCol = new Map(distinctCols.map((c, idx) => [c, idx]));
    const columns = new Map<number, string[]>();
    for (const id of displayIds) {
      const c = denseCol.get(colOf.get(id) ?? 0) ?? 0;
      const list = columns.get(c) ?? [];
      list.push(id);
      columns.set(c, list);
    }

    const W = 780;
    const maxColSize = Math.max(1, ...[...columns.values()].map((arr) => arr.length));
    const denseColMode = maxColSize >= 4;
    const rowSpacing = denseColMode ? 88 : 114;
    const H = Math.max(360, maxColSize * rowSpacing + 56);
    const padX = 96;
    const colCount = Math.max(1, distinctCols.length);
    const colStep = colCount > 1 ? (W - padX * 2) / (colCount - 1) : 0;

    const currentHop = chainHops[Math.min(activeStepIndex, Math.max(0, chainHops.length - 1))];
    const activeHighlightNodes = new Set<string>();
    if (currentHop) {
      activeHighlightNodes.add(currentHop.fromId);
      activeHighlightNodes.add(currentHop.toId);
    } else if (activeEdge) {
      activeHighlightNodes.add(activeEdge.fromId);
      activeHighlightNodes.add(activeEdge.toId);
    }

    const builtNodes: GraphNode[] = [];
    for (let cIdx = 0; cIdx < colCount; cIdx++) {
      const ids = (columns.get(cIdx) ?? []).sort((a, b) => (degree.get(b) ?? 0) - (degree.get(a) ?? 0));
      const baseX = colCount === 1 ? W / 2 : padX + cIdx * colStep;
      const spanY = ids.length <= 1 ? 0 : (ids.length - 1) * rowSpacing;
      const startY = H / 2 - spanY / 2 - 6;
      ids.forEach((id, rowIdx) => {
        const ent = entById.get(id);
        const label = shortEntityLabel(id, ent?.label);
        const hop = contaminatedHop.get(id) ?? null;
        const resets = ent?.reset_ms.length ?? 0;
        const resetActive = Boolean(ent?.reset_ms.some((rt) => rt <= currentTimeMs && rt > 0));
        const isOrigin = breachOrigins.has(id);
        const isTarget = breachTargets.has(id);

        let tone: NodeTone = ent?.kind === "Actor" ? "actor" : "equipment";
        if (isTarget) tone = "breach";
        else if (hop !== null && hop > 0) tone = "contaminated";
        else if (isOrigin || (ent && !ent.sterile_field && ent.sterile_from_ms === null)) tone = "nonsterile";
        else if (resetActive && resets > 0) tone = "reset";

        const isKey = isOrigin || isTarget || (hop !== null && hop > 0);
        const radius = denseColMode ? (isKey ? 21 : 18) : isKey ? 27 : 22;
        const staggerX = ids.length >= 4 ? (rowIdx % 2 === 0 ? -18 : 18) : 0;
        builtNodes.push({
          id,
          label,
          shortCode: hop !== null && hop > 0 ? `H${hop}` : isTarget ? "!" : monogramOf(label),
          kind: ent?.kind ?? "Entity",
          tone,
          hop,
          resets,
          x: baseX + staggerX,
          y: ids.length === 1 ? H / 2 - 6 : startY + rowIdx * rowSpacing,
          r: radius,
          active: activeHighlightNodes.has(id),
        });
      });
    }

    const builtEdges: GraphEdge[] = [];
    const primaryPairs = new Set<string>();

    const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

    // 1. Causal chain edges (multi-hop or breach origins)
    const causalEdgesSource: { id: string; from: string; to: string; t_ms: number; hop: number }[] = [];
    if (chainHops.length > 0 && chainHops.some((h) => h.hop > 0)) {
      for (const h of chainHops) {
        causalEdgesSource.push({ id: h.id, from: h.fromId, to: h.toId, t_ms: h.t_ms, hop: h.hop });
      }
    } else {
      for (const b of analysis.breaches) {
        causalEdgesSource.push({ id: b.event_id, from: b.source, to: b.target, t_ms: b.t_ms, hop: 0 });
      }
    }

    // Group parallel edges between same node pair so labels never overlap
    const causalGrouped = new Map<string, typeof causalEdgesSource>();
    for (const ce of causalEdgesSource) {
      if (!displayIds.has(ce.from) || !displayIds.has(ce.to)) continue;
      const k = pairKey(ce.from, ce.to);
      const list = causalGrouped.get(k) ?? [];
      list.push(ce);
      causalGrouped.set(k, list);
      primaryPairs.add(k);
    }

    for (const group of causalGrouped.values()) {
      group.sort((a, b) => a.t_ms - b.t_ms);
      const latest = group[group.length - 1]!;
      const isCut = cutSet.has(latest.id);
      const isSelected = group.some((g) => g.id === selectedEventId || highlightEventIds?.has(g.id));
      const kind: GraphEdge["kind"] = isCut ? "cut" : latest.hop === 0 ? "breach" : "propagation";
      const label =
        group.length > 1
          ? `${mmss(latest.t_ms)} · ${kind === "breach" ? "Breach" : `Hop ${latest.hop}`} (+${group.length - 1})`
          : `${mmss(latest.t_ms)} · ${kind === "cut" ? "Cut" : kind === "breach" ? "Breach" : `Hop ${latest.hop}`}`;

      builtEdges.push({
        id: `causal-${latest.id}`,
        eventId: latest.id,
        from: latest.from,
        to: latest.to,
        kind,
        label,
        selected: isSelected,
        curveOffset: group.length > 1 ? -14 : 0,
      });
    }

    // 2. Context :CONTACT edges between displayed entities
    for (const pair of pairContacts.values()) {
      if (!displayIds.has(pair.a) || !displayIds.has(pair.b)) continue;
      const k = pairKey(pair.a, pair.b);
      if (primaryPairs.has(k)) continue;
      builtEdges.push({
        id: `ctx-${k}`,
        eventId: pair.latestEventId,
        from: pair.a,
        to: pair.b,
        kind: "context",
        label: `×${pair.count}`,
        selected: pair.latestEventId === selectedEventId,
        curveOffset: 0,
      });
    }

    return { nodes: builtNodes, edges: builtEdges, canvasW: W, canvasH: H };
  }, [seed, analysis, scenario.cut, currentTimeMs, chainHops, activeStepIndex, activeEdge, selectedEventId, highlightEventIds]);

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  return (
    <div
      className="relative flex h-full min-h-[360px] w-full items-center justify-center rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-2"
      data-testid="relate-causal-graph"
    >
      <svg
        viewBox={`0 0 ${canvasW} ${canvasH}`}
        className="h-auto max-h-[520px] w-full select-none"
        role="img"
        aria-label="Relate causal contact graph with circular entity nodes and directed contact edges"
      >
        <defs>
          <marker id="g-arrow-breach" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 9.5 5 L 0 9 z" fill="#D63D2E" />
          </marker>
          <marker id="g-arrow-prop" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 1 L 9.5 5 L 0 9 z" fill="#C97A16" />
          </marker>
          <marker id="g-arrow-ctx" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#B6BDC8" />
          </marker>
        </defs>

        {/* Edges */}
        {edges.map((e) => {
          const a = nodeById.get(e.from);
          const b = nodeById.get(e.to);
          if (!a || !b) return null;

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 1;
          const ux = dx / dist;
          const uy = dy / dist;

          const x1 = a.x + ux * (a.r + 3);
          const y1 = a.y + uy * (a.r + 3);
          const x2 = b.x - ux * (b.r + (e.kind === "context" ? 5 : 7));
          const y2 = b.y - uy * (b.r + (e.kind === "context" ? 5 : 7));

          // Subtle arc for visual clarity when edges cross horizontally
          const nx = -uy;
          const ny = ux;
          const autoBow = e.kind === "context" && Math.abs(dy) < 16 ? 22 : e.curveOffset;
          const cx = (x1 + x2) / 2 + nx * autoBow;
          const cy = (y1 + y2) / 2 + ny * autoBow;
          const lx = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
          const ly = 0.25 * y1 + 0.5 * cy + 0.25 * y2;

          const isConnectedHover = hoveredNode === e.from || hoveredNode === e.to || hoveredEdge === e.id;
          const dimmedByHover = Boolean(hoveredNode && !isConnectedHover);
          const isCausal = e.kind !== "context";
          const stroke =
            e.kind === "breach"
              ? "#D63D2E"
              : e.kind === "propagation"
                ? "#C97A16"
                : e.kind === "cut"
                  ? "#64748B"
                  : isConnectedHover
                    ? "#015E87"
                    : "#CFD5DE";

          const labelW = Math.max(30, e.label.length * 6.2 + 12);
          const pathD = `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
          const svgPathId = `causal-edge-path-${e.id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

          return (
            <g
              key={e.id}
              className="cursor-pointer"
              style={{ opacity: dimmedByHover ? 0.22 : 1, transition: "opacity 180ms ease" }}
              onClick={() => onSelectEvent(e.eventId)}
              onMouseEnter={() => setHoveredEdge(e.id)}
              onMouseLeave={() => setHoveredEdge(null)}
            >
              {/* Wide invisible click target */}
              <path d={pathD} fill="none" stroke="transparent" strokeWidth={14} />

              <path
                id={svgPathId}
                d={pathD}
                fill="none"
                stroke={stroke}
                strokeWidth={e.selected ? 2.5 : isCausal ? 2 : isConnectedHover ? 1.6 : 1.05}
                strokeDasharray={e.kind === "cut" ? "5 4" : undefined}
                style={{ transition: "stroke 180ms ease, stroke-width 180ms ease" }}
                markerEnd={
                  e.kind === "breach"
                    ? "url(#g-arrow-breach)"
                    : e.kind === "propagation"
                      ? "url(#g-arrow-prop)"
                      : e.kind === "context"
                        ? "url(#g-arrow-ctx)"
                        : undefined
                }
              />

              {/* Live directional causal pulse flowing monotonically from source -> target */}
              {isCausal && e.kind !== "cut" && (
                <circle r={e.selected ? 3.5 : 2.8} fill={stroke}>
                  <animateMotion dur={e.kind === "breach" ? "1.9s" : "2.3s"} repeatCount="indefinite">
                    <mpath href={`#${svgPathId}`} />
                  </animateMotion>
                  <animate attributeName="opacity" values="0;1;1;0" dur={e.kind === "breach" ? "1.9s" : "2.3s"} repeatCount="indefinite" />
                </circle>
              )}

              {(isCausal || isConnectedHover) && (
                <g transform={`translate(${lx}, ${ly})`}>
                  <rect
                    x={-labelW / 2}
                    y={-10}
                    width={labelW}
                    height={20}
                    rx={10}
                    fill="#FFFFFF"
                    stroke={isCausal ? stroke : "#D2D0C8"}
                    strokeWidth={e.selected ? 1.4 : 1}
                  />
                  <text
                    y="3.5"
                    textAnchor="middle"
                    fill={isCausal ? (e.kind === "breach" ? "#A3261B" : e.kind === "propagation" ? "#8A5108" : "#3B4048") : "#3B4048"}
                    className="font-mono text-[9.5px] font-medium tabular"
                  >
                    {e.label}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Circular Mathematical Nodes */}
        {nodes.map((n) => {
          const palette = NODE_PALETTE[n.tone];
          const isHover = hoveredNode === n.id;
          const isAdjacentToHover = Boolean(
            hoveredNode &&
              (hoveredNode === n.id || edges.some((e) => (e.from === hoveredNode && e.to === n.id) || (e.to === hoveredNode && e.from === n.id))),
          );
          const dimmedNode = Boolean(hoveredNode && !isAdjacentToHover);
          return (
            <g
              key={n.id}
              transform={`translate(${n.x}, ${n.y})`}
              className="cursor-pointer"
              style={{ opacity: dimmedNode ? 0.35 : 1, transition: "opacity 180ms ease" }}
              onClick={() => onSelectEntity(n.id)}
              onMouseEnter={() => setHoveredNode(n.id)}
              onMouseLeave={() => setHoveredNode(null)}
              data-testid={`graph-node-${n.id}`}
            >
              <title>{`${n.label} · ${n.kind}${n.resets > 0 ? ` · ${n.resets} reset(s)` : ""}`}</title>

              {(n.active || n.tone === "breach") && (
                <circle r={n.r + 4} fill="none" stroke={palette.stroke} strokeWidth={1.3} className="animate-pulse-ring" />
              )}

              {(n.active || isHover) && (
                <circle r={n.r + 6} fill="none" stroke={palette.stroke} strokeWidth={1.3} strokeOpacity={isHover ? 0.85 : 0.4} />
              )}

              <circle
                r={isHover ? n.r + 2 : n.r}
                fill={palette.fill}
                stroke={palette.stroke}
                strokeWidth={n.active || isHover ? 2.2 : 1.5}
                style={{ transition: "r 160ms ease, stroke-width 160ms ease" }}
              />

              <text y="4" textAnchor="middle" fill={palette.ink} className="pointer-events-none font-mono text-[11px] font-semibold">
                {n.shortCode}
              </text>

              <text
                y={n.r + 16}
                textAnchor="middle"
                fill="#0D0F12"
                className="pointer-events-none font-sans text-[11.5px] font-medium"
              >
                {n.label}
              </text>

              {n.resets > 0 && (
                <text
                  y={n.r + 29}
                  textAnchor="middle"
                  fill="#2E7D52"
                  className="pointer-events-none font-mono text-[9.5px]"
                >
                  {n.resets} reset{n.resets === 1 ? "" : "s"}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
