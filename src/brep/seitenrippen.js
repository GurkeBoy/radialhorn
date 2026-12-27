/**
 * Seitenrippen des Radialhorns aus den Formeln (STEP-Export „Formel statt Netz“): Rippen außen auf den Seitenwänden der genähten Schale
 * (morph.js: shellPlan), rechts gebaut, links gespiegelt. Das Netz (flank-ribs.js) bleibt für 3D-Ansicht, STL und Volumen; Lage und Maße wie
 * dort, die Flächen aus den Formeln der Schale statt aus dem Netz gelesen.
 *
 * Seitenwand außen = Parallele offAt(τ) der Innenwand (senkrecht stehend, ohne gerundete Kanten), Normale N nach außen, T entlang der Wand.
 * Wandhöhe an der Stelle τ: Y(τ) = Deckelhöhe außen über dem Innenwandpunkt, hOut(w(wallAt(τ))) – wie das Netz, das sie dort am Außenkörper
 * abliest. Einbettung e wie das Netz: min(3 mm, 0,4 · Wand).
 * - Längsrippe (Anteil f): Band hochkant auf der Wand, Mitte yc = f·Y(τ), Dicke t in der Höhe, von e in der Wand bis Hs außen; jede Zeile
 *   waagerecht entlang N. Vier Flächen (unten, außen, oben, innen) als angepasste Flächen F(τ, v) mit den Parametern der Formel (fitPatches,
 *   EPS_FORM), geteilt an den Stückgrenzen der Wand und den Knicken von Y (Höhenlinien der Außenseite, shellPlan.w.aussen); Stirnflächen eben
 *   entlang N (am Mund bündig mit der Stirn der Seitenwand).
 * - Querrippe: senkrechte Platte quer zur Wand (Ebene aus N und der Senkrechten) an der Stelle τc, Dicke t entlang T. Profil in der Ebene:
 *   von e in der Wand bis Hs außen, Höhe ±yTop, die äußere Ecke oben und unten als Kreisbogen mit Ro = min(Eckradius, Hs) um
 *   (Hs − Ro, ±(Y − Ro)) (wie das Netz bei scharfer Kante: dort ist der Rückzug der Wand re = 0). Profil exakt (Strecken, Kreisbögen),
 *   als Prisma entlang T. yTop = min(Y, Deckel über dem ganzen Fuß der Rippe) − END_GAP: der Deckel steigt quer zur Rippe, an der tieferen
 *   Seite liegt er unter Y. Das Netz sucht diese Grenze per Halbieren am Außenkörper (auf 2·Wand innerhalb der Wand); hier aus der Formel,
 *   über dem Fuß (Eckpunkte ±t/2, Tiefe 0 und e – die Höhe wächst mit dem Abstand vom Fokus, das Minimum liegt an einer Ecke).
 * - Zylinder an Kreuzungen: Achse entlang N auf Höhe f·Y, von der Wand − e bis h; die Rippen laufen durch, die Bohrung wird nach dem
 *   Vereinen abgezogen – derselbe Körper wie das Netz, das die Rippen in der Zylinderwand enden lässt (abgedeckt, solange h ≥ Hs).
 * - Rampen an den freien Enden (wie das Netz: Länge entlang der Rippe, zu lang für das Stück → gekürzt, Höhe Hs · rampShape): Längsrippen
 *   in eigenen Abschnitten mit dem Parameter der Rampenkurve (rampCurve: Ellipse und Bogen über den Winkel, das Ende steht senkrecht),
 *   Querrippen mit angenäherter Außenkante im Profil. Wo die Rampe die Wand erreicht, endet die Rippe mit einer Stirn von −e bis zur Wand.
 * - Verbinden mit den Deckelrippen: die Deckelrippe läuft als Ring über die Kante und ersetzt die Querrippe (wandrippen-rundung.js, ring).
 * - Faltung über hohler Wand (ρ < Hs, Standardhorn am Ende der Traktrix): die Rippe ist die Vereinigung ihrer Zeilen, außen mit einer
 *   Kante am Selbstschnitt X der Parallele (Entscheidung des Nutzers 2026-12-17); dazwischen laufen die Zeilen als Fächer nach X, ein Körper.
 *   Höhe dort konstant, davor und danach an f·Y angeglichen (L.yc): der Fächer ist ein Prisma über seinem Grundriss (2026-12-20).
 * Nicht abgedeckt (flankRibsCovered): Kopf- und Kehlradien, Zylinder niedriger als die Rippen; Rampe, Zylinder oder Rippenende über einer
 * Faltung bzw. ihrem Angleichbereich.
 * Koordinaten der App (x Breite, h Höhe, z Achse; OpenCascade X = x, Y = h, Z = z).
 */
import { cumulative, rampShape } from "../plate-body.js";
import { EPS_FORM } from "./formen.js";
import { shellPlan } from "./morph.js";
import { createSurfaces } from "./flaeche.js";
import { ROUGH_EPS } from "./wandrippen-rampen.js";

/** Freie Enden der Querrippen so weit unter dem Deckel [mm] (wie flank-ribs.js: END_GAP). */
export const END_GAP = 0.3;
const EMBED_MAX = 3, EMBED_FRACTION = 0.4;   // wie wall-ribs.js
// Längsrippen stecken tiefer in der Wand als alle Querrippen (die höchstens e tief). Gleich tief lagen beide Unterseiten an der Kreuzung aufeinander,
// je für sich angenähert: auf gekrümmter Wand fand OpenCascade den Schnitt je nach Lage nicht und verlor Stücke (2026-12-26). Höchstens 0,6 der Wand
const LONG_EMBED = 1.5;

const bisect = (f, lo, hi, n = 100) => { const s = f(lo) < 0; for (let i = 0; i < n; i++) { const m = (lo + hi) / 2; (f(m) < 0) === s ? (lo = m) : (hi = m); } return (lo + hi) / 2; };

/** Was diese Stufe baut: Längs- und Querrippen mit Zylindern und Rampen auf den Seitenwänden der genähten Schale, ohne Verbinden, Kopf- und Kehlradien. */
export function flankRibsCovered(d) {
  const f = d.wallRibs?.flank;
  if (!f) return true;
  if (f.bosses?.some(b => !(b.h >= f.height))) return false;   // Zylinder niedriger als die Rippen: das Netz endet die Rippen darin, hier liefen sie über
  const e = d.wallRibs.edges?.flank;
  if (e?.head > 0 || e?.root > 0) return false;
  // Verbunden baut wandrippen-rundung.js (ringsOnRounding nimmt das Kennzeichen weg); steht es noch da, deckt sie den Entwurf nicht ab
  if (f.cross.some(c => c.connect?.top || c.connect?.bottom)) return false;
  try { flankGeometry(d); } catch { return false; }   // genähte Schale nicht abgedeckt, Längsrippe am Deckel
  return true;
}

/**
 * Lage der Seitenrippen aus den Formeln der Schale (ohne OpenCascade; für Bau und Prüfung).
 * @returns {{ sp, Hs, t, e, frame(τ), Y(τ), long: [{ f, a, b, cuts }], cross: [{ id, tau, P, N, T, Y, yTop, Ro, cy }] }}
 */
export function flankGeometry(d, through = []) {
  const w = d.wallRibs, fl = w.flank, sp = shellPlan(d), t = w.thickness, Hs = fl.height, e = Math.min(EMBED_MAX, EMBED_FRACTION * d.wall);
  const frame = tau => {
    // Richtung der Parallele = Richtung der Innenwand, aus der Ableitung der Formel (bis 2026-12-17 zentrale Differenz mit 1e-6: das
    // Rauschen der Wandformel um 1e-9 gab in N bis 2,5e-5 rad, die Außenfläche bei Hs = 10 lag bis 2,6e-4 mm daneben)
    const P = sp.offAt(tau), T = sp.tanAt(tau);
    return { P, T, N: [T[1], -T[0]] };
  };
  const Y = tau => sp.hOut(sp.wOf(...sp.wallAt(tau)));
  // Stelle auf der Kontur des Netzes (Lauflänge s, shellPlanOutline) → τ der Parallele (nächster Punkt)
  const cum = cumulative(fl.outline);
  const pointAt = s => {
    let k = 0;
    while (k < fl.outline.length - 2 && cum[k + 1] < s) k++;
    const u = (s - cum[k]) / ((cum[k + 1] - cum[k]) || 1), A = fl.outline[k], B = fl.outline[k + 1];
    return [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u];
  };
  const tauOf = X => {
    const g = tau => { const P = sp.offAt(tau), { T } = frame(tau); return (P[0] - X[0]) * T[0] + (P[1] - X[1]) * T[1]; };
    let best = sp.tauQ0, bd = Infinity;
    for (let i = 0; i <= 2000; i++) { const tau = sp.tauQ0 + (sp.K - sp.tauQ0) * i / 2000, P = sp.offAt(tau), dd = Math.hypot(P[0] - X[0], P[1] - X[1]); if (dd < bd) { bd = dd; best = tau; } }
    const step = (sp.K - sp.tauQ0) / 2000, lo = Math.max(sp.tauQ0, best - step), hi = Math.min(sp.K, best + step);
    return (g(lo) < 0) === (g(hi) < 0) ? best : bisect(g, lo, hi);
  };
  const zShell = w.zShell ?? 0;
  const tauStart = zShell > 0 ? bisect(tau => sp.offAt(tau)[1] - zShell, sp.tauQ0, sp.K) : sp.tauQ0;
  const tauAtS = s => s <= 1e-9 ? tauStart : s >= cum.at(-1) - 1e-9 ? sp.K : tauOf(pointAt(s));
  // Abschnitte: Stückgrenzen der Wand, Knicke von Y (Höhenlinien der Außenseite am Innenwandpunkt)
  const knicks = [...Array.from({ length: sp.K - 1 }, (_, k) => k + 1),
    ...sp.w.aussen.map(wv => { const g = tau => sp.wOf(...sp.wallAt(tau)) - wv; return g(0) < 0 && g(sp.K) > 0 ? bisect(g, 0, sp.K) : null; }).filter(x => x !== null)];
  const cutsIn = (a, b) => [...new Set(knicks.filter(x => x > a + 1e-9 && x < b - 1e-9))].sort((x, y) => x - y);

  const long = !fl.long ? [] : fl.long.fractions.map(f => {
    const a = tauAtS(fl.long.from), b = tauAtS(fl.long.to);
    return { f, a, b, cuts: cutsIn(a, b) };
  });
  // Band unter dem Deckel (das Netz klemmt yc auf ±(Y − t/2 − END_GAP); hier nicht nachgebaut: liegt es dort, ist der Fall nicht abgedeckt)
  for (const L of long) for (let i = 0; i <= 200; i++) {
    const tau = L.a + (L.b - L.a) * i / 200, Yv = Y(tau);
    if (Math.abs(L.f) * Yv + t / 2 > Yv - END_GAP) throw new Error(`Seitenrippen: Längsrippe f ${L.f} reicht bei τ ${tau.toFixed(3)} an den Deckel (nicht abgedeckt)`);
  }
  const cross = fl.cross.map(c => {
    const tau = tauAtS(c.s), { P, N, T } = frame(tau), Yc = Y(tau);
    const foot = [];
    for (const a of [-t / 2, t / 2]) for (const dd of [0, -e]) foot.push(sp.hOut(sp.wOf(P[0] + a * T[0] + dd * N[0], P[1] + a * T[1] + dd * N[1])));
    const yTop = Math.min(Yc, ...foot) - END_GAP, Ro = Math.min(fl.corner ?? 0, Hs);
    return { id: c.id, z: c.z, tau, P, N, T, Y: Yc, yTop, Ro, cy: Yc - Ro, ring: !!c.ring };
  });
  // Zylinder an Kreuzungen (wie flank-ribs.js): Achse entlang N durch die Kreuzung auf Höhe yc = f·Y; entfällt, wenn er über den Deckel
  // reichte; von der Wand (tiefste Stelle unter dem Kreis, die Wand ist gekrümmt) − e bis h außen; Bohrung von außen bis h − Tiefe, höchstens
  // bis zur Wand, flacher als 0,3 mm: keine
  const bosses = [];
  for (const b of fl.bosses ?? []) {
    const c = cross.find(x => x.id === b.cross), L = long[b.long], R = b.d / 2;
    if (!c || !L) throw new Error(`Seitenrippen: Zylinder ${b.id} ohne Rippe`);
    const yc = L.f * Y(c.tau);
    if (Math.abs(yc) + R > c.Y - END_GAP) continue;
    let low = 0;
    for (let i = 0; i <= 16; i++) {
      const a = -R + 2 * R * i / 16, X = [c.P[0] + a * c.T[0], c.P[1] + a * c.T[1]], Q = sp.offAt(tauOf(X));
      low = Math.min(low, (Q[0] - c.P[0]) * c.N[0] + (Q[1] - c.P[1]) * c.N[1]);
    }
    const top = b.h, r = b.bore / 2;
    let bore = r > 0 ? Math.max(top - b.depth, 0) : top;
    if (top - bore < 0.3) bore = top;
    // Rippenstirn im Zylinder wie flank-ribs.js: cutRadius (ohne Kehle) – nur für die Stücke der Rampen
    const rc = Math.min(b.bore > 0 ? b.bore / 2 + 0.35 * (R - b.bore / 2) : 0.5 * R, Math.sqrt(Math.max(0, R * R - t * t / 4)) - 0.05);
    bosses.push({ id: b.id, P: c.P, N: c.N, T: c.T, yc, R, r: bore < top ? r : 0, bottom: low - e, top, bore, long: b.long, cross: b.cross, tau: c.tau, rc });
  }

  // ── Rampen an den freien Enden (wie flank-ribs.js: rampFactor/pieceRamp): Länge entlang der Rippe – Längsrippen entlang der Parallele
  // (Lauflänge S), Querrippen in der Höhe; zusammen länger als das Stück zwischen den Zylindern (mit „durch Zylinder“: die ganze Rippe) →
  // beide anteilig gekürzt; Höhe über der Wand Hs · rampShape. Die Rippen laufen durch die Zylinder (die decken die Stirn), nur die
  // Kürzung hängt an den Stücken ──
  const ramps = fl.ramps ?? {}, any = ["long", "cross"].some(k => ramps[k]?.start > 0 || ramps[k]?.end > 0);
  const shorten = (r, lo, hi, cuts) => {
    const len = (a, b) => b - a, pcs = r.through || !cuts.length ? [[lo, hi]] : [[lo, cuts[0][0]], ...cuts.slice(1).map((c, i) => [cuts[i][1], c[0]]), [cuts.at(-1)[1], hi]];
    const k = (Ls, Le, pc) => Ls + Le > len(...pc) ? len(...pc) / (Ls + Le || 1) : 1;
    const one = pcs.length === 1, Ls = r.start > 0 ? r.start : 0, Le = r.end > 0 ? r.end : 0;
    return { start: Ls * k(Ls, one ? Le : 0, pcs[0]), end: Le * k(one ? Ls : 0, Le, pcs.at(-1)), shape: r.shape ?? "linear" };
  };
  let arcOf = null, tauAtArc = null;
  if (any) {
    // Lauflänge entlang der Parallele: Tabelle über τ (dichter Polygonzug), Umkehrung durch Interpolation
    const n = 20000, ts = [], ss = [];
    let prev = sp.offAt(sp.tauQ0), acc = 0;
    for (let i = 0; i <= n; i++) { const tau = sp.tauQ0 + (sp.K - sp.tauQ0) * i / n, P = sp.offAt(tau); acc += Math.hypot(P[0] - prev[0], P[1] - prev[1]); prev = P; ts.push(tau); ss.push(acc); }
    const look = (xs, ys, v) => { let lo = 0, hi = xs.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; xs[m] <= v ? (lo = m) : (hi = m); } return ys[lo] + (ys[hi] - ys[lo]) * (v - xs[lo]) / ((xs[hi] - xs[lo]) || 1); };
    arcOf = tau => look(ts, ss, tau);
    tauAtArc = sv => look(ss, ts, sv);
  }
  for (const [i, L] of long.entries()) {
    const r = ramps.long ?? {};
    if (!(r.start > 0 || r.end > 0)) { L.ramp = null; L.hOf = () => Hs; continue; }
    const sa = arcOf(L.a), sb = arcOf(L.b);
    const cuts = bosses.filter(b => b.long === i).map(b => [arcOf(b.tau) - b.rc, arcOf(b.tau) + b.rc]).sort((x, y) => x[0] - y[0]);
    const rr = shorten(r, sa, sb, cuts);
    L.ramp = { ...rr, sa, sb };
    L.hOf = tau => { const sv = arcOf(tau); return Hs * Math.max(0, Math.min(rampShape(rr.shape, sv - sa, rr.start, Hs), rampShape(rr.shape, sb - sv, rr.end, Hs))); };
  }
  for (const c of cross) {
    const r = ramps.cross ?? {}, Hc = y => c.Ro > 0 && Math.abs(y) > c.cy ? Hs - c.Ro + Math.sqrt(Math.max(0, c.Ro * c.Ro - (Math.abs(y) - c.cy) ** 2)) : Hs;
    c.Hc = Hc;
    if (!(r.start > 0 || r.end > 0)) { c.ramp = null; c.dOut = Hc; continue; }
    const cuts = bosses.filter(b => b.cross === c.id).map(b => [b.yc - b.rc, b.yc + b.rc]).sort((x, y) => x[0] - y[0]);
    const rr = shorten(r, -c.yTop, c.yTop, cuts);
    c.ramp = rr;
    c.dOut = y => Hc(y) * Math.max(0, Math.min(rampShape(rr.shape, y + c.yTop, rr.start, Hs), rampShape(rr.shape, c.yTop - y, rr.end, Hs)));
  }
  // ── Faltung über hohler Wand: wo der Krümmungsradius der Außenseite ρ kleiner ist als die Rippenhöhe, schneiden sich die Zeilen entlang
  // der Normalen (Standardhorn: Ende der Traktrix, ρ bis 7,6 mm bei Hs 10), ihre Außenkante bildet eine Schleife. Außen gilt die
  // Vereinigung der Zeilen: die Parallele bis zum Selbstschnitt X (τ1, τ2), dort eine Kante (Entscheidung des Nutzers 2026-12-17). Die Zeilen
  // bei τ1 und τ2 enden beide in X; dazwischen laufen sie als Fächer von der Wand nach X (Umriss = Vereinigung der Normalenzeilen, exakt),
  // in der Höhe mit dem Band ihrer Stelle. Verworfen: die Zeilen dazwischen bis ρ kürzen und die faltfreien Stücke vereinen – die gekürzten
  // Zeilen enden auf der Evolute, die jede Zeile berührt; das Nachbarstück trifft streifend, der vereinte Körper war ungültig ──
  const rho = (tau, k) => { const c = sp.curvAt(tau, k); return c > 0 ? 1 / c - d.wall : Infinity; };
  const O = tau => { const { P, N } = frame(tau); return [P[0] + Hs * N[0], P[1] + Hs * N[1]]; };
  const acrossOf = (c, p) => (p[0] - c.P[0]) * c.T[0] + (p[1] - c.P[1]) * c.T[1];
  const real = through.filter(({ c }) => !bosses.some(b => b.cross === c.id));
  const beside = [...cross.filter(c => !c.ring && !real.some(x => x.c.id === c.id)), ...real.map(({ c, faces: [a, b] }) => {
    const N = a.N.map((v, k) => (v + b.N[k]) / 2), l = Math.hypot(...N), sg = (N[1] * c.T[0] - N[0] * c.T[1]) > 0 ? 1 : -1;
    return { id: c.id, P: a.P.map((v, k) => (v + b.P[k]) / 2), T: [sg * N[1] / l, -sg * N[0] / l] };
  })];
  for (const L of long) {
    L.folds = [];
    const bounds = [L.a, ...Array.from({ length: sp.K - 1 }, (_, k) => k + 1).filter(k => k > L.a && k < L.b), L.b];
    for (let i = 0; i + 1 < bounds.length; i++) {
      const [p0, p1] = [bounds[i], bounds[i + 1]], g = tau => rho(tau) - Hs, n = 400;
      // innen etwas von den Stückgrenzen weg auswerten: dort springt die Krümmung
      const xs = Array.from({ length: n + 1 }, (_, j) => p0 + (p1 - p0) * Math.min(1 - 1e-12, Math.max(1e-12, j / n)));
      let start = g(xs[0]) < 0 ? p0 : null;
      for (let j = 1; j <= n; j++) {
        const a0 = g(xs[j - 1]) < 0, a1 = g(xs[j]) < 0;
        if (!a0 && a1) start = bisect(g, xs[j - 1], xs[j]);
        if (a0 && !a1) { L.folds.push({ tc: start, te: bisect(g, xs[j - 1], xs[j]) }); start = null; }
      }
      if (start !== null) L.folds.push({ tc: start, te: p1 });
    }
    for (const F of L.folds) {
      if (F.tc <= L.a + 1e-12 || F.te >= L.b - 1e-12) throw new Error("Seitenrippen: Längsrippe endet über einer Faltung (nicht abgedeckt)");
      if (L.ramp) {
        const r0 = L.ramp.start > 0 ? tauAtArc(L.ramp.sa + L.ramp.start) : L.a, r1 = L.ramp.end > 0 ? tauAtArc(L.ramp.sb - L.ramp.end) : L.b;
        F.ramp = [r0, r1];
      }
      if (!(rho((F.tc + F.te) / 2) > 0)) throw new Error("Seitenrippen: Außenwand selbst gefaltet");
      // Selbstschnitt der Parallele: Polygonzüge auf [a, tc] und [te, b], dann Newton auf O(τ1) = O(τ2)
      const n = 4000, A = Array.from({ length: n + 1 }, (_, j) => L.a + (F.tc - L.a) * j / n), B = Array.from({ length: n + 1 }, (_, j) => F.te + (L.b - F.te) * j / n);
      const OA = A.map(O), OB = B.map(O);
      let hit = null;
      for (let i = n - 1; i >= 0 && !hit; i--) for (let j = 0; j < n && !hit; j++) {
        const p = OA[i], q = OA[i + 1], u = OB[j], v = OB[j + 1], den = (q[0] - p[0]) * (v[1] - u[1]) - (q[1] - p[1]) * (v[0] - u[0]);
        if (!den) continue;
        const sa = ((u[0] - p[0]) * (v[1] - u[1]) - (u[1] - p[1]) * (v[0] - u[0])) / den, sb = ((u[0] - p[0]) * (q[1] - p[1]) - (u[1] - p[1]) * (q[0] - p[0])) / den;
        if (sa >= 0 && sa <= 1 && sb >= 0 && sb <= 1) hit = [A[i] + (A[i + 1] - A[i]) * sa, B[j] + (B[j + 1] - B[j]) * sb];
      }
      if (!hit) throw new Error("Seitenrippen: Schleife der Faltung ohne Selbstschnitt");
      let [t1, t2] = hit;
      for (let it = 0; it < 30; it++) {
        const h = 1e-7, f = [O(t1)[0] - O(t2)[0], O(t1)[1] - O(t2)[1]], d1 = O(t1 + h).map((x, k) => (x - O(t1 - h)[k]) / (2 * h)), d2 = O(t2 + h).map((x, k) => -(x - O(t2 - h)[k]) / (2 * h));
        const det = d1[0] * d2[1] - d1[1] * d2[0], s1 = (f[0] * d2[1] - f[1] * d2[0]) / det, s2 = (d1[0] * f[1] - d1[1] * f[0]) / det;
        t1 -= s1; t2 -= s2;
        if (Math.abs(s1) + Math.abs(s2) < 1e-15) break;
      }
      if (!(t1 > L.a && t1 < F.tc && t2 > F.te && t2 < L.b)) throw new Error("Seitenrippen: Selbstschnitt der Faltung außerhalb der Rippe");
      // Höhe über der Faltung (Grundriss-Prisma, 2026-12-20): auf [a1, b1] konstant Ym = Mittel aus Y(t1) und Y(t2), davor ab a0 und danach
      // bis b0 linear an Y angeglichen. Dann ist die Rippe dort ein senkrechtes Prisma über ihrem Grundriss, oben und unten je eine ebene
      // Fläche; ohne liefen im Fächer Ober- und Unterseite in X zusammen, und das Vereinen mit dem Horn verlor die Rippe oder das ganze Horn.
      // a1, a0 und b1, b0 liegen entlang der Außenkante eine bzw. zwei Rippendicken von X (2026-12-26): endete die ebene Fläche am Fächer,
      // blieb neben der Grenze der Wand (te) eine Kante von 0,028 mm, und die Außenfläche davor war 0,14 mm lang.
      const w = Math.min(t2 - t1, t1 - L.a, L.b - t2);
      if (F.ramp && (t1 - w < F.ramp[0] || t2 + w > F.ramp[1])) throw new Error("Seitenrippen: Rampe über einer Faltung (nicht abgedeckt)");
      const at0 = L.folds.indexOf(F), prevF = L.folds[at0 - 1], nextF = L.folds[at0 + 1], [r0, r1] = F.ramp ?? [L.a, L.b];
      // Stellen im Abstand t und 2t von X entlang der Außenkante; reicht der Platz nicht (Ende, Rampe, nächste Faltung): je zur Hälfte
      const away = (from, lim) => {
        const n = 4000, out = []; let q = O(from), len = 0;
        for (let i = 1; i <= n && out.length < 2; i++) { const tau = from + (lim - from) * i / n, p = O(tau); len += Math.hypot(p[0] - q[0], p[1] - q[1]); q = p; if (len >= t * (out.length + 1)) out.push(tau); }
        return out.length === 2 ? out : [(from + lim) / 2, lim];
      };
      // Knapp neben einer Querrippe bzw. ihrem Zylinder (halbe Breite h, bis eine halbe Dicke daneben) bliebe zwischen Seitenfläche und Teilung ein
      // schmaler Streifen: die Teilung weiter von X weg, bis in die Mitte der Querrippe oder eine Dicke neben die Seitenfläche
      // (durchgehende an ihrer wirklichen Lage: through; mit Zylinder zählt dessen Rand, und der steht auf c.P)
      const clear = (from, lim) => {
        const dir = Math.sign(lim - from), at = away(from, lim);
        for (const i of [0, 1]) for (const c of beside) {
          const tau = at[i];
          const v = acrossOf(c, O(tau)) * dir, h = bosses.find(b => b.cross === c.id)?.R ?? t / 2;
          if (Math.abs(v) <= h - t / 4 || Math.abs(v) >= h + t / 2 || Math.hypot(...[0, 1].map(k => frame(tau).P[k] - c.P[k])) > 4 * Hs) continue;
          let x = tau; const goal = v < 0 ? 0 : h + t;
          while ((lim - x) * dir > 0 && acrossOf(c, O(x)) * dir < goal) x += dir * 1e-4;
          if ((lim - x) * dir <= 0) continue;
          at[i] = x;
          if (!i) at[1] = away(x, lim)[0];   // die zweite Teilung wandert mit
        }
        return at;
      };
      const [a1, a0] = clear(t1, prevF ? Math.max(r0, (prevF.te + F.tc) / 2) : r0), [b1, b0] = clear(t2, nextF ? Math.min(r1, (F.te + nextF.tc) / 2) : r1);
      delete F.ramp;
      Object.assign(F, { t1, t2, a0, a1, b1, b0, X: O(t1), w, Ya: Y(a1), Yb: Y(b1), Ym: (Y(t1) + Y(t2)) / 2 });
    }
    L.folds.forEach((F, i) => { if (i && F.t1 - F.w < L.folds[i - 1].t2 + L.folds[i - 1].w) throw new Error("Seitenrippen: zwei Faltungen dicht hintereinander (nicht abgedeckt)"); });
    L.yc = tau => {
      for (const F of L.folds) {
        if (tau >= F.a1 && tau <= F.b1) return L.f * F.Ym;
        if (tau > F.a0 && tau < F.a1) return L.f * (Y(tau) + (F.Ym - F.Ya) * (tau - F.a0) / (F.a1 - F.a0));
        if (tau > F.b1 && tau < F.b0) return L.f * (Y(tau) + (F.Ym - F.Yb) * (F.b0 - tau) / (F.b0 - F.b1));
      }
      return L.f * Y(tau);
    };
  }
  for (const b of bosses) for (const F of long[b.long].folds) if (b.tau > F.t1 - F.w && b.tau < F.t2 + F.w) throw new Error("Seitenrippen: Zylinder über einer Faltung (nicht abgedeckt)");
  for (const b of bosses) b.yc = long[b.long].yc(b.tau);   // neben einer Faltung auf der angeglichenen Mitte der Rippe
  // Außenseite einer Querrippe auf der Rundung, die eine Längsrippe ohne Zylinder kreuzt (meets): die Längsrippe folgt der Wand, die Querrippe
  // steht gerade – die Außenseiten lagen fast aufeinander, über einer Faltung bis 0,15 mm auseinander (gefaltete Flächen, schmale Streifen). An
  // ihren Seitenflächen bekommt die Querrippe die Höhe der Längsrippe, dazwischen eine Parabel durch Hs in der Mitte: die Kante X läuft nicht über
  // sie. top(q): Höhe über P entlang N, q quer zur Rippe entlang T. So hoch wie die Längsrippen (reach), dann ausgeblendet (matchSections in
  // wandrippen-rundung.js); die Längsrippe endet an den Seitenflächen (flankRibSolids)
  const root = (g, from, dir) => {
    const step = 1e-3 * dir; let a = from;
    for (let i = 0; i < 4000; i++) { const b = a + step; if (b < sp.tauQ0 || b > sp.K) break; if ((g(a) < 0) !== (g(b) < 0)) return bisect(g, Math.min(a, b), Math.max(a, b)); a = b; }
    throw new Error("Seitenrippen: Querrippe an einer Längsrippe am Ende der Wand (nicht abgedeckt)");
  };
  /**
   * Dasselbe für eine mit der Deckelrippe durchgehende Querrippe c (roundEnds): sie steht bis 2,8 mm neben c.P und bis 16° schräg zu c.N, darum an
   * ihren eigenen Seitenflächen gerechnet. face(vq): Fuß P und Richtung N an der Seitenwand im Grundriss, Querlage vq.
   * @returns {{ top(vq), reach }}  top: Höhe entlang N; null: Längsrippe endet dort, hat eine Rampe oder einen Zylinder
   */
  const meetAt = (c, face) => {
    if (!long.length || bosses.some(b => b.cross === c.id)) return null;
    const faces = [-t / 2, t / 2].map(face), ends = [];
    for (const { P, N } of faces) {
      const T = [N[1], -N[0]], sg = T[0] * c.T[0] + T[1] * c.T[1] > 0 ? 1 : -1, off = p => sg * ((p[0] - P[0]) * T[0] + (p[1] - P[1]) * T[1]), g = tau => off(O(tau));
      if (!long.every(L => g(L.a) < 0 && g(L.b) > 0)) return null;
      let from = c.tau, dir = g(from) < 0 ? 1 : -1;
      for (const F of long[0].folds) { const right = off(F.X) < 0; if (c.tau > F.t1 && c.tau < F.t2 || (right ? c.tau <= F.t1 : c.tau >= F.t2)) { from = right ? F.t2 : F.t1; dir = right ? 1 : -1; } }
      let tau; try { tau = root(g, from, dir); } catch { return null; }
      if (long.some(L => L.hOf(tau) < Hs - 1e-9)) return null;
      const p = O(tau); ends.push((p[0] - P[0]) * N[0] + (p[1] - P[1]) * N[1] - Hs);
    }
    return { top: q => { const x = 2 * q / t; return Hs + x * ((ends[1] - ends[0]) + (ends[1] + ends[0]) * x) / 2; }, reach: Math.max(...long.map(L => Math.abs(L.yc(c.tau)))) + t };
  };
  for (const c of cross) {
    // die Längsrippen laufen ganz durch, ohne Rampe an der Kreuzung; sonst bleibt es bei gleicher Höhe über der Wand
    c.meets = long.length > 0 && !c.ring && !bosses.some(b => b.cross === c.id) && long.every(L => acrossOf(c, O(L.a)) < -t / 2 && acrossOf(c, O(L.b)) > t / 2);
    if (!c.meets) continue;
    let ends;
    try {
      ends = [-t / 2, t / 2].map(v => {
        const g = tau => acrossOf(c, O(tau)) - v;
        let from = c.tau, dir = Math.sign(v);
        // liegt die Schleife einer Faltung dazwischen, hinter ihr beginnen
        for (const F of long[0].folds) { const right = acrossOf(c, F.X) < v; if (c.tau > F.t1 && c.tau < F.t2 || (right ? c.tau <= F.t1 : c.tau >= F.t2)) { from = right ? F.t2 : F.t1; dir = right ? 1 : -1; } }
        const tau = root(g, from, dir), p = O(tau);
        if (long.some(L => L.hOf(tau) < Hs - 1e-9)) c.meets = false;
        return (p[0] - c.P[0]) * c.N[0] + (p[1] - c.P[1]) * c.N[1] - Hs;
      });
    } catch { c.meets = false; }   // Querrippe am Ende der Wand
    if (!c.meets) continue;
    c.top = q => { const x = 2 * q / t; return Hs + x * ((ends[1] - ends[0]) + (ends[1] + ends[0]) * x) / 2; };
    c.reach = Math.max(...long.map(L => Math.abs(L.yc(c.tau)))) + t;   // t/2 über das Band: es steigt über die Dicke der Querrippe
    // neben der Rundung (gerades Profil): Mittelstück voller Höhe zwischen Rampen und Eckbögen; ohne Platz zum Ausblenden bleibt es gerade
    const top = Math.min(c.yTop, c.Ro > 0 ? c.cy : Infinity);
    c.mid = [Math.max(-top, -c.yTop + (c.ramp?.start ?? 0)), Math.min(top, c.yTop - (c.ramp?.end ?? 0))];
    c.fade = fadeOut(c, Math.min(-c.mid[0], c.mid[1]), t);
  }
  return { sp, Hs, t, e, frame, Y, long, cross, bosses, meetAt, arcOf, tauAtArc, knicks, tauOf, rho };
}

/**
 * Ausblenden der angeglichenen Außenseite (c.top) über der Höhe: voll bis reach, bis kurz vor den Rand room (höchstens zwei Rippendicken) weich
 * auf 0; null ohne Platz.
 * @returns {{ a, b, part(y) }}
 */
export function fadeOut(c, room, t) {
  const a = c.reach, free = room - t / 4 - a, b = a + Math.min(2 * t, free);
  if (free < t / 2) return null;
  return { a, b, part: y => { const x = Math.min(1, Math.max(0, (b - Math.abs(y)) / (b - a))); return x * x * x * (x * (6 * x - 15) + 10); } };
}
/**
 * Ist die Außenseite der eigenen Querrippe an die Längsrippe angeglichen? round: Ergebnis von roundSides (wandrippen-rundung.js). Mit einer
 * Deckelrippe durchgehende stehen in round.joined (meetAt).
 */
export const matched = (c, round) => !!c.meets && (round.skip.has(c.id) ? round.own.some(X => X.c.id === c.id) : !!c.fade);

/** Liegt das Ende einer verbundenen Querrippe an der Seite? Bei Rippen mit Zylindern nur an den äußeren Stücken (whole.ends, wall-ribs.js). */
export const outerEnds = rib => rib.whole?.ends ?? [true, true];

/**
 * Rampe als Kurve über u (wie plate-body.js: rampShape · H): Abstand x vom Ende und Höhe h; beginnt dort, wo h die Wand erreicht
 * (Kreisbogen länger als H: bei x > 0; kürzer: Stufe H − L am Ende), endet bei x = L mit h = H. Kegelschnitte über den Winkel (am Ende
 * senkrecht, dort hat x(h) keine Ableitung), die Gerade über x.
 */
export function rampCurve(shape, L, H) {
  if (shape === "ellipse") return { u0: 0, u1: Math.PI / 2, x: u => L * (1 - Math.cos(u)), h: u => H * Math.sin(u), uOfX: x => Math.acos(Math.max(-1, Math.min(1, 1 - x / L))) };
  if (shape === "round") return { u0: L > H ? Math.asin((L - H) / L) : 0, u1: Math.PI / 2, x: u => L * (1 - Math.cos(u)), h: u => H - L + L * Math.sin(u), uOfX: x => Math.acos(Math.max(-1, Math.min(1, 1 - x / L))) };
  return { u0: 0, u1: L, x: u => u, h: u => H * u / L, uOfX: x => x };
}

/**
 * Seitenrippen als Körper (rechte Seite; die linke spiegelt der Aufrufer an x = 0).
 * @param round  Querrippen auf der gerundeten Außenkante (wandrippen-rundung.js: roundSides)
 * @returns {{ solids: TopoDS_Shape[], log }}
 */
export function flankRibSolids(kit, d, round = { own: [], skip: new Set(), joined: [] }) {
  const { oc, pnt, segment, arcEdge, faceOfAny, fitForm } = kit;
  const F = createSurfaces(kit), G = flankGeometry(d, round.joined), { Hs, t, e, frame, Y } = G, eL = LONG_EMBED * G.e;
  const log = { laengs: G.long.length, quer: G.cross.length, anpassung: 0, gitter: [] };
  const solids = [], longs = [];

  // ── Längsrippen: vier Flächen um das Band, je Abschnitt; Ränder geteilt (fitPatches: gleiche Parameter, gleiche Kurven) ──
  // Abschnitte: Parameter u, Stelle τ(u), Höhe h(u) über der Wand. Mitte u = τ mit h = Hs; Rampen über den Parameter der Rampenkurve
  // (rampCurve; Ellipse und Bogen über den Winkel – das Ende steht senkrecht), Ende des Stücks ohne Höhe: Stirn von −e bis zur Wand. Geteilt
  // an den Knicken der Wand (in der Rampe bei u(x) des Knicks).
  const sections = L => {
    const out = [], split = (u0, u1, inner) => { const b = [u0, ...inner.filter(u => u > u0 + 1e-9 && u < u1 - 1e-9).sort((x, y) => x - y).filter((u, i, a) => !i || u > a[i - 1] + 1e-9), u1]; return b.slice(0, -1).map((x, i) => [x, b[i + 1]]); };
    // über einer Faltung zwischen τ1 und τ2 der Fächer nach X (fan)
    const fanOf = (x, y) => L.folds.find(F => x >= F.t1 - 1e-12 && y <= F.t2 + 1e-12), flat = (x, y) => L.folds.some(F => x >= F.a1 - 1e-12 && y <= F.b1 + 1e-12);
    const R = L.ramp, plain = (t0, t1) => {
      for (const [x, y] of split(t0, t1, [...L.cuts, ...L.folds.flatMap(F => [F.a0, F.a1, F.t1, F.t2, F.b1, F.b0])])) out.push({ u: [x, y], tau: u => u, h: () => Hs, fan: fanOf(x, y) ?? null, flat: flat(x, y) });
    };
    if (!R) { plain(L.a, L.b); return out; }
    const knickX = (sv0, dir) => G.knicks.map(k => dir * (G.arcOf(k) - sv0));
    const cs = R.start > 0 ? rampCurve(R.shape, R.start, Hs) : null, ce = R.end > 0 ? rampCurve(R.shape, R.end, Hs) : null;
    if (cs) for (const [x, y] of split(cs.u0, cs.u1, knickX(R.sa, 1).filter(v => v > 0 && v < R.start).map(cs.uOfX)))
      out.push({ u: [x, y], tau: u => G.tauAtArc(R.sa + cs.x(u)), h: cs.h });
    const t0 = cs ? G.tauAtArc(R.sa + R.start) : L.a, t1 = ce ? G.tauAtArc(R.sb - R.end) : L.b;
    if (t1 - t0 > 1e-9) plain(t0, t1);
    if (ce) for (const [x, y] of split(-ce.u1, -ce.u0, knickX(R.sb, -1).filter(v => v > 0 && v < R.end).map(v => -ce.uOfX(v))))
      out.push({ u: [x, y], tau: u => G.tauAtArc(R.sb - ce.x(-u)), h: u => ce.h(-u) });
    return out;
  };
  for (const L of G.long) {
    const yc = L.yc;
    const at = (tau, lam, dy) => { const { P, N } = frame(tau); return [P[0] + lam * N[0], yc(tau) + dy, P[1] + lam * N[1]]; };
    const secList = sections(L);
    // im Fächer: von der Einbettung (−e) geradlinig nach X; außen nur die senkrechte Strecke in X (Fläche 0, entfällt – die Außenflächen
    // vor und nach der Faltung stoßen in X als Kante, die Seiten des Fächers enden dort)
    const fanAt = (S, u, v, dy) => { const p = at(S.tau(u), -eL, dy), X = S.fan.X; return [p[0] + v * (X[0] - p[0]), p[1], p[2] + v * (X[1] - p[2])]; };
    const pieces = [
      S => S.fan ? (u, v) => fanAt(S, u, v, -t / 2) : (u, v) => { const h = S.h(u); return at(S.tau(u), -eL + v * (h + eL), -t / 2); },   // unten, innen → außen
      S => S.fan ? (u, v) => [S.fan.X[0], yc(S.tau(u)) - t / 2 + v * t, S.fan.X[1]] : (u, v) => at(S.tau(u), S.h(u), -t / 2 + v * t),       // außen, unten → oben
      S => S.fan ? (u, v) => fanAt(S, u, 1 - v, t / 2) : (u, v) => { const h = S.h(u); return at(S.tau(u), h - v * (h + eL), t / 2); },  // oben, außen → innen
      S => (u, v) => at(S.tau(u), -eL, t / 2 - v * t),                                                                                    // innen, oben → unten
    ];
    const secs = secList.map(S => Array.from({ length: 9 }, (_, j) => S.u[0] + (S.u[1] - S.u[0]) * j / 8));
    const fit = F.fitPatches(pieces.map(p => secList.map(p)), secs, pieces.map(() => [0, 1]), EPS_FORM);
    log.anpassung = Math.max(log.anpassung, fit.maxDev);
    log.gitter.push(fit.gitter.w);
    // um die Faltung (flat, a1 bis b1): oben und unten je eine ebene Fläche aus den Rändern der Nachbarn, der Innenseite und den beiden
    // Außenflächen, die in X zusammenstoßen; im Fächer (fan) entfällt die Außenfläche (Fläche 0)
    const faces = fit.surfaces.flatMap((row, k) => row.filter((_, m) => k === 3 || !(secList[m].flat && (k !== 1 || secList[m].fan))).map(F.faceOfSurface));
    for (let m = 0; m < secList.length; m++) {
      if (!secList[m].flat || (m && secList[m - 1].flat)) continue;
      let n = m; while (n + 1 < secList.length && secList[n + 1].flat) n++;
      if (!m || n + 1 >= secList.length) throw new Error("Seitenrippen: Faltung am Ende der Rippe");
      const idx = Array.from({ length: n - m + 1 }, (_, j) => m + j), rim = (k, v, list) => list.map(j => new oc.BRepBuilderAPI_MakeEdge(fit.surfaces[k][j].VIso(v)).Edge());
      for (const [k, v] of [[2, 0], [0, 1]]) faces.push(F.capOf([F.isoEdgeU(fit.surfaces[k][m - 1], secList[m - 1].u[1]), ...rim(3, v, idx), F.isoEdgeU(fit.surfaces[k][n + 1], secList[n + 1].u[0]), ...rim(1, 1 - v, idx.filter(j => !secList[j].fan).reverse())]));
    }
    const capAt = (m, u) => F.capOf(fit.surfaces.map(row => F.isoEdgeU(row[m], u)));
    faces.push(capAt(0, secList[0].u[0]), capAt(secs.length - 1, secList.at(-1).u[1]));
    // an angeglichenen Querrippen (matched) geteilt, genau an ihren Seitenflächen: dort sind beide gleich hoch, in der Querrippe liegt keine zweite
    // Außenfläche auf der ersten
    let rest = F.solidOf(faces);
    const own = c => [-t / 2, t / 2].map(a => ({ P: [c.P[0] + a * c.T[0], c.P[1] + a * c.T[1]], N: c.N }));
    for (const { c, faces } of [...G.cross.filter(c => matched(c, round)).map(c => ({ c, faces: own(c) })), ...round.joined.filter(x => x.level)]) {
      const p = (i, n) => [0, 1].map(k => faces[i].P[k] + n * faces[i].N[k]), lo = -eL - t, hi = Hs + t, tr = new oc.gp_Trsf();
      tr.SetTranslation(new oc.gp_Vec(0, yc(c.tau) - 2 * t, 0));
      const plate = new oc.BRepBuilderAPI_Transform(kit.polygon([p(0, lo), p(1, lo), p(1, hi), p(0, hi)]), tr, true, false).Shape();
      rest = kit.cut(rest, new oc.BRepPrimAPI_MakePrism(plate, new oc.gp_Vec(0, 4 * t, 0), false, true).Shape());
    }
    longs.push(...kit.parts(rest, "TopAbs_SOLID"));
    log.faltungen = (log.faltungen ?? 0) + L.folds.length;
  }

  // Querrippe mit Rampen: Außenkante d(y) = Hc(y) · Rampe von unten nach oben, Stücke zwischen den Knicken (Rampenende, Beginn des
  // Eckbogens ±cy); voll hoch: Strecke bzw. Kreisbogen exakt, in der Rampe aus der Formel angenähert (fitForm, Parameter der Rampenkurve).
  // Enden ohne Höhe: Stirn von −e bis zur Wand
  const crossRamped = c => {
    const R = c.ramp, cb = R.start > 0 ? rampCurve(R.shape, R.start, Hs) : null, ct = R.end > 0 ? rampCurve(R.shape, R.end, Hs) : null;
    const yb = cb ? -c.yTop + cb.x(cb.u0) : -c.yTop, yt = ct ? c.yTop - ct.x(ct.u0) : c.yTop;
    const yb1 = cb ? -c.yTop + R.start : -c.yTop, yt1 = ct ? c.yTop - R.end : c.yTop;
    const arcs = c.Ro > 0 && c.yTop > c.cy ? [-c.cy, c.cy] : [];
    const br = [...new Set([yb, yb1, ...arcs, yt1, yt].map(v => Math.min(yt, Math.max(yb, v))))].sort((x, y) => x - y).filter((v, i, l) => !i || v - l[i - 1] > 1e-9);
    const pt = y => [y <= yb1 && cb ? c.Hc(y) * cb.h(cb.uOfX(y + c.yTop)) / Hs : y >= yt1 && ct ? c.Hc(y) * ct.h(ct.uOfX(c.yTop - y)) / Hs : c.Hc(y), y];
    // Endpunkte genau aus dem Parameter (am Ende der Rampe: u0, nicht über x)
    const endB = cb ? [c.Hc(yb) * cb.h(cb.u0) / Hs, yb] : [c.Hc(yb), yb], endT = ct ? [c.Hc(yt) * ct.h(ct.u0) / Hs, yt] : [c.Hc(yt), yt];
    const P = y => Math.abs(y - yb) < 1e-12 ? endB : Math.abs(y - yt) < 1e-12 ? endT : pt(y);
    const out = [segment([-e, yb], endB)];
    for (let i = 0; i + 1 < br.length; i++) {
      const a = br[i], b = br[i + 1], m = (a + b) / 2, A = P(a), B = P(b);
      if (cb && m < yb1) {
        const form = { P: u => { const y = -c.yTop + cb.x(u); return [c.Hc(y) * cb.h(u) / Hs, y]; } };
        form.D = u => { const p = form.P(u + 1e-7), q = form.P(u - 1e-7); return [p[0] - q[0], p[1] - q[1]]; };
        const u0 = a === yb ? cb.u0 : cb.uOfX(a + c.yTop), u1 = cb.uOfX(b + c.yTop);
        out.push(fitForm(form, u0, u1, EPS_FORM, { p0: A, p1: B }).edge);
      } else if (ct && m > yt1) {
        const form = { P: w => { const y = c.yTop - ct.x(-w); return [c.Hc(y) * ct.h(-w) / Hs, y]; } };
        form.D = w => { const p = form.P(w + 1e-7), q = form.P(w - 1e-7); return [p[0] - q[0], p[1] - q[1]]; };
        const w0 = -ct.uOfX(c.yTop - a), w1 = b === yt ? -ct.u0 : -ct.uOfX(c.yTop - b);
        out.push(fitForm(form, w0, w1, EPS_FORM, { p0: A, p1: B }).edge);
      } else if (Math.abs(m) > c.cy && c.Ro > 0) out.push(arcEdge(A, P(m), B));
      else { if (a < 0 && b > 0) out.mid = out.length; out.push(segment(A, B)); }
    }
    out.push(segment(endT, [-e, yt]), segment([-e, yt], [-e, yb]));
    return out;
  };

  // Platte aus dem Profil (Y = −t/2 bis t/2)
  const shiftY = (shape, y) => { const tr = new oc.gp_Trsf(); tr.SetTranslation(new oc.gp_Vec(0, y, 0)); return new oc.BRepBuilderAPI_Transform(shape, tr, true, false).Shape(); };
  const pull = shape => new oc.BRepPrimAPI_MakePrism(shiftY(shape, -t / 2), new oc.gp_Vec(0, t, 0), false, true).Shape();
  const straightPlate = edges => pull(faceOfAny(edges));
  // … mit angeglichener Außenseite (c.top): das gerade Mittelstück edges[mid] wird eine angepasste Fläche, Seiten eben, der Rest ausgezogen
  const matchedPlate = (c, edges, mid) => {
    const [lo, hi] = c.mid, { a, b, part } = c.fade, ys = [lo, -b, -a, a, b, hi], secs = ys.slice(1).map((y, i) => [ys[i], y]);
    const fit = F.fitPatches([secs.map(() => (y, v) => { const q = t / 2 - t * v; return [Hs + part(y) * (c.top(q) - Hs), -q, y]; })], secs.map(([y0, y1]) => [0, 0.25, 0.5, 0.75, 1].map(k => y0 + (y1 - y0) * k)), [[0, 0.25, 0.5, 0.75, 1]], EPS_FORM / 2);
    log.anpassung = Math.max(log.anpassung, fit.maxDev);
    const row = fit.surfaces[0], rest = edges.filter((_, i) => i !== mid);
    const side = v => F.capOf([...edges.slice(0, mid).map(e => oc.TopoDS.Edge(shiftY(e, (v - 0.5) * t))), ...row.map(f => new oc.BRepBuilderAPI_MakeEdge(f.VIso(v)).Edge()), ...edges.slice(mid + 1).map(e => oc.TopoDS.Edge(shiftY(e, (v - 0.5) * t)))]);
    return F.solidOf([side(0), side(1), ...row.map(F.faceOfSurface), ...rest.map(e => oc.TopoDS.Face(pull(e)))]);
  };

  // ── Querrippen: Profil in der Ebene (d nach außen = X, Höhe = Z) bei Y = −t/2, entlang Y um t ausgezogen, dann an die Stelle gesetzt ──
  for (const c of G.cross) {
    if (round.skip.has(c.id)) continue;   // auf der Rundung: unten
    const { Ro, cy, yTop } = c, x0 = -e;
    const arcX = y => Hs - Ro + Math.sqrt(Math.max(0, Ro * Ro - (y - cy) ** 2));
    const edges = [];
    let mid = 1;   // Stelle des geraden Mittelstücks außen
    if (c.ramp) { const r = crossRamped(c); mid = r.mid; edges.push(...r); }
    else if (Ro > 0 && yTop > cy) {
      const xt = arcX(yTop), ym = (cy + yTop) / 2, xm = arcX(ym);
      mid = 2;
      edges.push(segment([x0, -yTop], [xt, -yTop]), arcEdge([xt, -yTop], [xm, -ym], [Hs, -cy]), segment([Hs, -cy], [Hs, cy]),
        arcEdge([Hs, cy], [xm, ym], [xt, yTop]), segment([xt, yTop], [x0, yTop]), segment([x0, yTop], [x0, -yTop]));
    } else {
      edges.push(segment([x0, -yTop], [Hs, -yTop]), segment([Hs, -yTop], [Hs, yTop]), segment([Hs, yTop], [x0, yTop]), segment([x0, yTop], [x0, -yTop]));
    }
    const plate = matched(c, round) ? matchedPlate(c, edges, mid) : straightPlate(edges);
    // lokal X → N, Z → senkrecht (Welt Y), Y → Z × X = −T: an die Stelle P (Höhe 0)
    const tr = new oc.gp_Trsf();
    tr.SetDisplacement(new oc.gp_Ax3(pnt(0, 0), new oc.gp_Dir(0, 0, 1), new oc.gp_Dir(1, 0, 0)),
      new oc.gp_Ax3(new oc.gp_Pnt(c.P[0], 0, c.P[1]), new oc.gp_Dir(0, 1, 0), new oc.gp_Dir(c.N[0], 0, c.N[1])));
    solids.push(new oc.BRepBuilderAPI_Transform(plate, tr, true, false).Shape());
  }
  // ── Querrippen über die gerundete Außenkante: Flächen über Lauf und Querlage aus der Formel, Stirn quer als Regelfläche ──
  for (const X of round.own) {
    const { secs, half, depth, foot } = X, top = (m, w, q) => { const f = foot(secs[m], w, q); return f.P.map((v, k) => v + f.h * f.N[k]); }, low = (m, w, q) => { const f = foot(secs[m], w, q); return f.P.map((v, k) => v - depth * f.N[k]); };
    const mix = (a, b, v) => a.map((x, k) => x + (b[k] - x) * v), rows = [
      (m, w, v) => top(m, w, half - 2 * half * v), (m, w, v) => mix(top(m, w, -half), low(m, w, -half), v),
      (m, w, v) => low(m, w, -half + 2 * half * v), (m, w, v) => mix(low(m, w, half), top(m, w, half), v)];
    const fit = F.fitPatches(rows.map(f => secs.map((_, m) => (w, v) => f(m, w, v))), secs.map(() => [0, 0.25, 0.5, 0.75, 1]), [[0, 0.25, 0.5, 0.75, 1], [0, 1], [0, 0.5, 1], [0, 1]], X.rough ? ROUGH_EPS : EPS_FORM / 2);
    log.anpassung = Math.max(log.anpassung, fit.maxDev);
    const cap = (m, u) => F.ruledFace(oc.TopoDS.Edge(F.isoEdgeU(fit.surfaces[2][m], u).Reversed()), F.isoEdgeU(fit.surfaces[0][m], u));
    solids.push(F.solidOf([...fit.surfaces.flat().map(F.faceOfSurface), cap(0, 0), cap(secs.length - 1, 1)]));
  }
  log.querOben = G.cross.map(c => +c.yTop.toFixed(3));
  // ── Zylinder: entlang N von bottom bis top; die Rippen laufen durch (das Netz endet sie in der Zylinderwand – vereint gleich), die Bohrung
  // zieht der Aufrufer nach dem Vereinen ab (bores) ──
  const bores = [];
  const along = (b, d) => new oc.gp_Ax2(new oc.gp_Pnt(b.P[0] + d * b.N[0], b.yc, b.P[1] + d * b.N[1]), new oc.gp_Dir(b.N[0], 0, b.N[1]));
  for (const b of G.bosses) {
    solids.push(new oc.BRepPrimAPI_MakeCylinder(along(b, b.bottom), b.R, b.top - b.bottom).Shape());
    if (b.r > 0) bores.push(new oc.BRepPrimAPI_MakeCylinder(along(b, b.bore), b.r, b.top + 1 - b.bore).Shape());
  }
  log.zylinder = G.bosses.length;
  // Bohrungen als Maße (beide Seiten): Punkt O auf der Achse, Richtung A, Radius, von–bis entlang A
  const holes = G.bosses.filter(b => b.r > 0).flatMap(b => [1, -1].map(m => ({ O: [m * b.P[0], b.yc, b.P[1]], A: [m * b.N[0], 0, b.N[1]], r: b.r, from: b.bore, to: b.top + 1 })));
  // Längsrippen zuletzt (der Aufrufer vereint der Reihe nach): Längs- und Querrippe sind gleich hoch, ihre Außenflächen liegen an der Kreuzung
  // aufeinander, je für sich auf EPS_FORM angenähert – OpenCascade fand dort keinen Schnitt und verlor Stücke. Steht an der Kreuzung ein
  // Zylinder, ist die Fläche der Querrippe in ihm verschwunden, bevor die Längsrippe dazukommt (2026-12-26)
  solids.push(...longs);
  return { solids, bores, holes, log };
}
