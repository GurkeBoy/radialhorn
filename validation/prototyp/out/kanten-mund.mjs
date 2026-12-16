// Prototyp: gerundete Längskanten des Radialhorns selbst konstruiert (Rollkugel). FALL=… (siehe ALL).
// Kugelmittelpunkt C: in der Draufsicht Wand + (t − r)·n, Höhe = Erosion des Deckels um r (Minimum über die Kreisscheibe um C von
// H(q) − √(r² − |q − C|²)), H = Außenhöhe der vereinbarten Konstruktion: P(w) = sup hp(z') + √(t² − (w − z')²) (2D-Versatz des
// Seitenprofils), w = zF + |q − F| vor dem Fokus (gedreht), w = z + |x| dahinter (ausgezogen).
// Körper: Keil Q = {C + s·dir(θ)}, s ∈ [0, L], θ zwischen N_seite und N_deckel; Sektor S = derselbe mit s ∈ [0, r].
// Außen gerundet = (lang − Q) ∪ S, danach wie bisher zugeschnitten.
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../../../src/project.js";
import { createGeometryEngine, exportDesign } from "../../../src/geometry.js";
import { createKit } from "../../../src/brep/kern.js";
import { brepInput } from "../../../src/brep/export.js";
import { buildRadial, sideProfile } from "../../../src/brep/radial.js";
import { flareStart } from "../../../src/horn-math.js";
import { traktrixForm, transitionForm, LS_APP, EPS_FORM as EPS_APP } from "../../../src/brep/formen.js";
const EPS_FORM = process.env.EPS ? +process.env.EPS : EPS_APP;   // Messung: Anpass-Genauigkeit des Prototyps einstellbar
import { rimDelta } from "../../../src/rim.js";
import { createSurfaces } from "../../../src/brep/flaeche.js";
import { traktrixPoints, clothoidPoints } from "../../../src/horn-math.js";

const ALL = {
  standard: {}, verrundet: { filletOn: true }, r5: { edgeR: 5 }, klo: { clothoidOn: true, clothoidLength: 150 }, flansch: { flangeOn: true },
  mund30: { rimMode: "angle", rimAngle: 30 }, dick: { wandstaerke: 40 }, duenn: { wandstaerke: 6 }, wand26: { wandstaerke: 26 },
  dick40: { wandstaerke: 40, edgeR: 40 }, dick30: { wandstaerke: 40, edgeR: 30 },
  ...Object.fromEntries([24, 25, 26, 27, 27.5, 28, 28.5, 29, 29.5, 30].map(w => [`w${w}`, { wandstaerke: w }])),
};
const c = process.env.FALL ?? "standard", q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, edgeOn: true, ...ALL[c] };
const engine = createGeometryEngine(), ex = exportDesign(q, engine(q).values), d = brepInput(ex), kit = createKit(await initOC()), { oc } = kit;
const S = createSurfaces(kit);
const { s, rt } = d, t = d.wall, r = d.edgeR, zF = s.zFocus, L = 3 * r;
const time0 = Date.now();

// ── Seitenprofil innen hpx(z), wie radial.js: flach, Formel bis zApex, dann Gerade mit der Endsteigung ──
const hp = sideProfile(d), z1 = s.zApex, hq = 1e-2;
const slope1 = (-25 * hp(z1) + 48 * hp(z1 - hq) - 36 * hp(z1 - 2 * hq) + 16 * hp(z1 - 3 * hq) - 3 * hp(z1 - 4 * hq)) / (-12 * hq);
const hpx = z => z <= z1 ? hp(z) : hp(z1) + slope1 * (z - z1);

// ── Minimum einer Funktion auf [a, b]: Abtasten, dann Goldener Schnitt um das beste Stück (verträgt Knicke) ──
const G = (Math.sqrt(5) - 1) / 2;
function argmin(f, a, b, n = 48) {
  if (!(b > a)) return { x: a, v: f(a) };
  let bi = 0, bv = Infinity; const xs = Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
  xs.forEach((x, i) => { const v = f(x); if (v < bv) { bv = v; bi = i; } });
  let lo = xs[Math.max(0, bi - 1)], hi = xs[Math.min(n, bi + 1)];
  let x1 = hi - G * (hi - lo), x2 = lo + G * (hi - lo), f1 = f(x1), f2 = f(x2);
  for (let k = 0; k < 120 && hi - lo > 1e-13 * (1 + Math.abs(lo)); k++) {
    if (f1 < f2) { hi = x2; x2 = x1; f2 = f1; x1 = hi - G * (hi - lo); f1 = f(x1); } else { lo = x1; x1 = x2; f1 = f2; x2 = lo + G * (hi - lo); f2 = f(x2); }
  }
  const x = f1 < f2 ? x1 : x2, v = Math.min(f1, f2);
  return v < bv ? { x, v } : { x: xs[bi], v: bv };
}
/** Minimum mit bekannten Knickstellen: je Teilstück getrennt suchen und die Knickstellen selbst prüfen (sonst kann die Suche das
 * falsche zweier fast gleicher Minima finden). */
function argminSplit(f, a, b, splits) {
  const xs = [a, ...splits.filter(x => x > a && x < b).sort((p, q) => p - q), b];
  let best = { x: a, v: Infinity };
  for (let i = 0; i + 1 < xs.length; i++) { const m = argmin(f, xs[i], xs[i + 1]); if (m.v < best.v) best = m; }
  for (const x of xs) { const v = f(x); if (v < best.v) best = { x, v }; }
  return best;
}
// Außenhöhe über der Achsenstelle w: 2D-Versatz (Dilatation) des Seitenprofils um t; Suche am Knick des Profils geteilt
const zKnick0 = d.fillet ? null : flareStart(s);
const Parg = w => argminSplit(z => -(hpx(z) + Math.sqrt(Math.max(0, t * t - (w - z) ** 2))), w - t, w + t, zKnick0 === null ? [] : [zKnick0]);
const P = w => -Parg(w).v;
const H = (x, z) => P(z >= zF ? zF + Math.hypot(x, z - zF) : z + Math.abs(x));

// Knick des Seitenprofils am Aufweitungsbeginn (ohne Verrundung): außen eine Kehle bei w*, wo der Fußpunkt vom flachen auf den steigenden
// Teil springt. Liegt der Fußpunkt der Kugel in dieser Kehle, dreht N_deckel um die Kehle – Beginn und Ende sind Knicke der Ableitung.
const zKnick = zKnick0;
let wStar = null;
if (zKnick !== null) { let lo = zKnick - t, hi = zKnick + t; for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; (Parg(m).x >= zKnick) ? (hi = m) : (lo = m); } wStar = (lo + hi) / 2; }
// Kehle: Fußpunkt genau im Knick w*, solange der Mittelpunkt (Meridiankoordinate m) zwischen den Normalen der beiden Seiten liegt
const slopeAtW = (w, z0, z1) => { const a = argmin(z => -(hpx(z) + Math.sqrt(Math.max(0, t * t - (w - z) ** 2))), z0, z1); return -(w - a.x) / Math.sqrt(t * t - (w - a.x) ** 2); };
const mOfFoot = (w, sl) => w - zF + r * sl / Math.sqrt(1 + sl * sl);
const kehle = wStar === null ? null : (() => {
  const sL = slopeAtW(wStar, wStar - t, Math.min(zKnick, wStar + t)), sR = slopeAtW(wStar, zKnick, wStar + t);
  return { sL, sR, m0: mOfFoot(wStar, sL), m1: mOfFoot(wStar, sR) };
})();
/** Erosion des Deckels um r über dem Draufsichtpunkt (x, z): Höhe des Mittelpunkts und Fußpunkt T [x, h, z]. */
function erode(x, z) {
  const cands = [];
  const rho = Math.hypot(x, z - zF);
  if (z >= zF && kehle && rho >= kehle.m0 && rho <= kehle.m1) {   // in der Kehle: Fußpunkt der Knick selbst
    const ux = x / rho, uz = (z - zF) / rho, mk = wStar - zF;
    return { h: P(wStar) - Math.sqrt(r * r - (mk - rho) ** 2), T: [ux * mk, P(wStar), zF + uz * mk] };
  }
  if (z >= zF) {   // gedreht: Strahl vom Fokus durch (x, z)
    const ux = x / rho, uz = (z - zF) / rho;
    const m = argminSplit(p => P(zF + p) - Math.sqrt(Math.max(0, r * r - (p - rho) ** 2)), Math.max(0, rho - r), rho + r, wStar === null ? [] : [wStar - zF]);
    cands.push({ v: m.v, q: [zF === 0 ? 0 : ux * m.x, uz * m.x + zF] });
  }
  {   // ausgezogen: Diagonale (1, 1)/√2 durch (x, z), nur z ≤ zF
    const a1 = Math.min(r, Math.SQRT2 * (zF - z));   // Schritt τ entlang (1,1)/√2, nur solange z + τ/√2 ≤ zF
    if (a1 > -r) {
      const m = argminSplit(tau => { const qx = x + tau / Math.SQRT2, qz = z + tau / Math.SQRT2; return P(qz + Math.abs(qx)) - Math.sqrt(Math.max(0, r * r - tau * tau)); }, -r, a1, wStar === null ? [] : [(wStar - z - x) / Math.SQRT2]);
      cands.push({ v: m.v, q: [x + m.x / Math.SQRT2, z + m.x / Math.SQRT2] });
    }
  }
  if (Math.abs(zF - z) < r) {   // Naht z = zF
    const hw = Math.sqrt(r * r - (zF - z) ** 2);
    const m = argminSplit(qx => P(zF + Math.abs(qx)) - Math.sqrt(Math.max(0, r * r - (qx - x) ** 2 - (zF - z) ** 2)), x - hw, x + hw, wStar === null ? [] : [wStar - zF]);
    cands.push({ v: m.v, q: [m.x, zF] });
  }
  const best = cands.reduce((a, b) => b.v < a.v ? b : a);
  return { h: best.v, T: [best.q[0], H(best.q[0], best.q[1]), best.q[1]] };
}

// ── Exakt statt gesucht: Innenprofil p(z') = (z', hpx(z')), Normale N = (−h', 1)/√(1 + h'²). Außenprofil = p + t·N, Kugelmittelpunkt im
// Meridian = p + (t − r)·N, Fußpunkt T = p + t·N (Parallelkurven, gleiche Normale). Gesucht wird nur z' aus der Meridiankoordinate von C
// (glatte Nullstelle, Halbierung bis auf Rundung). Ausnahme Kehle (ohne Verrundung, konkaver Knick bei zK): dort sitzt T im Knick des
// Außenprofils, C auf dem Kreis um ihn.
const zKi = flareStart(s), flatEnd = d.fillet ? d.fillet.zT1 : zKi, h0 = hpx(0);
const prBreaks = d.fillet ? [d.fillet.zT1, d.fillet.zT2, z1] : [zKi, z1];
function dh(z) {
  if (z <= flatEnd) return 0;
  if (z >= z1) return slope1;
  const hh = 1e-2, near = prBreaks.find(b => Math.abs(z - b) < 2 * hh + 1e-12);
  const side = near === undefined ? 0 : (z >= near ? 1 : -1);
  if (side === 0) return (-hpx(z + 2 * hh) + 8 * hpx(z + hh) - 8 * hpx(z - hh) + hpx(z - 2 * hh)) / (12 * hh);
  return side * (-25 * hpx(z) + 48 * hpx(z + side * hh) - 36 * hpx(z + 2 * side * hh) + 16 * hpx(z + 3 * side * hh) - 3 * hpx(z + 4 * side * hh)) / (12 * hh);
}
const bisect = (g, lo, hi, what) => { let glo = g(lo); if ((glo < 0) === (g(hi) < 0)) throw new Error(`${what}: kein Vorzeichenwechsel`); for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2, gm = g(m); if ((gm < 0) === (glo < 0)) { lo = m; glo = gm; } else hi = m; if (hi - lo <= 1e-15 * Math.max(1, Math.abs(lo))) break; } return (lo + hi) / 2; };
const par = zp => { const m = dh(zp), n = 1 / Math.sqrt(1 + m * m); return { m, n, h: hpx(zp) }; };
// Kehle (ohne Profilverrundung): die Mulde des Außenprofils zwischen flachem Deckel (Höhe P = h0 + t) und Parallelkurve des steigenden
// Teils wird mit einem Kreis vom Radius R ausgerundet (Mitte Q außerhalb des Körpers, Höhe P + R). Q = p(zq) + (t + R)·N(zq): Parallelkurve
// im Abstand t + R erreicht die Höhe P + R. Kugelmittelpunkt dort auf dem Kreis um Q mit Radius R + r: r·κ = r/(R + r) < 1 im Meridian.
const kxOf = R => {
  const P = h0 + t;
  const zq = bisect(zp => { const q = par(zp); return q.h + (t + R) * q.n - (P + R); }, zKi + 1e-12, zKi + 2 * (t + R) + 50, "Ausrundung Kehle");
  const q = par(zq), wq = zq - (t + R) * q.m * q.n, sb = q.m * q.n;   // sin ψ am Ende des Bogens
  return { R, P, zq, wq, sb, wb: zq - t * q.m * q.n, hb: q.h + t * q.n, m0: wq - zF, m1: wq + (R + r) * sb - zF };
};
let kx = d.fillet ? null : kxOf(r);   // vorläufig; der Radius wird unten aus der Wand bestimmt
const del = t - r;
// ── Außenprofil exakt als Funktion von w (Höhe Po, Steigung) – flach, Ausrundung, Parallelkurve (bis zApex), Gerade ──
function outerAt(w) {
  if (kx && w <= kx.wq) return { h: kx.P, s: 0 };
  if (kx && w <= kx.wb) { const dw = w - kx.wq, c = Math.sqrt(kx.R * kx.R - dw * dw); return { h: kx.P + kx.R - c, s: dw / c }; }
  if (!kx && w <= flatEnd) return { h: h0 + t, s: 0 };
  const zp = bisect(zq => { const q = par(zq); return zq - t * q.m * q.n - w; }, kx ? kx.zq - 1e-9 : flatEnd - 1e-9, w + t + 1, "Außenprofil w");
  const q = par(zp); return { h: q.h + t * q.n, s: q.m };
}
/** Deckelhöhe über (x, z): Minimum aus Drehfläche (w = zF + |q − F|) und Prisma (w = z + |x|) – vor dem Fokus ist die Drehfläche die
 * niedrigere, dahinter das Prisma (Dreiecksungleichung); so gilt das Minimum überall. */
const Hx = (x, z) => outerAt(Math.min(zF + Math.hypot(x, z - zF), z + Math.abs(x))).h;
/** Kugel unter dem Prisma (für x > r, Kante x > 0): Querschnitt senkrecht zur Auszugsrichtung, ξ = (x + z)/√2, Profil (w/√2, Po(w)).
 * Mittelpunkt = Profilpunkt − r·N, N = (−s, 1/√2)/√(s² + 1/2): ξ_C = w/√2 + r·s/ℓ, h_C = Po − r/(√2·ℓ). Gesucht w zu ξ_C. */
function erodePrism(x, z) {
  if (!(x > r)) {   // Scheibe reicht über x = 0: dort ist das Prisma ein Tal (w = z + |x|); flach, solange die ganze Scheibe im flachen Teil liegt
    const P0 = kx ? kx.P : h0 + t, wf = kx ? kx.wq : flatEnd;
    if (z + Math.abs(x) + r * Math.SQRT2 <= wf) return { h: P0 - r, T: [x, P0, z], wT: z + Math.abs(x) };
    throw new Error(`Prisma-Kugel über x = 0 außerhalb des flachen Teils (x ${x.toFixed(2)} z ${z.toFixed(2)})`);
  }
  const xi = (x + z) / Math.SQRT2;
  const g = w => { const o = outerAt(w), l = Math.sqrt(o.s * o.s + 0.5); return w / Math.SQRT2 + r * o.s / l - xi; };
  const w = bisect(g, Math.SQRT2 * (xi - r) - 1e-9, Math.SQRT2 * xi + 1e-9, "Prisma-Kugel");
  const o = outerAt(w), l = Math.sqrt(o.s * o.s + 0.5), sh = r * o.s / l / Math.SQRT2;
  return { h: o.h - r / (Math.SQRT2 * l), T: [x - sh, o.h, z - sh], wT: w };
}
/** Höhe des Mittelpunkts und Fußpunkt über dem Draufsichtpunkt (x, z) – exakt. */
// Kugeln, deren Scheibe die Fokusnaht überdeckt: Ergebnis prüfen (Deckel auf der ganzen Scheibe mindestens so hoch wie die Kugel; H aus
// der Suche, deren Wert genau ist – nur die Lage eines Minimums ist es nicht)
function checkDisk(x, z, h) {
  let worst = Infinity;
  for (let i = 1; i <= 12; i++) for (let j = 0; j < 36; j++) { const dd = r * i / 12 * 0.999999, a = 2 * Math.PI * j / 36, qx = x + dd * Math.cos(a), qz = z + dd * Math.sin(a);
    worst = Math.min(worst, Hx(qx, qz) - Math.sqrt(r * r - dd * dd) - h); }
  if (worst < -1e-9) throw new Error(`Kugel bei x ${x.toFixed(2)} z ${z.toFixed(2)} dringt ${(-worst).toExponential(2)} mm in den Deckel (Fokusnaht nicht abgedeckt)`);
}
function erodeExact(x, z) {
  let e = erodeCore(x, z);
  if (z < zF + r && !process.env.OHNEPRISMA) {   // Prisma reicht in die Scheibe: exaktes Minimum aus beiden Flächen
    const pr = erodePrism(x, z);
    if (pr.h < e.h - 1e-12) {
      if (pr.wT > (kx ? kx.wq : flatEnd)) throw new Error(`Prototyp: Fußpunkt auf dem steigenden Prisma (w ${pr.wT.toFixed(3)}) – Deckel hinter dem Fokus nur flach gebaut`);
      e = { h: pr.h, T: pr.T };
    }
  }
  if (Math.abs(z - zF) < r) checkDisk(x, z, e.h);
  return e;
}
function erodeCore(x, z) {
  const rho = Math.hypot(x, z - zF), ux = rho > 0 ? x / rho : 0, uz = rho > 0 ? (z - zF) / rho : 1;
  if (kx && rho >= kx.m0 && rho <= kx.m1) {
    const sp = Math.min(kx.sb, (rho - kx.m0) / (kx.R + r)), cp = Math.sqrt(1 - sp * sp), mT = kx.m0 + kx.R * sp;
    return { h: kx.P + kx.R - (kx.R + r) * cp, T: [ux * mT, kx.P + kx.R - kx.R * cp, zF + uz * mT], inKehle: true };
  }
  const wC = zF + rho;
  // jenseits der Ausrundung liegt der Fußpunkt auf dem steigenden Teil (z′ ≥ zq): dort suchen – vor dem Knick gäbe es eine zweite Lösung
  // auf dem flachen Teil (bei r < t), die nicht zum Außenprofil gehört
  const zLo = kx && rho > kx.m1 ? Math.max(kx.zq, wC - Math.abs(del) - 1) : wC - Math.abs(del) - 1;
  const zp = del === 0 ? wC : bisect(zq => { const q = par(zq); return zq - del * q.m * q.n - wC; }, zLo, wC + Math.abs(del) + 1, "Parallelkurve");
  const q = par(zp), mT = zp - t * q.m * q.n - zF;
  return { h: q.h + del * q.n, T: [ux * mT, q.h + t * q.n, zF + uz * mT] };
}

// ── Wand in der Draufsicht: Stücke mit P(u), D(u); Gerade bis weit über den Mund ──
const tp = traktrixPoints(s, 4), kp = clothoidPoints(s, 4), straight = s.Ls > LS_APP;
const a2 = s.alpha2, dir = [Math.sin(a2), Math.cos(a2)];
const pieces = [];
if (tp.length) pieces.push({ name: "traktrix", ...traktrixForm(s) });
if (tp.length && kp.length) pieces.push({ name: "übergang", ...transitionForm(s.clothoid) });
// zCut: Ebene jenseits des Munds (hinter dem Mundbogen und der Stirn), bis zu der der Körper vor dem Zuschnitt reicht; die Bahn läuft
// um L darüber hinaus, ebenso vor den Throat (Traktrix-Formel verlängert): Keil und Sektor haben so keine Enden im Körper
const T0 = [...tp, ...kp].at(-1) ?? [rt, 0], M = straight ? [s.xMouth, s.zMouth] : T0;
const zCut = Math.max(zF + s.arcR, M[1]) + t + L + 5, len = (zCut + L + 2 + t - T0[1]) / dir[1];
pieces.push({ name: "gerade", P: u => [T0[0] + len * u * dir[0], T0[1] + len * u * dir[1]], D: () => [len * dir[0], len * dir[1]] });

/** Kugel bei Wandstück k, Parameter u: C, N_seite, N_deckel (App-Koordinaten [x, h, z]). */
const cache = new Map();
function ball(k, u) {
  const key = k + ":" + u; if (cache.has(key)) return cache.get(key);
  const p = pieces[k], W = p.P(u), D = p.D(u), l = Math.hypot(D[0], D[1]), n = [D[1] / l, -D[0] / l];
  const cp = [W[0] + (t - r) * n[0], W[1] + (t - r) * n[1]], e = (process.env.ALT ? erode : erodeExact)(cp[0], cp[1]);
  const C = [cp[0], e.h, cp[1]], Ns = [n[0], 0, n[1]], Nt = [0, 1, 2].map(i => (e.T[i] - C[i]) / r);
  const res = { C, Ns, Nt, T: e.T, m: Math.hypot(cp[0], cp[1] - zF), front: cp[1] >= zF };
  cache.set(key, res); return res;
}
const slerp = (A, B, v) => {
  if (v === 0) return A; if (v === 1) return B;
  const w = Math.acos(Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])), sw = Math.sin(w);
  return [0, 1, 2].map(i => (Math.sin((1 - v) * w) * A[i] + Math.sin(v * w) * B[i]) / sw);
};
const at = (b, sLen, N) => [0, 1, 2].map(i => b.C[i] + sLen * N[i]);
// Querstücke. Keil: R1 (Seite, s 0 → L), FL (Bogen bei L), R2 (Deckel, s L → 0) – durchgehend, damit keine Kante des Keils auf der
// Seitenwand oder dem Deckel liegt (dort schneiden R1, R2 quer). Sektor: R1a (s 0 → r), Fr (Bogen bei r), R2a (r → 0).
// Kontrolle: Abstand C → Seitenwand und Deckel, Winkel zwischen den Normalen
{
  const b = ball(0, 0.5);
  console.log(c, "t", t, "r", r, "L", L, "| Probe Mitte Traktrix: C", b.C.map(v => v.toFixed(3)).join(" "), "Winkel N_seite/N_deckel",
    (Math.acos(b.Ns[0] * b.Nt[0] + b.Ns[1] * b.Nt[1] + b.Ns[2] * b.Nt[2]) * 180 / Math.PI).toFixed(2), "°, |T − C| − r", (Math.hypot(...b.T.map((v, i) => v - b.C[i])) - r).toExponential(1));
}
if (process.env.BAHN) {
  pieces.forEach((p, k) => { let prev = null; for (let i = 0; i <= 40; i++) { const u = i / 40, b = ball(k, u), ang = Math.acos(Math.min(1, b.Ns[0] * b.Nt[0] + b.Ns[1] * b.Nt[1] + b.Ns[2] * b.Nt[2])) * 180 / Math.PI;
    const jump = prev ? Math.acos(Math.min(1, prev[0] * b.Nt[0] + prev[1] * b.Nt[1] + prev[2] * b.Nt[2])) * 180 / Math.PI : 0; prev = b.Nt;
    if (i % 4 === 0 || jump > 2) console.log(p.name, u.toFixed(3), "C", b.C.map(v => v.toFixed(2)).join(" "), "Nt", b.Nt.map(v => v.toFixed(3)).join(" "), "Winkel", ang.toFixed(1), "Sprung", jump.toFixed(2)); } });
  process.exit(0);
}
// ── Radius der Ausrundung aus der Wand: Glattheit f = 1 − r·κ·N (Kanalfläche). Die Wand allein (Draufsichtkrümmung der Mittelpunktsbahn,
// unabhängig vom Deckel) lässt f_w; die Drehung des Deckels darf höchstens die Hälfte davon verbrauchen: f ≥ f_w / 2 überall in der Kehle.
// Gerade Wand: f_w = 1, Bedingung 1 − r/(R + r) ≥ 1/2 ⇔ R ≥ r. Gesucht: das kleinste R, das sie erfüllt.
if (kx) {
  const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], nrm = a => Math.hypot(...a);
  const curv = (k, u, du) => {   // Krümmungsvektor der Bahn (3D) und ihrer Draufsicht, aus der Formel (Mittelpunkt exakt)
    const bm = ball(k, u - du), b = ball(k, u), bp = ball(k, u + du), kv = (A, B, Cc) => {
      const d1 = sub(Cc, A).map(x => x / (2 * du)), d2 = Cc.map((x, i) => (x - 2 * B[i] + A[i]) / (du * du)), sp = nrm(d1), tu = d1.map(x => x / sp);
      return sub(d2, tu.map(x => x * dot(d2, tu))).map(x => x / (sp * sp)); };
    const flat = c => [c[0], 0, c[2]];
    return { b, k3: kv(bm.C, b.C, bp.C), kh: kv(flat(bm.C), flat(b.C), flat(bp.C)) };
  };
  const margin = R => {   // min über die Kehle von f − f_w/2
    kx = kxOf(R); cache.clear();
    let worst = Infinity, n = 0;
    pieces.forEach((p, k) => {
      // Lage in der Kehle aus der Draufsicht allein (Mittelpunkt W + (t − r)·n), ohne Kugelhöhe: nur Kugeln in der Kehle werden gerechnet
      const N = 4000, U = i => i / N, inK = u => { const W = p.P(u), D = p.D(u), l = Math.hypot(D[0], D[1]), x = W[0] + (t - r) * D[1] / l, z = W[1] - (t - r) * D[0] / l, m = Math.hypot(x, z - zF); return z >= zF && m > kx.m0 && m < kx.m1; };
      for (let i = 0; i < N; i++) {
        if (!inK(U(i)) && !inK(U(i + 1))) continue;
        const lo = U(i), hi = U(i + 1);
        for (let j = 1; j < 10; j++) { const u = lo + (hi - lo) * j / 10; if (!inK(u)) continue;
          const du = (hi - lo) * 1e-3; if (!inK(u - du) || !inK(u + du)) continue;
          const { b, k3, kh } = curv(k, u, du); n++;
          for (let jj = 0; jj <= 20; jj++) { const Nn = slerp(b.Ns, b.Nt, jj / 20); worst = Math.min(worst, (1 - r * dot(k3, Nn)) - (1 - r * dot(kh, Nn)) / 2); } }
      }
    });
    if (n < 20) throw new Error(`Ausrundung: nur ${n} Stützstellen in der Kehle`);
    return worst;
  };
  let lo = r / 64, hi = r;
  if (margin(lo) >= 0) throw new Error("Ausrundung: Bedingung schon bei R = r/64 erfüllt (Suche nach unten nicht vorgesehen)");
  while (margin(hi) < 0) { lo = hi; hi *= 2; if (hi > 1000 * r) throw new Error(`Kehle: auch R = ${hi} mm erfüllt die Glattheit nicht`); }
  while (hi - lo > 1e-6 * hi) { const m = (lo + hi) / 2; (margin(m) < 0) ? (lo = m) : (hi = m); }
  kx = kxOf(hi); cache.clear();
  // Grenze: Füllhöhe der Ausrundung (Material außen in der Mulde über dem Knick); vorläufig 0,1 mm, mit dem Nutzer festgelegt (2026-12-13)
  const FUELL_MAX = 0.1, fuell = kx.R / Math.cos(Math.asin(kx.sb) / 2) - kx.R;
  console.log("Ausrundung aus der Wand: R", hi.toFixed(4), "mm =", (hi / r).toFixed(4), "· r, Füllhöhe", fuell.toFixed(4), "mm");
  if (fuell > FUELL_MAX && !process.env.NURMESS) throw new Error(`Kantenradius ${r} mm zu groß für die Kehle am Flare-Beginn: Ausrundung bräuchte ${fuell.toFixed(3)} mm Füllhöhe (höchstens ${FUELL_MAX})`);
}
// Bruchstellen der Bahn, aus der Konstruktion, in der Meridiankoordinate m des Mittelpunkts (Abstand zum Fokus in der Draufsicht; vor dem
// Fokus liegen Mittelpunkt und Fußpunkt auf demselben Strahl). Fußpunkt auf einem glatten Stück bei w mit Steigung P′: m = w − zF + r·P′/√(1 + P′²).
//  - Krümmungssprünge des Seitenprofils (zApex, Verrundungsgrenzen): außen bei w = z − t·h′/√(1 + h′²)
//  - Kehle am Knick (ohne Verrundung): der Fußpunkt bleibt im Knick w*, solange m ∈ [w* − zF + r·sL/√(1+sL²), w* − zF + r·sR/√(1+sR²)]
//    (sL, sR: Steigung der Außenhöhe links und rechts des Knicks)
const mBreaks = [z1, ...(d.fillet ? [d.fillet.zT1, d.fillet.zT2] : [])].map(z => { const q = par(z); return z - del * q.m * q.n - zF; });
if (kx) console.log("Kehle ausgerundet: R", kx.R, "w", kx.wq.toFixed(9), "…", kx.wb.toFixed(9), "Knickwinkel", (Math.asin(kx.sb) * 180 / Math.PI).toFixed(3), "° Füllhöhe", (kx.R / Math.cos(Math.asin(kx.sb) / 2) - kx.R).toExponential(3), "mm m", kx.m0.toFixed(9), "…", kx.m1.toFixed(9));
if (kehle && process.env.ALT) {
  mBreaks.push(kehle.m0, kehle.m1);
  console.log("Kehle (Suche) w*", wStar.toFixed(4), "Steigung links", kehle.sL.toExponential(2), "rechts", kehle.sR.toFixed(4), "→ m", kehle.m0.toFixed(4), "…", kehle.m1.toFixed(4));
}
// Beginn vor dem Throat: Traktrix-Parameter, bei dem der Mittelpunkt bei z = −(r + 2) liegt (Keil und Sektor dort ganz bei z < 0)
const uStart = pieces[0].name === "traktrix" ? (() => { let lo = -3, hi = 0; for (let j = 0; j < 60; j++) { const m = (lo + hi) / 2; (ball(0, m).C[2] < -(r + 2)) ? (lo = m) : (hi = m); } return lo; })() : 0;
if (pieces[0].name !== "traktrix") throw new Error("Prototyp: Wand ohne Traktrix am Throat nicht abgedeckt");
if (kx && !process.env.ALT) mBreaks.push(kx.m0, kx.m1);
const sections = [];
pieces.forEach((p, k) => {
  const N = 200, a0 = k === 0 ? uStart : 0, cuts = [a0];
  const U = i => a0 + (1 - a0) * i / N;
  for (const mb of mBreaks) for (let i = 0; i < N; i++) {
    const b0 = ball(k, U(i)), b1 = ball(k, U(i + 1));
    if (!b0.front || !b1.front || (b0.m < mb) === (b1.m < mb)) continue;
    let lo = U(i), hi = U(i + 1); for (let j = 0; j < 50; j++) { const m = (lo + hi) / 2; ((ball(k, m).m < mb) === (b0.m < mb)) ? (lo = m) : (hi = m); }
    cuts.push((lo + hi) / 2);
  }
  cuts.push(1); cuts.sort((x, y) => x - y);
  for (let i = 0; i + 1 < cuts.length; i++) sections.push({ k, u0: cuts[i], u1: cuts[i + 1], name: `${p.name} ${cuts[i].toFixed(4)}–${cuts[i + 1].toFixed(4)}` });
});
console.log("Abschnitte", sections.map(x => x.name).join(" | "), "w* =", wStar?.toFixed(4));

if (process.env.VERGL) {
  let dC = 0, dT = 0;
  for (const sc of sections) for (let i = 0; i <= 20; i++) { const b = ball(sc.k, sc.u0 + (sc.u1 - sc.u0) * i / 20);
    const cp = [b.C[0], b.C[2]]; let e; try { e = erode(cp[0], cp[1]); } catch { continue; }
    dC = Math.max(dC, Math.abs(e.h - b.C[1])); dT = Math.max(dT, Math.hypot(...e.T.map((v, j) => v - b.T[j]))); }
  console.log("Vergleich Suche gegen exakt: |ΔC_h| max", dC.toExponential(2), "|ΔT| max", dT.toExponential(2));
  process.exit(0);
}
// ═══ Flächenaufbau: Viertel x ≥ 0, h ≥ 0 aus drei Streifen je Abschnitt, gemeinsame Ränder aus denselben Formelpunkten ═══
// Seite:   [S_x, v·C_h, S_z]          v 0 → 1: Mittelebene h = 0 → Berührlinie S
// Rundung: C + r·slerp(N_seite, N_deckel, v)   S → T
// Deckel:  Linie gleicher Höhe von T zur Mittelebene x = 0: vor dem Fokus der Kreis um den Fokus durch T (Höhe dort konstant), hinter dem
//          Fokus (nur wo der Deckel flach ist, geprüft) der Viertelkreis um (0, T_z) durch T; bei T_z = zF fallen beide zusammen.
const zFb = zF;   // Naht des Deckels
function deckPt(b, v) {
  const T = b.T;
  if (T[2] >= zFb) { const rho = Math.hypot(T[0], T[2] - zFb), ph = (1 - v) * Math.atan2(T[0], T[2] - zFb); return [rho * Math.sin(ph), T[1], zFb + rho * Math.cos(ph)]; }
  const ph = (1 - v) * Math.PI / 2;
  return [T[0] * Math.sin(ph), T[1], T[2] + T[0] * Math.cos(ph)];
}
// zusätzliche Bruchstelle: Fußpunkt kreuzt die Fokusnaht (Wechsel der Deckellinien)
const extra = [];
pieces.forEach((p, k) => {
  const a0 = k === 0 ? uStart : 0, N = 200, U = i => a0 + (1 - a0) * i / N, g = u => ball(k, u).T[2] - zFb;
  for (let i = 0; i < N; i++) { if ((g(U(i)) < 0) === (g(U(i + 1)) < 0)) continue; let lo = U(i), hi = U(i + 1); for (let j = 0; j < 60; j++) { const m = (lo + hi) / 2; ((g(m) < 0) === (g(lo) < 0)) ? (lo = m) : (hi = m); } extra.push({ k, u: (lo + hi) / 2 }); }
});
for (const e of extra) { const i = sections.findIndex(sc => sc.k === e.k && sc.u0 < e.u && e.u < sc.u1); if (i >= 0) { const sc = sections[i]; sections.splice(i, 1, { ...sc, u1: e.u, name: `${pieces[sc.k].name} ${sc.u0.toFixed(4)}–${e.u.toFixed(4)}` }, { ...sc, u0: e.u, name: `${pieces[sc.k].name} ${e.u.toFixed(4)}–${sc.u1.toFixed(4)}` }); } }
console.log("Abschnitte mit Fokusnaht:", sections.map(x => x.name).join(" | "));
// flacher Deckel hinter dem Fokus: prüfen statt annehmen
for (const sc of sections) for (let i = 0; i <= 8; i++) { const b = ball(sc.k, sc.u0 + (sc.u1 - sc.u0) * i / 8); if (b.T[2] >= zFb) continue;
  for (let j = 0; j <= 8; j++) { const q = deckPt(b, j / 8), dh = H(q[0], q[2]) - q[1]; if (Math.abs(dh) > 1e-9) throw new Error(`Deckel hinter dem Fokus nicht flach: ${dh.toExponential(2)} bei ${q.map(x => x.toFixed(2))}`); } }
const E3 = (a, b) => new oc.BRepBuilderAPI_MakeEdge(new oc.gp_Pnt(...a), new oc.gp_Pnt(...b)).Edge();

// ═══ Mundende (senkrechte Stirn): Umriss Γ = Stirnstrecke E → M, Bogen um den Fokus M → Scheitel (in M tangential); Kappe h = hcap ═══
const a2m = s.alpha2, nW = [Math.cos(a2m), -Math.sin(a2m)];
if (Math.abs(rimDelta(s.rim, a2m) - a2m) > 1e-12) throw new Error("Prototyp: nur senkrechte Stirn");
if (Math.abs((M[0] * dir[1] - (M[1] - zF) * dir[0])) > 1e-9 * s.arcR) throw new Error("Prototyp: Wand am Mund nicht radial");
if (Math.abs(Math.hypot(M[0], M[1] - zF) - s.arcR) > 1e-9) throw new Error("Prototyp: Mundbogen nicht um den Fokus durch M");
const Emd = [M[0] + t * nW[0], M[1] + t * nW[1]], hcap = d.hMouth / 2 + t, apexZ = zF + s.arcR;
/** > 0: jenseits von Γ (Draufsicht). Seitlich der Geraden F–M (lateral ≥ 0): Abstand jenseits der Stirn, sonst jenseits des Bogens. */
const beyond = (x, z) => { const lat = (x - M[0]) * nW[0] + (z - M[1]) * nW[1]; return lat >= 0 ? (x - M[0]) * dir[0] + (z - M[1]) * dir[1] : Math.hypot(x, z - zF) - s.arcR; };
const kG = pieces.findIndex(p => p.name === "gerade");
const uM = ((M[0] - T0[0]) * dir[0] + (M[1] - T0[1]) * dir[1]) / len;   // W = M
if (process.env.MUNDDBG) {
  const tc = u => ball(kG, u).T[1] - hcap;
  let uT = null; for (let i = 0; i < 2000; i++) { const a = i / 2000, b2 = (i + 1) / 2000; if (tc(a) < 0 && tc(b2) >= 0) { uT = bisect(tc, a, b2, "T Kappe"); break; } }
  const bM = ball(kG, uM);
  console.log("MUNDDBG u_M", uM.toFixed(6), "T erreicht Kappe bei u", uT?.toFixed(6), "| bei u_M: C", bM.C.map(x => x.toFixed(3)).join(" "), "T", bM.T.map(x => x.toFixed(3)).join(" "), "m", bM.m.toFixed(4), "arcR", s.arcR.toFixed(4));
  console.log("MUNDDBG Abschnitte gerade:", sections.filter(x => x.k === kG).map(x => x.u0.toFixed(6) + "–" + x.u1.toFixed(6)).join(" | "), "mBreaks", mBreaks.map(x => x.toFixed(4)).join(" "));
  for (const th of [0, 0.25, 0.5, 0.75, 1]) { const ff = u => { const b = ball(kG, u); return at(b, r, slerp(b.Ns, b.Nt, th)); };
    void 0; console.log("MUNDDBG θ", th, "bei u_M: Punkt", ff(uM).map(x => x.toFixed(3)).join(" "), "jenseits Γ", beyond(ff(uM)[0], ff(uM)[2]).toFixed(4), "über Kappe", (ff(uM)[1] - hcap).toFixed(4)); }
  process.exit(0);
}
// Endstück: der letzte Abschnitt muss alle Enden enthalten – die Seite endet bei u_M (Stirn), die Rundung oben an der Kappe, sobald T sie
// erreicht (bei r < t schon vor dem Mund), unten an Γ. Bruchstelle in u_M (bis auf Rundung) ist dieselbe Stelle (t = r: zApex − zF = arcR).
{
  const sl = sections.at(-1);
  if (sl.k !== kG) throw new Error("Prototyp: letzter Abschnitt nicht auf der Geraden");
  if (Math.abs(sl.u0 - uM) <= 1e-12) { sl.u0 = uM; const pv = sections.at(-2); if (pv && pv.k === kG) pv.u1 = uM; }
}
const uT = (() => { const sl = sections.at(-1), g = u => ball(kG, u).T[1] - hcap;
  if (!(g(sl.u0) < 0)) throw new Error("Prototyp: T erreicht die Kappe vor dem letzten Abschnitt (Bruchstelle hinter dem Kappenschnitt)");
  return bisect(g, sl.u0, 1, "Deckel erreicht die Kappe"); })();
if (!(sections.at(-1).u0 <= uM)) throw new Error(`Prototyp: Bruchstelle zwischen Mund und Enden (u ${sections.at(-1).u0} > u_M ${uM})`);
console.log("Mund: u_M", uM.toFixed(12), "T an der Kappe u", uT.toFixed(6), "letzter Abschnitt ab", sections.at(-1).u0.toFixed(6), "E", Emd.map(v => v.toFixed(3)).join(" "), "hcap", hcap);
sections.forEach(sc => { sc.name = `${pieces[sc.k].name} ${sc.u0.toFixed(4)}–${sc.u1.toFixed(4)}`; });
console.log("Abschnitte (mit Mund):", sections.map(x => x.name).join(" | "));
const secs = sections, last = secs.length - 1;
const gk = (sc, u) => ball(sc.k, sc.u0 + (sc.u1 - sc.u0) * u);
const bis01 = (g, what) => bisect(g, 0, 1, what);
const locM = (uM - secs[last].u0) / (secs[last].u1 - secs[last].u0);   // u_M im letzten Abschnitt (0 bei t = r)
const sideInLast = locM > 0;
// Rundung: Stelle u im letzten Abschnitt, wo der Punkt bei Querparameter θ (0 … 1 zwischen N_s und N_t) Γ bzw. die Kappe erreicht
const filletPt = (b, th) => at(b, r, slerp(b.Ns, b.Nt, th));
const endGamma = th => th === 0 ? locM : bis01(u => { const p = filletPt(gk(secs[last], u), th); return beyond(p[0], p[2]); }, "Rundung erreicht Γ");
const endCap = th => bis01(u => filletPt(gk(secs[last], u), th)[1] - hcap, "Rundung erreicht die Kappe");
// θ_c: dort erreicht die Rundung Γ genau in der Kappenhöhe
const thc = bisect(th => filletPt(gk(secs[last], endGamma(th)), th)[1] - hcap, 1e-9, 1 - 1e-9, "θ_c");
{ const p = filletPt(gk(secs[last], endGamma(thc)), thc), lat = (p[0] - M[0]) * nW[0] + (p[2] - M[1]) * nW[1];
  console.log("θ_c", thc.toFixed(9), "P_c", p.map(v => v.toFixed(4)).join(" "), "seitlich von M", lat.toFixed(4));
  if (!(lat > 0)) throw new Error("Prototyp: Rundung trifft Γ jenseits von M (Bogen)"); }
// Throat: erster Abschnitt beginnt je Querparameter in z = 0
const startZ0 = F => bis01(u => F(gk(secs[0], u))[2], "Throat z = 0");
const strips2 = [
  { name: "Seite", F: (b, v) => [b.C[0] + r * b.Ns[0], v * b.C[1], b.C[2] + r * b.Ns[2]], end: () => locM },
  // v = 0 ist die Berührlinie S: sie endet am Anfang des letzten Abschnitts (u_M), aus der Konstruktion
  { name: "Rundung unten", F: (b, v) => filletPt(b, v * thc), end: v => endGamma(v * thc) },
  { name: "Rundung oben", F: (b, v) => filletPt(b, thc + v * (1 - thc)), end: v => endCap(thc + v * (1 - thc)) },
];
const ends = new Map();
const uOf = (si, k, w, v) => {
  if (si !== 0 && si !== last) return w;
  const key = si + ":" + k + ":" + v;
  if (!ends.has(key)) ends.set(key, si === 0 ? startZ0(b => strips2[k].F(b, v)) : strips2[k].end(v));
  const e = ends.get(key);
  return si === 0 ? e + w * (1 - e) : w * e;
};
// ── Deckel als angepasster Streifen (wie die Rundung, gleiches Gitter in Längsrichtung: die T-Kante ist für Rundung und Deckel dieselbe
// Kurve). Vor dem Fokus ist der Deckel eine Drehfläche um die Fokusachse: Linie gleicher Höhe von T zur Mittelebene x = 0 ist der Kreis
// um die Achse durch T. Streifen nur ab dem Ende des flachen Teils (w_flat); der flache Teil bleibt eine Ebene.
const Tw = b => zF + Math.hypot(b.T[0], b.T[2] - zF);   // Meridian-Abstand + zF des Fußpunkts (vor dem Fokus)
const Tat = si => gk(secs[si], si === last ? uOf(si, 2, 1, 1) : 1);   // Fußpunkt am Ende des Abschnitts si
const wFlat = kx ? kx.wq : d.fillet.zT1, hFlat = h0 + t;
const iFlat = (() => { const i = secs.findIndex((_, si) => { const b = Tat(si); return b.T[2] >= zF && Math.abs(Tw(b) - wFlat) < 1e-9; });
  if (i < 0) throw new Error(`Deckel: keine Abschnittsgrenze am Ende des flachen Teils (w ${wFlat})`); return i; })();
strips2.push({ name: "Deckel", F: deckPt, end: () => endCap(1) });
// Streifen nur, wenn T im Meridian streng vorwärts läuft (sonst überdeckt sich der Deckel): prüfen statt annehmen
{ let minStep = Infinity, where = "";
  for (let si = iFlat + 1; si <= last; si++) { const uE = si === last ? uOf(si, 3, 1, 0) : 1; let prev = null;
    for (let i = 0; i <= 400; i++) { const b = gk(secs[si], uE * i / 400), w = Tw(b);
      if (b.T[2] < zF) throw new Error(`Deckel: Fußpunkt hinter dem Fokus in ${secs[si].name}`);
      if (prev !== null && w - prev < minStep) { minStep = w - prev; where = `${secs[si].name} u ${(uE * i / 400).toFixed(4)}`; } prev = w; } }
  console.log("Deckel-Streifen: Abschnitte", iFlat + 1, "…", last, "kleinster Meridian-Schritt von T", minStep.toExponential(3), "mm bei", where);
  if (!(minStep > 0)) throw new Error("Deckel: T läuft im Meridian nicht streng vorwärts"); }
const Fs = strips2.map((st, k) => secs.map((sc, si) => k === 3 && si <= iFlat
  ? (w, v) => { const T = gk(sc, uOf(si, 2, w, 1)).T; return [T[0] - v, T[1], T[2]]; }   // Platzhalter (flacher Teil: Ebene), nicht verwendet
  : (w, v) => st.F(gk(sc, uOf(si, k, w, v)), v)));
if (process.env.KEHLE) {
  // Kanalfläche der Kugeln (Radius r, Mittelpunkte C(s)): regulär, solange 1 − r·κ·(N·n_H) > 0 (n_H Hauptnormale der Bahn, N Richtung
  // auf dem Kennkreis). Dazu: Punkte der Rundung, die in einer anderen Kugel der Bahn liegen (dann nicht Rand des Körpers).
  const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], nrm = a => Math.hypot(...a);
  const mOf = b => Math.hypot(b.C[0], b.C[2] - zF);
  const kSec = secs.map((sc, si) => si).filter(si => { const b0 = gk(secs[si], 0), b1 = gk(secs[si], 1); return Math.max(mOf(b0), mOf(b1)) > kx.m0 - 3 && Math.min(mOf(b0), mOf(b1)) < kx.m1 + 3; });
  console.log("Kehle m", kx.m0.toFixed(6), "…", kx.m1.toFixed(6), "w", kx.wq.toFixed(6), "…", kx.wb.toFixed(6), "| Abschnitte", kSec.map(si => secs[si].name).join(" | "));
  // dichte Bahn über die betroffenen Abschnitte (für die Überdeckung)
  const path = [];
  for (const si of kSec) for (let i = 0; i <= 2000; i++) { const b = gk(secs[si], i / 2000); path.push({ si, u: i / 2000, C: b.C, m: mOf(b) }); }
  let sAcc = 0; path.forEach((q, i) => { if (i) sAcc += nrm(sub(q.C, path[i - 1].C)); q.s = sAcc; });
  const sAt = (si, u) => { const b = gk(secs[si], u); let best = path[0], dm = Infinity; for (const q of path) { const dd = nrm(sub(q.C, b.C)); if (dd < dm) { dm = dd; best = q; } } return best.s; };
  for (const si of kSec) {
    const sc = secs[si], du = 1e-3, rows = [];
    for (let i = 1; i < 100; i++) {
      const u = i / 100, bm = gk(sc, u - du), b = gk(sc, u), bp = gk(sc, u + du);
      const d1 = sub(bp.C, bm.C).map(x => x / (2 * du)), d2 = bp.C.map((x, k) => (x - 2 * b.C[k] + bm.C[k]) / (du * du));
      const sp = nrm(d1), tu = d1.map(x => x / sp), kv = sub(d2, tu.map(x => x * dot(d2, tu))).map(x => x / (sp * sp)), kap = nrm(kv);
      let fmin = Infinity, thMin = 0;
      for (let j = 0; j <= 100; j++) { const N = slerp(b.Ns, b.Nt, j / 100), f = 1 - r * dot(kv, N); if (f < fmin) { fmin = f; thMin = j / 100; } }
      rows.push({ u, m: mOf(b), kap, fmin, thMin, NsNt: dot(b.Ns, b.Nt), CdNt: dot(tu, b.Nt), CdNs: dot(tu, b.Ns) });
    }
    const worst = rows.reduce((a, q) => q.fmin < a.fmin ? q : a);
    console.log(`${sc.name.padEnd(26)} Länge ${(sAt(si, 1) - sAt(si, 0)).toFixed(4)} mm | r·κ ${Math.min(...rows.map(q => r * q.kap)).toFixed(4)} … ${Math.max(...rows.map(q => r * q.kap)).toFixed(4)} | min(1 − r κ N·n) ${worst.fmin.toFixed(5)} bei u ${worst.u.toFixed(2)} θ ${worst.thMin.toFixed(2)} | Ns·Nt ${Math.min(...rows.map(q => q.NsNt)).toExponential(1)}…${Math.max(...rows.map(q => q.NsNt)).toExponential(1)} | C′·Nt max ${Math.max(...rows.map(q => Math.abs(q.CdNt))).toExponential(1)} C′·Ns max ${Math.max(...rows.map(q => Math.abs(q.CdNs))).toExponential(1)}`);
    if (process.env.KEHLE === "2") rows.filter((_, i) => i % 10 === 4).forEach(q => console.log(`   u ${q.u.toFixed(2)} m ${q.m.toFixed(5)} r·κ ${(r * q.kap).toFixed(5)} min f ${q.fmin.toFixed(5)} θ ${q.thMin.toFixed(2)}`));
  }
  // Überdeckung: Rundungspunkt p(s, θ) liegt in einer Kugel C(s′) mit |p − C(s′)| < r
  let nCov = 0, nAll = 0, depth = 0, box = null;
  for (const si of kSec) for (let i = 0; i <= 200; i++) { const u = i / 200, b = gk(secs[si], u), s0 = sAt(si, u);
    for (let j = 0; j <= 40; j++) { const th = j / 40, p = filletPt(b, th); nAll++;
      let dm = Infinity; for (const q of path) if (Math.abs(q.s - s0) > 1e-6) dm = Math.min(dm, nrm(sub(p, q.C)));
      if (dm < r - 1e-7) { nCov++; depth = Math.max(depth, r - dm);
        box = box ? { s0: Math.min(box.s0, s0), s1: Math.max(box.s1, s0), t0: Math.min(box.t0, th), t1: Math.max(box.t1, th), m0: Math.min(box.m0, mOf(b)), m1: Math.max(box.m1, mOf(b)) } : { s0, s1: s0, t0: th, t1: th, m0: mOf(b), m1: mOf(b) }; } } }
  console.log("Überdeckt:", nCov, "von", nAll, "Rundungspunkten, größte Tiefe", depth.toExponential(3), "mm", box ? `Bahn s ${box.s0.toFixed(4)}…${box.s1.toFixed(4)} mm (von ${sAcc.toFixed(3)}), θ ${box.t0.toFixed(3)}…${box.t1.toFixed(3)}, m ${box.m0.toFixed(4)}…${box.m1.toFixed(4)}` : "");
  process.exit(0);
}
if (process.env.FALTE3) {
  // Ausmaß der Faltung: je θ entlang der Bahn (Abschnitte 1–3) die Lage in Bahnrichtung (C′ in der Kehle); Rücklauf = größter Abfall
  const sc2 = secs[2], b0 = gk(sc2, 0), b1 = gk(sc2, 1), tg = b1.C.map((x, k) => x - b0.C[k]), tl = Math.hypot(...tg), tu = tg.map(x => x / tl);
  const neg = [];
  for (let j = 0; j <= 40; j++) { const th = j / 40; let best = -Infinity, back = 0, where = null;
    for (const si of [1, 2, 3]) for (let i = 0; i <= 400; i++) { const p = filletPt(gk(secs[si], i / 400), th), s1 = p[0] * tu[0] + p[1] * tu[1] + p[2] * tu[2];
      if (s1 > best) best = s1; else if (best - s1 > back) { back = best - s1; where = [si, i / 400]; } }
    if (back > 1e-9) neg.push(`θ ${th.toFixed(3)}: Rücklauf ${back.toExponential(2)} mm (Abschnitt ${where[0]}, u ${where[1].toFixed(3)})`); }
  console.log(neg.length ? neg.join("\n") : "kein Rücklauf");
  process.exit(0);
}
if (process.env.FALTE2) {
  const sc = secs[+process.env.FALTE2];
  for (let i = 0; i <= 10; i++) { const u = i / 10, b = gk(sc, u); console.log(u.toFixed(2), "C", b.C.map(x => x.toFixed(5)).join(" "), "Ns", b.Ns.map(x => x.toFixed(5)).join(" "), "Nt", b.Nt.map(x => x.toFixed(5)).join(" "), "T", b.T.map(x => x.toFixed(5)).join(" "), "Ns·Nt", (b.Ns[0] * b.Nt[0] + b.Ns[1] * b.Nt[1] + b.Ns[2] * b.Nt[2]).toFixed(5)); }
  process.exit(0);
}
if (process.env.FALTE) {
  // Orientierung der Rundung C + r·slerp(N_s, N_t, θ) über (σ, θ): det = (∂F/∂σ × ∂F/∂θ) · u, u = (F − C)/r
  for (const sc of secs) {
    let mn = Infinity, mx = -Infinity, at0 = null;
    for (let i = 0; i <= 40; i++) for (let j = 0; j <= 10; j++) {
      const u = i / 40, th = j / 10, du = 1e-6, dth = 1e-6;
      const f = (uu, tt) => filletPt(gk(sc, Math.min(1, Math.max(0, uu))), Math.min(1, Math.max(0, tt)));
      const p = f(u, th), b = gk(sc, u);
      const fu = (u < 1 ? f(u + du, th) : p).map((x, k) => (x - (u < 1 ? p : f(u - du, th))[k]) / du * (sc.u1 - sc.u0));
      const ft = (th < 1 ? f(u, th + dth) : p).map((x, k) => (x - (th < 1 ? p : f(u, th - dth))[k]) / dth);
      const cr = [fu[1] * ft[2] - fu[2] * ft[1], fu[2] * ft[0] - fu[0] * ft[2], fu[0] * ft[1] - fu[1] * ft[0]];
      const uu = p.map((x, k) => (x - b.C[k]) / r), det = cr[0] * uu[0] + cr[1] * uu[1] + cr[2] * uu[2];
      if (det < mn) { mn = det; at0 = [u, th]; } mx = Math.max(mx, det);
    }
    console.log(sc.name.padEnd(26), "det min", mn.toExponential(2), "bei u,θ", at0.map(x => x.toFixed(3)).join(","), "max", mx.toExponential(2));
  }
  process.exit(0);
}
// Glattheit der Rundung: Kanalfläche der Kugeln (Radius r, Mittelpunkte C) ist regulär, solange 1 − r·κ·(N·n_H) > 0 auf dem ganzen Bogen
// (κ, n_H: Krümmung und Hauptnormale der Mittelpunktsbahn). Sonst faltet sie sich: Kantenradius zu groß für die Wand bzw. die Kehle.
{
  const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], nrm = a => Math.hypot(...a);
  let worst = { f: Infinity };
  secs.forEach(sc => { const du = 1e-3;
    for (let i = 1; i < 100; i++) { const u = i / 100, bm = gk(sc, u - du), b = gk(sc, u), bp = gk(sc, u + du);
      const d1 = sub(bp.C, bm.C).map(x => x / (2 * du)), d2 = bp.C.map((x, k) => (x - 2 * b.C[k] + bm.C[k]) / (du * du));
      const sp = nrm(d1), tu = d1.map(x => x / sp), kv = sub(d2, tu.map(x => x * dot(d2, tu))).map(x => x / (sp * sp));
      for (let j = 0; j <= 50; j++) { const f = 1 - r * dot(kv, slerp(b.Ns, b.Nt, j / 50)); if (f < worst.f) worst = { f, sc: sc.name, u, th: j / 50, C: b.C }; } } });
  console.log("Glattheit der Rundung: min", worst.f.toFixed(4), "in", worst.sc, "u", worst.u.toFixed(2), "θ", worst.th.toFixed(2), "C", worst.C.map(x => x.toFixed(2)).join(" "));
  if (process.env.NURMESS) { console.log("MESS", JSON.stringify({ fall: c, t, r, R: kx?.R, fuell: kx ? kx.R / Math.cos(Math.asin(kx.sb) / 2) - kx.R : null, laenge: kx ? kx.wb - kx.wq : null, glatt: worst.f, wo: worst.sc })); process.exit(0); }
  if (!(worst.f > 0)) throw new Error(`Kantenradius ${r} mm zu groß: die Rundung faltet sich bei z ${worst.C[2].toFixed(1)} mm${kx && Math.hypot(worst.C[0], worst.C[2] - zF) >= kx.m0 - 1e-9 && Math.hypot(worst.C[0], worst.C[2] - zF) <= kx.m1 + 1e-9 ? " (Kehle am Flare-Beginn; kleinerer Radius oder Profilverrundung)" : ""}`);
}
if (process.env.KNICK) {
  const sc = secs.find(x => x.name.startsWith(process.env.KNICK));
  console.log("KNICK", sc.name, "Kehle m", kx?.m0, kx?.m1, "zq", kx?.zq, "wq", kx?.wq, "wb", kx?.wb, "R", kx?.R);
  let prev = null;
  for (let i = 0; i <= 40; i++) { const u = i / 40, b = gk(sc, u), e = erodeCore(b.C[0], b.C[2]);
    const sl = prev ? (b.C[1] - prev.C[1]) / Math.hypot(b.C[0] - prev.C[0], b.C[2] - prev.C[2]) : 0;
    console.log(u.toFixed(3), "m", b.m.toFixed(5), "C_h", b.C[1].toFixed(6), "Steigung", sl.toFixed(5), e.inKehle ? "Kehle" : "", "T", b.T.map(x => x.toFixed(4)).join(" ")); prev = b; }
  process.exit(0);
}
if (process.env.FITDBG) {
  for (let k = 0; k < Fs.length; k++) for (let m = 0; m < secs.length; m++) {
    try { const f = S.fitPatches([[Fs[k][m]]], [[0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1]], [[0, 0.25, 0.5, 0.75, 1]]); console.log("FITDBG", strips2[k].name, secs[m].name, "ok", JSON.stringify(f.gitter)); }
    catch (e) { console.log("FITDBG", strips2[k].name, secs[m].name, "FEHLER", e.message);
      for (const v of [0, 0.25, 0.5, 0.75, 1]) console.log("   v", v, "Ende u", uOf(m, k, 1, v).toFixed(9), "Punkte w=0,0.5,1:", [0, 0.5, 1].map(w => Fs[k][m](w, v).map(x => x.toFixed(4)).join(" ")).join(" | ")); }
  }
  process.exit(0);
}
const tF = Date.now();
const fit = S.fitPatches(Fs, secs.map(() => [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1]), strips2.map(() => [0, 0.25, 0.5, 0.75, 1]), EPS_FORM);
console.log("Flächen angepasst: maxDev", fit.maxDev.toExponential(2), "Gitter", JSON.stringify(fit.gitter), "Zeit", Date.now() - tF, "ms");
const [SS, RL, RH, DK] = fit.surfaces;
const sh_ = sf => sf.get ? sf.get() : sf;
const edgeOf = (curve, a, b) => a === undefined ? new oc.BRepBuilderAPI_MakeEdge(curve).Edge() : new oc.BRepBuilderAPI_MakeEdge(curve, a, b).Edge();
const isoU = (sf, u) => edgeOf(sh_(sf).UIso(u)), isoV = (sf, v) => edgeOf(sh_(sf).VIso(v));
const P3v = p => new oc.gp_Pnt(...p);
const vEnd = (e, first) => { const ad = new oc.BRepAdaptor_Curve(e), p = ad.Value(first ? ad.FirstParameter() : ad.LastParameter()); return [p.X(), p.Y(), p.Z()]; };
const nonDeg = e => { const ad = new oc.BRepAdaptor_Curve(e), a = ad.Value(ad.FirstParameter()), m = ad.Value((ad.FirstParameter() + ad.LastParameter()) / 2), b = ad.Value(ad.LastParameter()); return a.Distance(m) + m.Distance(b) > 1e-9; };
const quarter = [];
// Seite: bis u_M; bei t = r beginnt der letzte Abschnitt dort und ist für die Seite leer
(sideInLast ? SS : SS.slice(0, last)).forEach(sf => quarter.push(S.faceOfSurface(sf)));
RL.forEach(sf => quarter.push(S.faceOfSurface(sf)));
RH.forEach(sf => quarter.push(S.faceOfSurface(sf)));
// ── Deckel ──
const Tstart = gk(secs[0], uOf(0, 2, 0, 1)).T;
const Tchain = RH.map(sf => isoV(sf, 1));   // T-Kanten je Abschnitt (Rundung oben bei v = 1, = Deckel bei v = 0)
const circ = (w, h, phi0, phi1) => {   // exakter Kreisbogen um die Fokusachse in Höhe h, Winkel φ (von +z zu +x)
  const ax = new oc.gp_Ax2(new oc.gp_Pnt(0, h, zF), new oc.gp_Dir(0, 1, 0), new oc.gp_Dir(0, 0, 1));
  const c = new oc.gp_Circ(ax, w - zF);
  // gp_Circ in der Ebene mit Normale +y, x-Richtung +z: Punkt(φ) = F + R(cos φ·z + sin φ·(y × z)) = F + R(cos φ·z + sin φ·x)
  return new oc.BRepBuilderAPI_MakeEdge(c, Math.min(phi0, phi1), Math.max(phi0, phi1)).Edge();
};
const wire = es => { const l = new oc.NCollection_List_TopoDS_Shape(); es.forEach(e => l.Append(e)); const w = new oc.BRepBuilderAPI_MakeWire(); w.Add(l); if (!w.IsDone()) throw new Error("Draht nicht geschlossen"); return w.Wire(); };
const planeFace = es => { const f = new oc.BRepBuilderAPI_MakeFace(wire(es), true); if (!f.IsDone()) throw new Error("ebene Fläche gescheitert"); return f.Face(); };
// flacher Teil (Ebene h = h0 + t): Throat-Strecke, T-Kette, Anfang des Deckel-Streifens (Kreis bei w_flat, aus dem Streifen), Mittellinie
const dStart = isoU(DK[iFlat + 1], 0);
quarter.push(planeFace([E3(Tstart, [0, hFlat, 0]), E3([0, hFlat, 0], vEnd(dStart, false)), ...Tchain.slice(0, iFlat + 1), dStart]));
DK.slice(iFlat + 1).forEach(sf => quarter.push(S.faceOfSurface(sf)));
const dEnd = isoU(DK[last], 1), wCapPt = vEnd(dEnd, false);
console.log("Deckel: flach bis w", wFlat.toFixed(6), "Abschnitt", iFlat, "Streifen", last - iFlat, "Kappe bei", wCapPt.map(x => x.toFixed(6)).join(" "));
// ── Mundende ──
const pC = vEnd(isoU(RL[last], 1), false), Mlo = [M[0], 0, M[1]], Mhi = [M[0], hcap, M[1]];
const sideEnd = isoU(SS[sideInLast ? last : last - 1], 1);   // senkrechte Kante bei E
const Elo = [Emd[0], 0, Emd[1]];
quarter.push(planeFace([sideEnd, isoU(RL[last], 1), E3(pC, Mhi), E3(Mhi, Mlo), E3(Mlo, Elo)].filter(nonDeg)));
// Zylinder um die Fokusachse, Scheitel → M (exakt: senkrechte Strecke am Scheitel gedreht)
const phiM = Math.atan2(M[0], M[1] - zF);
const cyl = new oc.BRepPrimAPI_MakeRevol(E3([0, 0, apexZ], [0, hcap, apexZ]), new oc.gp_Ax1(new oc.gp_Pnt(0, 0, zF), new oc.gp_Dir(0, 1, 0)), phiM, false).Shape();
quarter.push(oc.TopoDS.Face(kit.parts(cyl, "TopAbs_FACE")[0]));
// Kappe h = hcap
quarter.push(planeFace([isoU(RH[last], 1), dEnd, E3(wCapPt, [0, hcap, apexZ]), circ(s.arcR + zF, hcap, 0, phiM), E3(Mhi, pC)].filter(nonDeg)));
// Throat-Deckel z = 0 (ganz, alle Viertel)
const throatEdges = [isoU(SS[0], 0), isoU(RL[0], 0), isoU(RH[0], 0), E3(Tstart, [0, hFlat, 0])].filter(nonDeg);
const capThroat = S.capOf(throatEdges.flatMap(e => S.fourQuarters(e)));
const faces = [...quarter.flatMap(f => S.fourQuarters(f)), capThroat];
{
  const sw = new oc.BRepBuilderAPI_Sewing(1e-7, true, true, true, false); faces.forEach(f => sw.Add(f)); sw.Perform(kit.P);
  console.log("Nähen: Flächen", faces.length, "freie Kanten", sw.NbFreeEdges(), "mehrfach", sw.NbMultipleEdges(), "entartet", sw.NbDegeneratedShapes());
  for (let i = 1; i <= Math.min(12, sw.NbFreeEdges()); i++) { const e = sw.FreeEdge(i), a = vEnd(e, true), b = vEnd(e, false); console.log("  frei", a.map(x => x.toFixed(3)).join(" "), "→", b.map(x => x.toFixed(3)).join(" ")); }
}
const show = (n, sh) => { const rp = kit.report(sh); console.log(c, n.padEnd(12), "gültig", rp.valid, "Solids", rp.solids, "Vol", rp.volume.toFixed(1), "Flächen", kit.parts(sh, "TopAbs_FACE").length); return rp; };
const outerR = S.solidOf(faces); show("außen", outerR);
const rb = buildRadial(kit, d);
show("außen scharf", rb.outer);
const bodyR = kit.cut(outerR, rb.air()); show("ergebnis", bodyR);
const vtx = p => new oc.BRepBuilderAPI_MakeVertex(new oc.gp_Pnt(...p)).Vertex();
const inside = (sh, p) => { const so = kit.parts(sh, "TopAbs_SOLID"); if (so.length !== 1) throw new Error(`Prüfpunkte: ${so.length} Körper`); return new oc.BRepExtrema_DistShapeShape(vtx(p), so[0]).InnerSolution(); };
{
  let bad = 0, n = 0;
  for (const sc of secs.slice(1, -1)) for (let i = 1; i < 8; i++) { const b = gk(sc, i / 8); if (b.C[2] < 1 || Math.hypot(b.C[0], b.C[2] - zF) > s.arcR - r) continue;
    const dg = [0, 1, 2].map(j => (b.Ns[j] + b.Nt[j]) / Math.SQRT2);
    for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) { const m = p => [sx * p[0], sy * p[1], p[2]];
      n += 2; if (!inside(bodyR, m(at(b, r * 0.5, dg)))) bad++; if (inside(bodyR, m(at(b, r, [0, 1, 2].map(j => b.Ns[j] + b.Nt[j]))))) bad++; } }
  console.log("Prüfpunkte:", n - bad, "von", n, "richtig");
}
console.log("Zeit gesamt", Date.now() - time0, "ms");
// ── Toleranzen ehrlich: aus der Messung (Weg B) ──
const truthfulTolerances = (() => {
  // größte Abweichung Raumkurve ↔ Fläche(Parameterkurve) einer Kante auf einer ihrer Flächen
  const devOf = (e, f) => { const a3 = new oc.BRepAdaptor_Curve(e), a2 = new oc.BRepAdaptor_Curve(e, f), u0 = a3.FirstParameter(), u1 = a3.LastParameter(), dAt = u => a3.Value(u).Distance(a2.Value(u));
    let dev = 0, at = u0; for (let k = 0; k <= 4000; k++) { const u = u0 + (u1 - u0) * k / 4000, dd = dAt(u); if (dd > dev) { dev = dd; at = u; } }
    let lo = Math.max(u0, at - (u1 - u0) / 4000), hi = Math.min(u1, at + (u1 - u0) / 4000);
    for (let k = 0; k < 80; k++) { const m1 = lo + (hi - lo) * 0.382, m2 = lo + (hi - lo) * 0.618; (dAt(m1) > dAt(m2)) ? (hi = m2) : (lo = m1); }
    return Math.max(dev, dAt((lo + hi) / 2)); };
  /** Kanten, deren Raumkurve weiter als ihre Toleranz von einer ihrer Flächen (über die Parameterkurve) abweicht: Toleranz von OCC
   * neu rechnen lassen (BRepLib.UpdateEdgeTol, Radius der Röhre um alle Darstellungen der Kante). Gefunden wird mit der eigenen dichten
   * Messung (gleicher Parameter, verfeinert am Maximum); die Toleranz kommt aus OCC, nicht aus einem eingestellten Wert. */
  const fix = (name, sh) => {
    const need = new Map();   // Kante (TShape) → größte Abweichung
    for (const fs of kit.parts(sh, "TopAbs_FACE")) { const f = oc.TopoDS.Face(fs);
      for (const es of kit.parts(f, "TopAbs_EDGE")) { const e = oc.TopoDS.Edge(es), dv = devOf(e, f);
        if (dv > oc.BRep_Tool.Tolerance(e)) { const k = [...need.keys()].find(x => x.IsSame(e)); need.set(k ?? e, Math.max(need.get(k) ?? 0, dv)); } } }
    console.log(name, "Kanten über Toleranz:", need.size);
    for (const [e, dv] of need) console.log("   Abw.", dv.toExponential(4), "Tol", oc.BRep_Tool.Tolerance(e).toExponential(4));
    const tmax = Math.max(...kit.parts(sh, "TopAbs_EDGE").map(x => oc.BRep_Tool.Tolerance(oc.TopoDS.Edge(x))));
    console.log(name, "größte Kantentoleranz", tmax.toExponential(3), "exakt gültig danach", new oc.BRepCheck_Analyzer(sh, true, false, true).IsValid(), "normal gültig", new oc.BRepCheck_Analyzer(sh, true, false).IsValid());
  };
  return fix;
})();
const tTol = Date.now();
truthfulTolerances("ergebnis", bodyR);
console.log("Toleranzen: Zeit", Date.now() - tTol, "ms");
if (process.env.EXAKT === "mess") {
  // Kurzbericht: exakte Prüfung im Speicher und nach STEP hin und zurück, Dateigröße, Zeit (nur Außenkörper: der Kanal kommt aus radial.js)
  const tBau = Date.now() - time0;
  const sum = sh => { const an = new oc.BRepCheck_Analyzer(sh, true, false, true); let nb = 0, worst = 0;
    kit.parts(sh, "TopAbs_FACE").forEach(fs => { if (an.IsValid(fs)) return; nb++; const f = oc.TopoDS.Face(fs);
      for (const es of kit.parts(f, "TopAbs_EDGE")) { const e = oc.TopoDS.Edge(es), a3 = new oc.BRepAdaptor_Curve(e), a2 = new oc.BRepAdaptor_Curve(e, f), u0 = a3.FirstParameter(), u1 = a3.LastParameter();
        for (let k = 0; k <= 1000; k++) { const u = u0 + (u1 - u0) * k / 1000; worst = Math.max(worst, a3.Value(u).Distance(a2.Value(u)) - oc.BRep_Tool.Tolerance(e)); } } });
    return { gueltig: an.IsValid(sh), flaechenUngueltig: nb, ueberTolMax: worst }; };
  const sO = kit.stepText(outerR, "o.step"), sB = kit.stepText(bodyR, "b.step");
  console.log("MESS", JSON.stringify({ fall: c, eps: EPS_FORM, bauzeit_s: tBau / 1000, fitGitter: fit.gitter, stepKB_aussen: Math.round(sO.length / 1024), stepKB_koerper: Math.round(sB.length / 1024),
    speicher_aussen: sum(outerR), rueck_aussen: sum(kit.readStep(sO)), speicher_koerper: sum(bodyR), rueck_koerper: sum(kit.readStep(sB)) }));
  process.exit(0);
}
if (process.env.EXAKT) {
  // Exakte Prüfung Kurve-auf-Fläche (BRepLib_CheckCurveOnSurface über BRepCheck_Analyzer); je ungültiger Kante: Flächenart, eigene dichte
  // Messung des Abstands Raumkurve ↔ Fläche(Parameterkurve) bei gleichem Parameter, Kantentoleranz
  const pr = (name, sh) => {
    const an = new oc.BRepCheck_Analyzer(sh, true, false, true);
    const faces = kit.parts(sh, "TopAbs_FACE"), bad = [];
    faces.forEach((fs, fi) => { const f = oc.TopoDS.Face(fs);
      for (const es of kit.parts(f, "TopAbs_EDGE")) { const e = oc.TopoDS.Edge(es);
        if (an.IsValid(e)) continue;
        const ad3 = new oc.BRepAdaptor_Curve(e), ad2 = new oc.BRepAdaptor_Curve(e, f), a0 = ad3.FirstParameter(), a1 = ad3.LastParameter();
        let dev = 0, at = 0; for (let k = 0; k <= 2000; k++) { const u = a0 + (a1 - a0) * k / 2000, d = ad3.Value(u).Distance(ad2.Value(u)); if (d > dev) { dev = d; at = u; } }
        const st = oc.BRep_Tool.Surface(f), stype = st.get().DynamicType().get().Name(), p = ad3.Value(at);
        bad.push(`${stype.padEnd(28)} Fläche ${fi} Abw. ${dev.toExponential(3)} Tol ${oc.BRep_Tool.Tolerance(e).toExponential(3)} bei ${[p.X(), p.Y(), p.Z()].map(x => x.toFixed(2)).join(" ")}`);
      } });
    const cnt = ty => kit.parts(sh, ty).filter(x => !an.IsValid(x)).length;
    console.log("EXAKT", name.padEnd(10), "gültig (exakt)", an.IsValid(sh), "| ungültige Kante/Fläche-Paare", bad.length, "| ungültig: Ecken", cnt("TopAbs_VERTEX"), "Kanten", cnt("TopAbs_EDGE"), "Drähte", cnt("TopAbs_WIRE"), "Flächen", cnt("TopAbs_FACE"), "Schalen", cnt("TopAbs_SHELL"), "Körper", cnt("TopAbs_SOLID"));
    bad.forEach(x => console.log("    ", x));
    kit.parts(sh, "TopAbs_EDGE").forEach(es => { if (an.IsValid(es)) return; const e = oc.TopoDS.Edge(es), ad = new oc.BRepAdaptor_Curve(e), p = ad.Value((ad.FirstParameter() + ad.LastParameter()) / 2);
      console.log("     Kante ungültig, Tol", oc.BRep_Tool.Tolerance(e).toExponential(2), "Mitte", [p.X(), p.Y(), p.Z()].map(x => x.toFixed(2)).join(" "), "Länge", oc.GCPnts_AbscissaPoint.Length_1 ? "" : ""); });
    kit.parts(sh, "TopAbs_FACE").forEach((fs, fi) => { if (an.IsValid(fs)) return; const f = oc.TopoDS.Face(fs);
      // je Kante der Fläche: exakte Prüfung nur dieser Fläche (Kante im Kontext der Fläche)
      const anF = new oc.BRepCheck_Analyzer(f, true, false, true), eb = kit.parts(f, "TopAbs_EDGE").filter(x => !anF.IsValid(x)).length;
      const anI = new oc.BRepCheck_Analyzer(f, true, false, false);
      console.log("     Fläche", fi, "für sich exakt gültig", anF.IsValid(f), "ungültige Kanten darin", eb, "| ohne exakt gültig", anI.IsValid(f), "| Kantentoleranzen", kit.parts(f, "TopAbs_EDGE").map(x => oc.BRep_Tool.Tolerance(oc.TopoDS.Edge(x)).toExponential(1)).join(" "));
      for (const es of kit.parts(f, "TopAbs_EDGE")) { const e = oc.TopoDS.Edge(es), ad3 = new oc.BRepAdaptor_Curve(e), ad2 = new oc.BRepAdaptor_Curve(e, f), a0 = ad3.FirstParameter(), a1 = ad3.LastParameter();
        const dAt = u => ad3.Value(u).Distance(ad2.Value(u));
        let dev = 0, at = a0; for (let k = 0; k <= 4000; k++) { const u = a0 + (a1 - a0) * k / 4000, dd = dAt(u); if (dd > dev) { dev = dd; at = u; } }
        let lo = Math.max(a0, at - (a1 - a0) / 4000), hi = Math.min(a1, at + (a1 - a0) / 4000);   // Goldener Schnitt um das Maximum
        for (let k = 0; k < 60; k++) { const m1 = lo + (hi - lo) * 0.382, m2 = lo + (hi - lo) * 0.618; (dAt(m1) > dAt(m2)) ? (hi = m2) : (lo = m1); }
        dev = Math.max(dev, dAt((lo + hi) / 2)); const p = ad3.Value(at);
        console.log("        Kante Tol", oc.BRep_Tool.Tolerance(e).toExponential(3), "Abstand Raumkurve↔Fläche(pcurve) max", dev.toExponential(3), dev > oc.BRep_Tool.Tolerance(e) ? "ÜBER TOL" : "", "bei", [p.X(), p.Y(), p.Z()].map(x => x.toFixed(2)).join(" ")); } });
  };
  if (process.env.EXAKT === "step2") {   // Versuch: Genauigkeit des Modells in die Datei schreiben (Unsicherheit statt 1e-6)
    const val = +(process.env.UNS ?? 1e-5);
    console.log("write.precision.mode", oc.Interface_Static.SetIVal("write.precision.mode", 2), "val", oc.Interface_Static.SetRVal("write.precision.val", val));
    const st1 = kit.stepText(bodyR, "x.step"), st2 = kit.stepText(rb.body, "x.step");
    console.log("Unsicherheit in der Datei:", (st1.match(/UNCERTAINTY_MEASURE_WITH_UNIT\(LENGTH_MEASURE\(([^)]*)\)/) ?? [])[1]);
    pr("ergebnis STEP(" + val + ") gelesen", kit.readStep(st1)); pr("scharf alt STEP(" + val + ") gelesen", kit.readStep(st2)); process.exit(0);
  }
  if (process.env.EXAKT === "step") { pr("ergebnis STEP gelesen", kit.readStep(kit.stepText(bodyR, "x.step"))); pr("scharf alt STEP gelesen", kit.readStep(kit.stepText(rb.body, "x.step"))); process.exit(0); }
  pr("außen", outerR); pr("kanal", rb.air()); pr("ergebnis", bodyR); pr("scharf alt", rb.body);
  process.exit(0);
}
const maxTol = sh => Math.max(...kit.parts(sh, "TopAbs_EDGE").map(e => oc.BRep_Tool.Tolerance(oc.TopoDS.Edge(e))));
if (process.env.WAHR) {   // Toleranzen aus der gemessenen Abweichung Parameterkurve ↔ Raumkurve (OCC, erzwungen), dann Ecken/Flächen nachziehen
  console.log("größte Kantentoleranz vorher", maxTol(bodyR).toExponential(2));
  oc.BRepLib.SameParameter(bodyR, 1e-7, true); oc.BRepLib.UpdateTolerances(bodyR, true);
  console.log("größte Kantentoleranz nachher", maxTol(bodyR).toExponential(2)); show("wahr", bodyR);
}
if (process.env.STEP) { const fs = await import("node:fs"); fs.writeFileSync(`${import.meta.dirname}/km-${c}.step`, kit.stepText(bodyR)); fs.writeFileSync(`${import.meta.dirname}/km-${c}-aussen.step`, kit.stepText(outerR)); fs.writeFileSync(`${import.meta.dirname}/km-${c}-kanal.step`, kit.stepText(rb.air())); console.log("STEP geschrieben"); }
