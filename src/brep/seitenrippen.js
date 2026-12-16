/**
 * Seitenrippen des Radialhorns aus den Formeln (STEP-Export „Formel statt Netz“): Rippen außen auf den Seitenwänden der genähten Schale
 * (morph.js: shellPlan), rechts gebaut, links gespiegelt. Das Netz (flank-ribs.js) bleibt für 3D-Ansicht, STL und Volumen; Lage und Maße wie
 * dort, die Flächen aus den Formeln der Schale statt aus dem Netz gelesen.
 *
 * Seitenwand außen = Parallele offAt(τ) der Innenwand (senkrecht stehend, ohne gerundete Kanten), Normale N nach außen, T entlang der Wand.
 * Wandhöhe an der Stelle τ: Y(τ) = Deckelhöhe außen über dem Innenwandpunkt, hOut(w(wallAt(τ))) – wie das Netz, das sie dort am Außenkörper
 * abliest. Einbettung e wie das Netz: min(3 mm, 0,4 · Wand).
 * - Längsrippe (Anteil f): Band hochkant auf der Wand, Mitte yc = f·Y(τ), Dicke t in der Höhe, von e in der Wand bis Hs außen; jede Zeile
 *   waagerecht entlang N. Vier Flächen (unten, außen, oben, innen) als angepasste Flächen F(τ, v) mit den Parametern der Formel (fitPatches,
 *   EPS_FORM), geteilt an den Stückgrenzen der Wand und den Knicken von Y (Höhenlinien der Außenseite, shellPlan.w.aussen); Stirnflächen eben
 *   entlang N (am Mund bündig mit der Stirn der Seitenwand).
 * - Querrippe: senkrechte Platte quer zur Wand (Ebene aus N und der Senkrechten) an der Stelle τc, Dicke t entlang T. Profil in der Ebene:
 *   von e in der Wand bis Hs außen, Höhe ±yTop, die äußere Ecke oben und unten als Kreisbogen mit Ro = min(Eckradius, Hs) um
 *   (Hs − Ro, ±(Y − Ro)) (wie das Netz bei scharfer Kante: dort ist der Rückzug der Wand re = 0). Profil exakt (Strecken, Kreisbögen),
 *   als Prisma entlang T. yTop = min(Y, Deckel über dem ganzen Fuß der Rippe) − END_GAP: der Deckel steigt quer zur Rippe, an der tieferen
 *   Seite liegt er unter Y. Das Netz sucht diese Grenze per Halbieren am Außenkörper (auf 2·Wand innerhalb der Wand); hier aus der Formel,
 *   über dem Fuß (Eckpunkte ±t/2, Tiefe 0 und e – die Höhe wächst mit dem Abstand vom Fokus, das Minimum liegt an einer Ecke).
 * Nicht abgedeckt (flankRibsCovered): Verbinden (Ring über die Kante), Zylinder, Rampen, Kopf- und Kehlradien.
 * Koordinaten der App (x Breite, h Höhe, z Achse; OpenCascade X = x, Y = h, Z = z).
 */
import { cumulative } from "../plate-body.js";
import { EPS_FORM } from "./formen.js";
import { shellPlan } from "./morph.js";
import { createSurfaces } from "./flaeche.js";

/** Freie Enden der Querrippen so weit unter dem Deckel [mm] (wie flank-ribs.js: END_GAP). */
export const END_GAP = 0.3;
const EMBED_MAX = 3, EMBED_FRACTION = 0.4;   // wie wall-ribs.js

const bisect = (f, lo, hi, n = 100) => { const s = f(lo) < 0; for (let i = 0; i < n; i++) { const m = (lo + hi) / 2; (f(m) < 0) === s ? (lo = m) : (hi = m); } return (lo + hi) / 2; };

/** Was diese Stufe baut: Längs- und Querrippen auf den Seitenwänden der genähten Schale, ohne Verbinden, Zylinder, Rampen, Kopf- und Kehlradien. */
export function flankRibsCovered(d) {
  const f = d.wallRibs?.flank;
  if (!f) return true;
  if (f.bosses?.length) return false;
  if (["long", "cross"].some(k => f.ramps?.[k]?.start > 0 || f.ramps?.[k]?.end > 0)) return false;
  const e = d.wallRibs.edges?.flank;
  if (e?.head > 0 || e?.root > 0) return false;
  if (f.cross.some(c => c.connect?.top || c.connect?.bottom)) return false;
  try { flankGeometry(d); } catch { return false; }   // genähte Schale nicht abgedeckt, Längsrippe am Deckel
  return true;
}

/**
 * Lage der Seitenrippen aus den Formeln der Schale (ohne OpenCascade; für Bau und Prüfung).
 * @returns {{ sp, Hs, t, e, frame(τ), Y(τ), long: [{ f, a, b, cuts }], cross: [{ id, tau, P, N, T, Y, yTop, Ro, cy }] }}
 */
export function flankGeometry(d) {
  const w = d.wallRibs, fl = w.flank, sp = shellPlan(d), t = w.thickness, Hs = fl.height, e = Math.min(EMBED_MAX, EMBED_FRACTION * d.wall);
  const frame = tau => {
    // Richtung der Parallele (zentrale Differenz; die Wand ist an den Stückgrenzen tangentenstetig)
    const P = sp.offAt(tau), h = 1e-6, a = sp.offAt(Math.max(sp.tauQ0, tau - h)), b = sp.offAt(Math.min(sp.K, tau + h)), l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const T = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    return { P, T, N: [T[1], -T[0]] };
  };
  const Y = tau => sp.hOut(sp.wOf(...sp.wallAt(tau)));
  // Stelle auf der Kontur des Netzes (Lauflänge s, shellPlanOutline) → τ der Parallele (nächster Punkt)
  const cum = cumulative(fl.outline);
  const pointAt = s => {
    let k = 0;
    while (k < fl.outline.length - 2 && cum[k + 1] < s) k++;
    const u = (s - cum[k]) / ((cum[k + 1] - cum[k]) || 1), A = fl.outline[k], B = fl.outline[k + 1];
    return [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u];
  };
  const tauOf = X => {
    const g = tau => { const P = sp.offAt(tau), { T } = frame(tau); return (P[0] - X[0]) * T[0] + (P[1] - X[1]) * T[1]; };
    let best = sp.tauQ0, bd = Infinity;
    for (let i = 0; i <= 2000; i++) { const tau = sp.tauQ0 + (sp.K - sp.tauQ0) * i / 2000, P = sp.offAt(tau), dd = Math.hypot(P[0] - X[0], P[1] - X[1]); if (dd < bd) { bd = dd; best = tau; } }
    const step = (sp.K - sp.tauQ0) / 2000, lo = Math.max(sp.tauQ0, best - step), hi = Math.min(sp.K, best + step);
    return (g(lo) < 0) === (g(hi) < 0) ? best : bisect(g, lo, hi);
  };
  const zShell = w.zShell ?? 0;
  const tauStart = zShell > 0 ? bisect(tau => sp.offAt(tau)[1] - zShell, sp.tauQ0, sp.K) : sp.tauQ0;
  const tauAtS = s => s <= 1e-9 ? tauStart : s >= cum.at(-1) - 1e-9 ? sp.K : tauOf(pointAt(s));
  // Abschnitte: Stückgrenzen der Wand, Knicke von Y (Höhenlinien der Außenseite am Innenwandpunkt)
  const knicks = [...Array.from({ length: sp.K - 1 }, (_, k) => k + 1),
    ...sp.w.aussen.map(wv => { const g = tau => sp.wOf(...sp.wallAt(tau)) - wv; return g(0) < 0 && g(sp.K) > 0 ? bisect(g, 0, sp.K) : null; }).filter(x => x !== null)];
  const cutsIn = (a, b) => [...new Set(knicks.filter(x => x > a + 1e-9 && x < b - 1e-9))].sort((x, y) => x - y);

  const long = !fl.long ? [] : fl.long.fractions.map(f => {
    const a = tauAtS(fl.long.from), b = tauAtS(fl.long.to);
    return { f, a, b, cuts: cutsIn(a, b) };
  });
  // Band unter dem Deckel (das Netz klemmt yc auf ±(Y − t/2 − END_GAP); hier nicht nachgebaut: liegt es dort, ist der Fall nicht abgedeckt)
  for (const L of long) for (let i = 0; i <= 200; i++) {
    const tau = L.a + (L.b - L.a) * i / 200, Yv = Y(tau);
    if (Math.abs(L.f) * Yv + t / 2 > Yv - END_GAP) throw new Error(`Seitenrippen: Längsrippe f ${L.f} reicht bei τ ${tau.toFixed(3)} an den Deckel (nicht abgedeckt)`);
  }
  const cross = fl.cross.map(c => {
    const tau = tauAtS(c.s), { P, N, T } = frame(tau), Yc = Y(tau);
    const foot = [];
    for (const a of [-t / 2, t / 2]) for (const dd of [0, -e]) foot.push(sp.hOut(sp.wOf(P[0] + a * T[0] + dd * N[0], P[1] + a * T[1] + dd * N[1])));
    const yTop = Math.min(Yc, ...foot) - END_GAP, Ro = Math.min(fl.corner ?? 0, Hs);
    return { id: c.id, tau, P, N, T, Y: Yc, yTop, Ro, cy: Yc - Ro };
  });
  return { sp, Hs, t, e, frame, Y, long, cross };
}

/**
 * Seitenrippen als Körper (rechte Seite; die linke spiegelt der Aufrufer an x = 0).
 * @returns {{ solids: TopoDS_Shape[], log }}
 */
export function flankRibSolids(kit, d) {
  const { oc, pnt, segment, arcEdge, faceOfAny } = kit;
  const F = createSurfaces(kit), G = flankGeometry(d), { Hs, t, e, frame, Y } = G;
  const log = { laengs: G.long.length, quer: G.cross.length, anpassung: 0, gitter: [] };
  const solids = [];

  // ── Längsrippen: vier Flächen um das Band, je Abschnitt; Ränder geteilt (fitPatches: gleiche Parameter, gleiche Kurven) ──
  for (const L of G.long) {
    const yc = tau => L.f * Y(tau);
    const at = (tau, lam, dy) => { const { P, N } = frame(tau); return [P[0] + lam * N[0], yc(tau) + dy, P[1] + lam * N[1]]; };
    const pieces = [
      (tau, v) => at(tau, -e + v * (Hs + e), -t / 2),   // unten, innen → außen
      (tau, v) => at(tau, Hs, -t / 2 + v * t),            // außen, unten → oben
      (tau, v) => at(tau, Hs - v * (Hs + e), t / 2),      // oben, außen → innen
      (tau, v) => at(tau, -e, t / 2 - v * t),             // innen, oben → unten
    ];
    const bounds = [L.a, ...L.cuts, L.b], secs = bounds.slice(0, -1).map((x, i) => Array.from({ length: 9 }, (_, j) => x + (bounds[i + 1] - x) * j / 8));
    const fit = F.fitPatches(pieces.map(p => secs.map(() => p)), secs, pieces.map(() => [0, 1]), EPS_FORM);
    log.anpassung = Math.max(log.anpassung, fit.maxDev);
    log.gitter.push(fit.gitter.w);
    const faces = fit.surfaces.flat().map(F.faceOfSurface);
    const capAt = (m, u) => F.capOf(fit.surfaces.map(row => F.isoEdgeU(row[m], u)));
    faces.push(capAt(0, L.a), capAt(secs.length - 1, L.b));
    solids.push(F.solidOf(faces));
  }

  // ── Querrippen: Profil in der Ebene (d nach außen = X, Höhe = Z) bei Y = −t/2, entlang Y um t ausgezogen, dann an die Stelle gesetzt ──
  for (const c of G.cross) {
    const { Ro, cy, yTop } = c, x0 = -e;
    const arcX = y => Hs - Ro + Math.sqrt(Math.max(0, Ro * Ro - (y - cy) ** 2));
    const edges = [];
    if (Ro > 0 && yTop > cy) {
      const xt = arcX(yTop), ym = (cy + yTop) / 2, xm = arcX(ym);
      edges.push(segment([x0, -yTop], [xt, -yTop]), arcEdge([xt, -yTop], [xm, -ym], [Hs, -cy]), segment([Hs, -cy], [Hs, cy]),
        arcEdge([Hs, cy], [xm, ym], [xt, yTop]), segment([xt, yTop], [x0, yTop]), segment([x0, yTop], [x0, -yTop]));
    } else {
      edges.push(segment([x0, -yTop], [Hs, -yTop]), segment([Hs, -yTop], [Hs, yTop]), segment([Hs, yTop], [x0, yTop]), segment([x0, yTop], [x0, -yTop]));
    }
    const face = faceOfAny(edges);
    const moved = new oc.BRepBuilderAPI_Transform(face, (() => { const tr = new oc.gp_Trsf(); tr.SetTranslation(new oc.gp_Vec(0, -t / 2, 0)); return tr; })(), true, false).Shape();
    const plate = new oc.BRepPrimAPI_MakePrism(moved, new oc.gp_Vec(0, t, 0), false, true).Shape();
    // lokal X → N, Z → senkrecht (Welt Y), Y → Z × X = −T: an die Stelle P (Höhe 0)
    const tr = new oc.gp_Trsf();
    tr.SetDisplacement(new oc.gp_Ax3(pnt(0, 0), new oc.gp_Dir(0, 0, 1), new oc.gp_Dir(1, 0, 0)),
      new oc.gp_Ax3(new oc.gp_Pnt(c.P[0], 0, c.P[1]), new oc.gp_Dir(0, 1, 0), new oc.gp_Dir(c.N[0], 0, c.N[1])));
    solids.push(new oc.BRepBuilderAPI_Transform(plate, tr, true, false).Shape());
  }
  log.querOben = G.cross.map(c => +c.yTop.toFixed(3));
  return { solids, log };
}
