/**
 * Gemeinsames der Stützrippen-Tests (Stufe "occ", stuetzrippen*.test.js), Stützrippen am Throat-Flansch aus den Formeln (stuetzrippen.js):
 * alle Bauformen, verjüngt, mit Randrundung, Klothoide, Länge 200. Je Fall: gültig, ein Körper, STEP zurückgelesen gleich, Prüfung gegen die
 * Formel dicht (formCheck: Schale und Flansch am Körper ohne Rippen, Rippen mit ribCheck – Seiten, Schräge, Boden, nichts verloren), Spitze
 * auf der Außenwand in der Höhe Plattendicke + Länge (beim runden Horn endet die Rippe tiefer: dort kommt die Wand dem Flanschrand auf 3 mm
 * nahe). Aufgeteilt auf mehrere Dateien, weil Vitest die Fälle einer Datei nacheinander in einem Worker rechnet – so laufen sie parallel.
 */
import { it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { RIB_TOP_MARGIN } from "../flange-ribs.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";
import { ribPoint } from "./stuetzrippen.js";
import { flangeRim } from "./flansch.js";
import { createSurfaces } from "./flaeche.js";
import { EPS_FORM } from "./formen.js";

const engine = createGeometryEngine();
export const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, flangeOn: true, ribsOn: true, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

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
  return { b, kit };
}

const CASES = {
  "Radialhorn": {},
  "rund (Rippe endet vor der Länge)": { hornShape: "round" },
  "oval": { hornShape: "oval" },
  "rechteckig": { hornShape: "box" },
  "Radialhorn, verjüngt": { ribTaperOn: true, ribEndRim: 1, ribEndTip: 2 },
  "Radialhorn, Randrundung 4": { roundOn: true, roundR: 4 },
  "Radialhorn, Klothoide 150": { clothoidOn: true, clothoidLength: 150 },
  "Radialhorn, Länge 200 (seitlich läuft die Wand weiter nach außen)": { ribLength: 200 },
  // gerundeter Kopf: Kanten mit Radius, vollrund, verjüngt (Regelflächen statt Zylinder)
  "Radialhorn, Kopf 1": { ribHeadR: 1 },
  "rund, Kopf vollrund": { hornShape: "round", ribThickness: 8, ribHeadR: 4 },
  "oval, Kopf 2, verjüngt": { hornShape: "oval", ribThickness: 8, ribHeadR: 2, ribTaperOn: true, ribEndRim: 3, ribEndTip: 5 },
  "rechteckig, Kopf vollrund, verjüngt": { hornShape: "box", ribHeadR: 2, ribTaperOn: true, ribEndRim: 1, ribEndTip: 2 },
  "Radialhorn, Länge 200, Kopf vollrund": { ribLength: 200, ribHeadR: 2 },
};

/** Ein it je genanntem Fall. */
export function itCases(names) {
  for (const name of names) {
    if (!(name in CASES)) throw new Error(`Stützrippen: unbekannter Fall ${name}`);
    it(name, async () => {
      const p = CASES[name], d = design(p);
      expect(brepUncovered(d)).toEqual([]);
      const { b, kit } = await built(d), f = formCheck(kit, d, b, true);
      expect(f.over).toEqual([]);
      expect(b.ribs).toHaveLength(d.flange.holes.count);
      expect(f.r.rippenStrahlen).toBeGreaterThan(0);
      // Spitze auf der Außenwand: waagerechter Strahl aus der Wand der Schale nach außen in der Höhe der Spitze (Schnitt einer Geraden mit
      // dem Körper, nicht der Ebenenschnitt, aus dem der Bau die Spitze hat); Grenze EPS_FORM, so genau liegt die Wand an ihrer Formel
      // (zwei Schnitte derselben Spline-Wand weichen bis 3·10⁻⁶ mm voneinander ab, gemessen 2026-12-13); in der Höhe Plattendicke + Länge
      // oder (Wand zu nah am Rand) tiefer, wo der Abstand zum Rand genau RIB_TOP_MARGIN ist
      const th = d.flange.thickness, rEnd = Math.sqrt((d.flange.diameter / 2 - flangeRim(d.flange)) ** 2 - (d.flange.ribs.thickness / 2) ** 2) - 0.05;
      const a0 = rib => rib.T[0] - d.wall / 2;
      const hits = createSurfaces(kit).rayHitsMany(b.shell, b.ribs.map(rib => [ribPoint(rib.phi, a0(rib), rib.T[1]), ribPoint(rib.phi, rib.T[0] + 20, rib.T[1])]));
      b.ribs.forEach((rib, k) => {
        expect(hits[k]).toHaveLength(1);
        expect(Math.abs(a0(rib) + hits[k][0][1] - rib.T[0])).toBeLessThanOrEqual(EPS_FORM);
        if (rib.T[1] < th + d.flange.ribs.length - 1e-9) expect(Math.abs(rib.T[0] - (rEnd - RIB_TOP_MARGIN))).toBeLessThan(1e-6);
        else expect(rib.T[1]).toBeCloseTo(th + d.flange.ribs.length, 12);
      });
      if (p.hornShape === "round") expect(b.ribs[0].T[1]).toBeLessThan(th + d.flange.ribs.length);
    }, 900000);
  }
}
