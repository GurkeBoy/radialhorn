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
import { shellPlan, roundingTouched } from "./morph.js";
import { DECK_END, flushBreak, flushHeight, flushPoint, rampAt, rampGap } from "../rib-corner.js";
import { EPS_FORM } from "./formen.js";
import { flankGeometry } from "./seitenrippen.js";
import { arcMap, JOINT_GAP, knickLines, ROUGH_EPS, STRIP } from "./wandrippen-rampen.js";

/** Stoß an das übrige Netz: so weit hinter dem Deckelrand der Rundung bzw. dem Ende der Rampe [mm]. */
const JOINT = 2;
/** Einbettung in die Wand auf der Rundung mindestens [mm]. */
const MIN_DEPTH = 0.5;
/** Tiefe, bis zu der jeder Auslauf unter die Fläche geht [mm]. */
const TAIL_DEPTH = 0.3;
const RIGHT = Math.PI / 2, E = 1e-4;
/** Durchgehende Rippe: Länge der Schräge an einem stumpfen Ende der einen auf der anderen [mm] (schmaler wäre sie in CAD nicht zu verrunden). */
const STEP_RUN = 1.5;
/** Stück der Oberseite neben der Kreuzung mit der Bauhöhe mindestens so lang bzw. hoch [mm] (wie zwischen zwei Knicklinien, wandrippen-rampen.js). */
const MIN_STEP = 0.05;
/** Gerades Stück der Oberseite, dessen Lage die Konstruktion wählt, mindestens so lang [mm] (schmaler ließe es sich in CAD nicht verrunden). */
const MIN_FLAT = 0.5;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Rundung als Fläche: A(τ, v), Grenzen ihrer Abschnitte, Höhe des Deckels darüber (Bezugsfläche gekippt, sonst Außenfläche). */
export function roundingOf(d, G, sp0 = shellPlan(d)) {
  const { sections, at } = sp0.mo, kMax = sections.at(-1).k, O = G.tilt ? null : G.outer();
  return {
    sp0, A: (tau, v) => { const k = Math.min(kMax, Math.max(0, Math.floor(tau))); return at(k, tau - k, v); },
    bounds: [sections[0].k + sections[0].u0, ...sections.map(s => s.k + s.u1)],
    surf: G.tilt ? G.refSurf : (x, z) => [O.h(x, z)], lift: G.tilt ? G.lift : (x, z, lam) => [x, O.h(x, z) + lam, z],
    kinks: G.tilt ? G.fillets.map(f => [f.a, f.b]) : O.creases.map(c => [c, c]), wOf: G.tilt ? G.wOf : O.wOf,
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
    if (!memo.has(key)) { const x = Math.min(39, Math.floor(v * 40)), f = v * 40 - x; memo.set(key, solve(v, vq, ...[0, 1].map(k => line[x][k] + (line[x + 1][k] - line[x][k]) * f))); }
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
   * cos θ · N0 + sin θ · N1, wie die Ansicht (rib-corner.js, cornerStations); Querrichtung B ebenso. Der Fuß der Querlage vq liegt auf derselben Zeile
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
    const across = v => { const N = unit(N0.map((x, k) => Math.cos(v * RIGHT) * x + Math.sin(v * RIGHT) * N1[k])), B = unit(cross(N, along(v))); return { N, B }; };
    const sgn = dot(across(0).B, plus) < 0 ? -1 : 1, off = deck ? rim(0).f.B.map((x, k) => x - sgn * across(1).B[k]) : [0, 0, 0];
    const rows = new Map(), axes = v => {   // je Zeile einmal: gilt für alle Querlagen
      const key = v.toFixed(13);
      if (!rows.has(key)) { const { N, B } = across(v), b = v * v * (3 - 2 * v); rows.set(key, { N, B: unit(B.map((x, k) => sgn * x + b * off[k])) }); }
      return rows.get(key);
    };
    const footOn = (v, vq) => {
      const q0 = raw(v, 0), b = v * v * (3 - 2 * v), { N, B } = axes(v), M = mid(v), one = rim(vq);
      const dP = seam(vq).dP, posOf = tau => { const th = v * RIGHT, r = A(tau, 1)[1] - A(tau, 0)[1], p = A(tau, v), c = A(tau, 0), h = R.surf(c[0], c[2])[0]; return [p[0] + b * dP[0], h - r * (1 - Math.sin(th)) + b * dP[1], p[2] + b * dP[2]]; };
      const want = vq + b * (deck ? dot(one.P.map((x, k) => x - mid(1)[k]), axes(1).B) - vq : 0);
      let tau = raw(v, vq).tau, P = null;
      if (vq !== 0) {
        const g = x => dot(posOf(x).map((y, k) => y - M[k]), B) - want;
        // Sekante mit Einschluss: g wächst oder fällt monoton entlang der Zeile
        let a = tau, c = tau + 1e-3, ga = g(a), gc = g(c);
        for (let i = 0; i < 60 && Math.abs(gc) > 1e-11 && gc !== ga; i++) { const n = c - gc * (c - a) / (gc - ga); a = c; ga = gc; c = Math.max(bounds[0], Math.min(bounds.at(-1), n)); gc = g(c); }
        if (!(Math.abs(gc) < 1e-7)) throw new Error(`${what}: Seite bei v ${v.toFixed(3)}, quer ${vq.toFixed(2)} nicht gefunden`);
        tau = c; P = posOf(tau);
      } else P = M;
      const own = deck ? one.N : N1, Nq = b === 0 ? N : unit(N.map((x, k) => x + b * (own[k] - N1[k])));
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
  return { lo, h, deck: x => H * rampAt(ramp, before + x, H), rest: on ? Math.max(0, ramp.length - before) : 0, before, kinks, zero: h(lo) < 1e-6 };
}

/**
 * Rampenlänge mit Bauhöhe: erreicht die Rampe die Ebene fast genau am Deckelrand der Rundung, bliebe zwischen beiden (sie laufen parallel) ein
 * Streifen beliebig kleiner Breite (Bauhöhe 55, Querrippe bei z ≈ 100: 0,05 mm, gemessen 2026-12-26). Sie wird dann um so viel länger oder kürzer
 * (die kleinere Änderung), dass MIN_FLAT dazwischen liegt.
 * @param hc  Höhe der Ebene über der Fläche am Deckelrand; o wie deckHeight
 */
export function rampAtCap(hc, o) {
  const { rv, H, ramp, flush, a = rv } = o;
  if (!(ramp.length > 0) || !(hc > 0 && hc < H)) return ramp;
  const before = flush ? a : arcOf(rv, a).x(RIGHT), find = (f, lo, hi) => { for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; f(m) < 0 ? (lo = m) : (hi = m); } return (lo + hi) / 2; };
  // Lauflänge der Kreuzung hinter dem Deckelrand; wächst mit der Rampenlänge
  const past = length => (H * rampAt({ ...ramp, length }, 0, H) >= hc ? 0 : find(x => H * rampAt({ ...ramp, length }, x, H) - hc, 0, length)) - before;
  if (Math.abs(past(ramp.length)) >= MIN_FLAT) return ramp;
  const [short, long] = [-1, 1].map(sg => find(length => past(length) - sg * MIN_FLAT, ramp.length / 2, 2 * ramp.length));
  return { ...ramp, length: ramp.length - short < long - ramp.length ? short : long };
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
  if (c[1] > 1e-9 && !line) {   // Bogen kleiner als die Rippe: beginnt mit einer Stufe
    const p0 = at(0).th, front = flush && p0 > hd.lo + 1e-6 ? [byAngle(hd.lo, p0)] : [];
    return [...front, byRamp(0, pTop), ...rest];
  }
  if (!flush || (!line && -c[1] >= low)) {   // läuft von selbst durch die Fläche
    const p0 = line ? -low * L / H : Math.asin((-low - c[1]) / c[0]);
    if (at(p0).th < 0) throw new Error("Rippe auf der Rundung: Auslauf reicht über die Rundung (nicht abgedeckt)");
    return [byRamp(p0, pTop), ...rest];
  }
  // bündig: die ganze Rampe zum freien Ende hin um bis zu low abgesenkt – eine Fläche, die die Wand schneidet, statt sie nur zu berühren
  // (Gerade: der Winkel wächst am Rand mit der Wurzel des Wegs – Parameter quadratisch, sonst keine glatte Fläche)
  return [between(0, 1, k => { const p = pTop * (line ? k * k : k), q = at(p); return { v: q.th / RIGHT, h: q.h - low * (1 - p / pTop) }; }), ...rest];
}

/**
 * Abschnitte einer Seitenrippe an einem Ende (vom Ende auf der Rundung zur Seitenwand): deckHeight im Winkel gegen den Deckel gespiegelt.
 */
const sideSections = (hd, o) => heightSections(hd, o).map(sc => ({ at: w => { const q = sc.at(w); return { v: 1 - q.v, h: q.h }; } }));

/** Gerades Stück an der Seitenwand zwischen den Rundungen: Knoten y (je Querlage) und Höhe; hd = [unten, oben], from: 0 (halbe Rippe) oder null. */
function wallSections(map, hd, from) {
  // Abstand hinter dem Rand der Rundung: x = cu − |y|; Ende der Rampe unten bei −cu + rest, oben bei cu − rest
  const h = (y, vq) => { const c = map.cu(vq); return Math.min(hd[0].deck(c + y), hd[1].deck(c - y)); }, c0 = map.cu(0);
  const knots = [from === null ? vq => -map.cu(vq) : () => from,
    ...(from === null && hd[0].rest > 0.05 ? [vq => -map.cu(vq) + hd[0].rest] : []), ...(hd[1].rest > 0.05 ? [vq => map.cu(vq) - hd[1].rest] : []), vq => map.cu(vq)];
  if (knots.some((k, i) => i && k(0) - knots[i - 1](0) < 0.05) || !(c0 > 0.05)) throw new Error("Seitenrippe auf der Rundung: Rampen treffen sich oder kein gerades Stück (nicht abgedeckt)");
  return knots.slice(1).map((k, i) => ({ y: (w, vq) => { const a = knots[i](vq); return a + (k(vq) - a) * w; }, hy: h }));
}

/** Rampen einer Seitenrippe: [unten, oben] als deckHeight; Kürzung am Zylinder nicht nachgebaut (wirft). */
function sideHeights(fl, map, bosses, what) {
  const r = fl.ramps?.cross ?? { start: 0, end: 0 }, H = fl.height, out = [r.start, r.end].map(length => deckHeight({ rv: map.r, H, ramp: { length: length > 0 ? length : 0, shape: r.shape }, flush: r.flush }));
  const c = map.cu(0), half = c + (r.flush ? RIGHT : RIGHT - DECK_END) * map.r;
  for (const b of bosses) {
    if (Math.abs(b.yc) + b.R > c - 0.05) throw new Error(`${what}: Zylinder ${b.id} auf der Rundung (nicht abgedeckt)`);
    if (!r.through && (r.start > half + b.yc - b.rc || r.end > half - b.yc - b.rc)) throw new Error(`${what}: Rampe bis in den Zylinder (nicht abgedeckt)`);
  }
  if (out.some(x => x.lo > RIGHT - 0.05)) throw new Error(`${what}: Rampe beginnt erst auf der Seitenwand (nicht abgedeckt)`);
  return out;
}

/** Tiefe in der Wand auf der Rundung. */
const depthOf = (want, map, what) => { const depth = Math.min(want, map.rMin / 2); if (!(depth >= MIN_DEPTH)) throw new Error(`${what}: Radius ${map.rMin.toFixed(2)} zu klein (nicht abgedeckt)`); return depth; };

/** Querrippen der Seitenwände, die im runden Übergang liegen (dort endet die ebene Seite unter dem Deckel). */
const sidesOnRounding = (d, F) => {
  const { tauL } = F.sp.mo, half = d.wallRibs.thickness / 2;
  return F.cross.filter(c => { const a = F.sp.offAt(c.tau), b = F.sp.offAt(tauL); return c.tau < tauL || Math.hypot(a[0] - b[0], a[1] - b[1]) <= half; });
};
/** Liegen Deckelrippe und Seitenrippe an derselben Stelle? Eine Deckelrippe mit Zylindern besteht aus mehreren Stücken: jedes für sich fragen. */
const sameSpot = (rib, c) => rib.rimZ !== undefined && c.z !== undefined && Math.abs(rib.rimZ - c.z) < 1e-6;

/**
 * Seitenrippen auf der Rundung als eigene Körper (rechts); die mit einer Deckelrippe durchgehenden baut roundEnds mit.
 * @returns {{ own: [{ c, depth, secs, foot(sc, w, vq) → { P, N, h } }], skip: Set der Querrippen (id), die der gewöhnliche Bau auslässt }}
 */
export function roundSides(d, G, ends = roundEnds(d, G)) {
  const own = [], skip = new Set();
  if (!(d.morph?.r > 0) || !d.wallRibs.flank) return { own, skip };
  const w = d.wallRibs, half = w.thickness / 2, F = flankGeometry(d);
  let R = null;
  for (const c of sidesOnRounding(d, F)) {
    if (c.connect) throw new Error(`Seitenrippe ${c.id}: Ring auf der Rundung (nicht abgedeckt)`);
    skip.add(c.id);
    // rechts und links (Beginn und Ende der Deckelrippe) baut roundEnds sie nur gemeinsam – sonst fehlte sie auf einer Seite
    const joined = new Set(ends.filter(X => X.joined === c.id).map(X => X.side));
    if (joined.size === 2) continue;
    if (joined.size) throw new Error(`Seitenrippe ${c.id}: nur auf einer Seite mit der Deckelrippe durchgehend (nicht abgedeckt)`);
    R ??= roundingOf(d, G, F.sp);
    const what = `Seitenrippe ${c.id} auf der Rundung`;
    const map = cornerMap(R, { plan: (t, vq) => [c.P[0] - t * c.N[0] + vq * c.T[0], c.P[1] - t * c.N[1] + vq * c.T[1]], out: G.tilt ? null : () => c.N, tEnd: 0, scale: 10, half, what });
    const depth = depthOf(F.e, map, what), hd = sideHeights(w.flank, map, F.bosses.filter(b => b.cross === c.id), what), rc = w.flank.ramps?.cross ?? { start: 0, end: 0 }, o = i => ({ rv: map.r, H: w.flank.height, flush: rc.flush, depth, ramp: { length: (i ? rc.end : rc.start) || 0, shape: rc.shape } });
    const corner = i => sideSections(hd[i], o(i));
    const secs = [...corner(0).map(sc => ({ ...sc, low: true })), ...wallSections(map, hd, null), ...corner(1).reverse().map(sc => ({ ...sc, back: true }))];
    own.push({ c, rough: map.rough, depth, secs, half, foot: (sc, x, vq) => footAt(map, sc, x, vq) });
  }
  return { own, skip };
}

/** Fußpunkt, Richtung und Höhe einer Seitenrippe an der Stelle w des Abschnitts (low: unterhalb der Achse gespiegelt). */
function footAt(map, sc, w, vq) {
  if (sc.y) { const y = sc.y(w, vq), q = map.wall(y, vq); return { P: q.P, N: q.N, h: sc.hy(y, vq) }; }
  const { v, h } = sc.at(sc.back ? 1 - w : w), q = map.at(v, vq);
  return sc.low ? { P: [q.P[0], -q.P[1], q.P[2]], N: [q.N[0], -q.N[1], q.N[2]], h } : { P: q.P, N: q.N, h };
}

/** Stück auf dem Deckel zwischen Rundung und Stoß als Abschnitt für die Prüfung (endFoot). */
export function deckSection(G, X) {
  const O = G.tilt ? null : G.outer();
  return { deck: (w, vq) => {
    const s0 = X.s1(vq), s = s0 + (X.joint - s0) * w, t = X.m.tOf(X.side ? X.m.L - s : s), h = X.lam(s - s0);
    if (G.tilt) { const f = G.frame(X.sp, t), q = G.onLine(f, vq, 0); return { P: q.p, N: f.N, h: G.onLine(f, vq, h).mu - q.mu }; }
    const p = X.sp.P(t), D = X.sp.D(t), l = Math.hypot(...D), x = p[0] + vq * D[1] / l, z = p[1] - vq * D[0] / l;
    return { P: [x, O.h(x, z), z], N: [0, 1, 0], h };
  } };
}

/** Fußpunkt, Richtung und Höhe eines Endes einer Deckelrippe (roundEnds) an der Stelle w des Abschnitts sc, Querlage vq. */
export function endFoot(X, sc, w, vq) {
  if (sc.flat) { const v = sc.flat(vq), f = X.at(v + (1 - v) * w, vq); return { ...f, h: capHeight(f, sc.cap) }; }   // capSections, eben
  if (sc.of) { const a = sc.from(vq), f = endFoot(X, sc.of, a + (sc.to(vq) - a) * w, vq); return { ...f, h: Math.min(f.h, capHeight(f, sc.cap)) }; }   // capSections
  if (sc.wall) { const y = sc.y(w, vq); return { ...X.foot(y, vq), h: sc.hy(y, vq) }; }
  if (sc.deck) return sc.deck(w, vq);
  const { v, h } = sc.at(w), f = X.at(v, vq); return { ...f, h: f.raise ? f.raise(h) : h };
}

/** Höhe über der Fläche, in der die Rippe die Ebene der Bauhöhe erreicht (entlang ihrer Höhenrichtung). */
const capHeight = (f, cap) => f.N[1] > 1e-9 ? (cap - f.P[1]) / f.N[1] : Infinity;

/**
 * Bauhöhe gekippter Rippen: gehört zur Form der Oberseite, das Ende wird nicht nachträglich geschnitten (der Schnitt verlor je nach Höhe alle
 * Rippen, gemessen 2026-12-25). Die Oberseite steigt vom freien Ende zum Deckel und kreuzt die Ebene höchstens einmal: dort wird der
 * Abschnitt geteilt, dahinter ist sie eben.
 * @returns {{ secs, deck, flat }}  secs: Abschnitte auf der Rundung, geteilt, Höhe höchstens bis zur Ebene; deck(vq): s der Kreuzung auf dem
 *   Deckel oder null; flat: am Stoß eben
 */
function capSections(G, X, cap, half, what) {
  const all = [...X.secs, deckSection(G, X)], qs = [-half, -half / 2, 0, half / 2, half], N = 100, not = why => { throw new Error(`${what}: Bauhöhe ${why} (nicht abgedeckt)`); };
  const top = (sc, x, vq) => { const f = endFoot(X, sc, x, vq); return f.P.map((v, k) => v + f.h * f.N[k]); }, over = (sc, x, vq) => top(sc, x, vq)[1] - cap;
  // Bündig mit der Oberkante gibt es nichts zu teilen. Über einem Knick steht die Oberseite dabei bis 0,008 mm über der Ebene (Ausrundung der
  // Bezugsfläche, Q2 bei Bauhöhe 60,4): kein eigenes ebenes Stück, ein Splitter; die Form ist auf die Ebene begrenzt (whole), ihre Fläche dort
  // ohnehin nur auf ROUGH_EPS genau. Die Schwelle wählt nur zwischen Teilen und Begrenzen, über die Ebene kommt die Form in keinem Fall
  const eps = m => (m < X.secs.length ? X.rough : X.roughDeck) ? 2 * ROUGH_EPS : EPS_FORM;
  let where = null;
  const last = qs.map(vq => {
    const seen = [];   // Kreuzungen: Abschnitt und Schritt
    let prev = null;
    all.forEach((sc, m) => { for (let i = 0; i <= N; i++) {
      const f = endFoot(X, sc, i / N, vq), up = f.P[1] + f.h * f.N[1] > cap + eps(m);
      if (up && !(capHeight(f, cap) >= MIN_STEP)) not("unter der Fläche");
      if (prev !== null && up !== prev) seen.push([m, i]);
      prev = up;
    } });
    if (seen.length > 1 || (seen.length && !prev)) not("mehrmals gekreuzt");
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
  const whole = sc => ({ of: sc, from: () => 0, to: () => 1, cap }), n = X.secs.length;
  const secs = !last[0] || m === n ? X.secs.map(whole)
    : m === null ? [{ flat: () => X.secs[0].at(0).v, cap }]
      : [...X.secs.slice(0, m).map(whole), { of: X.secs[m], from: () => 0, to: cross, cap }, { flat: vq => X.secs[m].at(cross(vq)).v, cap }];
  const s0 = X.s1;
  return { secs, flat: last[0], deck: m === n ? vq => s0(vq) + (X.joint - s0(vq)) * cross(vq) : null };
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
  const lines = knickLines(G), hits = lines.map(({ f, live }) => qs.map(q => { const out = []; let prev = null; for (let s = s1(q); s <= end; s += DS) { const c = f(...foot(s, q)); if (prev !== null && prev * c < 0 && live(...foot(s, q))) out.push(s); prev = c; } return out; }));
  const others = w.ribs.filter(o => o !== rib).map(o => { const c = G.curveOf(o); return Array.from({ length: 601 }, (_, i) => c.P(c.a + (c.b - c.a) * i / 600)); });
  // am Stoß jede Knicklinie ganz auf einer Seite (sonst liefe sie durch die Stirn des übrigen Stücks)
  const crossed = s => hits.every(h => h.every(x => x.filter(v => v < s).length === h[0].filter(v => v < s).length && x.every(v => Math.abs(v - s) > 2 * DS)));
  const apart = s => lines.every(({ f, live }) => { const c = qs.map(q => f(...foot(s, q))); return Math.min(...c.map(Math.abs)) > 2 * DS && c.every(v => v * c[0] > 0) || !live(...foot(s, 0)); });
  const clean = s => crossed(s) && apart(s);
  // Abstand der Stirn zu anderen Rippen: möglichst 3 mm (sonst bliebe dazwischen ein schmales Stück Fläche), mindestens JOINT_GAP
  for (const gap of [3, JOINT_GAP]) for (const [ok, roughDeck] of [[clean, false], [apart, true]]) for (let s = from + JOINT; s < end; s += 2 * DS) {
    if (!ok(s)) continue;
    const ps = [-1, -0.5, 0, 0.5, 1].map(k => foot(s, k * (half + STRIP)));
    if (others.every(o => o.every(q => ps.every(p => Math.hypot(p[0] - q[0], p[1] - q[1]) > half + gap)))) return { joint: s, roughDeck };
  }
  throw new Error(`${what}: keine freie Stelle für den Stoß (nicht abgedeckt)`);
}

/**
 * Enden der Deckelrippen auf der Rundung.
 * @param d  brepInput mit wallRibs, G  deckGeometry(d)
 * @returns [{ rib, sp, m, side, joint, depth, secs, s1(vq), at(v, vq) → { P, N }, lam(x), rest }]  leer ohne runden Throat
 *   s: Abstand vom Ende im Grundriss; joint: s am Stoß; x: Abstand hinter dem Deckelrand der Rundung
 *   gekippt mit Bauhöhe dazu capped (capSections); secs und lam bleiben ohne sie (die Prüfung rechnet sie selbst ein)
 */
export function roundEnds(d, G) {
  if (!(d.morph?.r > 0)) return [];
  const w = d.wallRibs, half = w.thickness / 2, R = roundingOf(d, G), touched = roundingTouched(R.sp0), out = [];
  const F = w.flank ? flankGeometry(d) : null, near = F ? sidesOnRounding(d, F) : [];
  for (const rib of w.ribs) {
    if (rib.rimZ === undefined) continue;
    const sp = G.curveOf(rib, false), on = t => touched(...sp.P(t), half), N = 400, T = i => sp.a + (sp.b - sp.a) * i / N;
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
      const plan = G.tilt
        ? (t, vq) => { const q = G.onLine(G.frame(form, t), vq, 0); return [mir * q.x, q.z]; }
        : (t, vq) => { const p = form.P(t), D = form.D(t), l = Math.hypot(...D); return [mir * (p[0] + vq * D[1] / l), p[1] - vq * D[0] / l]; };
      const deck = G.tilt ? { frame: t => { const f = G.frame(form, t), m1 = a => [mir * a[0], a[1], a[2]]; return { P: m1(f.P), N: m1(f.N), B: m1(f.B), own: f }; }, onLine: (f, vq, lam) => G.onLine(f.own, vq, lam) } : null;
      const map = cornerMap(R, { plan, deck, out: G.tilt ? null : dirOf, tEnd, scale: Math.abs(sp.b - sp.a), half, what });
      const depth = depthOf(G.tilt ? -G.LAM_LO : d.wall / 2 + 1, map, what);
      const s1 = vq => { const a = m.aOf(map.find(1, vq)[0]); return side ? m.L - a : a; };
      // Schnitt der Rundung entlang der Rippe: Tiefe bis zum Deckelrand; gekippt geht die Höhe senkrecht zur Wand nach außen
      const along = { a: s1(0), m: G.tilt ? s1(0) / map.r : 1 }, rim = map.at(1, 0), o = { rv: map.r, H: w.height, flush: cr.flush, ...along };
      const ramp = rampAtCap(w.cap === null ? Infinity : (w.cap - rim.P[1]) / rim.N[1], { ...o, ramp: { length: side ? cr.end : cr.start, shape: cr.shape } }), hd = deckHeight({ ...o, ramp });
      if (hd.lo > RIGHT - 0.05) throw new Error(`${what}: Rampe beginnt erst auf dem Deckel (nicht abgedeckt)`);
      const at = (v, vq) => { const q = map.at(v, vq); return { ...q, P: [mir * q.P[0], q.P[1], q.P[2]], N: [mir * q.N[0], q.N[1], q.N[2]] }; };
      const { joint, roughDeck } = jointOf(d, G, { rib, sp, m, side, s1, from: Math.max(s1(-half), s1(0), s1(half)) + hd.rest, what });
      // Seitenrippe derselben Stelle, die sie auf der Rundung überlappt: eine durchgehende Rippe bis zur halben Höhe des Horns, unten gespiegelt
      const c = near.find(x => sameSpot(rib, x)), hs = c ? sideHeights(w.flank, map, F.bosses.filter(b => b.cross === c.id), what) : null, joined = !!c && hd.lo < RIGHT - hs[1].lo;
      if (joined) {
        const r = w.flank.ramps.cross;
        if (w.side !== "both" || r.start !== r.end) throw new Error(`${what}: durchgehende Rippe oben und unten verschieden (nicht abgedeckt)`);
        const secs = [...wallSections(map, hs, 0).map(sc => ({ ...sc, wall: true })), ...joinedSections(hd, hs[1], map.r)];
        const foot = (y, vq) => { const q = map.wall(y, vq); return { P: [mir * q.P[0], y, q.P[2]], N: [mir * q.N[0], q.N[1], q.N[2]] }; };
        mine.push({ rib, sp, m, side, rough: map.rough, roughDeck, depth: Math.min(depth, F.e), at, s1, foot, height: hd, r: map.r, secs, joined: c.id, lam: hd.deck, rest: hd.rest, joint });
        continue;
      }
      mine.push({ rib, sp, m, side, rough: map.rough, roughDeck, depth, at, s1, height: hd, r: map.r, secs: heightSections(hd, { rv: map.r, H: w.height, ramp, flush: cr.flush, depth, ...along }),
        lam: hd.deck, rest: hd.rest, joint });
    }
    if (mine.length === 2 && mine[0].joint + mine[1].joint > m.L - JOINT) throw new Error(`${what}: Enden treffen sich (nicht abgedeckt)`);
    if (G.tilt && w.cap !== null) for (const X of mine) X.capped = capSections(G, X, w.cap, half, what);
    out.push(...mine);
  }
  return out;
}
