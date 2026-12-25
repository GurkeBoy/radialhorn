/**
 * Stützrippen am Throat-Flansch aus den Formeln (alle Bauformen; Lage und Maße wie die App, flange-ribs.js; rippen.md „Stützrippen“).
 *
 * Jede Rippe liegt in einer Ebene durch die Hornachse (Winkel φ mittig zwischen den Bohrungen) und ist dort ein Dreieck: Fuß auf der
 * Plattenfläche bis zum Flanschrand E (vor dessen Rundung), Schräge von E zur Spitze T **auf der Außenwand** in der Höhe Plattendicke +
 * Länge (die App zielt mit der Schräge auf einen Punkt einige mm in der Wand). Liegt die Wand dort näher als RIB_TOP_MARGIN am
 * Flanschrand, endet die Rippe tiefer, an der ersten Höhe, wo sie das tut (wie die App, dort in 24 Stufen, hier stufenlos).
 *
 * Gebaut wird nicht das Dreieck bis zur Wand, sondern ein Vieleck bis zur Achse (1 mm in die Platte hinein): die Schräge läuft über T
 * hinaus bis in die Wand nach innen weiter (höchstens um die Wandstärke), von dort waagerecht zur Achse; um die Rippendicke ausgedehnt, davon eine Öffnung
 * abgezogen, die in der Wand liegt (openingTools; bis 2026-12-25 der Luftkanal – die Rippen zeichneten dort ihre Umrisse in Kanalwand und
 * Lamellen), dann mit dem Körper vereint. Wo die Rippe an die Wand stößt, legt so das Vereinen fest – exakt an der gekrümmten Außenwand,
 * auch seitlich, wo die Wand an gerundeten Ecken zurückweicht (dort um weniger als die halbe Rippendicke, solange die Ecke nicht spitzer
 * als 90° ist; die Wandstärke ist mehr). Einbettung, seitliche Wandmessung und Überlapp der App entfallen. Innerhalb der Außenwand liegt
 * unterhalb der Spitze und bis zur Höhe des Vielecks nur Wand oder Luft, solange die Wand mit der Höhe nach außen läuft (alle Bauformen).
 * Bis zur Achse verlängert, endete die Schräge bei steiler Wand über dem Mund (rechteckig: z 354 bei 300 Länge, ein zweiter Körper). Die
 * Wandstärke zählt entlang der Schräge (bis 2026-12-16 waagerecht: bei fast achsparalleler Schräge – Radialhorn, Länge 200 – endete das
 * Vieleck bei z 1243 hinter dem Mund; nur die weit über das Horn reichende Luft aus radial.js schnitt das weg, die genähte nicht).
 *
 * Verjüngung (ribs.end): Dicke affin in (ρ, z) wie die App (taperOf), voll an der Ecke Wand ↔ Platte R, Endbreiten an E und an der
 * Spitze T – die Seiten sind Ebenen, die Rippe entsteht als voller Strang, von dem außerhalb der Seitenebenen abgeschnitten wird.
 *
 * Koordinaten wie die App: [x, h, z], OpenCascade (X, Y, Z) = (x, h, z).
 */
import { flangeRim, openingTools } from "./flansch.js";
import { RIB_TOP_MARGIN, RIB_EMBED_PLATE, taperOf } from "../flange-ribs.js";

const SCAN = 24;   // Höhenstufen für die Suche nach der ersten Höhe, an der die Wand dem Rand zu nahe kommt (danach Bisektion)

/** Punkt der Rippenebene φ: Abstand ρ von der Achse, Höhe z, quer o (senkrecht zur Ebene). */
export const ribPoint = (phi, rho, z, o = 0) => [rho * Math.cos(phi) - o * Math.sin(phi), rho * Math.sin(phi) + o * Math.cos(phi), z];

/**
 * Außenwand in den Rippenebenen: ein Schnitt der Schale mit allen Halbebenen (φ, ρ ∈ [0, far], z ∈ [0, zMax]) auf einmal – jeder
 * Boolean belegt am ovalen Körper ≈ 40–50 MB, die das OpenCascade-Modul nicht zurückgibt (flaeche.js, rayHitsMany; gemessen 2026-12-13:
 * nach ≈ 85 Einzelstrahlen „memory access out of bounds“). Je Ebene danach nur Kurvenauswertung: reach(z) = weitester Abstand von der
 * Achse, in dem eine Schnittkurve die Höhe z erreicht (Außenwand), sonst null. Gemessen an der Schale ohne Flansch (an der Plattenfläche
 * träfe die Höhe z = Dicke sonst die Platte).
 * @returns {((z: number) => number | null)[]}  je φ
 */
export function wallSections(kit, body, phis, zMax, far) {
  const { oc } = kit, builder = new oc.TopoDS_Builder(), comp = new oc.TopoDS_Compound();
  builder.MakeCompound(comp);
  for (const phi of phis) builder.Add(comp, planar(kit, [[0, 0], [far, 0], [far, zMax], [0, zMax]].map(([rho, z]) => ribPoint(phi, rho, z))));
  const op = new oc.BRepAlgoAPI_Section(body, comp, true), curves = phis.map(() => []);
  for (const x of kit.parts(op.Shape(), "TopAbs_EDGE")) {
    const ad = new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(x)), u0 = ad.FirstParameter(), u1 = ad.LastParameter();
    const at = u => { const q = ad.Value(u), r = [q.X(), q.Y(), q.Z()]; q.delete(); return r; };
    const m = at((u0 + u1) / 2), a = Math.atan2(m[1], m[0]);
    // Zuordnung über den Winkel der Kurvenmitte (Kurven auf der Achse gehören zu keiner Rippe)
    const k = Math.hypot(m[0], m[1]) < 1e-9 ? -1 : phis.findIndex(p => Math.abs(Math.atan2(Math.sin(a - p), Math.cos(a - p))) < 1e-6);
    if (k >= 0) curves[k].push({ at, u0, u1 });
  }
  op.delete();
  const N = 64;
  return curves.map(list => z => {
    let best = null;
    for (const { at, u0, u1 } of list) {
      const us = Array.from({ length: N + 1 }, (_, i) => u0 + (u1 - u0) * i / N), f = us.map(u => at(u)[2] - z);
      for (let i = 0; i < N; i++) {
        if (f[i] === 0 || f[i] * f[i + 1] < 0 || (i === N - 1 && f[N] === 0)) {
          let lo = us[i], hi = us[i + 1], flo = f[i];
          if (f[i] !== 0) for (let j = 0; j < 60; j++) { const mid = (lo + hi) / 2, fm = at(mid)[2] - z; if (fm * flo <= 0) hi = mid; else { lo = mid; flo = fm; } }
          const p = at(f[i] === 0 ? us[i] : (lo + hi) / 2), rho = Math.hypot(p[0], p[1]);
          if (best === null || rho > best) best = rho;
        }
      }
    }
    return best;
  });
}

/**
 * Lage der Rippen (ohne OpenCascade-Körper): je Rippe φ, Fußpunkt E am Rand, Spitze T auf der Wand, Ecke R (Wand auf der Plattenfläche),
 * Boden zb in der Platte, Dicke w und Verjüngung (taper: Dicke a·ρ + b·z + c, oder null).
 * @param shell  Schale ohne Flansch (Außenwand ab z = 0)
 * @param fl     aufgelöster Flansch (flangeLayout) mit ribs
 * @param wall   Wandstärke: höchstens so weit läuft die Schräge über die Spitze hinaus nach innen
 */
export function ribPlan(kit, shell, fl, wall) {
  const { ribs, holes, thickness: th } = fl, w = ribs.thickness, count = holes.count;
  const rim = fl.diameter / 2 - flangeRim(fl), rEnd = Math.sqrt(Math.max(0, rim ** 2 - (w / 2) ** 2)) - 0.05;   // wie die App: Ecken im Rand
  const top = rEnd - RIB_TOP_MARGIN, far = 2 * fl.diameter, zb = th - Math.min(RIB_EMBED_PLATE, th / 2);
  const endOf = v => v == null ? w : Math.max(0, Math.min(w, v));
  const wRim = endOf(ribs.end?.rim), wTip = endOf(ribs.end?.tip), tapered = Math.min(wRim, wTip) < w - 1e-9;
  const phis = Array.from({ length: count }, (_, i) => (holes.angle + 360 * (i + 0.5) / count) * Math.PI / 180);
  const reaches = wallSections(kit, shell, phis, th + ribs.length + wall + 1, far), out = [];
  for (let i = 0; i < count; i++) {
    const phi = phis[i], reach = reaches[i];
    const r0 = reach(th);
    if (r0 === null || r0 > top) continue;
    // erste Höhe, an der die Wand dem Rand zu nahe kommt (oder keine bis zur vollen Länge)
    let zT = th + ribs.length, lo = th;
    for (let k = 1; k <= SCAN; k++) {
      const z = th + ribs.length * k / SCAN, r = reach(z);
      if (r === null || r > top) {
        let hi = z;
        for (let j = 0; j < 40; j++) { const m = (lo + hi) / 2, rm = reach(m); if (rm === null || rm > top) hi = m; else lo = m; }
        zT = lo;
        break;
      }
      lo = z;
    }
    const T = [reach(zT), zT], E = [rEnd, th], R = [r0, th];
    // Schräge über T hinaus, bis sie waagerecht drei Viertel der Wandstärke unter der Außenwand liegt (tiefer als die Öffnung, openingTools:
    // was darüber hinausginge, fiele ohnehin weg), höchstens um die Wandstärke. Immer um die ganze Wandstärke reichte sie bei fast
    // achsparalleler Schräge (Länge 200) 20 mm weiter, bis dorthin, wo der Mund die Schale öffnet (2026-12-25)
    const len = Math.hypot(E[0] - T[0], T[1] - E[1]), rhoAlong = q => T[0] - q * (E[0] - T[0]) / len;
    const shallow = q => { const r = reach(T[1] + q * (T[1] - E[1]) / len); return r !== null && r - rhoAlong(q) < 0.75 * wall; };
    let q0 = 0, q1 = wall;
    if (shallow(wall)) q0 = wall;
    else for (let j = 0; j < 40; j++) { const m = (q0 + q1) / 2; if (shallow(m)) q0 = m; else q1 = m; }
    const inner = Math.max(0, rhoAlong(q0));
    out.push({ phi, E, T, R, zb, w, inner, taper: tapered ? taperOf(R, E, T, w, wRim, wTip) : null });
  }
  return out;
}

/** Höhe der Schräge E → T im Abstand ρ von der Achse. */
export const slopeAt = (rib, rho) => rib.E[1] + (rib.T[1] - rib.E[1]) * (rib.E[0] - rho) / (rib.E[0] - rib.T[0]);

/** Dicke der Rippe im Punkt [ρ, z] ihrer Ebene. */
export const ribThickness = (rib, [rho, z]) => rib.taper ? rib.taper.a * rho + rib.taper.b * z + rib.taper.c : rib.w;

/** Ebene Fläche durch die Eckpunkte pts (3D, eben). */
function planar(kit, pts) {
  const { oc } = kit, w = new oc.BRepBuilderAPI_MakeWire();
  pts.forEach((p, i) => w.Add(new oc.BRepBuilderAPI_MakeEdge(new oc.gp_Pnt(...p), new oc.gp_Pnt(...pts[(i + 1) % pts.length])).Edge()));
  return new oc.BRepBuilderAPI_MakeFace(w.Wire(), true).Face();
}

/** Körper einer Rippe vor dem Abzug der Öffnung: Vieleck bis zur Achse, um die Dicke ausgedehnt (mit Verjüngung beschnitten). */
export function ribSolid(kit, rib) {
  const { oc } = kit, { phi, E, zb, w } = rib, v = [-Math.sin(phi), Math.cos(phi), 0];
  const zIn = slopeAt(rib, rib.inner), poly = [[0, zb], [E[0], zb], E, [rib.inner, zIn], ...rib.inner > 0 ? [[0, zIn]] : []];
  const face = planar(kit, poly.map(([rho, z]) => ribPoint(phi, rho, z, -w / 2)));
  let solid = new oc.BRepPrimAPI_MakePrism(face, new oc.gp_Vec(v[0] * w, v[1] * w, 0), false, true).Shape();
  if (!rib.taper) return solid;
  // Seitenebenen o = ±Dicke(ρ, z)/2 (eben, da die Dicke affin ist): außerhalb abschneiden, mit Platten weit über das Vieleck hinaus
  const L = 4 * E[0] + 4 * zIn, box = [[-L, zb - L], [L, zb - L], [L, zb + L], [-L, zb + L]];
  for (const sg of [1, -1]) {
    const pts = box.map(([rho, z]) => ribPoint(phi, rho, z, sg * ribThickness(rib, [rho, z]) / 2));
    const cutter = new oc.BRepPrimAPI_MakePrism(planar(kit, pts), new oc.gp_Vec(sg * v[0] * 2 * L, sg * v[1] * 2 * L, 0), false, true).Shape();
    solid = kit.cut(solid, cutter);
  }
  return solid;
}

/** Rippen an den Körper: je Rippe die Öffnung in der Wand (Schale ohne Flansch, Wandstärke wall) abziehen, dann vereinen. */
export function withFlangeRibs(kit, body, shell, wall, plan) {
  if (!plan.length) return body;
  const top = Math.max(...plan.map(rib => slopeAt(rib, rib.inner)));
  // Richtungen, die eine Rippe überdeckt: am weitesten offen am Fuß (dort liegt die Wand der Achse am nächsten)
  const at = plan.flatMap(({ phi, R, w }) => Array.from({ length: 17 }, (_, i) => { const f = phi + (i / 8 - 1) * Math.atan2(w / 2, R[0] - wall); return Math.atan2(Math.sin(f), Math.cos(f)); }));
  const tools = openingTools(kit, shell, Math.min(...plan.map(rib => rib.zb)), top, wall, 10 * (plan[0].E[0] + top), at);
  for (const rib of plan) body = kit.fuse(body, tools.reduce(kit.cut, ribSolid(kit, rib)));
  return body;
}
