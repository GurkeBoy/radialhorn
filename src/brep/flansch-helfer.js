/**
 * Gemeinsames der Throat-Flansch-Tests (Stufe "occ", flansch*.test.js), Throat-Flansch aus den Formeln (flansch.js): alle Bauformen, mit
 * und ohne Randrundung, zusammen mit dem Mundflansch, rund mit gebohrten Löchern (beim Standard landen dort alle vier in der Schale). Je
 * Fall: gültig auch exakt (Kurve auf Fläche), ein Körper, STEP zurückgelesen gleich, Prüfung gegen die Formel dicht (formCheck: Wand wie in rund/quer/radial.test.js, in
 * der Plattenzone nur die Innenseite und der Anschluss; Platte: Seiten, Rand, Rundung, Bohrungen; Grenzen EPS_FORM bzw. die der
 * Wandprüfung). Aufgeteilt auf mehrere Dateien, weil Vitest die Fälle einer Datei nacheinander in einem Worker rechnet – so laufen sie
 * parallel.
 */
import { it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { brepUncovered, brepInput, buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";
import { rhoAt } from "./flansch.js";

const engine = createGeometryEngine();
export const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, flangeOn: true, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

// je Fall eine frische OpenCascade-Instanz: der wasm-Speicher wächst trotz Freigabe weiter (quer-helfer.js)
async function built(d) {
  const kit = createKit(await initOC());
  const b = buildBody(kit, d), r = kit.report(b.body);
  expect(r.valid).toBe(true);
  expect(r.solids).toBe(1);
  expect(new kit.oc.BRepCheck_Analyzer(b.body, true, false, true).IsValid()).toBe(true);
  const back = kit.report(kit.readStep(kit.stepText(kit.toCad(b.body), "t.step")));
  expect(back.valid).toBe(true);
  expect(back.solids).toBe(1);
  expect(Math.abs(back.volume / r.volume - 1)).toBeLessThanOrEqual(r.volumeError + back.volumeError);
  return { b, kit };
}

export const CASES = {
  "Radialhorn": {},
  "Radialhorn, Randrundung 4, Wand 60": { roundOn: true, roundR: 4, wandstaerke: 60 },
  "rund": { hornShape: "round" },
  "rund, Bohrungen gebohrt, Randrundung 6, Mundflansch": { hornShape: "round", flangeD: 220, holeCircle: 180, roundOn: true, roundR: 6, mouthFlangeOn: true },
  "oval": { hornShape: "oval" },
  "rechteckig, Randrundung 4": { hornShape: "box", roundOn: true, roundR: 4 },
  "rechteckig, Mundflansch": { hornShape: "box", mouthFlangeOn: true },
};

/** Kanten in der Ebene der Plattenvorderseite innerhalb der Wandmitte: Nähte, die der Flansch in den Kanal trägt. */
function channelSeams({ oc, parts }, body, d) {
  const th = d.flange.thickness, loop = d.flange.loop.map(([x, h]) => [Math.hypot(x, h), Math.atan2(h, x)]).sort((a, b) => a[1] - b[1]);
  return parts(body, "TopAbs_EDGE").filter(e => {
    const c = new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(e)), a = c.FirstParameter(), b = c.LastParameter();
    const P = [a, (a + b) / 2, b].map(u => c.Value(u)), m = P[1];
    return P.every(p => Math.abs(p.Z() - th) < 1e-6) && Math.hypot(m.X(), m.Y()) < rhoAt(loop, Math.atan2(m.Y(), m.X())) - d.wall / 2;
  }).length;
}

/** Ein it je genanntem Fall. */
export function itCases(names) {
  for (const name of names) {
    if (!(name in CASES)) throw new Error(`Throat-Flansch: unbekannter Fall ${name}`);
    it(name, async () => {
      const d = design(CASES[name]);
      expect(brepUncovered(d)).toEqual([]);
      expect(d.flange).toBeTruthy();
      const { b, kit } = await built(d), f = formCheck(kit, d, b, true);
      expect(f.over).toEqual([]);
      // der Flansch umschließt das Horn nur außen; rund ist im Meridian bei z = Dicke geteilt (flansch.js)
      if (!d.s.round) expect(channelSeams(kit, b.body, d)).toBe(0);
      expect(f.r.platteStrahlen).toBeGreaterThan(0);
      expect(f.r.bohrungStrahlen).toBe(d.flange.centers.length);
    }, 600000);
  }
}
