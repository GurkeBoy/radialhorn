// 3D-Ansicht (Luftvolumen oder Schale) mit three.js: Drehen/Zoomen/Verschieben (OrbitControls),
// Flächen oder Gitter, optional Treiber und Raumecke als Bezug. Das Netz entsteht in einem Web
// Worker (mesh.worker.js), damit Slider und 2D-Ansichten beim Neuaufbau flüssig bleiben.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../i18n.js";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { ACCENTS, COLOR, FONT, FONT_UI, SCENE, THEME_HEX, UI, useAccent, useTheme } from "../theme.js";
import { useSize, usePersistentState } from "../hooks.js";
import { createLatestWorker } from "../latest-worker.js";
import { Warn } from "./ui.jsx";
import { CUT_AXES, createSectionCut, cutBounds, cutPlane } from "./section-cut.js";

const SECTION_KEYS = ["traktrix", "klothoide", "linear", "rim", "flansch", "lamellen", "wandrippen"];
const isAccentSection = section => section === "flansch" || section === "wandrippen" || section === "lamellen";

/** Dreiecke bzw. Strecken [p, …] als BufferGeometry (Punkte [x, h, z]). */
function bufferGeometry(items) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(items.flat(2), 3));
  return g;
}

/**
 * Alle Materialien der Szene: Horn je Sektion (Flächen, Gitter), Treiber, Raumecke, Konflikt-
 * Bohrungen. Einmal angelegt und für jedes neue Netz wiederverwendet; Farben werden bei Theme-
 * oder Moduswechsel (Material | Zonen) direkt aktualisiert.
 */
function sceneMaterials(pal, mode, accentHex) {
  return {
    sections: Object.fromEntries(SECTION_KEYS.map(section => {
      const col = mode === "material" ? (isAccentSection(section) ? accentHex : pal.hornMaterial) : pal.sections[section];
      return [section, {
        faces: new THREE.MeshStandardMaterial({
          color: col, side: THREE.DoubleSide, roughness: mode === "material" ? 0.56 : 0.72, metalness: mode === "material" ? 0.08 : 0,
          polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
        }),
        grid: new THREE.LineBasicMaterial({ color: pal.sections[section], transparent: true, opacity: 0.85 }),
      }];
    })),
    driver: new THREE.MeshStandardMaterial({ color: pal.driver, roughness: 0.65, metalness: 0.1, side: THREE.DoubleSide }),
    edge: new THREE.LineBasicMaterial({ color: pal.edge, transparent: true, opacity: 0.34 }),
    corner: new THREE.MeshStandardMaterial({
      color: pal.corner, transparent: true, opacity: 0.10, side: THREE.DoubleSide, depthWrite: false,
    }),
    conflict: new THREE.MeshBasicMaterial({ color: pal.konflikt, side: THREE.DoubleSide }),
    conflictLine: new THREE.LineBasicMaterial({ color: pal.konflikt }),
  };
}

/** Materialfarben bei Wechsel zwischen Hell/Dunkel, Akzentfarbe oder Studio-Material/Zonen ohne Shader-Neubau aktualisieren. */
function applyMaterialTheme(materials, pal, mode, accentHex) {
  const matMode = mode === "material";
  for (const section of SECTION_KEYS) {
    const m = materials.sections[section];
    m.faces.color.set(matMode ? (isAccentSection(section) ? accentHex : pal.hornMaterial) : pal.sections[section]);
    m.faces.roughness = matMode ? 0.56 : 0.72;
    m.faces.metalness = matMode ? 0.08 : 0;
    m.grid.color.set(pal.sections[section]);
  }
  materials.driver.color.set(pal.driver);
  materials.edge.color.set(pal.edge);
  materials.corner.color.set(pal.corner);
  materials.conflict.color.set(pal.konflikt);
  materials.conflictLine.color.set(pal.konflikt);
}

function disposeMaterials({ sections, ...rest }) {
  for (const m of [...Object.values(sections).flatMap(Object.values), ...Object.values(rest)]) m.dispose();
}

const SHELL_SECTIONS = new Set(["traktrix", "klothoide", "linear", "rim"]);

/**
 * Horn als Gruppe aus den Puffern des Workers: je Sektion Flächen und Gitterlinien (Kappen des
 * Luftvolumens werden nicht angefordert). Kantenlinien (EdgesGeometry) für die zusammenhängenden
 * Horn-Sektionen gemeinsam bilden, damit an glatten Übergängen (Traktrix/Klothoide/Gerade) keine
 * künstlichen Trennlinien entstehen.
 */
function hornGroup(sections, materials) {
  const group = new THREE.Group();
  const shellChunks = [];
  for (const { section, positions, normals, lines } of sections) {
    const faces = new THREE.BufferGeometry();
    faces.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    faces.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    const mesh = new THREE.Mesh(faces, materials.sections[section].faces);
    mesh.userData.kind = "faces";
    const grid = new THREE.BufferGeometry();
    grid.setAttribute("position", new THREE.BufferAttribute(lines, 3));
    const gridMesh = new THREE.LineSegments(grid, materials.sections[section].grid);
    gridMesh.userData.kind = "grid";
    group.add(mesh, gridMesh);
    if (SHELL_SECTIONS.has(section)) {
      shellChunks.push(positions);
    } else {
      const edgeMesh = new THREE.LineSegments(new THREE.EdgesGeometry(faces, 28), materials.edge);
      edgeMesh.userData.kind = "edges";
      group.add(edgeMesh);
    }
  }
  if (shellChunks.length) {
    const total = shellChunks.reduce((n, a) => n + a.length, 0);
    const merged = new Float32Array(total);
    let offset = 0;
    for (const a of shellChunks) { merged.set(a, offset); offset += a.length; }
    const shellGeo = new THREE.BufferGeometry();
    shellGeo.setAttribute("position", new THREE.BufferAttribute(merged, 3));
    const shellEdges = new THREE.LineSegments(new THREE.EdgesGeometry(shellGeo, 28), materials.edge);
    shellGeo.dispose();
    shellEdges.userData.kind = "edges";
    group.add(shellEdges);
  }
  return group;
}

const GIZMO_SIZE = 96;   // Kantenlänge des Koordinatenkreuzes unten links [px]

// Achsen wie in STL und STEP (export/stl.js: toCad): X = Breite, Y = Hornachse (zum Mund), Z = Höhe. Die Szene rechnet in [x, h, z],
// CAD-X ist deshalb die Gegenrichtung der Szenen-x-Achse.
const GIZMO_AXES = [["X", [-1, 0, 0], THEME_HEX.dark.axes.X], ["Y", [0, 0, 1], THEME_HEX.dark.axes.Y], ["Z", [0, 1, 0], THEME_HEX.dark.axes.Z]];

/** Buchstabe als Bild, das immer zur Kamera zeigt. */
function letterSprite(letter, color) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.font = `500 48px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(letter, 32, 34);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false }));
  sprite.scale.setScalar(0.7);
  return sprite;
}

/**
 * Koordinatenkreuz: eigene kleine Szene mit paralleler Projektion, die nur die Drehung der Hauptkamera übernimmt – es bleibt an seiner Stelle
 * und unabhängig von Zoom und Verschieben gleich groß. draw zeichnet es nach der Hauptszene in die untere linke Ecke.
 */
function axisGizmo() {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1.6, 1.6, 1.6, -1.6, 0.1, 20);
  const shaft = new THREE.CylinderGeometry(0.045, 0.045, 0.78, 12), tip = new THREE.ConeGeometry(0.13, 0.28, 16);
  for (const [letter, dir, color] of GIZMO_AXES) {
    const d = new THREE.Vector3(...dir), material = new THREE.MeshBasicMaterial({ color });
    for (const [geometry, at] of [[shaft, 0.39], [tip, 0.9]]) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(d).multiplyScalar(at);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
      scene.add(mesh);
    }
    const sprite = letterSprite(letter, color);
    sprite.position.copy(d).multiplyScalar(1.3);
    scene.add(sprite);
  }
  const size = new THREE.Vector2();
  return {
    draw(renderer, view, lift = 0) {
      camera.quaternion.copy(view.quaternion);
      camera.position.set(0, 0, 5).applyQuaternion(view.quaternion);
      renderer.getSize(size);
      renderer.autoClear = false;              // das Bild der Hauptszene bleibt stehen
      renderer.clearDepth();
      renderer.setViewport(4, 4 + lift, GIZMO_SIZE, GIZMO_SIZE);       // lift: über der Schnitt-Leiste
      renderer.render(scene, camera);
      renderer.setViewport(0, 0, size.x, size.y);
      renderer.autoClear = true;
    },
    dispose() {
      scene.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });
    },
  };
}

const FINE_DELAY = 300;   // ms ohne neue Eingabe, bis das feine Netz gerechnet wird

const NO_MESH = { sections: null, error: null };

/**
 * Netz im Web Worker bauen lassen, in zwei Stufen: bei jeder neuen Eingabe sofort ein Entwurf
 * (grobes Netz, flach schattiert – beim Ziehen schnell), nach FINE_DELAY ms Ruhe das feine,
 * geglättete Netz. Es läuft höchstens eine Berechnung; Aufträge, die währenddessen eintreffen,
 * ersetzen einander, nur der jeweils neueste wird danach gerechnet. Jedes fertige Netz wird
 * gezeigt, auch wenn inzwischen eine neuere Eingabe wartet: der Worker rechnet der Reihe nach,
 * jedes Ergebnis ist also neuer als das angezeigte. Beim Ziehen kommen die Eingaben schneller,
 * als ein Entwurf dauert – nur passende Ergebnisse zu zeigen hieß, fast alle zu verwerfen, das
 * Modell blieb stehen. Liefert { sections, error }: null ohne Eingabe; scheitert ein Netz,
 * verschwindet das alte Modell (es gehört zu einem älteren Entwurf) und error nennt die Ursache.
 */
function useMeshWorker(input) {
  const [result, setResult] = useState(NO_MESH);
  const state = useRef(null);
  useEffect(() => {
    const st = { wanted: null, timer: 0, latest: createLatestWorker({
      create: () => new Worker(new URL("../mesh.worker.js", import.meta.url), { type: "module" }),
      message: job => ({ input: { ...job.input, quality: job.quality } }),
      onResult: data => { if (st.wanted) setResult({ sections: data.sections, error: null }); },   // ohne Eingabe (ungültig): verwerfen
      onError: msg => { console.error("3D-Netz:", msg); if (st.wanted) setResult({ sections: null, error: msg }); },
    }) };
    state.current = st;
    return () => { clearTimeout(st.timer); st.latest.close(); state.current = null; };
  }, []);
  useEffect(() => {
    const st = state.current;
    if (!st) return;
    st.wanted = input;
    clearTimeout(st.timer);
    if (!input) { st.latest.skip(); return; }
    st.latest.request({ input, quality: "draft" });
    st.timer = setTimeout(() => st.latest.request({ input, quality: "fine" }), FINE_DELAY);
  }, [input]);
  return input ? result : NO_MESH;
}

/**
 * Dezentes Bodenraster (50-mm-Teilung) unterhalb der tiefsten Stelle des Horns als räumlicher Maßstab.
 */
function floorGridGroup(s, top, pal) {
  const zMin = Math.min(s.hatTipZ, 0), zMax = s.zApex;
  const span = Math.max(zMax - zMin, 2 * (s.xMouth ?? 200), 2 * top, 300);
  const size = Math.ceil((span * 2.2) / 100) * 100;
  const divisions = Math.max(8, Math.round(size / 50));
  const helper = new THREE.GridHelper(size, divisions, pal.gridCenter, pal.gridLine);
  const mats = Array.isArray(helper.material) ? helper.material : [helper.material];
  for (const m of mats) { m.transparent = true; m.opacity = 0.45; m.depthWrite = false; }
  helper.position.set(0, -top - 0.5, (zMin + zMax) / 2);
  const group = new THREE.Group();
  group.add(helper);
  return group;
}

/**
 * Treiber (Zylinder Ø dw, Länge dh, Achse = Hornachse z, deckend) und Raumecken-Wände
 * (halbtransparent) als Bezug, einzeln ein- und ausblendbar (userData.kind "driver" / "corner"). Die Wände reichen
 * doppelt so weit nach oben und unten wie das höchste Teil (Treiber, Mund samt Wandstärke,
 * Flansch) – sie sollen als Wand lesbar sein, nicht als Rahmen ums Horn.
 * @param top  halbe Höhe des höchsten Teils über der Achse [mm]
 * @param materials  sceneMaterials
 */
function referenceGroup(s, dw, dh, top, showRaumecke, materials) {
  const group = new THREE.Group();
  const cylinder = new THREE.CylinderGeometry(dw / 2, dw / 2, dh, 64);
  cylinder.rotateX(Math.PI / 2);                 // three.js-Zylinder liegen auf Y, die Hornachse ist Z
  const driver = new THREE.Mesh(cylinder, materials.driver);
  driver.position.set(0, 0, -dh / 2);
  driver.userData.kind = "driver";
  group.add(driver);
  if (showRaumecke) {
    const halfMax = 2 * top;
    const endX = dw / 2 + (s.zApex + dh);
    for (const sign of [1, -1]) {
      const wall = bufferGeometry([
        [[0, -halfMax, s.hatTipZ], [sign * endX, -halfMax, s.zApex], [sign * endX, halfMax, s.zApex]],
        [[0, -halfMax, s.hatTipZ], [sign * endX, halfMax, s.zApex], [0, halfMax, s.hatTipZ]],
      ]);
      wall.computeVertexNormals();
      const mesh = new THREE.Mesh(wall, materials.corner);
      mesh.userData.kind = "corner";
      group.add(mesh);
    }
  }
  return group;
}

/**
 * Schwerpunkt als Kugel (Radius ≈ 1 % der Gesamtgröße) mit Achsenkreuz; ohne Tiefentest und über allem gezeichnet, damit er
 * auch im Inneren des Horns zu sehen ist.
 * @param c     [x, h, z] [mm]
 * @param size  Gesamtgröße des Horns [mm]
 */
function centroidGroup(c, size) {
  const group = new THREE.Group(), r = Math.max(2, size * 0.012);
  const material = new THREE.MeshBasicMaterial({ color: SCENE.focus, depthTest: false, transparent: true });
  const line = new THREE.LineBasicMaterial({ color: SCENE.focus, depthTest: false });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), material);
  ball.renderOrder = 999;
  group.add(ball);
  for (const [dx, dy, dz] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
    const axis = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-dx * 3 * r, -dy * 3 * r, -dz * 3 * r), new THREE.Vector3(dx * 3 * r, dy * 3 * r, dz * 3 * r)]), line);
    axis.renderOrder = 999;
    group.add(axis);
  }
  group.position.set(c[0], c[1], c[2]);
  return group;
}

/**
 * Bohrungen, die nicht gebohrt werden können (in der Schale): rote Scheibe mit Ring auf der
 * Flanschrückseite und Ring an der Vorderseite, damit das Bohrbild trotzdem sichtbar ist.
 * @param materials  sceneMaterials
 */
function conflictGroup(flange, materials) {
  const group = new THREE.Group();
  if (!flange?.conflicts.length) return group;
  const { conflict: material, conflictLine: lineMaterial } = materials;
  const r = flange.holes.diameter / 2;
  for (const [x, h] of flange.conflicts) {
    const disk = new THREE.Mesh(new THREE.CircleGeometry(r, 32), material);
    disk.position.set(x, h, -0.05);              // knapp vor der Rückseite (z = 0)
    group.add(disk);
    for (const z of [-0.1, flange.thickness]) {
      const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(
        Array.from({ length: 48 }, (_, k) => new THREE.Vector3(
          x + r * 1.3 * Math.cos(2 * Math.PI * k / 48), h + r * 1.3 * Math.sin(2 * Math.PI * k / 48), z))), lineMaterial);
      group.add(ring);
    }
  }
  return group;
}

/** Geometrien einer Gruppe freigeben (die Materialien gehören der Ansicht, sceneMaterials). */
function disposeGroup(group) {
  group.traverse(o => o.geometry?.dispose());
}

const FOV = 35;                                   // senkrechter Bildwinkel der perspektivischen Kamera [°]
const TAN_HALF = Math.tan(THREE.MathUtils.degToRad(FOV / 2));

/**
 * Ausschnitt der parallelen Projektion: half ist die halbe Länge der kürzeren Bildseite in mm. So bleibt das Eingepasste auch sichtbar,
 * wenn sich das Seitenverhältnis erst nach dem Einpassen einstellt oder ändert (Fenster, Vollbild).
 */
function setExtent(camera, half, aspect) {
  const v = half / Math.min(1, aspect);
  camera.userData.half = half;
  camera.left = -v * aspect;
  camera.right = v * aspect;
  camera.top = v;
  camera.bottom = -v;
  camera.updateProjectionMatrix();
}

const PANEL_LIFT = 86;   // Höhe der Schnitt-Leiste unten [px]: so weit rückt das Koordinatenkreuz hoch

/** Gespeicherter Zustand einer Schnittebene: an/aus, Tiefe als Anteil der Ausdehnung (bleibt beim Ändern des Horns sinnvoll), Seite. */
function useCutAxis(axis) {
  const [on, setOn] = usePersistentState(`view3d.cut${axis}`, false);
  const [depth, setDepth] = usePersistentState(`view3d.cut${axis}Depth`, 0);   // 0: nichts weggeschnitten
  const [flip, setFlip] = usePersistentState(`view3d.cut${axis}Flip`, false);
  return { on, setOn, depth, setDepth, flip, setFlip };
}

/** Leiste unten in der Ansicht: je Achse Ebene an/aus, Tiefe und welche Seite wegfällt. */
function SectionPanel({ cuts, bounds, tr }) {
  return (
    <div onPointerDown={e => e.stopPropagation()} style={{
      position: "absolute", left: 6, right: 6, bottom: 6, maxWidth: 360, marginLeft: "auto", zIndex: 10, padding: "6px 8px",
      background: UI.overlay, border: `1px solid ${UI.borderControl}`, borderRadius: 6, display: "flex", flexDirection: "column", gap: 2,
    }}>
      {CUT_AXES.map(axis => {
        const c = cuts[axis];
        return (
          <div key={axis} style={{ display: "grid", gridTemplateColumns: "28px minmax(0, 1fr) 58px 28px", alignItems: "center", gap: 6 }}>
            <ViewButton active={c.on} onClick={() => c.setOn(v => !v)} title={tr("view.sectionAxis", { axis })}>{axis}</ViewButton>
            {/* eslint-disable-next-line no-restricted-syntax -- eigener schmaler Regler im Bild: ohne Zahlenfeld, zieht beim Bewegen den Schnitt mit an */}
            <input type="range" min={0} max={1000} step={1} value={Math.round(c.depth * 1000)} aria-label={tr("view.sectionAxis", { axis })}
              onChange={e => { c.setDepth(Number(e.target.value) / 1000); c.setOn(true); }}
              style={{ width: "100%", margin: 0, accentColor: UI.accent, opacity: c.on ? 1 : 0.45 }} />
            <span style={{ fontSize: 10, color: c.on ? UI.text : UI.faint, fontFamily: FONT, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
              {cutPlane(axis, c, bounds).depth.toFixed(0)} mm
            </span>
            <ViewButton active={c.flip} onClick={() => c.setFlip(v => !v)} title={tr("view.sectionFlip")}>⇄</ViewButton>
          </div>
        );
      })}
    </div>
  );
}

/** Kamera so setzen, dass das Horn schräg von vorn oben vollständig zu sehen ist. */
function frame(t) {
  const { camera, controls } = t;
  const sphere = new THREE.Box3().setFromObject(t.horn).getBoundingSphere(new THREE.Sphere());
  // Abstand mit Reserve: durch die Perspektive wirken die kameranahen Mundecken größer
  const dist = sphere.radius / Math.sin(THREE.MathUtils.degToRad(FOV / 2)) * 1.45;
  const dir = new THREE.Vector3(0.8, 1.0, 1.2).normalize();
  t.radius = sphere.radius;
  controls.target.copy(sphere.center);
  camera.position.copy(sphere.center).addScaledVector(dir, dist);
  camera.zoom = 1;
  if (camera.isOrthographicCamera) {
    camera.near = -dist * 10;                    // parallel: der Kameraabstand zählt nicht, nichts darf abgeschnitten werden
    camera.far = dist * 10;
    setExtent(camera, sphere.radius * 1.1, t.aspect);
  } else {
    camera.near = dist / 100;
    camera.far = dist * 10;
    camera.updateProjectionMatrix();
  }
  controls.update();
}

/**
 * Zwischen perspektivischer und paralleler Kamera wechseln: Blickrichtung und Größe am Drehpunkt bleiben.
 */
function setProjection(t, parallel) {
  const from = t.camera, to = parallel ? t.cameras.parallel : t.cameras.perspective;
  if (from === to) return;
  const offset = from.position.clone().sub(t.controls.target);
  const dist = offset.length();
  t.camera = to;
  t.controls.object = to;
  if (dist > 0 && t.framed) {
    // halbe Bildhöhe am Drehpunkt [mm]
    const half = from.isOrthographicCamera ? (from.top - from.bottom) / 2 / from.zoom : dist * TAN_HALF;
    to.zoom = 1;
    if (parallel) {
      to.position.copy(from.position);
      to.near = -dist * 10;
      to.far = dist * 10;
      setExtent(to, half * Math.min(1, t.aspect), t.aspect);
    } else {
      const d = half / TAN_HALF;
      to.position.copy(t.controls.target).addScaledVector(offset.normalize(), d);
      to.near = d / 100;
      to.far = d + 20 * t.radius;
      to.updateProjectionMatrix();
    }
    t.controls.update();
  }
}

/**
 * @param curve, hypexT, fillet  Seitenprofil (der Worker baut daraus makeProfile nach)
 * @param wall     Wandstärke [mm]; 0 zeigt das Luftvolumen, > 0 die Schale
 * @param edgeR    Radius der gerundeten Längskanten außen [mm], 0 = scharf
 * @param flange   aufgelöster Throat-Flansch (flangeLayout) oder null, nur mit Schale
 * @param morph    Übergang rund → eckig am Throat (throatMorph) oder null
 * @param vanes    Lamellen (vanes.js, resolveVanes) oder null
 * @param wallRibs Wandrippen (wall-ribs.js, resolveWallRibs) oder null, nur mit Schale
 * @param centroid Schwerpunkt [x, h, z] der Schale (nur mit Wandstärke) oder null – dann ist der Knopf ausgegraut
 */
export const Ansicht3D = memo(function Ansicht3D({ s, rt, dw, dh, hMouth, curve, hypexT, fillet, wall, edgeR = 0, flange, morph = null, showRaumecke, centroid = null, vanes = null, wallRibs = null }) {
  const tr = useT();
  const theme = useTheme();
  const accent = useAccent();
  const accentHex = (ACCENTS[accent] ?? ACCENTS.ral2002)[theme] ?? THEME_HEX.light.flangeMaterial;
  const containerRef = useRef(null);
  const { w, h } = useSize(containerRef);
  const three = useRef(null);
  // Ansichtsschalter werden gespeichert: nach Strg+R oder Neustart gilt der letzte Zustand
  const [materialMode, setMaterialMode] = usePersistentState("view3d.materialMode", "material");
  const [wireframe, setWireframe] = usePersistentState("view3d.wireframe", false);
  const [showDriver, setShowDriver] = usePersistentState("view3d.driver", true);
  const [showCorner, setShowCorner] = usePersistentState("view3d.corner", true);
  const [showFloor, setShowFloor] = usePersistentState("view3d.floorGrid", true);
  const [showCentroid, setShowCentroid] = usePersistentState("view3d.centroid", true);
  const [parallel, setParallel] = usePersistentState("view3d.parallel", false);   // technische Ansicht ohne Fluchtpunkte
  const [cutPanel, setCutPanel] = usePersistentState("view3d.cutPanel", false);
  const cuts = { X: useCutAxis("X"), Y: useCutAxis("Y"), Z: useCutAxis("Z") };

  const meshInput = useMemo(() => s ? {
    s, rt, hMouth, curve, hypexT, fillet, wall, edgeR, morph,
    flange: wall > 0 ? flange : null, vanes, wallRibs: wall > 0 ? wallRibs : null, sections: SECTION_KEYS,
  } : null, [s, rt, hMouth, curve, hypexT, fillet, wall, edgeR, flange, morph, vanes, wallRibs]);
  const { sections, error: meshError } = useMeshWorker(meshInput);
  const bounds = useMemo(() => cutBounds(sections), [sections]);
  const cutKey = JSON.stringify(CUT_AXES.map(a => [cuts[a].on, cuts[a].depth, cuts[a].flip]));

  // Szene, Kamera, Renderer und Steuerung einmalig anlegen
  useEffect(() => {
    const pal = THEME_HEX[theme] ?? THEME_HEX.light;
    const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });   // Stencil: Schnittflächen
    renderer.localClippingEnabled = true;
    renderer.setPixelRatio(window.devicePixelRatio);
    containerRef.current.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(pal.sceneBg);
    scene.add(new THREE.HemisphereLight(SCENE.sky, SCENE.ground, 1.55));
    const sun = new THREE.DirectionalLight(SCENE.sun, 1.35);
    sun.position.set(1.2, 2.2, 1.5);
    scene.add(sun);
    const rimLight = new THREE.DirectionalLight(SCENE.rim, 0.45);
    rimLight.position.set(-1.5, -0.5, -1.2);
    scene.add(rimLight);
    const cameras = { perspective: new THREE.PerspectiveCamera(FOV, 1, 1, 10000), parallel: new THREE.OrthographicCamera(-1, 1, 1, -1, -10000, 10000) };
    const controls = new OrbitControls(cameras.perspective, renderer.domElement);
    // Zeichnen nur bei Bedarf (Kamerabewegung, Geometrie, Größe, Darstellung) statt Dauerschleife
    // Anforderungen innerhalb eines Bildes werden zu einem Zeichenvorgang zusammengefasst
    const gizmo = axisGizmo();
    let frameId = 0;
    const render = () => {
      if (!frameId) frameId = requestAnimationFrame(() => { frameId = 0; const { camera, gizmoLift } = three.current; renderer.render(scene, camera); gizmo.draw(renderer, camera, gizmoLift); });
    };
    controls.addEventListener("change", render);
    const materials = sceneMaterials(pal, materialMode, accentHex);
    const clipped = [...Object.values(materials.sections).flatMap(Object.values), materials.driver, materials.edge, materials.corner, materials.conflict, materials.conflictLine];
    const cut = createSectionCut(pal.cut, clipped);
    scene.add(cut.group);
    three.current = { cut, gizmoLift: 0, renderer, scene, cameras, camera: cameras.perspective, controls, render, materials, aspect: 1, radius: 1, horn: null, reference: null, floor: null, conflicts: null, framed: false };
    return () => {
      cancelAnimationFrame(frameId);
      controls.removeEventListener("change", render);
      controls.dispose();
      for (const g of [three.current.horn, three.current.reference, three.current.floor, three.current.conflicts]) if (g) disposeGroup(g);
      cut.dispose();
      disposeMaterials(materials);
      gizmo.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      three.current = null;
    };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- Theme & Material werden im separaten Effect nachgezogen

  // Theme (Hell/Dunkel), Akzentfarbe und Material-Modus (Studio-Material | Zonen) live aktualisieren
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    const pal = THEME_HEX[theme] ?? THEME_HEX.light;
    t.scene.background.set(pal.sceneBg);
    applyMaterialTheme(t.materials, pal, materialMode, accentHex);
    t.render();
  }, [theme, accentHex, materialMode]);

  // Größe
  useEffect(() => {
    const t = three.current;
    if (!t || w < 10 || h < 10) return;
    t.renderer.setSize(w, h);
    t.aspect = w / h;
    t.cameras.perspective.aspect = t.aspect;
    t.cameras.perspective.updateProjectionMatrix();
    setExtent(t.cameras.parallel, t.cameras.parallel.userData.half ?? 1, t.aspect);
    t.render();
  }, [w, h]);

  // Projektion umschalten
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    setProjection(t, parallel);
    t.render();
  }, [parallel]);

  const replace = (t, key, group) => {
    if (t[key]) { t.scene.remove(t[key]); disposeGroup(t[key]); }
    t[key] = group || null;   // nie "" oder false: sonst scheitert t.reference?.children.forEach, wenn s fehlt (ungültige Parameter)
    if (group) t.scene.add(group);
  };

  // Andere Bauform (radial ↔ rund): ganz andere Abmessungen, die Kamera stellt sich beim nächsten Netz neu ein
  const round = !!s?.round;
  useEffect(() => { if (three.current) three.current.framed = false; }, [round]);

  // Horn neu aufbauen, sobald der Worker ein neues Netz liefert
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    replace(t, "horn", sections && hornGroup(sections, t.materials));
    if (t.horn && !t.framed) { frame(t); t.framed = true; }
    t.render();
  }, [sections]);

  // Bezug (Treiber, Raumecke) und Konflikt-Bohrungen: sofort, aber nur neu, wenn sich ihre
  // Werte ändern (nicht bei jedem neuen s- oder Flansch-Objekt mit gleichen Maßen)
  const top = Math.max(dw / 2, hMouth / 2 + wall, wall > 0 && flange ? flange.diameter / 2 : 0);
  const referenceKey = s ? JSON.stringify([s.zApex, s.hatTipZ, dw, dh, top, showRaumecke]) : "";
  const conflictKey = wall > 0 && flange ? JSON.stringify([flange.conflicts, flange.holes.diameter, flange.thickness]) : "";
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    replace(t, "reference", referenceKey && referenceGroup(s, dw, dh, top, showRaumecke, t.materials));
    t.render();
  }, [referenceKey]);   // eslint-disable-line react-hooks/exhaustive-deps -- referenceKey fasst die Werte zusammen
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    replace(t, "conflicts", conflictKey && conflictGroup(flange, t.materials));
    t.render();
  }, [conflictKey]);    // eslint-disable-line react-hooks/exhaustive-deps -- conflictKey fasst die Werte zusammen

  // Schwerpunkt: kleine Kugel mit Achsenkreuz, immer sichtbar (auch im Inneren des Horns)
  const centroidKey = centroid && s ? JSON.stringify([centroid.map(v => Math.round(v * 100) / 100), s.zApex, top]) : "";
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    replace(t, "centroid", centroidKey && centroidGroup(centroid, Math.max(s.zApex, 2 * top)));
    t.render();
  }, [centroidKey]);   // eslint-disable-line react-hooks/exhaustive-deps -- centroidKey fasst die Werte zusammen

  // Bodenraster (50 mm) unter dem Horn, folgt Geometrie und Hell/Dunkel
  const floorKey = s ? JSON.stringify([Math.round(s.hatTipZ), Math.round(s.zApex), Math.round(s.xMouth ?? 0), Math.round(top), theme]) : "";
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    if (t.floor) t.floor.traverse(o => { (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m?.dispose()); });
    const pal = THEME_HEX[theme] ?? THEME_HEX.light;
    replace(t, "floor", floorKey && floorGridGroup(s, top, pal));
    if (t.floor) t.floor.visible = showFloor;
    t.render();
  }, [floorKey]);   // eslint-disable-line react-hooks/exhaustive-deps -- floorKey fasst Maße & Theme zusammen

  // Darstellung umschalten
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    t.horn?.traverse(o => {
      if (o.userData.kind === "faces") o.visible = !wireframe;
      if (o.userData.kind === "grid") o.visible = wireframe;
      if (o.userData.kind === "edges") o.visible = !wireframe && materialMode === "material";
    });
    t.reference?.children.forEach(o => { o.visible = o.userData.kind === "driver" ? showDriver : showCorner; });
    if (t.floor) t.floor.visible = showFloor;
    if (t.centroid) t.centroid.visible = showCentroid;
    t.render();
  }, [sections, referenceKey, floorKey, centroidKey, wireframe, materialMode, showDriver, showCorner, showFloor, showCentroid]);

  // Schnittebenen; gefüllte Schnittflächen nur bei der Schale (ein geschlossener Körper) und nicht im Gitterbild
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    // geschnitten wird nur, solange der Schnitt angewählt ist; die Einstellungen je Achse bleiben für das nächste Mal
    const values = Object.fromEntries(CUT_AXES.map(a => [a, cutPlane(a, { ...cuts[a], on: cutPanel && cuts[a].on }, bounds)]));
    t.cut.update(t.horn, values, bounds, wall > 0 && !wireframe);
    t.gizmoLift = cutPanel ? PANEL_LIFT : 0;
    t.render();
  }, [sections, bounds, cutKey, cutPanel, wireframe, wall]);   // eslint-disable-line react-hooks/exhaustive-deps -- cutKey fasst die Ebenen zusammen

  const resetView = () => {
    const t = three.current;
    if (t?.horn) { frame(t); t.render(); }
  };

  return (
    <div ref={containerRef} style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      {/* Kopfzeile: Titel links (kürzt mit …), Knöpfe rechts neben dem Vollbild-Knopf */}
      <div style={{ position: "absolute", top: 6, left: 12, right: 34, zIndex: 10, display: "flex", alignItems: "flex-start", gap: 8, pointerEvents: "none" }}>
        <span style={{ flex: 1, minWidth: 0, lineHeight: "22px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 10, fontWeight: 600, color: UI.label, fontFamily: FONT_UI, letterSpacing: "0.1em" }}>
          {wall > 0 ? tr("view.3dShell", { mm: wall }) : tr("view.3dAir")}
        </span>
        {/* in schmalen Fenstern brechen die Knöpfe um, statt unter den Vollbild-Knopf zu laufen */}
        <div style={{ display: "flex", gap: 3, flexWrap: "wrap", justifyContent: "flex-end", minWidth: 0, pointerEvents: "auto" }}>
          <ViewButton active={materialMode === "material"} onClick={() => setMaterialMode(m => m === "material" ? "zones" : "material")} title={tr("view.materialModeTitle")}>
            {materialMode === "material" ? tr("view.material") : tr("view.zones")}
          </ViewButton>
          <ViewButton active={wireframe} onClick={() => setWireframe(v => !v)} title={tr("view.gridTitle")}>{tr("view.grid")}</ViewButton>
          <ViewButton active={showFloor} onClick={() => setShowFloor(v => !v)} title={tr("view.floorGridTitle")}>{tr("view.floorGrid")}</ViewButton>
          <ViewButton active={showDriver} onClick={() => setShowDriver(v => !v)} title={tr("view.showDriverTitle")}>{tr("view.showDriver")}</ViewButton>
          {/* ohne Wandstärke gibt es keinen Schwerpunkt: Knopf ausgegraut statt ausgeblendet */}
          <ViewButton active={!!centroid && showCentroid} disabled={!centroid} onClick={() => setShowCentroid(v => !v)}
            title={centroid ? tr("view.showCentroidTitle") : tr("view.centroidNeedsWall")}>{tr("view.showCentroid")}</ViewButton>
          {showRaumecke && <ViewButton active={showCorner} onClick={() => setShowCorner(v => !v)} title={tr("view.showCornerTitle")}>{tr("view.showCorner")}</ViewButton>}
          <ViewButton active={parallel} onClick={() => setParallel(v => !v)} title={tr("view.parallelTitle")}>{tr("view.parallel")}</ViewButton>
          <ViewButton active={cutPanel} onClick={() => setCutPanel(v => !v)} title={tr("view.sectionTitle")}>{tr("view.section")}</ViewButton>
          <ViewButton onClick={resetView} title={tr("view.resetView")}>{tr("view.reset")}</ViewButton>
        </div>
      </div>
      {cutPanel && s && <SectionPanel cuts={cuts} bounds={bounds} tr={tr} />}
      {!s && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: COLOR.trans, fontSize: 12, fontFamily: FONT_UI }}>{tr("view.invalid")}</div>}
      {s && meshError && <div style={{ position: "absolute", inset: 0, padding: 12, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}><Warn>{tr("view.meshError", { msg: meshError })}</Warn></div>}
    </div>
  );
});

function ViewButton({ active, onClick, title, children, disabled = false }) {
  return (
    <button type="button" onClick={onClick} title={title} aria-pressed={active} disabled={disabled} style={{
      background: active ? UI.activeBg : UI.input, border: `1px solid ${active ? UI.activeBorder : UI.border}`, borderRadius: 2,
      color: active ? UI.activeText : UI.label, fontFamily: FONT_UI, fontSize: 10, fontWeight: active ? 500 : 400, height: 22, padding: "0 7px",
      cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.4 : 1,
    }}>{children}</button>
  );
}
