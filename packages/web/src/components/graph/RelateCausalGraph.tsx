import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { useEffect, useMemo, useRef } from "react";
import type { Analysis } from "../../domain/analysis";
import type { Scenario } from "../../domain/oracle";
import type { EntityKind, SeedEntity, SeedPayload } from "../../domain/schema";
import { shortEntityLabel } from "../../lib/labels";
import { mmss } from "../../lib/time";
import { computeEntityStates, type SpatialHop, type SpatialNodeState } from "../spatial/sceneSpec";

interface EntityNodeData extends Record<string, unknown> {
  entityId: string;
  label: string;
  fullLabel: string;
  kind: EntityKind;
  state: SpatialNodeState;
  hopIndex: number | null;
  resetCount: number;
  healedCount: number;
  isSelected: boolean;
  isActiveStep: boolean;
}

interface ZoneBackdropData extends Record<string, unknown> {
  title: string;
  subtitle: string;
  tone: "nonsterile" | "sterile";
  width: number;
  height: number;
}

interface ContactEdgeData extends Record<string, unknown> {
  eventId: string;
  tMs: number | null;
  role: "breach" | "propagation" | "saved" | "cut" | "active" | "mitigated" | "context";
  label: string;
  isSelected: boolean;
  isCurrentStep: boolean;
  parallelIndex: number;
  parallelCount: number;
}

type CausalNode = Node<EntityNodeData, "entity"> | Node<ZoneBackdropData, "zone">;
type CausalEdge = Edge<ContactEdgeData, "contact">;

const STATE_UI: Record<
  SpatialNodeState,
  { border: string; bg: string; dot: string; statusText: string; metaColor: string }
> = {
  breach: {
    border: "border-red-300",
    bg: "bg-red-50/90",
    dot: "bg-red-600",
    statusText: "Breach target",
    metaColor: "text-red-800",
  },
  contaminated: {
    border: "border-amber-300",
    bg: "bg-amber-50/90",
    dot: "bg-amber-500",
    statusText: "Contaminated",
    metaColor: "text-amber-900",
  },
  reset: {
    border: "border-emerald-300",
    bg: "bg-emerald-50/90",
    dot: "bg-emerald-600",
    statusText: "Reset cleared",
    metaColor: "text-emerald-800",
  },
  sterile: {
    border: "border-teal-200",
    bg: "bg-white",
    dot: "bg-teal-600",
    statusText: "Sterile",
    metaColor: "text-slate-600",
  },
  nonsterile: {
    border: "border-slate-300",
    bg: "bg-slate-50",
    dot: "bg-slate-500",
    statusText: "Non-sterile",
    metaColor: "text-slate-600",
  },
};

function ZoneBackdropNode({ data }: NodeProps<Node<ZoneBackdropData, "zone">>) {
  const isSterile = data.tone === "sterile";
  return (
    <div
      style={{ width: data.width, height: data.height }}
      className={`pointer-events-none rounded-[12px] border border-dashed px-3.5 py-2.5 ${
        isSterile ? "border-teal-600/30 bg-teal-50/25" : "border-slate-300 bg-slate-100/45"
      }`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className={`text-[11px] font-semibold ${isSterile ? "text-teal-900" : "text-slate-700"}`}>{data.title}</span>
        <span className="font-mono text-[10px] text-slate-500">{data.subtitle}</span>
      </div>
    </div>
  );
}

/** Two-layer scannable Relate entity node: status dot + title, concise :Label · state line. */
function EntityNode({ data }: NodeProps<Node<EntityNodeData, "entity">>) {
  const st = STATE_UI[data.state];
  const ring = data.isActiveStep
    ? "ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--surface-1)] shadow-md"
    : data.isSelected
      ? "ring-2 ring-slate-900/15 shadow-sm"
      : "shadow-xs";

  const statusPart =
    data.hopIndex !== null && data.hopIndex > 0 && data.state === "contaminated" ? `Hop ${data.hopIndex}` : st.statusText;
  const resetPart = data.resetCount > 0 ? ` · ${data.resetCount} reset${data.resetCount === 1 ? "" : "s"}` : "";
  const healedPart = data.healedCount > 0 ? ` · ${data.healedCount} healed` : "";

  return (
    <div
      title={`${data.fullLabel}${healedPart}${resetPart}`}
      data-testid={`graph-node-${data.entityId}`}
      data-state={data.state}
      className={`w-[212px] rounded-[8px] border ${st.border} ${st.bg} ${ring} px-3 py-2 text-left transition-[box-shadow,border-color]`}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2 !border-white !bg-slate-400" />
      <div className="flex items-center gap-2">
        <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} aria-hidden="true" />
        <span className="truncate text-[12.5px] font-semibold leading-tight text-[var(--fg-primary)]">{data.label}</span>
      </div>
      <div className={`mt-1 truncate pl-4 text-[10.5px] font-medium ${st.metaColor}`}>
        <span className="font-mono">:{data.kind}</span> · {statusPart}
        {data.resetCount > 0 && <span className="text-emerald-700">{resetPart}</span>}
      </div>
      <Handle type="source" position={Position.Right} className="!h-2 !w-2 !border-white !bg-slate-400" />
    </div>
  );
}

function ContactEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
}: EdgeProps<CausalEdge>) {
  const parallelOffset =
    data && data.parallelCount > 1 ? (data.parallelIndex - (data.parallelCount - 1) / 2) * 32 : 0;

  let edgePath: string;
  let labelX: number;
  let labelY: number;

  if (parallelOffset !== 0) {
    const mx = (sourceX + targetX) / 2;
    const my = (sourceY + targetY) / 2 + parallelOffset;
    edgePath = `M ${sourceX} ${sourceY} Q ${mx} ${my} ${targetX} ${targetY}`;
    labelX = mx;
    labelY = 0.25 * sourceY + 0.5 * my + 0.25 * targetY;
  } else {
    [edgePath, labelX, labelY] = getBezierPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
    });
  }

  const role = data?.role ?? "active";
  const isContext = role === "context";
  const color =
    role === "breach"
      ? "#dc2626"
      : role === "propagation"
        ? "#d97706"
        : role === "saved" || role === "mitigated"
          ? "#059669"
          : role === "cut"
            ? "#94a3b8"
            : isContext
              ? "#cbd5e1"
              : "#0d7a6f";

  const pillClasses =
    role === "breach"
      ? "border-red-300 bg-red-50 text-red-800"
      : role === "propagation"
        ? "border-amber-300 bg-amber-50 text-amber-900"
        : role === "saved" || role === "mitigated"
          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
          : role === "cut"
            ? "border-slate-300 bg-slate-100 text-slate-600 line-through"
            : isContext
              ? "border-slate-200 bg-white/90 text-slate-500"
              : "border-teal-300 bg-teal-50 text-teal-900";

  const strokeWidth = data?.isCurrentStep || data?.isSelected ? 2.6 : isContext ? 1.25 : 1.75;

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: color,
          strokeWidth,
          strokeDasharray: role === "cut" || role === "mitigated" ? "5 4" : undefined,
          opacity: role === "cut" ? 0.7 : isContext ? 0.85 : 0.94,
        }}
      />
      {data && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            }}
            className={`nodrag nopan pointer-events-auto cursor-pointer whitespace-nowrap rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
              isContext ? "" : "shadow-xs"
            } ${pillClasses} ${data.isSelected || data.isCurrentStep ? "ring-2 ring-slate-900/15" : ""}`}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const NODE_TYPES = {
  entity: EntityNode,
  zone: ZoneBackdropNode,
};

const EDGE_TYPES = {
  contact: ContactEdge,
};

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

const CONTEXT_ACTORS = ["surgeon_main", "surgeon_assist", "scrub_nurse", "patient_site", "instrument_table"];

function AutoFit({ layoutKey, containerRef }: { layoutKey: string; containerRef: React.RefObject<HTMLDivElement | null> }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      void fitView({ padding: 0.14, duration: 200, maxZoom: 1.05 });
    });
    return () => window.cancelAnimationFrame(id);
  }, [fitView, layoutKey]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => {
        void fitView({ padding: 0.14, duration: 180, maxZoom: 1.05 });
      });
    });
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [fitView, containerRef]);

  return null;
}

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
  const containerRef = useRef<HTMLDivElement>(null);
  const entById = useMemo(() => new Map<string, SeedEntity>(seed.entities.map((e) => [e.id, e])), [seed.entities]);

  const { nodes, edges, layoutKey } = useMemo(() => {
    const visibleIds = new Set<string>();
    const hopDepth = new Map<string, number>();

    for (const b of analysis.breaches) {
      visibleIds.add(b.source);
      visibleIds.add(b.target);
      hopDepth.set(b.source, 0);
      hopDepth.set(b.target, Math.min(hopDepth.get(b.target) ?? 1, 1));
    }
    for (const c of analysis.contaminated) {
      visibleIds.add(c.breach_source);
      visibleIds.add(c.entity);
      hopDepth.set(c.breach_source, 0);
      c.witness_path.forEach((eid, idx) => {
        visibleIds.add(eid);
        const depth = idx + 1;
        hopDepth.set(eid, Math.min(hopDepth.get(eid) ?? depth, depth));
      });
    }
    for (const h of chainHops) {
      visibleIds.add(h.fromId);
      visibleIds.add(h.toId);
    }
    if (activeEdge) {
      visibleIds.add(activeEdge.fromId);
      visibleIds.add(activeEdge.toId);
    }
    for (const vb of scenario.virtual_breaches ?? []) {
      visibleIds.add(vb.source);
      visibleIds.add(vb.target);
    }

    // Bring in connected surgical context so nominal/contained surgeries show the actual OR network
    if (visibleIds.size < 6) {
      for (const id of CONTEXT_ACTORS) {
        if (entById.has(id)) {
          visibleIds.add(id);
          if (!hopDepth.has(id)) hopDepth.set(id, id === "surgeon_main" ? 2 : id === "scrub_nurse" ? 2 : 3);
        }
      }
      if (entById.has("circulator") && !visibleIds.has("circulator")) {
        visibleIds.add("circulator");
        hopDepth.set("circulator", 0);
      }
    }

    const presentIds = [...visibleIds].filter((id) => entById.has(id));
    const entityStates = computeEntityStates(presentIds, seed, analysis, currentTimeMs);

    const healedByEntity = new Map<string, number>();
    const evById = new Map(seed.events.map((e) => [e.id, e]));
    for (const corr of seed.corrections) {
      const ev = evById.get(corr.target_event_id);
      if (!ev) continue;
      for (const eid of [ev.actor, ...ev.targets]) {
        if (eid) healedByEntity.set(eid, (healedByEntity.get(eid) ?? 0) + 1);
      }
    }

    const columns = new Map<number, SeedEntity[]>();
    for (const id of presentIds) {
      const ent = entById.get(id)!;
      const isNonSterile = ent.sterile_from_ms === null || currentTimeMs < ent.sterile_from_ms;
      const col = isNonSterile ? 0 : Math.max(1, hopDepth.get(id) ?? 1);
      const list = columns.get(col) ?? [];
      list.push(ent);
      columns.set(col, list);
    }

    const sortedCols = [...columns.keys()].sort((a, b) => a - b);
    const colX = new Map<number, number>();
    const COL_GAP = 326;
    sortedCols.forEach((c, i) => {
      colX.set(c, 36 + i * COL_GAP);
    });

    const ROW_GAP = 92;
    let maxRows = 1;
    for (const list of columns.values()) {
      list.sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
      maxRows = Math.max(maxRows, list.length);
    }

    const totalH = Math.max(240, maxRows * ROW_GAP + 60);
    const activeHop = chainHops[activeStepIndex];

    const outNodes: CausalNode[] = [];
    if (columns.has(0)) {
      outNodes.push({
        id: "__zone_nonsterile",
        type: "zone",
        position: { x: 18, y: 12 },
        draggable: false,
        selectable: false,
        zIndex: -1,
        data: {
          title: "Non-Sterile Perimeter",
          subtitle: "Origin",
          tone: "nonsterile",
          width: 248,
          height: totalH,
        },
      });
    }

    const sterileCols = sortedCols.filter((c) => c > 0);
    if (sterileCols.length > 0) {
      const firstX = colX.get(sterileCols[0]!)! - 18;
      const lastX = colX.get(sterileCols.at(-1)!)! + 230;
      outNodes.push({
        id: "__zone_sterile",
        type: "zone",
        position: { x: firstX, y: 12 },
        draggable: false,
        selectable: false,
        zIndex: -1,
        data: {
          title: "Sterile Surgical Field",
          subtitle: "Relate :CONTACT network",
          tone: "sterile",
          width: Math.max(240, lastX - firstX),
          height: totalH,
        },
      });
    }

    const entityCol = new Map<string, number>();
    for (const col of sortedCols) {
      const list = columns.get(col) ?? [];
      const x = colX.get(col) ?? 36;
      const startY = 48 + Math.max(0, ((maxRows - list.length) * ROW_GAP) / 2);
      list.forEach((ent, idx) => {
        entityCol.set(ent.id, col);
        const state = entityStates.get(ent.id) ?? (ent.sterile_from_ms === null ? "nonsterile" : "sterile");
        const hopIdx = hopDepth.get(ent.id) ?? null;
        const isActiveStep = activeHop ? activeHop.fromId === ent.id || activeHop.toId === ent.id : false;
        const isSelected = activeEdge ? activeEdge.fromId === ent.id || activeEdge.toId === ent.id : false;
        outNodes.push({
          id: ent.id,
          type: "entity",
          position: { x, y: startY + idx * ROW_GAP },
          data: {
            entityId: ent.id,
            label: shortEntityLabel(ent.id, ent.label),
            fullLabel: `${ent.label} (${ent.id})`,
            kind: ent.kind,
            state,
            hopIndex: hopIdx !== null && hopIdx > 0 ? hopIdx : null,
            resetCount: ent.reset_ms.length,
            healedCount: healedByEntity.get(ent.id) ?? 0,
            isSelected,
            isActiveStep,
          },
        });
      });
    }

    const outEdges: CausalEdge[] = [];
    const seenEdge = new Set<string>();
    const coveredPairs = new Set<string>();
    const isMitigatedBreach = (targetId: string, tMs: number): boolean => {
      const target = entById.get(targetId);
      return Boolean(target?.reset_ms.some((rt) => rt > tMs));
    };

    const pushEdge = (
      eventId: string,
      fromId: string,
      toId: string,
      tMs: number | null,
      role: ContactEdgeData["role"],
      label: string,
    ): void => {
      if (!entById.has(fromId) || !entById.has(toId) || fromId === toId) return;
      const key = `${eventId}:${fromId}->${toId}`;
      if (seenEdge.has(key)) return;
      seenEdge.add(key);
      coveredPairs.add([fromId, toId].sort().join("|"));
      const isSelected = selectedEventId === eventId;
      const isCurrentStep = activeHop ? activeHop.id === eventId && activeHop.fromId === fromId && activeHop.toId === toId : false;
      const markerColor =
        role === "breach"
          ? "#dc2626"
          : role === "propagation"
            ? "#d97706"
            : role === "saved" || role === "mitigated"
              ? "#059669"
              : role === "cut"
                ? "#94a3b8"
                : role === "context"
                  ? "#cbd5e1"
                  : "#0d7a6f";

      outEdges.push({
        id: key,
        source: fromId,
        target: toId,
        type: "contact",
        animated: isCurrentStep || isSelected,
        markerEnd: role === "context" ? undefined : { type: MarkerType.ArrowClosed, width: 16, height: 16, color: markerColor },
        data: {
          eventId,
          tMs,
          role,
          label,
          isSelected,
          isCurrentStep,
          parallelIndex: 0,
          parallelCount: 1,
        },
      });
    };

    chainHops.forEach((h) => {
      const cut = scenario.cut.includes(h.id);
      const mitigated = h.hop === 0 && !cut && analysis.breaches.length > 1 && isMitigatedBreach(h.toId, h.t_ms);
      pushEdge(
        h.id,
        h.fromId,
        h.toId,
        h.t_ms,
        cut ? "cut" : mitigated ? "mitigated" : h.hop === 0 ? "breach" : "propagation",
        `${mmss(h.t_ms)} · ${cut ? "Cut" : mitigated ? "Mitigated" : h.hop === 0 ? "Breach" : `Hop ${h.hop}`}`,
      );
    });

    for (const b of analysis.breaches) {
      const cut = scenario.cut.includes(b.event_id);
      const mitigated = !cut && analysis.breaches.length > 1 && isMitigatedBreach(b.target, b.t_ms);
      pushEdge(
        b.event_id,
        b.source,
        b.target,
        b.t_ms,
        cut ? "cut" : mitigated ? "mitigated" : "breach",
        `${mmss(b.t_ms)} · ${cut ? "Cut" : mitigated ? "Mitigated" : "Breach"}`,
      );
    }

    for (const c of analysis.contaminated) {
      c.witness_chain.forEach((eid, i) => {
        const fromId = i === 0 ? c.breach_source : (c.witness_path[i - 1] ?? c.breach_source);
        const toId = c.witness_path[i] ?? c.entity;
        const ev = evById.get(eid);
        const vb = scenario.virtual_breaches?.find((v) => v.event_id === eid);
        const tMs = ev?.t_ms ?? vb?.t_ms ?? c.contaminated_at_ms;
        const cut = scenario.cut.includes(eid);
        const mitigated = i === 0 && !cut && analysis.breaches.length > 1 && isMitigatedBreach(toId, tMs);
        pushEdge(
          eid,
          fromId,
          toId,
          tMs,
          cut ? "cut" : mitigated ? "mitigated" : i === 0 ? "breach" : "propagation",
          `${mmss(tMs)} · ${cut ? "Cut" : mitigated ? "Mitigated" : i === 0 ? "Breach" : `Hop ${i}`}`,
        );
      });
    }

    if (activeEdge) {
      const ev = activeEdge.eventId ? evById.get(activeEdge.eventId) : undefined;
      const tMs = ev?.t_ms ?? currentTimeMs;
      pushEdge(
        activeEdge.eventId ?? `active-${activeEdge.fromId}-${activeEdge.toId}`,
        activeEdge.fromId,
        activeEdge.toId,
        tMs,
        activeEdge.isBreach ? "breach" : "active",
        `${mmss(tMs)} · ${activeEdge.isBreach ? "Breach" : "Contact"}`,
      );
    }

    // Highlighted edges from live Cypher query (if not already covered)
    if (highlightEventIds && highlightEventIds.size > 0) {
      for (const c of seed.contacts) {
        if (!highlightEventIds.has(c.event_id)) continue;
        if (!visibleIds.has(c.from) || !visibleIds.has(c.to)) continue;
        pushEdge(c.event_id, c.from, c.to, c.t_ms, "active", `${mmss(c.t_ms)} · Match`);
      }
    }

    // Real aggregated :CONTACT network edges connecting visible surgery entities (eliminates orphan boxes)
    const presentSet = new Set(presentIds);
    const contactAgg = new Map<string, { from: string; to: string; count: number; firstEventId: string; firstT: number }>();
    for (const c of seed.contacts) {
      if (!presentSet.has(c.from) || !presentSet.has(c.to) || c.from === c.to) continue;
      const pairKey = [c.from, c.to].sort().join("|");
      if (coveredPairs.has(pairKey)) continue;
      const colA = entityCol.get(c.from) ?? 1;
      const colB = entityCol.get(c.to) ?? 1;
      const [src, dst] = colA <= colB ? [c.from, c.to] : [c.to, c.from];
      const existing = contactAgg.get(pairKey);
      if (existing) {
        existing.count += 1;
      } else {
        contactAgg.set(pairKey, { from: src, to: dst, count: 1, firstEventId: c.event_id, firstT: c.t_ms });
      }
    }
    for (const agg of contactAgg.values()) {
      pushEdge(agg.firstEventId, agg.from, agg.to, agg.firstT, "context", `×${agg.count}`);
    }

    const byPair = new Map<string, CausalEdge[]>();
    for (const e of outEdges) {
      const pk = `${e.source}->${e.target}`;
      const arr = byPair.get(pk) ?? [];
      arr.push(e);
      byPair.set(pk, arr);
    }
    for (const group of byPair.values()) {
      if (group.length <= 1) continue;
      group.forEach((e, idx) => {
        if (e.data) {
          e.data.parallelIndex = idx;
          e.data.parallelCount = group.length;
        }
      });
    }

    const key = `${seed.cartridge.id}|${presentIds.join(",")}|${outEdges.map((e) => e.id).join(",")}`;
    return { nodes: outNodes, edges: outEdges, layoutKey: key };
  }, [seed, analysis, scenario, currentTimeMs, chainHops, activeStepIndex, activeEdge, selectedEventId, highlightEventIds, entById]);

  return (
    <div
      ref={containerRef}
      className="relative h-full min-h-[260px] w-full overflow-hidden rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-1)]"
      data-testid="relate-causal-graph"
    >
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodeClick={(_evt, node) => {
            if (node.type === "entity") onSelectEntity(node.id);
          }}
          onEdgeClick={(_evt, edge) => {
            if (edge.data?.eventId) onSelectEvent(edge.data.eventId);
          }}
          fitView
          minZoom={0.45}
          maxZoom={1.6}
          nodesDraggable
          nodesConnectable={false}
          elementsSelectable
          panOnScroll={false}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#cbd5e1" />
          <Controls showInteractive={false} position="bottom-left" />
          <AutoFit layoutKey={layoutKey} containerRef={containerRef} />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  );
}
