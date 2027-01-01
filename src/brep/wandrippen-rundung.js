/**
 * Wandrippen auf der gerundeten Außenkante am runden Throat (ohne OpenCascade, für Bau und Prüfung) – dieselbe Form wie in der 3D-Ansicht
 * (rib-corner.js): die Rippe steht in jedem Winkel der Rundung senkrecht zur Fläche, endet stumpf vor deren Mitte oder läuft mit einer Rampe
 * entlang der Fläche aus, bündig bis in die Ebene der nächsten Wand.
 *
 * Lage: Winkel v der Rundung (1 Deckelrand, 0 Seitenwand; θ = v · 90°), Querlage vq, Höhe λ über der Fläche (cornerMap). Fußlinien sind im
 * Grundriss dieselben wie auf dem ungerundeten Deckel. Nicht der Weg ist der Parameter: die Fläche steht an der Seitenwand senkrecht, über den
 * Weg wäre sie dort unendlich steil. Die Form ist darauf nur noch eine Höhe über v (deckHeight). Bau: wandrippen-rampen.js (formRamp, X.round).
 *
 * Auslauf: jede Rampe geht als eine Fläche durch die Wand, ohne Reststück darüber (heightSections); Abweichung von der Ansicht ≤ TAIL_DEPTH.
 *
 * Nicht abgedeckt (wirft): Rundung enger als 2·MIN_DEPTH; eine Rippe, die die Rundung anders als mit ihren Enden berührt; Rampe, die
 * erst auf dem Deckel beginnt oder die Rampe am anderen Ende trifft.
 */
import { hasRounding } from "../horn-math.js";
import { shellPlan, roundingTouched } from "./morph.js";
import { ribCurve } from "../wall-ribs.js";
import { DECK_END, flushBreak, flushHeight, flushPoint, rampAt, rampGap } from "../rib-corner.js";
import { EPS_FORM } from "./formen.js";
import { END_GAP, fadeOut, flankGeometry, outerEnds } from "./seitenrippen.js";
import { arcMap, JOINT_GAP, knickLines, ROUGH_EPS, STRIP, turnLines } from "./wandrippen-rampen.js";

/** Stoß an das übrige Netz: so weit hinter dem Deckelrand der Rundung bzw. dem Ende der Rampe [mm]. */
const JOINT = 2;
/** Läuft eine Knicklinie durch die Stirn am Stoß: so weit mindestens von den Seiten der Rippe [mm] (Stücke der geteilten Kanten). */
export const SPLIT_MIN = 0.5;
/** Einbettung in die Wand auf der Rundung mindestens [mm]. */
const MIN_DEPTH = 0.5;
/** Tiefe, bis zu der jeder Auslauf unter die Fläche geht [mm]. */
const TAIL_DEPTH = 0.3;
const RIGHT = Math.PI / 2, E = 1e-4;
const bisect = (f, lo, hi, n = 100) => { const s = f(lo) < 0; for (let i = 0; i < n; i++) { const m = (lo + hi) / 2; (f(m) < 0) === s ? (lo = m) : (hi = m); } return (lo + hi) / 2; };
/** Durchgehende Rippe: Länge der Schräge an einem stumpfen Ende der einen auf der anderen [mm] (schmaler wäre sie in CAD nicht zu verrunden). */
const STEP_RUN = 1.5;
/** Stück der Oberseite neben der Kreuzung mit der Bauhöhe mindestens so lang bzw. hoch [mm] (wie zwischen zwei Knicklinien, wandrippen-rampen.js). */
const MIN_STEP = 0.05;
/** Gerades Stück der Oberseite, dessen Lage die Konstruktion wählt, mindestens so lang [mm] (schmaler ließe es sich in CAD nicht verrunden). */
const MIN_FLAT = 0.5;
/** Ring an der scharfen Außenkante: die Rippe dreht über eine gedachte Rundung in der Wand, um so viel größer als die Einbettung wie im Netz
 *  (wall-ribs.js, ringOf: rv = e + 1) [mm]. */
const SHARP_TURN = 1;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Rundung als Fläche: A(τ, v), Grenzen ihrer Abschnitte, Höhe des Deckels darüber (Bezugsfläche gekippt, sonst Außenfläche). */
export function roundingOf(d, G, sp0 = shellPlan(d)) {
  const { sections, at } = sp0.mo, kMax = sections.at(-1).k;
  return {
    ...roundingSurf(G), sp0, A: (tau, v) => { const k = Math.min(kMax, Math.max(0, Math.floor(tau))); return at(k, tau - k, v); },
    bounds: [sections[0].k + sections[0].u0, ...sections.map(s => s.k + s.u1)],
  };
}
/** Deckel an der Rundung: Höhe, Lage entlang der Normalen, Knicklinien. */
function roundingSurf(G) {
  const O = G.tilt ? null : G.outer();
  return {
    surf: G.tilt ? G.refSurf : (x, z) => [O.h(x, z)], lift: G.tilt ? G.lift : (x, z, lam) => [x, O.h(x, z) + lam, z],
    kinks: G.tilt ? G.fillets.map(f => [f.a, f.b]) : O.creases.map(c => [c, c]), wOf: G.tilt ? G.wOf : O.wOf,
  };
}

/** Gedachte Rundung (Radius rv) in der Wand an der scharfen Außenkante, wie roundingOf: berührt Seitenwand und Deckel rv neben der Kante. */
function sharpRounding(d, G, F) {
  const { sp } = F, rv = F.e + SHARP_TURN;
  return {
    ...roundingSurf(G), sp0: sp,
    A: (tau, v) => { const { P, N } = F.frame(tau), q = rv * (1 - Math.cos(v * RIGHT)); return [P[0] - q * N[0], rv * Math.sin(v * RIGHT), P[1] - q * N[1]]; },
    // ab τ = 0 (vor der Throat-Ebene): dicke Rippen nahe am Throat ragen am Rand über sie hinaus
    bounds: Array.from({ length: sp.K + 1 }, (_, k) => k),
  };
}

/**
 * Lage auf der Rundung entlang einer Schar von Linien im Grundriss.
 * @param R      roundingOf
 * @param plan   (t, vq) → [x, z] rechts (x ≥ 0)
 * @param out    t → Richtung der Rippe nach außen im Grundriss (senkrechte Rippe: Höhe in der Ebene aus ihr und der Senkrechten); null: gekippt,
 *               Höhe entlang der Flächennormalen
 * @param deck   gekippte Deckelrippe: { frame(t) → Rahmen der Rippenmitte, onLine(f, vq, λ) } (rechts); daran schließt die Rundung an
 * @param tEnd   Parameter auf der Außenkontur; scale: Größenordnung von t; half: halbe Dicke
 */
export function cornerMap(R, { plan, out, tEnd, scale, half, what, deck = null }) {
  const { A, bounds } = R;
  // Schnitt der Zeile v der Rundung mit der Fußlinie: (t, τ) per Newton, Start von der Mittellinie. Die Zeile knickt an den Grenzen der
  // Abschnitte: Newton bleibt je Abschnitt in dessen Bereich (Ableitung nur aus ihm) und geht erst an der Grenze in den nächsten; wollen beide
  // Seiten hinüber, liegt der Schnitt auf der Grenze selbst (über den Knick hinweg pendelte Newton, gemessen 2026-12-23)
  const last = bounds.length - 2;
  const solve = (v, vq, t, tau) => {
    let k = Math.max(0, bounds.findIndex((b, i) => i <= last && tau < bounds[i + 1])), from = null;
    if (tau >= bounds[last + 1]) k = last;
    const ht = 1e-6 * scale, miss = (t1, tau1) => { const q = plan(t1, vq), p = A(tau1, v); return [q[0] - p[0], q[1] - p[2]]; };
    const dt = t1 => { const qa = plan(t1 + ht, vq), qb = plan(t1 - ht, vq); return [(qa[0] - qb[0]) / (2 * ht), (qa[1] - qb[1]) / (2 * ht)]; };
    for (let i = 0; i < 100; i++) {
      const F = miss(t, tau), rest = Math.hypot(...F), lo = k ? bounds[k] : -Infinity, hi = k < last ? bounds[k + 1] : Infinity;
      if (rest < 1e-11) return [t, tau];
      const [a, c] = dt(t), t0 = Math.max(lo, tau - E), t1 = Math.min(hi, tau + E), pa = A(t1, v), pb = A(t0, v);
      const b = -(pa[0] - pb[0]) / (t1 - t0), e = -(pa[2] - pb[2]) / (t1 - t0), det = a * e - b * c, next = tau - (-c * F[0] + a * F[1]) / det;
      if (!Number.isFinite(next)) break;
      if ((tau === lo && next < lo) || (tau === hi && next > hi)) {   // an der Grenze, der Schnitt liegt dahinter
        const to = next < lo ? k - 1 : k + 1;
        if (to === from) {   // … und von dort aus hier: auf der Grenze, nur noch t
          for (let n = 0; n < 20; n++) { const G = miss(t, tau), d = dt(t); t -= (G[0] * d[0] + G[1] * d[1]) / (d[0] ** 2 + d[1] ** 2); }
          if (Math.hypot(...miss(t, tau)) < 1e-9) return [t, tau];
          break;
        }
        from = k; k = to; continue;
      }
      if (next > lo && next < hi) from = null;
      const tn = Math.min(hi, Math.max(lo, next));
      // t zum begrenzten τ: beste Lage auf der Fußlinie, sonst der Newtonschritt
      if (tn !== next) { tau = tn; for (let n = 0; n < 20; n++) { const G = miss(t, tau), d = dt(t); t -= (G[0] * d[0] + G[1] * d[1]) / (d[0] ** 2 + d[1] ** 2); } } else { t -= (e * F[0] - b * F[1]) / det; tau = next; }
      if (i > 4 && rest < 1e-9) return [t, tau];
    }
    throw new Error(`${what}: Fußlinie bei v ${v.toFixed(3)}, quer ${vq.toFixed(2)} nicht gefunden`);
  };
  const line = [];   // Mittellinie v = 0 … 1, von der nächsten Stelle der Außenkontur aus
  {
    const q = plan(tEnd, 0); let best = null;
    for (let i = 0; i <= 2000; i++) { const tau = bounds[0] + (bounds.at(-1) - bounds[0]) * i / 2000, p = A(tau, 0), e = Math.hypot(p[0] - q[0], p[2] - q[1]); if (!best || e < best.e) best = { tau, e }; }
    let cur = [tEnd, best.tau];
    for (let i = 0; i <= 40; i++) { cur = solve(i / 40, 0, ...cur); line.push(cur); }
  }
  const memo = new Map();
  const find = (v, vq) => {
    const key = v.toFixed(13) + "|" + vq.toFixed(12);
    if (!memo.has(key)) { const x = Math.max(0, Math.min(39, Math.floor(v * 40))), f = v * 40 - x; memo.set(key, solve(v, vq, ...[0, 1].map(k => line[x][k] + (line[x + 1][k] - line[x][k]) * f))); }
    return memo.get(key);
  };
  /** Fußpunkt P und Richtung N der Höhe (rechts). Höhe und Steigung aus der Fläche an der Außenkontur (deren Höhenlinie die Zeile τ ist): die
   *  Hüllkurve in morph.js rauscht. */
  const raw = (v, vq) => {
    const [t, tau] = find(v, vq), th = v * RIGHT, rOf = x => A(x, 1)[1] - A(x, 0)[1], r = rOf(tau);
    const p = A(tau, v), c = A(tau, 0), [h, hx, hz] = R.surf(c[0], c[2]), P = [p[0], h - r * (1 - Math.sin(th)), p[2]];
    if (out) { const o = out(t); return { P, N: [Math.cos(th) * o[0], Math.sin(th), Math.cos(th) * o[1]], t, tau, r }; }
    const D = (f, x) => f(x + E).map((y, k) => (8 * (y - f(x - E)[k]) - (f(x + 2 * E)[k] - f(x - 2 * E)[k])) / (12 * E));
    const du = D(x => A(x, v), tau), dc = D(x => A(x, 0), tau), dr = D(x => [rOf(x)], tau)[0], dv = D(x => A(tau, x), v);
    const n = cross([du[0], hx * dc[0] + hz * dc[2] - dr * (1 - Math.sin(th)), du[2]], [dv[0], r * Math.cos(th) * RIGHT, dv[2]]);
    const l = Math.hypot(...n), sg = n[0] * Math.cos(th) + n[1] * Math.sin(th) > 0 ? 1 : -1;
    return { P, N: n.map(x => sg * x / l), t, tau, r };
  };
  // Am Deckelrand (v = 1) schließt der Deckel mit seiner eigenen Formel an (lift). In der Kehle der Bezugsfläche weichen beide voneinander ab
  // (gemessen 2026-12-24: Fuß 7·10⁻⁴ mm, Richtung 3·10⁻³) – die Naht blieb offen. Der Unterschied am Rand geht darum stetig in die Rundung ein
  // (0 an der Seitenwand, ganz am Rand); auf der Naht rechnen beide Seiten dasselbe.
  const seams = new Map();
  const seam = vq => {
    const key = vq.toFixed(12);
    if (!seams.has(key)) { const q = raw(1, vq), P = R.lift(q.P[0], q.P[2], 0), P1 = R.lift(q.P[0], q.P[2], 1); seams.set(key, { dP: P.map((x, k) => x - q.P[k]), dN: out ? [0, 0, 0] : P1.map((x, k) => x - P[k] - q.N[k]) }); }
    return seams.get(key);
  };
  const at = out ? (v, vq) => {
    const q = raw(v, vq), b = v * v * (3 - 2 * v);
    if (b === 0) return q;
    const { dP, dN } = seam(vq), N = q.N.map((x, k) => x + b * dN[k]), l = Math.hypot(...N);
    return { ...q, P: q.P.map((x, k) => x + b * dP[k]), N: N.map(x => x / l) };
  } : tilted();
  /**
   * Gekippt: Rahmen der Rippenmitte wie auf dem Deckel (rippenseiten.js). Höhenrichtung N von der Normalen der Seitenwand zu der des Deckels,
   * cos θ · N0 + sin θ · N1 wie die Ansicht (rib-corner.js, cornerStations), quer zur Rippe an beiden Rändern sanft (turn); Querrichtung B ebenso. Der Fuß der Querlage vq liegt auf derselben Zeile
   * der Rundung, vq neben der Mitte entlang B gemessen: beide Seiten genau die Dicke auseinander. (Bis 2026-12-25 Seitenlinien im Grundriss versetzt: am
   * Fuß 3,8 bis 4,3 statt 4 mm; mit der Normalen jedes Punkts falteten sich die Enden.) Am Deckelrand (b = 1) gilt für jede Querlage der
   * Rahmen des Deckels an ihrer Stelle des Wegs.
   */
  function tilted() {
    const memoAt = new Map(), dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2], unit = a => { const l = Math.hypot(...a); return a.map(x => x / l); };
    const surfDeck = vq => { const { N } = raw(1, vq), { dN } = seam(vq); return unit(N.map((x, k) => x + dN[k])); };
    const rims = new Map(), rim = vq => {   // am Deckelrand: Fuß, Rahmen
      const key = vq.toFixed(12);
      if (!rims.has(key)) {
        const q = raw(1, vq), P = q.P.map((x, k) => x + seam(vq).dP[k]);
        rims.set(key, { q, P, f: deck ? deck.frame(q.t) : null, N: deck ? deck.frame(q.t).N : surfDeck(0) });
      }
      return rims.get(key);
    };
    const mid = v => { const q = raw(v, 0), b = v * v * (3 - 2 * v); return q.P.map((x, k) => x + b * seam(0).dP[k]); };
    // Querrichtung B senkrecht zu N und zum Weg der Mitte (Ableitung des Polynoms durch fünf Stellen), am Rand die des Deckels; Vorzeichen wie die
    // Querlage im Grundriss
    const N0 = raw(0, 0).N, N1 = rim(0).N, plus = raw(0, half).P.map((x, k) => x - raw(0, -half).P[k]), DV = 1e-3;
    const along = v => {
      const c = Math.min(1 - 2 * DV, Math.max(2 * DV, v)), x = (v - c) / DV, xs = [-2, -1, 0, 1, 2], T = [0, 0, 0];
      xs.forEach((xi, i) => {
        const o = xs.filter((_, k) => k !== i), g = o.reduce((a, xj, j) => a + o.reduce((m, xk, k) => k === j ? m : m * (x - xk), 1), 0) / o.reduce((m, xk) => m * (xi - xk), 1);
        mid(c + xi * DV).forEach((y, k) => { T[k] += g * y; });
      });
      return T;
    };
    // Läuft die Rippe schräg um die Rundung, dreht sich N dabei auch quer zu ihr. Auf der Seitenwand und auf dem Deckel tut es das nicht: Mit der reinen
    // Kreisformel begann und endete diese Drehung am Rand schlagartig – ein Knick der Seitenflächen an der Naht und, weil beide Seiten den Rand an
    // verschiedenen Stellen des Wegs kreuzen, oben bis 0,1 mm zu dicke Rippen (gemessen 2026-12-30). turn nimmt sie an beiden Rändern auf 0 zurück.
    const circle = v => { const c = Math.cos(v * RIGHT), n = Math.sin(v * RIGHT); return unit(N0.map((x, k) => c * x + n * N1[k])); };
    const rate = v => { const c = Math.cos(v * RIGHT), n = Math.sin(v * RIGHT); return RIGHT * dot(N0.map((x, k) => c * N1[k] - n * x), unit(cross(circle(v), along(v)))) / Math.hypot(...N0.map((x, k) => c * x + n * N1[k])); };
    const rate0 = rate(0), rate1 = rate(1), turn = v => v * (1 - v) * (v * rate1 - (1 - v) * rate0);
    const across = v => { const C = unit(cross(circle(v), along(v))), N = unit(circle(v).map((x, k) => x + turn(v) * C[k])); return { N, B: unit(cross(N, along(v))), C }; };
    const sgn = dot(across(0).B, plus) < 0 ? -1 : 1, off = deck ? rim(0).f.B.map((x, k) => x - sgn * across(1).B[k]) : [0, 0, 0];
    const rows = new Map(), axes = v => {   // je Zeile einmal: gilt für alle Querlagen
      const key = v.toFixed(13);
      if (!rows.has(key)) { const { N, B, C } = across(v), b = v * v * (3 - 2 * v); rows.set(key, { N, C, B: unit(B.map((x, k) => sgn * x + b * off[k])) }); }
      return rows.get(key);
    };
    const footOn = (v, vq) => {
      const q0 = raw(v, 0), b = v * v * (3 - 2 * v), { N, B, C } = axes(v), M = mid(v), one = rim(vq);
      const dP = seam(vq).dP, posOf = tau => { const th = v * RIGHT, r = A(tau, 1)[1] - A(tau, 0)[1], p = A(tau, v), c = A(tau, 0), h = R.surf(c[0], c[2])[0]; return [p[0] + b * dP[0], h - r * (1 - Math.sin(th)) + b * dP[1], p[2] + b * dP[2]]; };
      const want = vq + b * (deck ? dot(one.P.map((x, k) => x - mid(1)[k]), axes(1).B) - vq : 0);
      let tau = raw(v, vq).tau, P = null;
      if (vq !== 0) {
        const g = x => dot(posOf(x).map((y, k) => y - M[k]), B) - want;
        // g wächst oder fällt monoton entlang der Zeile, knickt aber an den Grenzen der Wandabschnitte (Steigung bis 40-fach): die Sekante allein
        // pendelte dort (2026-12-31). Darum eingeschlossen: verlässt der Schritt das Intervall oder halbiert es sich nicht, wird es halbiert
        const lim = [bounds[0], bounds.at(-1)], g0 = g(tau);
        let lo = tau, hi = tau, glo = g0, ghi = g0;
        for (let d = 1e-3; glo * ghi > 0 && (lo > lim[0] || hi < lim[1]); d *= 2) { lo = Math.max(lim[0], tau - d); hi = Math.min(lim[1], tau + d); glo = g(lo); ghi = g(hi); }
        let c = tau, gc = g0;
        if (glo * ghi <= 0 && g0 !== 0) for (let i = 0, halve = false; i < 200 && Math.abs(gc) > 1e-11 && hi - lo > 1e-15; i++) {
          const width = hi - lo, n = lo - glo * width / (ghi - glo);
          c = halve || !(n > lo && n < hi) ? (lo + hi) / 2 : n; gc = g(c);
          if (gc * glo > 0) { lo = c; glo = gc; } else { hi = c; ghi = gc; }
          halve = hi - lo > width / 2;
        }
        if (!(Math.abs(gc) < 1e-7)) throw new Error(`${what}: Seite bei v ${v.toFixed(3)}, quer ${vq.toFixed(2)} nicht gefunden`);
        tau = c; P = posOf(tau);
      } else P = M;
      // Die Seite liegt auf ihrer Zeile um s längs des Wegs neben der Mitte (s als Anteil von v; along: DV · Ableitung): Es gilt die Richtung der
      // Mitte gegenüber, bei v + s. Am Rand gilt die der Zeile (Naht zum Nachbarn); dort dreht sich N nicht quer zur Rippe, die Dicke bleibt
      const T = along(v), s = vq === 0 ? 0 : DV * dot(P.map((x, k) => x - M[k]), T) / dot(T, T) * (1 - (1 - 2 * v) ** 4), Ns = s === 0 ? N : unit(circle(v + s).map((x, k) => x + turn(v + s) * C[k]));
      const own = deck ? one.N : N1, Nq = b === 0 ? N : unit(Ns.map((x, k) => x + b * (own[k] - N1[k])));
      // Höhe über der Fläche entlang N; am Deckelrand wie dort als Abstand von der Bezugsfläche gemessen
      const raise = !deck || b === 0 || vq === 0 ? h => h : h => h + b * (deck.onLine(one.f, vq, h).mu - deck.onLine(one.f, vq, 0).mu - h);
      return { ...q0, tau, r: q0.r, P, N: Nq, raise };
    };
    return (v, vq) => { const key = v.toFixed(13) + "|" + vq.toFixed(12); if (!memoAt.has(key)) memoAt.set(key, footOn(v, vq)); return memoAt.get(key); };
  }
  // Bereich der Rippe auf der Rundung (τ, Höhenlinien w) und kleinster Radius
  let rMin = Infinity, lo = Infinity, hi = -Infinity, wLo = Infinity, wHi = -Infinity;
  for (const v of [0, 0.25, 0.5, 0.75, 1]) for (const vq of [-half, 0, half]) {
    const q = at(v, vq), c = A(q.tau, 0), wv = R.wOf(c[0], c[2]);
    rMin = Math.min(rMin, q.r); lo = Math.min(lo, q.tau); hi = Math.max(hi, q.tau);
    wLo = Math.min(wLo, wv); wHi = Math.max(wHi, wv);
  }
  if (lo <= bounds[0] || hi >= bounds.at(-1)) throw new Error(`${what}: am Ende der Rundung (nicht abgedeckt)`);
  // über einer Grenze zwischen zwei Abschnitten der Wand oder einem Knick des Deckels: glatte Fläche mit gröberer Grenze (ROUGH_EPS)
  const rough = bounds.some(b => b > lo - 2 * E && b < hi + 2 * E) || R.kinks.flat().some(k => k > wLo - 0.05 && k < wHi + 0.05);
  /** Seitenwand unter der Rundung: Höhe y über der Achse statt des Winkels; cu: Beginn der Rundung. */
  const cu = vq => at(0, vq).P[1], wall = (y, vq) => { const q = at(0, vq); return { ...q, P: [q.P[0], y, q.P[2]] }; };
  return { at, find, wall, cu, rMin, rough, r: at(0, 0).r };
}

/** Lauflänge auf der Rundung ab DECK_END entlang der Rippe (Ellipse a × rv, flushHeight; a = rv: Kreis) und ihre Umkehrung. */
function arcOf(rv, a) {
  const f = th => Math.hypot(a * Math.sin(th), rv * Math.cos(th)), n = 32;
  const x = th => { const h = (th - DECK_END) / n; let sum = f(DECK_END) + f(th); for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * f(DECK_END + i * h); return sum * h / 3; };
  const angle = len => { let th = DECK_END + len / rv; for (let i = 0; i < 20; i++) { const d = (x(th) - len) / f(th); th -= d; if (Math.abs(d) < 1e-15) break; } return th; };
  return { x, angle };
}

/**
 * Höhe einer Deckelrippe über der Rundung (θ von der Seitenwand) und über dem Deckel dahinter, wie die 3D-Ansicht (wall-ribs.js).
 * Rampen zählen ihre Länge entlang der Rippe: a, m wie flushHeight (Entscheidung 2026-12-26; vorher quer zur Wand).
 * @returns {{ lo, h(θ), deck(x) (x Abstand hinter dem Deckelrand), rest (Ende der Rampe dahinter), before (Lauflänge bis zum Deckelrand), kinks: θ mit Knick, zero (Ende auf der Fläche) }}
 */
export function deckHeight({ rv, H, ramp, flush, a = rv, m = 1 }) {
  const on = ramp.length > 0, gap = on ? rampGap(ramp, H) : 0, fl = flush && on, arc = arcOf(rv, a);
  const lo = fl ? Math.acos(Math.max(-1, 1 - gap / a)) : arc.angle(gap), before = fl ? a : arc.x(RIGHT);
  const h = fl ? th => flushHeight(th, { rv, H, ramp, a, m }) : th => H * rampAt(ramp, Math.max(0, arc.x(th)), H);
  const kinks = [];
  if (fl) {
    const k = flushBreak(rv, H, ramp, { a, m }); if (k !== null) kinks.push(k);
    const step = H * rampAt(ramp, 0, H); if (gap === 0 && step > 1e-9) kinks.push(flushPoint(a, step, { rv, a, m }).th);   // Bogen kürzer als H: erst in der Ebene der Wand hinauf
  } else if (on && ramp.length < before) kinks.push(arc.angle(ramp.length));
  // Winkel, bei dem die Rampe endet; auch hinter dem Deckelrand
  const end = !on ? null : fl ? flushPoint(a - ramp.length, Math.sqrt(Math.max(0, a * a - (a - ramp.length) ** 2)) * rv / a + H, { rv, a, m }).th : arc.angle(ramp.length);
  return { lo, h, end, deck: x => H * rampAt(ramp, before + x, H), rest: on ? Math.max(0, ramp.length - before) : 0, before, kinks, zero: h(lo) < 1e-6 };
}

/**
 * Abschnitte über den Winkel vom freien Ende bis zum Deckelrand, je Abschnitt at(w) → { v, h } (w 0 … 1; v Winkel, h Höhe).
 * Kein Splitter am Auslauf (2026-12-23): die Rampe geht als eine Fläche durch die Wand hindurch, statt über ihr mit einem Reststück zu enden
 * (vorher Kanten von 0,02 mm, in NX nicht zu verrunden). Parameter p der Rampenkurve wie rampCurve: die Gerade läuft unter 0 weiter, Ellipse und
 * Bogen als dieselbe Kurve unter die Fläche (dort senkrecht bzw. schräg). Bündige Rampen berührten die Wand am Ende nur; sie sind dorthin
 * linear um bis zu TAIL_DEPTH abgesenkt (kein eigenes Endstück: dessen Kanten waren 0,3 mm lang).
 */
export function heightSections(hd, { rv, H, ramp, flush, depth, a = rv, m = 1 }) {
  const low = Math.min(TAIL_DEPTH, depth / 2), between = (a, b, f) => ({ at: w => f(a + (b - a) * w) });
  const byAngle = (a, b) => between(a, b, th => ({ v: th / RIGHT, h: hd.h(th) }));
  const cut = (from, ks) => [from, ...ks.filter(k => k > from + 1e-3 && k < RIGHT - 1e-3).sort((x, y) => x - y), RIGHT];
  const pieces = cs => cs.slice(0, -1).map((a, i) => byAngle(a, cs[i + 1]));
  if (!(ramp.length > 0)) return pieces(cut(hd.lo, hd.kinks));
  const L = ramp.length, line = ramp.shape === "linear", c = ramp.shape === "ellipse" ? [H, 0] : [L, H - L];   // Halbachse und Mitte in der Höhe
  // Höhe g und Weg s der Rampe über p: Gerade p = s, sonst der Winkel ihres Kreises bzw. ihrer Ellipse
  const sOf = p => line ? p : L * (1 - Math.cos(p)), gOf = p => line ? H * p / L : c[1] + c[0] * Math.sin(p), pEnd = line ? L : RIGHT;
  const arc = arcOf(rv, a), at = p => {
    const x = sOf(p), g = gOf(p);
    if (!flush) return { th: arc.angle(x), h: g };
    const w = a - x;   // parallel zur Ebene der nächsten Wand über der Rundung (flushHeight)
    return flushPoint(w, Math.sqrt(Math.max(0, a * a - w * w)) * rv / a + g, { rv, a, m });
  };
  const root = (f, lo, hi) => { for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; f(m) < 0 ? (lo = m) : (hi = m); } return (lo + hi) / 2; };
  const byRamp = (a, b) => between(a, b, p => { const q = at(p); return { v: q.th / RIGHT, h: q.h }; });
  // Ende der Rampe auf der Rundung oder erst auf dem Deckel dahinter
  const pTop = at(pEnd).th > RIGHT ? root(p => at(p).th - RIGHT, 0, pEnd) : pEnd, thTop = at(pTop).th;
  const rest = RIGHT - thTop > 1e-9 ? pieces([thTop, RIGHT]) : [];
  // Abschnitt der Rampe bis zum Deckelrand; endet sie erst dahinter, dazu dieselbe Kurve bis zu ihrem Ende (whole, für rampSeam)
  const onRim = f => pTop < pEnd ? { ...f(pTop), whole: f(pEnd) } : f(pTop);
  if (c[1] > 1e-9 && !line) {   // Bogen kleiner als die Rippe: beginnt mit einer Stufe
    const p0 = at(0).th, front = flush && p0 > hd.lo + 1e-6 ? [byAngle(hd.lo, p0)] : [];
    return [...front, onRim(e => byRamp(0, e)), ...rest];
  }
  if (!flush || (!line && -c[1] >= low)) {   // läuft von selbst durch die Fläche
    const p0 = line ? -low * L / H : Math.asin((-low - c[1]) / c[0]);
    if (at(p0).th < 0) throw new Error("Rippe auf der Rundung: Auslauf reicht über die Rundung (nicht abgedeckt)");
    return [onRim(e => byRamp(p0, e)), ...rest];
  }
  // bündig: die ganze Rampe zum freien Ende hin um bis zu low abgesenkt – eine Fläche, die die Wand schneidet, statt sie nur zu berühren
  // (Gerade: der Winkel wächst am Rand mit der Wurzel des Wegs – Parameter quadratisch, sonst keine glatte Fläche)
  return [onRim(e => between(0, 1, k => { const p = e * (line ? k * k : k), q = at(p); return { v: q.th / RIGHT, h: q.h - low * (1 - p / e) }; })), ...rest];
}

/**
 * Abschnitte einer Seitenrippe an einem Ende (vom Ende auf der Rundung zur Seitenwand): deckHeight im Winkel gegen den Deckel gespiegelt.
 */
const sideSections = (hd, o) => heightSections(hd, o).map(sc => ({ at: w => { const q = sc.at(w); return { v: 1 - q.v, h: q.h }; } }));

/** Gerades Stück an der Seitenwand zwischen den Rundungen: Knoten y (je Querlage) und Höhe; hd = [unten, oben], from: 0 (halbe Rippe) oder null, half: halbe Rippendicke. */
function wallSections(map, hd, from, half) {
  // Abstand hinter dem Rand der Rundung: x = cu − |y|; Ende der Rampe unten bei −cu + rest, oben bei cu − rest
  const h = (y, vq) => { const c = map.cu(vq); return Math.min(hd[0].deck(c + y), hd[1].deck(c - y)); }, c0 = map.cu(0);
  const knots = [from === null ? vq => -map.cu(vq) : () => from,
    ...(from === null && hd[0].rest > 0.05 ? [vq => -map.cu(vq) + hd[0].rest] : []), ...(hd[1].rest > 0.05 ? [vq => map.cu(vq) - hd[1].rest] : []), vq => map.cu(vq)];
  // über die ganze Dicke: zwei Rampen treffen sich am Rand der Rippe bis 2 mm früher als in ihrer Mitte (gemessen 2026-12-30)
  if (knots.some((k, i) => i && [-half, 0, half].some(vq => k(vq) - knots[i - 1](vq) < 0.05)) || !(c0 > 0.05)) throw new Error("Seitenrippe auf der Rundung: Rampen treffen sich oder kein gerades Stück (nicht abgedeckt)");
  return knots.slice(1).map((k, i) => ({ y: (w, vq) => { const a = knots[i](vq); return a + (k(vq) - a) * w; }, hy: h }));
}

/** Schmalstes Stück [mm], das eine Teilung übrig lassen darf; schmaler wären es Splitter. */
const MIN_PIECE = 0.3;
/**
 * Liegt die Teilung cut(vq) über die ganze Rippendicke im Abschnitt? Eine Rampe endet schräg über die Dicke (gemessen bis 1,4 mm), anders als die
 * Grenzen der Übergänge. Passt sie nicht, entfällt sie: die Übergänge sind glatt, die Fläche bleibt dieselbe. (Bis 2026-12-30 zählte nur die Mitte der
 * Rippe; am Rand kreuzten sich beide, der Bau scheiterte nach Minuten.)
 */
const fits = (sc, cut, half) => [-half, 0, half].every(vq => cut(vq) > sc.y(0, vq) + MIN_PIECE && cut(vq) < sc.y(1, vq) - MIN_PIECE);

/**
 * Seitenrippe, die eine Längsrippe kreuzt (c.meets, flankGeometry): Außenseite c.top statt gleicher Höhe über der Wand, bis |y| = reach, bis kurz vor
 * den Rand der Rundung (höchstens zwei Rippendicken) weich zurück; in Rampen anteilig. Geteilt, wo das Ausblenden beginnt und endet. Reicht der
 * Platz dort nicht oder steht eine Längsrippe selbst auf der Rundung: levelRound.
 * @param all  { low, wall, back } Abschnitte unten auf der Rundung, an der Seitenwand, oben auf der Rundung
 */
function matchSections(all, c, map, F, what) {
  const { low, wall, back } = all;
  if (!c.meets) return { secs: [...low, ...wall, ...back] };
  const { t, Hs } = F, up = p => (p[0] - c.P[0]) * c.N[0] + (p[2] - c.P[1]) * c.N[1];
  const fade = c.levels.length === 1 && c.levels[0].lo === 0 ? fadeOut(c, Math.min(map.cu(-t / 2), map.cu(0), map.cu(t / 2)), t) : null;
  if (fade) return { secs: [...low, ...fadeSections(wall, fade, (y, vq) => c.top(vq) - up(map.wall(y, vq).P) - Hs, Hs, t / 2), ...back] };
  return levelRound(all, c, map, F, what, up);
}

/** Bis zu diesem Winkel auf der Rundung (von der Seitenwand) darf eine Seitenrippe an eine Längsrippe angeglichen sein: darüber liegt ihre Oberkante mehr zum Deckel als zur Seite. */
const LEVEL_MAX = Math.PI / 4;

/**
 * Angleichen über den Rand der Rundung hinweg. Lage s auf der Außenseite: Höhe ihrer Oberkante über der Mitte (an der Wand y, auf der Rundung
 * cu + (r + Hs) · sin θ; an der Wand auf cu der Rippenmitte bezogen, damit beide am Rand übereinstimmen). In den Bereichen c.levels liegt die
 * Außenseite auf der der Längsrippe, dazwischen und dahinter (höchstens zwei Rippendicken) geht sie weich über.
 * @returns {{ secs, tops: [(w, vq) → Punkt der Oberseite] }}  tops: Teilung der Oberseite für den Bau. In einem Bereich ist sie eine Fläche über die
 *   Höhe, ohne Naht am Rand der Rundung – die lag je nach Horn beliebig nah an der Kante der Längsrippe (0,04 und 0,01 mm, gemessen 2026-12-27)
 */
function levelRound({ low, wall, back }, c, map, F, what, up) {
  const { t, Hs } = F, c0 = map.cu(0), R = map.r + Hs, L = c.levels, end = c0 + R * Math.sin(LEVEL_MAX), hi = L.at(-1).hi;
  const soft = x => { const u = Math.min(1, Math.max(0, x)); return u * u * u * (u * (6 * u - 15) + 10); };
  // Übergänge [von, bis]: vor dem ersten Bereich (0 → 1), zwischen zweien, hinter dem letzten (1 → 0)
  const steps = [...(L[0].lo > 0 ? [[Math.max(0, L[0].lo - 2 * t), L[0].lo]] : []), ...L.slice(1).map((l, i) => [L[i].hi, l.lo]), [hi, Math.min(hi + 2 * t, end)]];
  if (steps.some(([a, b]) => b - a < t / 2)) throw new Error(`${what}: zwischen Längsrippen oder zum Deckel hin kein Platz zum Angleichen (nicht abgedeckt)`);
  const first = L[0].lo > 0 ? 1 : 0;
  // Anteil je Bereich an der Lage s
  const parts = s => L.map((l, i) => { const a = steps[i + first - 1], b = steps[i + first]; return (a ? soft((s - a[0]) / (a[1] - a[0])) : 1) * (1 - soft((s - b[0]) / (b[1] - b[0]))); });
  // Höhe h über dem Fuß q, so weit angehoben bzw. gesenkt, dass die Oberkante in den Bereichen auf der Längsrippe liegt
  const lift = (h, s, q, vq) => {
    const cos = q.N[0] * c.N[0] + q.N[2] * c.N[1];
    let sum = 0; parts(s).forEach((k, i) => { if (k > 0) sum += k * ((L[i].top(vq) - up(q.P)) / cos - Hs); });
    return h * (1 + sum / Hs);
  };
  const cuts = steps.flat().filter(s => s > 0);
  const flat = wall.flatMap(sc => {
    const g = vq => map.cu(vq) / c0, hy = (y, vq) => lift(sc.hy(y, vq), Math.abs(y) / g(vq), map.wall(y, vq), vq);
    const k = [vq => sc.y(0, vq), ...[...cuts.map(s => -s).reverse(), ...cuts].map(y => vq => y * g(vq)).filter(cut => fits(sc, cut, t / 2)), vq => sc.y(1, vq)];
    return k.slice(1).map((to, i) => ({ ...sc, y: (w, vq) => { const p = k[i](vq); return p + (to(vq) - p) * w; }, hy }));
  });
  const round = sc => {
    const sOf = w => c0 + R * Math.sin(sc.at(w).v * RIGHT), s0 = sOf(0), s1 = sOf(1), ws = [0];
    for (const s of cuts.filter(s => s > Math.min(s0, s1) + 0.3 && s < Math.max(s0, s1) - 0.3).sort((x, y) => s1 > s0 ? x - y : y - x)) ws.push(bisect(w => sOf(w) - s, 0, 1));
    ws.push(1);
    const out = ws.slice(1).map((b, i) => ({ ...sc, at: (w, vq = 0) => { const q = sc.at(ws[i] + (b - ws[i]) * w); return { v: q.v, h: lift(q.h, c0 + R * Math.sin(q.v * RIGHT), map.at(q.v, vq), vq) }; } }));
    return sc.back ? out.reverse() : out;
  };
  const secs = [...low.flatMap(round), ...flat, ...back.flatMap(round)], tops = [];
  const topOf = (sc, w, vq) => { const f = footAt(map, sc, w, vq); return f.P.map((v, k) => v + f.h * f.N[k]); }, half = t / 2;
  // liegt der Abschnitt ganz in einem Bereich auf der Außenseite der Längsrippe? (nicht in einer Rampe, dort anteilig)
  const zoneOf = sc => L.find(l => [0, 0.5, 1].every(w => [-half, 0, half].every(vq => Math.abs(up(topOf(sc, w, vq)) - l.top(vq)) < 1e-7)));
  for (let i = 0; i < secs.length; i++) {
    const l = zoneOf(secs[i]); let n = i;
    if (!l) { const sc = secs[i]; tops.push((w, vq) => topOf(sc, w, vq)); continue; }
    while (n + 1 < secs.length && zoneOf(secs[n + 1]) === l) n++;
    const a = secs[i], b = secs[n];
    tops.push((w, vq) => { const y0 = topOf(a, 0, vq)[1], y1 = topOf(b, 1, vq)[1], h = l.top(vq); return [c.P[0] + vq * c.T[0] + h * c.N[0], y0 + (y1 - y0) * w, c.P[1] + vq * c.T[1] + h * c.N[1]]; });
    i = n;
  }
  return { secs, tops };
}

/**
 * Dasselbe für die Seitenrippe, die mit einer Deckelrippe durchgeht (meetAt, flankGeometry). onNormal: sie steht auf der Wandnormalen (gekippt oder
 * „Über die Seiten verbinden“), ihre Außenseite liegt auf der der Längsrippe (Unterschied bis 0,07 mm; nicht angeglichen blieb eine Kante von
 * 0,0004 mm, gemessen 2026-12-31). Senkrechte ohne „Verbinden“ stehen bis 16° schräg zur Normalen, dort schneiden sich beide Außenseiten (bis 2,3 mm
 * auseinander, gemessen 2026-12-27): sie bleiben, wie sie sind. flat: so weit unter der Rundung ist sie nicht mehr
 * gerade (Rampe, Eckbogen). Ohne Platz zum Ausblenden bleibt es bei gleicher Höhe über der Wand.
 * @returns {{ secs, meet: { c, faces (Seitenflächen: Fuß P, Richtung N im Grundriss), level (an der Längsrippe angeglichen) } }}
 */
function meetSections(secs, c, map, F, flat, onNormal) {
  const { t, Hs } = F, face = vq => { const q = map.wall(0, vq); return { P: [q.P[0], q.P[2]], N: [q.N[0], q.N[2]] }; }, faces = [face(-t / 2), face(t / 2)], m = onNormal ? F.meetAt(c, face) : null;
  const fade = m && fadeOut(m, Math.min(map.cu(-t / 2), map.cu(0), map.cu(t / 2)) - flat, t);
  return fade ? { secs: fadeSections(secs, bandsOf(fade, F.long.map(L => L.yc(c.tau)), t), (y, vq) => m.top(vq) - Hs, Hs, t / 2), meet: { c, faces, level: true } } : { secs, meet: { c, faces, level: false } };
}

/**
 * Gekippte durchgehende Rippe, die eine Längsrippe auf der Rundung kreuzt: je Längsrippe ein Bereich, in dem ihre Außenseite auf der der Längsrippe liegt
 * (entlang der eigenen Richtung N gemessen), dazwischen und dahinter weich zurück (levelRound). Ihre Seiten sind dort gekrümmt (bis 0,34 mm neben einer
 * Ebene, gemessen 2026-12-27): die Längsrippe endet genau an diesen Flächen (cut: Abschnitte, deren Seiten der Bau verlängert; flankRibSolids).
 * @param secs  alle Abschnitte bis zum Deckelrand; meet  Ergebnis von meetSections; both: oben und unten gleich
 * Liegt der Rand der Rundung in einem Bereich, ist der ein Abschnitt (span): eine Naht am Rand läge je nach Horn beliebig nah neben der Kante der
 * Längsrippe (0,03 mm, gemessen 2026-12-27). Die Richtung N dreht sich darin gleichmäßig von der am Anfang zu der am Ende statt erst ab dem Rand, in der
 * Ebene der Seiten; die Oberseite liegt ohnehin auf der der Längsrippe.
 * @returns {{ secs, meet }} unverändert, wenn schon an der ebenen Seite angeglichen (meetSections) oder dort überall Zylinder stehen. Liegt keine
 *   Längsrippe auf der Rundung und geht es auch hier nicht (Rampe, Ende der Längsrippe), bleibt es bei gleicher Höhe über der Wand
 */
function levelEnds(secs, meet, c, map, F, X, o) {
  const over = F.long.some((L, i) => Math.abs(L.yc(c.tau)) + F.t / 2 > map.cu(0) && !F.bosses.some(b => b.cross === c.id && b.long === i));
  if (over) return levelOnRounding(secs, meet, c, map, F, X, o);
  if (meet.level || !F.long.length || F.bosses.some(b => b.cross === c.id)) return { secs, meet };
  try { return levelOnRounding(secs, meet, c, map, F, X, o); } catch (e) {
    if (!String(e.message).includes("nicht abgedeckt")) throw e;
    for (const L of F.long) L.raises = L.raises.filter(r => r.cross !== c.id);
    return { secs, meet };
  }
}

/** Angleichen über den Rand der Rundung hinweg (levelEnds).
 */
function levelOnRounding(secs, meet, c, map, F, X, { flat, both, what }) {
  const { t, Hs } = F, half = t / 2, qs = [-half, 0, half], c0 = map.cu(0), R = map.r + Hs, not = why => { throw new Error(`${what}: gekippt an einer Längsrippe auf der Rundung: ${why} (nicht abgedeckt)`); };
  const free = F.long.map((L, i) => ({ L, i })).filter(({ i }) => !F.bosses.some(b => b.cross === c.id && b.long === i));
  if (!both) not("nur oben oder unten");
  // die Längsrippe steht an der Stelle τ in voller Höhe
  const stands = (L, tau) => tau > L.a && tau < L.b && L.hOf(tau) >= Hs - 1e-9;
  // Stelle τ der Außenseite von L auf der Geraden f.P + h · f.N im Grundriss, Höhe h. Gefunden, wenn der letzte Schritt unter STILL bleibt: Newton und die
  // Einschachtelung sind dann weit genauer. Enger geht es nicht: die Wandnormalen kommen aus Differenzen (onWall) und rauschen um 1e-11 mm. Mit 1e-13
  // bzw. 1e-12 pendelten beide endlos (6e-12 mm; vier und fünf Rippen, Wand 10, 2026-12-29), der Bau brach ab
  const STILL = 1e-10;
  const onLong = (L, f) => {
    const r = onRow(L, f, 0);
    if (!L.raises.some(x => x.cross === c.id)) return r;
    // Mit Zugabe hängt die Außenseite von der Höhe des Punkts ab: von dort aus Newton in τ, die Höhe zieht mit
    const P = [X.mir * f.P[0], f.P[2]], N = [X.mir * f.N[0], f.N[2]], n2 = N[0] ** 2 + N[1] ** 2, off = (tau, dy) => { const o = L.O(tau, dy); return (o[0] - P[0]) * N[1] - (o[1] - P[1]) * N[0]; };
    let { tau, h } = r;
    for (let k = 0; k < 12; k++) {
      const dy = f.P[1] + h * f.N[1] - L.yc(tau), e = 1e-6, next = tau - off(tau, dy) * 2 * e / (off(tau + e, dy) - off(tau - e, dy)), o = L.O(next, dy), was = L.O(tau, dy), up = ((o[0] - P[0]) * N[0] + (o[1] - P[1]) * N[1]) / n2;
      const done = Math.abs(up - h) < STILL && Math.hypot(o[0] - was[0], o[1] - was[1]) < STILL;
      tau = next; h = up;
      if (!done) continue;
      // Newton kennt weder Rampen und Enden noch die Schleife einer Faltung: über eine hinweg oder in sie hinein entscheidet onRow
      if (stands(L, tau) && !L.folds.some(F => [F.t1, F.t2].some(x => r.tau < x !== tau < x))) return { tau, h };
      break;
    }
    // an einer Teilung der Wand knickt off, Newton springt dort hin und her: je Schritt neu eingrenzen (langsamer, überall sicher)
    for (let k = 0, q = r; k < 60; k++) { const p = onRow(L, f, f.P[1] + q.h * f.N[1] - L.yc(q.tau)); if (Math.abs(p.h - q.h) < STILL) return p; q = p; }
    return not("Außenseite der Längsrippe nicht gefunden");
  };
  const onRow = (L, f, dy) => {
    const P = [X.mir * f.P[0], f.P[2]], N = [X.mir * f.N[0], f.N[2]], off = tau => { const o = L.O(tau, dy); return (o[0] - P[0]) * N[1] - (o[1] - P[1]) * N[0]; };
    for (let d = 1e-3; d < 0.5; d *= 2) {
      const a = c.tau - d, b = c.tau + d;
      if (off(a) * off(b) > 0) continue;
      let tau = bisect(off, a, b);
      // in der Schleife einer Faltung: die Außenkante liegt davor oder dahinter
      const k = L.folds.find(k => tau > k.t1 && tau < k.t2);
      if (k) {
        const [g1, g2] = [off(k.t1), off(k.t2)], out = [[k.t1, g1, -1], [k.t2, g2, 1]].flatMap(([x, g, dir]) => { for (let d = 1e-3; d < 0.1; d *= 2) if (off(x + dir * d) * g <= 0) return [bisect(off, Math.min(x, x + dir * d), Math.max(x, x + dir * d))]; return []; });
        if (!out.length) not("an deren Faltung");
        tau = out.reduce((p, q) => Math.abs(q - c.tau) < Math.abs(p - c.tau) ? q : p);
      }
      const o = L.O(tau, dy);
      if (!stands(L, tau)) not("die Längsrippe endet dort");
      return { tau, h: ((o[0] - P[0]) * N[0] + (o[1] - P[1]) * N[1]) / (N[0] ** 2 + N[1] ** 2) };
    }
    return not("Kreuzung nicht gefunden");
  };
  // Lage s auf der Außenseite (levelRound) und Fuß dort
  const footOf = (s, vq) => s <= c0 ? X.foot(s * map.cu(vq) / c0, vq) : X.at(Math.asin(Math.min(1, (s - c0) / R)) / RIGHT, vq);
  const spots = free.filter(({ L }) => L.f > -1e-9).map(({ L }) => {
    const ys = qs.map(vq => { let y = Math.max(0, L.yc(c.tau)); for (let k = 0; k < 4; k++) y = Math.max(0, L.yc(onLong(L, footOf(y, vq)).tau)); return y; });
    // Faltung unter der Querrippe: Höhe der Längsrippe an beiden Seitenflächen, dazwischen gerade (ihre Kante X läuft nicht über die Querrippe)
    const [a, b] = [-half, half].map(vq => onLong(L, footOf(ys[1], vq)).tau).sort((p, q) => p - q), fold = L.folds.some(k => k.b0 > a && k.a1 < b);
    const memo = new Map(), endsAt = on => { const key = on.s.toFixed(12); if (!memo.has(key)) memo.set(key, [-half, half].map(q => onLong(L, on.at(q)).h)); return memo.get(key); };
    return { L, lo: Math.min(...ys), hi: Math.max(...ys), h: !fold ? f => onLong(L, f).h : (f, vq, on) => { const [e0, e1] = endsAt(on); return e0 + (e1 - e0) * (vq + half) / t; } };
  }).sort((a, b) => a.lo - b.lo);
  const room = Math.min(...qs.map(map.cu)) - flat, plain = spots.filter(p => p.hi + t <= room), round = spots.filter(p => p.hi + t > room);
  const m = plain.length ? F.meetAt(c, vq => { const q = map.wall(0, vq); return { P: [q.P[0], q.P[2]], N: [q.N[0], q.N[2]] }; }) : null;
  if (plain.length && !m) not("Längsrippe auf der ebenen Seite");
  const sOf = v => c0 + R * Math.sin(v * RIGHT);
  // Auf der Rundung steigt die Höhenrichtung (Hs · sin θ): eine Teilung t unter der Rippenmitte läge außen dicht an der Unterkante der Längsrippe
  // (2026-12-28: 0,23 mm). Sie rückt am Fuß so weit nach unten, dass der Abstand außen gilt
  const lean = s => s > c0 ? Math.max(c0, (s + Hs * c0 / R) / (1 + Hs / R)) : s;
  // je Längsrippe ein Bereich, auch auf der ebenen Seite: nur so gehört ihre Oberseite an der Kreuzung ihr allein (oberseiten.js). Ohne Platz zum Ausblenden
  // zwischen zweien einer für beide
  const flats = [];
  for (const p of plain) { const last = flats.at(-1); if (last && p.lo - last.hi < 2 * t + half) last.hi = p.hi; else flats.push({ lo: last ? p.lo - t : 0, hi: p.hi }); }
  const zones = [...flats.map(({ lo, hi }) => ({ lo, hi: hi + t, h: (f, vq) => m.top(vq) })), ...round.map(({ L, lo, hi, h }) => ({ L, lo: Math.max(0, lean(lo - t)), hi: hi + t, h }))];
  // Grenzen dicht an einer Teilung der Rippe rücken auf sie: sie gehören nicht zur Form (die Rippe ist dort noch bündig, t über deren Kante hinaus),
  // knapp daneben bliebe ein Streifen (2026-12-28: 0,002 mm neben dem Beginn des steigenden Deckels)
  const borders = secs.flatMap(sc => [0, 1].map(w => sc.wall ? sc.y(w, 0) : sOf(sc.at(w).v))), snap = s => borders.find(b => Math.abs(b - s) <= 0.3) ?? s;
  const end = c0 + R * Math.sin(LEVEL_MAX);
  // Oben umgekehrt: zum Fuß hin rückt die Teilung an die Oberkante der Längsrippe (2026-12-29: bis 0,008 mm). Der Abstand soll am Fuß gelten, soweit
  // darüber Platz zum Ausblenden bleibt
  const spread = s => s > c0 ? c0 + (s - c0) * R / map.r : s;
  zones.forEach((z, i) => { z.hi = Math.max(z.hi, Math.min(spread(z.hi), (zones[i + 1]?.lo ?? end) - t)); });
  zones.forEach((z, i) => { if (i || z.lo > 0) z.lo = Math.max(0, snap(z.lo)); z.hi = snap(z.hi); });
  // Die Längsrippe passt sich der Querrippe an (raiseAt): Zugabe als Parabel durch die Oberkante der Querrippe an den Rändern und in der Mitte des Bereichs.
  // Genau folgen kann sie ihr nicht: an der Mitte des Eckbogens springt deren Krümmung, die Längsrippe bräuchte dort eine Naht, beliebig nah an ihrer
  // Kante. Auf den Rest (Hundertstel) gleicht sich weiter die Querrippe an
  const plainAt = (s, vq) => {   // Rippe ohne Angleichen an der Lage s
    if (s <= c0) { const y = s * map.cu(vq) / c0, sc = secs.find(q => q.wall && y <= q.y(1, vq) + 1e-9) ?? secs.findLast(q => q.wall), f = X.foot(y, vq); return { ...f, h: sc.hy(y, vq) }; }
    const v = Math.asin(Math.min(1, (s - c0) / R)) / RIGHT, sc = secs.find(q => !q.wall && v <= q.at(1).v + 1e-12), a = sc.at(0).v, b = sc.at(1).v;
    const w = b - a < 1e-12 ? 0 : Math.abs(sc.at((v - a) / (b - a)).v - v) < 1e-13 ? (v - a) / (b - a) : bisect(x => sc.at(x).v - v, 0, 1);
    return endFoot(X, sc, w, vq);
  };
  const raises = [];
  for (const { L, lo, hi } of zones) {
    if (!L) continue;
    let r = L.raises.find(x => x.cross === c.id);
    if (!r) {
      const pts = [lo, (lo + hi) / 2, hi].map(s => {
        const f = plainAt(s, 0), T = [X.mir * (f.P[0] + f.h * f.N[0]), f.P[2] + f.h * f.N[2]], g = tau => { const { P, N } = L.base(tau); return (T[0] - P[0]) * N[1] - (T[1] - P[1]) * N[0]; };
        let e = 1e-3; while (e < 0.5 && g(c.tau - e) * g(c.tau + e) > 0) e *= 2;
        if (g(c.tau - e) * g(c.tau + e) > 0) not("Oberkante der Querrippe an der Längsrippe nicht gefunden");
        const tau = bisect(g, c.tau - e, c.tau + e), { P, N } = L.base(tau);
        return { tau, dy: f.P[1] + f.h * f.N[1] - L.yc(tau), g: (T[0] - P[0]) * N[0] + (T[1] - P[1]) * N[1] - Hs };
      });
      const [A, B, C] = pts, d1 = (B.g - A.g) / (B.dy - A.dy), d2 = ((C.g - B.g) / (C.dy - B.dy) - d1) / (C.dy - A.dy);
      r = F.raiseAt(c, L.f, B.tau, dy => A.g + (dy - A.dy) * (d1 + d2 * (dy - B.dy)));
      if (!r) continue;
      F.raise(r);
    }
    raises.push(r);
  }
  const last = zones.at(-1).hi;
  const steps = [...(zones[0].lo > 0 ? [[Math.max(0, zones[0].lo - 2 * t), zones[0].lo]] : []), ...zones.slice(1).map((z, i) => [zones[i].hi, z.lo]), [last, Math.min(last + 2 * t, end)]];
  if (steps.some(([a, b]) => b - a < half)) not("kein Platz zum Ausblenden");
  const first = zones[0].lo > 0 ? 1 : 0;
  // Unterschied zur Rippe ohne Längsrippen: im Bereich genau der zur Außenseite der Längsrippe, daneben läuft er mit Wert, Steigung und Krümmung vom Rand des
  // Bereichs auf 0 (Hermite, Grad 5). Bis 2026-12-29 lief die Außenseite der Längsrippe weiter und wurde ausgeblendet: neben ihr entfernt sie sich
  // vom Bogen der Querrippe, das ergab Beulen bis 1,3 mm
  const gapAt = (z, s, vq) => { const f = plainAt(s, vq); return z.h(f, vq, { s, at: q => plainAt(s, q) }) - f.h; };
  const rims = new Map(), rimOf = (z, s, dir, vq) => {   // Wert, Steigung und Krümmung am Rand s, zur Seite dir hin gemessen (dort gilt die Formel daneben)
    const key = `${s}|${dir}|${vq.toFixed(12)}`;
    if (!rims.has(key)) {
      const e = 0.05, g = [0, 1, 2, 3, 4].map(i => gapAt(z, s + dir * i * e, vq));
      rims.set(key, [g[0], (-25 * g[0] + 48 * g[1] - 36 * g[2] + 16 * g[3] - 3 * g[4]) / (12 * e), (35 * g[0] - 104 * g[1] + 114 * g[2] - 56 * g[3] + 11 * g[4]) / (12 * e * e)]);
    }
    return rims.get(key);
  };
  const fadeFrom = ([g, d, c], x, W) => { const u = x / W, u3 = u * u * u; return u >= 1 ? 0 : g * (1 - u3 * (10 - 15 * u + 6 * u * u)) + d * W * (u - u3 * (6 - 8 * u + 3 * u * u)) + c * W * W * u * u * (1 - u) ** 3 / 2; };
  const lift = (s, f, vq, on) => {
    const i = zones.findIndex(z => s >= z.lo - 1e-12 && s <= z.hi + 1e-12);
    if (i >= 0) return zones[i].h(f, vq, on);
    const k = steps.findIndex(([a, b]) => s > a && s < b);
    if (k < 0) return f.h;
    const [a, b] = steps[k], before = zones[k - first], after = zones[k - first + 1];
    return f.h + (before ? fadeFrom(rimOf(before, a, 1, vq), s - a, b - a) : 0) + (after ? fadeFrom(rimOf(after, b, -1, vq), b - s, b - a) : 0);
  };
  const cuts = steps.flat().filter(s => s > 0);
  const out = secs.flatMap(sc => {
    if (sc.wall) {
      const g = vq => map.cu(vq) / c0, a = sc.y(0, 0), b = sc.y(1, 0), k = [vq => sc.y(0, vq), ...cuts.filter(y => y > a + 0.3 && y < b - 0.3).map(y => vq => y * g(vq)), vq => sc.y(1, vq)];
      return k.slice(1).map((to, i) => ({ ...sc, y: (w, vq) => { const p = k[i](vq); return p + (to(vq) - p) * w; }, lift: (y, f, vq) => {
        // Lage s zwischen den Teilungen des Abschnitts: an ihnen für jede Querlage dieselbe, auch am Ende einer Rampe (fester Abstand zum Rand der Rundung)
        const from = k[i], u = (y - from(vq)) / (to(vq) - from(vq)), s = from(0) + (to(0) - from(0)) * u;
        return lift(s, f, vq, { s, at: q => X.foot(from(q) + (to(q) - from(q)) * u, q) });
      } }));
    }
    const s0 = sOf(sc.at(0).v), s1 = sOf(sc.at(1).v), ws = [0, ...cuts.filter(s => s > s0 + 0.3 && s < s1 - 0.3).map(s => bisect(w => sOf(sc.at(w).v) - s, 0, 1)), 1];
    return ws.slice(1).map((b, i) => ({ ...sc, at: w => sc.at(ws[i] + (b - ws[i]) * w), lift: (v, f, vq) => lift(sOf(v), f, vq, { s: sOf(v), at: q => X.at(v, q) }) }));
  });
  // Je Bereich ein Abschnitt; über den Rand der Rundung hinweg mit eigenem Weg (span)
  zones.forEach((z, i) => {
    if (z.hi <= c0 + 1e-9) return;
    const at = (sc, w) => sc.wall ? sc.y(w, 0) : sOf(sc.at(w).v), a = out.findIndex(sc => Math.abs(at(sc, 0) - z.lo) < 1e-6), b = out.findIndex(sc => Math.abs(at(sc, 1) - z.hi) < 1e-6);
    // ganz auf der Rundung: Teilungen des Umrisses darin (Beginn des Eckbogens) entfallen, die Höhe ist dort die der Längsrippe
    if (z.lo >= c0 - 1e-9) {
      if (a < 0 || b <= a) return;
      const old = out.slice(a, b + 1), v0 = old[0].at(0).v, v1 = old.at(-1).at(1).v;
      const h = v => { const sc = old.find(o => v <= o.at(1).v) ?? old.at(-1), p = sc.at(0).v, q = sc.at(1).v; return sc.at(Math.min(1, Math.max(0, (v - p) / (q - p)))).h; };
      out.splice(a, b - a + 1, { ...old[0], at: w => { const v = v0 + (v1 - v0) * w; return { v, h: h(v) }; } });
      return;
    }
    if (a < 0 || b <= a) not(`Bereich ${i} am Rand der Rundung nicht einzeln`);
    // Weg a des Fußes: bis c0 an der Wand (Höhe, je Querlage auf den eigenen Rand bezogen), dahinter auf der Rundung, am Rand mit gleicher Geschwindigkeit.
    // Diese hat jede Querlage für sich: der Radius der Rundung ändert sich über die Rippendicke (15,75 bis 16,26 mm), und die Fußlinie läuft dort leicht
    // zur Seite. Mit dem Radius der Mitte knickten die Rippenseiten am Rand der Rundung um 1,5 %, die Fläche brauchte endlos Stützstellen (2026-12-29)
    const v1 = out[b].at(1).v, r0 = map.r, A = z.lo, B = c0 + v1 * RIGHT * r0;
    // Beginn an der Wand: genau die Teilung davor. Liegt der Bereich auf dem Ende einer Rampe (snap), läuft die in festem Abstand zum Rand der Rundung, nicht im
    // Verhältnis zu ihm: an den Seiten der Rippe blieb sonst ein Spalt von 0,06 mm (2026-12-29)
    const start1 = out[a], y0 = vq => start1.wall ? start1.y(0, vq) : A * map.cu(vq) / c0;
    const starts = new Map(), startOf = vq => {   // Höhe und Querlage je mm Weg am Beginn der Rundung
      const key = vq.toFixed(12);
      if (!starts.has(key)) {
        const e = 1e-4, h = 1e-3, [p0, p1, p2] = [0, e, 2 * e].map(v => X.at(v, vq).P), qa = X.at(0, vq + h).P, qb = X.at(0, vq - h).P;
        const D = p0.map((v, k) => (4 * p1[k] - 3 * v - p2[k]) / (2 * e * r0 * RIGHT)), Q = qa.map((v, k) => (v - qb[k]) / (2 * h));
        starts.set(key, { y: D[1], q: (D[0] * Q[0] + D[2] * Q[2]) / (Q[0] ** 2 + Q[2] ** 2) });
      }
      return starts.get(key);
    };
    const fibre = (w, vq) => {
      const s = A + (B - A) * w, from = y0(vq), g = (map.cu(vq) - from) / (c0 - A), N = X.at(v1 * w, vq).N;
      if (s > c0) return { ...X.at((s - c0) / (r0 * RIGHT), vq), N };
      const D = startOf(vq), b = (s - c0) * ((s - A) / (c0 - A)) ** 2;
      return { ...X.foot(from + (s - A) * g + (D.y - g) * b, vq + D.q * b), N };
    };
    out.splice(a, b - a + 1, { span: (w, vq) => { const f = fibre(w, vq); return { ...f, h: z.h(f, vq, { s: w - 10, at: q => fibre(w, q) }) }; }, at: w => ({ v: Math.max(0, (A + (B - A) * w - c0) / (r0 * RIGHT)) }) });
  });
  // Abschnitte ganz in einem Bereich liegen oben auf der Längsrippe (flush): der Bau hält dort EPS_FORM ein, auch über einer Grenze der Wand (rough)
  for (const [i, sc] of out.entries()) {
    const [a, b] = [0, 1].map(w => sc.span ? null : sc.wall ? sc.y(w, 0) : sOf(sc.at(w).v));
    if (sc.span || zones.some(z => a > z.lo - 1e-6 && b < z.hi + 1e-6)) out[i] = { ...sc, flush: true };
  }
  if (!round.length) return { secs: out, meet: { ...meet, level: true, raises } };   // alle auf der ebenen Seite, nur das Ausblenden reicht auf die Rundung
  // Abschnitte, deren Seiten die Längsrippen auf der Rundung ganz abschneiden: Anfang außen unter der untersten, Ende in halber Tiefe über der obersten
  const yAt = (sc, w, lam) => [-half, half].map(vq => { const f = endFoot(X, sc, w, vq); return f.P[1] + (lam ?? f.h) * f.N[1]; });
  let from = out.length - 1, to = 0;
  while (from > 0 && Math.max(...yAt(out[from], 0)) > round[0].lo - half - 0.1) from--;
  while (to < out.length && Math.min(...yAt(out[to], 1, -X.depth / 2)) < round.at(-1).hi + half + 0.1) to++;
  if (to >= out.length || Math.max(...yAt(out[from], 0)) > round[0].lo - half - 0.1) not("Seiten zu kurz");
  return { secs: out, meet: { ...meet, level: true, raises, cut: { from, to, on: F.long.flatMap((L, i) => round.some(p => Math.abs(p.L.f - Math.abs(L.f)) < 1e-9) ? [i] : []) } } };
}

/**
 * Mehrere Längsrippen (Mitten ys) auf der ebenen Seite: je eine ein eigenes Band, in dem die Querrippe ihre Außenseite hat, dazwischen weich zurück – sonst
 * gehörte deren Oberseite an der Kreuzung keiner allein (oberseiten.js). Ohne Platz dazwischen ein Band für beide. Außen wie fade (fadeOut).
 * @returns {{ bands: [lo, hi][], cuts, part(y) }}  für |y|
 */
function bandsOf({ a, b, part }, ys, t) {
  const bands = [];
  for (const y of ys.filter(y => y > -1e-9).sort((p, q) => p - q)) { const last = bands.at(-1); if (last && y - t - last[1] < t) last[1] = y + t; else bands.push([last ? y - t : 0, y + t]); }
  bands.at(-1)[1] = a;   // = Mitte der äußersten + t (meetAt)
  const gaps = bands.slice(1).map(([lo], i) => ({ from: bands[i][1], to: lo, w: Math.min(2 * t, (lo - bands[i][1]) / 2) })), soft = x => x * x * x * (x * (6 * x - 15) + 10);
  return { bands, cuts: [...new Set([...gaps.flatMap(g => [g.from, g.from + g.w, g.to - g.w, g.to]), a, b])], part: y => {
    const g = gaps.find(g => Math.abs(y) > g.from && Math.abs(y) < g.to);
    return g ? soft(Math.max(0, 1 - Math.min(Math.abs(y) - g.from, g.to - Math.abs(y)) / g.w)) : part(y);
  } };
}

/**
 * Abschnitte der Seitenwand um rise(y, vq) [mm] höher, anteilig nach part(y) (fadeOut), geteilt an dessen Grenzen (fits; half: halbe Rippendicke). flush: ein Stück davon liegt in einem Band, also auf der Außenseite der Längsrippe.
 */
function fadeSections(secs, { a, b, part, bands = [[0, a]], cuts = [a, b] }, rise, Hs, half) {
  const across = [-half, 0, half], signed = bands.flatMap(([p, q]) => p > 0 ? [[p, q], [-q, -p]] : [[-q, q]]);
  return secs.flatMap(sc => {
    if (!sc.y) return [sc];
    const hy = (y, vq) => { const h = sc.hy(y, vq), k = part(y); return k > 0 ? h * (1 + k * rise(y, vq) / Hs) : h; };
    const k = [vq => sc.y(0, vq), ...cuts.flatMap(y => [-y, y]).sort((p, q) => p - q).map(y => () => y).filter(cut => fits(sc, cut, half)), vq => sc.y(1, vq)];
    const onBand = (from, to) => signed.some(([p, q]) => across.some(vq => Math.min(to(vq), q) - Math.max(from(vq), p) > 1e-9));
    return k.slice(1).map((end, i) => ({ ...sc, y: (w, vq) => { const p = k[i](vq); return p + (end(vq) - p) * w; }, hy, ...(onBand(k[i], end) ? { flush: true } : {}) }));
  });
}

/** Rampen einer Seitenrippe: [unten, oben] als deckHeight; Kürzung am Zylinder nicht nachgebaut (wirft). */
function sideHeights(fl, map, bosses, what) {
  const r = fl.ramps?.cross ?? { start: 0, end: 0 }, H = fl.height, out = [r.start, r.end].map(length => deckHeight({ rv: map.r, H, ramp: { length: length > 0 ? length : 0, shape: r.shape }, flush: r.flush }));
  const c = map.cu(0), half = c + (r.flush ? RIGHT : RIGHT - DECK_END) * map.r;
  for (const b of bosses) {
    if (!r.through && ((r.start > 0 && r.start > half + b.yc - b.rc) || (r.end > 0 && r.end > half - b.yc - b.rc))) throw new Error(`${what}: Rampe bis in den Zylinder (nicht abgedeckt)`);
  }
  if (out.some(x => x.lo > RIGHT - 0.05)) throw new Error(`${what}: Rampe beginnt erst auf der Seitenwand (nicht abgedeckt)`);
  return out;
}

/** Tiefe in der Wand auf der Rundung. */
const depthOf = (want, map, what) => { const depth = Math.min(want, map.rMin / 2); if (!(depth >= MIN_DEPTH)) throw new Error(`${what}: Radius ${map.rMin.toFixed(2)} zu klein (nicht abgedeckt)`); return depth; };

/** Querrippen der Seitenwände, die im runden Übergang liegen (dort endet die ebene Seite unter dem Deckel) oder die ein Ring mitbaut (ringsOnRounding). */
const sidesOnRounding = (d, F) => {
  const half = d.wallRibs.thickness / 2, tauL = hasRounding(d.morph) ? F.sp.mo.tauL : null;
  return F.cross.filter(c => { if (c.ring || tauL === null) return !!c.ring; const a = F.sp.offAt(c.tau), b = F.sp.offAt(tauL); return c.tau < tauL || Math.hypot(a[0] - b[0], a[1] - b[1]) <= half; });
};
/** Durchgehende Rippen, die roundEnds an beiden Enden baut: je Rippe ein Ende. */
const throughRibs = ends => ends.filter((X, i) => X.joined !== undefined && ends.findIndex(Z => Z.joined === X.joined) === i && ends.some(Z => Z.joined === X.joined && Z.side !== X.side));

/** Liegen Deckelrippe und Seitenrippe an derselben Stelle? Eine Deckelrippe mit Zylindern besteht aus mehreren Stücken: jedes für sich fragen. */
const sameSpot = (rib, c) => rib.rimZ !== undefined && c.z !== undefined && Math.abs(rib.rimZ - c.z) < 1e-6;

/**
 * Seitenrippen auf der Rundung als eigene Körper (rechts); die mit einer Deckelrippe durchgehenden baut roundEnds mit.
 * @returns {{ own: [{ c, depth, secs, foot(sc, w, vq) → { P, N, h } }], skip: Set der Querrippen (id), die der gewöhnliche Bau auslässt,
 *   joined: [{ c, faces, level, cut, end }] durchgehende; cut: Längsrippen auf der Rundung (levelEnds), end: rechtes Ende mit den gebauten Seiten; level: an ihren Seitenflächen enden die Längsrippen (meetSections) }}
 */
export function roundSides(d, G, ends = roundEnds(d, G)) {
  const own = [], skip = new Set(), joined = [];
  if (!d.wallRibs.flank || !(hasRounding(d.morph) || d.wallRibs.flank.cross.some(c => c.ring))) return { own, skip, joined };
  const w = d.wallRibs, half = w.thickness / 2, F = flankGeometry(d);
  let R = null;
  for (const c of sidesOnRounding(d, F)) {
    skip.add(c.id);
    // rechts und links (Beginn und Ende der Deckelrippe) baut roundEnds sie nur gemeinsam – sonst fehlte sie auf einer Seite
    const through = ends.filter(X => X.joined === c.id), at = new Set(through.map(X => X.side));
    if (at.size === 2) { joined.push({ ...through[0].meet, level: through.every(X => X.meet.level), end: through.find(X => X.mir > 0) }); continue; }
    if (at.size) throw new Error(`Seitenrippe ${c.id}: nur auf einer Seite mit der Deckelrippe durchgehend (nicht abgedeckt)`);
    R ??= roundingOf(d, G, F.sp);
    const what = `Seitenrippe ${c.id} auf der Rundung`;
    const map = cornerMap(R, { plan: (t, vq) => [c.P[0] - t * c.N[0] + vq * c.T[0], c.P[1] - t * c.N[1] + vq * c.T[1]], out: G.tilt ? null : () => c.N, tEnd: 0, scale: 10, half, what });
    const depth = depthOf(F.e, map, what), hd = sideHeights(w.flank, map, F.bosses.filter(b => b.cross === c.id), what), rc = w.flank.ramps?.cross ?? { start: 0, end: 0 }, o = i => ({ rv: map.r, H: w.flank.height, flush: rc.flush, depth, ramp: { length: (i ? rc.end : rc.start) || 0, shape: rc.shape } });
    const corner = i => sideSections(hd[i], o(i));
    const { secs, tops } = matchSections({ low: corner(0).map(sc => ({ ...sc, low: true })), wall: wallSections(map, hd, null, F.t / 2), back: corner(1).reverse().map(sc => ({ ...sc, back: true })) }, c, map, F, what);
    own.push({ c, rough: map.rough, depth, secs, tops, half, foot: (sc, x, vq) => footAt(map, sc, x, vq) });
  }
  return { own, skip, joined };
}

/** Fußpunkt, Richtung und Höhe einer Seitenrippe an der Stelle w des Abschnitts (low: unterhalb der Achse gespiegelt). */
function footAt(map, sc, w, vq) {
  if (sc.y) { const y = sc.y(w, vq), q = map.wall(y, vq); return { P: q.P, N: q.N, h: sc.hy(y, vq) }; }
  const { v, h } = sc.at(sc.back ? 1 - w : w, vq), q = map.at(v, vq);
  return sc.low ? { P: [q.P[0], -q.P[1], q.P[2]], N: [q.N[0], -q.N[1], q.N[2]], h } : { P: q.P, N: q.N, h };
}

/** Stück auf dem Deckel zwischen Rundung und Stoß als Abschnitt für die Prüfung (endFoot). */
export function deckSection(G, X) {
  const O = G.tilt ? null : G.outer(), C = X.capped?.seam ? X.capped : X.lean ?? null, plus = (p, k, q) => p.map((v, i) => v + k * q[i]);
  const at = (s, vq) => {
    const t = X.m.tOf(X.side ? X.m.L - s : s), h = C?.H ?? X.lam(s - X.s1(vq));
    if (G.tilt) { const f = G.frame(X.sp, t), q = G.onLine(f, vq, 0); return { P: q.p, N: f.N, h: G.onLine(f, vq, h).mu - q.mu }; }
    const p = X.sp.P(t), D = X.sp.D(t), l = Math.hypot(...D), x = p[0] + vq * D[1] / l, z = p[1] - vq * D[0] / l;
    return { P: [x, O.h(x, z), z], N: [0, 1, 0], h };
  };
  const from = C ? C.seam : X.s1, sOf = (w, vq) => { const s0 = from(vq); return s0 + (X.joint - s0) * w; };
  if (!C) return { deck: (w, vq) => at(sOf(w, vq), vq) };
  // Naht an der Bauhöhe oder am Ende der Rampe (leaningSeam): Punkt bei s im Anteil f der Höhe (0 Unterseite, 1 Oberkante in der Ebene). Rundung und Deckel liegen
  // neben dem Deckelrand etwas auseinander; der Abstand an der Naht klingt bis zum Stoß ab. Unterseite dort in der Tiefe des übrigen Stücks
  const bed = G.tilt ? G.DELTA : G.EMBED, bare = (s, f, vq, x) => { const q = at(s, vq), low = -X.depth + x * (X.depth - bed); return plus(q.P, low + f * (C.toCap(q) - low), q.N); }, memo = new Map();
  const gap = (f, vq) => { const key = f.toFixed(12) + "|" + vq.toFixed(12); if (!memo.has(key)) memo.set(key, plus(C.point(1, f, vq), -1, bare(C.start(f, vq), f, vq, 0))); return memo.get(key); };
  const point = (s, f, vq) => { const s0 = C.start(f, vq), x = (s - s0) / (X.joint - s0); return plus(bare(s, f, vq, x), 1 - x, gap(f, vq)); };
  return { point, side: (w, vq) => { const s = sOf(w, vq), top = C.toCap(at(s, vq)); return point(s, (X.depth + top / 2) / (X.depth + top), vq); }, deck: (w, vq) => {
    const s = sOf(w, vq), q = at(s, vq);
    if (!C.H) return { ...q, h: C.toCap(q) };
    // Ende der Rampe: bis zum Deckelrand folgt die Oberseite der Rundung, der Unterschied zum Deckel (bei 0,2 mm Abstand 0,001, bei 0,5 mm 0,003 mm) klingt mit dem Abstand ab
    const T = point(s, 1, vq), h = T.reduce((m, v, k) => m + (v - q.P[k]) * q.N[k], 0);
    return { P: plus(T, -h, q.N), N: q.N, h };
  } };
}

/** Fußpunkt, Richtung und Höhe eines Endes einer Deckelrippe (roundEnds) an der Stelle w des Abschnitts sc, Querlage vq. */
export function endFoot(X, sc, w, vq) {
  if (sc.flat) { const v = sc.flat(vq), f = X.at(v + (1 - v) * w, vq); return { ...f, h: capHeight(f, sc.cap) }; }   // capSections, eben
  if (sc.part) return endFoot(X, sc.of, sc.part(w, vq), vq);   // splitAtTurn
  if (sc.of) { const a = sc.from(vq), f = endFoot(X, sc.of, a + (sc.to(vq) - a) * w, vq); return { ...f, h: Math.min(f.h, capHeight(f, sc.cap)) }; }   // capSections
  if (sc.span) return sc.span(w, vq);   // levelOnRounding
  if (sc.wall) { const y = sc.y(w, vq), f = { ...X.foot(y, vq), h: sc.hy(y, vq) }; return sc.lift ? { ...f, h: sc.lift(y, f, vq) } : f; }
  if (sc.deck) return sc.deck(w, vq);
  const { v, h } = sc.at(w), q = X.at(v, vq), f = { ...q, h: q.raise ? q.raise(h) : h }; return sc.lift ? { ...f, h: sc.lift(v, f, vq) } : f;
}

/** Lage v auf der Rundung an der Stelle w eines Abschnitts; null: an der Seitenwand. */
const roundAt = (sc, w, vq) => sc.wall ? null : sc.flat ? sc.flat(vq) + (1 - sc.flat(vq)) * w : sc.of ? roundAt(sc.of, sc.from(vq) + (sc.to(vq) - sc.from(vq)) * w, vq) : sc.at(w).v;

/**
 * Verbundene Querrippe, senkrecht: liegt der Beginn ihres geraden Teils (turnLines) auf der Rundung, wird der Abschnitt dort geteilt, entlang der Linie
 * (sie läuft schräg über die Rippendicke, 0,3 mm). Beide Teile haben am Stoß und an ihren Enden für jede Querlage dieselbe Ableitung nach w (Hermite), so
 * fügt der Bau sie wieder zu einer Fläche (nahtlos, wandrippen-rampen.js). Läuft die Linie über das Ende eines Abschnitts oder näher als MIN_PIECE daran
 * vorbei: glatte Fläche wie über einer Grenze der Wand (rough).
 */
function splitAtTurn(X, half) {
  const { th } = X.rib.form, a = X.m.aOf(X.side ? th : -th), s = X.side ? X.m.L - a : a, qs = [-half, 0, half], arc = X.r * RIGHT;
  const memo = new Map(), vOf = vq => { const key = vq.toFixed(12); if (!memo.has(key)) memo.set(key, bisect(v => X.sAt(v, vq) - s, 0, 1)); return memo.get(key); };
  const past = qs.map(vq => s - X.s1(vq));
  if (past.every(x => x >= MIN_PIECE)) return;   // auf dem Deckel: turnLines
  const rough = () => { X.rough = true; X.roughDeck = X.roughDeck || past.some(x => x > -MIN_PIECE); };
  if (past.some(x => x > -MIN_PIECE)) return rough();
  const split = secs => {
    const m = secs.findIndex(sc => !sc.wall && roundAt(sc, 1, 0) > vOf(0));
    if (m < 0 || !qs.every(vq => [0, 1].every(w => (w ? 1 : -1) * (roundAt(secs[m], w, vq) - vOf(vq)) * arc >= MIN_PIECE))) return null;
    const sc = secs[m], cuts = new Map(), cut = vq => { const key = vq.toFixed(12); if (!cuts.has(key)) cuts.set(key, bisect(w => roundAt(sc, w, vq) - vOf(vq), 0, 1)); return cuts.get(key); }, c0 = cut(0);
    if (qs.some(vq => c0 > 2 * cut(vq) || 1 - c0 > 2 * (1 - cut(vq)))) return null;   // sonst liefe der Teil rückwärts
    // von 0 nach len, Steigung an beiden Enden k
    const run = (w, len, k) => len * w * w * (3 - 2 * w) + k * w * (1 - w) * (1 - 2 * w), common = { of: sc, ...(sc.flush ? { flush: true } : {}), ...(sc.flat || sc.plane ? { plane: true } : {}) };
    return { m, secs: [...secs.slice(0, m), { ...common, part: (w, vq) => run(w, cut(vq), c0) }, { ...common, part: (w, vq) => 1 - run(1 - w, 1 - cut(vq), 1 - c0) }, ...secs.slice(m + 1)] };
  };
  const own = split(X.secs), cap = X.capped ? split(X.capped.secs) : null;
  if (!own || (X.capped && !cap)) return rough();
  X.secs = own.secs;
  if (cap) X.capped = { ...X.capped, secs: cap.secs };
  if (X.meet?.cut) { const { from, to } = X.meet.cut; X.meet = { ...X.meet, cut: { ...X.meet.cut, from: from > own.m ? from + 1 : from, to: to >= own.m ? to + 1 : to } }; }
}

/** Höhe über der Fläche, in der die Rippe die Ebene der Bauhöhe erreicht (entlang ihrer Höhenrichtung). */
const capHeight = (f, cap) => f.N[1] > 1e-9 ? (cap - f.P[1]) / f.N[1] : Infinity;

/**
 * Bauhöhe: gehört zur Form der Oberseite, das Ende wird nicht nachträglich geschnitten (der Schnitt verlor gekippt je nach Höhe alle Rippen,
 * gemessen 2026-12-25; senkrecht ließ er schmale Streifen neben der Naht am Deckelrand, 2026-12-26). Die Oberseite steigt vom freien Ende zum Deckel und kreuzt die Ebene höchstens einmal: dort wird der
 * Abschnitt geteilt, dahinter ist sie eben.
 * @returns {{ secs, deck, flat }}  secs: Abschnitte auf der Rundung, geteilt, Höhe höchstens bis zur Ebene; deck(vq): s der Kreuzung auf dem
 *   Deckel oder null; flat: am Stoß eben; seam(vq): s der Naht zwischen Rundung und Deckel, wenn sie nicht am Deckelrand liegt (sonst null)
 *
 * Naht am Deckelrand: sie gehört nicht zur Form, nur zur Teilung der Rippe. Liegt die Kreuzung näher als MIN_FLAT an ihr, rückt sie auf die
 * Kreuzung (sonst bliebe zwischen beiden ein Streifen beliebig kleiner Breite, gemessen 0,05 mm). Kreuzt die Rampe erst hinter dem Rand
 * (beyond), läuft der letzte Abschnitt mit seiner eigenen Formel bis zur Ebene weiter.
 */
export function capSections(G, X, cap, half, what) {
  const all = [...X.secs, deckSection(G, X)], qs = [-half, -half / 2, 0, half / 2, half], N = 100, not = why => { throw new Error(`${what}: Bauhöhe ${why} (nicht abgedeckt)`); };
  const top = (sc, x, vq) => { const f = endFoot(X, sc, x, vq); return f.P.map((v, k) => v + f.h * f.N[k]); };
  // Rippe am Rand der ausgerundeten Kehle, Bauhöhe bündig mit dem ebenen Deckel: am Stoß liegt eine Seite über der Ebene, die andere genau in ihr (bis auf
  // Rundung). Beide sind dort angekommen: in der Ebene zählt dann als erreicht (level), sonst wäre es ein Stoß, der nur auf einer Seite eben ist
  const ends = qs.map(vq => top(all.at(-1), 1, vq)[1] - cap), level = ends.some(x => x > EPS_FORM) && ends.some(x => x <= EPS_FORM) && ends.every(x => x > -1e-9);
  const over = (sc, x, vq) => top(sc, x, vq)[1] - cap + (level ? 1e-9 : 0);
  // Bündig mit der Oberkante gibt es nichts zu teilen. Über einem Knick steht die Oberseite dabei bis 0,008 mm über der Ebene (Ausrundung der
  // Bezugsfläche, Q2 bei Bauhöhe 60,4): kein eigenes ebenes Stück, ein Splitter; die Form ist auf die Ebene begrenzt (whole), ihre Fläche dort
  // ohnehin nur auf ROUGH_EPS genau. Die Schwelle wählt nur zwischen Teilen und Begrenzen, über die Ebene kommt die Form in keinem Fall
  const eps = m => (m < X.secs.length ? X.rough : X.roughDeck) ? 2 * ROUGH_EPS : EPS_FORM;
  let where = null;
  const near = seamAtCap();
  if (near) return near;
  const last = qs.map(vq => {
    const seen = [];   // Kreuzungen: Abschnitt und Schritt
    let prev = null;
    all.forEach((sc, m) => { for (let i = 0; i <= N; i++) {
      const f = endFoot(X, sc, i / N, vq), up = f.P[1] + f.h * f.N[1] > (level ? cap - 1e-9 : cap + eps(m));
      if (up && !(capHeight(f, cap) >= MIN_STEP)) not("unter der Fläche");
      if (prev !== null && up !== prev) seen.push([m, i]);
      prev = up;
    } });
    // am Stoß bündig oder darunter: davor steht nur die Ausrundung der Bezugsfläche über dem Knick heraus, die Form wird begrenzt statt geteilt
    if (!prev) seen.length = 0;
    if (seen.length > 1) not("mehrmals gekreuzt");
    const m = seen.length ? seen[0][0] : null;
    if (where === null) where = { m }; else if (where.m !== m) not("an der Grenze zweier Abschnitte");
    if (seen.length && seen[0][1] === 0) not("an der Grenze zweier Abschnitte");
    return prev;
  });
  if (last.some(v => v !== last[0])) not("am Stoß");
  const { m } = where, memo = new Map();
  const cross = vq => {
    const key = vq.toFixed(12);
    if (!memo.has(key)) { let lo = 0, hi = 1; for (let i = 0; i < 60; i++) { const x = (lo + hi) / 2; if (over(all[m], x, vq) > 0) hi = x; else lo = x; } memo.set(key, (lo + hi) / 2); }
    return memo.get(key);
  };
  if (m !== null) for (const vq of qs) {   // kein Stück schmaler als MIN_STEP
    const p = top(all[m], cross(vq), vq);
    for (const x of [0, 1]) if (Math.hypot(...top(all[m], x, vq).map((v, k) => v - p[k])) < MIN_STEP) not("an der Grenze zweier Abschnitte");
  }
  // dahinter ein einziges ebenes Stück bis zum Deckelrand: Knicke der Höhe über der Ebene (Ende der Rampe) sind weggeschnitten, eine Teilung dort
  // ließe nur kurze Kanten am Fuß der Rippe zurück (0,09 und 0,16 mm, gemessen 2026-12-25)
  const whole = sc => ({ of: sc, from: () => 0, to: () => 1, cap }), n = X.secs.length, crossedSec = X.secs[m];   // Abschnitt mit der Kreuzung
  const secs = !last[0] || m === n ? X.secs.map(whole)
    : m === null ? [{ flat: () => X.secs[0].at(0).v, cap }]
      : [...X.secs.slice(0, m).map(whole), { of: X.secs[m], from: () => 0, to: cross, cap }, { flat: vq => crossedSec.at(cross(vq)).v, cap }];
  const s0 = X.s1;
  return { secs, flat: last[0], deck: m === n ? vq => s0(vq) + (X.joint - s0(vq)) * cross(vq) : null, seam: null };

  function seamAtCap() {
    const n = X.secs.length, deck = all[n], gap = (p, q) => Math.hypot(...p.map((v, k) => v - q[k])), at1 = vq => X.at(1, vq);
    if (!qs.every(vq => over(deck, 1, vq) > 0)) return null;   // am Stoß nicht eben
    // Kreuzung im Abschnitt sc zwischen den Stellen a (darunter) und b (darüber)
    const root = (sc, a, b, vq) => { for (let i = 0; i < 60; i++) { const x = (a + b) / 2; if (over(sc, x, vq) > 0) b = x; else a = x; } return (a + b) / 2; };
    const first = vq => { for (let k = 0; k <= n; k++) for (let i = 1; i <= N; i++) if (over(all[k], i / N, vq) > 0) return over(all[k], (i - 1) / N, vq) > 0 ? null : { k, p: top(all[k], root(all[k], (i - 1) / N, i / N, vq), vq) }; return null; };
    const hits = qs.map(first);
    if (hits.some(h => !h)) return null;
    // Naht: vor ihr auf der Ebene (Kreuzung davor) bzw. auf der Rampe (Kreuzung dahinter)
    const rimTop = (h, vq) => { const f = at1(vq); return h.k < n ? f.P.map((v, k) => v + capHeight(f, cap) * f.N[k]) : top(deck, 0, vq); };
    if (!hits.some((h, i) => gap(h.p, rimTop(h, qs[i])) < MIN_FLAT)) return null;
    const m = Math.min(n - 1, ...hits.map(h => h.k)), sc = X.secs[m], beyond = hits.some(h => h.k === n);
    if (!sc.at || hits.some(h => h.k > m && h.k < n) || (beyond && m < n - 1)) not("an der Grenze zweier Abschnitte");
    const vMax = 1 + 3 * MIN_FLAT / (X.r * RIGHT), memo = new Map();   // die Naht bleibt vor dem Stoß (JOINT)
    const cross = vq => {
      const key = vq.toFixed(12);
      if (!memo.has(key)) {
        let a = 0, b = 1;
        while (over(sc, b, vq) <= 0) { a = b; b += 0.02; if (sc.at(b).v > vMax) not("am Deckelrand nicht erreicht"); }
        memo.set(key, root(sc, a, b, vq));
      }
      return memo.get(key);
    };
    for (const vq of qs) if (gap(top(sc, 0, vq), top(sc, cross(vq), vq)) < MIN_STEP) not("an der Grenze zweier Abschnitte");
    const whole = o => ({ of: o, from: () => 0, to: () => 1, cap });
    return { secs: [...X.secs.slice(0, m).map(whole), { of: sc, from: () => 0, to: cross, cap }], flat: true, deck: null, beyond, toCap: f => capHeight(f, cap), ...leaningSeam(X, sc, cross, f => capHeight(f, cap), not) };
  }
}

/**
 * Schräge Naht zwischen Rundung und Deckel, wenn die Oberseite dicht neben dem Deckelrand eine Kante hat (Bauhöhe: capSections, Ende der Rampe:
 * rampSeam): am Fuß auf dem Deckelrand, oben auf dieser Kante.
 * @param sc  letzter Abschnitt vor der Kante, er läuft mit seiner Formel über sein Ende hinaus; cross(vq): Stelle der Kante darin
 * @param top(f)  Höhe der Oberseite höchstens (f: endFoot)
 */
function leaningSeam(X, sc, cross, top, not) {
  // Die Naht steht schräg: am Fuß auf dem Deckelrand (dort hat die Schale ihre Kante), oben auf der Kreuzung – sonst bliebe unten der Streifen
  // (0,045 mm, gemessen 2026-12-26). Stelle im Abschnitt beim Anteil f der Höhe (0 Unterseite, 1 Oberkante), am Ende des Abschnitts
  const lowOf = f => f.raise ? f.raise(-X.depth) : -X.depth, lean = new Map();
  // Am Fuß läuft sie entlang der Höhenrichtung und neigt sich erst darüber (u² mit Grenze 4/3): Fußpunkt und Kante der Schale liegen in der Höhe
  // bis 7·10⁻⁴ mm auseinander, eine schon dort schräge Naht verfehlte die Kante um 6·10⁻⁵ mm
  const leanOf = vq => {
    const key = vq.toFixed(12);
    if (!lean.has(key)) {
      let a = 0, b = 1;
      while (sc.at(b).v < 1) { a = b; b += 0.02; if (b > 5) not("Deckelrand nicht gefunden"); }
      for (let i = 0; i < 60; i++) { const x = (a + b) / 2; if (sc.at(x).v < 1) a = x; else b = x; }
      const top1 = (o => Math.min(o.h, top(o)))(endFoot(X, sc, cross(vq), vq)), low1 = lowOf(X.at(1, vq));
      lean.set(key, { rim: (a + b) / 2, f0: -low1 / (top1 - low1) });
    }
    return lean.get(key);
  };
  const leanAt = (f, vq) => { const { rim, f0 } = leanOf(vq), u = (f - f0) / (1 - f0); return rim + (cross(vq) - rim) * 4 * u * u / (1 + 3 * u * u); };
  const point = (w, f, vq) => {
    const q = endFoot(X, sc, w * leanAt(f, vq), vq), t = f === 0 ? 0 : (o => Math.min(o.h, top(o)))(endFoot(X, sc, w * cross(vq), vq)), low = lowOf(q), lam = low + f * (t - low);
    return q.P.map((v, k) => v + lam * q.N[k]);
  };
  return { seam: vq => X.sAt(sc.at(cross(vq)).v, vq), point, footAt: vq => leanOf(vq).f0, start: (f, vq) => X.sAt(sc.at(leanAt(f, vq)).v, vq) };
}

/**
 * Ende der Rampe dicht am Deckelrand der Rundung (Abstand unter MIN_FLAT, davor oder dahinter): die Naht läuft oben dorthin, sonst bliebe zwischen
 * beiden ein Streifen beliebig kleiner Breite (0,07 mm bei 20 mm Rampe am runden Throat, gemessen 2026-12-27). Nur ohne Bauhöhe.
 * @returns {{ secs, seam, point, footAt, start, toCap, H } | null}  wie capSections; H: volle Höhe ab der Naht
 */
function rampSeam(X, H, half, what) {
  const n = X.secs.length, last = X.secs[n - 1], qs = [-half, 0, half], top = (sc, w, vq) => { const f = endFoot(X, sc, w, vq); return f.P.map((v, k) => v + f.h * f.N[k]); };
  if (X.height.end === null || !last.at) return null;
  const near = (sc, a, b) => qs.some(vq => { const q = top(sc, b, vq); return Math.hypot(...top(sc, a, vq).map((v, k) => v - q[k])) < MIN_FLAT; });
  // die Deckelrippe bildet dort die Oberseite (nicht eine höhere Seitenrippe)
  const own = (sc, w) => { const q = sc.at(w); return Math.abs(q.h - X.height.h(q.v * RIGHT)) < 1e-6; };
  const before = X.height.end < RIGHT;
  let sc = before ? X.secs[n - 2] : last;
  if (before) { if (!sc?.at || Math.abs(last.at(0).v * RIGHT - X.height.end) > 1e-9 || !own(last, 1) || !near(last, 0, 1)) return null; }
  else {
    const vEnd = X.height.end / RIGHT;
    if (!(vEnd > 1 + 1e-12) || (vEnd - 1) * RIGHT * X.r > 2 * MIN_FLAT) return null;
    if (last.whole) sc = last.whole;
    else {   // mit der Seitenrippe durchgehend: die Formel des Abschnitts läuft über den Rand hinaus weiter
      let a = 1, b = 1;
      while (last.at(b).v < vEnd) { a = b; b += 0.02; if (b > 2) return null; }
      for (let i = 0; i < 60; i++) { const x = (a + b) / 2; if (last.at(x).v < vEnd) a = x; else b = x; }
      const end = (a + b) / 2;
      sc = { at: w => last.at(w * end) };
    }
    if (!own(last, 1) || !own(sc, 1) || !near({ at: w => ({ v: 1 + (vEnd - 1) * w, h: X.height.h(RIGHT + (vEnd - 1) * RIGHT * w) }) }, 0, 1)) return null;
  }
  const not = why => { throw new Error(`${what}: Ende der Rampe ${why} (nicht abgedeckt)`); }, secs = [...X.secs.slice(0, before ? n - 2 : n - 1), sc];
  return { secs, H, toCap: q => q.h, ...leaningSeam(X, sc, () => 1, () => Infinity, not) };
}

/**
 * „Über die Seiten verbinden“: Querrippen, deren Ende an der Seite liegt, sind für den Bau durchgehende Rippen mit dem Umriss des Rings (rib.ring:
 * Seitenhöhe und Eckradius, vorher rib.corner); ihre Seitenrippe ist nicht mehr als verbunden gekennzeichnet. Am runden Throat drehen sie um dessen
 * Rundung, an der scharfen Kante (rib.sharp) um eine gedachte in der Wand (sharpRounding). An den Enden in Zylindern bleibt alles. Was die Formel der
 * Schale nicht abdeckt, bleibt unverändert.
 */
export function ringsOnRounding(d) {
  const w = d.wallRibs;
  if (!(d.wall > 0) || !w?.flank || !w.ribs.some(r => r.corner) || d.edgeR > 0) return d;
  let touched = () => false;
  if (hasRounding(d.morph)) try { touched = roundingTouched(shellPlan(d)); } catch { return d; }
  const zs = new Set(), ribs = w.ribs.map(rib => {
    if (!rib.corner) return rib;
    const c = ribCurve(d.s, rib.form), onRound = rib.range.map(t => touched(...c.P(t), w.thickness / 2)), sharp = !onRound.some(Boolean), rim = sharp ? outerEnds(rib) : onRound;
    zs.add(rib.z);
    const { corner, ...rest } = rib;
    return { ...rest, rim, rimZ: rib.z, ring: corner, ...(sharp ? { sharp } : {}) };
  });
  if (!zs.size) return d;
  return { ...d, wallRibs: { ...w, ribs, flank: { ...w.flank, cross: w.flank.cross.map(c => zs.has(c.z) ? { ...c, connect: { top: false, bottom: false }, ring: true } : c) } } };
}

/**
 * Umriss des Rings über Seitenwand und Rundung, wie die 3D-Ansicht (wall-ribs.js, ringOf): außen Hs vor der Wand, oben H über dem Deckel,
 * dazwischen ein Bogen, der um den Eckradius größer ist als die Rundung. Abschnitte über den Punkt der Außenkante (flushPoint): alle tangential.
 * @param o  { rv, H, Hs, r (Eckradius), a, m (flushHeight), re (Kantenradius der Wand: 0 an der scharfen Kante) }
 * @returns {{ secs (Rundung, v 0 … 1), wall(cu, from) → Abschnitte auf der Seitenwand, high: so weit reicht der Bogen auf sie hinunter }}
 */
function ringSections({ rv, H, Hs, r, a, m, re = rv }) {
  const A = a / m, Ro = Math.min(re + Math.min(r, Hs), A + Hs), snap = x => Math.abs(x) < MIN_FLAT ? 0 : x;
  // Mitte des Bogens (Abstand von der Mitte der Rundung) und Halbachsen: bliebe neben ihm weniger als MIN_FLAT gerade, reicht er bis an den Rand
  const cw = snap(A + Hs - Ro), cy = snap(rv + H - Ro), Rx = A + Hs - cw, Ry = rv + H - cy;
  const on = (w, u) => { const q = flushPoint(m * w, u, { rv, a, m }); return { v: q.th / RIGHT, h: q.h }; };
  const b0 = cy < 0 ? Math.asin(-cy / Ry) : 0, secs = [
    ...(cy > 0 ? [{ at: x => on(A + Hs, cy * x) }] : []),
    ...(Ro < MIN_FLAT ? [] : [{ at: x => { const b = b0 + (RIGHT - b0) * x; return on(cw + Rx * Math.cos(b), cy + Ry * Math.sin(b)); } }]),
    ...(cw > 0 ? [{ at: x => on(cw * (1 - x), rv + H) }] : [])];
  const high = Math.max(0, -cy);   // Bogen reicht so weit auf die Seitenwand hinunter (Eckradius größer als die Rippenhöhe)
  const hy = (y, cu) => { const u = y - cu - cy; return u <= 0 ? Hs : cw + Rx * Math.sqrt(Math.max(0, 1 - (u / Ry) ** 2)) - A; };
  const wall = (map, from) => {
    const knots = [() => from, ...(high > 0 ? [vq => map.cu(vq) - high] : []), vq => map.cu(vq)];
    if (knots.some((k, i) => i && k(0) - knots[i - 1](0) < MIN_FLAT)) throw new Error("Ring auf der Rundung: kein gerades Stück an der Seitenwand (nicht abgedeckt)");
    return knots.slice(1).map((k, i) => ({ wall: true, y: (x, vq) => { const p = knots[i](vq); return p + (k(vq) - p) * x; }, hy: (y, vq) => hy(y, map.cu(vq)) }));
  };
  return { secs, wall, high };
}

/**
 * Durchgehende Rippe: je Winkel die höhere von Deckel- und Seitenrippe (rib-corner.js: joinedCorner). Abschnitte 0 … 1 über v.
 * @param deck, side  deckHeight; side im Winkel gegen den Deckel
 */
function joinedSections(deck, side, rv) {
  const hi = RIGHT - side.lo, run = STEP_RUN / rv, end = deck.lo, on = (x, z) => x > (z ? -1e-12 : 0);
  const own = th => [on(th - end, true) ? deck.h(Math.max(th, end)) : 0, on(hi - th, true) ? side.h(Math.max(RIGHT - th, side.lo)) : 0];
  // stumpfes Ende der einen auf der anderen: von deren Höhe in einer schrägen Fläche der Länge STEP_RUN hinauf (eine Stufe hätte die Ansicht)
  const h = th => {
    const [a, b] = own(th), fa = Math.min(1, Math.max(0, (th - end) / run)), fb = Math.min(1, Math.max(0, (hi - th) / run));
    return a > b ? b + (a - b) * (deck.zero ? 1 : fa) : a + (b - a) * (side.zero ? 1 : fb);
  };
  const diff = th => { const [a, b] = own(th); return a - b; };
  const kinks = [...deck.kinks, ...side.kinks.map(k => RIGHT - k)];
  // Enden nur, wo sie über der anderen Rippe stehen
  for (const [tip, sg, z, up] of [[end, 1, deck.zero, diff], [hi, -1, side.zero, th => -diff(th)]]) if (!z && up(tip) > 1e-6) kinks.push(tip, tip + sg * run);
  let prev = diff(0);
  for (let i = 1; i <= 2000; i++) {
    const b = RIGHT * i / 2000, cur = diff(b);
    if (prev * cur < 0) { let lo = b - RIGHT / 2000, up = b; for (let k = 0; k < 60; k++) { const m = (lo + up) / 2; (diff(m) * prev > 0) ? (lo = m) : (up = m); } kinks.push((lo + up) / 2); }
    if (cur !== 0) prev = cur;
  }
  const cuts = [0, ...kinks.filter(k => k > 1e-3 && k < RIGHT - 1e-3).sort((a, b) => a - b).filter((k, i, l) => !i || k - l[i - 1] > 1e-3), RIGHT];
  // unter der anderen Rippe verborgene Knicke (z. B. der Beginn einer Rampe) teilen nicht
  return cuts.slice(0, -1).map((a, i) => ({ at: w => { const th = a + (cuts[i + 1] - a) * w; return { v: th / RIGHT, h: h(th) }; } }));
}

/**
 * Stoß an das übrige Netz (Abstand s vom Ende): ab JOINT hinter dem Ende der Rampe die erste Stelle, an der keine andere Rippe liegt und jede
 * Knicklinie des Deckels die Rippe entweder ganz davor oder ganz dahinter kreuzt. Höhenlinien laufen fast längs der Querrippen: schneidet eine nur
 * eine Ecke des Stücks ab, gibt es keine solche Stelle; dann der erste Stoß, den keine kreuzt, und das Stück davor als glatte Fläche (rough, ROUGH_EPS).
 * Steht die Rippe der Länge nach auf einer Linie, darf diese durch die Stirn laufen (split: deren Ober- und Unterkante sind dort geteilt).
 * Vor der ersten kreuzenden Rippe gesucht: ihre Oberseite und die geglättete lägen sonst fast aufeinander (Splitter bis 10⁻⁴ mm und gefaltete
 * Flächen, gemessen 2026-12-26); nur wenn dort keine Stelle ist, dahinter.
 * @returns {{ joint, roughDeck }}
 */
function jointOf(d, G, { rib, sp, m, side, s1, from, what }) {
  const w = d.wallRibs, half = w.thickness / 2, end = m.L - 2 * STRIP - 0.1, DS = 0.25, qs = [-half, -half / 2, 0, half / 2, half];
  const foot = (s, vq) => {
    const t = m.tOf(side ? m.L - s : s);
    if (G.tilt) { const q = G.onLine(G.frame(sp, t), vq, 0); return [q.x, q.z]; }
    const p = sp.P(t), D = sp.D(t), l = Math.hypot(...D); return [p[0] + vq * D[1] / l, p[1] - vq * D[0] / l];
  };
  // Kreuzungen je Linie und Querlage (auf DS genau; Abstand zum Stoß mindestens 2·DS)
  const lines = [...knickLines(G), ...turnLines(G, rib)], hits = lines.map(() => qs.map(q => ({ out: [], prev: null, s: s1(q) })));
  // nur so weit gesucht, wie ein Stoß geprüft wird (über die ganze gekippte Rippe dauerte es bis zu einer Minute, gemessen 2026-12-26)
  const scanTo = to => lines.forEach(({ f, live }, i) => qs.forEach((q, j) => { const x = hits[i][j]; for (; x.s <= Math.min(end, to); x.s += DS) { const p = foot(x.s, q), c = f(...p); if (x.prev !== null && x.prev * c < 0 && live(...p)) x.out.push(x.s); x.prev = c; } }));
  const others = w.ribs.filter(o => o !== rib).map(o => { const c = G.curveOf(o); return Array.from({ length: 601 }, (_, i) => c.P(c.a + (c.b - c.a) * i / 600)); });
  // am Stoß jede Knicklinie ganz auf einer Seite (sonst liefe sie durch die Stirn des übrigen Stücks)
  const crossed = s => { scanTo(s + 3 * DS); return hits.every(h => h.every(({ out: x }) => x.filter(v => v < s).length === h[0].out.filter(v => v < s).length && x.every(v => Math.abs(v - s) > 2 * DS))); };
  const apart = s => lines.every(({ f, live }) => { const c = qs.map(q => f(...foot(s, q))); return Math.min(...c.map(Math.abs)) > 2 * DS && c.every(v => v * c[0] > 0) || !live(...foot(s, 0)); });
  const clean = s => crossed(s) && apart(s);
  // Linien durch die Stirn, mindestens SPLIT_MIN von den Seiten und voneinander, oder keine. Nicht nachgebaut: Bauhöhe (Oberseite eben) und gekippt
  // (dort liegt der Knick oben bis 0,9 mm neben dem am Fuß, gemessen 2026-12-26)
  const split = s => {
    if (w.cap !== null || G.tilt) return false;
    const at = f => q => f(...foot(s, q)), on = lines.filter(({ f, live }) => live(...foot(s, 0)) && at(f)(-half) * at(f)(half) <= 0);
    // die übrigen laufen neben der Stirn vorbei, auch knapp
    const cuts = on.map(({ f }) => { const g = at(f); let lo = -half, hi = half; for (let i = 0; i < 40; i++) { const q = (lo + hi) / 2; g(q) * g(-half) > 0 ? (lo = q) : (hi = q); } return lo; });
    return [-half, ...cuts.sort((a, b) => a - b), half].every((q, i, l) => !i || q - l[i - 1] >= SPLIT_MIN);
  };
  // Abstand der Stirn zu anderen Rippen: möglichst 3 mm (sonst bliebe dazwischen ein schmales Stück Fläche), mindestens JOINT_GAP
  let first = from + JOINT;   // ab hier berührt sie eine andere Rippe
  while (first < end && !others.some(o => { const p = foot(first, 0); return o.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 2 * half); })) first += 2 * DS;
  for (const to of first < end ? [first, end] : [end]) for (const gap of [3, JOINT_GAP]) for (const [ok, roughDeck] of [[clean, false], [apart, true], [split, true]]) for (let s = from + JOINT; s < to; s += 2 * DS) {
    if (!ok(s)) continue;
    const ps = [-1, -0.5, 0, 0.5, 1].map(k => foot(s, k * (half + STRIP)));
    if (others.every(o => o.every(q => ps.every(p => Math.hypot(p[0] - q[0], p[1] - q[1]) > half + gap)))) return { joint: s, roughDeck };
  }
  throw new Error(`${what}: keine freie Stelle für den Stoß (nicht abgedeckt)`);
}

/**
 * Enden der Deckelrippen auf der Rundung.
 * @param d  brepInput mit wallRibs, G  deckGeometry(d)
 * @returns [{ rib, sp, m, side, joint, depth, secs, s1(vq), at(v, vq) → { P, N }, lam(x), rest }]  leer ohne runden Throat und Ringe
 *   s: Abstand vom Ende im Grundriss; joint: s am Stoß; x: Abstand hinter dem Deckelrand der Rundung
 *   lean: schräge Naht am Ende der Rampe (rampSeam) oder null; gekippt mit Bauhöhe dazu capped (capSections); secs und lam bleiben ohne sie (die Prüfung rechnet sie selbst ein)
 */
export function roundEnds(d, G) {
  const w = d.wallRibs, half = w.thickness / 2, morph = hasRounding(d.morph), sharp = w.ribs.some(r => r.sharp), out = [];
  if (!morph && !sharp) return [];
  const round = morph ? roundingOf(d, G) : null, touched = morph ? roundingTouched(round.sp0) : null;
  const F = w.flank ? flankGeometry(d) : null, near = F ? sidesOnRounding(d, F) : [], edge = sharp ? sharpRounding(d, G, F) : null;
  for (const rib of w.ribs) {
    if (rib.rimZ === undefined || (!morph && !rib.sharp)) continue;
    const R = rib.sharp ? edge : round, sp = G.curveOf(rib, false), on = rib.sharp ? t => (rib.rim[0] && t === sp.a) || (rib.rim[1] && t === sp.b) : t => touched(...sp.P(t), half), N = 400, T = i => i === N ? sp.b : sp.a + (sp.b - sp.a) * i / N;
    const hit = Array.from({ length: N + 1 }, (_, i) => on(T(i)));
    if (!hit.some(Boolean)) continue;
    const what = `Wandrippen: ${rib.id} auf der Rundung`;
    let n0 = 0, n1 = 0;
    while (n0 <= N && hit[n0]) n0++;
    while (n1 <= N && hit[N - n1]) n1++;
    if (n0 > N || hit.slice(n0, N + 1 - n1).some(Boolean)) throw new Error(`${what}: berührt sie nicht nur mit den Enden (nicht abgedeckt)`);
    const m = arcMap(sp), form = G.formOf(rib), cr = w.ramps.cross;   // Formel des Wegs auch hinter dem Ende des Stücks (die Seiten reichen etwas weiter)
    const mine = [];
    for (const side of [...(n0 ? [0] : []), ...(n1 ? [1] : [])]) {
      if (!rib.rim?.[side]) throw new Error(`${what}: Ende nicht auf dem Rand des Deckels (nicht abgedeckt)`);
      const tEnd = side ? sp.b : sp.a, mir = Math.sign(form.P(tEnd)[0]), dirOf = t => { const D = form.D(t), l = Math.hypot(...D) * (side ? 1 : -1); return [mir * D[0] / l, D[1] / l]; };
      // Höhenrichtung senkrechter Rippen im Grundriss: die des Wegs, verbunden überall die des geraden Teils (Wandnormale). Dem Weg folgend hörte ihre Drehung
      // an der Innenwand schlagartig auf: liegt die auf der Rundung, knickten Ober- und Unterseite dort um bis zu 3° (gemessen 2027-01-01)
      const heightDir = rib.form.th ? () => dirOf(side ? rib.form.th : -rib.form.th) : dirOf;
      const plan = G.tilt
        ? (t, vq) => { const q = G.onLine(G.frame(form, t), vq, 0); return [mir * q.x, q.z]; }
        : (t, vq) => { const p = form.P(t), D = form.D(t), l = Math.hypot(...D); return [mir * (p[0] + vq * D[1] / l), p[1] - vq * D[0] / l]; };
      const deck = G.tilt ? { frame: t => { const f = G.frame(form, t), m1 = a => [mir * a[0], a[1], a[2]]; return { P: m1(f.P), N: m1(f.N), B: m1(f.B), own: f }; }, onLine: (f, vq, lam) => G.onLine(f.own, vq, lam) } : null;
      const map = cornerMap(R, { plan, deck, out: G.tilt ? null : heightDir, tEnd, scale: Math.abs(sp.b - sp.a), half, what });
      const depth = depthOf(G.tilt ? -G.LAM_LO : d.wall / 2 + 1, map, what);
      const sAt = (v, vq) => { const a = m.aOf(map.find(v, vq)[0]); return side ? m.L - a : a; }, s1 = vq => sAt(1, vq);
      // Schnitt der Rundung entlang der Rippe: Tiefe bis zum Deckelrand; gekippt geht die Höhe senkrecht zur Wand nach außen
      const along = { a: s1(0), m: G.tilt ? s1(0) / map.r : 1 };
      const at = (v, vq) => { const q = map.at(v, vq); return { ...q, P: [mir * q.P[0], q.P[1], q.P[2]], N: [mir * q.N[0], q.N[1], q.N[2]] }; };
      const foot = (y, vq) => { const q = map.wall(y, vq); return { P: [mir * q.P[0], y, q.P[2]], N: [mir * q.N[0], q.N[1], q.N[2]] }; };
      const rimS = Math.max(s1(-half), s1(0), s1(half)), base = { rib, sp, m, side, mir, rough: map.rough, at, s1, sAt, r: map.r };
      if (rib.ring) {   // über die Seiten verbunden: bis zur halben Höhe (unten gespiegelt) bzw., nur oben oder unten, bis kurz vor die andere Kante
        const c = near.find(x => sameSpot(rib, x)), Hs = rib.ring.side, cu = Math.min(map.cu(-half), map.cu(0), map.cu(half));
        if (!c) throw new Error(`${what}: Ring ohne Seitenrippe (nicht abgedeckt)`);
        const R1 = ringSections({ rv: map.r, H: w.height, Hs, r: rib.ring.r, ...along, ...(rib.sharp ? { re: 0 } : {}) }), { joint, roughDeck } = jointOf(d, G, { rib, sp, m, side, s1, from: rimS, what });
        const M = meetSections(R1.wall(map, w.side === "both" ? 0 : END_GAP - cu), c, map, F, R1.high, true);
        const own = { ...base, depth: Math.min(depth, F.e), foot }, all = [...M.secs, ...R1.secs]
        mine.push({ ...own, roughDeck, meet: M.meet, secs: all, match: { c, map, flat: R1.high, both: w.side === "both" }, joined: c.id, lam: () => w.height, rest: 0, joint });
        continue;
      }
      const o = { rv: map.r, H: w.height, flush: cr.flush, ...along };
      const ramp = { length: side ? cr.end : cr.start, shape: cr.shape }, hd = deckHeight({ ...o, ramp });
      if (hd.lo > RIGHT - 0.05) throw new Error(`${what}: Rampe beginnt erst auf dem Deckel (nicht abgedeckt)`);
      const { joint, roughDeck } = jointOf(d, G, { rib, sp, m, side, s1, from: rimS + hd.rest, what });
      // Seitenrippe derselben Stelle, die sie auf der Rundung überlappt: eine durchgehende Rippe bis zur halben Höhe des Horns, unten gespiegelt
      const c = near.find(x => sameSpot(rib, x)), hs = c ? sideHeights(w.flank, map, F.bosses.filter(b => b.cross === c.id), what) : null, joined = !!c && hd.lo < RIGHT - hs[1].lo;
      if (joined) {
        const r = w.flank.ramps.cross;
        if (w.side !== "both" || r.start !== r.end) throw new Error(`${what}: durchgehende Rippe oben und unten verschieden (nicht abgedeckt)`);
        const M = meetSections(wallSections(map, hs, 0, F.t / 2).map(sc => ({ ...sc, wall: true })), c, map, F, hs[1].rest, G.tilt);
        const own = { ...base, depth: Math.min(depth, F.e), foot }, all = [...M.secs, ...joinedSections(hd, hs[1], map.r)]
        mine.push({ ...own, roughDeck, meet: M.meet, height: hd, secs: all, match: { c, map, flat: hs[1].rest, both: true }, joined: c.id, lam: hd.deck, rest: hd.rest, joint });
        continue;
      }
      mine.push({ ...base, roughDeck, depth, height: hd, secs: heightSections(hd, { rv: map.r, H: w.height, ramp, flush: cr.flush, depth, ...along }),
        lam: hd.deck, rest: hd.rest, joint });
    }
    if (mine.length === 2 && mine[0].joint + mine[1].joint > m.L - JOINT) throw new Error(`${what}: Enden treffen sich (nicht abgedeckt)`);
    for (const X of mine) X.what = what;
    out.push(...mine);
  }
  // Angleichen an die Längsrippen erst, wenn die Lage aller durchgehenden Rippen feststeht: deren Teilungen weichen ihnen aus, und dabei verschiebt sich
  // ihre Außenseite etwas (0,005 mm; an der Nennlage angeglichen blieb ein Streifen von 0,002 mm, gemessen 2026-12-28)
  const levels = X => X.match && (G.tilt || X.rib.ring);   // auf der Wandnormalen (meetSections)
  if (out.some(levels)) {
    const at = flankGeometry(d, throughRibs(out).map(X => X.meet));
    for (const X of out) if (levels(X)) { const { c, map, flat, both } = X.match; Object.assign(X, levelEnds(X.secs, X.meet, c, map, at, X, { flat, both, what: X.what })); }
  }
  for (const X of out) {
    const { what } = X;
    if (w.cap !== null) {
      // senkrecht geht auch der Schnitt (die Ebene streift z. B. die Kante des stumpfen Endes); gekippt verlor er Rippen
      try { X.capped = capSections(G, X, w.cap, half, what); } catch (e) { if (G.tilt) throw e; }
    } else if (X.height) X.lean = rampSeam(X, w.height, half, what);
  }
  if (!out.every(X => X.capped)) for (const X of out) delete X.capped;   // ein Weg für alle
  if (!G.tilt) for (const X of out) if (X.rib.form.th) splitAtTurn(X, half);
  return out;
}
