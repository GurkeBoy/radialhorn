/**
 * Flächen aus der Formel (STEP-Export „Formel statt Netz“; erprobt in validation/prototyp/flaeche.mjs): Bausteine für Bauformen, deren Wand
 * keine Dreh- oder Auszugsfläche ist (oval, rechteckig).
 *
 * - profileFit: Profilfunktionen f(z) (Halbachsen, Eckradius) mit gemeinsamen Stützstellen als B-Splines über dem Parameter z selbst
 *   (Hermite: Wert und Ableitung an jeder Stützstelle, dadurch Z(z) = z exakt). Gemeinsame Knoten → Flächen, die aus denselben Funktionen
 *   gebaut sind, haben exakt dieselben Randkurven. Fehler direkt am selben z gemessen, adaptiv bis EPS_FORM.
 * - Tensorflächen: Querschnitt exakt als rationale Spline (Viertelkreis, Gerade), Längsrichtung aus den Profil-Splines. Für einen
 *   Querschnitt C(z) + R(z)·(cos ψ, sin ψ) bzw. a(z)·cos φ, b(z)·sin φ ist das exakt: der Fehler der Fläche ist der Fehler der Profile.
 * - fitPatches: allgemeine Flächen F(u, v) (z. B. Versatz senkrecht zur Fläche) durch Tensor-Interpolation mit den Parametern der Formel,
 *   Gitter adaptiv, Fehler bei gleichen Parametern geprüft.
 * - solidOf: Körper aus Flächen (Nähen identischer Ränder – die Ränder sind aus derselben Rechnung, die Toleranz trägt keine Näherung).
 *
 * OpenCascade über kit (kern.js: createKit): createSurfaces(kit) liefert die Bausteine für eine Instanz.
 */
import { EPS_FORM } from "./formen.js";


/** Rationaler Viertelkreis von (1, 0) nach (0, 1): Pole, Gewichte (Grad 2, exakt). */
export const QUARTER = { x: [1, 1, 0], y: [0, 1, 1], w: [1, Math.SQRT1_2, 1] };
/** Parameter v (0 … 1) des rationalen Viertelkreises → (cos ψ, sin ψ) des Punkts, den die Tensorfläche dort hat. */
export function quarterCs(v) {
  const n0 = (1 - v) ** 2, n1 = 2 * v * (1 - v) * QUARTER.w[1], n2 = v * v, den = n0 + n1 + n2;
  return [(n0 + n1) / den, (n1 + n2) / den];
}

export function createSurfaces(kit) {
  const { oc, parts, volumeOf } = kit;
  const P3 = ([x, y, z]) => new oc.gp_Pnt(x, y, z);

  /** B-Spline-Kurve (x, y, z) über dem Parameter z = Stützstellen zs, Hermite (Wert und Ableitung nach z an jeder Stützstelle). */
  function interpZ(zs, val, der) {
    const pts = new oc.NCollection_Array1_gp_Pnt(1, zs.length), par = new oc.NCollection_Array1_double(1, zs.length);
    zs.forEach((z, i) => { pts.SetValue(i + 1, P3(val(z))); par.SetValue(i + 1, z); });
    const ip = new oc.GeomAPI_Interpolate(new oc.NCollection_HArray1_gp_Pnt(pts), new oc.NCollection_HArray1_double(par), false, 1e-12);
    const tv = new oc.NCollection_Array1_gp_Vec(1, zs.length), fl = new oc.NCollection_Array1_bool(1, zs.length);
    zs.forEach((z, i) => { const d = der(z); tv.SetValue(i + 1, new oc.gp_Vec(d[0], d[1], d[2])); fl.SetValue(i + 1, true); });
    ip.Load(tv, new oc.NCollection_HArray1_bool(fl), false);   // Ableitung nach z, nicht nur Richtung
    ip.Perform();
    if (!ip.IsDone()) throw new Error("Profil-Interpolation gescheitert");
    return ip.Curve();
  }

  /**
   * Profilfunktionen fns = [[f, df], …] über z0 … z1 mit gemeinsamen Stützstellen; Knicke nur an breaks (dort muss jede Funktion von beiden
   * Seiten dieselbe Ableitung haben – sonst getrennt anpassen). Ergebnis: knots/mults/degree der Längsrichtung, poles(k) = Polwerte der
   * Funktion k, value(k, z) zur Kontrolle, maxDev (größter Fehler aller Funktionen), zDev (Z(z) − z), stuetzpunkte.
   */
  function profileFit(fns, z0, z1, { eps = EPS_FORM, breaks = [] } = {}) {
    const fixed = [...new Set([z0, ...breaks.filter(z => z > z0 && z < z1), z1])].sort((a, b) => a - b);
    let zs = fixed.flatMap((z, i) => i ? [0.25, 0.5, 0.75, 1].map(f => fixed[i - 1] + (z - fixed[i - 1]) * f) : [z]);
    const pairs = []; for (let k = 0; k < fns.length; k += 2) pairs.push([fns[k], fns[k + 1] ?? [() => 0, () => 0]]);
    for (let it = 0; it < 30; it++) {
      const curves = pairs.map(([[fa, da], [fb, db]]) => interpZ(zs, z => [fa(z), fb(z), z], z => [da(z), db(z), 1]));
      const value = (k, z) => { const p = curves[k >> 1].Value(z); return k & 1 ? p.Y() : p.X(); };
      const dev = new Array(zs.length - 1).fill(0);
      let zDev = 0;
      for (let i = 0; i + 1 < zs.length; i++) for (let j = 1; j <= 8; j++) {
        const z = zs[i] + (zs[i + 1] - zs[i]) * j / 9;
        fns.forEach(([f], k) => { dev[i] = Math.max(dev[i], Math.abs(value(k, z) - f(z))); });
        zDev = Math.max(zDev, Math.abs(curves[0].Value(z).Z() - z));
      }
      if (dev.every(x => x <= eps)) {
        const c = curves[0], nk = c.NbKnots();
        return {
          degree: c.Degree(), knots: Array.from({ length: nk }, (_, i) => c.Knot(i + 1)), mults: Array.from({ length: nk }, (_, i) => c.Multiplicity(i + 1)),
          poles: k => Array.from({ length: curves[k >> 1].NbPoles() }, (_, i) => { const p = curves[k >> 1].Pole(i + 1); return k & 1 ? p.Y() : p.X(); }),
          zPoles: () => Array.from({ length: c.NbPoles() }, (_, i) => c.Pole(i + 1).Z()),
          value, maxDev: Math.max(...dev), zDev, stuetzpunkte: zs.length,
        };
      }
      const next = [zs[0]];
      for (let i = 0; i + 1 < zs.length; i++) { if (dev[i] > eps) next.push((zs[i] + zs[i + 1]) / 2); next.push(zs[i + 1]); }
      zs = next;
    }
    throw new Error(`Profile: Genauigkeit ${eps} mm nach 30 Halbierungen nicht erreicht`);
  }


  /**
   * Tensorfläche: Längsrichtung aus profileFit (Pole je Stützstelle i), Querrichtung rational mit Polen j (Grad, Knoten, Gewichte).
   * pole(i, j) → [x, y, z]. Für Querschnitte, die affin aus den Profilwerten und einem festen rationalen Querschnitt hervorgehen, exakt.
   */
  function tensorSurface(fit, cross, pole) {
    const nu = fit.zPoles().length, nv = cross.w.length;
    const P = new oc.NCollection_Array2_gp_Pnt(1, nu, 1, nv), W = new oc.NCollection_Array2_double(1, nu, 1, nv);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { P.SetValue(i + 1, j + 1, P3(pole(i, j))); W.SetValue(i + 1, j + 1, cross.w[j]); }
    const arr = (vals, T) => { const a = new T(1, vals.length); vals.forEach((v, i) => a.SetValue(i + 1, v)); return a; };
    const uk = arr(fit.knots, oc.NCollection_Array1_double), um = arr(fit.mults, oc.NCollection_Array1_int);
    const vk = arr(cross.knots ?? [0, 1], oc.NCollection_Array1_double), vm = arr(cross.mults ?? [nv, nv], oc.NCollection_Array1_int);
    return new oc.Geom_BSplineSurface(P, W, uk, vk, um, vm, fit.degree, cross.degree ?? nv - 1, false, false);
  }

  /**
   * B-Spline-Kurve durch Punkte zu vorgegebenen Parametern (Interpolation, keine Tangenten). Sind alle Punkte gleich (entartete Kante,
   * z. B. eine Rundung, die einen festen Punkt umläuft), alle Pole auf diesem Punkt, Knoten wie bei der Interpolation zu denselben
   * Parametern – so passt die Kurve zu ihren Nachbarn in einer Tensorfläche (GeomAPI_Interpolate wirft bei gleichen Punkten).
   */
  function interpAt(points, params) {
    // gleich bis auf Rundung (1·10⁻⁹ mm): die Punkte kommen aus einer Rechnung, die denselben Punkt auf verschiedenen Wegen trifft
    const same = points.every(p => Math.hypot(p[0] - points[0][0], p[1] - points[0][1], p[2] - points[0][2]) <= 1e-9);
    if (same) {
      const c = interpAt(params.map(u => [u, 0, 0]), params), p0 = P3(points[0]);
      for (let k = 1; k <= c.NbPoles(); k++) c.SetPole(k, p0);
      return c;
    }
    const pts = new oc.NCollection_Array1_gp_Pnt(1, points.length), par = new oc.NCollection_Array1_double(1, params.length);
    points.forEach((p, i) => pts.SetValue(i + 1, P3(p)));
    params.forEach((u, i) => par.SetValue(i + 1, u));
    const ip = new oc.GeomAPI_Interpolate(new oc.NCollection_HArray1_gp_Pnt(pts), new oc.NCollection_HArray1_double(par), false, 1e-12);
    ip.Perform();
    if (!ip.IsDone()) throw new Error("Interpolation gescheitert");
    return ip.Curve();
  }
  const xyz = p => [p.X(), p.Y(), p.Z()];

  /**
   * Tensor-Interpolation mit vorgegebenen Parametern: S(us[i], vs[j]) = F(us[i], vs[j]). Erst jede Spalte (fester v) über u, dann die Pole
   * gleichen Index über v. Die Fläche behält die Parameter der Formel (u, v): Flächen aus derselben Parametrisierung (Innenwand und ihr
   * Versatz) passen Punkt für Punkt zusammen, eine Regelfläche zwischen ihren Rändern verbindet zugehörige Punkte.
   */
  function tensorInterp(F, us, vs) {
    const cols = vs.map(v => interpAt(us.map(u => F(u, v)), us));
    const c0 = cols[0], nu = c0.NbPoles();
    const rows = Array.from({ length: nu }, (_, k) => interpAt(cols.map(c => xyz(c.Pole(k + 1))), vs));
    const r0 = rows[0], nv = r0.NbPoles();
    const P = new oc.NCollection_Array2_gp_Pnt(1, nu, 1, nv);
    rows.forEach((r, k) => { for (let l = 0; l < nv; l++) P.SetValue(k + 1, l + 1, r.Pole(l + 1)); });
    const arr = (n, get, T) => { const a = new T(1, n); for (let i = 0; i < n; i++) a.SetValue(i + 1, get(i + 1)); return a; };
    const surf = new oc.Geom_BSplineSurface(P,
      arr(c0.NbKnots(), i => c0.Knot(i), oc.NCollection_Array1_double), arr(r0.NbKnots(), i => r0.Knot(i), oc.NCollection_Array1_double),
      arr(c0.NbKnots(), i => c0.Multiplicity(i), oc.NCollection_Array1_int), arr(r0.NbKnots(), i => r0.Multiplicity(i), oc.NCollection_Array1_int),
      c0.Degree(), r0.Degree(), false, false);
    for (const c of [...cols, ...rows]) c.delete();   // Speicher von wasm: Zwischenkurven freigeben
    return surf;
  }

  /**
   * Flächen aus der Formel, Stücke × Abschnitte: Fs[k][m](w, v) → [x, y, z] für Stück k (quer, eigenes v-Gitter vss[k]) und Abschnitt m
   * (längs, eigenes w-Gitter wss[m]). Alle Stücke eines Abschnitts teilen das w-Gitter, alle Abschnitte eines Stücks das v-Gitter: so sind
   * gemeinsame Ränder (Stück k bei v = 1 und Stück k + 1 bei v = 0, Abschnitt m bei w = 1 und m + 1 bei w = 0) Interpolationen derselben
   * Formelpunkte zu denselben Parametern, also dieselbe Kurve. Fehler = |S(w, v) − F(w, v)| bei gleichen Parametern: Kantenmitte in w (auf
   * einer Gitterlinie v) zählt für w, Kantenmitte in v für v, die Zellmitte nur, wenn beide Kanten genau genug sind (dann für beide).
   * Ergebnis: surfaces[k][m], maxDev, gitter.
   */
  function fitPatches(Fs, wss, vss, eps = EPS_FORM) {
    wss = wss.map(ws => [...ws]); vss = vss.map(vs => [...vs]);
    const refine = (xs, d) => xs.flatMap((x, i) => i && d[i - 1] > eps ? [(xs[i - 1] + x) / 2, x] : [x]);
    for (let it = 0; it < 20; it++) {
      const surfs = Fs.map((row, k) => row.map((F, m) => tensorInterp(F, wss[m], vss[k])));
      const dws = wss.map(ws => new Array(ws.length - 1).fill(0)), dvs = vss.map(vs => new Array(vs.length - 1).fill(0));
      let maxDev = 0;
      surfs.forEach((row, k) => row.forEach((S, m) => {
        const F = Fs[k][m], ws = wss[m], vs = vss[k], dw = dws[m], dv = dvs[k];
        const err = (w, v) => { const p = S.Value(w, v), q = F(w, v); return Math.hypot(p.X() - q[0], p.Y() - q[1], p.Z() - q[2]); };
        for (let i = 0; i + 1 < ws.length; i++) for (let j = 0; j + 1 < vs.length; j++) {
          const wm = (ws[i] + ws[i + 1]) / 2, vm = (vs[j] + vs[j + 1]) / 2, ew = err(wm, vs[j]), ev = err(ws[i], vm);
          dw[i] = Math.max(dw[i], ew); dv[j] = Math.max(dv[j], ev); maxDev = Math.max(maxDev, ew, ev);
          if (ew <= eps && ev <= eps) { const ec = err(wm, vm); maxDev = Math.max(maxDev, ec); if (ec > eps) { dw[i] = Math.max(dw[i], ec); dv[j] = Math.max(dv[j], ec); } }
        }
      }));
      if (maxDev <= eps) return { surfaces: surfs, maxDev, gitter: { w: wss.map(ws => ws.length), v: vss.map(vs => vs.length) } };
      for (const row of surfs) for (const S of row) S.delete();
      wss = wss.map((ws, m) => refine(ws, dws[m])); vss = vss.map((vs, k) => refine(vs, dvs[k]));
    }
    throw new Error(`Fläche: Genauigkeit ${eps} mm nach 20 Verfeinerungen nicht erreicht`);
  }

  /** Eine Fläche bzw. Abschnitte mit gemeinsamem v (Sonderfall von fitPatches mit einem Stück). */
  function fitParam(F, usList, vs, eps = EPS_FORM) {
    const r = fitPatches([usList.map(() => F)], usList, [vs], eps);
    return { surfaces: r.surfaces[0], maxDev: r.maxDev, gitter: r.gitter };
  }

  /** Regelfläche zwischen zwei Kanten (zugehörige Punkte bei gleichem normierten Parameter). */
  function ruledFace(e1, e2) {
    const ts = new oc.BRepOffsetAPI_ThruSections(false, true, 1e-9);
    for (const e of [e1, e2]) ts.AddWire(new oc.BRepBuilderAPI_MakeWire(e).Wire());
    ts.CheckCompatibility(false);
    ts.Build(new oc.Message_ProgressRange());
    const faces = parts(ts.Shape(), "TopAbs_FACE");
    if (faces.length !== 1) throw new Error(`Regelfläche: ${faces.length} Flächen`);
    return oc.TopoDS.Face(faces[0]);
  }

  /**
   * Strahlen A → B durch den Körper, alle in einem Boolean (je Strahl einer hielte jedes Mal Zwischendaten im wasm-Speicher fest:
   * gemessen ≈ 40 MB je Strahl). Ergebnis je Strahl: Abschnitte im Körper als [s0, s1] in mm ab A. Zuordnung der Ergebniskanten über
   * den Abstand ihrer Mitte zur Geraden (die Strahlen liegen auf verschiedenen Geraden; 1·10⁻⁶ mm ist Rundung).
   */
  function rayHitsMany(body, all) {
    // gleiche Strahlen (Symmetrieebenen: zwei Viertel liefern dieselbe Gerade) nur einmal schneiden
    const key = ([A, B]) => [...A, ...B].map(x => Math.round(x * 1e9) + 0).join(","), index = new Map(), rays = [];
    const of = all.map(r => { const k = key(r); if (!index.has(k)) { index.set(k, rays.length); rays.push(r); } return index.get(k); });
    const hits = rayHitsDistinct(body, rays);
    return of.map(i => hits[i]);
  }
  function rayHitsDistinct(body, rays) {
    const lines = rays.map(([A, B]) => { const len = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]); return { A, d: [0, 1, 2].map(k => (B[k] - A[k]) / len), len }; });
    const builder = new oc.TopoDS_Builder(), comp = new oc.TopoDS_Compound();
    builder.MakeCompound(comp);
    for (const [A, B] of rays) builder.Add(comp, new oc.BRepBuilderAPI_MakeEdge(P3(A), P3(B)).Edge());
    const op = new oc.BRepAlgoAPI_Common(comp, body, new oc.Message_ProgressRange());
    const out = rays.map(() => []);
    for (const x of parts(op.Shape(), "TopAbs_EDGE")) {
      const ad = new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(x)), ends = [ad.FirstParameter(), ad.LastParameter()].map(u => xyz(ad.Value(u)));
      const mid = [0, 1, 2].map(k => (ends[0][k] + ends[1][k]) / 2);
      const off = l => { const v = [0, 1, 2].map(k => mid[k] - l.A[k]), s = v[0] * l.d[0] + v[1] * l.d[1] + v[2] * l.d[2]; return Math.hypot(v[0] - s * l.d[0], v[1] - s * l.d[1], v[2] - s * l.d[2]); };
      let k = -1;
      lines.forEach((l, i) => { const o = off(l); if (o < 1e-6 && (k < 0 || o < off(lines[k]))) k = i; });
      if (k < 0) throw new Error("Strahlprüfung: Ergebniskante gehört zu keinem Strahl");
      const l = lines[k], s = ends.map(p => (p[0] - l.A[0]) * l.d[0] + (p[1] - l.A[1]) * l.d[1] + (p[2] - l.A[2]) * l.d[2]);
      out[k].push([Math.min(...s), Math.max(...s)]);
    }
    op.delete();
    // Abschnitte eines Strahls, die sich an einer Flächengrenze berühren (Kante des Körpers auf dem Strahl), zusammenfassen
    return out.map(segs => segs.sort((x, y) => x[0] - y[0]).reduce((acc, sg) => { const last = acc.at(-1); if (last && sg[0] - last[1] < 1e-9) last[1] = Math.max(last[1], sg[1]); else acc.push([...sg]); return acc; }, []));
  }
  const rayHits = (body, A, B) => rayHitsMany(body, [[A, B]])[0];

  /** Fläche mit natürlichen Grenzen (Parameterbereich). */
  const faceOfSurface = surf => new oc.BRepBuilderAPI_MakeFace(surf, 1e-9).Face();

  const mirrorT = (nx, ny) => { const t = new oc.gp_Trsf(); t.SetMirror(new oc.gp_Ax2(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(nx, ny, 0))); return t; };
  /** Viertel (x ≥ 0, y ≥ 0) auf alle vier Viertel spiegeln: an x = 0, an y = 0, an beiden. */
  function fourQuarters(shape) {
    const ap = (s, t) => new oc.BRepBuilderAPI_Transform(s, t, true, false).Shape();
    return [shape, ap(shape, mirrorT(1, 0)), ap(ap(shape, mirrorT(1, 0)), mirrorT(0, 1)), ap(shape, mirrorT(0, 1))];
  }

  /** Ebene Deckelfläche aus Randkanten (beliebige Reihenfolge). */
  function capOf(edges) {
    const list = new oc.NCollection_List_TopoDS_Shape();
    for (const e of edges) list.Append(e);
    const w = new oc.BRepBuilderAPI_MakeWire(); w.Add(list);
    if (!w.IsDone()) throw new Error("Deckel: Rand nicht geschlossen");
    return new oc.BRepBuilderAPI_MakeFace(w.Wire(), true).Face();
  }

  /** Randkante einer Fläche an der Isolinie u = u0 (Rand der natürlichen Grenzen: dieselbe Kurve wie der Flächenrand, ohne Suche). */
  const isoEdgeU = (surf, u0) => new oc.BRepBuilderAPI_MakeEdge(surf.UIso(u0)).Edge();

  /**
   * Geschlossener Körper aus Flächen, deren Ränder paarweise identisch sind (gleiche Rechnung bzw. Spiegelbild): nähen, Körper bilden,
   * nach außen ausrichten (Volumen positiv). Die Nähtoleranz 1·10⁻⁷ mm überbrückt nur Rundung, keine Näherung.
   */
  function solidOf(faces) {
    const sw = new oc.BRepBuilderAPI_Sewing(1e-7, true, true, true, false);
    for (const f of faces) sw.Add(f);
    sw.Perform(new oc.Message_ProgressRange());
    const shells = parts(sw.SewedShape(), "TopAbs_SHELL");
    if (shells.length !== 1) throw new Error(`Körper: ${shells.length} Schalen nach dem Nähen`);
    let solid = new oc.BRepBuilderAPI_MakeSolid(oc.TopoDS.Shell(shells[0])).Solid();
    if (volumeOf(solid) < 0) solid = oc.TopoDS.Solid(solid.Reversed());
    return solid;
  }

  return { profileFit, tensorSurface, tensorInterp, fitPatches, fitParam, ruledFace, rayHitsMany, rayHits, faceOfSurface, fourQuarters, capOf, isoEdgeU, solidOf };
}
