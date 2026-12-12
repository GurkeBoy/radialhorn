/**
 * Oval und rechteckig aus den Formeln (Stufe "occ"): Fälle aus dem Prototyp (validation/prototyp/form-oval.mjs, form-rechteck.mjs) –
 * Mundabschlüsse Ebene, senkrecht zur Wand, Winkel 30° und 80°, dicke Wand, Mundflansch, Eckradius 0 und größter Eckradius – und das
 * Luftvolumen. Je Fall: gültig, ein Körper, STEP zurückgelesen gleich, Prüfung gegen die Formel unabhängig vom Aufbau (pruefung.js).
 *
 * Grenzen: EPS_FORM (Genauigkeitsziel der Anpassung). Die Strahlen laufen entlang der Normalen der Formelwand durch Formelpunkte, ihr
 * eigener Fehler ist Rundung; der Prototyp maß innen ≤ 3,3·10⁻⁶, außen ≤ 4,4·10⁻⁶, Mund ≤ 5,6·10⁻⁶ mm.
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody } from "./export.js";
import { hullFormulaCheck, hullAirCheck } from "./pruefung.js";
import { EPS_FORM } from "./formen.js";

const engine = createGeometryEngine();
const design = p => { const q = { ...DESIGN_DEFAULTS, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

// je Fall eine frische OpenCascade-Instanz: der wasm-Speicher wächst trotz Freigabe weiter (gemessen 2026-12-11: alle Fälle in einer
// Instanz – Rechteck 3,6 s → 424 s, dann „memory access out of bounds“; wie step-fuse.js, CHUNK). In der App: ein Worker je Export.
async function built(d) {
  const kit = createKit(await initOC());
  const b = buildBody(kit, d), r = kit.report(b.body);
  expect(r.valid).toBe(true);
  expect(r.solids).toBe(1);
  // zurückgelesen: gültig, ein Körper, dasselbe Volumen bis auf die Fehlerschätzungen beider Rechnungen (kern.js: volumeAndError)
  const back = kit.report(kit.readStep(kit.stepText(kit.toCad(b.body), "t.step")));
  expect(back.valid).toBe(true);
  expect(back.solids).toBe(1);
  expect(Math.abs(back.volume / r.volume - 1)).toBeLessThanOrEqual(r.volumeError + back.volumeError);
  return { ...b, kit };
}

const oval = { hornShape: "oval", showWandstaerke: true }, box = { hornShape: "box", showWandstaerke: true };
const SHELL = [
  ["oval, Mundebene", { ...oval }],
  ["oval, senkrecht zur Wand", { ...oval, ovalRimMode: "wall" }],
  ["oval, Winkel 30°", { ...oval, ovalRimMode: "angle", ovalRimAngle: 30 }],
  ["oval, Winkel 80°", { ...oval, ovalRimMode: "angle", ovalRimAngle: 80 }],
  ["oval, Wand 60, senkrecht zur Wand", { ...oval, wandstaerke: 60, ovalRimMode: "wall" }],
  ["oval, Mundflansch", { ...oval, mouthFlangeOn: true }],
  ["rechteckig, Mundebene", { ...box }],
  ["rechteckig, senkrecht zur Wand", { ...box, ovalRimMode: "wall" }],
  ["rechteckig, Winkel 30°", { ...box, ovalRimMode: "angle", ovalRimAngle: 30 }],
  ["rechteckig, Eckradius 0 am Mund", { ...box, boxCorner: 0 }],
  ["rechteckig, größter Eckradius", { ...box, boxCorner: 999 }],
  ["rechteckig, Mundflansch", { ...box, mouthFlangeOn: true }],
];

describe("Schale", () => {
  it.each(SHELL)("%s", async (_, p) => {
    const d = design(p);
    expect(brepUncovered(d)).toEqual([]);
    expect(d.wall).toBeGreaterThan(0);
    const b = await built(d), r = hullFormulaCheck(b.F, d, b.body, b.w);
    expect(r.strahlen).toBeGreaterThan(0);
    expect(r.innen).toBeLessThanOrEqual(EPS_FORM);
    expect(r.aussen).toBeLessThanOrEqual(EPS_FORM);
    if (r.mundStrahlen) expect(r.mundSenkrecht).toBeLessThanOrEqual(EPS_FORM);
  }, 600000);
});

describe("Luftvolumen", () => {
  it.each([["oval", { hornShape: "oval" }], ["rechteckig", { hornShape: "box" }], ["rechteckig, größter Eckradius", { hornShape: "box", boxCorner: 999 }]])("%s", async (_, p) => {
    const d = design(p);
    expect(d.wall).toBe(0);
    const b = await built(d), r = hullAirCheck(b.F, b.sec, b.body);
    expect(r.strahlen).toBeGreaterThan(0);
    expect(r.wand).toBeLessThanOrEqual(EPS_FORM);
    expect(r.deckelStrahlen).toBeGreaterThan(0);
    expect(r.deckel).toBeLessThanOrEqual(EPS_FORM);
  }, 120000);
});
