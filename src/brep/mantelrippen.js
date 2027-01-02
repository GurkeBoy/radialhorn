/**
 * Mantelrippen am runden Horn aus den Formeln (STEP-Export „Formel statt Netz“; Regeln wie mantle-ribs.js): Längsrippen, Ringe, Zylinder, Rampen;
 * Kopf scharf oder gerundet, ohne Kehlen.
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
 * - Gerundeter Kopf: Längsrippen und die Ringe auf der Wellenfront, die sie in voller Höhe kreuzen, als geschlossener Körper aus eigenen Flächen (roundNet);
 *   andere Ringe auf der Wellenfront und ebene Ringe mit gerundetem Querschnitt gedreht.
 */
import { EPS_FORM } from "./formen.js";
import { createSurfaces, finegrid, freeing } from "./flaeche.js";

const EMBED_MAX = 3, EMBED_FRACTION = 0.4;   // so tief stehen Rippen in der Wand (wie mantle-ribs.js)
const FLANGE_OVERLAP = 0.5;                  // … so weit darf ihr Querschnitt dort in einen Flansch reichen
const MIN_HEIGHT = 0.5, MIN_BORE = 0.3;      // … Zylinder über der Wand, Bohrung
const BEYOND = 5;                            // Werkzeuge reichen so weit über das Geschnittene hinaus [mm]
const GRID = [0, 0.25, 0.5, 0.75, 1];         // Stützstellen zu Beginn der Flächenanpassung
const RAISE = 1;                             // so weit über der Oberseite gerundeter Rippen endet das Band, das ihre Enden abschneidet [mm]
export const embedOf = wall => Math.min(EMBED_MAX, EMBED_FRACTION * wall);

/** Kopfradius der Längsrippen (long) bzw. Ringe (ring): höchstens die halbe Dicke (dann vollrund), 0: scharfkantig. */
export const headOf = (w, kind) => Math.min(Math.max(0, w.edges?.[kind]?.head ?? 0), w.thickness / 2);
/**
 * Liegt der Fuß einer Rampe an einer Rippe mit gerundetem Kopf genau am Ende der Wand (Throat, Flansch, Mund)? Dort berührt die Fußlinie des Kopfs die
 * Endfläche, statt sie zu schneiden: eine Spitze mit Winkel null. Von sechs solchen Entwürfen scheiterten drei (Vereinen, Vernetzen; gemessen 2027-01-02).
 */
function footAtWallEnd(d) {
  const w = d.wallRibs, { shape, start, end } = rampOf(w), { zStart } = ribBounds(d, 0), onWall = L => L > 0 && (shape !== "round" || L === w.height);
  return headOf(w, "long") > 0 && w.long.some(l => (l.from <= zStart && onWall(start)) || (l.to >= w.L && onWall(end)));
}
/**
 * Kreisbogen-Rampe kürzer als die Rippe hoch ist (Stufe am Fuß), am freien Ende zum Mund hin, an einer gerundeten Rippe? Das ebene Ende liegt neben der
 * Rippenmitte jenseits des Rampenfußes (o²/2R), die Oberkante dazwischen läuft in der Mitte auf die Breite null zu: vorgegeben schließt der Körper nicht,
 * geschnitten bleibt eine Fläche, die sich nicht vernetzen lässt (gemessen 2027-01-02).
 */
function stepAtFreeEnd(d) {
  const w = d.wallRibs, { shape, end } = rampOf(w);
  return (headOf(w, "long") > 0) && end > 0 && hasStep(shape, end, w.height) && w.long.some(l => l.to < w.L);
}
/** Was die Rippen aus den Formeln können: rundes Horn mit Wand, Kopf scharf oder gerundet (nicht mit footAtWallEnd, stepAtFreeEnd), ohne Kehlen. */
export function mantleRibsCovered(d) {
  const w = d.wallRibs;
  return !!w?.mantle && !!d.s?.round && d.wall > 0 && ["long", "ring"].every(k => !(w.edges?.[k]?.root > 0)) && !footAtWallEnd(d) && !stepAtFreeEnd(d);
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
  return { at, sOf, breaks: segs.slice(1).map(x => x.s0), total };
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
  const rL = headOf(w, "long"), rR = headOf(w, "ring"), t = w.thickness, Hs = w.height, e = opts.embed ?? embedOf(wall), ramp = rampOf(w), { edges, forms, Ee, B } = m;
  const log = { long: 0, waveRings: 0, planeRings: 0, droppedRings: 0, bosses: 0, droppedBosses: 0, limitedBores: 0, versatz: [] };
  const solids = x => parts(x, "TopAbs_SOLID"), box = (x0, z0, x1, z1) => polygon([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
  const strip = (d0, d1, info) => kit.offsetStrip(edges, d0, d1, log.versatz, new Set(), forms, info);

  // Wand außen nach der Lauflänge, Ober- und Unterkante des Bands
  const wallInfo = {}, topInfo = {}, lowInfo = {}, upInfo = {};
  strip(0, wall, wallInfo); strip(0, wall - e, lowInfo);
  strip(wall - e, wall + Hs, topInfo);
  const outer = trackOf(wallInfo.outer.formel, wall);
  const [wallC, topAt, lowC] = [wallInfo, topInfo, lowInfo].map(x => chainOf(kit, tmp, x.outer.edges));
  const upC = rL > 0 || rR > 0 ? (strip(wall - e, wall + Hs + RAISE, upInfo), chainOf(kit, tmp, upInfo.outer.edges)) : null;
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
  if (!(rL > 0)) for (const l of longs) {   // (gerundete Rippen: roundNet)
    let zone = box(x0, -B, far, B);
    // freies Ende ohne Rampe (oder mit Stufe): eben, senkrecht zur Wand
    if (!l.atStart && hasStep(ramp.shape, l.la, Hs)) { const f = outer.at(l.s0); zone = common(zone, polygon([line(f, 0, -B), line(f, B, -B), line(f, B, B), line(f, 0, B)])); }
    if (!l.atEnd && hasStep(ramp.shape, l.lb, Hs)) { const f = outer.at(l.s1); zone = common(zone, polygon([line(f, 0, -B), line(f, 0, B), line(f, -B, B), line(f, -B, -B)])); }
    l.plate = plate(zone, l.phi);
  }

  /**
   * Oberkante einer Rampe der Länge L nach dem Parameter x (linear die Strecke, sonst der Winkel des Bogens): d(x) Abstand vom Fuß längs der Wand, h(x) Höhe,
   * je mit Ableitung; of(d) → x; end: volle Höhe. Unter der Wand (x < foot, bis dive) läuft sie weiter, damit der Fuß ihr Schnitt mit der Wand ist.
   */
  const rampLaw = L => {
    const { shape } = ramp, lin = shape === "linear", h0 = shape === "round" ? Hs - L : 0, amp = shape === "round" ? L : Hs, depth = e / 4;
    return { step: hasStep(shape, L, Hs), lin, h0, amp, foot: lin ? 0 : Math.asin(Math.max(0, -h0) / amp), dive: lin ? -depth * L / Hs : Math.asin(Math.max(-1, (-depth - h0) / amp)),
      ...lin ? { d: x => [x, 1], h: x => [Hs * x / L, Hs / L], of: y => y, end: L } : {
        d: x => x > 0 ? [L * (1 - Math.cos(x)), L * Math.sin(x)] : [0, 0], h: x => [h0 + amp * Math.sin(x), amp * Math.cos(x)], of: y => Math.acos(Math.max(-1, 1 - y / L)), end: Math.PI / 2 } };
  };
  /** Lage eines Rings auf der Wellenfront: Lauflänge, an der der Versatz der Wand um h den Abstand a von der Ringmitte hat (längs der Wand an der Ringmitte). */
  const ringS = (q, a, h) => {
    let lo = q.s - t, hi = q.s + t;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2, g = outer.at(m); if ((g.P[0] + h * g.N[0] - q.f.P[0]) * q.f.T[0] + (g.P[1] + h * g.N[1] - q.f.P[1]) * q.f.T[1] < a) lo = m; else hi = m; }
    return (lo + hi) / 2;
  };
  /**
   * Gerundeter Kopf: ein Rippennetz als geschlossener Körper aus Flächen mit gemeinsamen Rändern, ohne einen Schnitt an Oberseite oder Seiten.
   *
   * Quer liegt der Viertelbogen bei Längsrippen und Ringen in der Höhe entlang der Wandnormalen, wie im Netz der App: drop unter der Oberseite im Abstand
   * o(drop) von der Rippenmitte, ab drop = Kopfradius die ebene Seite. An einer Kreuzung liegt die Stoßkante der Rundungen, wo beide gleich hoch sind, auch
   * bei verschiedenen Radien: Sie wird vorgegeben, nicht geschnitten (am Scheitel vollrunder Rippen berühren sich die Flächen nur, OpenCascade findet den
   * Schnitt nicht). Ein Punkt im Abstand o von der Mitte der Längsrippe liegt auf dem Drehkreis seines Meridianpunkts (r, z): x = √(r² − o²).
   * Nach unten reicht der Körper unter das Band, an Throat, Flansch und Mund über das Ende hinaus; das schneidet der Aufrufer am Band ab. Freie Enden ohne
   * Rampe (oder mit Stufe) sind eben und liegen hier schon in ihrer Ebene.
   * Verworfen (gemessen 2027-01-02): Rundungen oder ganze Oberseite von höheren Rippen abschneiden. Die Ränder liegen dabei bis EPS_FORM neben den Seiten der
   * Ringe, der Schnitt zerfällt dort in Bruchstücke.
   * @param net   { ls: Längsrippen, rs: Ringe, die jede davon in voller Höhe kreuzen oder gar nicht }
   */
  const roundNet = ({ ls, rs }) => {
    const S = createSurfaces(kit), T = outer.total, yL = t / 2 - rL, yR = t / 2 - rR, fullL = yL < 1e-9, fullR = yR < 1e-9, deep = -(e + 2), low = deep - rL, patches = [], flats = [];
    const grids = { tief: GRID, boden: GRID, ...fullL ? {} : { flach: GRID }, ...fullR ? {} : { quer: GRID } };
// Jenseits der Wand mit der Krümmung ihres Endes weiter. Am Ende selbst beginnt keine neue Fläche: deren Rand läge genau in der Fläche, an der das Band abschneidet
    const frame = s => {
      const q = Math.min(T, Math.max(0, s)), f = outer.at(q), x = s - q;
      if (x === 0) return f;
      const k = f.k, a = k * x, c = Math.cos(a), n = Math.sin(a), along = Math.abs(a) > 1e-9 ? n / k : x, up = Math.abs(a) > 1e-9 ? (1 - c) / k : 0;
      return { P: [0, 1].map(i => f.P[i] + along * f.T[i] - up * f.N[i]), N: [0, 1].map(i => c * f.N[i] + n * f.T[i]) };
    };
    const meridian = (s, h) => { const f = frame(s); return [f.P[0] + h * f.N[0], f.P[1] + h * f.N[1]]; };
    // Halbe Breite eines Kopfs, drop unter der Oberseite. Streifen des Querschnitts von unten (v = 0) nach oben, geteilt beim kleineren der beiden Radien
    const halfWidth = (r, drop) => { const a = Math.min(drop, r); return t / 2 - r + Math.sqrt(a * (2 * r - a)); }, oL = drop => halfWidth(rL, drop), oR = drop => halfWidth(rR, drop);
    const small = Math.min(rL, rs.length ? rR : rL), big = Math.max(rL, rs.length ? rR : rL), split = big > 0 ? Math.asin(1 - small / big) : 0;
    const strips = [...big > small + 1e-9 ? [{ v: "bogenUnten", r: big, at: v => 2 * big * Math.sin((Math.PI / 2 - v * split) / 2) ** 2 }] : [], ...small > 0 ? [{ v: "bogen", r: small, at: v => 2 * small * Math.sin((1 - v) * Math.PI / 4) ** 2 }] : []];
    for (const q of strips) grids[q.v] = GRID;
    const stripsL = strips.filter(q => q.r <= rL + 1e-9);   // die übrigen gehören zur ebenen Seite der Längsrippe
    const cached = fn => { const m = new Map(); return (...k) => { const key = k.join(); if (!m.has(key)) m.set(key, fn(...k)); return m.get(key); }; };
    const add = (w, v, name, F) => patches.push({ w, v, name, F }) - 1;
    for (const q of rs) { q.at = cached((a, h) => ringS(q, a, h)); q.rim = [-1, 1].map(sg => drop => q.at(sg * oR(drop), Hs - drop)); q.arms = []; }
    const crossing = (l, q) => q.s > l.s0 && q.s < l.s1;
    for (const q of rs) ringFaces(q);
    for (const l of ls) longFaces(l);
    const { surfaces } = S.fitNet(patches, grids);
    const edge = ([n, dir, at]) => new oc.BRepBuilderAPI_MakeEdge(dir === "u" ? surfaces[n].UIso(at) : surfaces[n].VIso(at)).Edge();
    return S.solidOf([...surfaces.map(S.faceOfSurface), ...flats.map(list => S.capOf(list.map(k => k.line ? new oc.BRepBuilderAPI_MakeEdge(...k.line.map(p => new oc.gp_Pnt(...p))).Edge() : edge(k))))]);

    /** Ring zwischen den Längsrippen, die er kreuzt: Rundungen, Oberseite, Seiten und Unterseite je von Stoßkante zu Stoßkante. */
    function ringFaces(q) {
      const at = ls.filter(l => crossing(l, q)).map(l => ({ l, phi: ((l.phi % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) })).sort((a, b) => a.phi - b.phi), [s0, s1] = q.rim.map(f => f(0));
      at.forEach(({ l, phi }, i) => {
        const to = at[(i + 1) % at.length], next = to.phi + (i + 1 < at.length ? 0 : 2 * Math.PI), w = `ring${rs.indexOf(q)}-${i}`, n = Math.max(4, Math.ceil((next - phi) / 0.2));
        const point = (u, s, h, o) => { const [R, z] = meridian(s, h), d = Math.asin(o / R), a = phi + d + (next - phi - 2 * d) * u; return [R * Math.cos(a), R * Math.sin(a), z]; };
        grids[w] = Array.from({ length: n + 1 }, (_, k) => k / n);
        const sides = [-1, 1].map((sg, k) => [
          ...strips.map(q0 => ({ strip: q0, n: add(w, q0.v, "Ring, Rundung", (u, v) => { const drop = q0.at(v); return point(u, q.rim[k](drop), Hs - drop, oL(drop)); }) })).filter(x => !stripsL.includes(x.strip)).map(x => x.n),
          add(w, "tief", "Ring, Seite", (u, v) => { const h = Hs - big + (low - Hs + big) * v; return point(u, q.at(sg * t / 2, h), h, t / 2); }),
        ]);
        if (!fullR) add(w, "quer", "Ring, Oberseite", (u, v) => point(u, s0 + (s1 - s0) * v, Hs, yL));
        const [b0, b1] = [-1, 1].map(sg => q.at(sg * t / 2, low));
        add(w, "boden", "Ring, Unterseite", (u, v) => point(u, b0 + (b1 - b0) * v, low, t / 2));
        // Kanten in den Seitenebenen der Längsrippen: [Rippe, Seite, Ringseite] → Kanten
        q.arms.push({ l, sg: 1, edges: sides.map(list => list.map(k => [k, "u", 0])) }, { l: to.l, sg: -1, edges: sides.map(list => list.map(k => [k, "u", 1])) });
      });
    }
    /** Längsrippe: Abschnitte von Ende zu Ende; an einem Ring enden die Rundungen an der Stoßkante. from, to: Stelle im Querschnitt → Parameter, at(Parameter) → [s, h]. */
    function longFaces(l) {
      const c = Math.cos(l.phi), sn = Math.sin(l.phi), local = (s, h, o) => { const [R, z] = meridian(s, h); return [Math.sqrt(R * R - o * o), z]; };
      const point = (s, h, o) => { const [x, z] = local(s, h, o); return [x * c - o * sn, x * sn + o * c, z]; };
      // so weit reichen die Flächen über ein Ende hinaus: am Mundflansch bis hinter dessen Ebene (die Wandnormale zeigt zum Throat, oben liegt das Ende weiter vorn)
      const past = sg => {
        let x = 2 * BEYOND;
        if (sg < 0 && l.atEnd && mf) for (const top = y => { const f = frame(l.s1 + y); return f.P[1] + (Hs + RAISE) * f.N[1]; }; top(x) < zEnd + 1; x += BEYOND) if (x > 100 * BEYOND) throw new Error("Mantelrippen: Oberkante erreicht den Mundflansch nicht");
        return x;
      };
      const fix = s => () => s, { breaks } = outer;
      /** Ein freies Ende liegt in der Ebene senkrecht zur Wand: Parameter, an dem at(p), um drop abgesenkt, im Abstand o von der Rippenmitte auf sie trifft. */
      const onPlane = (sE, at, p0, p1) => {
        const f = outer.at(sE), off = (p, o, drop) => { const [s, h] = at(p), [x, z] = local(s, h - drop, o); return (x - f.P[0]) * f.T[0] + (z - f.P[1]) * f.T[1]; };
        return cached((drop, y = oL(drop)) => { const o = Math.abs(y); let lo = p0, hi = p1; const up = off(hi, o, drop) > off(lo, o, drop); for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (off(m, o, drop) < 0 === up) lo = m; else hi = m; } return (lo + hi) / 2; });
      };
      /** Abschnitte { from, to, at } eines Endes mit Rampe, von außen zur vollen Höhe; x wächst nach innen. free: in der Ebene des freien Endes. */
      const side = (sg, sE, L, free) => {
        const F = rampLaw(L), at = x => [sE + sg * (F.lin ? x : L * (1 - Math.cos(x))), F.h(x)[0]], out = [];
        // unter der Wand läuft der Bogen selbst weiter, ohne Stoß in Höhe der Wand: auf einer Kante genau in der Wandfläche scheitert das Vereinen
        let from = 0, first = null;
        if (F.step && free) { const p = onPlane(sE, at, 0, Math.PI / 4); first = p; }
        else if (F.step) {
          const a = -past(sg), cuts = [a, ...breaks.map(s => sg * (s - sE)).filter(x => x > a + 1e-6 && x < -1e-6).sort((x, y) => x - y), 0];
          cuts.slice(1).forEach((b, i) => out.push({ from: fix(cuts[i]), to: fix(b), at: x => [sE + sg * x, F.h0] }));
        } else if (F.lin) from = -(e + 1) * L / Hs;
        else {
          from = Math.asin(Math.max(-0.9, (-e - 1 - F.h0) / F.amp));
          const [d, h] = [L * (1 - Math.cos(from)), F.h(from)[0]];
          if (h > -e - 0.9) out.push({ from: fix(-e - 1), to: fix(h), at: x => [sE + sg * d, x] });
        }
        const stops = [from, ...breaks.map(s => sg * (s - sE)).filter(y => y > 0 && y < L).map(F.of).filter(x => x > (first ? Math.max(first(0, 0), first(rL)) : from) + 1e-6 && x < F.end - 1e-6).sort((x, y) => x - y), F.end];
        return [...out, ...stops.slice(1).map((b, i) => ({ from: i === 0 && first ? first : fix(stops[i]), to: fix(b), at }))];
      };
      const freeEnd = [!l.atStart && hasStep(ramp.shape, l.la, Hs), !l.atEnd && hasStep(ramp.shape, l.lb, Hs)], level = s => [s, Hs];
      const plain = (sg, sE, free) => { if (!free) return fix(sE - sg * past(sg)); const p = onPlane(sE, level, sE - t, sE + t); return p; };
      // volle Höhe: von Stoß zu Stoß der Wandkurve bzw. Ring zu Ring (ein Stoß innerhalb eines Rings bleibt ungeteilt)
      const on = rs.filter(q => crossing(l, q)).sort((a, b) => a.s - b.s), A = l.la > 0 ? fix(l.a) : plain(1, l.s0, freeEnd[0]), B = l.lb > 0 ? fix(l.b) : plain(-1, l.s1, freeEnd[1]), at0 = f => f(rL);   // (Rand der ebenen Seite)
      // ein ebenes freies Ende liegt quer nicht überall an derselben Stelle der Wand (x = √(r² − o²)): ganz dahinter bzw. davor
      const beyond = (f, s) => s > Math.max(f(0, 0), at0(f)) + 1e-6, before = (f, s) => s < Math.min(f(0, 0), at0(f)) - 1e-6;
      const inRing = s => on.some(q => s > at0(q.rim[0]) - 1e-6 && s < at0(q.rim[1]) + 1e-6);
      const stops = [A, ...[...breaks.filter(s => beyond(A, s) && before(B, s) && !inRing(s)).map(fix), ...on.flatMap(q => q.rim)].sort((f, g) => at0(f) - at0(g)), B];
      const level3 = stops.slice(1).map((to, i) => ({ from: stops[i], to, at: level, ring: on.some(q => q.rim[1] === to) }));
      const pieces = [...l.la > 0 ? side(1, l.s0, l.la, freeEnd[0]) : [], ...level3, ...l.lb > 0 ? side(-1, l.s1, l.lb, freeEnd[1]).map(({ from, to, at }) => ({ from: to, to: from, at })).reverse() : []];
      const id = ls.indexOf(l), edges = { 1: [], "-1": [] };   // Ränder der beiden ebenen Seiten, [Lage, Kante]
      const spot = ({ from, to, at }, u, drop, o) => { const a = from(drop, o), [s, h] = at(a + (to(drop, o) - a) * u); return [s, h - drop]; };
      /** Flächen eines Abschnitts über den ganzen Querschnitt, P(u, drop, o); liefert die Kanten an den ebenen Seiten: Seite → Kante. */
      const caps = [[], []], across = (w, ends, name, P, top = true) => {
        const rims = {};
        for (const sg of [1, -1]) stripsL.forEach((q, i) => {
          const n = add(w, q.v, name, (u, v) => { const drop = q.at(v); return P(u, drop, sg * oL(drop)); });
          if (i === 0) rims[sg] = [n, "v", 0];
          for (const k of ends) caps[k].push([n, "u", k]);
        });
        if (top) {
          const n = add(w, "flach", name, (u, v) => P(u, 0, yL * (1 - 2 * v)));
          if (!stripsL.length) { rims[1] = [n, "v", 0]; rims[-1] = [n, "v", 1]; }
          for (const k of ends) caps[k].push([n, "u", k]);
        }
        return rims;
      };
      pieces.forEach((p, i) => {
        if (p.ring) { if (!fullL && !fullR) add("quer", "flach", "Kreuzung, Oberseite", (u, v) => { const o = yL * (1 - 2 * v); return point(...spot(p, u, 0), o); }); return; }
        const w = `lang${id}-${i}`, rims = (grids[w] = GRID, across(w, [[0, 0], [pieces.length - 1, 1]].filter(([k]) => k === i).map(x => x[1]), `Längsrippe, Oberseite ${i}`, (u, drop, o) => point(...spot(p, u, drop, o), o), !fullL));
        for (const sg of [1, -1]) edges[sg].push([spot(p, 0.5, rL)[0], rims[sg]]);
      });
      // Unterseite: derselbe Querschnitt wie oben, nach unten versetzt (eben wäre die Fläche am Rand der Rundung entartet)
      const foot = [0, 1].map(k => { const sE = k ? l.s1 : l.s0; return freeEnd[k] ? onPlane(sE, s => [s, deep], sE - t, sE + t) : fix(spot(pieces.at(k ? -1 : 0), k, 0)[0]); });
      const bays = on.map(q => [-1, 1].map(sg => q.at(sg * t / 2, low))), cuts = breaks.filter(s => beyond(foot[0], s) && before(foot[1], s) && !bays.some(([a, b]) => s > a - 1e-6 && s < b + 1e-6));
      const under = [foot[0], ...[...bays.flat(), ...cuts].sort((a, b) => a - b).map(fix), foot[1]];
      under.slice(1).forEach((to, i) => {
        const from = under[i], ring = bays.some(([a]) => a === at0(from)), w = ring ? "boden" : `unten${id}-${i}`;
        if (!ring) grids[w] = GRID;
        const rims = across(w, [[0, 0], [under.length - 2, 1]].filter(([k]) => k === i).map(x => x[1]), `Längsrippe, Unterseite ${i}`, (u, drop, o) => { const a = from(drop, o); return point(a + (to(drop, o) - a) * u, deep - drop, o); }, !fullL);
        if (!ring) for (const sg of [1, -1]) edges[sg].push([(at0(from) + at0(to)) / 2, rims[sg]]);
      });
      // Enden: eben in der Ebene des freien Endes, sonst (in der Wand bzw. jenseits des Bands) die gedrehte Wandnormale
      const posts = { 1: [], "-1": [] };
      [0, 1].forEach(k => {
        const upper = drop => spot(pieces.at(k ? -1 : 0), k, drop);
        if (freeEnd[k]) {
          const lines = [1, -1].map(sg => ({ line: [point(...upper(rL), sg * t / 2), point(foot[k](rL), low, sg * t / 2)] }));
          flats.push([...caps[k], ...lines]);
          posts[1].push(lines[0]); posts[-1].push(lines[1]);
          return;
        }
        const column = (drop, o, v) => { const [s, h] = upper(drop); return point(s, h + (deep - drop - h) * v, o); };
        for (const sg of [1, -1]) stripsL.forEach((q, i) => {
          const n = add(q.v, "tief", "Längsrippe, Ende", (u, v) => { const drop = q.at(u); return column(drop, sg * oL(drop), v); });
          if (i === 0) posts[sg].push([n, "u", 0]);
        });
        if (!fullL) {
          const n = add("flach", "tief", "Längsrippe, Ende", (u, v) => column(0, yL * (1 - 2 * u), v));
          if (!stripsL.length) { posts[1].push([n, "u", 0]); posts[-1].push([n, "u", 1]); }
        }
      });
      // ebene Seiten: je ein Stück zwischen Ende und Ring bzw. Ring und Ring
      for (const sg of [1, -1]) {
        const bounds = on.map(q => ({ s: q.s, edges: q.arms.find(a => a.l === l && a.sg === sg).edges }));
        for (let i = 0; i <= bounds.length; i++) {
          const lo = bounds[i - 1]?.s ?? -Infinity, hi = bounds[i]?.s ?? Infinity;
          flats.push([...edges[sg].filter(([s]) => s > lo && s < hi).map(x => x[1]), ...i === 0 ? [posts[sg][0]] : bounds[i - 1].edges[1], ...i === bounds.length ? [posts[sg][1]] : bounds[i].edges[0]]);
        }
      }
    }
  };

  /** Ende des Streifens, wo die Wand endet: Ebene von Throat oder Flansch, am Mund die Wandnormale durch die Außenkante (gemeinsames Abschneiden: dahinter). */
  const sMouth = outer.sOf(zEnd) + (m.cutMouth ? BEYOND : 0), wallEnd = (c, sg) => sg > 0 ? c.onPlane(zStart) : mf ? c.onPlane(zEnd) : c.onNormal(outer.at(sMouth));
  /**
   * Ein Ende des Umrisses im Meridian, sg +1 am Anfang, −1 am Ende der Rippe: Stellen auf der Oberkante (top) und Unterkante (low) des Streifens und die Kanten
   * dazwischen. Mit Rampe der Länge L ab sE beginnt die Oberkante auf der Wand (bzw. Stufe); held: dort endet die Wand.
   */
  const ending = (sg, sE, L, held, topC = topAt) => {
    if (!(L > 0)) { const top = wallEnd(topC, sg), low = wallEnd(lowC, sg); return { top, low, edges: [generatrix(kit, top.P, low.P)] }; }
    const top = topAt.onNormal(outer.at(sE + sg * L)), A = top.P;
    // Parameter w: linear die Strecke, sonst der Winkel θ des Bogens; vor dem Fuß läuft die Kante in die Wand hinein (der Fuß ist ihr Schnitt mit der Wand)
    const F = rampLaw(L), { step, foot, dive } = F;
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
  /** Umriss einer Längsrippe (ohne Rampen: das ganze Band) als Drehkörper; topC: seine Oberkante. */
  const outline = (l, topC = topAt) => {
    const p = ending(1, l.s0, l.la, l.atStart, topC), q = ending(-1, l.s1, l.lb, l.atEnd, topC);
    return spun(faceOfAny([...p.edges, ...topC.slice(p.top, q.top), ...q.edges, ...lowC.slice(p.low, q.low)]));
  };
  // Mit gerundetem Kopf (an Längsrippe oder Ring) kommen Längsrippen und die Ringe, die sie in voller Höhe kreuzen, als ein Netz; ein Ring, der eine Rampe trifft, für sich
  const waves = rings.filter(r => r.mode === "wave"), apart = (l, r) => r.s + t < l.s0 || r.s - t > l.s1;
  const inFull = (l, r) => (l.atStart && !(l.la > 0) || r.s - t > l.a) && (l.atEnd && !(l.lb > 0) || r.s + t < l.b);
  const netRings = rL > 0 || rR > 0 ? waves.filter(r => longs.some(l => !apart(l, r)) && longs.every(l => apart(l, r) || inFull(l, r)) && waves.every(o => o === r || Math.abs(o.s - r.s) > 2 * t)) : [];
  let nets = longs.map(l => ({ ls: [l], rs: [] }));
  for (const q of netRings) {
    const mine = nets.filter(n => n.ls.some(l => !apart(l, q)));
    nets = [...nets.filter(n => !mine.includes(n)), { ls: mine.flatMap(n => n.ls), rs: [...mine.flatMap(n => n.rs), q] }];
  }
  nets = nets.filter(n => rL > 0 || n.rs.length);
  const sharp = longs.filter(l => !nets.some(n => n.ls.includes(l))), flat = sharp.filter(l => !(l.la > 0 || l.lb > 0)), tools = flat.flatMap(l => solids(l.plate)), turnedOnce = new Map(), roundRings = [];
  log.long = longs.length; log.waveRings = waves.length;
  for (const r of waves) if (!netRings.includes(r)) {
    if (rR > 0) roundRings.push(r); else tools.push(spun(faceOfAny(generatrices(kit, [[-t / 2, -e - 1], [t / 2, -e - 1], [t / 2, Hs + BEYOND], [-t / 2, Hs + BEYOND], [-t / 2, -e - 1]].map(([a, v]) => line(r.f, a, v))))));
  }
  let onWall = [];
  if (tools.length) { const band = outline({ la: 0, lb: 0 }); onWall = fuseConnected(tools, false).flatMap(x => solids(common(band, x))); }
  /** Fläche im Meridian zwischen der Unterkante des Streifens und dem Radius x (0: bis zur Achse). */
  const beyondLow = x => { const { start, end } = lowInfo.outer; return faceOfAny([...lowC.edges, ...generatrices(kit, [end, [x, end[1]], [x, start[1]], start])]); };
  /** Ring auf der Wellenfront als eigener Körper: seine Oberkante (bis top über der Wand) gibt rim, von Seite zu Seite. */
  const ringBody = (r, rim) => {
    const deep = [1, -1].map(sg => line(r.f, sg * t / 2, -e - 1)), end = x => { const c = tmp(new oc.BRepAdaptor_Curve(x)); return [c.FirstParameter(), c.LastParameter()].map(u => { const p = tmp(c.Value(u)); return [p.X(), p.Z()]; }); };
    const face = faceOfAny([...rim, ...generatrices(kit, [end(rim.at(-1))[1], ...deep, end(rim[0])[0]])]);
    return parts(common(face, beyondLow(far)), "TopAbs_FACE").flatMap(x => solids(spun(x)));
  };
  /** Oberkante mit Rundungen (wie roundNet). */
  const roundRim = r => {
    const grid = finegrid(t * (Math.PI / 2) ** 4), spot = (sg, x) => { const h = Hs - rR * (1 - Math.sin(x)), g = outer.at(ringS(r, sg * (t / 2 - rR + rR * Math.cos(x)), h)); return [g.P[0] + h * g.N[0], 0, g.P[1] + h * g.N[1]]; };
    const S = createSurfaces(kit), [p, q] = [-1, 1].map(sg => topAt.onNormal(outer.at(ringS(r, sg * (t / 2 - rR), Hs)))), full = t / 2 - rR < 1e-9;
    const bow = sg => { const pts = grid.map(v => spot(sg, v * Math.PI / 2)); if (!full) pts[pts.length - 1] = [(sg < 0 ? p : q).P[0], 0, (sg < 0 ? p : q).P[1]]; return new oc.BRepBuilderAPI_MakeEdge(S.interpAt(sg < 0 ? pts : pts.reverse(), sg < 0 ? grid : grid.map(v => 1 - v).reverse())).Edge(); };
    return [bow(-1), ...full ? [] : topAt.slice(p, q), bow(1)];
  };
  for (const r of roundRings) onWall.push(...ringBody(r, roundRim(r)));
  if (nets.length) { const band = outline({ la: 0, lb: 0 }, upC); for (const n of nets) onWall.push(...solids(common(roundNet(n), band))); }
  for (const l of sharp) if (!flat.includes(l)) {
    const key = [l.s0, l.s1, l.la, l.lb].join();
    if (!turnedOnce.has(key)) turnedOnce.set(key, outline(l));
    onWall.push(...solids(common(turnedOnce.get(key), l.plate)));
  }

  // ── ebene Ringe: Oberkante ein Zylinder in Rippenhöhe über der Wand an der Ringmitte
  let planes = [];
  for (const r of rings) if (r.mode === "plane") {
    log.planeRings++;
    const R = r.f.P[0] + Hs, [z0, z1] = [r.z - t / 2, r.z + t / 2], c = rR * Math.SQRT1_2, y = t / 2 - rR;
    const rounded = () => faceOfAny([...generatrices(kit, [[0, z1], [0, z0], [R - rR, z0]]), ...y < 1e-9 ? [kit.arcEdge([R - rR, z0], [R, r.z], [R - rR, z1])]
      : [kit.arcEdge([R - rR, z0], [R - rR + c, z0 + rR - c], [R, z0 + rR]), kit.segment([R, z0 + rR], [R, z1 - rR]), kit.arcEdge([R, z1 - rR], [R - rR + c, z1 - rR + c], [R - rR, z1])], kit.segment([R - rR, z1], [0, z1])]);
    const sec = common(beyondLow(far), rR > 0 ? rounded() : box(0, z0, R, z1));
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
