/**
 * Lamellen des Radialhorns aus den Formeln (STEP-Export „Formel statt Netz“; Konstruktion wie die App, vanes.js und rippen.md).
 *
 * Mittellinie: jeder Wandpunkt W mit Tangentenwinkel θ (von der Achse) legt eine Wellenfront fest – Kreisbogen um den Punkt, in dem die
 * Tangente die Achse schneidet (Mittelpunkt z_c = z − x/tan θ, Radius R = x/sin θ, Achsenstelle z_c + R). Die Lamelle mit dem Anteil f
 * ist der Schallstrahl, der darauf beim Winkel ψ = rayAngle(s, f, θ) liegt (horn-math.js): C = [R·sin ψ, z_c + R·cos ψ]; ihre Richtung ist
 * überall der Radius der Wellenfront, auch wo die Wandkrümmung springt – kein Knick. Auf Traktrix und Übergang (formen.js, exakt) wird C als B-Spline an die
 * Formel angepasst (EPS_FORM); im geraden Bereich ist C exakt der Strahl vom Fokus unter f·α. Die App legt durch 32 Punkte dieses Wegs
 * einen Polygonzug.
 * Dicke: ±w/2 senkrecht zur Mittellinie; Spitzen linear über die Bogenlänge von TIP_WIDTH auf die volle Dicke (Länge je Lamelle höchstens
 * TIP_MAX_SHARE der Länge, wie vanes.js: tapered). Beginn am Throat (Stufe 0, atThroat): bis z = 0 verlängert (die App entlang der ersten
 * Sehne, hier entlang der Tangente); Ende am Mund auf dem Mundbogen.
 *
 * Für den Bau (radial.js) reichen die Grundrisse über Throat und Mund hinaus (extra), damit Schale und Lamelle sich dort quer schneiden.
 */
import { hasTraktrix, rayAngle } from "../horn-math.js";
import { TIP_WIDTH, TIP_MAX_SHARE } from "../vanes.js";
import { entrancePieces, EPS_FORM } from "./formen.js";

const EXTRA = 1;   // Überstand über Throat und Mund [mm], siehe vanePaths
const JOIN_OVER = 5;   // so weit läuft die angepasste Seitenfläche über den Beginn der geraden Wand hinaus [mm]
const H = 1e-6;   // Schritt für die Ableitung der Normalen (aus der analytischen Tangente; nur im Krümmungsglied der Seitenlinie)

/** Wellenfront durch einen Wandpunkt (Form w bei u): Mittelpunkt auf der Achse, Radius, Halbwinkel θ, Achsenstelle. */
function frontAt(w, u) {
  const [x, z] = w.P(u), d = w.D(u), th = Math.atan2(d[0], d[1]);
  const R = x / Math.sin(th), zc = z - x / Math.tan(th);
  return { R, zc, th, zAxis: zc + R };
}

/**
 * Weg der Lamelle mit Anteil f auf dem Wandstück w: C(u) und C′(u) analytisch aus P, D, D2 der Wand (θ′ = (z′x″ − x′z″)/|D|²,
 * R = x/sin θ, z_c = z − x·cot θ; aus tan(ψ/2) ∝ tan(θ/2): ψ′ = sin ψ/sin θ · θ′).
 */
function vaneCurve(s, w, f) {
  const C = u => { const fr = frontAt(w, u), psi = rayAngle(s, f, fr.th); return [fr.R * Math.sin(psi), fr.zc + fr.R * Math.cos(psi)]; };
  const dC = u => {
    const [x] = w.P(u), [dx, dz] = w.D(u), [ddx, ddz] = w.D2(u), th = Math.atan2(dx, dz), sn = Math.sin(th), cs = Math.cos(th);
    const dth = (dz * ddx - dx * ddz) / (dx * dx + dz * dz);
    const R = x / sn, dR = (dx * sn - x * cs * dth) / (sn * sn), dzc = dz - dx * cs / sn + x * dth / (sn * sn);
    const a = rayAngle(s, f, th), da = Math.sin(a) / sn * dth;
    return [dR * Math.sin(a) + R * da * Math.cos(a), dzc + dR * Math.cos(a) - R * da * Math.sin(a)];
  };
  return { C, dC };
}
const unit = v => { const l = Math.hypot(v[0], v[1]); return [v[0] / l, v[1] / l]; };

/**
 * Wege der Lamellen als Abschnitte und Breiten. Ergebnis je Lamelle: { pieces, length, width(σ), extraStart, extraEnd }, pieces in
 * Laufrichtung: { kind: "curve", C(u), u0, u1, s0, s1, sigma(u) } bzw. { kind: "line", A, B, s0, s1 } (σ = Bogenlänge ab dem Beginn).
 * @param d  brepInput: s, rt, wall, vanes (resolveVanes)
 */
export function vanePaths(d) {
  const { s, rt, vanes: v } = d;
  const a = s.alpha2, F = [0, s.zFocus];
  // Wandstücke wie rund.js/wallEdges: Traktrix, Übergang (nur Formeln mit Krümmung); der gerade Bereich ist der Strahl vom Fokus
  const forms = hasTraktrix(s) ? entrancePieces(s, rt) : [];
  const T = forms.at(-1)?.P(1) ?? [rt, 0];
  const zJ = s.zFocus + Math.hypot(T[0], T[1] - s.zFocus);   // Achsenstelle am Beginn der geraden Wand: ab hier Strahlen vom Fokus
  const fronts = forms.map(w => ({ w, z0: frontAt(w, 0).zAxis, z1: frontAt(w, 1).zAxis }));
  /** Wandstück und Parameter zur Achsenstelle zAxis (vor zJ). */
  const locate = zAxis => {
    const k = Math.max(0, fronts.findIndex(f => zAxis <= f.z1 + 1e-12));
    const f = fronts[k];
    let lo = 0, hi = 1;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; frontAt(f.w, m).zAxis < zAxis ? (lo = m) : (hi = m); }
    return { k, u: Math.min(1, Math.max(0, (lo + hi) / 2)) };
  };
  const zMouth = s.zApex;

  return v.fractions.map((f, i) => {
    const zS = v.starts[i], zE = v.zEnd, atThroat = v.atThroat && v.stages[i] === 0, atMouth = Math.abs(zE - zMouth) < 1e-9;
    const pieces = [];
    // gekrümmter Teil (vor zJ): je Wandstück der Abschnitt [u0, u1]
    if (zS < zJ - 1e-9 && fronts.length) {
      const A = locate(zS), Bp = locate(Math.min(zE, zJ));
      for (let k = A.k; k <= Bp.k; k++) {
        const w = fronts[k].w, u0 = k === A.k ? A.u : 0, u1 = k === Bp.k ? Bp.u : 1;
        if (u1 - u0 < 1e-12) continue;
        pieces.push({ kind: "curve", ...vaneCurve(s, w, f), u0, u1 });
      }
    }
    // gerader Teil: Strahl vom Fokus unter f·α
    const dir = [Math.sin(f * a), Math.cos(f * a)], ray = R => [F[0] + R * dir[0], F[1] + R * dir[1]];
    if (zE > zJ + 1e-9) {
      const R0 = Math.max(zS, zJ) - s.zFocus, R1 = zE - s.zFocus, q = pieces.at(-1);
      // Anschluss an den gekrümmten Teil: derselbe Punkt (gerechnet aus dem Ende des Übergangs), dieselbe Richtung (Radius vom Fokus)
      const A = q ? q.C(q.u1) : ray(R0);
      pieces.push({ kind: "line", A, B: ray(R1) });
    }
    // Throat: bis z = 0 entlang der Tangente verlängern (Teil der Lamelle, zählt für die Spitze)
    if (atThroat) {
      const p0 = pieces[0], P0 = p0.kind === "line" ? p0.A : p0.C(p0.u0);
      const tg = p0.kind === "line" ? dir : unit(p0.dC(p0.u0));
      if (P0[1] > 1e-9) pieces.unshift({ kind: "line", A: [P0[0] - tg[0] * P0[1] / tg[1], 0], B: P0 });
    }
    // Bogenlänge: Gerade exakt, Kurve mit Simpson (1024 Schritte je Abschnitt)
    let sAcc = 0;
    for (const p of pieces) {
      p.s0 = sAcc;
      if (p.kind === "line") { sAcc += Math.hypot(p.B[0] - p.A[0], p.B[1] - p.A[1]); p.s1 = sAcc; continue; }
      const N = 1024, du = (p.u1 - p.u0) / N, speed = u => Math.hypot(...p.dC(u)), tab = [0];
      for (let k = 0; k < N; k++) { const u = p.u0 + k * du; tab.push(tab[k] + du / 6 * (speed(u) + 4 * speed(u + du / 2) + speed(u + du))); }
      p.sigma = u => { const x = (u - p.u0) / du, k = Math.min(N - 1, Math.max(0, Math.floor(x))), h = (x - k) * du, u0 = p.u0 + k * du;
        return p.s0 + tab[k] + h / 6 * (speed(u0) + 4 * speed(u0 + h / 2) + speed(u0 + h)); };
      sAcc += tab[N]; p.s1 = sAcc;
    }
    const L = sAcc, th = v.thickness, cap = TIP_MAX_SHARE * L;
    const ls = v.tip.start ? Math.min(v.tip.want, cap) : 0, le = v.tip.end ? Math.min(v.tip.want, cap) : 0;
    const width = sg => Math.min(th, ls > 0 ? TIP_WIDTH + (th - TIP_WIDTH) * sg / ls : th, le > 0 ? TIP_WIDTH + (th - TIP_WIDTH) * (L - sg) / le : th);
    const slope = sg => sg < ls ? (th - TIP_WIDTH) / ls : sg > L - le ? -(th - TIP_WIDTH) / le : 0;   // dw/dσ (stückweise fest)
    const breaks = [ls, L - le].filter(x => x > 1e-9 && x < L - 1e-9);
    // über den Mund hinaus (Strahl) bzw. hinter den Throat (Tangente), damit Außenkörper bzw. Schnitt bei z = 0 die Lamelle quer abschneiden
    // statt in ihrer Stirnfläche zu liegen. Wie weit, ist gleich: die Luft reicht dort weiter (radial.js), jenseits ist kein Außenkörper.
    const extraEnd = atMouth ? EXTRA : 0, extraStart = atThroat ? EXTRA : 0;
    return { f, pieces, length: L, width, slope, breaks, extraStart, extraEnd, atThroat, atMouth };
  });
}

/**
 * Grundriss jeder Lamelle als ebene Fläche (Ebene Y = 0, Koordinaten (x, z)): Seitenlinien C ± w/2·n, Stirn am Beginn und Ende quer.
 * log.lamellen: größte Abweichung der Seitenlinien gegen ihre Formel.
 */
export function vanePlanFaces(kit, d, log) {
  const { segment, faceOfAny, fitForm } = kit;
  log.lamellen = 0;
  const side = (P, n, w, sgn) => [P[0] + sgn * w / 2 * n[0], P[1] + sgn * w / 2 * n[1]];
  const normal = tg => { const l = Math.hypot(tg[0], tg[1]); return [tg[1] / l, -tg[0] / l]; };
  return vanePaths(d).map(path => {
    const edges = [], ps = path.pieces;
    /** Teilstücke eines Abschnitts zwischen Knicken der Breite (Enden der Spitzen): [σa, σb]. */
    const subs = p => { const c = [p.s0, ...path.breaks.filter(b => b > p.s0 + 1e-9 && b < p.s1 - 1e-9), p.s1]; return c.slice(1).map((b, j) => [c[j], b]); };
    const uOf = (p, sg) => { let lo = p.u0, hi = p.u1; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; p.sigma(m) < sg ? (lo = m) : (hi = m); } return (lo + hi) / 2; };
    const curveSide = (p, sgn, ws) => {   // Seitenlinie einer Kurve als Formel, ws = dw/dσ im Teilstück
      const nAt = u => normal(p.dC(u));
      return {
        P: u => side(p.C(u), nAt(u), path.width(p.sigma(u)), sgn),
        D: u => {   // S′ = C′ ± (w′/2·n + w/2·n′), w′ = dw/dσ·|C′|; n′ aus der analytischen Tangente (Differenz der Normalen)
          const c = p.dC(u), n = nAt(u), w = path.width(p.sigma(u)), dw = ws * Math.hypot(c[0], c[1]);
          const a = Math.max(p.u0, u - H), b = Math.min(p.u1, u + H), na = nAt(a), nb = nAt(b), dn = [(nb[0] - na[0]) / (b - a), (nb[1] - na[1]) / (b - a)];
          return [c[0] + sgn * (dw / 2 * n[0] + w / 2 * dn[0]), c[1] + sgn * (dw / 2 * n[1] + w / 2 * dn[1])];
        },
      };
    };
    const lineAt = (p, sg) => { const len = p.s1 - p.s0; return [p.A[0] + (p.B[0] - p.A[0]) * (sg - p.s0) / len, p.A[1] + (p.B[1] - p.A[1]) * (sg - p.s0) / len]; };

    let prev = null;   // gemeinsame Endpunkte { 1: links, -1: rechts } am Übergang zum nächsten Teilstück
    // Beginn der geraden Wand: Deckel und Boden wechseln dort auf dem Bogen der Wellenfront die Fläche. Wechselte auch die Seitenfläche dort,
    // quer zur Mittellinie, blieb je Seite eine Kante von w²/8R (0,0067 mm bei Dicke 2, in CAD nicht zu verrunden); genau auf dem Bogen verlor
    // das Vereinen ganze Lamellen. Deshalb läuft die angepasste Seitenfläche über ihn hinweg und noch JOIN_OVER die Gerade entlang, erst dann
    // beginnt die Ebene. Formel dort: Seitenlinie der Geraden, u im Maß von |C′(u1)| weiter gezählt
    const beyond = (p, next, fm, sg) => {
      const cut = [next.s1, ...path.breaks].filter(x => x > next.s0 + 1e-9).sort((x, y) => x - y)[0], far = Math.min(JOIN_OVER, (cut - next.s0) / 2);
      const speed = Math.hypot(...p.dC(p.u1)), n = normal([next.B[0] - next.A[0], next.B[1] - next.A[1]]), at = u => next.s0 + (u - p.u1) * speed;
      const P = u => side(lineAt(next, at(u)), n, path.width(at(u)), sg), ue = p.u1 + far / speed, A = P(p.u1), E = P(ue), dir = [(E[0] - A[0]) / (ue - p.u1), (E[1] - A[1]) / (ue - p.u1)];
      return { ue, P: u => u <= p.u1 ? fm.P(u) : P(u), D: u => u <= p.u1 ? fm.D(u) : dir };
    };
    // Überstand am Throat: die erste Gerade beginnt schon dort. Als eigenes Stück blieb der Rest zwischen der Stirn quer zur Lamelle und der
    // Ebene z = 0 als Kante von 0,05–0,2 mm stehen. Eine Spitze läuft dabei höchstens bis auf ihre halbe Breite weiter zu; reicht das nicht
    // hinter z = 0 (sehr kurze Spitze), bleibt der Überstand ein eigenes Stück
    const over = Math.min(path.extraStart, path.slope(0) > 0 ? path.width(0) / 2 / path.slope(0) : Infinity);
    const tail = over > 0 && ps[0].kind === "line" ? [1, -1].map(sg => side(lineAt(ps[0], -over), normal([ps[0].B[0] - ps[0].A[0], ps[0].B[1] - ps[0].A[1]]), path.width(-over), sg)) : null;
    const inOne = !!tail && tail.every(q => q[1] < 0);
    for (const p of ps) {
      subs(p).forEach(([sa, sb], j) => {
        if (p.kind === "line") {
          const n = normal([p.B[0] - p.A[0], p.B[1] - p.A[1]]), end = sg => ({ 1: side(lineAt(p, sg), n, path.width(sg), 1), [-1]: side(lineAt(p, sg), n, path.width(sg), -1) });
          const a = prev ?? end(p === ps[0] && inOne && j === 0 ? -over : sa), b = end(sb);
          for (const sg of [1, -1]) edges.push(segment(a[sg], b[sg]));
          prev = b;
          return;
        }
        const last = j === subs(p).length - 1, ua = j === 0 ? p.u0 : uOf(p, sa), ub = last ? p.u1 : uOf(p, sb), ws = path.slope((sa + sb) / 2), b = {};
        const after = last ? ps[ps.indexOf(p) + 1] : null;
        for (const sg of [1, -1]) {
          const own = curveSide(p, sg, ws), fm = after?.kind === "line" ? beyond(p, after, own, sg) : { ...own, ue: ub };
          const r = fitForm(fm, ua, fm.ue, EPS_FORM, { p0: prev ? prev[sg] : undefined, knots: fm.ue > ub ? [ub] : [] });
          log.lamellen = Math.max(log.lamellen, r.maxDev);
          edges.push(r.edge);
          b[sg] = fm.P(fm.ue);
        }
        prev = b;
      });
    }
    // Stirnen quer, mit Überstand über Throat und Mund (konstante Breite des Endes)
    const first = ps[0], lastP = ps.at(-1);
    const tgAt = (p, atEnd) => p.kind === "line" ? [p.B[0] - p.A[0], p.B[1] - p.A[1]] : p.dC(atEnd ? p.u1 : p.u0);
    const n0 = normal(tgAt(first, false)), t0 = unit(tgAt(first, false)), t1 = unit(tgAt(lastP, true)), w0 = path.width(0);
    const start = first.kind === "line" ? first.A : first.C(first.u0);
    let L0 = side(start, n0, w0, 1), R0 = side(start, n0, w0, -1), L1 = prev[1], R1 = prev[-1];
    if (path.extraStart > 0) {
      const [bl, br] = inOne ? tail : [L0, R0].map(q => [q[0] - path.extraStart * t0[0], q[1] - path.extraStart * t0[1]]);
      if (!inOne) edges.push(segment(bl, L0), segment(br, R0));
      [L0, R0] = [bl, br];
    }
    if (path.extraEnd > 0) {
      const fwd = q => [q[0] + path.extraEnd * t1[0], q[1] + path.extraEnd * t1[1]], fl = fwd(L1), fr = fwd(R1);
      edges.push(segment(L1, fl), segment(R1, fr));
      [L1, R1] = [fl, fr];
    }
    edges.push(segment(L0, R0), segment(L1, R1));
    return faceOfAny(edges);
  });
}
