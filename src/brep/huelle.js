/**
 * Hülle aus einem Querschnitt (STEP-Export „Formel statt Netz“; erprobt in validation/prototyp/huelle.mjs): für Bauformen, deren Wand aus einem Querschnitt entlang der Hornachse
 * besteht (oval, rechteckig). Die Bauform liefert nur den Querschnitt als Stücke im ersten Viertel; hier entstehen daraus Wand, Throat,
 * Mundabschluss, Mundflansch und ohne Wand das Luftvolumen – nichts davon kennt die Bauform. Prüfung gegen die Formel: pruefung.js.
 *
 * Querschnitt (von der Bauform, quer.js: ovalSection / boxSection(F, d)):
 *   { L, fns: [[f, df], …] Profilfunktionen über z (vor 0 und hinter L mit der Tangente verlängert), breaks: Knicke in (0, L),
 *     patches: [{ name, P(u, v), N(u, v) }], innerReach(): halber kleinster Krümmungsradius des Mundquerschnitts }
 *   Stücke im ersten Viertel von der +x- zur +y-Achse; Stück k bei v = 1 ist Stück k + 1 bei v = 0, das erste beginnt in der Ebene y = 0,
 *   das letzte endet in x = 0. P: Punkt der Innenwand bei z = u, N: Einheitsnormale nach außen.
 *
 * Aufbau:
 *  - Innenwand: aus der Formel P angepasst (fitPatches, nicht rational, C2 innerhalb jeder Fläche), Abschnitte zwischen den Profilknicken
 *    und am Mund, u von 0 bis zum Ende des Bandes. Bis 2026-12-16 exakt als rationale Tensorfläche (Kegelschnitt quer, Hermite-Profile längs,
 *    C1): an ihr scheiterte in OpenCascade der Schnitt mit Bohrzylindern (entscheidungen.md).
 *  - Außenwand O = P + t·N (Wandstärke senkrecht zur Fläche), aus der Formel interpoliert (fitPatches), Abschnitte zwischen den Knicken
 *    des Versatzes (Profilknicke, Mund). Der erste Abschnitt beginnt genau in der Ebene z = 0 (je v die Stelle u₀ mit O_z = 0), beim
 *    Abschluss in einer Ebene endet der letzte genau dort: Throat und Mund werden ebene Deckel, kein Schnitt nötig.
 *  - Mundabschluss: "plane" – Deckel in z = L; "wall" – Regelfläche zwischen Innen- und Außenkante bei u = L (entlang der Normalen);
 *    "angle" – Band über den Mund hinaus, Werkzeug: Stirnfläche P_m(v) + s·D(v), D = cos δ·n̂ − sin δ·ẑ, nach oben ausgezogen.
 *  - Mundflansch: Wand eben bis zur Rückseite der Platte, Platte mit Öffnung (Platte minus Luft) und Bohrungen (kern.js).
 *  - Luftvolumen (buildHullAir): Innenwand von 0 bis L, ebene Deckel am Throat und am Mund wie das Netz (oval-mesh.js).
 *
 * OpenCascade über kit (kern.js: createKit) und F (flaeche.js: createSurfaces(kit)).
 */

/** Profil (profiles.js) mit Tangente vor 0 und hinter L verlängert: [Wert, Steigung]. */
export const extendedCurve = (c, L) => [
  z => z < 0 ? c.r(0) + c.slope(0) * z : z > L ? c.r(L) + c.slope(L) * (z - L) : c.r(z),
  z => z < 0 ? c.slope(0) : z > L ? c.slope(L) : c.slope(z),
];
/**
 * Stellen z in (0, L), an denen ein Profil aus zwei Stücken besteht (dort springt die Krümmung, der Versatz knickt): aus der Konstruktion
 * der Kurve (profiles.js), nicht gesucht. Traktrix mit Gerade: Ende der Traktrix bei Lt.
 */
export const profileBreaks = (c, L) => c.family === "tractrixStraight" && c.params.Lt > 0 && c.params.Lt < L ? [c.params.Lt] : [];

export const grid = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
const add = (p, n, k) => [p[0] + k * n[0], p[1] + k * n[1], p[2] + k * n[2]];

/** Stelle u in [u0, u1] mit g(u) = 0 (g steigt; Halbierung bis auf Rundung). */
function root(g, u0, u1, what) {
  let g0 = g(u0), g1 = g(u1);
  if (!(g0 <= 0 && g1 >= 0)) throw new Error(`${what}: kein Vorzeichenwechsel in [${u0.toFixed(2)}, ${u1.toFixed(2)}] (${g0.toExponential(2)}, ${g1.toExponential(2)})`);
  for (let it = 0; it < 200 && u1 - u0 > 1e-13 * Math.max(1, Math.abs(u1)); it++) { const m = (u0 + u1) / 2, gm = g(m); if (gm <= 0) { u0 = m; g0 = gm; } else { u1 = m; g1 = gm; } }
  return Math.abs(g0) <= Math.abs(g1) ? u0 : u1;
}

/**
 * Wand mit Mundabschluss aus der Formel: Punkt, Normale, Außenpunkt je Stück, Richtung D der Stirnfläche und side(X): Höhe h von X über der
 * Stirnfläche (h > 0: jenseits), Fußpunkt (Stück, v, s) und cos δ.
 */
export function wallOf(sec, d) {
  const t = d.wall, L = sec.L, mf = d.mouthFlange, s = d.s;
  const mode = mf ? "plane" : s.rim?.mode ?? "plane", delta = Math.max(0, s.rim?.angle ?? 0);
  const patches = sec.patches.map(pt => {
    const O = (u, v) => add(pt.P(u, v), pt.N(u, v), t);
    const D = v => {
      const n = pt.N(L, v);
      if (mode === "wall") return n;
      const l = Math.hypot(n[0], n[1]), dl = mode === "angle" ? delta : 0;
      return [Math.cos(dl) * n[0] / l, Math.cos(dl) * n[1] / l, -Math.sin(dl)];
    };
    return { ...pt, O, D };
  });
  // Stirnfläche über dem Mundquerschnitt: X waagerecht = P_m(v') + s·D_xy(v'); v' aus der Parallelität, gesucht im ersten Viertel
  const side = X => {
    const x = Math.abs(X[0]), y = Math.abs(X[1]);
    let best = null;
    patches.forEach((pt, k) => {
      const f = v => { const p = pt.P(L, v), dd = pt.D(v); return (x - p[0]) * dd[1] - (y - p[1]) * dd[0]; };
      const n = 200;
      for (let j = 0; j < n; j++) {
        let v0 = j / n, v1 = (j + 1) / n, f0 = f(v0), f1 = f(v1);
        if (f0 * f1 > 0) continue;
        for (let it = 0; it < 60; it++) { const vm = (v0 + v1) / 2, fm = f(vm); if (f0 * fm <= 0) { v1 = vm; f1 = fm; } else { v0 = vm; f0 = fm; } }
        const v = (v0 + v1) / 2, p = pt.P(L, v), dd = pt.D(v), dxy = Math.hypot(dd[0], dd[1]);
        const sv = ((x - p[0]) * dd[0] + (y - p[1]) * dd[1]) / (dxy * dxy), dist = Math.hypot(x - p[0], y - p[1]);
        if (!best || dist < best.dist) best = { h: X[2] - (L + sv * dd[2]), s: sv, k, v, dist, cos: dxy / Math.hypot(...dd) };
      }
    });
    if (!best) throw new Error("Stirnfläche: kein Fußpunkt");
    return best;
  };
  return { patches, side, mode, delta, L, t };
}

/**
 * Innenwand [Stück][Abschnitt]: Abschnitt m von cuts[m] bis cuts[m + 1] in u, angepasst auf EPS_FORM. Alle Stücke teilen die Abschnitte,
 * alle Abschnitte eines Stücks das v-Gitter (fitPatches): gemeinsame Ränder sind dieselbe Kurve.
 */
function innerOf(F, patches, cuts) {
  const Fs = patches.map(pt => cuts.slice(1).map((b, m) => (ww, v) => pt.P(cuts[m] + ww * (b - cuts[m]), v)));
  return F.fitPatches(Fs, cuts.slice(1).map(() => grid(0, 1, 6)), patches.map(() => grid(0, 1, 8)));
}

/** Deckel und Kanten aus kit, F. */
function capTools({ oc }, F) {
  const { capOf, fourQuarters } = F;
  const line = (a, b) => new oc.BRepBuilderAPI_MakeEdge(new oc.gp_Pnt(...a), new oc.gp_Pnt(...b)).Edge();
  /** Kante nur, wenn sie nicht zu einem Punkt entartet (Seite der Breite null am Throat, Ecke mit Radius null). */
  const nonDegenerate = edge => {
    const ad = new oc.BRepAdaptor_Curve(edge), a = ad.Value(ad.FirstParameter()), b = ad.Value(ad.LastParameter()), m = ad.Value((ad.FirstParameter() + ad.LastParameter()) / 2);
    return Math.hypot(a.X() - m.X(), a.Y() - m.Y(), a.Z() - m.Z()) + Math.hypot(b.X() - m.X(), b.Y() - m.Y(), b.Z() - m.Z()) > 1e-9;
  };
  /** Viertel-Deckel in der Ebene z: Innenkanten, Außenkanten, Geraden in den Symmetrieebenen; gespiegelt zu vier Flächen. */
  const quarterCaps = (innerEdges, outerEdges, i0, o0, i1, o1) => {
  const edges = [...innerEdges, ...outerEdges, ...(Math.hypot(o0[0] - i0[0], o0[1] - i0[1]) > 1e-9 ? [line(i0, o0)] : []), ...(Math.hypot(o1[0] - i1[0], o1[1] - i1[1]) > 1e-9 ? [line(i1, o1)] : [])];
    return fourQuarters(capOf(edges));
  };
  /** Luft: Innenflächen [Stück][Abschnitt] gespiegelt, ebene Deckel am Anfang des ersten und am Ende des letzten Abschnitts. */
  const airOf = rows => F.solidOf([...rows.flat().flatMap(S => F.fourQuarters(F.faceOfSurface(S))),
    ...[[0, 0], [-1, 1]].map(([m, w]) => capOf(rows.map(row => F.isoEdgeU(row.at(m), w)).filter(nonDegenerate).flatMap(fourQuarters)))]);
  return { line, nonDegenerate, quarterCaps, airOf };
}

/**
 * Luftvolumen ohne Wand: Innenwand von 0 bis L, ebene Deckel am Throat und in der Mundebene (wie oval-mesh.js).
 * @returns {{ body, log }}
 */
export function buildHullAir(kit, F, sec) {
  const fi = innerOf(F, sec.patches, [0, ...sec.breaks, sec.L]);
  return { body: capTools(kit, F).airOf(fi.surfaces), log: { innenwand: { abweichung: fi.maxDev, gitter: fi.gitter } } };
}

/**
 * Schale mit Wandstärke d.wall, Mundabschluss nach s.rim bzw. Mundflansch d.mouthFlange.
 * @returns {{ body, log, w }}  w: Wand aus der Formel (wallOf) für die Prüfung
 */
export function buildHull(kit, F, sec, d) {
  const { oc, cut, fuse, mouthPlate, mouthHoles } = kit;
  const { faceOfSurface, fourQuarters, isoEdgeU, solidOf, fitPatches, ruledFace } = F;
  const { nonDegenerate, quarterCaps, airOf } = capTools(kit, F);
  const { wall: t, mouthFlange: mf } = d, L = sec.L, log = {};
  const w = wallOf(sec, d), P = w.patches;
  if (mf && Math.abs(mf.z1 - L) > 1e-9) throw new Error(`Mundflansch: Vorderseite ${mf.z1} nicht in der Mundebene ${L}`);
  const size = Math.max(...P.map(pt => Math.hypot(...pt.P(L, 0).slice(0, 2))), ...P.map(pt => Math.hypot(...pt.P(L, 1).slice(0, 2)))) + 3 * t + (mf ? Math.hypot(mf.halfW, mf.halfH) : 0);
  const B = 4 * size;
  // Band: bei "angle" über den Mund hinaus (der Versatz überschreitet die Mundebene sicher: Außenpunkt z ≥ u − t), sonst bis zum Mund
  const ext = w.mode === "angle" ? 2 * t + 2 : 0, uEnd = L + ext;
  // Innenwand bis L (Mundebene, Deckel dort), beim Abschluss unter einem Winkel ein Abschnitt darüber hinaus bis zum Bandende
  const fi = innerOf(F, P, [0, ...sec.breaks, L, ...(ext > 0 ? [uEnd] : [])]), inner = fi.surfaces, iL = sec.breaks.length;
  log.innenwand = { abweichung: fi.maxDev, gitter: fi.gitter };

  // Abschnitte der Außenwand: [u₀(v), Knick 1], …, [L, …]; der erste beginnt in z = 0, bei Abschluss in einer Ebene endet der letzte in z = L
  const cuts = [0, ...sec.breaks, L];
  const planeEnd = w.mode === "plane";
  const zOf = (pt, u, v) => pt.O(u, v)[2];
  const sections = [];   // je Abschnitt: (Stück, w, v) → u
  sections.push((pt, ww, v) => { const u0 = root(u => zOf(pt, u, v), 0, cuts[1], "Throat: Beginn der Außenwand"); return u0 + ww * (cuts[1] - u0); });
  for (let m = 1; m + 1 < cuts.length; m++) { const a = cuts[m], b = cuts[m + 1]; sections.push((pt, ww) => a + ww * (b - a)); }
  if (planeEnd) sections.push((pt, ww, v) => { const u1 = root(u => zOf(pt, u, v) - L, L, L + t + 1, "Mund: Ende der Außenwand"); return L + ww * (u1 - L); });
  else if (ext > 0) sections.push((pt, ww) => L + ww * ext);
  const Fs = P.map(pt => sections.map(sc => (ww, v) => pt.O(sc(pt, ww, v), v)));
  const fo = fitPatches(Fs, sections.map(() => grid(0, 1, 6)), P.map(() => grid(0, 1, 8)));
  log.versatz = { abweichung: fo.maxDev, gitter: fo.gitter };
  // Faltung des Versatzes (Wand dicker als der Krümmungsradius auf der Außenseite): die Außenwand liefe in u zurück – nicht abgedeckt
  for (const pt of P) for (const u of grid(0, uEnd, 400)) for (const v of grid(0, 1, 16)) {
    const o0 = pt.O(u, v), o1 = pt.O(u + 1e-3, v), p0 = pt.P(u, v), p1 = pt.P(u + 1e-3, v);
    if ((o1[0] - o0[0]) * (p1[0] - p0[0]) + (o1[1] - o0[1]) * (p1[1] - p0[1]) + (o1[2] - o0[2]) * (p1[2] - p0[2]) <= 0) throw new Error(`Versatz faltet sich (${pt.name}, u ${u.toFixed(1)}, v ${v.toFixed(2)})`);
  }
  const outer = fo.surfaces;   // [Stück][Abschnitt]

  // Throat-Deckel in z = 0 und Mund je nach Abschluss; Wand und Stirnflächen sind Viertel (gespiegelt), die Deckel schon ganz
  const capAt = (innerIso, outerIso, u, ww, m) => quarterCaps(
    inner.map(row => innerIso(row)).filter(nonDegenerate), outer.map(row => outerIso(row[m])).filter(nonDegenerate),
    P[0].P(u, 0), P[0].O(sections[m](P[0], ww, 0), 0), P.at(-1).P(u, 1), P.at(-1).O(sections[m](P.at(-1), ww, 1), 1));
  const last = sections.length - 1;
  const quarterFaces = [...inner.flat().map(faceOfSurface), ...outer.flat().map(faceOfSurface)];
  if (!planeEnd) quarterFaces.push(...P.map((pt, k) => ruledFace(isoEdgeU(inner[k].at(-1), 1), isoEdgeU(outer[k][last], 1))));
  const caps = [...capAt(row => isoEdgeU(row[0], 0), S => isoEdgeU(S, 0), 0, 0, 0), ...(planeEnd ? capAt(row => isoEdgeU(row[iL], 1), S => isoEdgeU(S, 1), L, 1, last) : [])];
  let body = solidOf([...quarterFaces.flatMap(fourQuarters), ...caps]);
  if (mf) {
    const air = airOf(inner);   // Abschluss in der Ebene: die Innenwand endet bei L
    // Die Wand endet eben an der Rückseite der Platte (wie die App), die Öffnung wird aus der Platte allein geschnitten; beide Schnitte gehen
    // quer durch die Flächen. Wand bis in die Platte und dann vereinen (Mund-Deckel in der Ebene der Plattenvorderseite) lieferte beim
    // Rechteck still nur die Platte: Volumen nach dem Vereinen = Platte (2 187 090 mm³), „gültig“ [gemessen 2026-12-11]
    body = cut(body, new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(-B, -B, mf.z0), new oc.gp_Pnt(B, B, L + 1)).Shape());
    body = mouthHoles(fuse(body, cut(mouthPlate(mf), air)), mf);
  } else if (w.mode === "angle") {
    // Werkzeug: Stirnfläche R(v, s) = P_m(v) + s·D(v) über den ganzen Querschnitt des Bandes hinter dem Mund, nach oben ausgezogen; s von
    // leicht innen (in der Luft) bis über das Bandende hinaus (waagerechte Reichweite des Bandendes / cos δ)
    const cosd = Math.cos(w.delta);
    let reach = 0;
    for (const pt of P) for (const v of grid(0, 1, 32)) {
      const p = pt.P(L, v), o = pt.O(uEnd, v), dd = pt.D(v), l = Math.hypot(dd[0], dd[1]);
      reach = Math.max(reach, ((o[0] - p[0]) * dd[0] + (o[1] - p[1]) * dd[1]) / l);
    }
    // innen höchstens bis zum halben kleinsten Krümmungsradius des Mundquerschnitts (sec.innerReach), sonst faltet sich R
    const s0 = -sec.innerReach() / cosd, s1 = (reach + t) / cosd;
    const fr = fitPatches(P.map(pt => [(v, sv) => add(pt.P(L, v), pt.D(v), sv)]), [grid(0, 1, 8)], P.map(() => grid(s0, s1, 3)));
    log.stirnflaeche = { abweichung: fr.maxDev, gitter: fr.gitter, s: [s0, s1] };
    // nach oben bis über das Band: kein Punkt des Bandes liegt höher als uEnd + t (Außenpunkt z = u − t·N_z, |N_z| ≤ 1); R liegt bei s ≥ 0
    // nie über z = L (δ ≥ 0), der tiefste Punkt von R bei s1
    const H = uEnd + t - (L - s1 * Math.sin(w.delta)) + 1;
    let tool = null;
    for (const row of fr.surfaces) {
      const quarter = new oc.BRepPrimAPI_MakePrism(faceOfSurface(row[0]), new oc.gp_Vec(0, 0, H), false, true).Shape();
      for (const q of fourQuarters(quarter)) tool = tool ? fuse(tool, q) : q;
    }
    body = cut(body, tool);
  }
  return { body, log, w };
}
