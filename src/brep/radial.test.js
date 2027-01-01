/**
 * Radialhorn aus den Formeln (Stufe "occ"): Fälle aus dem Prototyp (validation/prototyp/form-radial.mjs) – lange Traktrix (Fokus weit im
 * Horn), Verrundung im Seitenriss (Kreis, Klothoide 10 mit Faltung bei Wand 60, Klothoide 600), Übergang in der Draufsicht (Klothoide 1
 * mit Faltung, 150, Bogen 30), Mundabschluss 30° und 80° – und das Luftvolumen. Je Fall: gültig, ein Körper, STEP zurückgelesen gleich,
 * Prüfung gegen die Formel unabhängig vom Aufbau (pruefung.js).
 *
 * Grenzen: senkrecht zur Wand EPS_FORM plus der Fehler der Prüfung selbst – Hüllkurve aus Punkten im Abstand Δ: ≤ Δ²/(8t) (pruefung.js,
 * envelope); Δ ist der Abstand der Punkte des Seitenprofils ((zApex + 2t)/20 000) bzw. der Draufsicht (≤ 0,02 mm). Am Mund und an den
 * Deckeln des Luftvolumens ist die Geometrie exakt (Geraden, Ebenen, Kreisbogen): EPS_FORM.
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody } from "./export.js";
import { radialFormulaCheck, radialAirCheck, formCheck, meshTight } from "./pruefung.js";
import { EPS_FORM } from "./formen.js";

const engine = createGeometryEngine();
const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

// je Fall eine frische OpenCascade-Instanz: der wasm-Speicher wächst trotz Freigabe weiter (quer-helfer.js)
async function built(d) {
  const kit = createKit(await initOC());
  const b = buildBody(kit, d), r = kit.report(b.body);
  expect(r.valid).toBe(true);
  expect(r.solids).toBe(1);
  const back = kit.report(kit.readStep(kit.stepText(kit.toCad(b.body), "t.step")));
  expect(back.valid).toBe(true);
  expect(back.solids).toBe(1);
  expect(Math.abs(back.volume / r.volume - 1)).toBeLessThanOrEqual(r.volumeError + back.volumeError);
  expect(meshTight(kit, b.body).netzFehler).toBe(0);
  return { ...b, kit };
}

const wall = { showWandstaerke: true };
const SHELL = [
  ["Standard", {}],
  ["lange Traktrix (Fokus weit im Horn)", { openingAngle: 60, L: 380, Lt: 348 }],
  ["Verrundung Kreis", { filletOn: true }],
  ["Verrundung Klothoide 10, Wand 60 (Faltung)", { wandstaerke: 60, filletClothoidOn: true, filletClothoidLength: 10 }],
  ["Verrundung Klothoide 600", { filletClothoidOn: true, filletClothoidLength: 600 }],
  ["Klothoide 150", { clothoidOn: true, clothoidLength: 150 }],
  ["Klothoide 1, Wand 60 (Faltung)", { wandstaerke: 60, clothoidOn: true, clothoidLength: 1 }],
  ["Mund 30°", { rimMode: "angle", rimAngle: 30 }],
  ["Mund 80°, Wand 60", { wandstaerke: 60, rimMode: "angle", rimAngle: 80 }],
  ["Bogen 30, Wand 60 (Faltung)", { wandstaerke: 60, arcOn: true, arcRadius: 30 }],
];

describe("Schale", () => {
  it.each(SHELL)("%s", async (_, p) => {
    const d = design({ ...wall, ...p });
    expect(brepUncovered(d)).toEqual([]);
    const { kit, body } = await built(d), r = radialFormulaCheck(kit, d, body);
    const sideErr = ((d.s.zApex + 2 * d.wall) / 20000) ** 2 / (8 * d.wall), planErr = 0.02 ** 2 / (8 * d.wall);
    expect(r.senkrecht).toBeGreaterThan(0);
    expect(r.waagerecht).toBeGreaterThan(0);
    expect(r.hInnenS).toBeLessThanOrEqual(EPS_FORM + sideErr);
    expect(r.hAussenS).toBeLessThanOrEqual(EPS_FORM + sideErr);
    expect(r.xInnenS).toBeLessThanOrEqual(EPS_FORM + planErr);
    expect(r.xAussenS).toBeLessThanOrEqual(EPS_FORM + planErr);
    if (r.mundStrahlen) expect(r.mundSenkrecht).toBeLessThanOrEqual(EPS_FORM);
  }, 600000);
});

describe("Luftvolumen", () => {
  it.each([["Standard", {}], ["lange Traktrix", { openingAngle: 60, L: 380, Lt: 348 }], ["Verrundung Klothoide 600", { filletClothoidOn: true, filletClothoidLength: 600 }],
    ["Klothoide 150", { clothoidOn: true, clothoidLength: 150 }]])("%s", async (_, p) => {
    const d = design(p);
    expect(d.wall).toBe(0);
    const { kit, body } = await built(d), r = radialAirCheck(kit, d, body);
    expect(r.strahlen).toBeGreaterThan(0);
    expect(r.hoehe).toBeLessThanOrEqual(EPS_FORM);
    expect(r.breite).toBeLessThanOrEqual(EPS_FORM);
    expect(r.throat).toBeLessThanOrEqual(EPS_FORM);
    expect(r.mund).toBeLessThanOrEqual(EPS_FORM);
  }, 300000);
});

describe("Prüfung im Export (formCheck, dünn)", () => {
  // Mutationsprobe: Körper mit Wand t + 0,01, geprüft gegen t – die dünne Stufe muss es sehen (gemessen 1,0·10⁻² gegen Grenze 1,5·10⁻⁵)
  it("bestanden am richtigen Körper, Wand t + 0,01 erkannt", async () => {
    const d = design(wall), kit = createKit(await initOC());
    expect(formCheck(kit, d, buildBody(kit, d)).over).toEqual([]);
    const over = formCheck(kit, d, buildBody(kit, { ...d, wall: d.wall + 0.01 })).over;
    expect(over.some(x => x.startsWith("hAussenS"))).toBe(true);
    expect(over.some(x => x.startsWith("xAussenS"))).toBe(true);
  }, 300000);
});

describe("nicht abgedeckt", () => {
  it("gerundete Kanten außerhalb von kanten.js werden gemeldet", () => {
    const e = { ...wall, edgeOn: true };
    // mit Übergangsbogen aus den Formeln (kanten-uebergang.test.js)
    expect(brepUncovered(design({ ...e, clothoidOn: true, clothoidLength: 150 }))).toEqual([]);
    expect(brepUncovered(design({ ...e, rimMode: "angle", rimAngle: 30 }))).toEqual(["edges"]);
    // Kehle: Füllhöhe der Ausrundung über FILL_MAX (Wand 26, r 26: 0,14 mm) bzw. nicht ausrundbar (Wand 40)
    expect(brepUncovered(design({ ...e, wandstaerke: 26 }))).toEqual(["edges"]);
    expect(brepUncovered(design({ ...e, wandstaerke: 40 }))).toEqual(["edges"]);
  });

  it("gerundete Stützrippen und Radial-Ellipse werden gemeldet; Lamellen, Throat-Flansch, Stützrippen runder Throat auch mit Wandrippen (morph.test.js, morph-schale*.test.js) und Mundecken (mundecken-*.test.js) nicht", () => {
    expect(brepUncovered(design({ ...wall, vanesOn: true }))).toEqual([]);
    expect(brepUncovered(design({ morphOn: true }))).toEqual([]);
    expect(brepUncovered(design({ ...wall, morphOn: true, wallRibsOn: true }))).toEqual([]);
    expect(brepUncovered(design({ mouthRoundOn: true }))).toEqual([]);
    expect(brepUncovered(design({ ...wall, mouthRoundOn: true, wallRibsOn: true, vanesOn: true }))).toEqual([]);
    expect(brepUncovered(design({ ...wall, flangeOn: true }))).toEqual([]);
    expect(brepUncovered(design({ ...wall, flangeOn: true, ribsOn: true }))).toEqual([]);
    expect(brepUncovered(design({ ...wall, flangeOn: true, ribsOn: true, ribRootR: 2 }))).toEqual(["flangeRibs"]);
    expect(brepUncovered(design({ crossShape: "ellipse" }))).toContain("form");
  });
});
