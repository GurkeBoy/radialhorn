/**
 * Gemeinsames für die Tests der Mantelrippen am runden Horn (mantelrippen*.test.js): Entwurf, Lauf durch den echten Export, Flächen am fertigen Körper.
 */
import { expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit, stepConeCheck } from "./kern.js";
import { brepInput, brepStep, brepUncovered, buildStep, checkStep } from "./export.js";
import { LS_APP, mouthEdgeOuter } from "./formen.js";
import { traktrixPoints, clothoidPoints } from "../horn-math.js";
import { densLine, envelope, outerParallelStart } from "./pruefung.js";
import { freeing } from "./flaeche.js";

const engine = createGeometryEngine();
export const makeDesign = extra => {
  const p = {
    ...DESIGN_DEFAULTS, hornShape: "round", showRaumecke: false, showWandstaerke: true, wandstaerke: 10, roundL: 300, roundLt: 60, roundAngle: 90,
    wallRibsOn: true, wallRibThickness: 4, wallRibHeight: 15, wallRibLongOn: true, wallRibCrossOn: true,
    wallRibMantleLong: [{ angle: 0, from: 0, to: 400, mirror: "lr" }], ...extra,
  }, geo = { ...p, openingAngle: p.roundAngle, L: p.roundL, Lt: p.roundLt };
  return brepInput(exportDesign(geo, engine(geo).values));
};
export const fresh = async () => createKit(await initOC());

/** Zählt Throat-Ebenen (z = 0) und Mundstirn-Flächen (M → Ee) im zurückgelesenen Körper. */
export function countEndFaces(kit, d, body) {
  const { oc, parts } = kit, { s, rt, wall: t } = d, N = 20000;
  const wallPts = [[rt, -2 * t], ...traktrixPoints(s, N), ...clothoidPoints(s, N).slice(1)];
  const T = wallPts.at(-1), straight = s.Ls > LS_APP, M = straight ? [s.xMouth, s.zMouth] : T, a = s.alpha2;
  if (straight) wallPts.push(...densLine(T, M));
  wallPts.push(...densLine(M, [M[0] + 2 * t * Math.sin(a), M[1] + 2 * t * Math.cos(a)]));
  const xOut = envelope(wallPts, t);
  const Tw = straight ? (clothoidPoints(s, 2).at(-1) ?? traktrixPoints(s, 2).at(-1) ?? [rt, 0]) : M;
  const Sw = outerParallelStart(xOut, Tw, t, a);
  const Ee = straight ? mouthEdgeOuter(s, M, Sw, t) : [xOut(M[1]), M[1]];
  const dx = Ee[0] - M[0], dz = Ee[1] - M[1], dl = Math.hypot(dx, dz) || 1, nx = -dz / dl, nz = dx / dl;
  let throat = 0, mouth = 0;
  for (const f of parts(body, "TopAbs_FACE")) {
    freeing(tmp => {
      const sf = tmp(new oc.BRepAdaptor_Surface(oc.TopoDS.Face(f)));
      const typ = sf.GetType(), vs = parts(f, "TopAbs_VERTEX");
      if (!vs.length) return;
      if (typ === "GeomAbs_Plane" && vs.every(v => Math.abs(tmp(oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v))).Z()) < 1e-5)) throat++;
      if ((typ === "GeomAbs_Cone" || typ === "GeomAbs_Plane") && vs.every(v => {
        const p = tmp(oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)));
        return Math.abs((Math.hypot(p.X(), p.Y()) - M[0]) * nx + (p.Z() - M[1]) * nz) < 1e-3;
      })) mouth++;
    });
  }
  return { throat, mouth };
}

/** Findet die nächste Fläche des Körpers zu einem Punkt [x, y, z]. */
export function faceAtPoint(kit, body, pt) {
  const { oc, parts } = kit;
  return freeing(tmp => {
    const v = tmp(new oc.BRepBuilderAPI_MakeVertex(tmp(new oc.gp_Pnt(...pt)))).Vertex();
    let best = null, bestD = Infinity;
    for (const f of parts(body, "TopAbs_FACE")) {
      const ex = tmp(new oc.BRepExtrema_DistShapeShape(v, f));
      if (ex.IsDone() && ex.Value() < bestD) { bestD = ex.Value(); best = f; }
    }
    return { face: best, dist: bestD };
  });
}

/** Durch den echten Export (Bau, zurückgelesen, Formelprüfung in eigenen Instanzen), dazu Kegel im STEP, Stirnflächen und Splitter. */
export async function checkCase(extra) {
  const d = makeDesign(extra);
  expect(brepUncovered(d)).toEqual([]);
  const res = await brepStep(() => initOC(), d, "mantel.step");
  expect(stepConeCheck(res.step)).toEqual([]);
  const kit = await fresh(), body = kit.fromCad(kit.readStep(res.step)), sliv = kit.slivers(body), ends = countEndFaces(kit, d, body);
  expect(sliv.kante, `kürzeste Kante bei ${sliv.kanteOrt}`).toBeGreaterThan(0.1);
  expect(sliv.breite, `schmalste Fläche bei ${sliv.breiteOrt}`).toBeGreaterThan(0.1);
  if (!d.flange) expect(ends.throat, "Stirn am Throat eine Fläche").toBe(1);
  if (!d.mouthFlange) expect(ends.mouth, "Stirn am Mund eine Fläche").toBe(1);
  return { d, kit, body, sliv };
}

/** Gegenprobe: den Körper zu `built` gegen die Formel von `wanted` prüfen; liefert die überschrittenen Kennwerte. */
export async function compare(wanted, built) {
  const fc = await checkStep(fresh, makeDesign(wanted), buildStep(await fresh(), makeDesign(built), "gegenprobe.step"));
  return fc.over;
}
