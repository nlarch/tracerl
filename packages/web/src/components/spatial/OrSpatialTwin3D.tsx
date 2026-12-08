import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Analysis } from "../../domain/analysis";
import type { SeedPayload } from "../../domain/schema";
import {
  CAMERA_PRESETS,
  collectPresentEntityIds,
  computeEntityStates,
  OR_ENTITIES_3D,
  STATE_COLOR,
  type CameraPreset,
  type Entity3DSpec,
  type SpatialHop,
  type SpatialNodeState,
} from "./sceneSpec";

export interface OrSpatialTwin3DProps {
  seed: SeedPayload;
  analysis: Analysis;
  currentTimeMs: number;
  activeCamera: string;
  chainHops: SpatialHop[];
  activeStepIndex: number;
  activeEdge: { fromId: string; toId: string; isBreach: boolean } | null;
  cameraPreset: CameraPreset;
  presetTick: number;
  onSelectEntity?: (entityId: string) => void;
  onWebglUnavailable: () => void;
}

interface EntityRig {
  id: string;
  spec: Entity3DSpec;
  group: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
  haloMat: THREE.MeshBasicMaterial;
  accentMat: THREE.MeshStandardMaterial | null;
}

function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
}

function buildEntityMesh(id: string, spec: Entity3DSpec): EntityRig {
  const group = new THREE.Group();
  group.position.set(spec.x, 0, spec.z);
  group.userData = { entityId: id };

  const metalMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.45, metalness: 0.65 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e1e26, roughness: 0.7, metalness: 0.2 });
  const drapeMat = new THREE.MeshStandardMaterial({ color: 0x164e44, roughness: 0.85, metalness: 0.05 });
  let accentMat: THREE.MeshStandardMaterial | null = null;

  if (spec.shape === "table") {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.76, 0.36), metalMat.clone());
    base.position.y = 0.38;
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.1, 0.78), darkMat.clone());
    top.position.y = 0.81;
    const drape = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.05, 0.82), drapeMat.clone());
    drape.position.y = 0.88;
    accentMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x052e22, roughness: 0.6 });
    const site = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.34), accentMat);
    site.position.set(0.18, 0.92, 0);
    group.add(base, top, drape, site);
  } else if (spec.shape === "robot") {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.42, 16), metalMat.clone());
    base.position.y = 0.21;
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.75, 14), darkMat.clone());
    column.position.y = 0.78;
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), metalMat.clone());
    shoulder.position.set(0, 1.16, 0);
    const arm1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 0.12), new THREE.MeshStandardMaterial({ color: 0xd4d4d8, roughness: 0.4, metalness: 0.3 }));
    arm1.position.set(0.22, 1.38, -0.18);
    arm1.rotation.z = -0.65;
    arm1.rotation.y = 0.55;
    accentMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x052e22, roughness: 0.5 });
    const effector = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.035, 0.38, 12), accentMat);
    effector.position.set(0.52, 1.46, -0.44);
    effector.rotation.z = -1.05;
    effector.rotation.y = 0.55;
    const shroud = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.34, 1.32, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.1, wireframe: true }),
    );
    shroud.position.y = 0.92;
    group.add(base, column, shoulder, arm1, effector, shroud);
  } else if (spec.shape === "console") {
    const cart = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.52), darkMat.clone());
    cart.position.y = 0.36;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.68, 10), metalMat.clone());
    mast.position.set(0, 1.04, 0.1);
    const screenFrame = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.44, 0.05), metalMat.clone());
    screenFrame.position.set(0, 1.36, 0.08);
    screenFrame.rotation.x = -0.25;
    accentMat = new THREE.MeshStandardMaterial({ color: 0x52525b, emissive: 0x111116, roughness: 0.4 });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.36), accentMat);
    screen.position.set(0, 1.36, 0.054);
    screen.rotation.x = -0.25;
    screen.rotation.y = Math.PI;
    group.add(cart, mast, screenFrame, screen);
  } else if (spec.shape === "mayo") {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.42), metalMat.clone());
    base.position.y = 0.025;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.88, 10), metalMat.clone());
    post.position.set(0, 0.46, 0.14);
    const tray = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.05, 0.54), drapeMat.clone());
    tray.position.y = 0.9;
    group.add(base, post, tray);
  } else if (spec.shape === "inst_table") {
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.08, 0.76), drapeMat.clone());
    top.position.y = 0.88;
    for (const [lx, lz] of [
      [-0.64, -0.3],
      [0.64, -0.3],
      [-0.64, 0.3],
      [0.64, 0.3],
    ] as const) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.86, 8), metalMat.clone());
      leg.position.set(lx, 0.43, lz);
      group.add(leg);
    }
    group.add(top);
  } else if (spec.shape === "c_arm") {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.32, 0.7), darkMat.clone());
    base.position.y = 0.16;
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.06, 10, 22, Math.PI * 1.18), metalMat.clone());
    arc.position.set(0.15, 0.96, 0);
    arc.rotation.z = -Math.PI * 0.55;
    group.add(base, arc);
  } else if (spec.shape === "person") {
    const uniformColor =
      spec.uniform === "surgeon" ? 0xd4d4d8 : spec.uniform === "scrub" ? 0x10b981 : 0x475569;
    const bodyMat = new THREE.MeshStandardMaterial({ color: uniformColor, roughness: 0.72, metalness: 0.1 });
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.88, 16), bodyMat);
    torso.position.y = 0.86;
    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.44, 14), darkMat.clone());
    legs.position.y = 0.22;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.135, 14, 12),
      new THREE.MeshStandardMaterial({ color: spec.uniform === "surgeon" ? 0xe4e4e7 : 0xa1a1aa, roughness: 0.6 }),
    );
    head.position.y = 1.46;
    accentMat = new THREE.MeshStandardMaterial({ color: uniformColor, emissive: 0x09090b, roughness: 0.5 });
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 8, 18), accentMat);
    collar.position.y = 1.3;
    collar.rotation.x = Math.PI / 2;
    group.add(legs, torso, head, collar);
  } else {
    // Tool marker at table height
    accentMat = new THREE.MeshStandardMaterial({ color: 0xa1a1aa, emissive: 0x09090b, roughness: 0.35, metalness: 0.75 });
    const puck = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), accentMat);
    puck.position.y = 0.96;
    group.add(puck);
  }

  metalMat.dispose();
  darkMat.dispose();
  drapeMat.dispose();

  // Floor status ring
  const ringRadius = spec.shape === "table" || spec.shape === "inst_table" ? 0.92 : spec.shape === "tool" ? 0.22 : 0.44;
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(ringRadius - 0.05, ringRadius, 28), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.025;
  group.add(ring);

  const haloMat = new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0 });
  const halo = new THREE.Mesh(new THREE.RingGeometry(ringRadius + 0.04, ringRadius + 0.11, 28), haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.022;
  group.add(halo);

  // Tag every child mesh with entityId for raycasting
  group.traverse((child) => {
    child.userData.entityId = id;
  });

  return { id, spec, group, ringMat, haloMat, accentMat };
}

function buildRoomEnvironment(scene: THREE.Scene): { camACone: THREE.LineSegments; camBCone: THREE.LineSegments } {
  // Subtle dark CAD floor
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 10),
    new THREE.MeshStandardMaterial({ color: 0x0b0b0f, roughness: 0.95, metalness: 0.05 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.002;
  scene.add(floor);

  // Metric floor grid
  const grid = new THREE.GridHelper(12, 24, 0x24242d, 0x18181f);
  grid.position.y = 0.002;
  scene.add(grid);

  // Sterile Field + Instrument Zone composite slab
  const sterileFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(7.7, 3.45),
    new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.06, side: THREE.DoubleSide }),
  );
  sterileFloor.rotation.x = -Math.PI / 2;
  sterileFloor.position.set(0.0, 0.008, 0.0);
  scene.add(sterileFloor);

  // Wireframe bounding box of sterile zone (height 1.85m, low-opacity architectural cage)
  const cageGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(7.7, 1.85, 3.45));
  const cage = new THREE.LineSegments(cageGeo, new THREE.LineBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.22 }));
  cage.position.set(0.0, 0.93, 0.0);
  scene.add(cage);

  // CAM A / CAM B floor divider line at x = -0.35
  const divPts = [new THREE.Vector3(-0.35, 0.015, -3.5), new THREE.Vector3(-0.35, 0.015, 3.5)];
  const divLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(divPts),
    new THREE.LineBasicMaterial({ color: 0x3f3f4a, transparent: true, opacity: 0.7 }),
  );
  scene.add(divLine);

  // Overhead CAM A & CAM B wireframe frustum cones
  const makeCamCone = (pos: [number, number, number], target: [number, number, number]): THREE.LineSegments => {
    const cone = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.ConeGeometry(0.42, 0.72, 4)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 }),
    );
    cone.position.set(...pos);
    cone.lookAt(...target);
    cone.rotateX(Math.PI / 2);
    scene.add(cone);
    return cone;
  };
  const camACone = makeCamCone([-4.9, 3.3, 2.7], [-2.0, 0.9, 0.0]);
  const camBCone = makeCamCone([4.9, 3.3, 2.7], [1.8, 0.9, 0.0]);

  return { camACone, camBCone };
}

export function OrSpatialTwin3D({
  seed,
  analysis,
  currentTimeMs,
  activeCamera,
  chainHops,
  activeStepIndex,
  activeEdge,
  cameraPreset,
  presetTick,
  onSelectEntity,
  onWebglUnavailable,
}: OrSpatialTwin3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const labelElsRef = useRef<Record<string, HTMLButtonElement | null>>({});
  const hopLabelElsRef = useRef<Record<string, HTMLDivElement | null>>({});
  const onSelectRef = useRef(onSelectEntity);
  onSelectRef.current = onSelectEntity;
  const onUnavailableRef = useRef(onWebglUnavailable);
  onUnavailableRef.current = onWebglUnavailable;

  const presentIds = useMemo(
    () => collectPresentEntityIds(seed, analysis, chainHops, activeEdge),
    [seed, analysis, chainHops, activeEdge],
  );
  const nodeStates = useMemo(
    () => computeEntityStates(presentIds, seed, analysis, currentTimeMs),
    [presentIds, seed, analysis, currentTimeMs],
  );
  const visibleHops = useMemo(
    () => chainHops.slice(0, Math.min(chainHops.length, activeStepIndex + 1)),
    [chainHops, activeStepIndex],
  );

  // Keep latest dynamic state in refs so the RAF loop reads them cleanly without tearing down WebGL.
  const dynamicRef = useRef({
    presentIds,
    nodeStates,
    visibleHops,
    activeEdge,
    activeCamera,
  });
  dynamicRef.current = { presentIds, nodeStates, visibleHops, activeEdge, activeCamera };

  const sceneRefs = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    rigs: Map<string, EntityRig>;
    arcsGroup: THREE.Group;
    camACone: THREE.LineSegments;
    camBCone: THREE.LineSegments;
    activeCurve: THREE.QuadraticBezierCurve3 | null;
    pulseMesh: THREE.Mesh | null;
    presetAnim: { fromPos: THREE.Vector3; toPos: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; start: number } | null;
  } | null>(null);

  // Initialize Three.js WebGL scene once on mount.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const canvas = document.createElement("canvas");
    canvas.className = "block h-full w-full outline-none";
    const gl =
      canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" }) ??
      canvas.getContext("webgl", { antialias: true, alpha: false });
    if (!gl) {
      onUnavailableRef.current();
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: false });
    } catch {
      onUnavailableRef.current();
      return;
    }

    container.appendChild(canvas);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x09090b, 1);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x09090b, 14, 28);

    const rect = container.getBoundingClientRect();
    const width = Math.max(320, rect.width);
    const height = Math.max(200, rect.height);
    renderer.setSize(width, height, false);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 60);
    const initial = CAMERA_PRESETS.iso;
    camera.position.set(...initial.pos);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.minDistance = 3.2;
    controls.maxDistance = 16;
    controls.target.set(...initial.target);
    controls.update();

    // Clean clinical studio lighting (no bloom)
    const hemi = new THREE.HemisphereLight(0xe4e4e7, 0x18181c, 1.1);
    const dir = new THREE.DirectionalLight(0xffffff, 1.35);
    dir.position.set(5, 9, 6);
    const rim = new THREE.DirectionalLight(0x94a3b8, 0.45);
    rim.position.set(-6, 5, -5);
    scene.add(hemi, dir, rim);

    const { camACone, camBCone } = buildRoomEnvironment(scene);

    const rigs = new Map<string, EntityRig>();
    for (const [id, spec] of Object.entries(OR_ENTITIES_3D)) {
      const rig = buildEntityMesh(id, spec);
      rig.group.visible = false;
      scene.add(rig.group);
      rigs.set(id, rig);
    }

    const arcsGroup = new THREE.Group();
    scene.add(arcsGroup);

    sceneRefs.current = {
      scene,
      camera,
      controls,
      rigs,
      arcsGroup,
      camACone,
      camBCone,
      activeCurve: null,
      pulseMesh: null,
      presetAnim: null,
    };

    // Cancel camera tween immediately if user starts orbiting/panning manually
    const onControlStart = (): void => {
      if (sceneRefs.current) sceneRefs.current.presetAnim = null;
    };
    controls.addEventListener("start", onControlStart);

    // Raycasting for hover + click
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const hitEntityAt = (clientX: number, clientY: number): string | null => {
      const r = canvas.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return null;
      pointer.x = ((clientX - r.left) / r.width) * 2 - 1;
      pointer.y = -((clientY - r.top) / r.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const visibleGroups = [...rigs.values()].filter((x) => x.group.visible).map((x) => x.group);
      const hits = raycaster.intersectObjects(visibleGroups, true);
      const hitId = hits[0]?.object.userData?.entityId;
      return typeof hitId === "string" ? hitId : null;
    };

    const onPointerMove = (e: PointerEvent): void => {
      canvas.style.cursor = hitEntityAt(e.clientX, e.clientY) ? "pointer" : "grab";
    };
    const onPointerDown = (e: PointerEvent): void => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent): void => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;
      const id = hitEntityAt(e.clientX, e.clientY);
      if (id) onSelectRef.current?.(id);
    };

    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);

    const onLost = (e: Event): void => {
      e.preventDefault();
      onUnavailableRef.current();
    };
    canvas.addEventListener("webglcontextlost", onLost);

    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const w = Math.max(200, entry.contentRect.width);
      const h = Math.max(160, entry.contentRect.height);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    ro.observe(container);

    const projVec = new THREE.Vector3();
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let raf = 0;

    const animate = (now: number): void => {
      raf = requestAnimationFrame(animate);
      const sr = sceneRefs.current;
      if (!sr) return;

      // Smooth preset camera transition
      if (sr.presetAnim) {
        const k = Math.min(1, (now - sr.presetAnim.start) / 380);
        const eased = 1 - (1 - k) ** 3;
        sr.camera.position.lerpVectors(sr.presetAnim.fromPos, sr.presetAnim.toPos, eased);
        sr.controls.target.lerpVectors(sr.presetAnim.fromTarget, sr.presetAnim.toTarget, eased);
        if (k >= 1) sr.presetAnim = null;
      }

      sr.controls.update();

      // Travel single pulse sphere along active causal arc
      if (sr.activeCurve && sr.pulseMesh && !reducedMotion) {
        const u = (now % 1400) / 1400;
        sr.activeCurve.getPoint(u, sr.pulseMesh.position);
      }

      renderer.render(sr.scene, sr.camera);

      // Update projected HTML overlay labels without triggering React re-renders
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w > 0 && h > 0) {
        const { presentIds: ids, visibleHops: hops } = dynamicRef.current;
        for (const id of ids) {
          const el = labelElsRef.current[id];
          const spec = OR_ENTITIES_3D[id];
          if (!el || !spec) continue;
          projVec.set(spec.x, spec.anchorY, spec.z).project(sr.camera);
          if (projVec.z > 1) {
            el.style.opacity = "0";
            continue;
          }
          const sx = Math.max(32, Math.min(w - 32, (projVec.x * 0.5 + 0.5) * w));
          const sy = Math.max(22, Math.min(h - 14, (-projVec.y * 0.5 + 0.5) * h));
          el.style.opacity = el.dataset.show === "true" ? "1" : "";
          el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        }

        const lastHop = hops.at(-1);
        if (lastHop) {
          const el = hopLabelElsRef.current[lastHop.id];
          const s1 = OR_ENTITIES_3D[lastHop.fromId];
          const s2 = OR_ENTITIES_3D[lastHop.toId];
          if (el && s1 && s2) {
            const peakY = 1.95 + lastHop.hop * 0.22;
            const mx = (s1.x + s2.x) / 2;
            const mz = (s1.z + s2.z) / 2;
            const my = 0.25 * s1.anchorY + 0.5 * peakY + 0.25 * s2.anchorY;
            projVec.set(mx, my, mz).project(sr.camera);
            if (projVec.z <= 1) {
              const sx = Math.max(30, Math.min(w - 30, (projVec.x * 0.5 + 0.5) * w));
              const sy = Math.max(18, Math.min(h - 18, (-projVec.y * 0.5 + 0.5) * h));
              el.style.opacity = "1";
              el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
            } else {
              el.style.opacity = "0";
            }
          }
        }
      }
    };
    raf = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.removeEventListener("start", onControlStart);
      controls.dispose();
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("webglcontextlost", onLost);
      disposeObject(scene);
      renderer.dispose();
      if (canvas.parentElement === container) container.removeChild(canvas);
      sceneRefs.current = null;
    };
  }, []);

  // Trigger camera preset interpolation when preset or presetTick changes.
  useEffect(() => {
    const sr = sceneRefs.current;
    if (!sr) return;
    const target = CAMERA_PRESETS[cameraPreset];
    sr.presetAnim = {
      fromPos: sr.camera.position.clone(),
      toPos: new THREE.Vector3(...target.pos),
      fromTarget: sr.controls.target.clone(),
      toTarget: new THREE.Vector3(...target.target),
      start: performance.now(),
    };
  }, [cameraPreset, presetTick]);

  // Synchronize entity visibility, semantic state colors, camera cones, and 3D causal arcs.
  useEffect(() => {
    const sr = sceneRefs.current;
    if (!sr) return;
    const presentSet = new Set(presentIds);

    for (const [id, rig] of sr.rigs) {
      rig.group.visible = presentSet.has(id);
      if (!rig.group.visible) continue;
      const st = nodeStates.get(id) ?? "sterile";
      const hex = new THREE.Color(STATE_COLOR[st]);
      rig.ringMat.color.copy(hex);
      rig.ringMat.opacity = st === "nonsterile" ? 0.45 : st === "sterile" ? 0.65 : 0.95;

      const isActiveTarget =
        visibleHops.at(-1)?.toId === id ||
        visibleHops.at(-1)?.fromId === id ||
        activeEdge?.toId === id ||
        activeEdge?.fromId === id;
      rig.haloMat.color.copy(hex);
      rig.haloMat.opacity = st === "breach" || isActiveTarget ? 0.65 : 0;

      if (rig.accentMat && rig.spec.shape !== "person") {
        rig.accentMat.color.copy(hex);
        rig.accentMat.emissive.copy(hex).multiplyScalar(st === "breach" || st === "contaminated" ? 0.35 : 0.12);
      }
    }

    // Highlight active camera frustums
    const camAActive = activeCamera === "A" || activeCamera === "AB";
    const camBActive = activeCamera === "B" || activeCamera === "AB";
    (sr.camACone.material as THREE.LineBasicMaterial).opacity = camAActive ? 0.55 : 0.14;
    (sr.camBCone.material as THREE.LineBasicMaterial).opacity = camBActive ? 0.55 : 0.14;

    // Rebuild elevated 3D propagation arcs
    disposeObject(sr.arcsGroup);
    sr.arcsGroup.clear();
    sr.activeCurve = null;
    sr.pulseMesh = null;

    const addArc = (fromId: string, toId: string, colorHex: number, isCurrent: boolean, hopIndex: number): void => {
      const s1 = OR_ENTITIES_3D[fromId];
      const s2 = OR_ENTITIES_3D[toId];
      if (!s1 || !s2) return;
      const p1 = new THREE.Vector3(s1.x, s1.anchorY, s1.z);
      const p2 = new THREE.Vector3(s2.x, s2.anchorY, s2.z);
      const mid = p1.clone().add(p2).multiplyScalar(0.5);
      mid.y = 1.95 + hopIndex * 0.22;
      const curve = new THREE.QuadraticBezierCurve3(p1, mid, p2);
      const radius = isCurrent ? 0.032 : 0.018;
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: isCurrent ? 0.95 : 0.42 });
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, radius, 8, false), mat);
      sr.arcsGroup.add(tube);

      // Arrowhead near destination
      const tangent = curve.getTangent(0.96).normalize();
      const arrowPos = curve.getPoint(0.95);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(radius * 2.4, radius * 5.2, 8), mat.clone());
      arrow.position.copy(arrowPos);
      arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
      sr.arcsGroup.add(arrow);

      if (isCurrent) {
        const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), new THREE.MeshBasicMaterial({ color: 0xf4f4f5 }));
        pulse.position.copy(p1);
        sr.arcsGroup.add(pulse);
        sr.activeCurve = curve;
        sr.pulseMesh = pulse;
      }
    };

    if (visibleHops.length > 0) {
      visibleHops.forEach((h, i) => {
        const isCurrent = i === visibleHops.length - 1;
        addArc(h.fromId, h.toId, h.hop === 0 ? 0xef4444 : 0xf59e0b, isCurrent, h.hop);
      });
    } else if (activeEdge) {
      addArc(activeEdge.fromId, activeEdge.toId, activeEdge.isBreach ? 0xef4444 : 0x10b981, true, 0);
    }
  }, [presentIds, nodeStates, visibleHops, activeEdge, activeCamera]);

  const activeHop = visibleHops.at(-1);
  const highlightedIds = new Set<string>([
    ...visibleHops.flatMap((h) => [h.fromId, h.toId]),
    ...(activeEdge ? [activeEdge.fromId, activeEdge.toId] : []),
  ]);

  return (
    <div className="relative h-full min-h-[220px] w-full overflow-hidden rounded-[3px] border border-[var(--border-subtle)] bg-[var(--surface-0)]">
      <div ref={containerRef} className="h-full w-full" aria-label="Interactive 3D CAD operating room twin" />

      {/* Projected crisp HTML labels & accessible E2E entity anchors */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {presentIds.map((id) => {
          const spec = OR_ENTITIES_3D[id];
          if (!spec) return null;
          const st: SpatialNodeState = nodeStates.get(id) ?? "sterile";
          const isImportant =
            st === "breach" ||
            st === "contaminated" ||
            st === "reset" ||
            highlightedIds.has(id) ||
            id === "patient_site" ||
            id === "mako_robot" ||
            id === "circulator" ||
            id === "scrub_nurse";
          const tone =
            st === "breach"
              ? "border-red-500/70 bg-red-950/90 text-red-200"
              : st === "contaminated"
                ? "border-amber-500/70 bg-amber-950/90 text-amber-200"
                : st === "reset"
                  ? "border-emerald-500/70 bg-emerald-950/90 text-emerald-200"
                  : st === "nonsterile"
                    ? "border-zinc-700 bg-zinc-900/85 text-zinc-400"
                    : "border-emerald-500/35 bg-zinc-950/85 text-emerald-300";
          return (
            <button
              key={id}
              ref={(el) => {
                labelElsRef.current[id] = el;
              }}
              type="button"
              onClick={() => onSelectEntity?.(id)}
              data-testid={`spatial-node-${id}`}
              data-state={st}
              data-show={isImportant ? "true" : "false"}
              className={`pointer-events-auto absolute top-0 left-0 rounded-[3px] border px-1.5 py-0.5 font-mono text-[9px] leading-none whitespace-nowrap transition-opacity ${tone} ${
                isImportant ? "opacity-100" : "opacity-0 hover:opacity-100"
              }`}
              title={`${spec.short} (${st})`}
            >
              {spec.short}
            </button>
          );
        })}

        {visibleHops.map((h, i) => {
          const isCurrent = i === visibleHops.length - 1;
          return (
            <div
              key={`${h.id}-${i}`}
              ref={(el) => {
                hopLabelElsRef.current[h.id] = el;
              }}
              data-testid="spatial-hop"
              className={`absolute top-0 left-0 rounded-[3px] border px-1.5 py-0.5 font-mono text-[9px] font-semibold leading-none whitespace-nowrap ${
                isCurrent
                  ? h.hop === 0
                    ? "border-red-500 bg-zinc-950/95 text-red-300"
                    : "border-amber-500 bg-zinc-950/95 text-amber-300"
                  : "hidden"
              }`}
            >
              {h.hop === 0 ? "BREACH" : `HOP ${h.hop}`}
            </div>
          );
        })}
      </div>

      <div className="pointer-events-none absolute right-2 bottom-1.5 font-mono text-[9px] text-[var(--fg-muted)]">
        {activeHop ? `Active: ${OR_ENTITIES_3D[activeHop.fromId]?.short ?? activeHop.fromId} → ${OR_ENTITIES_3D[activeHop.toId]?.short ?? activeHop.toId}` : "Drag to orbit · Scroll to zoom · Click entity"}
      </div>
    </div>
  );
}
