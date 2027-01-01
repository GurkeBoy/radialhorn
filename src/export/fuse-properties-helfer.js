/**
 * Eigenschaftstest Vereinen, gemeinsamer Teil (fuse-properties*.test.js): zufällige Entwürfe mit Wand und Rippen (arbitraryRibDesign, fester Startwert)
 * gehen den Weg der App bis zum vereinten STEP (Engine → exportDesign → hornStep → fuseStepBodies). Grundregeln: genau ein Körper, und jede Rippe steckt
 * darin – von jedem Körper der ungeteilten Datei bleibt nach Abzug des Ergebnisses nur, was die Toleranz des Vereinens erlaubt (größte Toleranz in
 * step-fuse.js, 1e-2 mm, mal Oberfläche des Körpers); eine verschluckte Rippe läge weit darüber.
 *
 * Das Ergebnis je Entwurf ist wortgleich festgehalten (__snapshots__, wie properties.test.js): jede Änderung lässt den Test fehlschlagen; nach gewollter
 * Änderung npx vitest run --project occ src/export/fuse-properties -u und den Unterschied prüfen. Die beiden großen radialen Entwürfe (#1, #7) haben je
 * eine eigene Datei, damit sie nebeneinander rechnen.
 */
import { it, expect } from "vitest";
import fc from "fast-check";
import initOC from "replicad-opencascadejs";
import { arbitraryRibDesign } from "../test-designs.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { hornStep } from "./step.js";
import { fuseStepBodies } from "./step-fuse.js";

const RUNS = 8, SEED = 5;
// größte Toleranz, mit der step-fuse.js vereint (FUZZY, RETRY_FUZZY) [mm]
const FUSE_TOLERANCE = 1e-2;

export const solidsOf = (oc, step) => {
  oc.FS.writeFile("/check.step", step);
  const reader = new oc.STEPControl_Reader();
  reader.ReadFile("/check.step");
  reader.TransferRoots(new oc.Message_ProgressRange());
  const out = [];
  const explorer = new oc.TopExp_Explorer(reader.OneShape(), oc.TopAbs_ShapeEnum.TopAbs_SOLID, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; explorer.More(); explorer.Next()) out.push(explorer.Current());
  oc.FS.unlink("/check.step");
  return out;
};
export const volumeOf = (oc, shape) => { const p = new oc.GProp_GProps(); oc.BRepGProp.VolumeProperties(shape, p, 1e-7, false, false); return p.Mass(); };
const areaOf = (oc, shape) => { const p = new oc.GProp_GProps(); oc.BRepGProp.SurfaceProperties(shape, p, 1e-7, false); return p.Mass(); };
const cut = (oc, a, b) => { const op = new oc.BRepAlgoAPI_Cut(a, b, new oc.Message_ProgressRange()); op.Build(new oc.Message_ProgressRange()); return op.Shape(); };

/** Körper der ungeteilten Datei (Nummer ab 1), die nicht im Ergebnis stecken: Rest nach Abzug über der Toleranz. */
export function lostBodies(oc, parts, result) {
  return parts.map((s, i) => ({ number: i + 1, rest: volumeOf(oc, cut(oc, s, result)), allowed: FUSE_TOLERANCE * areaOf(oc, s) }))
    .filter(x => x.rest > x.allowed).map(x => x.number);
}

/** Ergebnis eines Entwurfs als Text: wie weit er kommt, wie viele Körper, welche verloren gehen. */
async function outcome(p) {
  const v = createGeometryEngine()(p).values;
  if (!v.s) return "keine Lösung";
  let step;
  try { step = hornStep(exportDesign(p, v), { fileName: "x.step" }); } catch (e) { return `STEP: ${e.message}`; }
  let fused;
  try { fused = (await fuseStepBodies(() => initOC(), step, "x.step")).step; } catch (e) { return `Vereinen: ${e.message}`; }
  const oc = await initOC();
  const parts = solidsOf(oc, step), result = solidsOf(oc, fused);
  if (result.length !== 1) return `${parts.length} Körper → ${result.length} Körper`;
  const lost = lostBodies(oc, parts, result[0]);
  return `${parts.length} Körper → 1, ${lost.length ? `verloren: Körper ${lost.join(", ")}` : "alle enthalten"}`;
}

export const DESIGNS = fc.sample(arbitraryRibDesign, { numRuns: RUNS, seed: SEED });
export const stepOf = p => hornStep(exportDesign(p, createGeometryEngine()(p).values), { fileName: "x.step" });

/** Ein Test je Entwurf der Liste: Ergebnis wie festgehalten. */
export function checkDesigns(numbers, timeout) {
  it.each(numbers.map(i => [i, DESIGNS[i].hornShape]))("Entwurf #%i (%s): Ergebnis wie festgehalten", async i => { expect(await outcome(DESIGNS[i])).toMatchSnapshot(); }, timeout);
}
