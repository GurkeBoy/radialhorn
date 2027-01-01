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
 *   entlang N (am Mund bündig mit der Stirn der Seitenwand). Am Throat endet sie ohne Flansch in der Throat-Ebene z = 0 (Entscheidung des Nutzers
 *   2026-12-27, wie die Deckelrippen): entlang N stand sie außen bis 3,7 mm davor. Sie läuft vor die Ebene weiter und wird dort abgeschnitten (L.front).
 *   Am runden Throat steht das Band teils auf der Rundung: es rückt mit der Wand in seiner Mitte zurück (L.back), innen und außen gleich viel;
 *   die Zeilen stehen dort senkrecht auf der Wand in dieser Höhe (L.base), nicht auf der ebenen Seite darunter.
 * - Querrippe: senkrechte Platte quer zur Wand (Ebene aus N und der Senkrechten) an der Stelle τc, Dicke t entlang T. Profil in der Ebene:
 *   von e in der Wand bis Hs außen, Höhe ±yTop, die äußere Ecke oben und unten als Kreisbogen mit Ro = min(Eckradius, Hs) um
 *   (Hs − Ro, ±(Y − Ro)) (wie das Netz bei scharfer Kante: dort ist der Rückzug der Wand re = 0). Profil exakt (Strecken, Kreisbögen),
 *   als Prisma entlang T. yTop = min(Y, Deckel über dem ganzen Fuß der Rippe) − END_GAP: der Deckel steigt quer zur Rippe, an der tieferen
 *   Seite liegt er unter Y. Das Netz sucht diese Grenze per Halbieren am Außenkörper (auf 2·Wand innerhalb der Wand); hier aus der Formel,
 *   über dem Fuß (Eckpunkte ±t/2, Tiefe 0 und e – die Höhe wächst mit dem Abstand vom Fokus, das Minimum liegt an einer Ecke).
 * - Zylinder an Kreuzungen: Achse entlang N auf Höhe f·Y, von der Wand − e bis h (auf der Rundung am runden Throat zählt h von der Wand in der Mitte); die Rippen laufen durch, die Bohrung wird nach dem
 *   Vereinen abgezogen – derselbe Körper wie das Netz, das die Rippen in der Zylinderwand enden lässt (abgedeckt, solange h ≥ Hs).
 * - Rampen an den freien Enden (wie das Netz: Länge entlang der Rippe, zu lang für das Stück → gekürzt, Höhe Hs · rampShape): Längsrippen
 *   in eigenen Abschnitten mit dem Parameter der Rampenkurve (rampCurve: Ellipse und Bogen über den Winkel, das Ende steht senkrecht),
 *   Querrippen mit angenäherter Außenkante im Profil. Wo die Rampe die Wand erreicht, endet die Rippe mit einer Stirn von −e bis zur Wand.
 * - Verbinden mit den Deckelrippen: die Deckelrippe läuft als Ring über die Kante und ersetzt die Querrippe (wandrippen-rundung.js, ring).
 * - Faltung über hohler Wand (ρ < Hs, Standardhorn am Ende der Traktrix): die Rippe ist die Vereinigung ihrer Zeilen, außen mit einer
 *   Kante am Selbstschnitt X der Parallele (Entscheidung des Nutzers 2026-12-17); dazwischen laufen die Zeilen als Fächer nach X, ein Körper.
 *   Höhe bis zur Teilung der Wand dort konstant, dahinter wieder f·Y (L.yc): der Fächer ist ein Prisma über seinem Grundriss (2026-12-20),
 *   die Rippe schwenkt hinter der Teilung weich auf f·Y, ohne Knick (settle, 2026-12-28).
 *   An einer Innenkante der Außenwand (dicke Wand, wallFold) springt die Normale: dort immer gefaltet (F.edge, 2026-12-31).
 * Nicht abgedeckt (flankRibsCovered): Kopf- und Kehlradien, Zylinder niedriger als die Rippen; Rampe, Zylinder oder Rippenende über einer
 * Faltung bzw. ihrem Angleichbereich.
 * Koordinaten der App (x Breite, h Höhe, z Achse; OpenCascade X = x, Y = h, Z = z).
 */
import { hasRounding } from "../horn-math.js";
import { cumulative, cylinderFoot, rampShape } from "../plate-body.js";
import { MIN_HEIGHT } from "../wall-ribs.js";
import { EPS_FORM } from "./formen.js";
import { shellPlan } from "./morph.js";
import { createSurfaces } from "./flaeche.js";
import { topRuns } from "./oberseiten.js";
import { ROUGH_EPS } from "./wandrippen-rampen.js";

/** Freie Enden der Querrippen so weit unter dem Deckel [mm] (wie flank-ribs.js: END_GAP). */
export const END_GAP = 0.3;
const EMBED_MAX = 3, EMBED_FRACTION = 0.4;   // wie wall-ribs.js
// Längsrippen stecken tiefer in der Wand als alle Querrippen (die höchstens e tief). Gleich tief lagen beide Unterseiten an der Kreuzung aufeinander,
// je für sich angenähert: auf gekrümmter Wand fand OpenCascade den Schnitt je nach Lage nicht und verlor Stücke (2026-12-26). Höchstens 0,6 der Wand
const LONG_EMBED = 1.5;
// Enden sie an der Seitenfläche einer angeglichenen Querrippe, muss die Stirn ganz in dieser Fläche liegen (rippennetz.js): dann reichen sie nur so weit
// wie dieser Teil der Einbettung der Querrippe, also flacher als alle Querrippen
const SEWN_EMBED = 0.7;
// Rampe der Längsrippe auf der Rundung: so weit hinter ihrem Anfang kommt sie aus der Wand [mm]
const FOOT_GAP = 0.3;
// Faltung nur an der Innenkante der Außenwand: sie beginnt so knapp davor (Stelle τ), damit die Richtung dort noch die von links ist
const EDGE = 1e-9;

const bisect = (f, lo, hi, n = 100) => { const s = f(lo) < 0; for (let i = 0; i < n; i++) { const m = (lo + hi) / 2; (f(m) < 0) === s ? (lo = m) : (hi = m); } return (lo + hi) / 2; };

/**
 * Weicher Übergang einer Längsrippe von der Waagerechten auf ihre Bahn Y ab der Stelle a (Länge W in τ): Höhe Y(τ) + Rest. Bei a ist sie y0 und
 * steigt noch nicht, bei a + W trifft sie Y; an beiden Enden ohne Sprung in Steigung und Krümmung des Rests (Hermite 5. Grades). Setzte die
 * Steigung sofort ein, knickten die Seiten der Rippe dort um 2,6° (2026-12-28, Anlass: in NX ließ sich eine Fußkante 2 mm neben einer
 * Querrippe nicht verrunden).
 */
const settle = (Y, a, W, y0) => {
  const rest = y0 - Y(a), h = 1e-6, m = (Y(a + h) - Y(a)) / h;   // nur nach rechts: bei a kann die Teilung der Wand liegen
  return tau => {
    const u = Math.min(1, Math.max(0, (tau - a) / W)), v = 1 - u;
    return Y(tau) + rest * v * v * v * (v * (6 * v - 15) + 10) - m * W * u * v * v * v * (1 + 3 * u);
  };
};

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
  const ending = through.filter(x => x.cut), deepest = ending.length ? SEWN_EMBED * Math.min(...ending.map(x => x.end?.depth ?? e)) : LONG_EMBED * e;
  const frame = tau => {
    // Richtung der Parallele = Richtung der Innenwand, aus der Ableitung der Formel (bis 2026-12-17 zentrale Differenz mit 1e-6: das
    // Rauschen der Wandformel um 1e-9 gab in N bis 2,5e-5 rad, die Außenfläche bei Hs = 10 lag bis 2,6e-4 mm daneben)
    const P = sp.offAt(tau), T = sp.tanAt(sp.footOf(tau));
    return { P, T, N: [T[1], -T[0]] };
  };
  // Stelle der Außenwand → Höhenkoordinate über ihrem Fußpunkt auf der Innenwand (footOf: an einer Innenkante der Außenwand springt er)
  const wAt = tau => sp.wDeck(...sp.wallAt(sp.footOf(tau))), Y = tau => sp.hOut(wAt(tau));
  // Stelle, an der wAt den Wert wv erreicht; fällt sie in den Sprung, ist es die Stückgrenze selbst
  const reach = wv => { const g = tau => wAt(tau) - wv; if (!(g(0) < 0 && g(sp.K) > 0)) return null; const x = bisect(g, 0, sp.K), k = Math.round(x); return sp.fold && Math.abs(x - k) < 1e-9 ? k : x; };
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
    ...sp.w.knicke.map(reach).filter(x => x !== null)];
  const cutsIn = (a, b) => [...new Set(knicks.filter(x => x > a + 1e-9 && x < b - 1e-9))].sort((x, y) => x - y);

  const long = !fl.long ? [] : fl.long.fractions.map(f => {
    const a = tauAtS(fl.long.from), b = tauAtS(fl.long.to);
    // tau0: ab dem Rand der Kontur auch vor der Throat-Ebene (τ = 0: Innenwand in der Ebene, die Wand außen schon ganz davor)
    const tau0 = a === sp.tauQ0 ? 0 : a;
    return { f, a, b, tau0, cuts: cutsIn(tau0, b) };
  });
  // Runder Throat: über der ebenen Seite weicht die Wand in der Rundung zurück. Die Rippe folgt ihr (Entscheidung des Nutzers 2026-12-27, wie die
  // Ansicht): jede Zeile bleibt waagerecht, ihre Höhe zählt von der Wand in ihrer Mitte
  const mo = hasRounding(d.morph) ? sp.mo : null;
  // Krümmungsradius der Außenwand (hohl)
  const rho = (tau, k) => { const c = sp.curvAt(sp.footOf(tau), k); return c > 0 ? 1 / c - d.wall : Infinity; };
  const perMm = tau => 1e-3 / Math.hypot(...[0, 1].map(k => frame(tau + 1e-3).P[k] - frame(tau).P[k]));
  // Beginn der ausgerundeten Kehle des Deckels (kehle.js) auf der Wand: ab dort steigt die Höhe, ohne Knick und ohne Teilung der Wand
  const rise = sp.crease ? reach(sp.crease.wq) : null;
  for (const L of long) {
    // Ende der Traktrix ohne Faltung (dünne Wand): die Höhe knickt kurz vor der Seitenwand (Deckel und Seite sind je für sich parallel versetzt), die
    // Rippe hatte dazwischen einen Streifen von 0,1 bis 0,3 mm (2026-12-27). Davor ist die Höhe konstant; die Rippe behält sie bis zur Teilung der
    // Wand und schwenkt dahinter über sechs Rippendicken weich auf ihre Bahn (settle), ohne Krümmungssprung am Ende, also ohne weitere Teilung
    L.level = Y;
    for (let k = 1; k < sp.K; k++) {
      if (sp.fold && k === sp.K - 1) continue;   // Innenkante der Außenwand: dort immer gefaltet (unten), die Höhe regelt die Faltung
      const y = [...L.cuts, ...(rise !== null ? [rise] : [])].find(x => x > k - 1 && x < k && Math.abs(Y(x) - Y((k - 1 + x) / 2)) < 1e-9);
      if (y === undefined || k > L.b - 1e-9 || Math.min(rho(k - 1e-9), rho(k + 1e-9)) < Hs + retreat(mo, frame, k, Math.abs(L.f) * Y(k))) continue;
      const Y0 = Y(y), W = Math.min(6 * t * perMm(k), L.b - k), up = settle(Y, k, W, Y0);
      L.level = tau => {
        if (tau <= y || tau >= k + W) return Y(tau);
        return tau <= k ? Y0 : up(tau);
      };
      L.cuts = L.cuts.filter(x => x !== y);
      L.seam = k;
      break;   // höchstens ein Ende der Traktrix
    }
    L.back = tau => retreat(mo, frame, tau, Math.abs(L.f) * L.level(tau));
    L.wall = tau => onWall(mo, frame, tau, Math.abs(L.f) * L.level(tau));
    // Zeile an der Stelle τ: Fuß auf der Linie τ der Wand in der Höhe der Rippe, Richtung senkrecht zur Wand dort. Mit der Normalen der ebenen Seite knickte
    // die Außenseite am Ende der Traktrix um 1° (deren Krümmung springt, der Rücksprung läuft aber schräg weiter; Wand 10 mm, vier Rippen, 2026-12-29).
    // Der Fuß liegt auf derselben Linie wie die Teilung der Wand: gesucht auf der Normalen von τ, sprang die Krümmung knapp daneben.
    // Über einer Faltung bleibt es bei der Normalen der ebenen Seite: dort treffen sich die Zeilen in einer Kante
    let at = null, by = null, was = null;   // alle Punkte einer Zeile fragen dieselbe Stelle ab (by: L.wall wird unten noch verschoben)
    L.base = tau => {
      const { P, N, T } = frame(tau);
      if (L.folds?.length) { const b = L.back(tau); return { P: [P[0] + b * N[0], P[1] + b * N[1]], N }; }
      if (tau !== at || by !== L.wall) { const w = L.wall(tau), k = 1 / Math.hypot(1, w.slant), mix = (a, b) => [a * N[0] + b * T[0], a * N[1] + b * T[1]]; was = w === FLAT ? { P, N } : { P: mix(w.n, w.t).map((v, i) => P[i] + v), N: mix(k, k * w.slant) }; at = tau; by = L.wall; }
      return was;
    };
    // wo die Mitte die Rundung verlässt, springt die Krümmung der Außenseite: Flächengrenze
    L.onset = [];
    if (!mo || !(L.tau0 < mo.tauL)) continue;
    const n = 400, on = tau => L.back(tau) < 0 ? -1 : 1, xs = Array.from({ length: n + 1 }, (_, i) => L.tau0 + (Math.min(L.b, mo.tauL) - L.tau0) * i / n);
    for (let i = 0; i < n; i++) if (on(xs[i]) !== on(xs[i + 1])) L.onset.push(bisect(on, xs[i], xs[i + 1]));
  }
  // Band unter dem Deckel (das Netz klemmt yc auf ±(Y − t/2 − END_GAP); hier nicht nachgebaut: liegt es dort, ist der Fall nicht abgedeckt)
  for (const L of long) for (let i = 0; i <= 200; i++) {
    const tau = L.a + (L.b - L.a) * i / 200, Yv = Y(tau);
    if (Math.abs(L.f) * Yv + t / 2 > Yv - END_GAP) throw new Error(`Seitenrippen: Längsrippe f ${L.f} reicht bei τ ${tau.toFixed(3)} an den Deckel (nicht abgedeckt)`);
  }
  const cross = fl.cross.map(c => {
    const tau = tauAtS(c.s), { P, N, T } = frame(tau), Yc = Y(tau);
    const foot = [];
    for (const a of [-t / 2, t / 2]) for (const dd of [0, -e]) foot.push(sp.hOut(sp.wDeck(P[0] + a * T[0] + dd * N[0], P[1] + a * T[1] + dd * N[1])));
    const yTop = Math.min(Yc, ...foot) - END_GAP, Ro = Math.min(fl.corner ?? 0, Hs);
    return { id: c.id, z: c.z, tau, P, N, T, Y: Yc, yTop, Ro, cy: Yc - Ro, ring: !!c.ring };
  });
  // Zylinder an Kreuzungen (wie flank-ribs.js): Achse entlang N durch die Kreuzung auf Höhe yc = f·Y; entfällt, wenn er über den Deckel
  // reichte; vom geneigten Boden in der Wand bis h außen; Bohrung von außen bis h − Tiefe, höchstens
  // bis zur Wand, flacher als 0,3 mm: keine
  const bosses = [];
  for (const b of fl.bosses ?? []) {
    const c = cross.find(x => x.id === b.cross), L = long[b.long], R = b.d / 2;
    if (!c || !L) throw new Error(`Seitenrippen: Zylinder ${b.id} ohne Rippe`);
    const yc = L.f * Y(c.tau);
    if (Math.abs(yc) + R > c.Y - END_GAP) continue;
    // Wand unter dem Punkt (a entlang T, y Höhe): Abstand von P entlang der Achse
    const wall = (a, y) => { const tau = tauOf([c.P[0] + a * c.T[0], c.P[1] + a * c.T[1]]), Q = frame(tau), b = retreat(mo, frame, tau, Math.abs(y)); return (Q.P[0] + b * Q.N[0] - c.P[0]) * c.N[0] + (Q.P[1] + b * Q.N[1] - c.P[1]) * c.N[1]; };
    // Auf der Rundung am runden Throat weicht die Wand zurück: Höhe und Bohrung zählen wie im Netz von der Wand in der Mitte, die Bohrung endet
    // über der höchsten Stelle unter ihr. Der Boden ist geneigt wie die Wand (cylinderFoot). Reicht die Wand dafür nicht oder steht sie am Rand
    // höher als der Zylinder, entfällt er
    const ring = rad => Array.from({ length: 32 }, (_, i) => wall(rad * Math.cos(Math.PI * i / 16), yc + rad * Math.sin(Math.PI * i / 16)));
    const r = b.bore / 2, base = wall(0, yc), rim = ring(R), foot = cylinderFoot(base, rim, R, e, d.wall);
    if (!foot || base + b.h < Math.max(base, ...rim) + MIN_HEIGHT) continue;
    const floor = r > 0 ? Math.max(base, ...ring(r)) : base;
    const top = base + b.h;
    let bore = r > 0 ? Math.max(top - b.depth, floor) : top;
    if (top - bore < 0.3) bore = top;
    // Rippenstirn im Zylinder wie flank-ribs.js: cutRadius (ohne Kehle) – nur für die Stücke der Rampen
    const rc = Math.min(b.bore > 0 ? b.bore / 2 + 0.35 * (R - b.bore / 2) : 0.5 * R, Math.sqrt(Math.max(0, R * R - t * t / 4)) - 0.05);
    bosses.push({ id: b.id, P: c.P, N: c.N, T: c.T, yc, R, r: bore < top ? r : 0, bottom: foot.low, lean: [foot.u, foot.v], top, bore, long: b.long, cross: b.cross, tau: c.tau, rc, over: r > 0 ? floor + Hs : 0 });
  }
  // Bohrung nach außen offen: 1 mm über alles hinaus, was über ihr steht – der eigene Deckel, die Rippe auf der ansteigenden Wand und Nachbarn,
  // die dichter als R + r stehen (auf der Rundung sind sie höher: ihr Material blieb als Dach über der Bohrung, 2026-12-27)
  for (const b of bosses) {
    const tops = bosses.map(o => {
      const V = [o.P[0] + o.top * o.N[0] - b.P[0], o.yc - b.yc, o.P[1] + o.top * o.N[1] - b.P[1]], s = V[0] * b.N[0] + V[2] * b.N[1], cos = o.N[0] * b.N[0] + o.N[1] * b.N[1];
      return Math.hypot(V[0] * b.T[0] + V[2] * b.T[1], V[1]) < o.R + b.r ? s + o.R * Math.sqrt(Math.max(0, 1 - cos * cos)) : -Infinity;
    });
    b.open = Math.max(b.over, ...tops) + 1;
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
    // Läuft die Rampe auf der Rundung aus, steht die Wand unter ihr quer zur Rippe schräg und gekrümmt. Ihr Fuß folgt dort der Wand (foot: Versatz
    // der Oberseite je Querlage dy), am Throat deren Rand in der Ebene; mit der Höhe dreht sie sich in die Zeile entlang N. Sie beginnt etwas
    // unter der Wand und läuft durch sie hindurch, über die ganze Breite FOOT_GAP hinter dem Anfang. Genau auf der Wand lägen zwei für sich
    // angenäherte Kurven aufeinander: das Vereinen gab Kanten von 0,001 mm oder verlor das Horn (gemessen 2026-12-27; auf der ebenen Seite ist
    // der Rand eine Strecke). Vorher war die ganze Rampe abgesenkt: bei fünf Rippen kam sie in der Mitte erst 1,7 mm hinter dem Throat heraus
    const foot = (sEnd, dir, Lr, atThroat) => {
      if (!mo || !(Lr > 0) || rampShape(rr.shape, 0, Lr, Hs) > 1e-9) return null;
      // ein Kreisbogen länger als die Rippe hoch ist, erreicht die Wand erst hinter dem Anfang (x > 0)
      const c = rampCurve(rr.shape, Lr, Hs), x0 = c.x(c.u0), u = c.u0 + (c.u1 - c.u0) * 1e-4, deep = FOOT_GAP * Math.min(1, (c.h(u) - c.h(c.u0)) / (c.x(u) - x0));
      const plane = atThroat && x0 === 0, tau = tauAtArc(sEnd + dir * x0), { P, N } = frame(tau), yc = Math.abs(L.f) * Y(tau), sg = L.f < 0 ? -1 : 1;
      if (!(retreat(mo, frame, tau, yc + t / 2) < 0)) return null;
      return dy => {
        const y = yc + sg * dy, C = L.base(tau).P, along = () => { const b = retreat(mo, frame, tau, y); return [P[0] + b * N[0], P[1] + b * N[1]]; };
        const Q = plane ? throatEdge(mo, y) : L.folds.length ? along() : seamAt(mo, frame, tau, y);
        return [Q[0] - C[0] - deep * N[0], Q[1] - C[1] - deep * N[1]];
      };
    };
    L.ramp = { ...rr, sa, sb, foot: [foot(sa, 1, rr.start, zShell === 0 && L.a === sp.tauQ0), foot(sb, -1, rr.end, false)] };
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
  // Außenkante: ohne Rücksprung (flache Seite) und je Längsrippe
  const O = tau => { const { P, N } = frame(tau); return [P[0] + Hs * N[0], P[1] + Hs * N[1]]; };
  // Außenseite einer Längsrippe an der Stelle τ, Querlage dy (nur an einer Zugabe von Belang, raise)
  for (const L of long) {
    L.raises = [];
    L.raise = (tau, dy = 0) => { let sum = 0; for (const r of L.raises) { const k = r.part(frame(tau).P, tau); if (k > 0) sum += k * r.q(L.f < 0 ? -dy : dy); } return sum; };
    L.O = (tau, dy) => { const { P, N } = L.base(tau), h = Hs + L.raise(tau, dy); return [P[0] + h * N[0], P[1] + h * N[1]]; };
  }
  const acrossOf = (c, p) => (p[0] - c.P[0]) * c.T[0] + (p[1] - c.P[1]) * c.T[1];
  const real = through.filter(({ c }) => !bosses.some(b => b.cross === c.id));
  const beside = [...cross.filter(c => !c.ring && !real.some(x => x.c.id === c.id)), ...real.map(({ c, faces: [a, b] }) => {
    const N = a.N.map((v, k) => (v + b.N[k]) / 2), l = Math.hypot(...N), sg = (N[1] * c.T[0] - N[0] * c.T[1]) > 0 ? 1 : -1;
    return { id: c.id, P: a.P.map((v, k) => (v + b.P[k]) / 2), T: [sg * N[1] / l, -sg * N[0] / l] };
  })];
  // Teilung, an der eine Längsrippe die Rundung verlässt (onset): knapp neben der Seitenfläche einer Querrippe oder dem Rand ihres Zylinders bliebe ein
  // schmaler Streifen (0,002 mm, gemessen 2026-12-27). Sie rückt an die nähere Grenze des Bands [h − t/2, h + t/2], der Rücksprung davor mit – nach
  // sechs Rippendicken wieder an seiner Stelle; er beginnt quadratisch, die Rippe verschiebt sich nur um Hundertstel
  for (const L of long) L.onset = (L.onset ?? []).map(o => {
    for (const c of beside) {
      const h = bosses.find(b => b.cross === c.id)?.R ?? t / 2, at = tau => acrossOf(c, L.O(tau)), v = Math.abs(at(o)), sg = at(o) < 0 ? -1 : 1;
      if (v <= h - t / 2 || v >= h + t / 2 || Math.hypot(...[0, 1].map(k => frame(o).P[k] - c.P[k])) > 4 * Hs) continue;
      const rawBack = L.back, rawWall = L.wall, goal = sg * (v < h ? h - t / 2 : h + t / 2), mm = perMm(o);
      // ab der neuen Teilung steht die Rippe ohne Rücksprung: ihre Außenkante trifft dort die Grenze
      const to = bisect(tau => { const { P, N } = frame(tau); return acrossOf(c, [P[0] + Hs * N[0], P[1] + Hs * N[1]]) - goal; }, o - 2 * t * mm, o + 2 * t * mm), side = rawBack(o - 1e-3) < 0 ? -1 : 1, W = 6 * t * mm;
      const moved = (raw, flat) => tau => {
        const x = (tau - to) * side;
        if (x >= W) return raw(tau);
        if (x <= 0) return flat;
        const u = 1 - x / W;
        return raw(tau + (o - to) * u * u * u * (u * (6 * u - 15) + 10));
      };
      L.back = moved(rawBack, 0); L.wall = moved(rawWall, FLAT);
      return to;
    }
    return o;
  });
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
      // an einer Innenkante der Außenwand (wallFold) springt ihre Richtung: dort ist jede Rippe gefaltet, auch wo der Bogen davor weit genug ist
      const edge = !!sp.fold && p1 === sp.K - 1 && p1 < L.b;
      if (edge && start === null) start = p1 - EDGE;
      if (start !== null) L.folds.push({ tc: start, te: p1, edge });
    }
    // Rücksprung auf der Rundung: über der Faltung konstant (back), sonst zöge er die Schleife auseinander (bis 0,03 mm lang, gemessen 2026-12-27) –
    // sie liefe in sich zurück, ohne sich zu schneiden. Mit kleinerer Außenhöhe beginnt die Faltung später oder entfällt
    const rawBack = L.back;
    L.folds = L.folds.map(F => {
      const back = rawBack((F.tc + F.te) / 2), g = tau => rho(tau) - Hs - back;
      if (back === 0) return { ...F, back };
      const n = 400, xs = Array.from({ length: n + 1 }, (_, i) => F.tc + (F.te - F.tc) * Math.min(1 - 1e-12, i / n)), i0 = xs.findIndex(x => g(x) < 0), i1 = xs.findLastIndex(x => g(x) < 0);
      if (F.edge) return { ...F, tc: i0 < 0 ? F.te - EDGE : i0 ? bisect(g, xs[i0 - 1], xs[i0]) : F.tc, back };
      return i0 < 0 ? null : { tc: i0 ? bisect(g, xs[i0 - 1], xs[i0]) : F.tc, te: i1 < n ? bisect(g, xs[i1], xs[i1 + 1]) : F.te, back };
    }).filter(Boolean);
    for (const F of L.folds) {
      const O = tau => { const { P, N } = frame(tau), h = Hs + F.back; return [P[0] + h * N[0], P[1] + h * N[1]]; };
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
      // Höhe über der Faltung: von a1 bis zur Linie ℓ konstant Yx = Y(a1), Ober- und Unterseite sind dort je eine ebene Fläche (im Fächer liefen
      // sie sonst in X zusammen, das Vereinen verlor die Rippe oder das ganze Horn, 2026-12-20). ℓ läuft im Grundriss von X durch die Teilung der
      // Wand (te) bis zur Einbettung; hinter ihr schwenkt die Rippe bis b0 weich auf f·Y (settle). Vor dem Ende der Traktrix ist Y
      // konstant, dahinter steigt es. Bis 2026-12-27 blieb sie auch hinter X eine Rippendicke
      // waagerecht und holte den Rest auf der nächsten auf: Versatz bis 0,27 mm, Knick 7,3° und zurück auf 3,5° (gemessen am Horn des Nutzers)
      const w = Math.min(t2 - t1, t1 - L.a, L.b - t2);
      if (F.ramp && (t1 - w < F.ramp[0] || t2 + w > F.ramp[1])) throw new Error("Seitenrippen: Rampe über einer Faltung (nicht abgedeckt)");
      const at0 = L.folds.indexOf(F), prevF = L.folds[at0 - 1], nextF = L.folds[at0 + 1], [r0, r1] = F.ramp ?? [L.a, L.b];
      // Stelle im Abstand dist entlang der Außenkante; reicht der Platz nicht (Ende, Rampe, nächste Faltung): die halbe Strecke
      const away = (from, lim, dist) => {
        const n = 4000; let q = O(from), len = 0;
        for (let i = 1; i <= n; i++) { const tau = from + (lim - from) * i / n, p = O(tau); len += Math.hypot(p[0] - q[0], p[1] - q[1]); q = p; if (len >= dist) return tau; }
        return (from + lim) / 2;
      };
      // Knapp neben einer Querrippe bzw. ihrem Zylinder (halbe Breite h, bis eine halbe Dicke daneben) bliebe zwischen Seitenfläche und Teilung ein
      // schmaler Streifen: die Teilung weiter von X weg, bis in die Mitte der Querrippe oder eine Dicke neben die Seitenfläche
      // (durchgehende an ihrer wirklichen Lage: through; mit Zylinder zählt dessen Rand, und der steht auf c.P)
      const clear = (from, lim, dist) => {
        const dir = Math.sign(lim - from);
        let at = away(from, lim, dist);
        for (const c of beside) {
          const v = acrossOf(c, O(at)) * dir, h = bosses.find(b => b.cross === c.id)?.R ?? t / 2;
          if (Math.abs(v) <= h - t / 4 || Math.abs(v) >= h + t / 2 || Math.hypot(...[0, 1].map(k => frame(at).P[k] - c.P[k])) > 4 * Hs) continue;
          let x = at; const goal = v < 0 ? 0 : h + t;
          while ((lim - x) * dir > 0 && acrossOf(c, O(x)) * dir < goal) x += dir * 1e-4;
          if ((lim - x) * dir > 0) at = x;
        }
        return at;
      };
      // der Rücksprung auf der Rundung (back) gleicht sich davor zwischen a0 und a1 an, auf der ebenen Seite entfällt das (a0 = a1)
      const lim0 = prevF ? Math.max(r0, (prevF.te + F.tc) / 2) : r0, a1 = clear(t1, lim0, 2 * t), a0 = Math.abs(rawBack(a1) - F.back) > 1e-12 ? clear(a1, lim0, 2 * t) : a1;
      const b0 = clear(t2, nextF ? Math.min(r1, (F.te + nextF.tc) / 2) : r1, 6 * t);
      // low(dy): Ende von ℓ in der Einbettung, für Ober- und Unterseite je ihre Linie: auf der Rundung liegt die Teilung der Wand nicht senkrecht
      // übereinander (fünf Rippen: oben 0,04 mm daneben)
      const X = O(t1), Yx = Y(a1), low = dy => {
        const W = seamAt(mo, frame, F.te, Math.abs(L.f) * Yx + (L.f < 0 ? -dy : dy)), l = Math.hypot(W[0] - X[0], W[1] - X[1]);
        return [0, 1].map(k => W[k] + deepest * (W[k] - X[k]) / l);
      };
      delete F.ramp;
      // rest(τ): Anteil der Verschiebung des Fußes und des Rücksprungs hinter ℓ, von 1 bei t2 weich auf 0 bei b0
      const rest = tau => { const x = Math.min(1, Math.max(0, (b0 - tau) / (b0 - t2))); return x * x * (3 - 2 * x); };
      Object.assign(F, { t1, t2, a0, a1, b0, X, low, w, Yx, rest, up: settle(Y, t2, b0 - t2, Yx) });
    }
    L.folds.forEach((F, i) => { if (i && F.t1 - F.w < L.folds[i - 1].t2 + L.folds[i - 1].w) throw new Error("Seitenrippen: zwei Faltungen dicht hintereinander (nicht abgedeckt)"); });
    L.yc = tau => {
      for (const F of L.folds) {
        if (tau >= F.a1 && tau <= F.t2) return L.f * F.Yx;
        if (tau > F.t2 && tau < F.b0) return L.f * F.up(tau);
      }
      return L.f * L.level(tau);
    };
    if (L.folds.some(F => F.back < 0 || rawBack(F.a0) < 0)) L.back = tau => {
      for (const F of L.folds) {
        if (tau >= F.a1 && tau <= F.t2) return F.back;
        if (tau > F.a0 && tau < F.a1) return rawBack(tau) + (F.back - rawBack(F.a1)) * (tau - F.a0) / (F.a1 - F.a0);
        if (tau > F.t2 && tau < F.b0) return rawBack(tau) + (F.back - rawBack(F.t2)) * F.rest(tau);
      }
      return rawBack(tau);
    };
    // Teilung ohne Faltung: auf der Rundung liegt die der Wand schräg, die Zeile der Rippe liefe bis 0,13 mm daneben (Kanten ab 0,002 mm, 2026-12-27).
    // drift(τ, dy): Verschiebung ihres Fußes entlang T, damit sie die Teilung an der Wand trifft; klingt nach beiden Seiten aus
    if (L.seam) {
      const k = L.seam, { P, N, T } = frame(k), { P: C, N: n } = L.base(k), c = n[0] * N[0] + n[1] * N[1], q = n[0] * T[0] + n[1] * T[1], deep = deepest;
      const at = [-1, 1].map(m => {
        const W = seamAt(mo, frame, k, Math.abs(L.yc(k) + m * t / 2)), v = [W[0] - C[0], W[1] - C[1]], h = (v[0] * N[0] + v[1] * N[1]) / c;   // Höhe auf der Zeile, in der sie die Wand dort trifft
        return (v[0] * T[0] + v[1] * T[1] - h * q) * (Hs + deep) / (Hs - h);
      });
      L.drift = (tau, dy) => {
        const Q = frame(tau).P, u = 1 - Math.hypot(Q[0] - P[0], Q[1] - P[1]) / (6 * t);
        return u <= 0 ? 0 : (at[0] + (at[1] - at[0]) * (dy / t + 0.5)) * u * u * u * (u * (6 * u - 15) + 10);
      };
    }
    L.cuts = [...L.cuts, ...L.onset.filter(x => !L.folds.some(F => x > F.a1 && x < F.b0))].sort((x, y) => x - y);
  }
  // Punkt der Außenseite: Stelle τ, Höhe h über der Wand, Querlage dy; foot: Fuß der Rampe (L.ramp.foot)
  for (const L of long) L.topAt = (tau, h, dy, foot) => {
    const { P, N } = L.base(tau), D = foot?.(dy) ?? [0, 0], k = 1 - h / Hs, up = h + (1 - k) * L.raise(tau, dy);
    return [P[0] + up * N[0] + k * D[0], L.yc(tau) + dy, P[1] + up * N[1] + k * D[1]];
  };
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
   * Dasselbe für eine mit der Deckelrippe durchgehende Querrippe c (roundEnds): ohne „Verbinden“ steht sie bis 2,8 mm neben c.P und bis 16° schräg zu c.N, darum an
   * ihren eigenen Seitenflächen gerechnet. face(vq): Fuß P und Richtung N an der Seitenwand im Grundriss, Querlage vq.
   * @returns {{ top(vq), reach }}  top: Höhe entlang N; null: Längsrippe endet dort, hat eine Rampe oder einen Zylinder
   */
  const meetAt = (c, face) => {
    if (!long.length || bosses.some(b => b.cross === c.id)) return null;
    const taus = [];
    // Außenseite der Längsrippe auf der Geraden P + h · N, von from in Richtung dir gesucht; null: Schleife einer Faltung oder keine da
    const hit = ({ P, N }) => {
      const T = [N[1], -N[0]], sg = T[0] * c.T[0] + T[1] * c.T[1] > 0 ? 1 : -1, off = p => sg * ((p[0] - P[0]) * T[0] + (p[1] - P[1]) * T[1]), g = tau => off(O(tau));
      if (!long.every(L => g(L.a) < 0 && g(L.b) > 0)) return null;
      let from = c.tau, dir = g(from) < 0 ? 1 : -1;
      for (const F of long[0].folds) { const right = off(F.X) < 0; if (c.tau > F.t1 && c.tau < F.t2 || (right ? c.tau <= F.t1 : c.tau >= F.t2)) { from = right ? F.t2 : F.t1; dir = right ? 1 : -1; } }
      let tau; try { tau = root(g, from, dir); } catch { return null; }
      if (long.some(L => L.hOf(tau) < Hs - 1e-9)) return null;
      taus.push(tau);
      const p = O(tau); return (p[0] - P[0]) * N[0] + (p[1] - P[1]) * N[1];
    };
    const ends = [-t / 2, t / 2].map(q => { const h = hit(face(q)); return h === null ? null : h - Hs; });
    if (ends.includes(null)) return null;
    // ohne Faltung dazwischen genau die Außenseite der Längsrippe: nur so ist die Oberseite an der Kreuzung eine Fläche (oberseiten.js)
    if (!long[0].folds.some(F => F.b0 > Math.min(...taus) && F.a1 < Math.max(...taus))) {
      const known = new Map(), exact = q => { if (!known.has(q)) { const h = hit(face(q)); if (h === null) throw new Error("Seitenrippen: Außenseite der Längsrippe nicht gefunden"); known.set(q, h); } return known.get(q); };
      return { top: exact, reach: Math.max(...long.map(L => Math.abs(L.yc(c.tau)))) + t };
    }
    return { top: q => { const x = 2 * q / t; return Hs + x * ((ends[1] - ends[0]) + (ends[1] + ends[0]) * x) / 2; }, reach: Math.max(...long.map(L => Math.abs(L.yc(c.tau)))) + t };
  };
  for (const c of cross) {
    // die Längsrippen laufen ganz durch, ohne Rampe an der Kreuzung; sonst bleibt es bei gleicher Höhe über der Wand
    c.meets = long.length > 0 && !c.ring && !bosses.some(b => b.cross === c.id) && long.every(L => acrossOf(c, O(L.a)) < -t / 2 && acrossOf(c, O(L.b)) > t / 2);
    if (!c.meets) continue;
    // Außenkante einer Längsrippe an den Seitenflächen der Querrippe, Höhe über Hs
    const endsOf = ({ O, folds }, vs = [-t / 2, t / 2]) => vs.map(v => {
        const g = tau => acrossOf(c, O(tau)) - v;
        let from = c.tau, dir = g(from) < 0 ? 1 : -1;
        // liegt die Schleife einer Faltung dazwischen, hinter ihr beginnen
        for (const F of folds) { const right = acrossOf(c, F.X) < v; if (c.tau > F.t1 && c.tau < F.t2 || (right ? c.tau <= F.t1 : c.tau >= F.t2)) { from = right ? F.t2 : F.t1; dir = right ? 1 : -1; } }
        const tau = root(g, from, dir), p = O(tau);
        if (long.some(L => L.hOf(tau) < Hs - 1e-9)) c.meets = false;
        return (p[0] - c.P[0]) * c.N[0] + (p[1] - c.P[1]) * c.N[1] - Hs;
      });
    // Parabel durch die Höhen an den Seitenflächen und in der Mitte (Hs + back)
    const topOf = ([e0, e1], back) => q => { const x = 2 * q / t; return Hs + back + x * ((e1 - e0) + (e1 + e0 - 2 * back) * x) / 2; };
    let ends;
    try { ends = endsOf({ O, folds: long.reduce((a, L) => Math.abs(L.f) < Math.abs(a.f) ? L : a).folds }); } catch { c.meets = false; }   // Querrippe am Ende der Wand
    if (!c.meets) continue;
    c.top = topOf(ends, 0);
    // Höhenbereiche [lo, hi] über der Mitte, in denen die Querrippe die Außenseite top bekommt: t/2 über das Band der Längsrippe hinaus (es steigt über
    // die Dicke der Querrippe). Längsrippen auf der ebenen Seite haben dieselbe Außenseite: ein Bereich ab der Mitte; auf der Rundung jede ihre eigene
    c.levels = [];
    for (const L of long.filter(L => L.f >= 0).sort((x, y) => x.f - y.f)) {
      const y = L.yc(c.tau), e = mo ? endsOf(L) : ends, on = e.some((x, i) => Math.abs(x - ends[i]) > 1e-9);
      if (!on) c.levels = [{ lo: 0, hi: y + t, top: c.top }]; else c.levels.push({ lo: y - t, hi: y + t, top: topOf(e, L.folds.length ? L.back(c.tau) : endsOf(L, [0])[0]) });
    }
    c.reach = c.levels.at(-1).hi;
    // neben der Rundung (gerades Profil): Mittelstück voller Höhe zwischen Rampen und Eckbögen; ohne Platz zum Ausblenden bleibt es gerade
    const top = Math.min(c.yTop, c.Ro > 0 ? c.cy : Infinity);
    c.mid = [Math.max(-top, -c.yTop + (c.ramp?.start ?? 0)), Math.min(top, c.yTop - (c.ramp?.end ?? 0))];
    c.fade = fadeOut(c, Math.min(-c.mid[0], c.mid[1]), t);
  }
  // Ende in der Throat-Ebene (ohne Flansch): ragt die Außenseite davor, wird die Rippe dort abgeschnitten. Davor läuft sie in voller Höhe weiter; eine Rampe,
  // die steil beginnt und deren Außenkante deshalb zuerst vor der Ebene liegt, beginnt an ihrer vordersten Stelle (u: Parameter) mit einer Zeile ganz
  // vor der Ebene – was so dazukommt, liegt auch davor
  for (const L of long) {
    L.front = null;
    if (zShell > 0) continue;
    const zAt = (tau, h) => { const { P, N } = L.base(tau); return P[1] + h * N[1]; };
    if (!(L.ramp?.start > 0)) { if (zAt(L.a, Hs) < 0) L.front = { tau: L.a, h: Hs, ahead: L.tau0 < L.a }; continue; }
    const cs = rampCurve(L.ramp.shape, L.ramp.start, Hs), n = 2000, rows = Array.from({ length: n + 1 }, (_, i) => { const u = cs.u0 + (cs.u1 - cs.u0) * i / n, tau = tauAtArc(L.ramp.sa + cs.x(u)); return { u, tau, z: zAt(tau, cs.h(u)) }; });
    const low = rows.reduce((p, q) => q.z < p.z ? q : p);
    // vorn am Fuß der Rampe (Höhe 0, in der Ebene): nichts davor; vorn erst am Ende der Rampe: sie liegt ganz davor, die Rippe endet stumpf (full)
    if (low.z < 0 && !(low === rows[0] && cs.h(cs.u0) <= 0)) L.front = { ...low, ahead: L.tau0 < L.a && rows[1].z < 0, full: low === rows[n] };
  }
  /**
   * Zugabe in der Höhe: an der gekippten durchgehenden Querrippe c passt sich die Längsrippe an, nicht umgekehrt (Entscheidung des Nutzers 2026-12-29:
   * die Querrippe hält ihre Bauhöhe; vorher tauchte sie um 0,5 mm ab und stand daneben 1,3 mm über). q(dy): Höhe über Hs je Querlage, eine Dicke weit
   * neben der Kreuzung (Stelle τ) voll, dann über höchstens sechs Rippendicken weich auf 0, vor Rampe, Faltung und Nachbarn. Gilt für die
   * Längsrippen ±f. Ohne Platz (oder über einer Faltung): null, dann passt sich die Querrippe an.
   */
  const raiseAt = (c, f, tau, q) => {
    const L = long.find(l => Math.abs(l.f - f) < 1e-9), C = frame(tau).P, far = x => { const { P } = frame(x); return Math.hypot(P[0] - C[0], P[1] - C[1]); };
    if (L.folds.some(F => tau > F.t1 && tau < F.t2)) return null;   // die Außenkante X der Faltung bleibt, wo sie ist
    const ends = [L.ramp?.start > 0 ? tauAtArc(L.ramp.sa + L.ramp.start) : L.a, L.ramp?.end > 0 ? tauAtArc(L.ramp.sb - L.ramp.end) : L.b], ramp = [L.ramp?.start > 0, L.ramp?.end > 0];
    if (ends[0] >= tau || ends[1] <= tau) return null;
    const stops = [...L.folds.flatMap(F => [[F.t1, 0], [F.t2, 0]]), ...cross.filter(o => o.id !== c.id).map(o => [o.tau, 1.5 * t]), ...bosses.filter(b => b.cross !== c.id && Math.abs(Math.abs(long[b.long].f) - f) < 1e-9).map(b => [b.tau, b.R + t])];
    // ein stumpfes Ende darf etwas höher stehen: dort läuft sie über mindestens drei Dicken aus, auch wenn der Platz nicht reicht (Wand 20, z 30)
    const W = [0, 1].map(i => Math.min(Math.max(ramp[i] ? 0 : 3 * t, Math.min(6 * t, far(ends[i]) - t)), ...stops.filter(([x]) => (x > tau) === (i === 1)).map(([x, gap]) => far(x) - gap - t)));
    if (Math.min(...W) < 2 * t) return null;
    // Abstand zur Kreuzung im Grundriss statt τ: dessen Maßstab springt an den Stückgrenzen der Wand
    const part = (P, x) => { const u = 1 - Math.max(0, Math.hypot(P[0] - C[0], P[1] - C[1]) - t) / W[x < tau ? 0 : 1]; return u <= 0 ? 0 : u ** 4 * (35 - 84 * u + 70 * u * u - 20 * u ** 3); };
    return { cross: c.id, f, q, part };
  };
  // nicht dort, wo an der Kreuzung ein Zylinder steht: er deckt sie ab, und die Rippe soll nicht über seine Oberseite steigen
  const raise = r => long.forEach((L, i) => { if (Math.abs(Math.abs(L.f) - r.f) < 1e-9 && !bosses.some(b => b.cross === r.cross && b.long === i)) L.raises.push(r); });
  for (const x of through) for (const r of x.raises ?? []) raise(r);
  return { sp, Hs, t, e, deepest, frame, Y, long, cross, bosses, meetAt, raiseAt, raise, arcOf, tauAtArc, knicks, tauOf, rho };
}

/**
 * Rücksprung der Außenwand in der Rundung am runden Throat auf der Höhe y ≥ 0 (≤ 0, entlang der Wandnormalen der Stelle τ; 0 auf der ebenen Seite).
 * Der Punkt auf dieser Höhe: Zeile v der Rundung (morphTurn) mit sin θ = (y − Rand der ebenen Seite) / r, an der Stelle x, deren Punkt auf der Normalen liegt.
 */
function retreat(mo, frame, tau, y) {
  const kMax = mo?.sections.at(-1).k, A = (x, v) => { const k = Math.min(kMax, Math.max(0, Math.floor(x))); return mo.at(k, x - k, v); };
  if (!mo || tau >= mo.tauL || y <= A(tau, 0)[1]) return 0;
  const { P, N, T } = frame(tau);
  const on = x => { const lo = A(x, 0)[1], hi = A(x, 1)[1]; return A(x, y <= lo ? 0 : Math.asin(Math.min(1, (y - lo) / (hi - lo))) * 2 / Math.PI); };
  const g = x => { const p = on(x); return (p[0] - P[0]) * T[0] + (p[2] - P[1]) * T[1]; };
  let a = tau, b = tau + 1e-3, ga = g(a), gb = g(b);
  for (let i = 0; i < 60 && Math.abs(gb) > 1e-12 && gb !== ga; i++) { const n = b - gb * (b - a) / (gb - ga); a = b; ga = gb; b = n; gb = g(b); }
  if (!(Math.abs(gb) < 1e-9)) throw new Error("Seitenrippen: Wand in der Rundung nicht gefunden (nicht abgedeckt)");
  const p = on(b);
  return Math.min(0, (p[0] - P[0]) * N[0] + (p[2] - P[1]) * N[1]);
}

const FLAT = { n: 0, t: 0, slant: 0 };   // ebene Seite
/**
 * Wand auf der Linie τ in der Höhe y ≥ 0: Lage des Punktes neben P(τ) entlang N und T (n, t) und Neigung der Wandnormalen dort gegen N, nach T gemessen
 * (slant, Tangens, im Grundriss); auf der ebenen Seite FLAT.
 */
function onWall(mo, frame, tau, y) {
  if (!mo || tau >= mo.tauL) return FLAT;
  const k = Math.min(mo.sections.at(-1).k, Math.max(0, Math.floor(tau))), lo = mo.at(k, tau - k, 0)[1], hi = mo.at(k, tau - k, 1)[1];
  if (y <= lo) return FLAT;
  const { P, N, T } = frame(tau), v = Math.asin(Math.min(1, (y - lo) / (hi - lo))) * 2 / Math.PI, p = mo.at(k, tau - k, v), dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  // Normale aus beiden Richtungen der Fläche; an einer Grenze einseitig (dort springt die Krümmung)
  const diff = (g, x, a, b) => {
    const h = 1e-4;
    if (x - h >= a && x + h <= b) { const q0 = g(x - h), q1 = g(x + h); return q1.map((q, i) => q - q0[i]); }
    const e = x + h <= b ? h : -h, q0 = g(x), q1 = g(x + e), q2 = g(x + 2 * e);
    return q0.map((q, i) => Math.sign(e) * (4 * q1[i] - 3 * q - q2[i]));
  };
  const Dx = diff(x => mo.at(k, x - k, v), tau, k, k + 1), Dv = diff(x => mo.at(k, tau - k, x), v, 0, 1), n = [Dx[1] * Dv[2] - Dx[2] * Dv[1], Dx[0] * Dv[1] - Dx[1] * Dv[0]], d = [p[0] - P[0], p[2] - P[1]];
  return { n: dot(d, N), t: dot(d, T), slant: dot(n, T) / dot(n, N) };
}

/** Punkt der Außenwand an der Teilung τ auf der Höhe y ≥ 0 im Grundriss: auf der Rundung ihre Zeile bei gleichem τ, sonst die Seitenwand. */
function seamAt(mo, frame, tau, y) {
  if (!mo || tau >= mo.tauL) return frame(tau).P;
  const k = Math.min(mo.sections.at(-1).k, Math.floor(tau)), A = v => mo.at(k, tau - k, v), lo = A(0)[1], hi = A(1)[1];
  if (y <= lo) return frame(tau).P;
  const p = A(Math.asin(Math.min(1, (y - lo) / (hi - lo))) * 2 / Math.PI);
  return [p[0], p[2]];
}

/** Rand der Außenwand in der Throat-Ebene auf der Höhe y ≥ 0 (Rundung, darunter die ebene Seite): [x, 0]. */
function throatEdge(mo, y) {
  const kMax = mo.sections.at(-1).k, A = (x, v) => { const k = Math.min(kMax, Math.max(0, Math.floor(x))); return mo.at(k, x - k, v); };
  const on = x => { const lo = A(x, 0)[1], hi = A(x, 1)[1]; return A(x, y <= lo ? 0 : Math.asin(Math.min(1, (y - lo) / (hi - lo))) * 2 / Math.PI); };
  return [on(bisect(x => on(x)[2], 0, mo.tauL))[0], 0];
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
 * Werkzeug, das eine Längsrippe an einer durchgehenden Querrippe auf der Rundung enden lässt (levelEnds, wandrippen-rundung.js): dieselben Seitenflächen wie
 * die der Querrippe (end.sides), nach außen und innen verlängert. Die Stücke davor und dahinter sind danach getrennt und berühren die Querrippe nur
 * (rippennetz.js vernäht sie).
 */
function sideTool(F, kit, end, { from, to }, { t, Hs }, below) {
  const { oc } = kit, run = Array.from({ length: to - from + 1 }, (_, i) => from + i), rim = (s, v) => new oc.BRepBuilderAPI_MakeEdge(s.VIso(v)).Edge();
  const whole = end.depth + Hs, up = 3 * t / whole, low = -up;
  // v: 0 unten, 1 oben; die Seite − läuft im Bau von oben nach unten
  const minus = run.map(m => F.extendRuled(end.sides.minus[m], 1 - low, -up)), plus = run.map(m => F.extendRuled(end.sides.plus[m], low, 1 + up));
  const tool = F.solidOf([...minus, ...plus].map(F.faceOfSurface).concat(run.flatMap((_, i) => [0, 1].map(v => F.ruledFace(rim(minus[i], v), rim(plus[i], v)))),
    [[0, 0], [run.length - 1, 1]].map(([i, u]) => F.ruledFace(F.isoEdgeU(minus[i], u), F.isoEdgeU(plus[i], u)))));
  if (!below) return tool;
  const tr = new oc.gp_Trsf(); tr.SetMirror(new oc.gp_Ax2(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(0, 1, 0)));
  return new oc.BRepBuilderAPI_Transform(tool, tr, true, false).Shape();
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
 * @returns {{ solids: TopoDS_Shape[], tops (gemeinsame Oberseiten an Kreuzungen, oberseiten.js), log }}
 */
export function flankRibSolids(kit, d, round = { own: [], skip: new Set(), joined: [] }) {
  const { oc, pnt, segment, arcEdge, faceOfAny, fitForm } = kit;
  const F = createSurfaces(kit), G = flankGeometry(d, round.joined), { Hs, t, e, frame, Y } = G, eL = G.deepest;
  const log = { laengs: G.long.length, quer: G.cross.length, anpassung: 0, gitter: [] };
  const solids = [], longs = [], tops = [];

  // ── Längsrippen: vier Flächen um das Band, je Abschnitt; Ränder geteilt (fitPatches: gleiche Parameter, gleiche Kurven) ──
  // Abschnitte: Parameter u, Stelle τ(u), Höhe h(u) über der Wand. Mitte u = τ mit h = Hs; Rampen über den Parameter der Rampenkurve
  // (rampCurve; Ellipse und Bogen über den Winkel – das Ende steht senkrecht), Ende des Stücks ohne Höhe: Stirn von −e bis zur Wand. Geteilt
  // an den Knicken der Wand (in der Rampe bei u(x) des Knicks).
  const sections = L => {
    const out = [], split = (u0, u1, inner) => { const b = [u0, ...inner.filter(u => u > u0 + 1e-9 && u < u1 - 1e-9).sort((x, y) => x - y).filter((u, i, a) => !i || u > a[i - 1] + 1e-9), u1]; return b.slice(0, -1).map((x, i) => [x, b[i + 1]]); };
    // über einer Faltung zwischen τ1 und der Teilung der Wand te der Fächer nach X (fan), dahinter geht es ab τ2 weiter: beide enden in der Linie ℓ
    const fanOf = (x, y) => L.folds.find(F => x >= F.t1 - 1e-12 && y <= F.te + 1e-12), flat = (x, y) => L.folds.some(F => x >= F.a1 - 1e-12 && y <= F.te + 1e-12);
    const R = L.ramp, plain = (t0, t1) => {
      const runs = [t0, ...L.folds.flatMap(F => [F.te, F.t2]), t1];
      for (let i = 0; i < runs.length; i += 2) for (const [x, y] of split(runs[i], runs[i + 1], [...L.cuts, ...L.folds.flatMap(F => [F.a0, F.a1, F.t1, F.b0])])) out.push({ u: [x, y], tau: u => u, h: () => Hs, full: true, fan: fanOf(x, y) ?? null, flat: flat(x, y) });
    };
    const ahead = L.front?.ahead ? L.front : null;
    if (!R) { plain(ahead ? L.tau0 : L.a, L.b); return out; }
    const knickX = (sv0, dir) => G.knicks.map(k => dir * (G.arcOf(k) - sv0));
    const cs = R.start > 0 && !ahead?.full ? rampCurve(R.shape, R.start, Hs) : null, ce = R.end > 0 ? rampCurve(R.shape, R.end, Hs) : null;
    if (cs) for (const [x, y] of split(ahead ? ahead.u : cs.u0, cs.u1, knickX(R.sa, 1).filter(v => v > 0 && v < R.start).map(cs.uOfX)))
      out.push({ u: [x, y], tau: u => G.tauAtArc(R.sa + cs.x(u)), h: cs.h, foot: R.foot[0],
        // die erste Zeile liegt ganz vor der Throat-Ebene, innen beginnt sie weiter vorn (keine Naht dort, wo sie die Ebene kreuzte)
        ...(ahead && x === ahead.u ? { inner: u => G.tauAtArc(R.sa + cs.x(u)) - (ahead.tau - L.tau0) * (y - u) / (y - x) } : {}) });
    const t0 = cs ? G.tauAtArc(R.sa + R.start) : ahead ? L.tau0 : L.a, t1 = ce ? G.tauAtArc(R.sb - R.end) : L.b;
    if (t1 - t0 > 1e-9) plain(t0, t1);
    if (ce) for (const [x, y] of split(-ce.u1, -ce.u0, knickX(R.sb, -1).filter(v => v > 0 && v < R.end).map(v => -ce.uOfX(v))))
      out.push({ u: [x, y], tau: u => G.tauAtArc(R.sb - ce.x(-u)), h: u => ce.h(-u), foot: R.foot[1] });
    return out;
  };
  for (const L of G.long) {
    const yc = L.yc;
    const at = (tau, h, dy) => { const { P, N } = L.base(tau); return [P[0] + h * N[0], yc(tau) + dy, P[1] + h * N[1]]; };
    const secList = sections(L);
    const top = topRuns(G, L, secList.filter(s => s.full && !s.fan).map(s => s.u), round.joined);
    tops.push(...top.runs); (log.oberseitenGetrennt ??= []).push(...top.getrennt);
    // Einbettung: an einer Faltung auf das Ende der Linie ℓ gezogen (F.low), vor ihr ab τ1, hinter ihr bis b0 ausklingend
    // An einer Innenkante der Außenwand springt die Normale bei te: der Fächer davor nimmt die von links (EDGE)
    const endOf = F => F.edge ? F.te - EDGE : F.te;
    const inner = (tau, dy, side = 0) => {
      const F = L.folds.find(F => side < 0 ? tau >= F.t1 - 1e-12 && tau <= F.te + 1e-12 : tau >= F.t2 - 1e-12 && tau < F.b0), p = at(F && side < 0 ? Math.min(tau, endOf(F)) : tau, -eL, dy);
      if (!F) { const g = L.drift?.(tau, dy) ?? 0, { T } = frame(tau); return g ? [p[0] + g * T[0], p[1], p[2] + g * T[1]] : p; }
      const q = at(side < 0 ? endOf(F) : F.t2, -eL, dy), low = F.low(dy), k = side < 0 ? (tau - F.t1) / (F.te - F.t1) : F.rest(tau);
      return [p[0] + k * (low[0] - q[0]), p[1], p[2] + k * (low[1] - q[2])];
    };
    const mix = (p, q, v) => p.map((x, k) => x + (q[k] - x) * v);
    const fanAt = (S, u, v, dy) => { const p = inner(S.tau(u), dy, -1); return mix(p, [S.fan.X[0], p[1], S.fan.X[1]], v); };
    // Außenseite: entlang N in der Höhe h; am Fuß einer Rampe auf der Rundung auf der Wand (S.foot)
    const topAt = (S, u, dy) => L.topAt(S.tau(u), S.h(u), dy, S.foot);
    // Seite: geradlinig von innen (v = 0) nach außen; vor der Throat-Ebene liegt die Zeile schräg (S.inner)
    const sideAt = (S, u, v, dy) => {
      if (S.fan) return fanAt(S, u, v, dy);
      if (S.inner) { const tau = S.inner(u) + (S.tau(u) - S.inner(u)) * v, h = S.h(u), p = at(tau, -eL + v * (h + eL), dy), a = at(S.tau(u), h, dy), b = topAt(S, u, dy); return p.map((x, k) => x + v * (b[k] - a[k])); }
      return mix(inner(S.tau(u), dy), topAt(S, u, dy), v);
    };
    const pieces = [
      S => (u, v) => sideAt(S, u, v, -t / 2),                                                                                                  // unten, innen → außen
      S => S.fan ? (u, v) => [S.fan.X[0], yc(S.tau(u)) - t / 2 + v * t, S.fan.X[1]] : (u, v) => topAt(S, u, -t / 2 + v * t),                  // außen, unten → oben
      S => (u, v) => sideAt(S, u, 1 - v, t / 2),                                                                                                // oben, außen → innen
      S => S.inner ? (u, v) => at(S.inner(u), -eL, t / 2 - v * t) : (u, v) => inner(S.tau(u), t / 2 - v * t, S.fan ? -1 : 0),                 // innen, oben → unten
    ];
    const secs = secList.map(S => Array.from({ length: 9 }, (_, j) => S.u[0] + (S.u[1] - S.u[0]) * j / 8));
    const fit = F.fitPatches(pieces.map(p => secList.map(p)), secs, pieces.map(() => [0, 1]), EPS_FORM);
    log.anpassung = Math.max(log.anpassung, fit.maxDev);
    log.gitter.push(fit.gitter.w);
    // um die Faltung (flat, a1 bis ℓ): oben und unten je eine ebene Fläche aus den Rändern der Nachbarn, der Innenseite und den beiden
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
    // vor der Throat-Ebene (inner) ist die Stirn nicht eben: Regelfläche zwischen unten und oben, sie fällt mit dem Abschneiden weg
    const first = u => F.ruledFace(oc.TopoDS.Edge(F.isoEdgeU(fit.surfaces[2][0], u).Reversed()), F.isoEdgeU(fit.surfaces[0][0], u));
    // am Fuß einer Rampe auf der Rundung ist die Außenkante der Stirn gekrümmt (foot): Regelfläche von innen dorthin
    const footed = (m, u) => F.ruledFace(oc.TopoDS.Edge(F.isoEdgeU(fit.surfaces[3][m], u).Reversed()), F.isoEdgeU(fit.surfaces[1][m], u));
    const end = (m, u) => (secList[m].foot ? footed : capAt)(m, u);
    faces.push(secList[0].inner ? first(secList[0].u[0]) : end(0, secList[0].u[0]), end(secs.length - 1, secList.at(-1).u[1]));
    // an angeglichenen Querrippen (matched) geteilt, genau an ihren Seitenflächen: dort sind beide gleich hoch, in der Querrippe liegt keine zweite
    // Außenfläche auf der ersten
    let rest = F.solidOf(faces);
    // Ende in der Throat-Ebene
    if (L.front) { const B = 1e4; rest = kit.cut(rest, new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(-B, -B, -B), new oc.gp_Pnt(B, B, 0)).Shape()); }
    const own = c => [-t / 2, t / 2].map(a => ({ P: [c.P[0] + a * c.T[0], c.P[1] + a * c.T[1]], N: c.N }));
    for (const { c, faces, cut, end } of [...G.cross.filter(c => matched(c, round)).map(c => ({ c, faces: own(c) })), ...round.joined.filter(x => x.level)]) {
      if (cut?.on.includes(G.long.indexOf(L))) { rest = kit.cut(rest, sideTool(F, kit, end, cut, G, L.f < 0)); continue; }
      const p = (i, n) => [0, 1].map(k => faces[i].P[k] + n * faces[i].N[k]), lo = L.back(c.tau) - eL - t, hi = Hs + t, tr = new oc.gp_Trsf();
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
    if (X.tops) {   // angeglichen auf der Rundung: Oberseite mit eigener Teilung (levelRound), die Seiten eben und ungeteilt
      const eps = X.rough ? ROUGH_EPS : EPS_FORM / 2, grid = [0, 0.25, 0.5, 0.75, 1], at = (f, v) => (w, q) => f(w, v(q));
      const up = F.fitPatches([X.tops.map(f => at(f, v => half - 2 * half * v))], X.tops.map(() => grid), [grid], eps), under = F.fitPatches([secs.map((_, m) => (w, v) => low(m, w, half - 2 * half * v))], secs.map(() => grid), [[0, 0.5, 1]], eps);
      log.anpassung = Math.max(log.anpassung, up.maxDev, under.maxDev);
      const A = up.surfaces[0], B = under.surfaces[0], viso = (f, v) => new oc.BRepBuilderAPI_MakeEdge(f.VIso(v)).Edge(), line = (p, q) => new oc.BRepBuilderAPI_MakeEdge(p, q).Edge();
      const side = v => F.capOf([...A.map(f => viso(f, v)), line(A.at(-1).Value(1, v), B.at(-1).Value(1, v)), ...B.map(f => viso(f, v)).reverse(), line(B[0].Value(0, v), A[0].Value(0, v))]);
      const cap = (a, b, u) => F.ruledFace(F.isoEdgeU(b, u), F.isoEdgeU(a, u));
      solids.push(F.solidOf([...A.map(F.faceOfSurface), ...B.map(F.faceOfSurface), side(0), side(1), cap(A[0], B[0], 0), cap(A.at(-1), B.at(-1), 1)]));
      continue;
    }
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
    // Boden geneigt: unter seiner Ebene abgeschnitten; der Rohling reicht 1 mm weiter, damit der Schnitt nie auf seinem Boden liegt
    const [u, v] = b.lean, deep = b.R * Math.hypot(u, v) + 1, full = new oc.BRepPrimAPI_MakeCylinder(along(b, b.bottom - deep), b.R, b.top - b.bottom + deep).Shape();
    const B = 10 * b.R + 10 * deep, tr = new oc.gp_Trsf(), n = new oc.gp_Dir(b.N[0] - u * b.T[0], -v, b.N[1] - u * b.T[1]);
    tr.SetDisplacement(new oc.gp_Ax3(pnt(0, 0), new oc.gp_Dir(0, 0, 1), new oc.gp_Dir(1, 0, 0)), new oc.gp_Ax3(new oc.gp_Pnt(b.P[0] + b.bottom * b.N[0], b.yc, b.P[1] + b.bottom * b.N[1]), n, new oc.gp_Dir(b.N[0] * v, 1, b.N[1] * v)));
    solids.push(kit.cut(full, new oc.BRepBuilderAPI_Transform(new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(-B, -B, -B), new oc.gp_Pnt(B, B, 0)).Shape(), tr, true, false).Shape()));
    if (b.r > 0) bores.push(new oc.BRepPrimAPI_MakeCylinder(along(b, b.bore), b.r, b.open - b.bore).Shape());
  }
  log.zylinder = G.bosses.length;
  // Bohrungen als Maße (beide Seiten): Punkt O auf der Achse, Richtung A, Radius, von–bis entlang A
  const holes = G.bosses.filter(b => b.r > 0).flatMap(b => [1, -1].map(m => ({ O: [m * b.P[0], b.yc, b.P[1]], A: [m * b.N[0], 0, b.N[1]], r: b.r, from: b.bore, to: b.open })));
  // Längsrippen zuletzt (der Aufrufer vereint der Reihe nach): Längs- und Querrippe sind gleich hoch, ihre Außenflächen liegen an der Kreuzung
  // aufeinander, je für sich auf EPS_FORM angenähert – OpenCascade fand dort keinen Schnitt und verlor Stücke. Steht an der Kreuzung ein
  // Zylinder, ist die Fläche der Querrippe in ihm verschwunden, bevor die Längsrippe dazukommt (2026-12-26)
  solids.push(...longs);
  return { solids, bores, holes, tops, G, log };
}
