/**
 * Gerundete Längskanten des Radialhorns mit Rechteckquerschnitt aus den Formeln (Rollkugel, Review 2026-12 „Formel statt Netz“).
 * Herkunft: Prototyp validation/prototyp/out/kanten-mund.mjs; Herleitungen und Messungen in docs/architektur/koerper.md.
 *
 * Kugel vom Radius r (Kantenradius) rollt außen an Seitenwand und Deckel entlang. Mittelpunkt C: in der Draufsicht Wand + (t − r)·n,
 * Höhe = Erosion des Deckels um r. Deckel: Außenprofil (Parallelkurve des Seitenprofils im Abstand t) vor dem Fokus um die senkrechte
 * Achse durch den Fokus gedreht, dahinter flach (geprüft). Ohne Profilverrundung hat das Außenprofil am Aufweitungsbeginn einen
 * konkaven Knick: er wird mit einem Kreis vom Radius R ausgerundet (nur außen, edge-limit.js: kleinstes R, bei dem die Rundung glatt
 * bleibt; Füllhöhe höchstens FILL_MAX).
 *
 * Körper aus Flächen, je Abschnitt der Bahn vier Streifen mit gemeinsamem Gitter in Längsrichtung (gemeinsame Ränder sind dieselbe Kurve):
 *   Seite (Mittelebene h = 0 → Berührlinie S), Rundung unten und oben (C + r·slerp(N_seite, N_deckel, θ), geteilt bei θ_c, wo die Rundung
 *   am Mund die Kappe erreicht), Deckel (Linie gleicher Höhe von T zur Mittelebene x = 0: Kreis um die Fokusachse); der flache Teil des
 *   Deckels eine Ebene. Am Mund: Stirn, Zylinder um die Fokusachse, Kappe h = hMouth/2 + t; am Throat ein ebener Deckel. Ein Viertel
 *   (x ≥ 0, h ≥ 0), gespiegelt, genäht; die Luft (radial.js) abgezogen.
 *
 * Runder Throat (morph.r > 0): im Übergang ist der Radius außen R = r(s) + Kantenradius – jeder Punkt der Rundung wird in seiner Zeile gedreht
 * und gesenkt (morph.js, morphTurn), auch über Kehle und steigenden Deckel hinweg.
 *
 * Nicht abgedeckt (wirft, der Export nimmt dann das Netz): Stirn unter einem Winkel, Wand am Mund nicht radial, Mundbogen nicht um den
 * Fokus, Wand ohne Traktrix am Throat, Deckel hinter dem Fokus nicht flach (dicke Wände), Fußpunkt auf dem steigenden Prisma.
 */
import { hasRounding, hasTraktrix, makeProfile } from "../horn-math.js";
import { rimDelta } from "../rim.js";
import { entrancePieces, LS_APP, EPS_FORM } from "./formen.js";
import { sideProfile, buildRadial } from "./radial.js";
import { buildRadialSewnShell, shellPlan, morphPlan, morphTurn, mouthPlan, outerNormal } from "./morph.js";
import { createSurfaces, mouthRoundGrid } from "./flaeche.js";
import { innerSide, kehleArc, kehleRounding } from "../edge-limit.js";

function bisect(g, lo, hi, what) {
  let glo = g(lo);
  if ((glo < 0) === (g(hi) < 0)) throw new Error(`Kanten: ${what}: kein Vorzeichenwechsel`);
  for (let i = 0; i < 200; i++) {
    const m = (lo + hi) / 2, gm = g(m);
    if ((gm < 0) === (glo < 0)) { lo = m; glo = gm; } else hi = m;
    if (hi - lo <= 1e-15 * (1 + Math.abs(lo))) break;
  }
  return (lo + hi) / 2;
}

const slerp = (A, B, v) => {
  if (v === 0) return A;
  if (v === 1) return B;
  const w = Math.acos(Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])), sw = Math.sin(w);
  return [0, 1, 2].map(i => (Math.sin((1 - v) * w) * A[i] + Math.sin(v * w) * B[i]) / sw);
};

/**
 * Ausrundung der Kehle für den Entwurf (null mit Profilverrundung: kein Knick). Wirft, wenn es keine gibt (zu großer Kantenradius).
 */
export function kehleOf(d) {
  if (d.fillet) return null;
  const t = d.wall, r = d.edgeR, prof = makeProfile(d.s, d.rt, d.hMouth, d.curve, d.hypexT, null);
  const k = kehleRounding(d.s, d.rt, prof, t, r);
  if (k.R === null) throw new Error(`Kanten: Kehle am Aufweitungsbeginn nicht ausrundbar (Kantenradius ${r} mm${k.reason ? `, ${k.reason}` : ""})`);
  return kehleArc(d.s, innerSide(d.s, prof, null), t, r, k.R);
}

/**
 * Außenprofil der Seitenwand über w: flach, Ausrundung (kx), Parallelkurve.
 * Bei stark konkaver Verrundung (d.fillet mit Krümmungsradius < Wandstärke t, kx === null) faltet sich wOut(zq) = zq − t·m·n
 * zu einer Schleife (Schwalbenschwanz); dann wird einmalig das Faltfenster [wValley, wPeak] samt Faltknick wFold bestimmt,
 * sodass outerAt(w) immer den äußersten (oberen) Ast liefert wie die Hüllkurve – ohne Faltung bleibt der schnelle Einzel-bisect.
 */
export function makeOuterAt(d, side, kx) {
  const { par, h0, flatEnd } = side, t = d.wall;
  const wOut = zq => { const q = par(zq); return zq - t * q.m * q.n; };
  const z0 = kx ? kx.zq : flatEnd, zEnd = d.s.zApex;

  // Faltung suchen (nur möglich ohne Kehle-Bogen, also mit glatter Verrundung d.fillet)
  let fold = null;
  if (!kx && d.fillet) {
    const M = 600;
    let peakIdx = -1, valleyIdx = -1, prevW = wOut(z0);
    for (let k = 1; k <= M; k++) {
      const zq = z0 + (zEnd - z0) * k / M, w = wOut(zq);
      if (peakIdx < 0 && w < prevW - 1e-9) peakIdx = k - 1;
      if (peakIdx >= 0 && valleyIdx < 0 && w > prevW + 1e-9) { valleyIdx = k - 1; break; }
      prevW = w;
    }
    if (peakIdx >= 0) {
      const opt = (lo, hi, sign) => {
        const phi = (Math.sqrt(5) - 1) / 2;
        let a = lo, b = hi, c = b - phi * (b - a), e = a + phi * (b - a);
        let fc = sign * wOut(c), fe = sign * wOut(e);
        for (let it = 0; it < 80; it++) {
          if (fc > fe) { b = e; e = c; fe = fc; c = b - phi * (b - a); fc = sign * wOut(c); }
          else { a = c; c = e; fc = fe; e = a + phi * (b - a); fe = sign * wOut(e); }
        }
        return (a + b) / 2;
      };
      const dz = (zEnd - z0) / M;
      const zPeak = opt(Math.max(z0, z0 + (peakIdx - 1) * dz), Math.min(zEnd, z0 + (peakIdx + 1) * dz), +1);
      const zValley = valleyIdx >= 0
        ? opt(Math.max(zPeak, z0 + (valleyIdx - 1) * dz), Math.min(zEnd, z0 + (valleyIdx + 1) * dz), -1)
        : zEnd;
      const wPeak = wOut(zPeak), wValley = wOut(zValley);
      const evalLeft = w => {
        if (w <= flatEnd) return { h: h0 + t, s: 0 };
        const zp = w >= wPeak - 1e-12 ? zPeak : bisect(zq => wOut(zq) - w, z0 - 1e-9, zPeak, "Außenprofil links");
        const q = par(zp);
        return { h: q.h + t * q.n, s: q.m };
      };
      const evalRight = w => {
        const zp = w <= wValley + 1e-12 ? zValley : bisect(zq => wOut(zq) - w, zValley, Math.max(zValley + 1, w + t + 1), "Außenprofil rechts");
        const q = par(zp);
        return { h: q.h + t * q.n, s: q.m };
      };
      const wFold = bisect(w => evalLeft(w).h - evalRight(w).h, wValley, wPeak, "Faltknick");
      fold = { zPeak, zValley, wValley, wPeak, wFold, evalLeft, evalRight };
    }
  }

  function outerAt(w) {
    if (kx && w <= kx.wq) return { h: kx.P, s: 0 };
    if (kx && w <= kx.wb) { const dw = w - kx.wq, c = Math.sqrt(kx.R * kx.R - dw * dw); return { h: kx.P + kx.R - c, s: dw / c }; }
    if (fold) return w <= fold.wFold ? fold.evalLeft(w) : fold.evalRight(w);
    if (!kx && w <= flatEnd) return { h: h0 + t, s: 0 };
    const zp = bisect(zq => { const q = par(zq); return zq - t * q.m * q.n - w; }, kx ? kx.zq - 1e-9 : flatEnd - 1e-9, w + t + 1, "Außenprofil");
    const q = par(zp);
    return { h: q.h + t * q.n, s: q.m };
  }
  return { outerAt, fold };
}

/**
 * Formelteil (ohne OpenCascade): Kugelbahn, Abschnitte, Enden, Streifen als Funktionen F(w, v) je Abschnitt. Prüft, was er annimmt.
 * @param d  brepInput(exportDesign(…)) mit wall > 0, edgeR > 0, Radialhorn mit Rechteckquerschnitt
 */
export function edgePlan(d) {
  const { s } = d, t = d.wall, r = d.edgeR, zF = s.zFocus, L = 3 * r;
  if (!(t > 0 && r > 0 && r <= t)) throw new Error(`Kanten: Kantenradius ${r} mm außerhalb (0, ${t}]`);
  if (!hasTraktrix(s)) throw new Error("Kanten: Wand ohne Traktrix am Throat nicht abgedeckt");
  const side = innerSide(s, sideProfile(d), d.fillet), { par, z1 } = side, h0 = side.h0, flatEnd = side.flatEnd;
  const kx = kehleOf(d);
  const del = t - r;

  // ── Außenprofil exakt über w: flach, Ausrundung, Parallelkurve (bis zApex), Gerade ──
  const { outerAt } = makeOuterAt(d, side, kx);
  // Deckelhöhe über (x, z): Minimum aus Drehfläche (w = zF + |q − F|) und Prisma (w = z + |x|) – vor dem Fokus ist die Drehfläche die
  // niedrigere, dahinter das Prisma (Dreiecksungleichung)
  const Hx = (x, z) => outerAt(Math.min(zF + Math.hypot(x, z - zF), z + Math.abs(x))).h;
  const wFlat = kx ? kx.wq : flatEnd, P0 = h0 + t;
  // Kugel unter dem Prisma: Querschnitt senkrecht zur Auszugsrichtung, ξ = (x + z)/√2, Profil (w/√2, Po(w)); Mittelpunkt = Profilpunkt − r·N
  function erodePrism(x, z) {
    if (!(x > r)) {   // Scheibe reicht über x = 0: dort ist das Prisma ein Tal; flach, solange die ganze Scheibe im flachen Teil liegt
      if (z + Math.abs(x) + r * Math.SQRT2 <= wFlat) return { h: P0 - r, T: [x, P0, z], wT: z + Math.abs(x) };
      throw new Error(`Kanten: Kugel über x = 0 außerhalb des flachen Deckels (x ${x.toFixed(2)}, z ${z.toFixed(2)})`);
    }
    const xi = (x + z) / Math.SQRT2;
    const g = w => { const o = outerAt(w), l = Math.sqrt(o.s * o.s + 0.5); return w / Math.SQRT2 + r * o.s / l - xi; };
    const w = bisect(g, Math.SQRT2 * (xi - r) - 1e-9, Math.SQRT2 * xi + 1e-9, "Prisma-Kugel");
    const o = outerAt(w), l = Math.sqrt(o.s * o.s + 0.5), sh = r * o.s / l / Math.SQRT2;
    return { h: o.h - r / (Math.SQRT2 * l), T: [x - sh, o.h, z - sh], wT: w };
  }
  // Kugeln, deren Scheibe die Fokusnaht überdeckt: der Deckel muss auf der ganzen Scheibe mindestens so hoch sein wie die Kugel
  function checkDisk(x, z, h) {
    let worst = Infinity;
    for (let i = 1; i <= 12; i++) for (let j = 0; j < 36; j++) {
      const dd = r * i / 12 * 0.999999, a = 2 * Math.PI * j / 36;
      worst = Math.min(worst, Hx(x + dd * Math.cos(a), z + dd * Math.sin(a)) - Math.sqrt(r * r - dd * dd) - h);
    }
    if (worst < -1e-9) throw new Error(`Kanten: Kugel bei x ${x.toFixed(2)}, z ${z.toFixed(2)} dringt ${(-worst).toExponential(2)} mm in den Deckel`);
  }
  // gedreht: Mittelpunkt und Fußpunkt T auf demselben Strahl vom Fokus; Parallelkurven des Innenprofils (gleiche Normale), in der Kehle der
  // Kreis um die Mitte der Ausrundung
  function erodeCore(x, z) {
    const rho = Math.hypot(x, z - zF), ux = rho > 0 ? x / rho : 0, uz = rho > 0 ? (z - zF) / rho : 1;
    if (kx && rho >= kx.m0 && rho <= kx.m1) {
      const sp = Math.min(kx.sb, (rho - kx.m0) / (kx.R + r)), cp = Math.sqrt(1 - sp * sp), mT = kx.m0 + kx.R * sp;
      return { h: kx.P + kx.R - (kx.R + r) * cp, T: [ux * mT, kx.P + kx.R - kx.R * cp, zF + uz * mT] };
    }
    const wC = zF + rho;
    // jenseits der Ausrundung liegt der Fußpunkt auf dem steigenden Teil (z′ ≥ zq): vor dem Knick gäbe es (bei r < t) eine zweite Lösung auf
    // dem flachen Teil, die nicht zum Außenprofil gehört
    const zLo = kx && rho > kx.m1 ? Math.max(kx.zq, wC - Math.abs(del) - 1) : wC - Math.abs(del) - 1;
    const zp = del === 0 ? wC : bisect(zq => { const q = par(zq); return zq - del * q.m * q.n - wC; }, zLo, wC + Math.abs(del) + 1, "Parallelkurve");
    const q = par(zp), mT = zp - t * q.m * q.n - zF;
    return { h: q.h + del * q.n, T: [ux * mT, q.h + t * q.n, zF + uz * mT] };
  }
  function erode(x, z) {
    let e = erodeCore(x, z);
    if (z < zF + r) {   // Prisma reicht in die Scheibe: Minimum aus beiden Flächen
      const pr = erodePrism(x, z);
      if (pr.h < e.h - 1e-12) {
        if (pr.wT > wFlat) throw new Error(`Kanten: Fußpunkt auf dem steigenden Deckel hinter dem Fokus (w ${pr.wT.toFixed(3)})`);
        e = { h: pr.h, T: pr.T };
      }
    }
    if (Math.abs(z - zF) < r) checkDisk(x, z, e.h);
    return e;
  }

  // ── Wand in der Draufsicht: Traktrix, Übergang, Gerade bis über den Mund (Bahn über Mund und Throat hinaus) ──
  const pieces = entrancePieces(s, d.rt);
  const a2 = s.alpha2, dir = [Math.sin(a2), Math.cos(a2)], straight = s.Ls > LS_APP;
  const T0 = pieces.at(-1).P(1), M = straight ? [s.xMouth, s.zMouth] : T0;
  const zCut = Math.max(zF + s.arcR, M[1]) + t + L + 5, len = (zCut + L + 2 + t - T0[1]) / dir[1];
  pieces.push({ name: "gerade", P: u => [T0[0] + len * u * dir[0], T0[1] + len * u * dir[1]], D: () => [len * dir[0], len * dir[1]] });

  /** Kugel bei Wandstück k, Parameter u: C, N_seite, N_deckel, Fußpunkt T (App-Koordinaten [x, h, z]). */
  const cache = new Map();
  function ball(k, u) {
    const key = k + ":" + u;
    if (cache.has(key)) return cache.get(key);
    const p = pieces[k], W = p.P(u), D = p.D(u), l = Math.hypot(D[0], D[1]), n = [D[1] / l, -D[0] / l];
    const cp = [W[0] + del * n[0], W[1] + del * n[1]], e = erode(cp[0], cp[1]);
    const C = [cp[0], e.h, cp[1]], res = { C, Ns: [n[0], 0, n[1]], Nt: [0, 1, 2].map(i => (e.T[i] - C[i]) / r), T: e.T, k, u, m: Math.hypot(cp[0], cp[1] - zF), front: cp[1] >= zF };
    cache.set(key, res);
    return res;
  }
  // runder Throat: die Rundung der Rollkugel wird je Zeile gedreht und gesenkt (morph.js, morphTurn); q: dort verlässt der Fußpunkt T den
  // flachen Deckel (kx.m0). Bogenlänge und Wandpunkt je Stück; die Gerade läuft hier über den Mund hinaus
  let mo = null;
  if (hasRounding(d.morph)) {
    if (!kx) throw new Error("Kanten: runder Throat mit Verrundung im Seitenriss nicht abgedeckt");
    const p = morphPlan(d, { shell: true }), kG = pieces.length - 1, perLen = (p.pieces[kG].sOf(1) - p.sSeam) / p.len;
    const sOf = (k, u) => k < kG ? p.pieces[k].sOf(u) : p.sSeam + perLen * len * u;
    const kq = pieces.findIndex((_, k) => { const b = ball(k, 1); return b.front && b.m > kx.m0; });
    const uq = bisect(u => { const b = ball(kq, u); return b.front ? b.m - kx.m0 : -1; }, 0, 1, "Beginn der Kehle an der Bahn");
    mo = { p, sOf, r: (k, u) => k < kG ? p.rAt(k, u) : p.rAt(p.kStraight, u * len / p.len), ...morphTurn(p, { s: sOf(kq, uq), W: pieces[kq].P(uq), D: pieces[kq].D(uq) }) };
    // Ende des Übergangs als Abschnittsgrenze (bis zum Mund: keine, der Radius läuft dort gerade durch 0)
    mo.cuts = k => {
      const out = p.law.filter(([kl]) => kl === k).map(([, u]) => k < kG ? u : u * p.len / len);
      if (d.morph.length >= d.morph.max) return out;
      const a = sOf(k, 0), b = sOf(k, 1);
      return p.L > a + 1e-9 && p.L < b - 1e-9 ? [...out, bisect(u => sOf(k, u) - p.L, 0, 1, "Ende des Übergangs")] : out;
    };
  }
  const turned = (b, X, v) => mo ? mo.turn(X, pieces[b.k].P(b.u), mo.sOf(b.k, b.u), v, mo.r(b.k, b.u)) : X;
  const at = (b, sLen, N) => [0, 1, 2].map(i => b.C[i] + sLen * N[i]);

  // ── Abschnitte: Bruchstellen der Bahn aus der Konstruktion, in der Meridiankoordinate m des Mittelpunkts: Krümmungssprünge des Seiten-
  // profils (zApex, Verrundungsgrenzen, außen bei w = z − (t − r)·h′/√(1 + h′²)) und die Ränder der Ausrundung ──
  const mBreaks = [z1, ...(d.fillet ? [d.fillet.zT1, d.fillet.zT2] : [])].map(z => { const q = par(z); return z - del * q.m * q.n - zF; });
  if (kx) mBreaks.push(kx.m0, kx.m1);
  // Beginn vor dem Throat: Traktrix-Parameter, bei dem der Mittelpunkt bei z = −(r + 2) liegt
  const uStart = (() => { let lo = -3, hi = 0; for (let j = 0; j < 60; j++) { const m = (lo + hi) / 2; (ball(0, m).C[2] < -(r + 2)) ? (lo = m) : (hi = m); } return lo; })();
  const sections = [];
  pieces.forEach((p, k) => {
    const N = 200, a0 = k === 0 ? uStart : 0, cuts = [a0], U = i => a0 + (1 - a0) * i / N;
    for (const mb of mBreaks) for (let i = 0; i < N; i++) {
      const b0 = ball(k, U(i)), b1 = ball(k, U(i + 1));
      if (!b0.front || !b1.front || (b0.m < mb) === (b1.m < mb)) continue;
      let lo = U(i), hi = U(i + 1);
      for (let j = 0; j < 50; j++) { const m = (lo + hi) / 2; ((ball(k, m).m < mb) === (b0.m < mb)) ? (lo = m) : (hi = m); }
      cuts.push((lo + hi) / 2);
    }
    cuts.push(...(mo?.cuts(k) ?? []));
    cuts.push(1);
    cuts.sort((x, y) => x - y);
    for (let i = 0; i + 1 < cuts.length; i++) sections.push({ k, u0: cuts[i], u1: cuts[i + 1] });
  });
  // Deckel: Linie gleicher Höhe von T zur Mittelebene x = 0 – vor dem Fokus der Kreis um die Fokusachse durch T, hinter dem Fokus (nur wo
  // der Deckel flach ist, geprüft) der Viertelkreis um (0, T_z) durch T
  function deckPt(b, v, T = b.T) {
    if (T[2] >= zF) { const rho = Math.hypot(T[0], T[2] - zF), ph = (1 - v) * Math.atan2(T[0], T[2] - zF); return [rho * Math.sin(ph), T[1], zF + rho * Math.cos(ph)]; }
    const ph = (1 - v) * Math.PI / 2;
    return [T[0] * Math.sin(ph), T[1], T[2] + T[0] * Math.cos(ph)];
  }
  // zusätzliche Bruchstelle: Fußpunkt kreuzt die Fokusnaht (Wechsel der Deckellinien)
  pieces.forEach((p, k) => {
    const a0 = k === 0 ? uStart : 0, N = 200, U = i => a0 + (1 - a0) * i / N, g = u => ball(k, u).T[2] - zF;
    for (let i = 0; i < N; i++) {
      if ((g(U(i)) < 0) === (g(U(i + 1)) < 0)) continue;
      let lo = U(i), hi = U(i + 1);
      for (let j = 0; j < 60; j++) { const m = (lo + hi) / 2; ((g(m) < 0) === (g(lo) < 0)) ? (lo = m) : (hi = m); }
      const u = (lo + hi) / 2, si = sections.findIndex(sc => sc.k === k && sc.u0 < u && u < sc.u1);
      if (si >= 0) { const sc = sections[si]; sections.splice(si, 1, { ...sc, u1: u }, { ...sc, u0: u }); }
    }
  });
  // flacher Deckel hinter dem Fokus: prüfen statt annehmen
  for (const sc of sections) for (let i = 0; i <= 8; i++) {
    const b = ball(sc.k, sc.u0 + (sc.u1 - sc.u0) * i / 8);
    if (b.T[2] >= zF) continue;
    for (let j = 0; j <= 8; j++) { const q = deckPt(b, j / 8), dh = Hx(q[0], q[2]) - q[1]; if (Math.abs(dh) > 1e-9) throw new Error(`Kanten: Deckel hinter dem Fokus nicht flach (${dh.toExponential(2)} mm)`); }
  }

  // ── Mundende (senkrechte Stirn): Umriss Γ = Stirnstrecke E → M, Bogen um den Fokus M → Scheitel; Kappe h = hcap ──
  const nW = [Math.cos(a2), -Math.sin(a2)];
  if (Math.abs(rimDelta(s.rim, a2) - a2) > 1e-12) throw new Error("Kanten: Stirn unter einem Winkel nicht abgedeckt");
  if (!straight || Math.abs((M[0] * dir[1] - (M[1] - zF) * dir[0])) > 1e-9 * s.arcR) throw new Error("Kanten: Wand am Mund nicht radial");
  if (Math.abs(Math.hypot(M[0], M[1] - zF) - s.arcR) > 1e-9) throw new Error("Kanten: Mundbogen nicht um den Fokus durch M");
  const Emd = [M[0] + t * nW[0], M[1] + t * nW[1]], hcap = d.hMouth / 2 + t, apexZ = zF + s.arcR;
  /** > 0: jenseits von Γ (Draufsicht). Seitlich der Geraden F–M: Abstand jenseits der Stirn, sonst jenseits des Bogens. */
  const beyond = (x, z) => { const lat = (x - M[0]) * nW[0] + (z - M[1]) * nW[1]; return lat >= 0 ? (x - M[0]) * dir[0] + (z - M[1]) * dir[1] : Math.hypot(x, z - zF) - s.arcR; };
  const kG = pieces.length - 1, uM = ((M[0] - T0[0]) * dir[0] + (M[1] - T0[1]) * dir[1]) / len;   // W = M
  // Endstück: der letzte Abschnitt enthält alle Enden – die Seite endet bei u_M (Stirn), die Rundung oben an der Kappe, sobald T sie erreicht
  // (bei r < t schon vor dem Mund), unten an Γ. Die Bruchstelle in u_M (bei t = r: zApex − zF = arcR) bis auf Rundung dieselbe Stelle.
  {
    const sl = sections.at(-1);
    if (sl.k !== kG) throw new Error("Kanten: letzter Abschnitt nicht auf der Geraden");
    if (Math.abs(sl.u0 - uM) <= 1e-12) { sl.u0 = uM; const pv = sections.at(-2); if (pv && pv.k === kG) pv.u1 = uM; }
    if (!(ball(kG, sl.u0).T[1] - hcap < 0)) throw new Error("Kanten: T erreicht die Kappe vor dem letzten Abschnitt");
    if (!(sl.u0 <= uM)) throw new Error("Kanten: Bruchstelle zwischen Mund und Enden");
  }
  const secs = sections, last = secs.length - 1;
  const gk = (sc, u) => ball(sc.k, sc.u0 + (sc.u1 - sc.u0) * u);
  const bis01 = (g, what) => bisect(g, 0, 1, what);
  const locM = (uM - secs[last].u0) / (secs[last].u1 - secs[last].u0);   // u_M im letzten Abschnitt (0 bei t = r)
  const filletPt = (b, th) => turned(b, at(b, r, slerp(b.Ns, b.Nt, th)), th);
  const endGamma = th => th === 0 ? locM : bis01(u => { const p = filletPt(gk(secs[last], u), th); return beyond(p[0], p[2]); }, "Rundung erreicht Γ");
  const endCap = th => bis01(u => filletPt(gk(secs[last], u), th)[1] - hcap, "Rundung erreicht die Kappe");
  // θ_c: dort erreicht die Rundung Γ genau in der Kappenhöhe
  const thc = bisect(th => filletPt(gk(secs[last], endGamma(th)), th)[1] - hcap, 1e-9, 1 - 1e-9, "θ_c");
  const mouth = mo?.p.mouth ? mouthPlan({ zF, arcR: s.arcR, M, dir }) : null;   // gerundete Mundecken: die Rundung darf auf dem Mundbogen enden
  if (!mouth) { const p = filletPt(gk(secs[last], endGamma(thc)), thc); if (!((p[0] - M[0]) * nW[0] + (p[2] - M[1]) * nW[1] > 0)) throw new Error("Kanten: Rundung trifft Γ jenseits von M"); }
  const startZ0 = F => bis01(u => F(gk(secs[0], u))[2], "Throat z = 0");
  const strips = [
    { F: (b, v) => { const q = filletPt(b, 0); return [q[0], v * q[1], q[2]]; }, end: () => locM },   // Seite
    { F: (b, v) => filletPt(b, v * thc), end: v => endGamma(v * thc) },                          // Rundung unten
    { F: (b, v) => filletPt(b, thc + v * (1 - thc)), end: v => endCap(thc + v * (1 - thc)) },    // Rundung oben
    { F: (b, v) => deckPt(b, v, filletPt(b, 1)), end: () => endCap(1) },                                                         // Deckel
  ];
  // Querparameter v → Längsparameter: erster Abschnitt beginnt je v in z = 0, letzter endet je v an seinem Ende
  const ends = new Map();
  const uOf = (si, k, w, v) => {
    if (si !== 0 && si !== last) return w;
    const key = si + ":" + k + ":" + v;
    if (!ends.has(key)) ends.set(key, si === 0 ? startZ0(b => strips[k].F(b, v)) : strips[k].end(v));
    const e = ends.get(key);
    return si === 0 ? e + w * (1 - e) : w * e;
  };
  // Deckel als Streifen ab dem Ende des flachen Teils (davor eine Ebene); nur, wenn T im Meridian streng vorwärts läuft
  const Tw = b => { const T = filletPt(b, 1); return zF + Math.hypot(T[0], T[2] - zF); };
  const Tat = si => gk(secs[si], si === last ? uOf(si, 2, 1, 1) : 1);   // Fußpunkt am Ende des Abschnitts si
  const iFlat = secs.findIndex((_, si) => { const b = Tat(si); return b.T[2] >= zF && filletPt(b, 1)[2] >= zF && Math.abs(Tw(b) - wFlat) < 1e-9; });
  if (iFlat < 0) throw new Error("Kanten: keine Abschnittsgrenze am Ende des flachen Deckels");
  for (let si = iFlat + 1; si <= last; si++) {
    const uE = si === last ? uOf(si, 3, 1, 0) : 1;
    let prev = null;
    for (let i = 0; i <= 400; i++) {
      const b = gk(secs[si], uE * i / 400), w = Tw(b);
      if (b.T[2] < zF) throw new Error("Kanten: Fußpunkt des gedrehten Deckels hinter dem Fokus");
      if (prev !== null && !(w > prev)) throw new Error("Kanten: Fußpunkt läuft im Meridian nicht vorwärts (Deckel überdeckt sich)");
      prev = w;
    }
  }
  const Fs = strips.map((st, k) => secs.map((sc, si) => k === 3 && si <= iFlat
    ? (w, v) => { const T = filletPt(gk(sc, uOf(si, 2, w, 1)), 1); return [T[0] - v, T[1], T[2]]; }   // Platzhalter: flacher Teil ist eine Ebene
    : (w, v) => st.F(gk(sc, uOf(si, k, w, v)), v)));

  // Glattheit: die Kanalfläche der Kugeln ist regulär, solange 1 − r·κ·N > 0 auf dem ganzen Bogen (κ Krümmungsvektor der Bahn)
  let glatt = Infinity;
  {
    const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (const sc of secs) {
      const du = 1e-3;
      for (let i = 1; i < 100; i++) {
        const u = i / 100, bm = gk(sc, u - du), b = gk(sc, u), bp = gk(sc, u + du);
        const d1 = sub(bp.C, bm.C).map(x => x / (2 * du)), d2 = bp.C.map((x, k) => (x - 2 * b.C[k] + bm.C[k]) / (du * du));
        const sp = Math.hypot(...d1), tu = d1.map(x => x / sp), kv = sub(d2, tu.map(x => x * dot(d2, tu))).map(x => x / (sp * sp));
        for (let j = 0; j <= 50; j++) glatt = Math.min(glatt, 1 - r * dot(kv, slerp(b.Ns, b.Nt, j / 50)));
      }
    }
    if (!(glatt > 0)) throw new Error(`Kanten: Kantenradius ${r} mm zu groß, die Rundung faltet sich`);
  }
  // runder Throat: Außenpunkte in der Teilung der Wand (morphPlan) für die Prüfung; dabei: keine Faltung
  let moOut = null;
  if (mo) {
    const kG = pieces.length - 1, toU = (k, u) => k < kG ? u : u * mo.p.len / len, atM = (k, u, v) => filletPt(ball(k, toU(k, u)), v);
    const sections = secs.filter(sc => mo.r(sc.k, (sc.u0 + sc.u1) / 2) > 0).map(sc => ({ k: sc.k, u0: Math.max(0, sc.k < kG ? sc.u0 : sc.u0 * len / mo.p.len), u1: Math.min(1, sc.k < kG ? sc.u1 : sc.u1 * len / mo.p.len) })).filter(sc => sc.u1 > sc.u0);
    moOut = { p: mo.p, sections, at: atM };
    for (const sc of sections) for (let i = 1; i < 20; i++) for (let j = 0; j <= 8; j++) {
      const u = sc.u0 + (sc.u1 - sc.u0) * i / 20, q = atM(sc.k, u, j / 8);
      if (q[2] < 0) continue;
      if (q[0] < -1e-9) throw new Error("Kanten: Rundung außen reicht über die Mittelebene");
      outerNormal(mo.p, atM, sc.k, u, j / 8);
    }
  }
  const rimOuter = mouth && (v => { const q = filletPt(gk(secs[last], endGamma(v * thc)), v * thc); return [mouth.l([q[0], q[2]]), v === 1 ? hcap : q[1]]; });
  let rimBend = null;
  if (rimOuter && rimOuter(1)[0] > 0) { rimBend = bisect(v => rimOuter(v)[0], 0, 1, "Übergang von der Stirn zum Mundbogen"); for (const F of Fs[1]) F.vb = rimBend; }
  return {
    rimPlan: mouth, rimBend, rimGrid: rimBend ? mouthRoundGrid(s.arcR, mo.r(kG, uM) + r) : null, rimOuter, Fs, secs, last, gk, uOf, iFlat, wFlat, hFlat: P0, M, Emd, hcap, apexZ, zF, arcR: s.arcR, sideInLast: locM > 0, kx, glatt,
    tStart: filletPt(gk(secs[0], uOf(0, 2, 0, 1)), 1), mo: moOut, inMorph: b => !!mo && mo.r(b.k, b.u) !== 0,
  };
}

/**
 * Schale des Radialhorns mit gerundeten Längskanten, App-Koordinaten.
 * @returns {{ body, log, air }}
 */
export function buildRadialEdges(kit, d) {
  const { oc } = kit, S = createSurfaces(kit), p = edgePlan(d), { secs, last, zF } = p;
  const grid = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1], vgrid = [0, 0.25, 0.5, 0.75, 1];
  const vb = p.rimBend, fit = S.fitPatches(p.Fs, secs.map(() => grid), p.Fs.map((_, k) => k === 1 && vb ? [...[...vgrid.filter(v => v < vb), ...p.rimGrid.filter(v => v > vb)].filter(v => Math.abs(v - vb) > 1e-3 || v === 0 || v === 1), vb].sort((x, y) => x - y) : vgrid), EPS_FORM);
  const [SS, RL, RH, DK] = fit.surfaces;
  const sh = sf => sf.get ? sf.get() : sf;
  const isoU = (sf, u) => new oc.BRepBuilderAPI_MakeEdge(sh(sf).UIso(u)).Edge(), isoV = (sf, v) => new oc.BRepBuilderAPI_MakeEdge(sh(sf).VIso(v)).Edge();
  const E3 = (a, b) => new oc.BRepBuilderAPI_MakeEdge(new oc.gp_Pnt(...a), new oc.gp_Pnt(...b)).Edge();
  const vEnd = (e, first) => { const ad = new oc.BRepAdaptor_Curve(e), q = ad.Value(first ? ad.FirstParameter() : ad.LastParameter()); return [q.X(), q.Y(), q.Z()]; };
  const nonDeg = e => { const ad = new oc.BRepAdaptor_Curve(e), a = ad.Value(ad.FirstParameter()), m = ad.Value((ad.FirstParameter() + ad.LastParameter()) / 2), b = ad.Value(ad.LastParameter()); return a.Distance(m) + m.Distance(b) > 1e-9; };
  const wire = es => { const l = new oc.NCollection_List_TopoDS_Shape(); es.forEach(e => l.Append(e)); const w = new oc.BRepBuilderAPI_MakeWire(); w.Add(l); if (!w.IsDone()) throw new Error("Kanten: Draht nicht geschlossen"); return w.Wire(); };
  const planeFace = es => { const f = new oc.BRepBuilderAPI_MakeFace(wire(es), true); if (!f.IsDone()) throw new Error("Kanten: ebene Fläche gescheitert"); return f.Face(); };
  const circ = (w, h, phi0, phi1) => {   // Kreisbogen um die Fokusachse in Höhe h; Punkt(φ) = F + R(cos φ·z + sin φ·x)
    const ax = new oc.gp_Ax2(new oc.gp_Pnt(0, h, zF), new oc.gp_Dir(0, 1, 0), new oc.gp_Dir(0, 0, 1));
    return new oc.BRepBuilderAPI_MakeEdge(new oc.gp_Circ(ax, w - zF), Math.min(phi0, phi1), Math.max(phi0, phi1)).Edge();
  };
  const quarter = [];
  // Seite bis u_M; bei t = r beginnt der letzte Abschnitt dort und ist für die Seite leer
  (p.sideInLast ? SS : SS.slice(0, last)).forEach(sf => quarter.push(S.faceOfSurface(sf)));
  RL.forEach(sf => quarter.push(S.faceOfSurface(sf)));
  RH.forEach(sf => quarter.push(S.faceOfSurface(sf)));
  // Deckel: flacher Teil (Ebene) aus Throat-Strecke, T-Kette, Anfang des Deckel-Streifens, Mittellinie; dann die Streifen
  const Tchain = RH.map(sf => isoV(sf, 1)), dStart = isoU(DK[p.iFlat + 1], 0);
  // am runden Throat mit Kantenradius = Wandstärke beginnt der Deckelrand auf der Achse: dann gibt es die Throat-Strecke nicht
  const throatSeg = Math.hypot(p.tStart[0], p.tStart[2]) > 1e-9 ? [E3(p.tStart, [0, p.hFlat, 0])] : [];
  quarter.push(planeFace([...throatSeg, E3([0, p.hFlat, 0], vEnd(dStart, false)), ...Tchain.slice(0, p.iFlat + 1), dStart]));
  DK.slice(p.iFlat + 1).forEach(sf => quarter.push(S.faceOfSurface(sf)));
  // Mund: Kanten der Stirn und der Kappe
  const dEnd = isoU(DK[last], 1), capPt = vEnd(dEnd, false), M = p.M, hcap = p.hcap;
  const pC = vEnd(isoU(RL[last], 1), false), Mlo = [M[0], 0, M[1]], Mhi = [M[0], hcap, M[1]], Elo = [p.Emd[0], 0, p.Emd[1]];
  const phiM = Math.atan2(M[0], M[1] - zF), capArc = circ(p.arcR + zF, hcap, 0, phiM);
  const stirn = [E3(Mhi, pC), isoU(RL[last], 1), isoU(SS[p.sideInLast ? last : last - 1], 1)].filter(nonDeg);
  if (p.rimOuter) {
    const outer = { faces: quarter, throat: [...throatSeg, isoU(RH[0], 0), isoU(RL[0], 0), isoU(SS[0], 0)].filter(nonDeg), throatX: vEnd(isoU(SS[0], 0), true)[0], l1: p.rimOuter(1)[0], E: p.Emd,
      sideEnd: isoU(SS[p.sideInLast ? last : last - 1], 1), roundEnd: isoU(RL[last], 1), capFace: (...edges) => planeFace([isoU(RH[last], 1), dEnd, E3(capPt, [0, hcap, p.apexZ]), ...edges].filter(nonDeg)) };
    const b = buildRadialSewnShell(kit, { ...d, edgeR: 0 }, { outer });
    return { body: b.body, air: b.air, log: { ...b.log, kanten: { maxDev: fit.maxDev, gitter: fit.gitter }, luft: "genäht" } };
  }
  quarter.push(planeFace([isoU(RH[last], 1), dEnd, E3(capPt, [0, hcap, p.apexZ]), capArc, E3(Mhi, pC)].filter(nonDeg)));
  const throat = [...throatSeg, isoU(RH[0], 0), isoU(RL[0], 0), isoU(SS[0], 0)].filter(nonDeg);
  const log = { kanten: { R: p.kx?.R ?? null, glatt: p.glatt, maxDev: fit.maxDev, gitter: fit.gitter, flaechen: quarter.length } };
  // mit den Innenflächen und Lamellen der genähten Schale (morph.js) direkt zur Schale genäht
  let sewn = true;
  try { shellPlan({ ...d, edgeR: 0 }); } catch (err) { if (hasRounding(d.morph)) throw err; sewn = false; }
  if (sewn) {
    const b = buildRadialSewnShell(kit, { ...d, edgeR: 0 }, { outer: { faces: quarter, throat, throatX: vEnd(isoU(SS[0], 0), true)[0], capArc, stirn, E: p.Emd } });
    return { body: b.body, air: b.air, log: { ...b.log, ...log, luft: "genäht" } };
  }
  // was shellPlan nicht abdeckt (z. B. dicke Wand, lange Klothoide als Verrundung): voller Außenkörper minus Luft aus radial.js (Draufsicht ∩ gedrehter
  // Höhenkörper; Bohrungen scheitern daran teils – 38–40 von 406 je Fall, 2026-12-16)
  const cyl = new oc.BRepPrimAPI_MakeRevol(E3([0, 0, p.apexZ], [0, hcap, p.apexZ]), new oc.gp_Ax1(new oc.gp_Pnt(0, 0, zF), new oc.gp_Dir(0, 1, 0)), phiM, false).Shape();
  const full = [...quarter, oc.TopoDS.Face(kit.parts(cyl, "TopAbs_FACE")[0]), planeFace([...stirn, E3(Mhi, Mlo), E3(Mlo, Elo)])];
  const outer = S.solidOf([...full.flatMap(f => S.fourQuarters(f)), S.capOf(throat.flatMap(e => S.fourQuarters(e)))]);
  const rb = buildRadial(kit, d, { airOnly: true }), channel = rb.air();
  return { body: kit.cut(outer, channel), log: { ...rb.log, ...log, luft: "radial.js" }, air: () => channel };
}

/** Sollform des Deckels in der Ausrundung für die Formelprüfung: w ↦ Außenhöhe im Bogen (wq < w < wb), sonst null; ohne Ausrundung null. */
export function kehleOuterHeight(d) {
  const kx = kehleOf(d);
  if (!kx) return null;
  return w => (w <= kx.wq || w >= kx.wb) ? null : kx.P + kx.R - Math.sqrt(kx.R * kx.R - (w - kx.wq) ** 2);
}

