/**
 * Prototyp „Formel statt Netz“ (Review 2026-12) – Kern für alle Bauformen: OpenCascade, Kurven, Booleans, Auswertung, STEP mit Prüfung
 * der geschriebenen Datei, Formelkurven und ihre Anpassung (fitForm), Versatz aus der Formel (offsetSmooth/offsetStrip), Strahlen.
 * Nichts hier weiß, welche Bauform gebaut wird. Kein Teil der App; ändert nichts in src/.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import initOC from "replicad-opencascadejs";

export const OUT = new URL("./out/", import.meta.url);
mkdirSync(OUT, { recursive: true });

export const oc = await initOC();
/** Laufzeit je Posten (ms), nur zur Messung: ZEIT[name] += Dauer von fn(). */
export const ZEIT = {};
export const timed = (name, fn) => { const t = performance.now(); try { return fn(); } finally { ZEIT[name] = (ZEIT[name] ?? 0) + performance.now() - t; } };
export const P = new oc.Message_ProgressRange();
export const pnt = (x, z, y = 0) => new oc.gp_Pnt(x, y, z);     // Meridian: x radial, z Hornachse (Ebene y = 0)

// ── Kurven ─────────────────────────────────────────────────────────────

export const segment = ([x1, z1], [x2, z2]) => new oc.BRepBuilderAPI_MakeEdge(pnt(x1, z1), pnt(x2, z2)).Edge();

export function wireOf(edges) {
  const w = new oc.BRepBuilderAPI_MakeWire();
  for (const e of edges) w.Add(e);
  if (!w.IsDone()) throw new Error("Draht nicht geschlossen/verbunden");
  return w.Wire();
}
export const faceOf = edges => new oc.BRepBuilderAPI_MakeFace(wireOf(edges), true).Face();
export const polygon = pts => faceOf(pts.map((p, i) => segment(p, pts[(i + 1) % pts.length])));

export const cut = (a, b) => timed("Boolean", () => new oc.BRepAlgoAPI_Cut(a, b, P).Shape());
export const common = (a, b) => timed("Boolean", () => new oc.BRepAlgoAPI_Common(a, b, P).Shape());
export const fuse = (a, b) => timed("Boolean", () => new oc.BRepAlgoAPI_Fuse(a, b, P).Shape());
/**
 * Gerade Kanten aus den eigenen Eckpunkten neu: eine Kante aus einem Boolean erbt die Gerade des Werkzeugs samt Ursprung (bei den
 * Halbebenen ±B weit weg, jenseits der Achse). MakeRevol setzt den Kegel an diesen Ursprung – liegt er hinter der Kegelspitze, liegt die
 * Fläche auf dem zweiten Ast (in STEP/NX ungültig). Gleiche Eckpunkte, gleiche Geometrie, nur der Ursprung der Geraden wandert an die Kante.
 */
function ownLines(shape) {
  const faces = parts(shape, "TopAbs_FACE");
  if (faces.length !== 1 || parts(faces[0], "TopAbs_WIRE").length !== 1) throw new Error(`Drehen: erwartet eine Fläche mit einem Umriss, nicht ${faces.length} Flächen`);
  const edges = parts(faces[0], "TopAbs_EDGE").map(es => {
    const e = oc.TopoDS.Edge(es);
    if (new oc.BRepAdaptor_Curve(e).GetType() !== "GeomAbs_Line") return e;
    const [v1, v2] = parts(e, "TopAbs_VERTEX").map(v => oc.TopoDS.Vertex(v));
    return new oc.BRepBuilderAPI_MakeEdge(v1, v2).Edge();
  });
  return faceOfAny(edges);
}
export const revolve = (shape, x = 0, y = 0) =>
  new oc.BRepPrimAPI_MakeRevol(ownLines(shape), new oc.gp_Ax1(new oc.gp_Pnt(x, y, 0), new oc.gp_Dir(0, 0, 1)), 2 * Math.PI, false).Shape();

// ── Auswertung ─────────────────────────────────────────────────────────

export function parts(shape, type) {
  const out = [], ex = new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum[type], oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; ex.More(); ex.Next()) out.push(ex.Current());
  return out;
}
export function volumeOf(shape) { return timed("Volumen", () => volumeOfRaw(shape)); }
function volumeOfRaw(shape) {
  const props = new oc.GProp_GProps();
  oc.BRepGProp.VolumeProperties(shape, props, Number(process.env.VOL_EPS ?? 1e-7), false, false);
  return props.Mass();
}
/**
 * Kantenlücken: je Kante und angrenzender Fläche größter Abstand der 3D-Kurve zur Kurve auf der Fläche (200 Stellen), gegen die
 * eingetragene Toleranz der Kante. BRepCheck_Analyzer prüft das nicht; NX und FreeCAD schon („Schnittlücken“, InvalidCurveOnSurface).
 * Ergebnis: Zahl der Paare über der Toleranz, größter Abstand, größtes Verhältnis Abstand/Toleranz.
 */
export function edgeGaps(shape) {
  const r = { paare: 0, ueberToleranz: 0, groessterAbstand: 0, groesstesVerhaeltnis: 0 };
  for (const fs_ of parts(shape, "TopAbs_FACE")) {
    const f = oc.TopoDS.Face(fs_);
    for (const es of parts(f, "TopAbs_EDGE")) {
      const e = oc.TopoDS.Edge(es);
      if (oc.BRep_Tool.Degenerated(e)) continue;
      const tol = oc.BRep_Tool.Tolerance(e), c3 = new oc.BRepAdaptor_Curve(e), cs = new oc.BRepAdaptor_Curve(e, f), u0 = c3.FirstParameter(), u1 = c3.LastParameter();
      let dev = 0;
      for (let k = 0; k <= 200; k++) { const u = u0 + (u1 - u0) * k / 200; dev = Math.max(dev, c3.Value(u).Distance(cs.Value(u))); }
      r.paare++; if (dev > tol) r.ueberToleranz++;
      r.groessterAbstand = Math.max(r.groessterAbstand, dev); r.groesstesVerhaeltnis = Math.max(r.groesstesVerhaeltnis, dev / tol);
    }
  }
  return r;
}
export function report(shape) {
  const types = {};
  for (const f of parts(shape, "TopAbs_FACE")) {
    const t = new oc.BRepAdaptor_Surface(oc.TopoDS.Face(f), true).GetType().replace("GeomAbs_", "");
    types[t] = (types[t] ?? 0) + 1;
  }
  return {
    valid: new oc.BRepCheck_Analyzer(shape, true, false).IsValid(),
    solids: parts(shape, "TopAbs_SOLID").length, volume: volumeOf(shape), faces: types,
  };
}
export function writeStep(shape, file) {
  const w = new oc.STEPControl_Writer();
  w.Transfer(shape, oc.STEPControl_StepModelType.STEPControl_AsIs, true, P);
  w.Write("/p1.step");
  const bytes = oc.FS.readFile("/p1.step");
  writeFileSync(new URL(file, OUT), bytes);
  const bad = stepConeCheck(new TextDecoder().decode(bytes));
  if (bad.length) throw new Error(`STEP ${file}: Kegelfläche auf dem zweiten Ast (Radius im eigenen System negativ): ${bad.join("; ")}`);
  return bytes.length;
}
/**
 * Prüft die geschriebene STEP-Datei, nicht den Körper in OpenCascade: CONICAL_SURFACE hat in STEP (wie in Parasolid/NX) nur einen Ast,
 * Radius r = R + v·sin α ≥ 0 mit v = (P − O)·Achse / cos α. OpenCascade rechnet mit negativem r einfach weiter (Punkt gegenüber), der
 * Körper wirkt dort geschlossen, NX baut die Fläche nicht. Geprüft an allen Eckpunkten der Kanten jeder Kegelfläche.
 */
export function stepConeCheck(text) {
  const ent = new Map();
  for (const m of text.replace(/\r?\n\s*/g, "").matchAll(/#(\d+)\s*=\s*([A-Z_0-9]+)\s*\(([^;]*)\);/g)) ent.set(m[1], [m[2], m[3]]);
  const refs = id => [...(ent.get(id)?.[1] ?? "").matchAll(/#(\d+)/g)].map(m => m[1]);
  const nums = id => (ent.get(id)[1].match(/\(([^()]*)\)\s*$/)?.[1] ?? "").split(",").map(Number);
  const vertsUnder = (id, seen = new Set(), out = []) => {
    if (seen.has(id)) return out; seen.add(id);
    const [typ] = ent.get(id) ?? [];
    if (typ === "VERTEX_POINT") out.push(nums(refs(id)[0]));
    else if (["FACE_BOUND", "FACE_OUTER_BOUND", "EDGE_LOOP", "ORIENTED_EDGE", "EDGE_CURVE"].includes(typ))
      for (const r of refs(id)) if (["FACE_BOUND", "FACE_OUTER_BOUND", "EDGE_LOOP", "ORIENTED_EDGE", "EDGE_CURVE", "VERTEX_POINT"].includes(ent.get(r)?.[0])) vertsUnder(r, seen, out);
    return out;
  };
  const bad = [];
  for (const [id, [typ, args]] of ent) {
    if (typ !== "ADVANCED_FACE") continue;
    const r = refs(id), surf = r[r.length - 1];
    if (ent.get(surf)?.[0] !== "CONICAL_SURFACE") continue;
    const [, cargs] = ent.get(surf), [R, a] = cargs.split(",").slice(-2).map(Number), [pl] = refs(surf), [o, ax] = refs(pl);
    const O = nums(o), Z = nums(ax), zl = Math.hypot(...Z);
    for (const p of refs(id).slice(0, -1).flatMap(b => vertsUnder(b))) {
      const v = ((p[0] - O[0]) * Z[0] + (p[1] - O[1]) * Z[1] + (p[2] - O[2]) * Z[2]) / zl / Math.cos(a), rad = R + v * Math.sin(a);
      if (rad < 0) { bad.push(`#${id} an [${p.map(x => x.toFixed(1))}] r = ${rad.toFixed(1)}`); break; }
    }
    void args;
  }
  return bad;
}
export function readStep(text) {
  oc.FS.writeFile("/alt.step", text);
  const r = new oc.STEPControl_Reader();
  r.ReadFile("/alt.step");
  r.TransferRoots(P);
  return r.OneShape();
}

// ── Bausteine aus der Konstruktion (gemeinsam für P1–P3) ─────────────

/** Fläche aus Kanten in beliebiger Reihenfolge und Richtung (ein geschlossener Umriss). */
export const faceOfAny = edges => {
  const list = new oc.NCollection_List_TopoDS_Shape();
  for (const e of edges) list.Append(e);
  const w = new oc.BRepBuilderAPI_MakeWire(); w.Add(list);
  if (!w.IsDone()) throw new Error("Umriss nicht geschlossen");
  return new oc.BRepBuilderAPI_MakeFace(w.Wire(), true).Face();
};
/** Kreisbogen-Kante als exakte rationale B-Spline (Grad 2): eine Drehfläche aus einem vollen Kreis, den die Drehachse schneidet, wäre ein sich selbst durchdringender Torus. */
export function arcSpline(edge) {
  const ad = new oc.BRepAdaptor_Curve(edge);
  const u0 = ad.FirstParameter(), u1 = ad.LastParameter(); // Bogen durch Anfang, Mitte, Ende (Lage der Kante eingerechnet)
  const trimmed = new oc.GC_MakeArcOfCircle(ad.Value(u0), ad.Value((u0 + u1) / 2), ad.Value(u1)).Value();
  return new oc.BRepBuilderAPI_MakeEdge(oc.GeomConvert.CurveToBSplineCurve(trimmed, "Convert_TgtThetaOver2")).Edge();
}

/** Genauigkeitsziel (Nutzer 2026-12-11): größte Abweichung jeder Kurve gegen ihre Formel, in mm. */
export const EPS_FORM = 1e-5;
/**
 * Kurve über ihren Tangentenwinkel, u ∈ [0, 1], Bogenlänge σ = L·u: Richtung [sin θ(σ), cos θ(σ)] (θ von der z-Achse zur ersten
 * Koordinate), Lage P = start + ∫ Richtung dσ durch Simpson-Integration wie in der App – von einer Tabelle mit 4096 Schritten aus und
 * einem Simpson-Schritt bis σ. theta und dtheta (= Krümmung) analytisch.
 */
export function angleForm(start, L, theta, dtheta) {
  const NT = 4096, ds = L / NT, tab = [[start[0], start[1]]];
  for (let k = 0; k < NT; k++) { const a = theta(k * ds), m = theta((k + 0.5) * ds), b = theta((k + 1) * ds), q = tab[k];
    tab.push([q[0] + ds / 6 * (Math.sin(a) + 4 * Math.sin(m) + Math.sin(b)), q[1] + ds / 6 * (Math.cos(a) + 4 * Math.cos(m) + Math.cos(b))]); }
  return {
    P: u => { const sg = Math.max(0, Math.min(L, L * u)), k = Math.min(NT - 1, Math.floor(sg / ds)), s0 = k * ds, h = sg - s0, a = theta(s0), m = theta(s0 + h / 2), b = theta(sg);
      return [tab[k][0] + h / 6 * (Math.sin(a) + 4 * Math.sin(m) + Math.sin(b)), tab[k][1] + h / 6 * (Math.cos(a) + 4 * Math.cos(m) + Math.cos(b))]; },
    D: u => { const t = theta(L * u); return [L * Math.sin(t), L * Math.cos(t)]; },
    D2: u => { const t = theta(L * u), w = dtheta(L * u) * L * L; return [w * Math.cos(t), -w * Math.sin(t)]; },
  };
}
/** B-Spline exakt durch die Punkte [x, z] mit der Tangente an jedem Punkt (Hermite). */
export function hermite(points, tangents) {
  const plain = new oc.NCollection_Array1_gp_Pnt(1, points.length);
  points.forEach(([u, z], i) => plain.SetValue(i + 1, pnt(u, z)));
  const ip = new oc.GeomAPI_Interpolate(new oc.NCollection_HArray1_gp_Pnt(plain), false, 1e-9);
  const tv = new oc.NCollection_Array1_gp_Vec(1, points.length), fl = new oc.NCollection_Array1_bool(1, points.length);
  tangents.forEach(([a, b], i) => { tv.SetValue(i + 1, new oc.gp_Vec(a, 0, b)); fl.SetValue(i + 1, true); });
  ip.Load(tv, new oc.NCollection_HArray1_bool(fl), true);
  ip.Perform();
  if (!ip.IsDone()) throw new Error("Interpolation gescheitert");
  return ip.Curve();
}
/**
 * Abstand eines Punkts zur Kurve: nächster von 2000 Stützpunkten, dann Newton auf (C(v) − Q)·C′(v) = 0 (exakter Fußpunkt, kein
 * Polygonfehler). Gibt eine Funktion Q → Abstand zurück.
 */
export function distTo(curve) {
  const v0 = curve.FirstParameter(), v1 = curve.LastParameter(), NS = 2000;
  const vs = Array.from({ length: NS + 1 }, (_, i) => v0 + (v1 - v0) * i / NS), cs = vs.map(v => { const q = curve.Value(v); return [q.X(), q.Z()]; });
  const p = new oc.gp_Pnt(), d1 = new oc.gp_Vec(), d2 = new oc.gp_Vec();
  return ([x, z]) => {
    let k = 0, best = Infinity;
    for (let i = 0; i <= NS; i++) { const dd = (cs[i][0] - x) ** 2 + (cs[i][1] - z) ** 2; if (dd < best) { best = dd; k = i; } }
    let v = vs[k];
    for (let it = 0; it < 30; it++) {
      curve.D2(v, p, d1, d2);
      const ex = p.X() - x, ez = p.Z() - z, g = ex * d1.X() + ez * d1.Z(), h = d1.X() ** 2 + d1.Z() ** 2 + ex * d2.X() + ez * d2.Z();
      const nv = Math.max(v0, Math.min(v1, v - g / h));
      if (Math.abs(nv - v) < 1e-15 * (v1 - v0)) { v = nv; break; }
      v = nv;
    }
    const q = curve.Value(v);
    return Math.min(Math.hypot(q.X() - x, q.Z() - z), Math.sqrt(best));
  };
}
/**
 * B-Spline zu einer Formel-Kurve auf [a, b], so wenige Stützpunkte wie nötig: Hermite-Interpolation durch P(u) mit der Tangente D(u),
 * Start mit 4 Abschnitten; jeder Abschnitt, in dem ein Prüfpunkt (8 je Abschnitt und 4000 gleichmäßig) weiter als eps von der Kurve
 * liegt, wird halbiert, bis keiner mehr darüber liegt. ends: { p0, p1, t0, t1 } ersetzen Endpunkte bzw. Endtangenten.
 * Ergebnis: Kante, größte Abweichung der Prüfpunkte (gemessen, ≤ eps), Zahl der Stützpunkte.
 */
export function fitForm(form, a, b, eps = EPS_FORM, ends = {}) {
  const dirAt = u => { const d = form.D(u), l = Math.hypot(d[0], d[1]); return [d[0] / l, d[1] / l]; };
  const dense = Array.from({ length: 4001 }, (_, j) => a + (b - a) * j / 4000);
  let knots = [0, 0.25, 0.5, 0.75, 1].map(f => a + (b - a) * f);
  for (let it = 0; it < 30; it++) {
    const n = knots.length - 1;
    const pts = knots.map((u, k) => k === 0 && ends.p0 ? ends.p0 : k === n && ends.p1 ? ends.p1 : form.P(u));
    const tans = knots.map((u, k) => k === 0 && ends.t0 ? ends.t0 : k === n && ends.t1 ? ends.t1 : dirAt(u));
    const curve = hermite(pts, tans), dist = distTo(curve);
    const dev = new Array(n).fill(0);
    for (let k = 0; k < n; k++) for (let j = 1; j <= 8; j++) dev[k] = Math.max(dev[k], dist(form.P(knots[k] + (knots[k + 1] - knots[k]) * j / 9)));
    let k = 0;
    for (const u of dense) { while (k < n - 1 && u > knots[k + 1]) k++; dev[k] = Math.max(dev[k], dist(form.P(u))); }
    if (dev.every(x => x <= eps)) return { edge: new oc.BRepBuilderAPI_MakeEdge(curve).Edge(), maxDev: Math.max(...dev), stuetzpunkte: knots.length };
    const next = [knots[0]];
    for (let i = 0; i < n; i++) { if (dev[i] > eps) next.push((knots[i] + knots[i + 1]) / 2); next.push(knots[i + 1]); }
    knots = next;
  }
  throw new Error(`Formel-Kurve: Genauigkeit ${eps} mm nach 30 Halbierungen nicht erreicht`);
}
/**
 * Versatz eines Kantenzugs um dist nach rechts der Laufrichtung (Normale (dz, −du)): Punkt + dist·Normale. Gekrümmte Kanten mit Formel
 * (forms[i]) werden aus der Formel versetzt, nicht aus ihrer B-Spline-Näherung; Geraden und Bögen (exakt) über ihre Kante. Geraden
 * bleiben exakt, alles andere wird mit fitForm auf EPS_FORM angenähert. Wo sich der Versatz selbst schneidet, bleibt die Hüllkurve
 * (alle Punkte im Abstand dist) mit einer Ecke am Schnittpunkt. Das geschieht, wo die Konstruktion es vorgibt:
 *  - an Knicken zur Versatzseite (kinks: Indizes i der Übergänge Kante i → i + 1, aus der Konstruktion übergeben),
 *  - wo dist · Krümmung zur Versatzseite > 1 ist (Krümmungsradius kleiner als der Abstand: der Versatz faltet sich zur Schleife).
 * Der Schnittpunkt wird aus dichten Punkten eingegrenzt und mit Newton auf den exakten Versatzkurven bestimmt.
 * Ergebnis: Kanten und die beiden Enden des Versatzes.
 */
export function offsetSmooth(edges, dist, log, kinks = new Set(), forms = []) { return timed("Versatz gesamt", () => offsetSmoothRaw(edges, dist, log, kinks, forms)); }
function offsetSmoothRaw(edges, dist, log, kinks, forms) {
  const isLine = edges.map(e => new oc.BRepAdaptor_Curve(e).GetType() === "GeomAbs_Line");
  const ev = edges.map((e, i) => {
    if (forms[i]) return { ...forms[i], u0: 0, u1: 1 };
    const ad = new oc.BRepAdaptor_Curve(e), p = new oc.gp_Pnt(), v1 = new oc.gp_Vec(), v2 = new oc.gp_Vec();
    return { u0: ad.FirstParameter(), u1: ad.LastParameter(),
      P: u => { const q = ad.Value(u); return [q.X(), q.Z()]; },
      D: u => { ad.D1(u, p, v1); return [v1.X(), v1.Z()]; },
      D2: u => { ad.D2(u, p, v1, v2); return [v2.X(), v2.Z()]; } };
  });
  const at = (i, u) => { const P0 = ev[i].P(u), d = ev[i].D(u), l = Math.hypot(d[0], d[1]);
    return { p: [P0[0] + dist * d[1] / l, P0[1] - dist * d[0] / l], tan: [d[0] / l, d[1] / l] }; };
  const folds = (i, u) => { const d1 = ev[i].D(u), d2 = ev[i].D2(u), l = Math.hypot(d1[0], d1[1]);
    return dist * -(d1[0] * d2[1] - d1[1] * d2[0]) / l ** 3 > 1; };
  // dichter Zug der Versatzpunkte mit Herkunft (Kante, Parameter) und Faltmarke
  const pts = [];
  timed("Versatz: Abtasten 20000", () => ev.forEach((e, i) => {
    const n = isLine[i] ? 1 : 20000;
    for (let k = 0; k <= n; k++) { const u = e.u0 + (e.u1 - e.u0) * k / n; pts.push({ e: i, u, p: at(i, u).p, fold: !isLine[i] && folds(i, u) }); }
    if (kinks.has(i)) pts.at(-1).kink = true;
  }));
  // Faltbereiche: zusammenhängende Faltpunkte bzw. die Stelle eines Knicks
  const runs = [];
  for (let k = 0; k < pts.length; k++) {
    if (pts[k].kink) runs.push([k, k + 1]);
    else if (pts[k].fold && !pts[k - 1]?.fold) { let m = k; while (pts[m + 1]?.fold) m++; runs.push([k, m]); }
  }
  const segX = (a, b, c, d) => {   // Schnitt der Strecken ab und cd: Anteile [s, t] oder null
    const r = [b[0] - a[0], b[1] - a[1]], q = [d[0] - c[0], d[1] - c[1]], den = r[0] * q[1] - r[1] * q[0];
    if (den === 0) return null;
    const w = [c[0] - a[0], c[1] - a[1]], s = (w[0] * q[1] - w[1] * q[0]) / den, t = (w[0] * r[1] - w[1] * r[0]) / den;
    return s >= 0 && s <= 1 && t >= 0 && t <= 1 ? [s, t] : null;
  };
  // Segment k = pts[k] → pts[k + 1], nur innerhalb einer Kante; Blöcke zu 64 Segmenten mit umschließendem Rechteck
  const BS = 64, segOk = k => pts[k].e === pts[k + 1].e;
  const boxOf = (k0, k1) => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let k = k0; k <= k1; k++) { const [x, z] = pts[k].p; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return [x0, z0, x1, z1]; };
  const overlap = (A, Bx) => A[0] <= Bx[2] && Bx[0] <= A[2] && A[1] <= Bx[3] && Bx[1] <= A[3];
  /**
   * Selbstschnitt um einen Faltbereich [a, b]: Schnitt eines Segments vor a mit einem Segment nach b. Unter allen Schnitten der, der der
   * Falte am nächsten liegt ((a − i) + (j − b) kleinst): er schließt die Schleife. Gesucht in wachsenden Fenstern, Blockpaare nur bei
   * überlappenden Rechtecken.
   */
  const selfX = (a, b) => {
    for (let w = BS; ; w *= 2) {
      const iLo = Math.max(0, a - w), jHi = Math.min(pts.length - 2, b + w);
      let best = null;
      for (let bi = a - 1; bi >= iLo; bi -= BS) {
        const i0 = Math.max(iLo, bi - BS + 1), boxI = boxOf(i0, bi + 1);
        for (let bj = b; bj <= jHi; bj += BS) {
          const j1 = Math.min(jHi, bj + BS - 1);
          if (best && (a - bi) + (bj - b) > best.cost) continue;
          if (!overlap(boxI, boxOf(bj, j1 + 1))) continue;
          for (let i = bi; i >= i0; i--) for (let j = bj; j <= j1; j++) {
            if (!segOk(i) || !segOk(j)) continue;
            const cost = (a - i) + (j - b);
            if (best && cost >= best.cost) continue;
            const x = segX(pts[i].p, pts[i + 1].p, pts[j].p, pts[j + 1].p);
            if (x) best = { i, j, cost, u: pts[i].u + x[0] * (pts[i + 1].u - pts[i].u), v: pts[j].u + x[1] * (pts[j + 1].u - pts[j].u) };
          }
        }
      }
      if (best) return best;
      if (iLo === 0 && jHi === pts.length - 2) return null;
    }
  };
  // Behaltene Stücke: anfangs je Kante eines; jede Ecke schneidet das Stück mit (eA, u) dort ab, verwirft alles dazwischen und lässt das
  // Stück mit (eB, v) dort beginnen – auch wenn beide auf derselben Kante liegen (Falte innerhalb einer Kurve)
  let pieces = ev.map((e, i) => ({ e: i, u0: e.u0, u1: e.u1, p0: null, p1: null }));
  const posOf = (e, u) => pieces.findIndex(q => q.e === e && q.u0 <= u && u <= q.u1);
  for (const [a, b] of runs) {
    const found = selfX(a, b);
    if (!found) throw new Error(`Versatz ${dist}: Selbstschnitt um Punkt ${a} nicht gefunden`);
    // Newton auf den exakten Versatzkurven: at(eA, u) = at(eB, v)
    const eA = pts[found.i].e, eB = pts[found.j].e;
    let { u, v } = found, res = Infinity;
    for (let it = 0; it < 50; it++) {
      const A = at(eA, u).p, Bq = at(eB, v).p, F = [A[0] - Bq[0], A[1] - Bq[1]];
      res = Math.hypot(...F);
      if (res < 1e-12) break;
      const hu = 1e-7 * Math.abs(ev[eA].u1 - ev[eA].u0), hv = 1e-7 * Math.abs(ev[eB].u1 - ev[eB].u0);
      const Au = at(eA, u + hu).p, Bv = at(eB, v + hv).p;
      const J = [[(Au[0] - A[0]) / hu, -(Bv[0] - Bq[0]) / hv], [(Au[1] - A[1]) / hu, -(Bv[1] - Bq[1]) / hv]];
      const det = J[0][0] * J[1][1] - J[0][1] * J[1][0];
      u -= (F[0] * J[1][1] - F[1] * J[0][1]) / det; v -= (J[0][0] * F[1] - J[1][0] * F[0]) / det;
    }
    if (!(res < 1e-9)) throw new Error(`Versatz ${dist}: Newton am Selbstschnitt nicht konvergiert (Rest ${res})`);
    const C = at(eA, u).p, ia = posOf(eA, u), ib = posOf(eB, v);
    if (ia < 0 || ib < 0 || ib < ia || (eA === eB && !(u < v))) throw new Error(`Versatz ${dist}: Ecke liegt nicht in behaltenen Stücken (${eA}:${u}, ${eB}:${v})`);
    const head = { ...pieces[ia], u1: u, p1: C }, rest = { ...pieces[ib], u0: v, p0: C };
    pieces = [...pieces.slice(0, ia), head, rest, ...pieces.slice(ib + 1)];
    log.push({ abstand: dist, ecke: C.map(x => Number(x.toFixed(4))), newtonRest: res, kanten: [eA, eB] });
  }
  const out = [];
  for (const q of pieces) {
    const p0 = q.p0 ?? at(q.e, q.u0).p, p1 = q.p1 ?? at(q.e, q.u1).p;
    if (isLine[q.e]) { out.push(segment(p0, p1)); continue; }
    // Versatz als Formel: Lage at(e, u); Richtung = Richtung der Grundkurve (im behaltenen Teil ist 1 − dist·Krümmung > 0)
    const f = fitForm({ P: u => at(q.e, u).p, D: ev[q.e].D }, q.u0, q.u1, EPS_FORM, { p0, p1 });
    log.push({ abstand: dist, maxDevMm: f.maxDev, stuetzpunkte: f.stuetzpunkte });
    out.push(f.edge);
  }
  const first = pieces[0], last = pieces.at(-1);
  // startOf(e): Beginn des ersten behaltenen Stücks der Kante e (bei Faltung die Ecke), null, wenn die Faltung sie ganz verschluckt
  const startOf = e => { const q = pieces.find(x => x.e === e); return q ? (q.p0 ?? at(q.e, q.u0).p) : null; };
  return { edges: out, start: first.p0 ?? at(first.e, first.u0).p, end: last.p1 ?? at(last.e, last.u1).p, startOf };
}

/** Erster bzw. letzter Punkt [x, z] eines Kantenzugs. */
export const endsOf = edges => { const a = new oc.BRepAdaptor_Curve(edges[0]), b = new oc.BRepAdaptor_Curve(edges.at(-1));
  const p = a.Value(a.FirstParameter()), q = b.Value(b.LastParameter()); return [[p.X(), p.Z()], [q.X(), q.Z()]]; };
/**
 * Streifen zwischen den Versätzen d0 < d1 eines Kantenzugs (rechts der Laufrichtung, d0 = 0: der Zug selbst), an den Enden gerade
 * geschlossen; ersetzt den zweiseitigen 2D-Versatz mit Bögen an den Enden (BRepOffsetAPI_MakeOffset).
 */
export function offsetStrip(edges, d0, d1, log, kinks, forms = [], info = {}) {
  const [s0, e0] = endsOf(edges);
  const inner = d0 === 0 ? { edges, start: s0, end: e0 } : offsetSmooth(edges, d0, log, kinks, forms);
  const outer = offsetSmooth(edges, d1, log, kinks, forms);
  info.outer = outer;
  return faceOfAny([...inner.edges, segment(inner.end, outer.end), ...outer.edges, segment(outer.start, inner.start)]);
}

/** Hüllkurve nach außen: zu jedem z der größte Wert q.u + √(t² − (z − q.z)²) über die Punkte q = [u, z] eines dichten Polygonzugs. */
export const envelope = (pts, t) => z => { let best = -Infinity;
  for (const [u, zq] of pts) { const dz = z - zq; if (Math.abs(dz) <= t) best = Math.max(best, u + Math.sqrt(t * t - dz * dz)); }
  return best; };
/** Punkte einer Strecke von A nach B (ohne A) im Abstand ≤ 0,02 mm: Hüllkurven-Fehler der Prüfung ≤ Δ²/(8t) ≈ 3·10⁻⁶ mm bei t = 20. */
export const densLine = (A, Bp) => { const n = Math.max(1, Math.ceil(Math.hypot(Bp[0] - A[0], Bp[1] - A[1]) / 0.02));
  return Array.from({ length: n }, (_, i) => [A[0] + (Bp[0] - A[0]) * (i + 1) / n, A[1] + (Bp[1] - A[1]) * (i + 1) / n]); };
/** Lineare Auswertung eines nach z geordneten Polygonzugs [u, z]. */
export const along = pts => z => { const i = pts.findIndex(q => q[1] >= z); if (i <= 0) return pts[Math.max(i, 0)][0];
  const [u1, z1] = pts[i - 1], [u2, z2] = pts[i]; return u1 + (u2 - u1) * (z - z1) / (z2 - z1); };
/** h- bzw. x-Abschnitte des Körpers auf einer Strecke von a nach b ([x, h, z]), sortiert nach der Koordinate k. */
export function hits(body, a, b, k) {
  const e = new oc.BRepBuilderAPI_MakeEdge(new oc.gp_Pnt(...a), new oc.gp_Pnt(...b)).Edge();
  return parts(common(e, body), "TopAbs_EDGE").map(x => { const ad = new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(x));
    const p = ad.Value(ad.FirstParameter()), q = ad.Value(ad.LastParameter()), v = [[p.X(), q.X()], [p.Y(), q.Y()], [p.Z(), q.Z()]][k];
    return [Math.min(...v), Math.max(...v)]; }).sort((x, y) => x[0] - y[0]);
}

/** App-Koordinaten [x, h, z] → CAD [−x, z, h] wie toCad im Export: 90° um X, dann 180° um Z. */
export function toCad(shape) {
  const rot = (axis, ang) => { const t = new oc.gp_Trsf(); t.SetRotation(new oc.gp_Ax1(new oc.gp_Pnt(0, 0, 0), axis), ang); return t; };
  const a = new oc.BRepBuilderAPI_Transform(shape, rot(new oc.gp_Dir(1, 0, 0), Math.PI / 2), true, false).Shape();
  return new oc.BRepBuilderAPI_Transform(a, rot(new oc.gp_Dir(0, 0, 1), Math.PI), true, false).Shape();
}

/**
 * Mundabschluss gegen die Regel in rim.js: Strahlen parallel zur geraden Wand im Abstand f·t (f 0,02 … 0,98) von der Innenwand, ringsum;
 * jeder läuft vom Wandinneren zum Mund und muss genau auf der Geraden M → E austreten (ein Wandstück). Abweichung entlang des Strahls und
 * senkrecht zur Stirnfläche. place(q, φ) bringt den Meridianpunkt q = [Abstand von der Achse, z] in den Raum.
 */
export function mouthCheck(body, M, T, E, a, t, place, phis = [0, 1, 2, 3, 4, 5, 6, 7].map(k => k * Math.PI / 4)) {
  const dir = [Math.sin(a), Math.cos(a)], nrm = [Math.cos(a), -Math.sin(a)], len = Math.hypot(E[0] - M[0], E[1] - M[1]), D = [(E[0] - M[0]) / len, (E[1] - M[1]) / len];
  const cr = (u, v) => u[0] * v[1] - u[1] * v[0], straightLen = Math.hypot(M[0] - T[0], M[1] - T[1]), sin = Math.abs(cr(dir, D));
  const r = { mundStrahlen: 0, mund: 0, mundSenkrecht: 0 };
  for (const f of [0.02, 0.1, 0.3, 0.5, 0.7, 0.9, 0.98]) {
    const O = [M[0] + f * t * nrm[0], M[1] + f * t * nrm[1]];
    const vExit = cr([M[0] - O[0], M[1] - O[1]], D) / cr(dir, D);          // O + v·dir liegt auf M + u·D
    const v0 = Math.max(vExit - 20, -0.999 * straightLen);   // nur in der geraden Wand: davor krümmt sie sich
    if (!(v0 < vExit)) throw new Error(`Mundprüfung: keine gerade Wand vor der Stirnfläche bei f ${f}`);
    for (const phi of phis) {
      const at = v => place([O[0] + v * dir[0], O[1] + v * dir[1]], phi), A = at(v0), Bp = at(vExit + 50), X = at(vExit);
      const e = new oc.BRepBuilderAPI_MakeEdge(new oc.gp_Pnt(...A), new oc.gp_Pnt(...Bp)).Edge();
      const segs = parts(common(e, body), "TopAbs_EDGE");
      if (segs.length !== 1) throw new Error(`Mundprüfung: Strahl f ${f}, ${typeof phi === "number" ? `φ ${(phi * 180 / Math.PI).toFixed(0)}°` : JSON.stringify(phi)} trifft ${segs.length} Wandstücke`);
      const ad = new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(segs[0])), ends = [ad.Value(ad.FirstParameter()), ad.Value(ad.LastParameter())];
      const far = ends.map(p => [p.X(), p.Y(), p.Z()]).sort((p, q) => Math.hypot(q[0] - A[0], q[1] - A[1], q[2] - A[2]) - Math.hypot(p[0] - A[0], p[1] - A[1], p[2] - A[2]))[0];
      const dev = Math.hypot(far[0] - X[0], far[1] - X[1], far[2] - X[2]);
      r.mundStrahlen++; r.mund = Math.max(r.mund, dev); r.mundSenkrecht = Math.max(r.mundSenkrecht, dev * sin);
    }
  }
  return r;
}


/** Mundflansch-Platte z0 … z1 mit dem Umriss aus mf (Rechteck mit Eckradius), ohne Öffnung und Bohrungen. */
export function mouthPlate(mf) {
  const { halfW: A, halfH: H, radius: R, z0, z1 } = mf;
  const q = (x, y) => new oc.gp_Pnt(x, y, z0);
  const arc = (cx, cy, from) => new oc.BRepBuilderAPI_MakeEdge(new oc.GC_MakeArcOfCircle(
    q(cx + R * Math.cos(from), cy + R * Math.sin(from)), q(cx + R * Math.cos(from + Math.PI / 4), cy + R * Math.sin(from + Math.PI / 4)),
    q(cx + R * Math.cos(from + Math.PI / 2), cy + R * Math.sin(from + Math.PI / 2))).Value()).Edge();
  const line = (x1, y1, x2, y2) => new oc.BRepBuilderAPI_MakeEdge(q(x1, y1), q(x2, y2)).Edge();
  const outline = R > 0
    ? [line(A, -(H - R), A, H - R), arc(A - R, H - R, 0), line(A - R, H, -(A - R), H), arc(-(A - R), H - R, Math.PI / 2),
      line(-A, H - R, -A, -(H - R)), arc(-(A - R), -(H - R), Math.PI), line(-(A - R), -H, A - R, -H), arc(A - R, -(H - R), 3 * Math.PI / 2)]
    : [line(A, -H, A, H), line(A, H, -A, H), line(-A, H, -A, -H), line(-A, -H, A, -H)];
  return new oc.BRepPrimAPI_MakePrism(faceOf(outline), new oc.gp_Vec(0, 0, z1 - z0), false, true).Shape();
}

/** Bohrungen des Mundflanschs mit 90°-Senkung vorn. */
export function mouthHoles(body, mf) {
  const { z0, z1 } = mf;
  // Bohrungen mit 90°-Senkung vorn: Querschnitt in der Ebene durch die Bohrachse, um die Bohrachse gedreht
  for (const [hx, hy] of mf.holes) {
    const r = mf.holeD / 2, rs = mf.sinkD > 0 ? mf.sinkD / 2 : r, ds = mf.sinkD > 0 ? mf.sinkDepth : 0;
    const pts = [[0, z0 - 1], [r, z0 - 1], [r, z1 - ds], [rs, z1], [rs, z1 + 1], [0, z1 + 1]];
    const sec = polygon(pts.map(([u, z]) => [hx + u, z]).map(([x, z]) => [x, z]));
    // polygon liegt in y = 0: um hy verschieben
    const tr = new oc.gp_Trsf(); tr.SetTranslation(new oc.gp_Vec(0, hy, 0));
    const moved = new oc.BRepBuilderAPI_Transform(sec, tr, true, false).Shape();
    body = cut(body, revolve(moved, hx, hy));
  }
  return body;
}

/**
 * Mundflansch des runden Horns: die Wand reicht bis zur Mundebene in die Platte hinein (Durchdringung statt Berührung), aber nicht über
 * ihren Umriss hinaus; Platte vereinen, Öffnung mit air (Luft über den Mund hinaus verlängert) schneiden, Bohrungen.
 */
export function withMouthFlange(body, mf, air, B) {
  const { z0, z1 } = mf, plate = mouthPlate(mf);
  const plateZone = new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(-B, -B, z0), new oc.gp_Pnt(B, B, z1 + 1)).Shape();
  body = cut(body, cut(plateZone, plate));
  body = fuse(body, plate);
  body = cut(body, air);
  return mouthHoles(body, mf);
}
