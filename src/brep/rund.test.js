/**
 * Runde Bauform aus den Formeln (Stufe "occ"): Fälle aus dem Prototyp (validation/prototyp/form-rund.mjs) – Übergänge an den Rändern der
 * Regler, Wand dicker als der kleinste Krümmungsradius (Versatz faltet sich), Mundabschlüsse nach rim.js, Mundflansch – und das
 * Luftvolumen. Je Fall: gültig, ein Körper, STEP zurückgelesen gleich, Prüfung gegen die Formel unabhängig vom Aufbau (pruefung.js).
 *
 * Grenzen: senkrecht zur Wand das Genauigkeitsziel EPS_FORM (Anpassung der Kurven) plus der Fehler der Prüfung selbst – Hüllkurve aus
 * Punkten im Abstand ≤ 0,02 mm: ≤ Δ²/(8t) = 2,5·10⁻⁶ mm bei t = 20 (pruefung.js, densLine). Am Mund und in der Mundkappe ist die
 * Geometrie exakt (Geraden, Kreisbogen): EPS_FORM.
 */
import { describe, it, expect, beforeAll } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { buildRound } from "./rund.js";
import { brepUncovered } from "./export.js";
import { roundFormulaCheck, roundAirCheck, meshTight } from "./pruefung.js";
import { EPS_FORM } from "./formen.js";

const CHECK_ERR = 0.02 ** 2 / (8 * 20);
const engine = createGeometryEngine();
const design = extra => { const p = { ...DESIGN_DEFAULTS, hornShape: "round", ...extra }; return exportDesign(p, engine(p).values); };

let kit;
beforeAll(async () => { kit = createKit(await initOC()); });

function built(d) {
  const { body } = buildRound(kit, d), r = kit.report(body);
  expect(r.valid).toBe(true);
  expect(r.solids).toBe(1);
  // zurückgelesen: gültig, ein Körper, dasselbe Volumen bis auf die Fehlerschätzungen beider Rechnungen (kern.js: volumeAndError)
  const back = kit.report(kit.readStep(kit.stepText(kit.toCad(body), "t.step")));
  expect(back.valid).toBe(true);
  expect(back.solids).toBe(1);
  expect(Math.abs(back.volume / r.volume - 1)).toBeLessThanOrEqual(r.volumeError + back.volumeError);
  expect(meshTight(kit, body).netzFehler).toBe(0);
  return body;
}

const SHELL = [
  ["Standard", {}],
  ["Mundflansch", { mouthFlangeOn: true }],
  ["ohne gerade Wand, Mundflansch (Prüfstein)", { L: 100, Lt: 100, mouthFlangeOn: true }],
  ["Klothoide 1", { clothoidOn: true, clothoidLength: 1 }],
  ["Klothoide 150", { clothoidOn: true, clothoidLength: 150 }],
  ["Bogen 200", { arcOn: true, arcRadius: 200 }],
  ["Klothoide 1, Wand 60 (Faltung)", { wandstaerke: 60, clothoidOn: true, clothoidLength: 1 }],
  ["Mund 30°", { rimMode: "angle", rimAngle: 30 }],
  ["Mund 80°, Wand 60", { wandstaerke: 60, rimMode: "angle", rimAngle: 80 }],
  ["Lₜ 400, Wand 60", { wandstaerke: 60, Lt: 400 }],
  ["Mund 80° auf S (gerade Wand zu kurz)", { wandstaerke: 60, Lt: 400, rimMode: "angle", rimAngle: 80 }],
  ["Bogen 30, Wand 60 (Faltung)", { wandstaerke: 60, arcOn: true, arcRadius: 30 }],
];

describe("Schale", () => {
  it.each(SHELL)("%s", (_, extra) => {
    const d = design({ showWandstaerke: true, ...extra });
    expect(brepUncovered(d)).toEqual([]);
    const r = roundFormulaCheck(kit, d, built(d));
    expect(r.innenSenkrecht).toBeLessThanOrEqual(EPS_FORM + CHECK_ERR);
    expect(r.aussenSenkrecht).toBeLessThanOrEqual(EPS_FORM + CHECK_ERR);
    if (r.mundStrahlen) expect(r.mundSenkrecht).toBeLessThanOrEqual(EPS_FORM);
  });
});

describe("Luftvolumen", () => {
  it.each([["Standard", {}], ["ohne gerade Wand", { L: 100, Lt: 100 }], ["Klothoide 150", { clothoidOn: true, clothoidLength: 150 }], ["Bogen 30", { arcOn: true, arcRadius: 30 }]])("%s", (_, extra) => {
    const d = design(extra);
    expect(d.wall).toBe(0);
    const r = roundAirCheck(kit, d, built(d));
    expect(r.wand).toBeLessThanOrEqual(EPS_FORM);
    expect(r.kappe).toBeLessThanOrEqual(EPS_FORM);
  });
});

describe("nicht abgedeckt", () => {
  it("gerundete Stützrippen und Wandrippen werden gemeldet, Radial-Ellipse auch", () => {
    expect(brepUncovered(design({ showWandstaerke: true, flangeOn: true, ribsOn: true }))).toEqual([]);
    expect(brepUncovered(design({ showWandstaerke: true, flangeOn: true, ribsOn: true, ribHeadR: 1 }))).toEqual(["flangeRibs"]);
    expect(brepUncovered(design({ showWandstaerke: true, wallRibsOn: true, wallRibLongRootR: 2 }))).toContain("ribs");
    expect(brepUncovered(design({ hornShape: "radial" }))).toEqual([]);
    expect(brepUncovered(design({ hornShape: "radial", crossShape: "ellipse" }))).toContain("form");
    expect(brepUncovered(design({ hornShape: "oval" }))).toEqual([]);
  });
});
