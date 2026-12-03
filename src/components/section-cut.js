// Schnittebenen der 3D-Ansicht: je CAD-Achse (X Breite, Y Hornachse, Z Höhe – wie Koordinatenkreuz, STL und STEP) eine Ebene, die eine
// Seite wegschneidet. Die Schnittflächen der Schale entstehen über den Stencil-Puffer: je Ebene zählen Rück- und Vorderseiten, wo das
// Innere eines geschlossenen Körpers offen liegt; dort wird die Ebene gefüllt. Das gilt auch für sich überlappende Körper (Rippen, Lamellen).
import * as THREE from "three";

export const CUT_AXES = ["X", "Y", "Z"];
// Richtung der CAD-Achsen in Szenenkoordinaten [x, h, z]
const DIRECTION = { X: new THREE.Vector3(-1, 0, 0), Y: new THREE.Vector3(0, 0, 1), Z: new THREE.Vector3(0, 1, 0) };
// ohne „andere Seite“ bleibt der Teil unterhalb der Ebene stehen, bei X der oberhalb: so schaut man aus der Grundansicht in den Schnitt
export const KEEP_ABOVE = { X: true, Y: false, Z: false };

/** Ausdehnung des Netzes je CAD-Achse [mm] aus den Puffern des Workers: { X: [lo, hi], Y, Z } oder null. */
export function cutBounds(sections) {
  if (!sections) return null;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of sections) {
    for (let i = 0; i < positions.length; i++) {
      const k = i % 3, v = positions[i];
      if (v < lo[k]) lo[k] = v;
      if (v > hi[k]) hi[k] = v;
    }
  }
  if (!(lo[0] <= hi[0])) return null;
  return { X: [-hi[0], -lo[0]], Y: [lo[2], hi[2]], Z: [lo[1], hi[1]] };
}

/**
 * Ebene aus der gespeicherten Einstellung: depth ist die Schnitttiefe als Anteil der Ausdehnung, von der weggeschnittenen Seite aus gemessen.
 * Bei 0 ist die Ebene ohne Wirkung – das Horn steht vollständig da.
 * @returns { on, keepAbove, pos [mm] (Lage der Ebene), depth [mm] }
 */
export function cutPlane(axis, { on, depth, flip }, bounds) {
  const keepAbove = KEEP_ABOVE[axis] !== flip, [lo, hi] = bounds?.[axis] ?? [0, 0], d = depth * (hi - lo);
  return { on: on && d > 0, keepAbove, pos: keepAbove ? lo + d : hi - d, depth: d };
}

/**
 * @param color      Farbe der Schnittflächen
 * @param materials  alle Materialien, die mitgeschnitten werden (der Renderer braucht localClippingEnabled und stencil)
 */
export function createSectionCut(color, materials) {
  const group = new THREE.Group();
  const quad = new THREE.PlaneGeometry(1, 1);
  const axes = CUT_AXES.map((axis, i) => {
    const plane = new THREE.Plane();
    const stencil = (side, op) => new THREE.MeshBasicMaterial({
      side, clippingPlanes: [plane], colorWrite: false, depthWrite: false, depthTest: false,
      stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilFail: op, stencilZFail: op, stencilZPass: op,
    });
    const cap = new THREE.MeshBasicMaterial({
      color, side: THREE.DoubleSide, stencilWrite: true, stencilRef: 0, stencilFunc: THREE.NotEqualStencilFunc,
      stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp,
    });
    return { axis, plane, order: 2 * i + 1, back: stencil(THREE.BackSide, THREE.IncrementWrapStencilOp), front: stencil(THREE.FrontSide, THREE.DecrementWrapStencilOp), cap };
  });

  return {
    group,
    /**
     * @param horn    Gruppe des Horns (Meshes mit userData.kind "faces") oder null
     * @param cuts    { X: { on, keepAbove, pos [mm] }, Y, Z }
     * @param bounds  cutBounds
     * @param caps    Schnittflächen füllen (nur bei geschlossenem Körper, nicht im Gitterbild)
     */
    update(horn, cuts, bounds, caps) {
      group.clear();                                   // die Zählflächen teilen sich die Geometrie mit dem Horn: nichts freizugeben
      const active = axes.filter(a => bounds && cuts[a.axis].on);
      for (const a of active) {
        const { keepAbove, pos } = cuts[a.axis], sign = keepAbove ? 1 : -1;
        a.plane.normal.copy(DIRECTION[a.axis]).multiplyScalar(sign);
        a.plane.constant = -sign * pos;
      }
      const planes = active.map(a => a.plane);
      for (const m of materials) m.clippingPlanes = planes.length ? planes : null;
      if (!horn || !caps || !active.length) return;

      const size = 2 * Math.hypot(...CUT_AXES.map(k => bounds[k][1] - bounds[k][0]));
      const centre = new THREE.Vector3();
      for (const k of CUT_AXES) centre.addScaledVector(DIRECTION[k], (bounds[k][0] + bounds[k][1]) / 2);
      for (const a of active) {
        for (const mesh of horn.children.filter(o => o.userData.kind === "faces")) {
          for (const material of [a.back, a.front]) {
            const copy = new THREE.Mesh(mesh.geometry, material);
            copy.renderOrder = a.order;
            group.add(copy);
          }
        }
        a.cap.clippingPlanes = planes.filter(p => p !== a.plane);
        const face = new THREE.Mesh(quad, a.cap);
        face.scale.setScalar(size);
        a.plane.projectPoint(centre, face.position);
        face.lookAt(face.position.clone().add(a.plane.normal));
        face.renderOrder = a.order + 1;
        face.onAfterRender = renderer => renderer.clearStencil();   // die nächste Ebene zählt von vorn
        group.add(face);
      }
    },
    dispose() {
      group.clear();
      quad.dispose();
      for (const a of axes) for (const m of [a.back, a.front, a.cap]) m.dispose();
    },
  };
}
