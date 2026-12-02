// 3D-Ansicht (Luftvolumen oder Schale) mit three.js: Drehen/Zoomen/Verschieben (OrbitControls),
// Flächen oder Gitter, optional Treiber und Raumecke als Bezug. Das Netz entsteht in einem Web
// Worker (mesh.worker.js), damit Slider und 2D-Ansichten beim Neuaufbau flüssig bleiben.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../i18n.js";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { COLOR, FONT, UI } from "../theme.js";
import { useSize, usePersistentState } from "../hooks.js";

const SECTION_COLOR = { traktrix: COLOR.trak, klothoide: COLOR.klo, linear: COLOR.horn, rim: COLOR.wand, flansch: COLOR.flansch, lamellen: COLOR.lamelle };

/** Dreiecke bzw. Strecken [p, …] als BufferGeometry (Punkte [x, h, z]). */
function bufferGeometry(items) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(items.flat(2), 3));
  return g;
}

/**
 * Alle Materialien der Szene: Horn je Sektion (Flächen, Gitter), Treiber, Raumecke, Konflikt-
 * Bohrungen. Einmal angelegt und für jedes neue Netz wiederverwendet – mit dem letzten Material
 * eines Typs gibt three.js auch dessen Shader frei, ein neues müsste ihn bei jedem Netz (beim
 * Ziehen also laufend) neu übersetzen. Freigegeben werden sie erst mit der Ansicht.
 */
function sceneMaterials() {
  return {
    sections: Object.fromEntries(Object.entries(SECTION_COLOR).map(([section, color]) => [section, {
      faces: new THREE.MeshStandardMaterial({
        color, side: THREE.DoubleSide, roughness: 0.75, metalness: 0,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
      }),
      grid: new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.8 }),
    }])),
    driver: new THREE.MeshStandardMaterial({ color: COLOR.driv }),
    corner: new THREE.MeshStandardMaterial({
      color: COLOR.raum, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false,
    }),
    conflict: new THREE.MeshBasicMaterial({ color: COLOR.konflikt, side: THREE.DoubleSide }),
    conflictLine: new THREE.LineBasicMaterial({ color: COLOR.konflikt }),
  };
}

function disposeMaterials({ sections, ...rest }) {
  for (const m of [...Object.values(sections).flatMap(Object.values), ...Object.values(rest)]) m.dispose();
}

/**
 * Horn als Gruppe aus den Puffern des Workers: je Sektion Flächen und Gitterlinien (Kappen des
 * Luftvolumens werden nicht angefordert). materials: sceneMaterials.
 */
function hornGroup(sections, materials) {
  const group = new THREE.Group();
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
  }
  return group;
}

const GIZMO_SIZE = 96;   // Kantenlänge des Koordinatenkreuzes unten links [px]

// Achsen wie in STL und STEP (export/stl.js: toCad): X = Breite, Y = Hornachse (zum Mund), Z = Höhe. Die Szene rechnet in [x, h, z],
// CAD-X ist deshalb die Gegenrichtung der Szenen-x-Achse.
const GIZMO_AXES = [["X", [-1, 0, 0], COLOR.achseX], ["Y", [0, 0, 1], COLOR.achseY], ["Z", [0, 1, 0], COLOR.achseZ]];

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
    draw(renderer, view) {
      camera.quaternion.copy(view.quaternion);
      camera.position.set(0, 0, 5).applyQuaternion(view.quaternion);
      renderer.getSize(size);
      renderer.autoClear = false;              // das Bild der Hauptszene bleibt stehen
      renderer.clearDepth();
      renderer.setViewport(4, 4, GIZMO_SIZE, GIZMO_SIZE);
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

/**
 * Netz im Web Worker bauen lassen, in zwei Stufen: bei jeder neuen Eingabe sofort ein Entwurf
 * (grobes Netz, flach schattiert – beim Ziehen schnell), nach FINE_DELAY ms Ruhe das feine,
 * geglättete Netz. Es läuft höchstens eine Berechnung; Aufträge, die währenddessen eintreffen,
 * ersetzen einander, nur der jeweils neueste wird danach gerechnet. Jedes fertige Netz wird
 * gezeigt, auch wenn inzwischen eine neuere Eingabe wartet: der Worker rechnet der Reihe nach,
 * jedes Ergebnis ist also neuer als das angezeigte. Beim Ziehen kommen die Eingaben schneller,
 * als ein Entwurf dauert – nur passende Ergebnisse zu zeigen hieß, fast alle zu verwerfen, das
 * Modell blieb stehen. Liefert die Sektionen (null ohne Eingabe).
 */
function useMeshWorker(input) {
  const [sections, setSections] = useState(null);
  const state = useRef(null);
  useEffect(() => {
    const worker = new Worker(new URL("../mesh.worker.js", import.meta.url), { type: "module" });
    const st = { worker, busy: null, pending: null, wanted: null, timer: 0 };
    st.send = job => { st.busy = job; worker.postMessage({ input: { ...job.input, quality: job.quality } }); };
    st.request = job => { if (st.busy) st.pending = job; else st.send(job); };
    worker.onmessage = ({ data }) => {
      st.busy = null;
      if (data.error) console.error("3D-Netz:", data.error);
      if (st.pending) { const next = st.pending; st.pending = null; st.send(next); }
      if (st.wanted && data.sections) setSections(data.sections);   // ohne Eingabe (ungültig): verwerfen
    };
    state.current = st;
    return () => { clearTimeout(st.timer); worker.terminate(); state.current = null; };
  }, []);
  useEffect(() => {
    const st = state.current;
    if (!st) return;
    st.wanted = input;
    clearTimeout(st.timer);
    if (!input) { st.pending = null; return; }
    st.request({ input, quality: "draft" });
    st.timer = setTimeout(() => st.request({ input, quality: "fine" }), FINE_DELAY);
  }, [input]);
  return input ? sections : null;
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
  const material = new THREE.MeshBasicMaterial({ color: 0xff3b5c, depthTest: false, transparent: true });
  const line = new THREE.LineBasicMaterial({ color: 0xff3b5c, depthTest: false });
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

/** Kamera so setzen, dass das Horn schräg von vorn oben vollständig zu sehen ist. */
function frame(camera, controls, object) {
  const sphere = new THREE.Box3().setFromObject(object).getBoundingSphere(new THREE.Sphere());
  // Abstand mit Reserve: durch die Perspektive wirken die kameranahen Mundecken größer
  const dist = sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.45;
  const dir = new THREE.Vector3(0.8, 1.0, 1.2).normalize();
  controls.target.copy(sphere.center);
  camera.position.copy(sphere.center).addScaledVector(dir, dist);
  camera.near = dist / 100;
  camera.far = dist * 10;
  camera.updateProjectionMatrix();
  controls.update();
}

/**
 * @param curve, hypexT, fillet  Seitenprofil (der Worker baut daraus makeProfile nach)
 * @param wall     Wandstärke [mm]; 0 zeigt das Luftvolumen, > 0 die Schale
 * @param edgeR    Radius der gerundeten Längskanten außen [mm], 0 = scharf
 * @param flange   aufgelöster Throat-Flansch (flangeLayout) oder null, nur mit Schale
 * @param morph    Übergang rund → eckig am Throat (throatMorph) oder null
 * @param vanes    Lamellen (vanes.js, resolveVanes) oder null
 * @param centroid Schwerpunkt [x, h, z] der Schale (nur mit Wandstärke) oder null – dann ist der Knopf ausgegraut
 */
export const Ansicht3D = memo(function Ansicht3D({ s, rt, dw, dh, hMouth, curve, hypexT, fillet, wall, edgeR = 0, flange, morph = null, showRaumecke, centroid = null, vanes = null }) {
  const tr = useT();
  const containerRef = useRef(null);
  const { w, h } = useSize(containerRef);
  const three = useRef(null);
  // Ansichtsschalter werden gespeichert: nach Strg+R oder Neustart gilt der letzte Zustand
  const [wireframe, setWireframe] = usePersistentState("view3d.wireframe", false);
  const [showDriver, setShowDriver] = usePersistentState("view3d.driver", true);
  const [showCorner, setShowCorner] = usePersistentState("view3d.corner", true);
  const [showCentroid, setShowCentroid] = usePersistentState("view3d.centroid", true);

  const meshInput = useMemo(() => s ? {
    s, rt, hMouth, curve, hypexT, fillet, wall, edgeR, morph,
    flange: wall > 0 ? flange : null, vanes, sections: Object.keys(SECTION_COLOR),
  } : null, [s, rt, hMouth, curve, hypexT, fillet, wall, edgeR, flange, morph, vanes]);
  const sections = useMeshWorker(meshInput);

  // Szene, Kamera, Renderer und Steuerung einmalig anlegen
  useEffect(() => {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    containerRef.current.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(UI.panel);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x303030, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(1, 2, 1.5);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(35, 1, 1, 10000);
    const controls = new OrbitControls(camera, renderer.domElement);
    // Zeichnen nur bei Bedarf (Kamerabewegung, Geometrie, Größe, Darstellung) statt Dauerschleife
    // Anforderungen innerhalb eines Bildes werden zu einem Zeichenvorgang zusammengefasst
    const gizmo = axisGizmo();
    let frameId = 0;
    const render = () => {
      if (!frameId) frameId = requestAnimationFrame(() => { frameId = 0; renderer.render(scene, camera); gizmo.draw(renderer, camera); });
    };
    controls.addEventListener("change", render);
    const materials = sceneMaterials();
    three.current = { renderer, scene, camera, controls, render, materials, horn: null, reference: null, conflicts: null, framed: false };
    return () => {
      cancelAnimationFrame(frameId);
      controls.removeEventListener("change", render);
      controls.dispose();
      for (const g of [three.current.horn, three.current.reference, three.current.conflicts]) if (g) disposeGroup(g);
      disposeMaterials(materials);
      gizmo.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      three.current = null;
    };
  }, []);

  // Größe
  useEffect(() => {
    const t = three.current;
    if (!t || w < 10 || h < 10) return;
    t.renderer.setSize(w, h);
    t.camera.aspect = w / h;
    t.camera.updateProjectionMatrix();
    t.render();
  }, [w, h]);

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
    if (t.horn && !t.framed) { frame(t.camera, t.controls, t.horn); t.framed = true; }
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

  // Darstellung umschalten
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    t.horn?.traverse(o => {
      if (o.userData.kind === "faces") o.visible = !wireframe;
      if (o.userData.kind === "grid") o.visible = wireframe;
    });
    t.reference?.children.forEach(o => { o.visible = o.userData.kind === "driver" ? showDriver : showCorner; });
    if (t.centroid) t.centroid.visible = showCentroid;
    t.render();
  }, [sections, referenceKey, centroidKey, wireframe, showDriver, showCorner, showCentroid]);

  const resetView = () => {
    const t = three.current;
    if (t?.horn) { frame(t.camera, t.controls, t.horn); t.render(); }
  };

  return (
    <div ref={containerRef} style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      {/* Kopfzeile: Titel links (kürzt mit …), Knöpfe rechts neben dem Vollbild-Knopf */}
      <div style={{ position: "absolute", top: 6, left: 12, right: 36, zIndex: 10, display: "flex", alignItems: "center", gap: 8, pointerEvents: "none" }}>
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 9, color: COLOR.text, fontFamily: FONT, letterSpacing: "0.12em" }}>
          {wall > 0 ? tr("view.3dShell", { mm: wall }) : tr("view.3dAir")}
        </span>
        <div style={{ display: "flex", gap: 4, flexShrink: 0, pointerEvents: "auto" }}>
          <ViewButton active={wireframe} onClick={() => setWireframe(v => !v)} title={tr("view.gridTitle")}>{tr("view.grid")}</ViewButton>
          <ViewButton active={showDriver} onClick={() => setShowDriver(v => !v)} title={tr("view.showDriverTitle")}>{tr("view.showDriver")}</ViewButton>
          {/* ohne Wandstärke gibt es keinen Schwerpunkt: Knopf ausgegraut statt ausgeblendet */}
          <ViewButton active={!!centroid && showCentroid} disabled={!centroid} onClick={() => setShowCentroid(v => !v)}
            title={centroid ? tr("view.showCentroidTitle") : tr("view.centroidNeedsWall")}>{tr("view.showCentroid")}</ViewButton>
          {showRaumecke && <ViewButton active={showCorner} onClick={() => setShowCorner(v => !v)} title={tr("view.showCornerTitle")}>{tr("view.showCorner")}</ViewButton>}
          <ViewButton onClick={resetView} title={tr("view.resetView")}>{tr("view.reset")}</ViewButton>
        </div>
      </div>
      {!s && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: COLOR.trans, fontSize: 12, fontFamily: FONT }}>{tr("view.invalid")}</div>}
    </div>
  );
});

function ViewButton({ active, onClick, title, children, disabled = false }) {
  return (
    <button type="button" onClick={onClick} title={title} aria-pressed={active} disabled={disabled} style={{
      background: UI.overlay, border: `1px solid ${active ? UI.accent : UI.borderControl}`, borderRadius: 4,
      color: active ? UI.accent : UI.muted, fontFamily: FONT, fontSize: 10, height: 24, padding: "0 7px",
      cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.4 : 1,
    }}>{children}</button>
  );
}
