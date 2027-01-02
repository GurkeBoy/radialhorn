/**
 * Größter Kantenradius des Radialhorns mit Rechteckquerschnitt (gerundete Längskanten außen, Rollkugel), wo der Deckel am Beginn der
 * Aufweitung einen konkaven Knick hat (ohne Profilverrundung): dort wird die Mulde des Außenprofils mit einem Kreis vom Radius R
 * ausgerundet (nur außen, Kanal und Akustik unverändert). R folgt aus der Glattheit der Rundung, die Füllhöhe der Ausrundung ist
 * begrenzt; daraus der größte Kantenradius. Herleitung und Messungen: Prototyp validation/prototyp/out/kanten-mund.mjs (nicht im
 * Repository) und docs/architektur/koerper.md. Die Bausteine (innerSide, kehleArc) nimmt auch der Bau der Kanten (brep/kanten.js).
 *
 * Kanalfläche der Kugeln (Radius r, Mittelpunktsbahn C): glatt, solange f = 1 − r·κ·N > 0 (κ Krümmungsvektor der Bahn, N Richtung auf dem
 * Kennkreis). Die Wand allein (Draufsichtkrümmung der Bahn) lässt f_w; die Drehung des Deckels in der Ausrundung darf höchstens die Hälfte
 * davon verbrauchen: f ≥ f_w/2 überall in der Ausrundung. Gesucht ist das kleinste R, das das erfüllt (gerade Wand: R = r).
 * Füllhöhe der Ausrundung = R·(1/cos(ψ/2) − 1), ψ Knickwinkel des Außenprofils.
 */
import { flareStart, hasTraktrix, hasClothoid } from "./horn-math.js";
import { traktrixForm, transitionForm } from "./brep/formen.js";

/** Größte Füllhöhe der Ausrundung in mm (mit dem Nutzer festgelegt 2026-12-13, vorläufig; Material außen in der Mulde über dem Knick). */
export const FILL_MAX = 0.1;

/**
 * Seitenprofil innen, nach zApex als Gerade mit der Endsteigung verlängert (wie radial.js), mit Ableitung (einseitig an den Knicken)
 * und Normalen: par(z) = { m: h′, n: 1/√(1 + h′²), h }.
 * @param profile  z ↦ halbe Innenhöhe (makeProfile, mit der Verrundung fillet, falls an)
 * @param fillet   Profilverrundung (zT1, zT2) oder null: ohne sie ist der Aufweitungsbeginn zK ein Knick
 */
export function innerSide(s, profile, fillet = null) {
  const z1 = s.zApex, hq = 1e-2, hp = profile;
  const slope1 = (-25 * hp(z1) + 48 * hp(z1 - hq) - 36 * hp(z1 - 2 * hq) + 16 * hp(z1 - 3 * hq) - 3 * hp(z1 - 4 * hq)) / (-12 * hq);
  const h = z => z <= z1 ? hp(z) : hp(z1) + slope1 * (z - z1);
  const zK = flareStart(s), flatEnd = fillet ? fillet.zT1 : zK, breaks = fillet ? [fillet.zT1, ...(fillet.atEnd ? [] : [fillet.zT2]), z1] : [zK, z1];
  const dh = z => {
    if (z <= flatEnd) return 0;
    if (z >= z1) return slope1;
    const d = 1e-2, near = breaks.find(b => Math.abs(z - b) < 2 * d + 1e-12), side = near === undefined ? 0 : (z >= near ? 1 : -1);
    if (side === 0) return (-h(z + 2 * d) + 8 * h(z + d) - 8 * h(z - d) + h(z - 2 * d)) / (12 * d);
    return side * (-25 * h(z) + 48 * h(z + side * d) - 36 * h(z + 2 * side * d) + 16 * h(z + 3 * side * d) - 3 * h(z + 4 * side * d)) / (12 * d);
  };
  const par = z => { const m = dh(z), n = 1 / Math.sqrt(1 + m * m); return { m, n, h: h(z) }; };
  return { h, dh, par, zK, flatEnd, breaks, z1, slope1, h0: h(0) };
}

/**
 * Ausrundung der Kehle mit Radius R: Kreis in der Mulde des Außenprofils zwischen flachem Deckel (Höhe P = h0 + t) und Parallelkurve
 * des steigenden Teils, Mitte Q = p(zq) + (t + R)·N(zq) außerhalb des Körpers in Höhe P + R. Meridian-Abstand w (vom Throat gezählt wie z):
 * Bogen von wq (Ende des flachen Teils) bis wb; Kugelmittelpunkte darüber im Band m0 … m1 (Abstand vom Fokus in der Draufsicht).
 * @returns {{ R, P, zq, wq, sb, wb, hb, m0, m1 } | null}  sb = sin ψ (Knickwinkel am Ende des Bogens); null: kein Bogen gefunden
 */
export function kehleArc(s, side, t, r, R) {
  const P = side.h0 + t, zF = s.zFocus;
  const zq = bisect(z => { const q = side.par(z); return q.h + (t + R) * q.n - (P + R); }, side.zK + 1e-12, side.zK + 2 * (t + R) + 50);
  if (zq === null) return null;
  const q = side.par(zq), wq = zq - (t + R) * q.m * q.n, sb = q.m * q.n;
  return { R, P, zq, wq, sb, wb: zq - t * q.m * q.n, hb: q.h + t * q.n, m0: wq - zF, m1: wq + (R + r) * sb - zF };
}

function bisect(g, lo, hi) {
  let glo = g(lo);
  if ((glo < 0) === (g(hi) < 0)) return null;
  for (let i = 0; i < 200; i++) {
    const m = (lo + hi) / 2, gm = g(m);
    if ((gm < 0) === (glo < 0)) { lo = m; glo = gm; } else hi = m;
    if (hi - lo <= 1e-13 * (1 + Math.abs(lo))) break;
  }
  return (lo + hi) / 2;
}

/** Wand in der Draufsicht als Stücke { P(u), D(u) }, u ∈ [0, 1]: Traktrix, Übergang, Gerade bis über den Mund. */
function wallPieces(s, rt, t) {
  const pieces = [];
  if (hasTraktrix(s)) pieces.push(traktrixForm(s));
  if (hasTraktrix(s) && hasClothoid(s)) pieces.push(transitionForm(s.clothoid));
  const T0 = pieces.length ? pieces.at(-1).P(1) : [rt, 0], dir = [Math.sin(s.alpha2), Math.cos(s.alpha2)];
  const len = (Math.max(s.zFocus + s.arcR, s.zMouth) + 2 * t + 10 - T0[1]) / dir[1];
  pieces.push({ P: u => [T0[0] + len * u * dir[0], T0[1] + len * u * dir[1]], D: () => [len * dir[0], len * dir[1]], D2: () => [0, 0] });
  return pieces;
}

/**
 * Ausrundung der Kehle für Kantenradius r: kleinstes R mit f ≥ f_w/2 und die Füllhöhe, gesucht bis zur Füllhöhe fillMax.
 * @param profile  Seitenprofil ohne Verrundung (mit Verrundung gibt es keinen Knick und keine Ausrundung)
 * @returns {{ R: number | null, fill: number, reason?: "focus" }}  R null (Füllhöhe Infinity): kein R bis fillMax, bzw. die Bahn kreuzt
 *   die Ausrundung hinter dem Fokus (reason "focus") bzw. vor dem Fokus gar nicht (reason "band": die Kugeln liegen schon am Throat
 *   jenseits der Ausrundung) – in beiden Fällen gilt das Modell nicht, nicht berechenbar
 */
export function kehleRounding(s, rt, profile, t, r, fillMax = FILL_MAX) {
  if (!(t > 0 && r > 0)) return null;
  const zF = s.zFocus, side = innerSide(s, profile), P = side.h0 + t;
  const kxOf = R => kehleArc(s, side, t, r, R);
  // Mittelpunktsbahn in der Draufsicht: Parallele zur Wand im Abstand d = t − r (c = W + d·n). Mit Wandtangente T, Normale n und Krümmung
  // κ (dT/dσ = κ·n): dc/dσ = (1 − dκ)·T, Krümmung der Bahn κ_c = κ/(1 − dκ), gleiche Normale. Meridiankoordinate m = |c − F| über der
  // Bogenlänge τ der Bahn: m' = T·e, m'' = κ_c·(n·e) + (1 − m'²)/m (e = (c − F)/m). Alles aus P, D, D2 der Wandformel – exakt, ohne
  // Differenzenquotienten.
  const d = t - r;
  const top = (p, u) => {
    const W = p.P(u), D = p.D(u), D2 = p.D2(u), l = Math.hypot(D[0], D[1]), T = [D[0] / l, D[1] / l], n = [T[1], -T[0]];
    const k = (D2[0] * n[0] + D2[1] * n[1]) / (l * l), x = W[0] + d * n[0], z = W[1] + d * n[1], m = Math.hypot(x, z - zF);
    return { x, z, T, n, kc: k / (1 - d * k), m, e: [x / m, (z - zF) / m] };
  };
  const pieces = wallPieces(s, rt, t), N = 2000;
  const table = pieces.map(p => Array.from({ length: N + 1 }, (_, i) => { const c = top(p, i / N); return { z: c.z, m: c.m }; }));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // f − f_w/2 an der Stelle u (Kugel in der Kehle): Bahn γ(τ) = (c, H(m)), H(m) = P + R − √((R + r)² − (m − m0)²) (Kreis um die Mitte Q
  // der Ausrundung), H' = sin/cos, H'' = 1/((R + r)·cos³). Krümmungsvektor k3 = (γ'' − (γ''·t̂)t̂)/|γ'|², Draufsicht kh = κ_c·n.
  // f − f_w/2 = 1/2 + r·(kh/2 − k3)·N, N auf dem Großkreisbogen von N_seite nach N_deckel: Minimum exakt (a·cos φ + b·sin φ).
  const value = (kx, p, u) => {
    const c = top(p, u), sp = (c.m - kx.m0) / (kx.R + r), cp = Math.sqrt(1 - sp * sp);
    const m1 = c.T[0] * c.e[0] + c.T[1] * c.e[1], m2 = c.kc * (c.n[0] * c.e[0] + c.n[1] * c.e[1]) + (1 - m1 * m1) / c.m;
    const H1 = sp / cp, H2 = 1 / ((kx.R + r) * cp ** 3);
    const g1 = [c.T[0], H1 * m1, c.T[1]], g2 = [c.kc * c.n[0], H2 * m1 * m1 + H1 * m2, c.kc * c.n[1]];
    const L2 = dot(g1, g1), tt = dot(g2, g1) / L2, k3 = g2.map((v, i) => (v - tt * g1[i]) / L2), kh = [c.kc * c.n[0], 0, c.kc * c.n[1]];
    const cv = kh.map((v, i) => r * (v / 2 - k3[i]));
    const Ns = [c.n[0], 0, c.n[1]], Nt = [-sp * c.e[0], cp, -sp * c.e[1]], cw = dot(Ns, Nt), E0 = Nt.map((v, i) => v - cw * Ns[i]), le = Math.hypot(...E0);
    const a = dot(cv, Ns);
    if (le < 1e-15) return 0.5 + a;
    const b = dot(cv, E0) / le, om = Math.acos(Math.min(1, cw)), f = ph => 0.5 + a * Math.cos(ph) + b * Math.sin(ph);
    let best = Math.min(f(0), f(om));
    const ps = ((Math.atan2(b, a) + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    if (ps <= om) best = Math.min(best, f(ps));
    return best;
  };
  // min über die Kehle von f − f_w/2. Die Kehle ist ein Band m0 ≤ m ≤ m1 (vor dem Fokus): je Tabellenstück, das das Band berührt, die
  // Ränder des Bands genau (Halbierung), Wert in der Mitte des Teilstücks; um das schlechteste Teilstück der Goldene Schnitt.
  // null: die Bahn erreicht das Band vor dem Fokus nicht; "fokus": sie kreuzt es hinter dem Fokus (dort ist der Deckel ein Prisma, nicht gedreht –
  // das Modell der Ausrundung gilt nicht).
  const margin = kx => {
    const half = (p, uOut, uIn, inside) => { for (let j = 0; j < 60; j++) { const mm = (uOut + uIn) / 2; inside(mm) ? (uIn = mm) : (uOut = mm); } return uIn; };
    let worst = null, behind = false;
    pieces.forEach((p, k) => {
      const inside = u => { const c = top(p, u); return c.z >= zF && c.m >= kx.m0 && c.m <= kx.m1; };
      for (let i = 0; i < N; i++) {
        const A = table[k][i], B = table[k][i + 1];
        if (Math.max(A.m, B.m) < kx.m0 || Math.min(A.m, B.m) > kx.m1) continue;
        if (A.z < zF || B.z < zF) { behind = true; continue; }
        let ua = i / N, ub = (i + 1) / N;
        const ia = inside(ua), ib = inside(ub);
        if (!ia && !ib) {   // Band ganz im Stück: Punkt darin über die Mitte des Bands
          const mid = (kx.m0 + kx.m1) / 2, gm = u => top(p, u).m - mid;
          if ((gm(ua) < 0) === (gm(ub) < 0)) continue;
          let x = ua, y = ub; for (let j = 0; j < 60; j++) { const mm = (x + y) / 2; ((gm(mm) < 0) === (gm(x) < 0)) ? (x = mm) : (y = mm); }
          const uc = (x + y) / 2; if (!inside(uc)) continue;
          ua = half(p, ua, uc, inside); ub = half(p, ub, uc, inside);
        } else if (!ia) ua = half(p, ua, ub, inside);
        else if (!ib) ub = half(p, ub, ua, inside);
        const v = value(kx, p, (ua + ub) / 2);
        if (!worst || v < worst.v) worst = { v, p, ua, ub };
      }
    });
    if (behind) return "fokus";
    if (!worst) return null;
    const G = (Math.sqrt(5) - 1) / 2, g = u => value(kx, worst.p, u);
    let lo = worst.ua, hi = worst.ub, x1 = hi - G * (hi - lo), x2 = lo + G * (hi - lo), f1 = g(x1), f2 = g(x2);
    for (let j = 0; j < 60; j++) {
      if (f1 < f2) { hi = x2; x2 = x1; f2 = f1; x1 = hi - G * (hi - lo); f1 = g(x1); } else { lo = x1; x1 = x2; f1 = f2; x2 = lo + G * (hi - lo); f2 = g(x2); }
    }
    return Math.min(worst.v, f1, f2, g(worst.ua), g(worst.ub));
  };
  const fillOf = kx => kx.R / Math.cos(Math.asin(kx.sb) / 2) - kx.R;
  const res = kx => ({ R: kx.R, fill: fillOf(kx), angle: Math.asin(kx.sb), zq: kx.zq, wq: kx.wq });
  // Die Reserve steigt mit R nicht stetig: reicht die Ausrundung bis in stärker gekrümmte Teile der Wand (Ende der Traktrix), fällt sie
  // wieder. Deshalb R aufsteigend in Schritten von 5 % ab r/64, nur bis die Füllhöhe fillMax übersteigt; im ersten gültigen Schritt die
  // Grenze durch Halbierung. Ohne gültiges R: { R: null, fill: Infinity }, mit reason "focus", wenn die Ausrundung hinter den Fokus reicht.
  const ok = R => { const kx = kxOf(R); if (!kx) throw new Error(`Kehle: Ausrundung mit R ${R} nicht gefunden`); const m = margin(kx);
    return m; };
  let prev = null;
  for (let R = r / 64; ; R *= 1.05) {
    const kx = kxOf(R);
    if (!kx || fillOf(kx) > fillMax) return { R: null, fill: Infinity };
    const m = ok(R);
    if (m === "fokus") return { R: null, fill: Infinity, reason: "focus" };
    if (m === null) return { R: null, fill: Infinity, reason: "band" };
    if (m >= 0) {
      if (prev === null) return res(kx);
      let lo = prev, hi = R;
      while (hi - lo > 1e-5 * hi) { const mm = (lo + hi) / 2, v = ok(mm); (typeof v === "number" && v >= 0) ? (hi = mm) : (lo = mm); }
      return res(kxOf(hi));
    }
    prev = R;
  }
}

/**
 * Größter Kantenradius (≤ Wandstärke t), für den es eine Ausrundung der Kehle mit höchstens FILL_MAX Füllhöhe gibt. Halbierung auf
 * 0,01 mm; setzt voraus, dass ein kleinerer Radius nie schlechter ist (gemessen: Füllhöhe steigt mit r, Prototyp und grenze-check).
 */
export function edgeRadiusMax(s, rt, profile, t) {
  const feasible = r => kehleRounding(s, rt, profile, t, r).R !== null;
  if (feasible(t)) return t;
  let lo = 0, hi = t;
  while (hi - lo > 1e-2) { const m = (lo + hi) / 2; (m > 0 && feasible(m)) ? (lo = m) : (hi = m); }
  return lo;
}
