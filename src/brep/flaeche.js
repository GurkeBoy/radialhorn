/**
 * Flächen aus der Formel (STEP-Export „Formel statt Netz“; erprobt in validation/prototyp/flaeche.mjs): Bausteine für Bauformen, deren Wand
 * keine Dreh- oder Auszugsfläche ist (oval, rechteckig).
 *
 * - Bis 2026-12-16 auch exakte Tensorflächen (rationaler Querschnitt, Hermite-Profile längs, profileFit/tensorSurface) für die Innenwand
 *   oval/rechteckig – entfernt: an ihnen scheiterte der Schnitt mit Bohrzylindern (entscheidungen.md); die Innenwand wird jetzt angepasst.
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

const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function createSurfaces(kit) {
  const { oc, parts, volumeOf } = kit;
  const P3 = ([x, y, z]) => new oc.gp_Pnt(x, y, z);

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
   * eps: Grenze, eine für alle oder je Abschnitt m eine (Liste). Ergebnis: surfaces[k][m], maxDev, gitter.
   * shapeOnly[m]: im Abschnitt m zählt nur der Abstand senkrecht zur Fläche, nicht die Lage der Punkte in ihr. Für Rippen auf der Rundung über
   * einem Knick des Deckels: gekippt laufen ihre Richtungen dort zusammen, die Punkte der glatten Oberseite springen in ihrem Abstand –
   * bei gleichen Parametern geprüft, gab das 45 statt 5 Stützstellen quer und eine wellige Fläche (gemessen 2026-12-25).
   */
  function fitPatches(Fs, wss, vss, eps = EPS_FORM, shapeOnly = []) {
    wss = wss.map(ws => [...ws]); vss = vss.map(vs => [...vs]);
    const epsOf = m => Array.isArray(eps) ? eps[m] : eps;
    // Fehler je Zelle in Vielfachen der Grenze ihres Abschnitts
    const refine = (xs, d) => xs.flatMap((x, i) => i && d[i - 1] > 1 ? [(xs[i - 1] + x) / 2, x] : [x]);
    let worstAt = null;
    for (let it = 0; it < 20; it++) {
      const surfs = Fs.map((row, k) => row.map((F, m) => tensorInterp(F, wss[m], vss[k])));
      const dws = wss.map(ws => new Array(ws.length - 1).fill(0)), dvs = vss.map(vs => new Array(vs.length - 1).fill(0));
      let maxDev = 0, over = false;
      worstAt = null;
      const note = (d, k, m, w, v) => { if (!worstAt || d > worstAt.d) worstAt = { d, k, m, w, v, P: Fs[k][m](w, v) }; };
      surfs.forEach((row, k) => row.forEach((S, m) => {
        const F = Fs[k][m], ws = wss[m], vs = vss[k], dw = dws[m], dv = dvs[k], lim = epsOf(m);
        const err = (w, v) => {
          const p = S.Value(w, v), q = F(w, v), e = [p.X() - q[0], p.Y() - q[1], p.Z() - q[2]], l = Math.hypot(...e);
          if (!shapeOnly[m] || l <= lim) return l;
          const D = (a, b) => a.map((x, i) => x - b[i]), h = 1e-4, n = cross3(D(F(Math.min(1, w + h), v), F(Math.max(0, w - h), v)), D(F(w, Math.min(1, v + h)), F(w, Math.max(0, v - h)))), ln = Math.hypot(...n);
          return ln > 0 ? Math.abs(e[0] * n[0] + e[1] * n[1] + e[2] * n[2]) / ln : l;
        };
        for (let i = 0; i + 1 < ws.length; i++) for (let j = 0; j + 1 < vs.length; j++) {
          const wm = (ws[i] + ws[i + 1]) / 2, vm = (vs[j] + vs[j + 1]) / 2, ew = err(wm, vs[j]), ev = err(ws[i], vm);
          dw[i] = Math.max(dw[i], ew / lim); dv[j] = Math.max(dv[j], ev / lim); over ||= ew > lim || ev > lim; maxDev = Math.max(maxDev, ew, ev); note(ew, k, m, wm, vs[j]); note(ev, k, m, ws[i], vm);
          if (ew <= lim && ev <= lim) { const ec = err(wm, vm); maxDev = Math.max(maxDev, ec); if (ec > lim) { over = true; dw[i] = Math.max(dw[i], ec / lim); dv[j] = Math.max(dv[j], ec / lim); } }
        }
      }));
      if (!over) return { surfaces: surfs, maxDev, gitter: { w: wss.map(ws => ws.length), v: vss.map(vs => vs.length) } };
      for (const row of surfs) for (const S of row) S.delete();
      wss = wss.map((ws, m) => refine(ws, dws[m])); vss = vss.map((vs, k) => refine(vs, dvs[k]));
    }
    const wa = worstAt;   // wo der Fehler blieb (Stück k, Abschnitt m, Parameter, Punkt): ein Knick der Formel zeigt sich so
    throw new Error(`Fläche: Genauigkeit ${wa ? epsOf(wa.m) : eps} mm nach 20 Verfeinerungen nicht erreicht` + (wa ? ` (${wa.d.toExponential(2)} bei Stück ${wa.k}, Abschnitt ${wa.m}, w ${wa.w.toFixed(6)}, v ${wa.v.toFixed(6)}, Punkt ${wa.P.map(c => c.toFixed(3)).join(", ")})` : ""));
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
   * den Abstand ihrer Mitte zur Strecke des Strahls (1·10⁻⁶ mm ist Rundung).
   */
  /**
   * Kreuzen sich zwei Strecken so, dass eine die andere teilt (nicht parallel, kürzester Abstand < 1·10⁻⁶ mm, der Punkt auf beiden und im
   * Inneren mindestens einer)? Fächer aus einem gemeinsamen Anfangspunkt (Morph-, Kantenprüfung) teilen einander nicht; Parallele nicht.
   */
  function crosses(a, b) {
    const n = [a.d[1] * b.d[2] - a.d[2] * b.d[1], a.d[2] * b.d[0] - a.d[0] * b.d[2], a.d[0] * b.d[1] - a.d[1] * b.d[0]], nn = Math.hypot(...n);
    if (nn < 1e-12) return false;
    const w = [0, 1, 2].map(k => b.A[k] - a.A[k]), dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    if (Math.abs(dot(w, n)) / nn > 1e-6) return false;
    // Parameter des Schnittpunkts auf beiden Geraden (in der gemeinsamen Ebene)
    const c = dot(a.d, b.d), wa = dot(w, a.d), wb = dot(w, b.d), den = 1 - c * c, sa = (wa - c * wb) / den, sb = (c * wa - wb) / den;
    const on = (t, l) => t > -1e-9 * l && t < l * (1 + 1e-9), inner = (t, l) => t > 1e-9 * l && t < l * (1 - 1e-9);
    return on(sa, a.len) && on(sb, b.len) && (inner(sa, a.len) || inner(sb, b.len));
  }
  function rayHitsMany(body, all) {
    // gleiche Strahlen (Symmetrieebenen: zwei Viertel liefern dieselbe Gerade) nur einmal schneiden
    const key = ([A, B]) => [...A, ...B].map(x => Math.round(x * 1e9) + 0).join(","), index = new Map(), rays = [];
    const of = all.map(r => { const k = key(r); if (!index.has(k)) { index.set(k, rays.length); rays.push(r); } return index.get(k); });
    const hits = rayHitsDistinct(body, rays);
    return of.map(i => hits[i]);
  }
  function rayHitsDistinct(body, rays) {
    const lines = rays.map(([A, B]) => { const len = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]); return { A, d: [0, 1, 2].map(k => (B[k] - A[k]) / len), len }; });
    // Strahlen dürfen sich nicht kreuzen: im Boolean teilen sie einander, die Stücke landen beim falschen Strahl (gemessen 2026-12-16,
    // Lamellenprüfung: senkrechter und Querstrahl durch denselben Punkt der Mittellinie – alle Strahlen „trafen 0 Stücke“)
    lines.forEach((a, i) => { for (let j = i + 1; j < lines.length; j++) if (crosses(a, lines[j])) throw new Error(`Strahlprüfung: Strahlen ${i} und ${j} kreuzen sich`); });
    const builder = new oc.TopoDS_Builder(), comp = new oc.TopoDS_Compound();
    builder.MakeCompound(comp);
    for (const [A, B] of rays) builder.Add(comp, new oc.BRepBuilderAPI_MakeEdge(P3(A), P3(B)).Edge());
    const op = new oc.BRepAlgoAPI_Common(comp, body, new oc.Message_ProgressRange());
    const out = rays.map(() => []);
    for (const x of parts(op.Shape(), "TopAbs_EDGE")) {
      const ad = new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(x)), ends = [ad.FirstParameter(), ad.LastParameter()].map(u => xyz(ad.Value(u)));
      const mid = [0, 1, 2].map(k => (ends[0][k] + ends[1][k]) / 2);
      // Abstand der Mitte zur Strecke (nicht zur Geraden: Strahlen auf derselben Geraden, z. B. zu gegenüberliegenden Rippen, bekämen sonst je
      // nach Rundung die Stücke des anderen – gemessen 2026-12-16, Stützrippen unter 45° und 225°)
      const off = l => { const v = [0, 1, 2].map(k => mid[k] - l.A[k]), s = Math.max(0, Math.min(l.len, v[0] * l.d[0] + v[1] * l.d[1] + v[2] * l.d[2])); return Math.hypot(v[0] - s * l.d[0], v[1] - s * l.d[1], v[2] - s * l.d[2]); };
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
    // eine offene Schale gibt trotzdem einen „Körper“, den jedes Vereinen still verliert (gemessen 2026-12-23): offene Kanten nennen
    const open = Array.from({ length: sw.NbFreeEdges() }, (_, i) => sw.FreeEdge(i + 1));
    if (open.length) {
      const place = e => { const c = new oc.BRepAdaptor_Curve(e), a = c.FirstParameter(), b = c.LastParameter(); return [a, (a + b) / 2, b].map(t => { const p = c.Value(t); return [p.X(), p.Y(), p.Z()].map(v => v.toFixed(2)).join(" "); }).join(" – "); };
      throw new Error(`Körper: ${open.length} offene Kanten nach dem Nähen (${open.slice(0, 4).map(place).join("; ")})`);
    }
    let solid = new oc.BRepBuilderAPI_MakeSolid(oc.TopoDS.Shell(shells[0])).Solid();
    if (volumeOf(solid) < 0) solid = oc.TopoDS.Solid(solid.Reversed());
    return solid;
  }

  return { interpAt, tensorInterp, fitPatches, fitParam, ruledFace, rayHitsMany, rayHits, faceOfSurface, fourQuarters, capOf, isoEdgeU, solidOf };
}
