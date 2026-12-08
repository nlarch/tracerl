import {
  CanonicalGraphSchema,
  classifyBoundaryInteraction,
  computeSterileFromMs,
  createMockEmbedder,
  detectPostopStartMs,
  extractEntityResets,
  isBreachContact,
  isKnownEntity,
  msToAnchoredIso,
  shouldRemapToMakoConsole,
  type Camera,
  type CanonicalGraph,
  type ContactEdge,
  type Embedder,
  type EventNode,
  type InZoneEdge,
  type InvolvesEdge,
  type Registry,
  type VlmEvent,
  type VlmWindowOutput,
} from "@v2r/core";

export interface MergeWindowsOptions {
  cartridgeId: string;
  videoFile: string;
  videoSha256: string;
  durationMs: number;
  fps?: number;
  vlmModel: string;
  promptHash: string;
  compiledAt?: string;
  registry: Registry;
  windows: readonly VlmWindowOutput[];
  embedder?: Embedder;
  overlapToleranceMs?: number;
  healingFixesCount?: number;
}

interface CandidateEvent {
  event: VlmEvent;
  window_id: string;
}

function mergeCamera(a: Camera, b: Camera): Camera {
  if (a === b) return a;
  return "AB";
}

function eventDedupKey(ev: VlmEvent): string {
  const sortedTargets = [...ev.targets].sort().join(",");
  return `${ev.type}|${ev.actor}|${sortedTargets}`;
}

/**
 * Resolves cached/parsed VLM windows against the closed canonical registry:
 * - Rejects events referencing unknown entity or zone IDs (logged in `rejectedUnknownIds`).
 * - Deduplicates overlap events matching `(type, actor, sorted(targets))` within `<= 3000 ms`
 *   (keeps max confidence, averages `t_ms`, merges camera to `AB` when observed on both).
 * - Materializes `CONTACT`, `INVOLVES`, `IN_ZONE`, entity `sterile_from_ms` & `reset_ms`,
 *   and 384-dim embeddings into a deterministic `CanonicalGraph`.
 */
export async function mergeWindowsToCanonicalGraph(
  options: MergeWindowsOptions,
): Promise<{ graph: CanonicalGraph; rejectedUnknownIds: string[] }> {
  const {
    cartridgeId,
    videoFile,
    videoSha256,
    durationMs,
    fps = 1,
    vlmModel,
    promptHash,
    compiledAt = "2026-12-07T00:00:00.000Z",
    registry,
    windows,
    embedder = createMockEmbedder(),
    overlapToleranceMs = 3_000,
    healingFixesCount = 0,
  } = options;

  const zoneIdSet = new Set(registry.zones.map((z) => z.id));
  const hasMakoConsole = isKnownEntity(registry, "mako_console");
  const registryById = new Map(registry.entities.map((e) => [e.id, e]));
  const rejectedSet = new Set<string>();
  const validCandidates: CandidateEvent[] = [];

  const sortedWindows = [...windows].sort((a, b) => {
    if (a.t_start_ms !== b.t_start_ms) return a.t_start_ms - b.t_start_ms;
    return a.window_id.localeCompare(b.window_id);
  });

  for (const win of sortedWindows) {
    const sortedWinEvents = [...win.events].sort((a, b) => {
      if (a.t_ms !== b.t_ms) return a.t_ms - b.t_ms;
      if (a.type !== b.type) return a.type.localeCompare(b.type);
      return a.actor.localeCompare(b.actor);
    });

    for (const ev of sortedWinEvents) {
      let resolvedZone = ev.zone ?? null;
      const entityTargets: string[] = [];
      let bad = false;

      if (!isKnownEntity(registry, ev.actor)) {
        rejectedSet.add(ev.actor);
        bad = true;
      }
      for (const target of ev.targets) {
        if (isKnownEntity(registry, target)) {
          entityTargets.push(target);
        } else if (zoneIdSet.has(target)) {
          // VLM occasionally places a zone ID inside targets on ENTER_ZONE/EXIT_ZONE
          resolvedZone = resolvedZone ?? target;
        } else {
          rejectedSet.add(target);
          bad = true;
        }
      }
      if (resolvedZone && !zoneIdSet.has(resolvedZone)) {
        rejectedSet.add(resolvedZone);
        bad = true;
      }
      if (!bad) {
        // Disambiguate non-sterile Mako navigation console/monitor/base from the sterile draped robotic arm
        // when operated by non-sterile perimeter staff (circulator / anesthesiologist).
        const actorPolicy = registryById.get(ev.actor)?.sterile_policy;
        const remapConsole =
          hasMakoConsole &&
          actorPolicy === "never_sterile" &&
          ev.type !== "BREACH_SUSPECT" &&
          ev.type !== "DRAPE" &&
          shouldRemapToMakoConsole(ev.description);
        const mappedActor = remapConsole && ev.actor === "mako_robot" ? "mako_console" : ev.actor;
        const mappedTargets = remapConsole
          ? entityTargets.map((t) => (t === "mako_robot" ? "mako_console" : t))
          : entityTargets;
        validCandidates.push({
          event: { ...ev, actor: mappedActor, zone: resolvedZone, targets: [...mappedTargets].sort() },
          window_id: win.window_id,
        });
      }
    }
  }

  // Sort globally before overlap deduplication
  validCandidates.sort((a, b) => {
    if (a.event.t_ms !== b.event.t_ms) return a.event.t_ms - b.event.t_ms;
    const ka = eventDedupKey(a.event);
    const kb = eventDedupKey(b.event);
    if (ka !== kb) return ka.localeCompare(kb);
    return a.window_id.localeCompare(b.window_id);
  });

  // Deduplicate matching (type, actor, sorted(targets)) within |dt| <= 3000 ms
  const merged: CandidateEvent[] = [];
  for (const cand of validCandidates) {
    const key = eventDedupKey(cand.event);
    let matchIdx = -1;
    for (let i = merged.length - 1; i >= 0; i--) {
      const prev = merged[i];
      if (!prev) continue;
      if (cand.event.t_ms - prev.event.t_ms > overlapToleranceMs) {
        break;
      }
      if (eventDedupKey(prev.event) === key) {
        matchIdx = i;
        break;
      }
    }

    if (matchIdx === -1) {
      merged.push(cand);
    } else {
      const prev = merged[matchIdx];
      if (!prev) continue;
      const avgTime = Math.round((prev.event.t_ms + cand.event.t_ms) / 2);
      const keepPrevDesc = prev.event.confidence >= cand.event.confidence;
      merged[matchIdx] = {
        window_id: keepPrevDesc ? prev.window_id : cand.window_id,
        event: {
          type: prev.event.type,
          t_ms: avgTime,
          camera: mergeCamera(prev.event.camera, cand.event.camera),
          actor: prev.event.actor,
          targets: prev.event.targets,
          zone: prev.event.zone ?? cand.event.zone,
          description: keepPrevDesc ? prev.event.description : cand.event.description,
          confidence: Math.max(prev.event.confidence, cand.event.confidence),
        },
      };
    }
  }

  // Re-sort after averaging timestamps so seq assignment is strictly non-decreasing
  merged.sort((a, b) => {
    if (a.event.t_ms !== b.event.t_ms) return a.event.t_ms - b.event.t_ms;
    const ka = eventDedupKey(a.event);
    const kb = eventDedupKey(b.event);
    if (ka !== kb) return ka.localeCompare(kb);
    return a.event.description.localeCompare(b.event.description);
  });

  const embeddings = await embedder.embedBatch(merged.map((m) => m.event.description));
  const eventNodes: EventNode[] = [];
  const involves: InvolvesEdge[] = [];
  const rawContacts: Array<ContactEdge & { eventType: VlmEvent["type"]; description: string }> = [];
  const openZoneEntries = new Map<string, { zone_id: string; from_ms: number; camera: Camera }>();
  const inZones: InZoneEdge[] = [];

  for (let i = 0; i < merged.length; i++) {
    const item = merged[i];
    const vec = embeddings[i];
    if (!item || !vec) continue;
    const ev = item.event;
    const id = `${cartridgeId}-ev-${String(i + 1).padStart(4, "0")}`;

    eventNodes.push({
      id,
      type: ev.type,
      t_ms: ev.t_ms,
      at: msToAnchoredIso(ev.t_ms),
      seq: i + 1,
      camera: ev.camera,
      description: ev.description,
      confidence: ev.confidence,
      embedding: vec,
      source: "vlm",
      window_id: item.window_id,
    });

    involves.push({ event_id: id, entity_id: ev.actor, role: "actor" });
    for (const target of ev.targets) {
      involves.push({ event_id: id, entity_id: target, role: "target" });
    }

    const isContactEvent =
      ev.type === "CONTACT" ||
      ev.type === "HANDOVER" ||
      ev.type === "PICKUP" ||
      ev.type === "PLACE" ||
      ev.type === "BREACH_SUSPECT";
    if (isContactEvent && ev.targets.length > 0) {
      for (const target of ev.targets) {
        if (target === ev.actor) continue;
        rawContacts.push({
          from: ev.actor,
          to: target,
          t_ms: ev.t_ms,
          event_id: id,
          camera: ev.camera,
          confidence: ev.confidence,
          eventType: ev.type,
          description: ev.description,
        });
      }
      if (ev.type === "HANDOVER" && ev.targets.length > 1) {
        for (let a = 0; a < ev.targets.length; a++) {
          for (let b = a + 1; b < ev.targets.length; b++) {
            const ta = ev.targets[a];
            const tb = ev.targets[b];
            if (ta && tb) {
              rawContacts.push({
                from: ta,
                to: tb,
                t_ms: ev.t_ms,
                event_id: id,
                camera: ev.camera,
                confidence: ev.confidence,
                eventType: ev.type,
                description: ev.description,
              });
            }
          }
        }
      }
    }

    if (ev.type === "ENTER_ZONE" && ev.zone) {
      openZoneEntries.set(`${ev.actor}|${ev.zone}`, {
        zone_id: ev.zone,
        from_ms: ev.t_ms,
        camera: ev.camera,
      });
    } else if (ev.type === "EXIT_ZONE" && ev.zone) {
      const openKey = `${ev.actor}|${ev.zone}`;
      const opened = openZoneEntries.get(openKey);
      if (opened) {
        inZones.push({
          entity_id: ev.actor,
          zone_id: ev.zone,
          from_ms: opened.from_ms,
          to_ms: Math.max(opened.from_ms, ev.t_ms),
          camera: mergeCamera(opened.camera, ev.camera),
        });
        openZoneEntries.delete(openKey);
      }
    }
  }

  for (const [key, opened] of openZoneEntries.entries()) {
    const actor = key.split("|")[0] ?? "";
    if (!actor) continue;
    inZones.push({
      entity_id: actor,
      zone_id: opened.zone_id,
      from_ms: opened.from_ms,
      to_ms: durationMs,
      camera: opened.camera,
    });
  }

  inZones.sort((a, b) => {
    if (a.from_ms !== b.from_ms) return a.from_ms - b.from_ms;
    if (a.entity_id !== b.entity_id) return a.entity_id.localeCompare(b.entity_id);
    return a.zone_id.localeCompare(b.zone_id);
  });

  const resetsByEntity = extractEntityResets(eventNodes, involves);
  const drapesByEntity = new Map<string, number[]>();
  for (const ev of eventNodes) {
    if (ev.type !== "DRAPE") continue;
    for (const inv of involves) {
      if (inv.event_id === ev.id && inv.role === "target") {
        const list = drapesByEntity.get(inv.entity_id) ?? [];
        list.push(ev.t_ms);
        drapesByEntity.set(inv.entity_id, list);
      }
    }
  }

  const entities = [...registry.entities]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((reg) => {
      const sterileFrom = computeSterileFromMs(
        reg.sterile_policy,
        drapesByEntity.get(reg.id) ?? [],
      );
      return {
        id: reg.id,
        kind: reg.kind,
        role: reg.role,
        visual_signature: reg.visual_signature,
        sterile_field: sterileFrom !== null,
        sterile_from_ms: sterileFrom,
        reset_ms: resetsByEntity.get(reg.id) ?? [],
      };
    });

  // Filter non-breach routine boundary observations (proximity, aseptic gown-tie / peel-pack,
  // pre-drape robot positioning, postoperative undraping) from contamination-transmitting CONTACT edges.
  // All Event nodes & INVOLVES edges remain preserved in the graph for full provenance & Q2 search.
  const entityById = new Map(entities.map((e) => [e.id, e]));
  const postopStartMs = detectPostopStartMs(eventNodes);
  const contacts: ContactEdge[] = [];
  for (const rc of rawContacts) {
    const entA = entityById.get(rc.from);
    const entB = entityById.get(rc.to);
    if (entA && entB) {
      const breachCheck = isBreachContact(entA, entB, rc.t_ms);
      if (breachCheck.breach) {
        const nonSterileId = breachCheck.nonSterileSide === "a" ? rc.from : rc.to;
        const sterileId = breachCheck.sterileSide === "a" ? rc.from : rc.to;
        const nonSterilePolicy = registryById.get(nonSterileId)?.sterile_policy ?? "never_sterile";
        const cls = classifyBoundaryInteraction({
          eventType: rc.eventType,
          description: rc.description,
          nonSterileId,
          sterileId,
          nonSterilePolicy,
          t_ms: rc.t_ms,
          postopStartMs,
        });
        if (cls !== "physical_contact") {
          continue;
        }
      }
    }
    contacts.push({
      from: rc.from,
      to: rc.to,
      t_ms: rc.t_ms,
      event_id: rc.event_id,
      camera: rc.camera,
      confidence: rc.confidence,
    });
  }

  const graph = CanonicalGraphSchema.parse({
    cartridge: {
      id: cartridgeId,
      video_file: videoFile,
      video_sha256: videoSha256,
      duration_ms: durationMs,
      fps,
      compiler_version: "0.1.0",
      vlm_model: vlmModel,
      prompt_hash: promptHash,
      registry_version: registry.version,
      compiled_at: compiledAt,
      healing_fixes_count: healingFixesCount,
    },
    entities,
    zones: [...registry.zones]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((z) => ({ id: z.id, sterile: z.sterile })),
    windows: sortedWindows.map((w) => ({
      id: w.window_id,
      t_start_ms: w.t_start_ms,
      t_end_ms: w.t_end_ms,
      caption: w.caption,
    })),
    events: eventNodes,
    corrections: [],
    contacts,
    involves,
    in_zones: inZones,
  });

  return {
    graph,
    rejectedUnknownIds: Array.from(rejectedSet).sort(),
  };
}
