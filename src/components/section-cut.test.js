// Schnittebenen der 3D-Ansicht (section-cut.js): Lage, Grenzen, was stehen bleibt
import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { createSectionCut, cutBounds, cutPlane, KEEP_ABOVE } from "./section-cut.js";

// ein Netz in Szenenkoordinaten [x, h, z]
const sections = [{ positions: new Float32Array([-10, -4, 0, 30, 6, 50, 0, 0, 20]) }];

describe("Schnittebenen", () => {
  it("Ausdehnung in CAD-Achsen: X gegen die Szenen-x-Richtung, Y Hornachse, Z Höhe", () => {
    expect(cutBounds(sections)).toEqual({ X: [-30, 10], Y: [0, 50], Z: [-4, 6] });
    expect(cutBounds(null)).toBeNull();
    expect(cutBounds([])).toBeNull();
  });

  it("Tiefe 0 lässt das Horn vollständig; die Tiefe zählt von der weggeschnittenen Seite aus", () => {
    const bounds = cutBounds(sections);
    expect(cutPlane("Y", { on: true, depth: 0, flip: false }, bounds).on).toBe(false);
    expect(cutPlane("Y", { on: true, depth: 0.2, flip: false }, bounds)).toEqual({ on: true, keepAbove: false, pos: 40, depth: 10 });
    expect(cutPlane("Y", { on: true, depth: 0.2, flip: true }, bounds)).toEqual({ on: true, keepAbove: true, pos: 10, depth: 10 });
    expect(cutPlane("X", { on: true, depth: 0.25, flip: false }, bounds)).toEqual({ on: true, keepAbove: true, pos: -20, depth: 10 });
  });

  it("schneidet die gewählte Seite weg; ohne aktive Ebene ungeschnitten; Flächen nur auf Wunsch", () => {
    const material = new THREE.MeshBasicMaterial();
    const cut = createSectionCut("#ffffff", [material]);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    mesh.userData.kind = "faces";
    const horn = new THREE.Group().add(mesh);
    const off = { on: false, keepAbove: false, pos: 0 };
    const bounds = cutBounds(sections);

    cut.update(horn, { X: off, Y: { on: true, keepAbove: KEEP_ABOVE.Y, pos: 20 }, Z: off }, bounds, true);
    const [plane] = material.clippingPlanes;
    // stehen bleibt, was auf der positiven Seite der Ebene liegt
    expect(plane.distanceToPoint(new THREE.Vector3(0, 0, 10))).toBeGreaterThan(0);
    expect(plane.distanceToPoint(new THREE.Vector3(0, 0, 30))).toBeLessThan(0);
    expect(cut.group.children).toHaveLength(3);          // Rück- und Vorderseiten zählen, eine Schnittfläche
    expect(cut.group.children[2].position.z).toBeCloseTo(20, 6);

    cut.update(horn, { X: { on: true, keepAbove: KEEP_ABOVE.X, pos: -5 }, Y: off, Z: off }, bounds, false);
    // CAD-X ≥ −5 bleibt: in der Szene x ≤ 5
    expect(material.clippingPlanes[0].distanceToPoint(new THREE.Vector3(0, 0, 0))).toBeGreaterThan(0);
    expect(material.clippingPlanes[0].distanceToPoint(new THREE.Vector3(8, 0, 0))).toBeLessThan(0);
    expect(cut.group.children).toHaveLength(0);

    cut.update(horn, { X: off, Y: off, Z: off }, bounds, true);
    expect(material.clippingPlanes).toBeNull();
    expect(cut.group.children).toHaveLength(0);
  });
});
