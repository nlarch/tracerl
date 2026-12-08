import { ChevronLeft, ChevronRight, Pause, Play, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { shortEntityLabel } from "../lib/labels";
import { checkVideoDuration, checkVideoFile, clipFor, type VideoCheck } from "../lib/replay";
import { mmss, plural } from "../lib/time";
import { useApp } from "../store/appStore";
import { InlineRelateCypher } from "./InlineRelateCypher";
import { OrSpatialMap, type SpatialHop } from "./OrSpatialMap";
import { CameraBadge, ProvenancePanel } from "./ProvenancePanel";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

const STEP_MS = 1800;

interface LocalVideo {
  url: string;
  name: string;
  checks: VideoCheck[];
}

interface ChainEntry {
  id: string;
  hop: number;
  t_ms: number;
  camera: string;
  type: string;
  description: string;
  fromId: string;
  toId: string;
  from: string;
  to: string;
  kindLabel: string;
}

/**
 * Unified 2-column Relate Explorer:
 * - Left rail: Causal Chain Stepper + Compact Video Provenance + Live Executable Relate Cypher 25
 * - Right stage: Connected Relate Graph / 2D OR Floorplan (+ optional local .mp4 sync)
 */
export function ReplayPanel() {
  const { cartridge, analysis, scenario, scenarioAnalysis, replayStep, setReplayStep, selectEvent, selectedEventId, highlight, tab } = useApp();
  const view = scenarioAnalysis ?? analysis;
  const [focus, setFocus] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [video, setVideo] = useState<LocalVideo | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [expandedGraph, setExpandedGraph] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cardRefs = useRef<(HTMLLIElement | null)[]>([]);
  const stopAtRef = useRef<number | null>(null);
  const interactedRef = useRef(false);

  const scenarioKey = `${cartridge?.id ?? ""}|${scenario.cut.join(",")}|${scenario.virtual_resets.length}|${scenario.virtual_breaches?.map((v) => v.event_id).join(",") ?? ""}`;
  const prevKeyRef = useRef(scenarioKey);
  if (prevKeyRef.current !== scenarioKey) {
    prevKeyRef.current = scenarioKey;
    interactedRef.current = false;
  }

  const deepest = useMemo(
    () => (view ? [...view.contaminated].sort((a, b) => b.witness_chain.length - a.witness_chain.length || b.contaminated_at_ms - a.contaminated_at_ms)[0] : undefined),
    [view],
  );
  const focusRow = view?.contaminated.find((c) => c.entity === focus) ?? deepest;

  const chain = useMemo<ChainEntry[]>(() => {
    if (!cartridge || !view) return [];
    const ents = new Map(cartridge.seed.entities.map((e) => [e.id, shortEntityLabel(e.id, e.label)]));
    const evById = new Map(cartridge.seed.events.map((e) => [e.id, e]));

    if (focusRow && focusRow.witness_chain.length > 1) {
      const vbs = new Map((scenario.virtual_breaches ?? []).map((vb) => [vb.event_id, vb]));
      return focusRow.witness_chain.map((id, i) => {
        const ev = evById.get(id);
        const vb = vbs.get(id);
        const fromId = i === 0 ? focusRow.breach_source : (focusRow.witness_path[i - 1] ?? "?");
        const toId = focusRow.witness_path[i] ?? "?";
        return {
          id,
          hop: i,
          t_ms: ev?.t_ms ?? vb?.t_ms ?? 0,
          camera: ev?.camera ?? "AB",
          type: ev?.type ?? (vb ? "BREACH_SIM" : "CONTACT"),
          description: ev?.description ?? vb?.label ?? id,
          fromId,
          toId,
          from: ents.get(fromId) ?? fromId,
          to: ents.get(toId) ?? toId,
          kindLabel: i === 0 ? "Breach" : `Hop ${i}`,
        };
      });
    }

    if (view.breaches.length > 1) {
      return [...view.breaches]
        .sort((a, b) => a.t_ms - b.t_ms)
        .map((b, i, arr) => {
          const ev = evById.get(b.event_id);
          const targetEnt = cartridge.seed.entities.find((e) => e.id === b.target);
          const resetAfter = targetEnt?.reset_ms.some((rt) => rt > b.t_ms);
          const isLatest = i === arr.length - 1;
          return {
            id: b.event_id,
            hop: 0,
            t_ms: b.t_ms,
            camera: ev?.camera ?? "AB",
            type: ev?.type ?? "CONTACT",
            description: ev?.description ?? b.event_id,
            fromId: b.source,
            toId: b.target,
            from: ents.get(b.source) ?? b.source,
            to: ents.get(b.target) ?? b.target,
            kindLabel: resetAfter && !isLatest ? "Mitigated" : "Breach",
          };
        });
    }

    if (!focusRow) return [];
    const vbs = new Map((scenario.virtual_breaches ?? []).map((vb) => [vb.event_id, vb]));
    return focusRow.witness_chain.map((id, i) => {
      const ev = evById.get(id);
      const vb = vbs.get(id);
      const fromId = i === 0 ? focusRow.breach_source : (focusRow.witness_path[i - 1] ?? "?");
      const toId = focusRow.witness_path[i] ?? "?";
      return {
        id,
        hop: i,
        t_ms: ev?.t_ms ?? vb?.t_ms ?? 0,
        camera: ev?.camera ?? "AB",
        type: ev?.type ?? (vb ? "BREACH_SIM" : "CONTACT"),
        description: ev?.description ?? vb?.label ?? id,
        fromId,
        toId,
        from: ents.get(fromId) ?? fromId,
        to: ents.get(toId) ?? toId,
        kindLabel: i === 0 ? "Breach" : `Hop ${i}`,
      };
    });
  }, [cartridge, view, focusRow, scenario.virtual_breaches]);

  const matchedIndex = selectedEventId ? chain.findIndex((c) => c.id === selectedEventId) : -1;
  const rawStep = !interactedRef.current && matchedIndex >= 0 ? matchedIndex : replayStep;
  const step = Math.min(rawStep, Math.max(0, chain.length - 1));
  const current = chain[step];

  const spatialHops = useMemo<SpatialHop[]>(() => {
    if (focusRow && focusRow.witness_chain.length > 1) {
      return chain.map((c) => ({ id: c.id, fromId: c.fromId, toId: c.toId, t_ms: c.t_ms, camera: c.camera, hop: c.hop }));
    }
    return current ? [{ id: current.id, fromId: current.fromId, toId: current.toId, t_ms: current.t_ms, camera: current.camera, hop: 0 }] : [];
  }, [focusRow, chain, current]);

  const activeStepForMap = focusRow && focusRow.witness_chain.length > 1 ? step : 0;

  useEffect(() => {
    if (!current || !interactedRef.current) return;
    selectEvent(current.id);
    cardRefs.current[step]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const v = videoRef.current;
    if (v && video) {
      const clip = clipFor(current.t_ms, Number.isFinite(v.duration) ? v.duration : null);
      v.currentTime = clip.startS;
      stopAtRef.current = clip.endS;
      void v.play().catch(() => undefined);
    }
  }, [current, step, selectEvent, video]);

  useEffect(() => {
    if (!playing) return;
    if (step >= chain.length - 1) {
      const t = window.setTimeout(() => setPlaying(false), STEP_MS);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => {
      interactedRef.current = true;
      setReplayStep(step + 1);
    }, video ? 4200 : STEP_MS);
    return () => window.clearTimeout(t);
  }, [playing, step, chain.length, setReplayStep, video]);

  useEffect(() => {
    if (tab !== "replay" || chain.length === 0) return;
    const onKey = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === " ") {
        e.preventDefault();
        interactedRef.current = true;
        if (!playing && step >= chain.length - 1) setReplayStep(0);
        setPlaying((p) => !p);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        interactedRef.current = true;
        setPlaying(false);
        setReplayStep(Math.max(0, step - 1));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        interactedRef.current = true;
        setPlaying(false);
        setReplayStep(Math.min(chain.length - 1, step + 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, chain.length, playing, step, setReplayStep]);

  const videoUrl = video?.url ?? "";
  useEffect(() => {
    if (!videoUrl) return;
    return () => URL.revokeObjectURL(videoUrl);
  }, [videoUrl]);

  const onFile = useCallback(
    (file: File | undefined) => {
      if (!file || !cartridge) return;
      const checks = checkVideoFile(file, cartridge.manifest);
      if (checks.some((c) => c.level === "error")) {
        setVideo({ url: "", name: file.name, checks });
        return;
      }
      setVideo({ url: URL.createObjectURL(file), name: file.name, checks });
    },
    [cartridge],
  );

  if (!cartridge || !view) return null;

  const selectedEv = cartridge.seed.events.find((e) => e.id === selectedEventId);
  const selectedContact = cartridge.seed.contacts.find((c) => c.event_id === selectedEventId);
  const mapTimeMs = current?.t_ms ?? selectedEv?.t_ms ?? view.breaches.at(-1)?.t_ms ?? 0;
  const mapCamera = current?.camera ?? selectedEv?.camera ?? "AB";
  const activeEdge =
    !current && selectedContact
      ? {
          fromId: selectedContact.from,
          toId: selectedContact.to,
          isBreach: view.breaches.some((b) => b.event_id === selectedContact.event_id),
          eventId: selectedContact.event_id,
        }
      : null;

  const handleSelectEntity = (entityId: string): void => {
    const chainMatch = chain.find((c) => c.toId === entityId || c.fromId === entityId);
    if (chainMatch) {
      selectEvent(chainMatch.id);
      return;
    }
    const ev = cartridge.seed.events.find((e) => e.actor === entityId || e.targets.includes(entityId));
    if (ev) selectEvent(ev.id);
  };

  return (
    <div
      className={`grid h-full min-h-0 gap-3 ${expandedGraph ? "lg:grid-cols-1" : "lg:grid-cols-[minmax(330px,0.88fr)_minmax(0,1.45fr)]"}`}
      data-testid="replay-panel"
    >
      {/* Left rail: Causal Chain + Selected Evidence + Live Runnable Relate Cypher 25 */}
      {!expandedGraph && (
        <div className="flex min-h-0 flex-col gap-2 overflow-y-auto pr-0.5">
          {chain.length === 0 ? (
            <div className="space-y-1 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-2.5" data-testid="replay-empty">
              <p className="text-xs font-semibold text-[var(--fg-primary)]">
                No active contamination chain{scenarioAnalysis ? " under this What-If scenario" : ""}.
              </p>
              <p className="text-[11px] text-[var(--fg-secondary)]">
                Click any node or :CONTACT edge in the Relate Graph to inspect its provenance.
              </p>
            </div>
          ) : (
            <div className="flex shrink-0 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="xs"
                  variant="danger"
                  onClick={() => {
                    interactedRef.current = true;
                    if (!playing && step >= chain.length - 1) setReplayStep(0);
                    setPlaying((p) => !p);
                  }}
                  data-testid="replay-play"
                >
                  {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  <span>{playing ? "Pause" : step > 0 && step < chain.length - 1 ? "Resume" : "Replay chain"}</span>
                </Button>
                <Button
                  size="xs"
                  variant="default"
                  onClick={() => {
                    interactedRef.current = true;
                    setPlaying(false);
                    setReplayStep(Math.max(0, step - 1));
                  }}
                  disabled={step === 0}
                  aria-label="Previous step"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="xs"
                  variant="default"
                  onClick={() => {
                    interactedRef.current = true;
                    setPlaying(false);
                    setReplayStep(Math.min(chain.length - 1, step + 1));
                  }}
                  disabled={step >= chain.length - 1}
                  aria-label="Next step"
                  data-testid="replay-next"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
                <span className="px-1 font-mono text-[11px] font-medium text-[var(--fg-secondary)] tabular" data-testid="replay-progress">
                  {step + 1}/{chain.length}
                </span>

                {view.contaminated.length > 1 && (
                  <label className="ml-auto flex items-center gap-1 text-[11px] text-[var(--fg-muted)]">
                    <span className="sr-only">Target entity</span>
                    <select
                      className="h-6 rounded-[5px] border border-[var(--border-default)] bg-[var(--surface-1)] px-2 text-[11px] font-medium text-[var(--fg-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                      value={focusRow?.entity ?? ""}
                      onChange={(e) => {
                        interactedRef.current = true;
                        setFocus(e.target.value);
                        setReplayStep(0);
                        setPlaying(false);
                      }}
                      data-testid="replay-focus"
                    >
                      {view.contaminated.map((c) => (
                        <option key={c.entity} value={c.entity}>
                          {shortEntityLabel(c.entity)} ({plural(c.witness_chain.length - 1, "hop")})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              <ol className="relative max-h-[168px] space-y-1 overflow-y-auto border-l border-[var(--border-default)] pl-3 pr-0.5">
                {chain.map((c, i) => {
                  const state = i < step ? "past" : i === step ? "current" : "future";
                  return (
                    <li
                      key={`${c.id}-${i}`}
                      ref={(el) => {
                        cardRefs.current[i] = el;
                      }}
                      onClick={() => {
                        interactedRef.current = true;
                        setReplayStep(i);
                        setPlaying(false);
                        selectEvent(c.id);
                      }}
                      className={`relative cursor-pointer rounded-[6px] border px-2 py-1.5 transition-[border-color,background-color,opacity] ${
                        state === "current"
                          ? c.hop === 0
                            ? "border-red-300 bg-red-50/70"
                            : "border-amber-300 bg-amber-50/70"
                          : state === "past"
                            ? "border-[var(--border-subtle)] bg-[var(--surface-1)] opacity-85 hover:opacity-100"
                            : "border-[var(--border-subtle)] bg-[var(--surface-0)] opacity-65 hover:opacity-95"
                      }`}
                      data-testid="replay-card"
                      data-state={state}
                    >
                      <span
                        className={`absolute top-2.5 -left-[16.5px] h-2 w-2 rounded-full ring-2 ring-[var(--surface-1)] ${
                          c.kindLabel === "Mitigated"
                            ? "bg-emerald-600"
                            : c.hop === 0
                              ? "bg-red-600"
                              : state === "future"
                                ? "bg-slate-300"
                                : "bg-amber-500"
                        }`}
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-[var(--fg-primary)] tabular">{mmss(c.t_ms)}</span>
                        <Badge tone={c.kindLabel === "Mitigated" ? "sterile" : c.hop === 0 ? "breach" : "propagation"}>{c.kindLabel}</Badge>
                        <CameraBadge camera={c.camera} />
                        <span className="text-[11px] text-[var(--fg-secondary)]">
                          {c.from} → <span className="font-semibold text-[var(--fg-primary)]">{c.to}</span>
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {/* Selected event evidence (always visible & synced with graph/timeline) */}
          <ProvenancePanel />

          {/* Single quiet live runnable Relate Cypher 25 block */}
          <InlineRelateCypher />

          {/* Optional local .mp4 sync */}
          <div
            className={`flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[6px] border px-2.5 py-1 text-[11px] transition-[border-color,background-color] ${
              dragOver ? "border-emerald-400 bg-emerald-50" : "border-[var(--border-subtle)] bg-[var(--surface-0)]"
            }`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              onFile(e.dataTransfer.files[0]);
            }}
            data-testid="video-drop"
          >
            <span className="min-w-0 truncate text-[var(--fg-muted)]">
              {video?.url ? (
                <>
                  Synced: <code className="font-mono text-[var(--fg-primary)]">{video.name}</code>
                </>
              ) : (
                "Optional: sync local .mp4"
              )}
            </span>
            <div className="flex items-center gap-1.5">
              {video?.url && (
                <Button size="xs" variant="ghost" onClick={() => setVideo(null)}>
                  Unload
                </Button>
              )}
              <label className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[5px] border border-[var(--border-default)] bg-[var(--surface-1)] px-2 text-[11px] font-medium text-[var(--fg-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]">
                <Upload className="h-3 w-3" />
                <span>{video?.url ? "Replace" : "Choose .mp4"}</span>
                <input
                  type="file"
                  accept="video/mp4,video/*"
                  className="sr-only"
                  data-testid="video-input"
                  onChange={(e) => onFile(e.target.files?.[0])}
                />
              </label>
            </div>
            {video?.checks && video.checks.length > 0 && (
              <ul className="w-full space-y-0.5 text-left text-[11px]" data-testid="video-checks">
                {video.checks.map((c, i) => (
                  <li key={i} className={c.level === "error" ? "text-red-700" : c.level === "warn" ? "text-amber-700" : "text-emerald-700"}>
                    {c.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Right stage: Connected Relate Graph / 2D Floorplan + optional video */}
      <div className="flex min-h-0 flex-col gap-2">
        {video?.url && (
          <video
            ref={videoRef}
            src={video.url}
            className="max-h-[150px] w-full shrink-0 rounded-[6px] border border-[var(--border-subtle)] bg-black object-contain"
            muted
            playsInline
            controls
            data-testid="replay-video"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              const check = checkVideoDuration(v.duration, cartridge.manifest, cartridge.seed.cartridge.duration_ms);
              setVideo((old) =>
                old
                  ? { ...old, checks: [...old.checks.filter((c) => !c.message.startsWith("Video lasts") && !c.message.startsWith("Duration")), check] }
                  : old,
              );
              if (current) {
                const clip = clipFor(current.t_ms, v.duration);
                v.currentTime = clip.startS;
                stopAtRef.current = clip.endS;
              }
            }}
            onTimeUpdate={(e) => {
              const stop = stopAtRef.current;
              if (stop !== null && e.currentTarget.currentTime >= stop) {
                e.currentTarget.pause();
                stopAtRef.current = null;
              }
            }}
          />
        )}

        <div className="min-h-0 flex-1">
          <OrSpatialMap
            seed={cartridge.seed}
            analysis={view}
            scenario={scenario}
            currentTimeMs={mapTimeMs}
            activeCamera={mapCamera}
            chainHops={spatialHops}
            activeStepIndex={activeStepForMap}
            activeEdge={activeEdge}
            selectedEventId={selectedEventId}
            highlightEventIds={highlight}
            onSelectEvent={(id) => selectEvent(id)}
            onSelectEntity={handleSelectEntity}
            expanded={expandedGraph}
            onToggleExpand={() => setExpandedGraph((v) => !v)}
          />
        </div>
      </div>
    </div>
  );
}
