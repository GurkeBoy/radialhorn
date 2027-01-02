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
/** So viele Stützstellen je Richtung höchstens beim Anpassen einer Fläche (gebraucht werden bis rund 150). */
const GRID_MAX = 1000;

/** Parameter v (0 … 1) des rationalen Viertelkreises → (cos ψ, sin ψ) des Punkts, den die Tensorfläche dort hat. */
export function quarterCs(v) {
  const n0 = (1 - v) ** 2, n1 = 2 * v * (1 - v) * QUARTER.w[1], n2 = v * v, den = n0 + n1 + n2;
  return [(n0 + n1) / den, (n1 + n2) / den];
}

/**
 * Zwischenobjekte von OpenCascade nach Gebrauch freigeben. Der wasm-Speicher einer Instanz wächst nur, höchstens bis 4 GB, und JavaScript räumt
 * dort nicht auf: fünf Seitenlängsrippen am runden Throat waren fertig gebaut und scheiterten beim Schreiben am vollen Speicher („table index is
 * out of bounds“, 2026-12-29). work(tmp) bekommt tmp(x) → x; alles so Gemerkte ist danach freigegeben, auch nach einem Fehler – das Ergebnis
 * also nie mit tmp anlegen. Ergebnisse, die OpenCascade als eigene Form oder gezählten Griff zurückgibt, bleiben gültig.
 */
export function freeing(work) {
  const own = [], tmp = x => (own.push(x), x);
  try { return work(tmp); } finally { for (const x of own.reverse()) x.delete(); }
}

const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Gleichmäßige Stützstellen 0 … 1 für eine Kante, die auf dem Mundzylinder liegen muss, so genau wie OpenCascade zwei Punkte gleichsetzt (1·10⁻⁷ mm): die
 * Interpolation einer Kurve mit gegebenen Endtangenten weicht um höchstens h⁴/384 · |vierte Ableitung| ab (h: Schritt), hier auf die Hälfte gelegt.
 */
export function finegrid(d4) {
  const n = Math.max(4, Math.ceil((d4 / (384 * 5e-8)) ** 0.25));
  return Array.from({ length: n + 1 }, (_, i) => i / n);
}
/** Dasselbe für einen Viertelkreis vom Radius r in der abgewickelten Mundfläche (Zylinder vom Radius arcR). */
export const mouthRoundGrid = (arcR, r) => finegrid((r ** 2 / arcR + r) * (Math.PI / 2) ** 4);

export function createSurfaces(kit) {
  const { oc, parts, volumeOf } = kit;
  const P3 = ([x, y, z]) => new oc.gp_Pnt(x, y, z);

  /**
   * B-Spline-Kurve durch Punkte zu vorgegebenen Parametern (Interpolation, keine Tangenten). Sind alle Punkte gleich (entartete Kante,
   * z. B. eine Rundung, die einen festen Punkt umläuft), alle Pole auf diesem Punkt, Knoten wie bei der Interpolation zu denselben
   * Parametern – so passt die Kurve zu ihren Nachbarn in einer Tensorfläche (GeomAPI_Interpolate wirft bei gleichen Punkten).
   * ends: Ableitungen am Anfang und Ende (sonst natürlich).
   */
  function interpAt(points, params, ends = null) {
    // gleich bis auf Rundung (1·10⁻⁹ mm): die Punkte kommen aus einer Rechnung, die denselben Punkt auf verschiedenen Wegen trifft
    const same = points.every(p => Math.hypot(p[0] - points[0][0], p[1] - points[0][1], p[2] - points[0][2]) <= 1e-9);
    if (same) {
      const c = interpAt(params.map(u => [u, 0, 0]), params), p0 = P3(points[0]);
      for (let k = 1; k <= c.NbPoles(); k++) c.SetPole(k, p0);
      p0.delete();
      return c;
    }
    return freeing(tmp => {
      const pts = tmp(new oc.NCollection_Array1_gp_Pnt(1, points.length)), par = tmp(new oc.NCollection_Array1_double(1, params.length));
      points.forEach((p, i) => { const q = P3(p); pts.SetValue(i + 1, q); q.delete(); });
      params.forEach((u, i) => par.SetValue(i + 1, u));
      const ip = tmp(new oc.GeomAPI_Interpolate(tmp(new oc.NCollection_HArray1_gp_Pnt(pts)), tmp(new oc.NCollection_HArray1_double(par)), false, 1e-12));
      if (ends) ip.Load(tmp(new oc.gp_Vec(...ends[0])), tmp(new oc.gp_Vec(...ends[1])), false);
      ip.Perform();
      if (!ip.IsDone()) throw new Error("Interpolation gescheitert");
      return ip.Curve();
    });
  }
  const xyz = p => [p.X(), p.Y(), p.Z()];
  /** Koordinaten eines Punkts, den OpenCascade eigens dafür zurückgibt (Value, Pole): lesen und freigeben. */
  const read = p => { const q = xyz(p); p.delete(); return q; };
  const put = (P, i, j, p) => { P.SetValue(i, j, p); p.delete(); };

  /**
   * Tensor-Interpolation mit vorgegebenen Parametern: S(us[i], vs[j]) = F(us[i], vs[j]). Erst jede Spalte (fester v) über u, dann die Pole
   * gleichen Index über v. Die Fläche behält die Parameter der Formel (u, v): Flächen aus derselben Parametrisierung (Innenwand und ihr
   * Versatz) passen Punkt für Punkt zusammen, eine Regelfläche zwischen ihren Rändern verbindet zugehörige Punkte.
   * F.dv0, F.dv1 (u → Vektor): Ableitung nach v bei v = 0 und 1. Sie gilt dann genau, über u wie die Punkte interpoliert: zwei Flächen mit
   * zueinander passender Ableitung am gemeinsamen Rand lassen sich zu einer verbinden (joinV). F.du0, F.du1 (v → Vektor) ebenso nach u (joinU);
   * mit beiden dazu F.duv [[v = 0: u = 0, u = 1], [v = 1: u = 0, u = 1]], die Ableitungen von dv0 und dv1 nach u.
   */
  function tensorInterp(F, us, vs) {
    if (F.vb) return bentV(F, us, vs);
    const cols = vs.map(v => interpAt(us.map(u => F(u, v)), us, F.du0 ? [F.du0(v), F.du1(v)] : null));
    const ends = F.dv0 ? [F.dv0, F.dv1].map((D, i) => interpAt(us.map(u => D(u)), us, F.duv?.[i] ?? null)) : [];
    const c0 = cols[0], nu = c0.NbPoles();
    const rows = Array.from({ length: nu }, (_, k) => interpAt(cols.map(c => read(c.Pole(k + 1))), vs, F.dv0 ? ends.map(c => read(c.Pole(k + 1))) : null));
    const r0 = rows[0], nv = r0.NbPoles();
    const surf = freeing(tmp => {
      const P = tmp(new oc.NCollection_Array2_gp_Pnt(1, nu, 1, nv));
      rows.forEach((r, k) => { for (let l = 0; l < nv; l++) put(P, k + 1, l + 1, r.Pole(l + 1)); });
      const arr = (n, get, T) => { const a = tmp(new T(1, n)); for (let i = 0; i < n; i++) a.SetValue(i + 1, get(i + 1)); return a; };
      return new oc.Geom_BSplineSurface(P,
        arr(c0.NbKnots(), i => c0.Knot(i), oc.NCollection_Array1_double), arr(r0.NbKnots(), i => r0.Knot(i), oc.NCollection_Array1_double),
        arr(c0.NbKnots(), i => c0.Multiplicity(i), oc.NCollection_Array1_int), arr(r0.NbKnots(), i => r0.Multiplicity(i), oc.NCollection_Array1_int),
        c0.Degree(), r0.Degree(), false, false);
    });
    for (const c of [...cols, ...rows, ...ends]) c.delete();   // Speicher von wasm: Zwischenkurven freigeben
    return surf;
  }

  /** Ableitung von G nach v bei v = 0 bzw. 1 (at1), einseitig in vierter Ordnung. */
  const D5 = [25 / 12, -4, 3, -4 / 3, 1 / 4], DV = 1e-3;
  const diff = (G, at1) => w => { const Q = D5.map((_, k) => G(w, at1 ? 1 - k * DV : k * DV)); return [0, 1, 2].map(j => (at1 ? 1 : -1) * D5.reduce((a, x, k) => a + x * Q[k][j], 0) / DV); };
  /** F mit ihren Ableitungen an den Rändern v = 0 und 1: ohne sie biegt sich die Interpolation dort zur Geraden, das kostet Genauigkeit. */
  const clamped = F => Object.assign((w, v) => F(w, v), { dv0: diff(F, false), dv1: diff(F, true) });

  /**
   * F.vb: dort springt die Krümmung quer (Stoß zweier tangentialer Flächen, z. B. Mundbogen und Stirn). Beide Seiten für sich interpoliert, mit
   * derselben Ableitung am Stoß, als eine Fläche (joinV): das Gitter muss den Sprung nicht auflösen. vb liegt im Gitter.
   */
  function bentV(F, us, vs) {
    const c = F.vb, lo = (w, v) => F(w, c * v), hi = (w, v) => F(w, c + (1 - c) * v);
    const mid = diff(hi, false);
    lo.dv0 = diff(lo, false); lo.dv1 = w => mid(w).map(x => x * c / (1 - c)); hi.dv0 = mid; hi.dv1 = diff(hi, true);
    // mindestens vier Stellen je Seite: darunter wählt die Interpolation einen kleineren Grad
    const fill = xs => { while (xs.length < 4) xs = xs.flatMap((x, i) => i ? [(xs[i - 1] + x) / 2, x] : [x]); return xs; };
    const A = tensorInterp(lo, us, fill(vs.filter(v => v <= c).map(v => v / c))), B = tensorInterp(hi, us, fill(vs.filter(v => v >= c).map(v => (v - c) / (1 - c))));
    const J = joinV(A, B, c / (1 - c)), n = J.NbVKnots();
    A.delete(); B.delete();
    freeing(tmp => { const K = tmp(new oc.NCollection_Array1_double(1, n)); for (let i = 1; i <= n; i++) K.SetValue(i, i === n ? 1 : J.VKnot(i) * (1 - c)); J.SetVKnots(K); });
    return J;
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
    const W = m => `w${m}`, V = k => `v${k}`, n = wss.length;
    const list = Fs.flatMap((row, k) => row.map((F, m) => ({ F, w: W(m), v: V(k), eps: Array.isArray(eps) ? eps[m] : eps, shapeOnly: shapeOnly[m], name: `Stück ${k}, Abschnitt ${m}` })));
    const { surfaces, maxDev, grids } = fitNet(list, Object.fromEntries([...wss.map((ws, m) => [W(m), ws]), ...vss.map((vs, k) => [V(k), vs])]));
    const out = vss.map((_, k) => grids[V(k)]);
    return { surfaces: Fs.map((_, k) => surfaces.slice(k * n, (k + 1) * n)), maxDev, gitter: { w: wss.map((_, m) => grids[W(m)].length), v: out.map(vs => vs.length) }, vss: out };
  }

  /**
   * Netz aus Flächen, das nicht als Stücke × Abschnitte aufgeht (fitPatches ist der regelmäßige Fall): jede Fläche { F, w, v } nennt ihre beiden Gitter
   * beim Namen (start: Name → Stellen). Flächen, die sich an einem Rand treffen, nennen dort dasselbe Gitter und haben so dieselbe Randkurve, auch wenn
   * der Rand bei der einen längs und bei der anderen quer läuft. Je Fläche dazu eps, shapeOnly und name (für die Meldung).
   */
  function fitNet(list, start) {
    let grids = Object.fromEntries(Object.entries(start).map(([k, xs]) => [k, [...xs]])), worstAt = null;
    // Fehler je Zelle in Vielfachen der Grenze ihrer Fläche
    const refine = (xs, d) => xs.flatMap((x, i) => i && d[i - 1] > 1 ? [(xs[i - 1] + x) / 2, x] : [x]), longest = () => Math.max(...Object.values(grids).map(xs => xs.length));
    for (let it = 0; it < 20; it++) {
      const surfaces = list.map(q => tensorInterp(q.F, grids[q.w], grids[q.v]));
      const devs = Object.fromEntries(Object.entries(grids).map(([k, xs]) => [k, new Array(xs.length - 1).fill(0)]));
      let maxDev = 0, over = false;
      worstAt = null;
      list.forEach((q, n) => {
        const { F, eps: lim = EPS_FORM } = q, S = surfaces[n], ws = grids[q.w], vs = grids[q.v], dw = devs[q.w], dv = devs[q.v];
        const note = (d, w, v) => { if (!worstAt || d > worstAt.d) worstAt = { d, lim, name: q.name, w, v, P: F(w, v) }; };
        const err = (w, v) => {
          const p = read(S.Value(w, v)), f = F(w, v), e = p.map((x, i) => x - f[i]), l = Math.hypot(...e);
          if (!q.shapeOnly || l <= lim) return l;
          const D = (a, b) => a.map((x, i) => x - b[i]), h = 1e-4, n = cross3(D(F(Math.min(1, w + h), v), F(Math.max(0, w - h), v)), D(F(w, Math.min(1, v + h)), F(w, Math.max(0, v - h)))), ln = Math.hypot(...n);
          return ln > 0 ? Math.abs(e[0] * n[0] + e[1] * n[1] + e[2] * n[2]) / ln : l;
        };
        for (let i = 0; i + 1 < ws.length; i++) for (let j = 0; j + 1 < vs.length; j++) {
          const wm = (ws[i] + ws[i + 1]) / 2, vm = (vs[j] + vs[j + 1]) / 2, ew = err(wm, vs[j]), ev = err(ws[i], vm);
          dw[i] = Math.max(dw[i], ew / lim); dv[j] = Math.max(dv[j], ev / lim); over ||= ew > lim || ev > lim; maxDev = Math.max(maxDev, ew, ev); note(ew, wm, vs[j]); note(ev, ws[i], vm);
          if (ew <= lim && ev <= lim) { const ec = err(wm, vm); maxDev = Math.max(maxDev, ec); if (ec > lim) { over = true; dw[i] = Math.max(dw[i], ec / lim); dv[j] = Math.max(dv[j], ec / lim); } }
        }
      });
      if (!over) return { surfaces, maxDev, grids };
      for (const S of surfaces) S.delete();
      grids = Object.fromEntries(Object.entries(grids).map(([k, xs]) => [k, refine(xs, devs[k])]));
      // Rauscht oder knickt die Formel, wächst das Gitter mit jedem Schritt, ohne genauer zu werden: melden statt Stunden zu rechnen (2026-12-29)
      if (longest() > GRID_MAX) break;
    }
    const { d, lim, name, w, v, P } = worstAt;   // wo der Fehler blieb (Fläche, Parameter, Punkt): ein Knick der Formel zeigt sich so
    throw new Error(`Fläche: Genauigkeit ${lim} mm nicht erreicht, Gitter ${longest()} (${d.toExponential(2)} bei ${name}, w ${w.toFixed(6)}, v ${v.toFixed(6)}, Punkt ${P.map(c => c.toFixed(3)).join(", ")})`);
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
  /**
   * Unter- und Oberseite des Materials an der Stelle (x, z) zwischen den Höhen lo und hi, ohne Schnitt Gerade × Fläche: Körper mit einem
   * Quader von 0,1 × 0,1 mm Grundriss geschnitten, aus Volumen (Dicke) und Schwerpunkt (Mitte). Für ebene Seiten, auch geneigte, exakt;
   * Krümmung κ verschiebt um κ · 0,05² / 6. Nichts darin: null.
   */
  function bandAt(body, x, z, lo, hi) {
    const q = 0.05, op = new oc.BRepAlgoAPI_Common(new oc.BRepPrimAPI_MakeBox(P3([x - q, lo, z - q]), P3([x + q, hi, z + q])).Shape(), body, new oc.Message_ProgressRange());
    const p = new oc.GProp_GProps();
    oc.BRepGProp.VolumeProperties(op.Shape(), p, 1e-7, false, false);
    const thick = p.Mass() / (4 * q * q), mid = p.CentreOfMass().Y();
    op.delete();
    return thick > 0 ? [mid - thick / 2, mid + thick / 2] : null;
  }

  /** Fläche mit natürlichen Grenzen (Parameterbereich). */
  const faceOfSurface = surf => new oc.BRepBuilderAPI_MakeFace(surf, 1e-9).Face();

  const mirrorT = (nx, ny) => { const t = new oc.gp_Trsf(); t.SetMirror(new oc.gp_Ax2(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(nx, ny, 0))); return t; };
  /** Viertel (x ≥ 0, y ≥ 0) auf alle vier Viertel spiegeln: an x = 0, an y = 0, an beiden. */
  function fourQuarters(shape) {
    const ap = (s, t) => new oc.BRepBuilderAPI_Transform(s, t, true, false).Shape();
    return [shape, ap(shape, mirrorT(1, 0)), ap(ap(shape, mirrorT(1, 0)), mirrorT(0, 1)), ap(shape, mirrorT(0, 1))];
  }

  /**
   * Stück der Fläche surf (Bereich [u0, u1, v0, v1]) zwischen Randkanten in beliebiger Reihenfolge. Angepasste Kanten liegen bis EPS_FORM neben ihr: sie
   * bekommen hier ihre Kurve auf der Fläche und diesen Abstand als Toleranz.
   */
  function boundedBy(surf, range, edges) {
    const list = new oc.NCollection_List_TopoDS_Shape(), w = new oc.BRepBuilderAPI_MakeWire();
    for (const e of edges) list.Append(e);
    w.Add(list);
    if (!w.IsDone()) throw new Error("Fläche: Rand nicht geschlossen");
    const fix = new oc.ShapeFix_Wire(w.Wire(), new oc.BRepBuilderAPI_MakeFace(surf, ...range, 1e-9).Face(), 1e-7);
    fix.FixEdgeCurves();
    const face = new oc.BRepBuilderAPI_MakeFace(surf, fix.Wire(), true).Face();
    if (!new oc.BRepCheck_Analyzer(face, true, false).IsValid()) throw new Error("Fläche: Rand ungültig");
    return face;
  }

  /** Stück des Zylinders über dem Mundbogen (Radius R um die Fokusachse) zwischen Randkanten. Seine Naht liegt hinten: vorn läuft der Rand über die Mittelebene. */
  const onMouth = (zF, R, edges) => boundedBy(new oc.Geom_CylindricalSurface(new oc.gp_Ax3(new oc.gp_Pnt(0, 0, zF), new oc.gp_Dir(0, 1, 0), new oc.gp_Dir(0, 0, -1)), R), [Math.PI / 2, 3 * Math.PI / 2, -10000, 10000], edges);

  /** Ebene Deckelfläche aus Randkanten (beliebige Reihenfolge). */
  function capOf(edges) {
    const list = new oc.NCollection_List_TopoDS_Shape();
    for (const e of edges) list.Append(e);
    const w = new oc.BRepBuilderAPI_MakeWire(); w.Add(list);
    if (!w.IsDone()) throw new Error("Deckel: Rand nicht geschlossen");
    return new oc.BRepBuilderAPI_MakeFace(w.Wire(), true).Face();
  }

  /** In v gerade Fläche, genau verlängert bzw. verkürzt: neue Ränder bei v = a und v = b (über 0 … 1 hinaus erlaubt). */
  function extendRuled(surf, a, b) {
    // die Interpolation speichert die Gerade mit mehr als zwei Polen: nachsehen, dass die Fläche in v gerade und gleichmäßig läuft
    const us = [0, 0.13, 0.37, 0.5, 0.71, 1].map(x => surf.UKnot(1) + (surf.UKnot(surf.NbUKnots()) - surf.UKnot(1)) * x);
    for (const u of us) { const [p, q] = [0, 1].map(v => xyz(surf.Value(u, v))); for (const v of [0.2, 0.5, 0.7]) if (Math.hypot(...xyz(surf.Value(u, v)).map((x, i) => x - p[i] - (q[i] - p[i]) * v)) > 1e-9) throw new Error("Seitenfläche ist quer nicht gerade"); }
    const last = surf.NbVPoles(), n = surf.NbUPoles(), k = surf.NbUKnots(), P = new oc.NCollection_Array2_gp_Pnt(1, n, 1, 2), K = new oc.NCollection_Array1_double(1, k), M = new oc.NCollection_Array1_int(1, k), V = new oc.NCollection_Array1_double(1, 2), W = new oc.NCollection_Array1_int(1, 2);
    for (let i = 1; i <= n; i++) { const p = xyz(surf.Pole(i, 1)), q = xyz(surf.Pole(i, last)); [a, b].forEach((v, j) => P.SetValue(i, j + 1, new oc.gp_Pnt(...p.map((x, l) => x + (q[l] - x) * v)))); }
    for (let i = 1; i <= k; i++) { K.SetValue(i, surf.UKnot(i)); M.SetValue(i, surf.UMultiplicity(i)); }
    [0, 1].forEach(i => { V.SetValue(i + 1, i); W.SetValue(i + 1, 2); });
    return new oc.Geom_BSplineSurface(P, K, V, M, W, surf.UDegree(), 1, false, false);
  }

  /**
   * Zwei Flächen A (v 0 … 1) und B, die sich in A(v = 1) = B(v = 0) mit ∂A/∂v = c·∂B/∂v berühren (gleiche Knoten in u), als eine Fläche ohne
   * Naht: v von A auf 0 … c, von B auf c … c + 1. Dort stetige Ableitung (Knoten doppelt bei Grad 3), nur die Krümmung darf springen.
   * Geprüft wird, dass die Ableitungen passen (1·10⁻⁹ mm an den Polen) – verschoben wird nichts.
   */
  function joinV(A, B, c) {
    const nu = A.NbUPoles(), a = A.NbVPoles(), b = B.NbVPoles(), ku = A.NbUKnots(), ka = A.NbVKnots(), kb = B.NbVKnots(), deg = A.VDegree();
    if (B.NbUPoles() !== nu || deg !== 3 || B.VDegree() !== 3 || A.UDegree() !== B.UDegree()) throw new Error("Flächen verbinden: verschiedene Gliederung");
    return freeing(tmp => {
      const P = tmp(new oc.NCollection_Array2_gp_Pnt(1, nu, 1, a + b - 2)), la = c * (A.VKnot(ka) - A.VKnot(ka - 1)), lb = B.VKnot(2) - B.VKnot(1);
      for (let i = 1; i <= nu; i++) {
        const p = read(A.Pole(i, a - 1)), m = read(A.Pole(i, a)), q = read(B.Pole(i, 2)), off = Math.hypot(...m.map((x, k) => (p[k] * lb + q[k] * la) / (la + lb) - x));
        if (off > 1e-9) throw new Error(`Flächen verbinden: Ableitungen passen nicht (${off.toExponential(1)} mm)`);
        for (let j = 1; j < a; j++) put(P, i, j, A.Pole(i, j));
        for (let j = 2; j <= b; j++) put(P, i, a + j - 2, B.Pole(i, j));
      }
      const U = tmp(new oc.NCollection_Array1_double(1, ku)), MU = tmp(new oc.NCollection_Array1_int(1, ku)), V = tmp(new oc.NCollection_Array1_double(1, ka + kb - 1)), MV = tmp(new oc.NCollection_Array1_int(1, ka + kb - 1));
      for (let i = 1; i <= ku; i++) { U.SetValue(i, A.UKnot(i)); MU.SetValue(i, A.UMultiplicity(i)); }
      for (let i = 1; i < ka; i++) { V.SetValue(i, c * A.VKnot(i)); MV.SetValue(i, A.VMultiplicity(i)); }
      V.SetValue(ka, c); MV.SetValue(ka, 2);
      for (let i = 2; i <= kb; i++) { V.SetValue(ka + i - 1, c + B.VKnot(i)); MV.SetValue(ka + i - 1, B.VMultiplicity(i)); }
      return new oc.Geom_BSplineSurface(P, U, V, MU, MV, A.UDegree(), 3, false, false);
    });
  }

  /**
   * Flächen hintereinander in u (gleiche Knoten in v), die sich ohne Knick berühren, als eine Fläche: Stück i läuft über die Länge Ls[i]. Wie
   * joinV: stetige Ableitung am Stoß (∂/∂u durch Länge gleich), geprüft, nicht verschoben.
   */
  function joinU(surfs, Ls) {
    if (surfs.length === 1) return surfs[0];
    const nv = surfs[0].NbVPoles(), kv = surfs[0].NbVKnots(), nk = surfs.reduce((a, S) => a + S.NbUKnots() - 1, 1), np = surfs.reduce((a, S) => a + S.NbUPoles() - 2, 2);
    return freeing(tmp => {
      const P = tmp(new oc.NCollection_Array2_gp_Pnt(1, np, 1, nv)), U = tmp(new oc.NCollection_Array1_double(1, nk)), MU = tmp(new oc.NCollection_Array1_int(1, nk)), V = tmp(new oc.NCollection_Array1_double(1, kv)), MV = tmp(new oc.NCollection_Array1_int(1, kv));
      let row = 1, knot = 1, from = 0;
      surfs.forEach((S, i) => {
        const n = S.NbUPoles(), k = S.NbUKnots(), first = i === 0, last = i === surfs.length - 1;
        if (S.NbVPoles() !== nv || S.UDegree() !== 3) throw new Error("Flächen verbinden: verschiedene Gliederung");
        if (!last) for (let j = 1; j <= nv; j++) {
          const N = surfs[i + 1], la = Ls[i] * (S.UKnot(k) - S.UKnot(k - 1)), lb = Ls[i + 1] * (N.UKnot(2) - N.UKnot(1));
          const p = read(S.Pole(n - 1, j)), m = read(S.Pole(n, j)), q = read(N.Pole(2, j)), off = Math.hypot(...m.map((x, c) => (p[c] * lb + q[c] * la) / (la + lb) - x));
          if (off > 1e-8) throw new Error(`Flächen verbinden: Ableitungen längs passen nicht (${off.toExponential(1)} mm)`);
        }
        // der Pol am Stoß entfällt (er liegt auf der Strecke zwischen seinen Nachbarn: Knoten doppelt)
        for (let r = first ? 1 : 2; r <= (last ? n : n - 1); r++, row++) for (let j = 1; j <= nv; j++) put(P, row, j, S.Pole(r, j));
        for (let r = first ? 1 : 2; r <= k; r++, knot++) { U.SetValue(knot, from + Ls[i] * S.UKnot(r)); MU.SetValue(knot, r === k && !last ? 2 : S.UMultiplicity(r)); }
        from += Ls[i];
    });
    for (let i = 1; i <= kv; i++) { V.SetValue(i, surfs[0].VKnot(i)); MV.SetValue(i, surfs[0].VMultiplicity(i)); }
    return new oc.Geom_BSplineSurface(P, U, V, MU, MV, 3, surfs[0].VDegree(), false, false);
    });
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
    // eine offene Schale gibt trotzdem einen „Körper“, den jedes Vereinen still verliert (gemessen 2026-12-23): offene Kanten nennen
    const open = Array.from({ length: sw.NbFreeEdges() }, (_, i) => sw.FreeEdge(i + 1));
    const place = e => { const c = new oc.BRepAdaptor_Curve(e), a = c.FirstParameter(), b = c.LastParameter(); return [a, (a + b) / 2, b].map(t => { const p = c.Value(t); return [p.X(), p.Y(), p.Z()].map(v => v.toFixed(2)).join(" "); }).join(" – "); };
    const where = open.length ? `${open.length} offene Kanten nach dem Nähen (${open.slice(0, 8).map(place).join("; ")})` : "";
    if (shells.length !== 1) throw new Error(`Körper: ${shells.length} Schalen nach dem Nähen${where && `, ${where}`}`);
    if (open.length) throw new Error(`Körper: ${where}`);
    let solid = new oc.BRepBuilderAPI_MakeSolid(oc.TopoDS.Shell(shells[0])).Solid();
    if (volumeOf(solid) < 0) solid = oc.TopoDS.Solid(solid.Reversed());
    return solid;
  }

  return { interpAt, tensorInterp, fitPatches, fitNet, fitParam, clamped, ruledFace, rayHitsMany, rayHits, bandAt, faceOfSurface, fourQuarters, onMouth, capOf, isoEdgeU, extendRuled, joinV, joinU, solidOf };
}
