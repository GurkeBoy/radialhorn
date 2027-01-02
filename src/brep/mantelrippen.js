/**
 * Mantelrippen am runden Horn aus den Formeln (STEP-Export „Formel statt Netz“; Regeln wie mantle-ribs.js): Längsrippen, Ringe, Zylinder, Rampen;
 * scharfkantig, ohne Kopfrundung und Kehlen.
 *
 * Aufbau: Alles, was auf der Wand steht, ist ein Ausschnitt aus Drehkörpern um die Hornachse.
 * - Band: Meridianstreifen von der Wand (EMBED tief darin) bis zur Rippenhöhe, einmal gedreht. Längsrippen ohne Rampen (Platten der Dicke t) und Ringe
 *   auf der Wellenfront schneiden gemeinsam daraus aus: an Kreuzungen haben sie ohne weiteres Zutun eine Oberseite.
 * - Längsrippen mit Rampen: derselbe Streifen, am Ende mit der Rampenkurve als Oberkante, als ein Umriss gedreht (outline). Rampe und Rippe werden nicht
 *   vereint: an der Stelle, an der sie glatt ineinander übergehen, verlor OpenCascade je nach Entwurf ein Stück (gemessen 2027-01-02).
 * - Ebene Ringe und Zylinder folgen innen der Wand (Streifen bzw. Abzug des Drehkörpers darunter), nicht einem Maß, das die Wandneigung schätzt.
 * - Am Throat und an Flanschen enden Rippen in der Ebene der Nachbarfläche; Teilflächen derselben Fläche werden danach zusammengefasst (mergeFaces). Am Mund ohne
 *   Flansch enden Längsrippen wie im Netz auf der Wandnormalen durch die Außenkante (gedreht: ein Kegel). Steht die Stirn senkrecht zur Wand, ist das
 *   ihre Fortsetzung; dann schneidet rund.js Wand und Rippen zusammen ab (mouthOpen, cutMouth). Ebene Ringe und Zylinder dürfen darüber hinausragen
 *   und kommen danach dazu.
 */
import { EPS_FORM } from "./formen.js";
import { freeing } from "./flaeche.js";

const EMBED_MAX = 3, EMBED_FRACTION = 0.4;   // so tief stehen Rippen in der Wand (wie mantle-ribs.js)
const FLANGE_OVERLAP = 0.5;                  // … so weit darf ihr Querschnitt dort in einen Flansch reichen
const MIN_HEIGHT = 0.5, MIN_BORE = 0.3;      // … Zylinder über der Wand, Bohrung
const BEYOND = 5;                            // Werkzeuge reichen so weit über das Geschnittene hinaus [mm]
export const embedOf = wall => Math.min(EMBED_MAX, EMBED_FRACTION * wall);

/** Was die Rippen aus den Formeln können: rundes Horn mit Wand, scharfkantig. */
export function mantleRibsCovered(d) {
  const w = d.wallRibs;
  return !!w?.mantle && !!d.s?.round && d.wall > 0 && ["long", "ring"].every(k => !(w.edges?.[k]?.head > 0) && !(w.edges?.[k]?.root > 0));
}

const rampOf = w => w.ramps?.long ?? { start: 0, end: 0, through: false, shape: "linear" };
/** Endet eine Rampe der Länge L am freien Ende mit einer Stufe (Kreisbogen kürzer als die Rippe hoch ist) statt auf der Wand? */
const hasStep = (shape, L, H) => !(L > 0) || (shape === "round" && L < H);
/** Reicht eine Längsrippe ohne Mundflansch in voller Höhe (oder mit Stufe) bis an die Mundstirn? Dann schneidet cutMouth (rund.js) beide zusammen ab, wenn die Stirn senkrecht zur Wand steht. */
export function mouthOpen(d) {
  const w = d.wallRibs, r = rampOf(w);
  return !d.mouthFlange && w.long.some(l => l.to >= w.L) && hasStep(r.shape, r.end, w.height);
}

/** Lage von Ring und Zylinder in den Grenzen des Netzes (mantle-ribs.js, rowOf): Wand unter dem Querschnitt, Ecken zwischen zLo und zHi. f: { P, T, N } an der Stelle. */
export function ringFits(q, f, w, { zStart, zEnd, zLo, zHi, e }) {
  const h = w.thickness / 2;
  if (q.mode === "plane") return q.z - h >= zStart && q.z + h <= zEnd;
  const foot = [-h, h].map(a => f.P[1] + a * f.T[1]), corners = [-h, h].flatMap(a => [-e, w.height].map(v => f.P[1] + a * f.T[1] + v * f.N[1]));
  return Math.min(...foot) >= zStart && Math.max(...foot) <= zEnd && Math.min(...corners) >= zLo && Math.max(...corners) <= zHi;
}
export function bossFits(b, f, { zLo, zHi, e }) {
  const R = b.d / 2, sag = f.P[0] > R ? f.P[0] - Math.sqrt(f.P[0] ** 2 - R * R) : R;
  const zs = [-R, R].flatMap(a => [-sag - e, b.h].map(v => f.P[1] + a * f.T[1] + v * f.N[1]));
  return b.h >= MIN_HEIGHT && Math.min(...zs) >= zLo && Math.max(...zs) <= zHi;
}
/** Grenzen in z wie im Netz. */
export function ribBounds(d, zEnd) {
  const zStart = d.flange ? d.flange.thickness : 0, plane = (d.s.rim?.mode ?? "wall") === "plane", mf = d.mouthFlange;
  return { zStart, zEnd, zLo: d.flange ? zStart - FLANGE_OVERLAP : zStart, zHi: mf ? zEnd + FLANGE_OVERLAP : plane ? zEnd : Infinity, e: embedOf(d.wall) };
}
/** Bohrungsgrund über der Wand [mm]; null: ohne Bohrung. */
export function boreFloor(b) { const floor = Math.max(0, b.h - b.depth); return b.bore > 0 && b.h - floor >= MIN_BORE ? floor : null; }
/**
 * Rampenlängen einer Längsrippe (Lauflänge len, Zylinder bei at) wie im Netz: zwei Rampen länger als die Rippe werden gemeinsam gekürzt; ohne „durch
 * Zylinder hindurch“ endet eine Rampe spätestens im ersten Zylinder (dort, wo das Netz die Rippe enden lässt).
 */
export function rampLengths(w, len, at) {
  const r = rampOf(w), t = w.thickness;
  let a = r.start, b = r.end;
  if (at.length && !r.through) {
    const stop = ({ b: { d, bore }, s }, sg) => { const R = d / 2, r0 = bore / 2; return s + sg * Math.min(r0 > 0 ? r0 + 0.35 * (R - r0) : R / 2, Math.sqrt(Math.max(0, R * R - t * t / 4)) - 0.05); };
    return [Math.max(0, Math.min(a, ...at.map(x => stop(x, -1)))), Math.max(0, Math.min(b, ...at.map(x => len - stop(x, 1))))];
  }
  if (a + b > len) { const k = len / (a + b); a *= k; b *= k; }
  return [a, b];
}

// Gauß-Legendre, 5 Punkte
const GX = [0, 0.5384693101056831, -0.5384693101056831, 0.906179845938664, -0.906179845938664], GW = [0.5688888888888889, 0.47862867049936647, 0.47862867049936647, 0.23692688505618908, 0.23692688505618908];

/**
 * Versatz der Wand um dist nach der Lauflänge s, aus der Formel (kern.js, offsetSmooth: formel), nicht aus der angenäherten Kante: deren Richtung ist um
 * bis zu 1e-5 falsch, auf 27 mm Rippenhöhe 4e-4 mm (gemessen 2027-01-02). at(s) → { P, T (zum Mund), N (nach außen), k } mit N′ = k·T; sOf(z); breaks:
 * Stöße der Stücke (dort springt die Krümmung).
 */
function trackOf(formel, dist) {
  const NS = 128;
  let total = 0;
  const frame = (g, u) => {
    const P = g.P(u), D = g.D(u), a = g.D2(u), l = Math.hypot(...D), T = [D[0] / l, D[1] / l], k0 = (a[1] * T[0] - a[0] * T[1]) / l ** 2, w = 1 + dist * k0;
    return { P: [P[0] + dist * T[1], P[1] - dist * T[0]], T, N: [T[1], -T[0]], k: k0 / w, speed: l * w };
  };
  const segs = formel.map(g => {
    const h = (g.u1 - g.u0) / NS, arc = (x, y) => GX.reduce((sum, v, i) => sum + GW[i] * frame(g, (x + y) / 2 + (y - x) / 2 * v).speed, 0) * (y - x) / 2, cum = [total];
    for (let i = 0; i < NS; i++) cum.push(cum[i] + arc(g.u0 + i * h, g.u0 + (i + 1) * h));
    const seg = { ...g, h, cum, arc, s0: total, s1: cum[NS] };
    total = cum[NS];
    return seg;
  });
  const at = s => {
    const g = segs.find(x => s <= x.s1) ?? segs.at(-1);
    let i = 0, hi = NS;
    while (hi - i > 1) { const m = (i + hi) >> 1; if (g.cum[m] <= s) i = m; else hi = m; }
    const ui = g.u0 + i * g.h;
    let u = ui + g.h * (s - g.cum[i]) / (g.cum[i + 1] - g.cum[i]);
    for (let it = 0; it < 4; it++) u -= (g.cum[i] + g.arc(ui, u) - s) / frame(g, u).speed;
    return frame(g, u);
  };
  const sOf = z => {
    const g = segs.find(x => z <= frame(x, x.u1).P[1]) ?? segs.at(-1);
    let lo = g.u0, hi = g.u1;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (frame(g, m).P[1] <= z) lo = m; else hi = m; }
    const i = Math.min(NS - 1, Math.floor((lo - g.u0) / g.h));
    return g.cum[i] + g.arc(g.u0 + i * g.h, lo);
  };
  return { at, sOf, breaks: segs.slice(1).map(x => x.s0) };
}

/**
 * Gerade Erzeugende a → b im Meridian. Schräge als Spline statt als Gerade: OpenCascade übersieht den Schnitt eines Zylinders mit dem Ausschnitt einer
 * Kegelfläche in gut der Hälfte der Lagen still (Minimalbeispiel: 63 von 144 richtig, als Spline 144 von 144; gemessen 2027-01-02). Waagerechte bleiben
 * Geraden: daraus werden Ebenen.
 */
function generatrix(kit, a, b) {
  if (Math.abs(a[1] - b[1]) < 1e-9) return kit.segment(a, b);
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), T = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  return new kit.oc.BRepBuilderAPI_MakeEdge(kit.hermite([a, b], [T, T])).Edge();
}

/** Zug gerader Erzeugender durch die Punkte. */
const generatrices = (kit, points) => points.slice(1).map((p, i) => generatrix(kit, points[i], p));

/**
 * Angenäherter Kantenzug im Meridian: meet(f) → Stelle { i, u, P }, an der f von unter auf über 0 wechselt; slice(p, q): das Stück dazwischen auf denselben
 * Kurven. Ecken neuer Körper liegen damit genau auf vorhandenen Flächen, und gleiche Stücke ergeben beim Drehen dieselbe Fläche.
 */
function chainOf(kit, tmp, wallEdges) {
  const { oc } = kit, edges = wallEdges.map(e => { const c = tmp(new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(e))); return c.GetType() === "GeomAbs_Line" ? generatrix(kit, ...[c.FirstParameter(), c.LastParameter()].map(u => { const q = tmp(c.Value(u)); return [q.X(), q.Z()]; })) : e; });
  const p = tmp(new oc.gp_Pnt()), cs = edges.map(e => { const c = tmp(new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(e))); return { c, u0: c.FirstParameter(), u1: c.LastParameter() }; });
  const at = (c, u) => { c.D0(u, p); return [p.X(), p.Z()]; };
  const meet = f => {
    const i = cs.findIndex(({ c, u1 }) => f(at(c, u1)) >= 0);
    if (i < 0) throw new Error("Mantelrippen: Schnitt mit der Kurve nicht gefunden");
    let { u0: lo, u1: hi } = cs[i];
    for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (f(at(cs[i].c, m)) < 0) lo = m; else hi = m; }
    return { i, u: hi, P: at(cs[i].c, hi) };
  };
  const slice = (a, b) => edges.slice(a.i, b.i + 1).flatMap((e, k) => {
    const g = cs[a.i + k], u0 = k === 0 ? a.u : g.u0, u1 = a.i + k === b.i ? b.u : g.u1;
    return u1 - u0 > 1e-9 * (g.u1 - g.u0) ? [new oc.BRepBuilderAPI_MakeEdge(oc.BRep_Tool.Curve(oc.TopoDS.Edge(e), 0, 0).returnValue, u0, u1).Edge()] : [];
  });
  return { edges, meet, slice, onNormal: f => meet(q => (q[0] - f.P[0]) * f.T[0] + (q[1] - f.P[1]) * f.T[1]), onPlane: z => meet(q => q[1] - z) };
}

/**
 * Nachbarflächen auf derselben Ebene oder derselben Drehfläche um die Hornachse (Oberseiten an Kreuzungen) zu einer zusammenfassen; alle übrigen Kanten
 * bleiben. 1e-7: so genau setzt OpenCascade Punkte gleich.
 */
function mergeFaces(kit, body) {
  const { oc, parts } = kit;
  const inner = freeing(tmp => {
    const faces = parts(body, "TopAbs_FACE").map(f => {
      const s = tmp(new oc.BRepAdaptor_Surface(oc.TopoDS.Face(f), true)), type = s.GetType(), edges = parts(f, "TopAbs_EDGE");
      const axis = x => { const ax = tmp(x.Axis()), n = tmp(ax.Direction()), o = tmp(ax.Location()); return { N: [n.X(), n.Y(), n.Z()], O: [o.X(), o.Y(), o.Z()] }; };
      if (type === "GeomAbs_Plane") { const { N, O } = axis(tmp(s.Plane())); return { type, edges, N, D: N[0] * O[0] + N[1] * O[1] + N[2] * O[2] }; }
      if (type === "GeomAbs_Cone") {   // um die Hornachse: Gerade durch zwei Punkte einer Mantellinie [Radius, z]
        const [u0, u1, v0, v1] = [s.FirstUParameter(), s.LastUParameter(), s.FirstVParameter(), s.LastVParameter()], [a, b, c] = [[u0, v0], [u0, v1], [(u0 + u1) / 2, v1]].map(([u, v]) => { const [x, y, z] = at(s, u, v); return [Math.hypot(x, y), z]; });
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [(b[1] - a[1]) / l, (a[0] - b[0]) / l];
        return Math.hypot(b[0] - c[0], b[1] - c[1]) < 1e-7 ? { type, edges, pts: [a, b], off: q => Math.abs((q[0] - a[0]) * n[0] + (q[1] - a[1]) * n[1]) } : null;
      }
      if (type === "GeomAbs_SurfaceOfRevolution") return { type, edges, s, vs: [s.FirstVParameter(), s.LastVParameter()] };
      return null;
    }).filter(Boolean);
    function at(s, u = (s.FirstUParameter() + s.LastUParameter()) / 2, v = (s.FirstVParameter() + s.LastVParameter()) / 2) { const p = tmp(s.Value(u, v)); return [p.X(), p.Y(), p.Z()]; }
    const same = (a, b) => {
      if (a.type !== b.type) return false;
      if (a.type === "GeomAbs_Plane") { const c = a.N[0] * b.N[0] + a.N[1] * b.N[1] + a.N[2] * b.N[2]; return 1 - Math.abs(c) <= 1e-14 && Math.abs(a.D - Math.sign(c) * b.D) <= 1e-7; }
      if (a.type === "GeomAbs_Cone") return b.pts.every(q => a.off(q) <= 1e-7) && a.pts.every(q => b.off(q) <= 1e-7);
      // dieselbe Erzeugende (chainOf: slice): gleiche Parameter geben gleiche Punkte
      return [...a.vs, ...b.vs, (a.vs[0] + a.vs[1]) / 2, (b.vs[0] + b.vs[1]) / 2].every(v => { const p = at(a.s, 0.3, v), q = at(b.s, 0.3, v); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= 1e-7; });
    };
    return faces.flatMap((a, i) => faces.slice(i + 1).flatMap(b => { const shared = a.edges.filter(e => b.edges.some(x => x.IsSame(e))); return shared.length && same(a, b) ? shared : []; }));
  });
  if (!inner.length) return body;
  const u = new oc.ShapeUpgrade_UnifySameDomain(body, false, true, false);
  for (const e of parts(body, "TopAbs_EDGE")) if (!inner.some(x => x.IsSame(e))) u.KeepShape(e);
  u.Build();
  const out = u.Shape();
  u.delete();
  return out;
}

/**
 * Mantelrippen an das runde Horn (Schale, ggf. mit Flanschen und Stützrippen) anbauen.
 * @param m     Meridian der Wand (rund.js, buildRound: meridian)
 * @param air   Luftvolumen: dort darf keine Rippe hinein
 * @param opts  { embed }: Eintauchtiefe für Gegenproben
 * @returns {{ body, log }}
 */
export function withMantleRibs(kit, d, body, m, air, opts = {}) {
  return freeing(tmp => build(kit, tmp, d, body, m, air, opts));
}

function build(kit, tmp, d, body, m, air, opts) {
  const { oc, polygon, faceOfAny, common, cut, revolve, parts, fitForm, fuseConnected, fuseMany } = kit, w = d.wallRibs, { wall, mouthFlange: mf } = d;
  const t = w.thickness, Hs = w.height, e = opts.embed ?? embedOf(wall), ramp = rampOf(w), { edges, forms, Ee, B } = m;
  const log = { long: 0, waveRings: 0, planeRings: 0, droppedRings: 0, bosses: 0, droppedBosses: 0, limitedBores: 0, versatz: [] };
  const solids = x => parts(x, "TopAbs_SOLID"), box = (x0, z0, x1, z1) => polygon([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
  const strip = (d0, d1, info) => kit.offsetStrip(edges, d0, d1, log.versatz, new Set(), forms, info);

  // Wand außen nach der Lauflänge, Ober- und Unterkante des Bands
  const wallInfo = {}, topInfo = {}, lowInfo = {};
  strip(0, wall, wallInfo); strip(0, wall - e, lowInfo);
  strip(wall - e, wall + Hs, topInfo);
  const outer = trackOf(wallInfo.outer.formel, wall);
  const [wallC, topC, lowC] = [wallInfo, topInfo, lowInfo].map(x => chainOf(kit, tmp, x.outer.edges));
  const bounds = { ...ribBounds(d, mf ? mf.z0 : Ee[1]), e }, { zStart, zEnd } = bounds, at = z => outer.at(outer.sOf(z));
  const line = (f, a, v) => [f.P[0] + a * f.T[0] + v * f.N[0], f.P[1] + a * f.T[1] + v * f.N[1]];

  // ── Ringe und Zylinder, die es gibt (wie im Netz)
  const rings = w.rings.map(r => ({ ...r, f: at(r.z), s: outer.sOf(r.z) })).filter(r => ringFits(r, r.f, w, bounds) || !++log.droppedRings);
  const bosses = w.bosses.flatMap(b => {
    const l = w.long.find(x => x.id === b.long), r = rings.find(x => x.id === b.ring);
    return l && r && r.z >= l.from && r.z <= l.to && bossFits(b, r.f, bounds) ? [{ b, l, f: r.f, s: r.s }] : (log.droppedBosses++, []);
  });

  // ── Längsrippen: Abschnitt [s0, s1] der Wand, darin volle Höhe auf [a, b]
  const wallR = outer.at(outer.sOf(zStart)).P[0];
  const turned = (shape, phi) => {
    const tr = tmp(new oc.gp_Trsf());
    tr.SetRotation(tmp(new oc.gp_Ax1(tmp(new oc.gp_Pnt(0, 0, 0)), tmp(new oc.gp_Dir(0, 0, 1)))), phi);
    return tmp(new oc.BRepBuilderAPI_Transform(shape, tr, true, false)).Shape();
  };
  /** Platte der Dicke t in der Ebene φ über einer Fläche im Meridian. */
  const plate = (face, phi) => {
    const tr = tmp(new oc.gp_Trsf());
    tr.SetTranslation(tmp(new oc.gp_Vec(0, -t / 2, 0)));
    return turned(tmp(new oc.BRepPrimAPI_MakePrism(tmp(new oc.BRepBuilderAPI_Transform(face, tr, true, false)).Shape(), tmp(new oc.gp_Vec(0, t, 0)), false, true)).Shape(), phi);
  };
  // innen ab dort, wo die Ecken der Platte tief genug in der Wand liegen; weiter innen überschnitten sich die Platten benachbarter Rippen unnötig
  const x0 = Math.max(0, Math.sqrt(Math.max(0, (wallR - e) ** 2 - t * t / 4)) - BEYOND), far = topInfo.outer.end[0] + B / 10;
  const planned = w.long.map(l => {
    const atStart = l.from <= zStart, atEnd = l.to >= w.L, s0 = outer.sOf(atStart ? zStart : l.from), s1 = outer.sOf(atEnd ? zEnd : l.to);
    const [la, lb] = rampLengths(w, s1 - s0, bosses.filter(x => x.l === l).map(x => ({ b: x.b, s: x.s - s0 })));
    return { ...l, atStart, atEnd, s0, s1, la, lb, a: s0 + la, b: s1 - lb };
  });
  // Rippen unter demselben Winkel: was ganz in einer anderen steckt, fällt weg; überlappen sich die vollen Höhen, wird daraus eine
  const sameAngle = (x, y) => Math.cos(x.phi - y.phi) > 1 - 1e-15;
  const profile = L => [0.25, 0.5, 0.75, 1].map(v => {   // Abstand vom Ende, in dem die Rampe die Höhe v·Hs erreicht
    if (ramp.shape === "linear") return L * v;
    if (ramp.shape === "ellipse") return L * (1 - Math.sqrt(1 - v * v));
    const r = Math.max(0, L - (1 - v) * Hs);
    return L - Math.sqrt(L * L - r * r);
  });
  const outside = (x, y, sg) => {   // liegt das Ende der Rippe x nirgends innerhalb des Endes von y?
    const [sx, sy, lx, ly] = sg > 0 ? [x.s0, y.s0, x.la, y.la] : [-x.s1, -y.s1, x.lb, y.lb], px = profile(lx), py = profile(ly);
    return sx <= sy && px.every((v, i) => sx + v <= sy + py[i]);
  };
  const longs = [];
  for (const l of planned) {
    let cur = l;
    for (let i = longs.length - 1; i >= 0; i--) {
      const o = longs[i];
      if (!sameAngle(o, cur) || cur.a > o.b || o.a > cur.b) continue;
      const first = outside(o, cur, 1) ? o : outside(cur, o, 1) ? cur : null, last = outside(o, cur, -1) ? o : outside(cur, o, -1) ? cur : null;
      if (!first || !last) continue;
      cur = { ...first, atEnd: last.atEnd, s1: last.s1, lb: last.lb, b: last.b };
      longs.splice(i, 1);
    }
    longs.push(cur);
  }
  for (const l of longs) {
    let zone = box(x0, -B, far, B);
    // freies Ende ohne Rampe (oder mit Stufe): eben, senkrecht zur Wand
    if (!l.atStart && hasStep(ramp.shape, l.la, Hs)) { const f = outer.at(l.s0); zone = common(zone, polygon([line(f, 0, -B), line(f, B, -B), line(f, B, B), line(f, 0, B)])); }
    if (!l.atEnd && hasStep(ramp.shape, l.lb, Hs)) { const f = outer.at(l.s1); zone = common(zone, polygon([line(f, 0, -B), line(f, 0, B), line(f, -B, B), line(f, -B, -B)])); }
    l.plate = plate(zone, l.phi);
  }

  /** Ende des Streifens, wo die Wand endet: Ebene von Throat oder Flansch, am Mund die Wandnormale durch die Außenkante (gemeinsames Abschneiden: dahinter). */
  const sMouth = outer.sOf(zEnd) + (m.cutMouth ? BEYOND : 0), wallEnd = (c, sg) => sg > 0 ? c.onPlane(zStart) : mf ? c.onPlane(zEnd) : c.onNormal(outer.at(sMouth));
  /**
   * Ein Ende des Umrisses im Meridian, sg +1 am Anfang, −1 am Ende der Rippe: Stellen auf der Oberkante (top) und Unterkante (low) des Streifens und die Kanten
   * dazwischen. Mit Rampe der Länge L ab sE beginnt die Oberkante auf der Wand (bzw. Stufe); held: dort endet die Wand.
   */
  const ending = (sg, sE, L, held) => {
    if (!(L > 0)) { const top = wallEnd(topC, sg), low = wallEnd(lowC, sg); return { top, low, edges: [generatrix(kit, top.P, low.P)] }; }
    const { shape } = ramp, depth = e / 4, top = topC.onNormal(outer.at(sE + sg * L)), A = top.P;
    // Parameter w: linear die Strecke, sonst der Winkel θ des Bogens; vor dem Fuß läuft die Kante in die Wand hinein (der Fuß ist ihr Schnitt mit der Wand)
    const lin = shape === "linear", h0 = shape === "round" ? Hs - L : 0, step = hasStep(shape, L, Hs), amp = shape === "round" ? L : Hs;
    const F = lin ? { d: x => [x, 1], h: x => [Hs * x / L, Hs / L], of: y => y, end: L } : {
      d: x => x > 0 ? [L * (1 - Math.cos(x)), L * Math.sin(x)] : [0, 0], h: x => [h0 + amp * Math.sin(x), amp * Math.cos(x)], of: y => Math.acos(Math.max(-1, 1 - y / L)), end: Math.PI / 2 };
    const foot = lin ? 0 : Math.asin(Math.max(0, -h0) / amp), dive = lin ? -depth * L / Hs : Math.asin(Math.max(-1, (-depth - h0) / amp));
    const from = step ? 0 : held && !(foot > 0) ? 0 : dive;
    const point = x => { const f = outer.at(sE + sg * F.d(x)[0]), h = F.h(x)[0]; return [f.P[0] + h * f.N[0], f.P[1] + h * f.N[1]]; };
    const slope = x => { const [y, dy] = F.d(x), [h, dh] = F.h(x), f = outer.at(sE + sg * y), g = sg * dy * (1 + h * f.k); if (!(1 + h * f.k > 0)) throw new Error("Mantelrippen: Oberkante einer Rampe faltet sich (Wandkrümmung enger als die Rippe hoch ist)"); return [g * f.T[0] + dh * f.N[0], g * f.T[1] + dh * f.N[1]]; };
    // Endfläche der Wand: wo die Kante über sie hinausragt (Wandnormale zeigt zum Throat), beginnt die Rampe in dieser Ebene
    const over = P => sg > 0 ? zStart - P[1] : mf ? P[1] - zEnd : -1, out = [];   // (ohne Mundflansch endet sie auf der Normalen, dort ragt nichts hinaus)
    let start = from;
    const xs = Array.from({ length: 401 }, (_, i) => from + (F.end - from) * i / 400), last = held || step ? xs.findLastIndex(x => over(point(x)) > 1e-9) : -1;
    if (last === 400) throw new Error("Mantelrippen: Rampe liegt ganz vor der Endfläche");
    if (last >= 0) { let lo = xs[last], hi = xs[last + 1]; for (let i = 0; i < 60; i++) { const k = (lo + hi) / 2; if (over(point(k)) > 0) lo = k; else hi = k; } start = hi; }
    const P0 = start === 0 && held && !step ? (!mf && sg < 0 ? Ee : wallEnd(wallC, sg).P) : point(start);
    const stops = [start, ...outer.breaks.map(s => sg * (s - sE)).filter(y => y > 0 && y < L).map(F.of).filter(x => x > start + 1e-6 && x < F.end - 1e-6).sort((x, y) => x - y), F.end];
    let P = P0;
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1], b = stops[i], to = i === stops.length - 1 ? A : point(b), off = (p, x) => { const q = point(x); return Math.hypot(p[0] - q[0], p[1] - q[1]); };
      // (die Enden liegen auf den angenäherten Nachbarkurven, bis EPS_FORM neben der Formel)
      out.push(fitForm({ P: point, D: slope }, a, b, EPS_FORM + Math.max(off(P, a), off(to, b)), { p0: P, p1: to, knots: a < 0 && b > 0 ? [0] : [] }).edge);
      P = to;
    }
    // hinab in die Wand: in der Endfläche, wo sie dort eine Stufe hat oder über sie hinausragte; am Kreis auf der Wand schräg ins Innere; sonst senkrecht
    const inEnd = last >= 0 || (held && step), low = inEnd ? wallEnd(lowC, sg) : lowC.onNormal(outer.at(sE + sg * (held && start === 0 ? L / 7 : F.d(start)[0])));
    // eine Stufe schneidet erst die Ebene der Rippe (zone) bzw. cutMouth ab: bis dahin etwas weiter
    const onward = held ? inEnd && m.cutMouth && sg < 0 : step, f0 = outer.at(sE), past = onward ? [[P0[0] - sg * BEYOND * f0.T[0], P0[1] - sg * BEYOND * f0.T[1]]] : [], down = [P0, ...past, low.P];
    return { top, low, edges: [...out, ...generatrices(kit, down)] };
  };
  // Nähte der Drehkörper in die breiteste Lücke zwischen den Längsrippen
  const phis = longs.map(l => ((l.phi % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).sort((x, y) => x - y);
  const seam = phis.map((p, i) => [p, (phis[i + 1] ?? phis[0] + 2 * Math.PI) - p]).reduce((x, y) => y[1] > x[1] ? y : x, [0, 0]), spun = face => turned(revolve(face), seam[0] + seam[1] / 2);
  /** Umriss einer Längsrippe (ohne Rampen: das ganze Band) als Drehkörper. */
  const outline = l => {
    const p = ending(1, l.s0, l.la, l.atStart), q = ending(-1, l.s1, l.lb, l.atEnd);
    return spun(faceOfAny([...p.edges, ...topC.slice(p.top, q.top), ...q.edges, ...lowC.slice(p.low, q.low)]));
  };
  const flat = longs.filter(l => !(l.la > 0 || l.lb > 0)), tools = flat.flatMap(l => solids(l.plate)), turnedOnce = new Map();
  log.long = longs.length;
  for (const r of rings) if (r.mode === "wave") { log.waveRings++; tools.push(spun(faceOfAny(generatrices(kit, [[-t / 2, -e - 1], [t / 2, -e - 1], [t / 2, Hs + BEYOND], [-t / 2, Hs + BEYOND], [-t / 2, -e - 1]].map(([a, v]) => line(r.f, a, v)))))); }
  let onWall = [];
  if (tools.length) { const band = outline({ la: 0, lb: 0 }); onWall = fuseConnected(tools, false).flatMap(x => solids(common(band, x))); }
  for (const l of longs) if (!flat.includes(l)) {
    const key = [l.s0, l.s1, l.la, l.lb].join();
    if (!turnedOnce.has(key)) turnedOnce.set(key, outline(l));
    onWall.push(...solids(common(turnedOnce.get(key), l.plate)));
  }

  /** Fläche im Meridian zwischen der Unterkante des Streifens und dem Radius x (0: bis zur Achse). */
  const beyondLow = x => { const { start, end } = lowInfo.outer; return faceOfAny([...lowC.edges, ...generatrices(kit, [end, [x, end[1]], [x, start[1]], start])]); };
  // ── ebene Ringe: Oberkante ein Zylinder in Rippenhöhe über der Wand an der Ringmitte
  let planes = [];
  for (const r of rings) if (r.mode === "plane") {
    log.planeRings++;
    const sec = common(beyondLow(far), box(0, r.z - t / 2, r.f.P[0] + Hs, r.z + t / 2));
    planes.push(...parts(sec, "TopAbs_FACE").flatMap(f => solids(spun(f))));
  }

  // ── Zylinder entlang der Wandnormalen; was unter der Wand (Eintauchtiefe) liegt, fällt weg
  const inside = bosses.length ? spun(common(beyondLow(0), box(0, -B, B, B))) : null;
  const cylinders = [], bores = [];
  // (an deckungsgleichen Rippen derselbe Zylinder nur einmal)
  for (const { b, l, f } of bosses.filter((x, i) => !bosses.slice(0, i).some(y => y.s === x.s && sameAngle(y.l, x.l) && ["d", "h", "bore", "depth"].every(k => y.b[k] === x.b[k])))) {
    log.bosses++;
    const c = Math.cos(l.phi), sn = Math.sin(l.phi), R = b.d / 2, floor = boreFloor(b);
    const cyl = (rad, v0, v1) => {
      const p = line(f, 0, v0);
      return tmp(new oc.BRepPrimAPI_MakeCylinder(tmp(new oc.gp_Ax2(tmp(new oc.gp_Pnt(p[0] * c, p[0] * sn, p[1])), tmp(new oc.gp_Dir(f.N[0] * c, f.N[0] * sn, f.N[1])),
        tmp(new oc.gp_Dir(f.T[0] * c - sn, f.T[0] * sn + c, f.T[1])))), rad, v1 - v0)).Shape();
    };
    cylinders.push(...solids(cut(cyl(R, -Math.min(R + e, f.P[0]), b.h), inside)));
    if (b.h < Hs) { const above = cyl(R, b.h, Hs + R + BEYOND), trim = list => list.flatMap(x => solids(cut(x, above))); onWall = trim(onWall); planes = trim(planes); }   // Rippen enden mit der Oberseite des Zylinders
    if (b.bore > 0 && b.h - b.depth < 0) log.limitedBores++;
    if (floor !== null) bores.push(cyl(b.bore / 2, floor, b.h + BEYOND));
  }

  const add = (to, list) => {
    const groups = fuseConnected(list, false);   // (Verlorenes findet die Formelprüfung: pruefung-mantel.js)
    for (const g of groups) { const n = solids(common(g, air)).length; if (n) throw new Error(`Mantelrippen: Rippe ragt in den Luftkanal (${n} Stücke)`); }
    return fuseMany(to, groups);
  };
  let out = m.cutMouth ? add(m.cutMouth(add(body, onWall)), [...planes, ...cylinders]) : add(body, [...onWall, ...planes, ...cylinders]);
  for (const b of bores) out = cut(out, b);
  const n = solids(out).length;
  if (n !== 1) throw new Error(`Mantelrippen: Ergebnis hat ${n} Körper`);
  return { body: mergeFaces(kit, out), log };
}
