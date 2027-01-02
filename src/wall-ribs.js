// Wandrippen: Rippen außen auf Deckel und Boden des Radialhorns – gegen Kriechen unter statischer Last (Längsrippen) und
// gegen Wandschwingungen (Querrippen und Abzweige, die die großen Felder unterteilen). Dazu Zylinder mit Bohrung auf den
// Rippen, an denen sich Halterungen befestigen lassen.
//
// Aufbau in zwei Stufen:
// 1. resolveWallRibs (Draufsicht, ohne Netz; im Geometrie-Kern): die Wege der Rippen als [[x, z], …], die Zylinder und die
//    „Wirte“ (Rippen, entlang derer Abzweige und Zylinder liegen).
//    - Längsrippen folgen den Wellenfronten: Anteil f am Halbwinkel θ der Wellenfront, Punkt bei ψ = f·θ (die Lamellen sind seit 2026-12 Schallstrahlen) –
//      im geraden Bereich Strahlen vom Fokus, im Traktrix-Eingang gekrümmt vom Throat her. Mit Aufteilen läuft jede Rippe bis
//      zur Stelle zs und teilt sich dort in k Rippen; jede neue gleitet über die Übergangslänge (glatt, ohne Knick) auf
//      ihren eigenen Anteil. n Rippen, k-fach geteilt: n·k Rippen, gleichmäßig verteilt wie n·k Lamellen.
//    - Querrippen liegen auf einer Wellenfront (Kreisbogen), von Wand zu Wand oder zwischen den äußeren Längsrippen.
//    - Abzweige (Knoten): auf einer Längs- oder Querrippe an der Stelle s (Weglänge ab ihrem Beginn) gehen gerade Rippen
//      unter einem Winkel zur Rippe ab (0° = vorwärts zum Mund bzw. nach +x, 90° = quer), wahlweise gespiegelt; dazu
//      wahlweise ein Zylinder mit Bohrung. Rippen, die durch einen Zylinder laufen, enden in seiner Wand (die Bohrung bleibt frei).
//    Alle Wege werden auf die Grundfläche des Deckels beschnitten (Außenkontur der Schale, Mundbogen, Throat bzw. Flansch).
// 2. wallRibBodies (mit dem Außenkörper der Schale; in buildShellGeometry): Höhen aus dem Netz (senkrechter Strahl), je Rippe
//    eine geschlossene Platte (plate-body.js), je Zylinder ein Körper mit Bohrung. Die Rippen reichen ein Stück in die Wand
//    (Slicer und CAD verschmelzen die Teile); der Überlapp – mit der Wand und untereinander – wird über ein Raster der
//    Draufsicht bestimmt und im Volumen herausgerechnet.
//
// Die Flächen der Schale sind bisher nur Deckel und Boden (surface "deck"); Rippen auf den Seitenwänden brauchen eine eigene
// Abfrage der Fläche und Richtung, der Rest (Wege, Platten, Raster) bleibt.
//
// Koordinaten wie horn-mesh.js: [x, h, z], Ursprung auf der Hornachse in der Throat-Ebene.
import { wavefrontAtAxis } from "./horn-math.js";
import { LIST_ITEM_BOUNDS } from "./bounds.js";
import { resolveFlankRibs, flankRibBodies, jointOverlap, flankOutlines, crossAxes } from "./flank-ribs.js";
import { plateBody, plateOutline, pathNormals, heightIndex, volumeOf, cumulative, arcPosition, simplifyPlate, cylinderBody, RAMP_SHAPES, rampShape, ROOT_DIP, profileTop, rootFit, tiltPoint, tiltOf, framePoint, stationPlaces, chainBody } from "./plate-body.js";
import { cornerAngles, cornerStations, DECK_END, edgeFrame, flushBreak, flushHeight, joinedCorner, rampAt, rampGap } from "./rib-corner.js";

export const WALL_RIB_SIDES = ["both", "top", "bottom"];
export const WALL_RIB_START_MODES = ["throat", "z"];
export const WALL_RIB_END_MODES = ["mouth", "z"];
export const WALL_RIB_CROSS_SPANS = ["wall", "ribs"];

const LONG_STEP = 4;          // Stützstellen der Längsrippen entlang der Achse [mm]
const ARC_STEP = 3;           // Stützstellen der Querrippen auf dem Bogen [mm]
const SPOKE_STEP = 5;         // Stützstellen der Abzweige [mm]
const MIN_RUN = 3;            // kürzestes Rippenstück [mm]
export const MIN_HEIGHT = 0.5;       // so hoch muss ein Zylinder über der Fläche mindestens bleiben (Höhenbegrenzung) [mm]
const OVER_MIN = 0.01;               // kleinerer Überstand der Rippen über einen Zylinder: gleich hoch (Rechengenauigkeit des Netzes) [mm]
const BOSS_LAP = 1;                  // so weit überdeckt ein angehobener Zylinder die Rippen mindestens [mm]
/** Reglerwert (Raster 0,5 mm), mit dem ein Zylinder Rippen der Höhe need (über der Fläche in seiner Mitte) um BOSS_LAP überdeckt. */
export const bossHeightFor = need => Math.ceil((need + BOSS_LAP) * 2 - 1e-9) / 2;
export const MIN_BORE = 0.3;  // flachere Bohrungen entfallen [mm]
const CAP_FLUSH = 0.02;       // Rippe endet, wo die Fläche bis auf so viel an die Höhenbegrenzung reicht (Keil, bündig) [mm]
const EDGE_BISECTIONS = 24;   // Halbierungen für die genaue Endstelle einer Rippe
const EMBED_MAX = 3;          // Eintauchtiefe in die Wand, höchstens [mm]
const EMBED_FRACTION = 0.4;   // … und höchstens dieser Anteil der Wandstärke
const THROAT_OVERLAP = 0.5;   // so weit reicht eine Rippe am Throat-Flansch in die Platte [mm]
const FACE_STEP = 1e-3;       // Seitenpunkte im Throat-Flansch messen so knapp vor dessen Fläche [mm]
const TILT_PROBE = 1;         // senkrecht zur Wand: Neigung quer zur Rippe aus der Fläche ± so weit neben der Mitte [mm]
// Steigung aus der Fläche bei −h, 0, +h: mittig, wo beide Seiten da sind, sonst einseitig (am Rand der Fläche – das Ende einer
// Rippe am Mund bzw. an der Deckelkante; der Mittelwert über 2h mit der Mitte als Ersatz halbierte dort die Steigung, die letzte
// Zeile kippte anders, eine obere Ecke sprang weg)
const slopeOf = (lo, mid, hi, h) => lo !== null && hi !== null ? (hi - lo) / (2 * h) : hi !== null ? (hi - mid) / h : lo !== null ? (mid - lo) / h : 0;
const TILT_ITER = 8;          // … Sekantenschritte für die Lage der Fläche im gekippten Querschnitt
const BORE_GAP = 0.25;        // Rippenstirn so weit vor der Bohrung eines Zylinders [mm]
const MIN_FIT = 0.05;         // Kehle an der Stirn im Zylinder höchstens so weit verkleinert (Anteil)
const SPLIT_OVERLAP = 1;      // neue Rippen beginnen so weit vor der Teilungsstelle (in der alten) [mm]
const BOSS_MIN_WALL = 0.8;    // Wand des Zylinders um die Bohrung mindestens [mm]
const RASTER = 0.5;           // Zellgröße des Rasters für den Überlapp [mm]
const BORROW = 2;             // ein Randpunkt ohne Deckel darunter übernimmt die Höhen eines so nahen Nachbarn [mm]
const BISECTIONS = 30;
const RING_STEP = 0.5;        // verbundene Querrippen (Ring): Stützstellen im Eckbogen und über der Wand [mm]
const RING_OVERLAP = 0.5;     // … die Körper von oben und unten überlappen über der Wand so weit unter bzw. über der Achshöhe [mm]
const RING_TOL = 0.02;        // … Ausdünnen der Höhen im Bogen höchstens [mm]
const SPLIT_MAX_ARC = 5000;   // Teilung: längster Bogen bei der Suche [mm]
const SPLIT_ARC_STEP = 0.25;  // Teilung: Integrationsschritt im Bogen [mm]
const RAMP_STEP = 0.5;        // gebogene Rampen (Kreisbogen, Ellipse): Stützstellen an den Enden [mm]
const MIN_SEGMENT = 0.5;      // … unter einem Zylinder: Stücke über der Wand mindestens so hoch [mm]
const END_GAP = 0.3;          // … bei „nur oben“: Ende so weit vor der anderen Kante [mm]
const FULL_TOL = 0.02;        // Deckel gilt als voll hoch bis auf so viel (Ende der Kantenrundung) [mm]
const RING_FOOT = 0.05;       // verrundeter Ring über der Kante: Fuß der Kehle mindestens so weit über der Unterkante [mm]
const RING_ROOT_TOL = 0.005;  // … Ecke mit Kehle: Sehnenhöhe am Fuß höchstens [mm]
const DPHI = 0.01;            // … Ecke: Winkelschritt für die Neigung der Fläche gegen den Strahl [rad]
const RING_SAMPLES = 16;      // … Stichproben quer für den Werkstoff über der Wand
const WALL_BISECTIONS = 18;   // … Halbierungen für die Lage der Wand

/** Anteile fᵢ am Halbwinkel der Wellenfront, symmetrisch zur Achse (wie die Lamellen). */
const fractions = n => Array.from({ length: n }, (_, i) => -1 + 2 * (i + 1) / (n + 1));
const smooth = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lerp2 = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];

/**
 * Weg der Längsrippen (x, z) über der Achsenstelle z beim Anteil f: auf der Wellenfront bei ψ = f·θ, bis zum Beginn des geraden Bereichs
 * zJ geglättet (quintische Hermite-Kurve: am Beginn zA Ort, Richtung und Krümmung des Wellenfront-Wegs, bei zJ Ort und Richtung des
 * Strahls mit Krümmung 0). Gemeinsam für resolveWallRibs (Punkte) und ribCurve (Formel für den STEP).
 */
function longPointOf(s, zA, zJ) {
  const waveCache = new Map();
  const wave = z => { let w = waveCache.get(z); if (!w) waveCache.set(z, w = wavefrontAtAxis(s, z)); return w; };
  const pointAt = (z, f) => { const w = wave(z); return [w.radius * Math.sin(f * w.halfAngle), w.zCenter + w.radius * Math.cos(f * w.halfAngle)]; };
  const H = 0.5;
  return (z, f) => {
    if (z >= zJ || zJ - zA < 1) return pointAt(z, f);
    const span = zJ - zA, u = Math.max(0, (z - zA) / span);
    const P0 = pointAt(zA, f), P1 = pointAt(zJ, f), a = pointAt(zA + H, f), a2 = pointAt(zA + 2 * H, f), b = pointAt(zJ + H, f);
    const D0 = [0, 1].map(i => (-3 * P0[i] + 4 * a[i] - a2[i]) / (2 * H) * span);
    const A0 = [0, 1].map(i => (P0[i] - 2 * a[i] + a2[i]) / (H * H) * span * span);   // Krümmung am Beginn wie der Wellenfront-Weg
    const D1 = [(b[0] - P1[0]) / H * span, (b[1] - P1[1]) / H * span];
    const u2 = u * u, u3 = u2 * u, u4 = u3 * u, u5 = u4 * u;
    const h0 = 1 - 10 * u3 + 15 * u4 - 6 * u5, h1 = u - 6 * u3 + 8 * u4 - 3 * u5, h2 = 0.5 * u2 - 1.5 * u3 + 1.5 * u4 - 0.5 * u5;
    const h3 = 10 * u3 - 15 * u4 + 6 * u5, h4 = -4 * u3 + 7 * u4 - 3 * u5;
    return [0, 1].map(i => h0 * P0[i] + h1 * D0[i] + h2 * A0[i] + h3 * P1[i] + h4 * D1[i]);
  };
}
/** Ableitung dP/dz des Längsrippen-Wegs nach der Achsenstelle am Beginn zA (einseitig, zweite Ordnung: davor ist er nicht erklärt). */
const longStart = (lp, zA, f) => {
  const h = 1e-3, a = lp(zA, f), b = lp(zA + h, f), c = lp(zA + 2 * h, f);
  return [0, 1].map(i => (-3 * a[i] + 4 * b[i] - c[i]) / (2 * h));
};
/** … am Mund zM (einseitig rückwärts: dahinter hält wavefrontAtAxis die Wellenfront des Munds fest). */
const longEnd = (lp, zM, f) => {
  const h = 1e-3, a = lp(zM, f), b = lp(zM - h, f), c = lp(zM - 2 * h, f);
  return [0, 1].map(i => (3 * a[i] - 4 * b[i] + c[i]) / (2 * h));
};
/** Richtung des Bogens nach der Teilung bei σ ∈ [0, L] und ihre Ableitung nach σ (splitPath). */
const turnHeading = (g, sg) => {
  const u = sg / g.L, sm = smooth(u), smd = u <= 0 || u >= 1 ? 0 : 6 * u * (1 - u);
  const th = g.h0 + g.turn * sm + g.k * g.L * (u - 2 * u * u + u * u * u) + g.A * u * u * (1 - u) * (1 - u);
  const dth = (g.turn * smd + g.k * g.L * (1 - 4 * u + 3 * u * u) + g.A * (2 * u * (1 - u) ** 2 - 2 * u * u * (1 - u))) / g.L;
  return [th, dth];
};
const GL8 = [[-0.9602898564975363, 0.1012285362903763], [-0.7966664774136267, 0.2223810344533745], [-0.5255324099163290, 0.3137066458778873],
  [-0.1834346424956498, 0.3626837833783620], [0.1834346424956498, 0.3626837833783620], [0.5255324099163290, 0.3137066458778873],
  [0.7966664774136267, 0.2223810344533745], [0.9602898564975363, 0.1012285362903763]];
/** Ort auf dem Bogen nach der Teilung: S + ∫ (sin θ, cos θ) dσ, Gauß-Legendre mit 8 Punkten je Stück ≤ 5 mm (θ ist ein Polynom vom Grad 4). */
const turnPoint = (g, sg) => {
  const m = Math.max(1, Math.ceil(sg / 5)), hh = sg / m;
  let x = g.S[0], z = g.S[1];
  for (let j = 0; j < m; j++) for (const [xi, wt] of GL8) {
    const th = turnHeading(g, (j + (xi + 1) / 2) * hh)[0];
    x += wt * hh / 2 * Math.sin(th); z += wt * hh / 2 * Math.cos(th);
  }
  return [x, z];
};

/**
 * Kurve eines Rippenwegs aus seiner Beschreibung (rib.form aus resolveWallRibs; Daten, damit sie in den Worker übertragen werden kann):
 * P(t), D(t) = dP/dt, D2(t) in der Draufsicht [x, z], t wie rib.range. Arten:
 *   long   { f, zA, zJ }: t = Achsenstelle z; vor zA gerade weiter, P(zA) + (t − zA)·P′(zA) (Throat bzw. Flansch), ebenso hinter dem Mund
 *          (s.zApex; der STEP verlängert Rippen über den Rand)
 *   branch { fp, zA, zJ, zs, g, Q }: Ast der Teilung – t < 0 auf dem Stamm (z = zs + t), 0 … L Bogen (σ = t), danach gerade in Richtung des
 *          Strahls ab dem Bogenende Q; L = 0 (Teilung im Fokus auf dem Strahl): bei t = 0 ein Knick vom Stamm auf den Strahl
 *   arc    { R, zc, th? }: Querrippe auf der Wellenfront, t = Winkel ψ: (R sin ψ, zc + R cos ψ). Mit th (Winkel an der Innenwand; „Über die Seiten
 *          verbinden“) hinter ±th gerade weiter: die Wellenfront trifft die Wand senkrecht, also auf der Wandnormalen, auf der die Seitenrippe steht
 *   line   { P0, d }: Abzweig, t = Weglänge
 */
export function ribCurve(s, form) {
  const num = P => ({ P, D: t => { const h = 1e-3, a = P(t - h), b = P(t + h); return [(b[0] - a[0]) / (2 * h), (b[1] - a[1]) / (2 * h)]; },
    D2: t => { const h = 1e-2, a = P(t - h), m = P(t), b = P(t + h); return [(a[0] - 2 * m[0] + b[0]) / (h * h), (a[1] - 2 * m[1] + b[1]) / (h * h)]; } });
  if (form.type === "arc") {
    const { R, zc, th = Infinity } = form, on = p => Math.min(th, Math.max(-th, p));   // on: Stelle auf dem Bogen, p − on(p) das gerade Stück dahinter
    const D = p => [R * Math.cos(on(p)), -R * Math.sin(on(p))];
    return {
      P: p => { const q = on(p), d = D(p); return [R * Math.sin(q) + (p - q) * d[0], zc + R * Math.cos(q) + (p - q) * d[1]]; }, D,
      D2: p => Math.abs(p) > th ? [0, 0] : [-R * Math.sin(p), -R * Math.cos(p)],
    };
  }
  if (form.type === "line") return { P: u => [form.P0[0] + u * form.d[0], form.P0[1] + u * form.d[1]], D: () => form.d, D2: () => [0, 0] };
  const lp = longPointOf(s, form.zA, form.zJ);
  if (form.type === "long") {
    const f = form.f, P0 = lp(form.zA, f), D0 = longStart(lp, form.zA, f), zM = s.zApex, PM = lp(zM, f), DM = longEnd(lp, zM, f);
    const curve = num(z => z < form.zA ? [P0[0] + D0[0] * (z - form.zA), P0[1] + D0[1] * (z - form.zA)]
      : z > zM ? [PM[0] + DM[0] * (z - zM), PM[1] + DM[1] * (z - zM)] : lp(z, f));
    return { P: curve.P, D: z => z < form.zA ? D0 : z > zM ? DM : curve.D(z), D2: z => z < form.zA || z > zM ? [0, 0] : curve.D2(z) };
  }
  if (form.type === "branch") {
    const { g, Q, zs, fp } = form, dir = [Math.sin(form.phi), Math.cos(form.phi)], trunk = num(t => lp(zs + t, fp));
    return {
      P: t => t < 0 ? trunk.P(t) : t < g.L ? turnPoint(g, t) : [Q[0] + (t - g.L) * dir[0], Q[1] + (t - g.L) * dir[1]],
      D: t => { if (t < 0) return trunk.D(t); if (t >= g.L) return dir; const th = turnHeading(g, t)[0]; return [Math.sin(th), Math.cos(th)]; },
      D2: t => { if (t < 0) return trunk.D2(t); if (t >= g.L) return [0, 0]; const [th, dth] = turnHeading(g, t); return [dth * Math.cos(th), -dth * Math.sin(th)]; },
    };
  }
  throw new Error(`Rippenweg: unbekannte Art ${form.type}`);
}

/**
 * Weg einer neuen Rippe nach der Teilung, ohne Wendepunkt: vom Aufteilungspunkt S (Richtung h0 und Krümmung k0 des Stamms
 * dort) ein Bogen, dessen Richtung gleichmäßig auf die des Strahls φ dreht (smoothstep; am Ende Krümmung 0, am Anfang die des
 * Stamms, soweit sie in dieselbe Richtung dreht), danach genau auf dem Strahl vom Fokus F bis zum Abstand rEnd. Die Länge des
 * Bogens ist so gelöst, dass er auf dem Strahl (seiner Geraden) landet. Ohne Wendepunkt geht das nur, wenn S am Fokus oder
 * dahinter liegt (davor laufen Stamm und Strahl auseinander), und es dauert lange, wenn die Stammrichtung fast die des
 * Strahls ist, der Strahl aber daneben liegt (der Abstand schrumpft höchstens mit sin(φ − h0) je Weglänge). Ist der Bogen
 * ohne Wendepunkt länger als Lmax (Übergang), darf er einen haben: über Lmax kommt zur gleichmäßigen Drehung eine Ausbuchtung
 * A·u²(1 − u)² der Richtung (an beiden Enden Wert und Ableitung 0, Krümmung bleibt stetig), A so gelöst, dass er landet.
 * @returns {{ points, ts, length, inflection, g, Q }}  Punkte (Bogen je ≈ 1 mm, Strahl je LONG_STEP), ihre Parameter (Weglänge im Bogen,
 *   danach L + Weg auf dem Strahl; ribCurve), Länge des Bogens [mm], inflection: mit Wendepunkt; g: Kennwerte der Richtung (turnHeading),
 *   Q: Bogenende aus dem Integral (turnPoint) – die Punkte sind mit der Mittelpunktregel integriert, die Formel genau
 */
function splitPath(S, h0, k0, F, phi, rEnd, Lmax) {
  const dir = [Math.sin(phi), Math.cos(phi)];
  const turn = phi - h0;
  let k = k0 * turn > 0 ? k0 : 0;   // Stammkrümmung nur, wenn sie zum Strahl hin dreht (kein Wendepunkt)
  let A = 0;
  const heading = (u, L) => h0 + turn * smooth(u) + k * L * (u - 2 * u * u + u * u * u) + A * u * u * (1 - u) * (1 - u);
  const curve = L => {
    const n = Math.max(8, Math.ceil(L / SPLIT_ARC_STEP)), pts = [S];
    let p = S;
    for (let i = 0; i < n; i++) {
      const th = heading((i + 0.5) / n, L), d = L / n;
      p = [p[0] + d * Math.sin(th), p[1] + d * Math.cos(th)];
      pts.push(p);
    }
    return pts;
  };
  // Abstand des Bogenendes zur Geraden des Strahls (mit Vorzeichen)
  const gap = L => { const Q = curve(L).at(-1); return dir[1] * (Q[0] - F[0]) - dir[0] * (Q[1] - F[1]); };
  const solve = () => {
    const g0 = gap(1e-6);
    if (Math.abs(g0) <= 1e-6) return 0;
    let lo = 1e-6, hi = 1;
    while (gap(hi) * g0 > 0 && hi < SPLIT_MAX_ARC) { lo = hi; hi *= 1.5; }
    for (let it = 0; it < 50; it++) { const mid = (lo + hi) / 2; gap(mid) * g0 > 0 ? (lo = mid) : (hi = mid); }
    return (lo + hi) / 2;
  };
  let L = solve();
  // Richtung monoton: θ′ ∝ (1 − u)·(6·Δ·u + k·L·(1 − 3u)) behält das Vorzeichen nur für |k·L| < 3·|Δ| – sonst ohne Stammkrümmung
  if (k !== 0 && Math.abs(k * L) >= 3 * Math.abs(turn)) { k = 0; L = solve(); }
  let inflection = false;
  if (L > Lmax) {   // ohne Wendepunkt zu lang: Länge Lmax, Ausbuchtung A der Richtung lösen
    L = Lmax; k = 0; inflection = true;
    A = 0;
    const g0 = gap(L), sideOf = a => { A = a; return gap(L) * g0 > 0; };
    // Klammer: von A = 0 nach beiden Seiten wachsend, bis das Bogenende die Gerade überquert (Richtung um höchstens ≈ 90°)
    let lo = 0, hi = null;
    for (let m = 0.02; m < 30 && hi === null; m *= 1.5) for (const a of [m, -m]) if (hi === null && !sideOf(a)) hi = a;
    if (hi !== null) {
      for (let it = 0; it < 60; it++) { const mid = (lo + hi) / 2; sideOf(mid) ? (lo = mid) : (hi = mid); }
      A = (lo + hi) / 2;
    } else { A = 0; inflection = false; L = solve(); }   // keine Lösung über Lmax: ohne Wendepunkt, so lang wie nötig
  }
  const arc = L > 0 ? curve(L) : [S], Q = arc.at(-1);
  const step = Math.max(1, Math.round(arc.length / Math.max(1, L)));
  const keepIdx = arc.map((_, i) => i).filter(i => i % step === 0 || i === arc.length - 1), keep = keepIdx.map(i => arc[i]);
  // weiter genau auf dem Strahl (Lage auf der Geraden: Projektion von Q)
  const tQ = (Q[0] - F[0]) * dir[0] + (Q[1] - F[1]) * dir[1];
  const m = Math.max(1, Math.ceil((rEnd - tQ) / LONG_STEP));
  const rays = rEnd > tQ + 1e-6 ? Array.from({ length: m }, (_, i) => tQ + (rEnd - tQ) * (i + 1) / m) : [];
  const ray = rays.map(r => [F[0] + r * dir[0], F[1] + r * dir[1]]);
  const nArc = arc.length - 1, g = { S, h0, turn, k, A, L };
  return { points: [...keep, ...ray], ts: [...keepIdx.map(i => nArc > 0 ? L * i / nArc : 0), ...rays.map(r => L + r - tQ)], length: L, inflection, g,
    Q: L > 0 ? turnPoint(g, L) : S };
}

/** Weg bis zur Lauflänge D von beiden Enden auf Stücke ≤ RAMP_STEP verdichten (gebogene Rampen). */
function densifyEnds(path, D) {
  const cum = cumulative(path), len = cum.at(-1), out = [path[0]];
  for (let k = 1; k < path.length; k++) {
    const near = Math.min(cum[k - 1], len - cum[k]) < D;
    const m = near ? Math.max(1, Math.ceil((cum[k] - cum[k - 1]) / RAMP_STEP)) : 1;
    for (let i = 1; i < m; i++) out.push(lerp2(path[k - 1], path[k], i / m));
    out.push(path[k]);
  }
  return out;
}


/** Punkt und Richtung (Länge 1) bei der Lauflänge s. */
function along(path, s) {
  const cum = cumulative(path), total = cum[cum.length - 1];
  const a = Math.min(Math.max(s, 0), total);
  let k = 0;
  while (k < path.length - 2 && cum[k + 1] < a) k++;
  const span = cum[k + 1] - cum[k] || 1, u = (a - cum[k]) / span;
  const d = [path[k + 1][0] - path[k][0], path[k + 1][1] - path[k][1]], l = Math.hypot(...d) || 1;
  return { point: lerp2(path[k], path[k + 1], u), dir: [d[0] / l, d[1] / l] };
}

/** Erster Schnittpunkt zweier Streckenzüge oder null. */
function intersectPaths(a, b) {
  for (let i = 0; i + 1 < a.length; i++) {
    const [p, r] = [a[i], [a[i + 1][0] - a[i][0], a[i + 1][1] - a[i][1]]];
    for (let j = 0; j + 1 < b.length; j++) {
      const q = b[j], sv = [b[j + 1][0] - q[0], b[j + 1][1] - q[1]];
      const den = r[0] * sv[1] - r[1] * sv[0];
      if (Math.abs(den) < 1e-12) continue;
      const t = ((q[0] - p[0]) * sv[1] - (q[1] - p[1]) * sv[0]) / den, u = ((q[0] - p[0]) * r[1] - (q[1] - p[1]) * r[0]) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return [p[0] + t * r[0], p[1] + t * r[1]];
    }
  }
  return null;
}

/** Punkt im Vieleck (Strahlverfahren). */
function insidePolygon(poly, [x, z]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Weg in Stücke teilen, deren Punkte keep erfüllen; an den Grenzen wird der Übergang per Halbieren gesucht.
 * @param ends     [Beginn, Ende]: Rampe möglich (true: frei, Throat, Mund, Rand) oder angebunden (false: an einer anderen Rippe)
 * @param cutFree  neue Schnittstellen: am Rand der Grundfläche (true) oder an einem Zylinder (false)
 * @param curve    { P } und ts (Parameter der Punkte): die Grenzen auch auf der Formel suchen (ts der Stücke, für den STEP)
 * @param rimEnds  [Beginn, Ende] des Wegs liegen auf dem Rand der Grundfläche (Mund, Throat-Ebene)
 * @returns {{ path, free: [boolean, boolean], rim: [boolean, boolean], ts? }[]}  Stücke ab MIN_RUN Länge; rim: das Ende liegt auf dem Rand der
 *   Grundfläche (Beschnitt mit cutFree oder Ende des Wegs dort) – der STEP lässt die Rippe dort über den Rand laufen und schneidet mit dem Umriss
 */
function splitRuns(path, keep, ends = [true, true], cutFree = true, curve = null, ts = null, rimEnds = [false, false]) {
  const runs = [];
  let current = null;
  const boundaryT = (k0, k1) => {   // wie boundary, auf der Formel zwischen den Parametern zweier Punkte
    let lo = ts[k0], hi = ts[k1];
    const ka = keep(curve.P(lo));
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; keep(curve.P(mid)) === ka ? (lo = mid) : (hi = mid); }
    return ka ? lo : hi;
  };
  const boundary = (a, b) => {   // a erfüllt keep, b nicht (oder umgekehrt): Übergang auf der Strecke
    let lo = 0, hi = 1;
    const ka = keep(a);
    for (let i = 0; i < BISECTIONS; i++) {
      const mid = (lo + hi) / 2;
      keep(lerp2(a, b, mid)) === ka ? (lo = mid) : (hi = mid);
    }
    return lerp2(a, b, ka ? lo : hi);
  };
  for (let k = 0; k < path.length; k++) {
    const p = path[k], ok = keep(p);
    if (ok && !current) {
      current = { path: [], ts: [], free: [k === 0 ? ends[0] : cutFree, ends[1]], rim: [k === 0 ? rimEnds[0] : cutFree, rimEnds[1]] };
      if (k > 0) { current.path.push(boundary(path[k - 1], p)); if (curve) current.ts.push(boundaryT(k - 1, k)); }
      current.path.push(p); if (curve) current.ts.push(ts[k]);
    } else if (ok) { current.path.push(p); if (curve) current.ts.push(ts[k]); }
    else if (current) {
      current.path.push(boundary(path[k - 1], p)); if (curve) current.ts.push(boundaryT(k - 1, k));
      current.free[1] = cutFree;
      current.rim[1] = cutFree;
      runs.push(current);
      current = null;
    }
  }
  if (current) runs.push(current);
  return runs
    .map(r => {
      const keepI = r.path.map((p, i) => i === 0 || dist(p, r.path[i - 1]) > 1e-6);
      return { ...r, path: r.path.filter((_, i) => keepI[i]), ts: curve ? r.ts.filter((_, i) => keepI[i]) : undefined };
    })
    .filter(r => r.path.length >= 2 && cumulative(r.path).at(-1) >= MIN_RUN);
}

/**
 * Grundfläche des Deckels in der Draufsicht: rechte Außenkontur der Schale bis zum Ende der Seitenwand E, von dort über die
 * Stirnfläche der Seitenwand zur Mundecke und den Mundbogen um den Fokus, linke Seite gespiegelt; vorn schließt die Throat- bzw.
 * Flanschebene. (E gehört dazu: ohne E lief der Rand vom Beginn der geraden Außenwand schräg zur Mundecke, der Streifen über der
 * Seitenwand fehlte – Querrippen endeten zum Mund hin immer weiter vor der Außenkante.)
 */
export function deckFootprint(s, outline) {
  const right = outline;
  const arc = [];
  for (let i = 0; i <= 48; i++) {
    const phi = s.alpha2 * (1 - 2 * i / 48);
    arc.push([s.arcR * Math.sin(phi), s.zFocus + s.arcR * Math.cos(phi)]);
  }
  return [...right, ...arc, ...right.slice().reverse().map(([x, z]) => [-x, z])];
}

/**
 * Wandrippen zu einer Lösung auflösen (Draufsicht).
 * @param s        Lösung (Radialhorn)
 * @param spec     { side, thickness, height, ramps, cap, long, cross, nodes } – siehe wallRibSpec in geometry.js:
 *                 long: { count, start: { mode, value }, end: { mode, value }, split: { z, into, length } | null } | null
 *                 cross: { count, from, to, span } | null
 *                 nodes: [{ rib, s, spokes: [{ angle, length }], mirror, boss: { d, h, bore, depth } | null }]
 * @param outline  Außenkontur der Schale, rechte Seite [[x, z], …] (shellPlanOutline, ab der Flanschebene)
 * @param zShell   Beginn der Schale (Flanschdicke oder 0)
 * @returns {object | null}  { side, thickness, height, ramps, cap, zShell, ribs: [{ id, kind, path, free, form, range, rim, trunk? }], hosts: { id: path },
 *   bosses: [{ id, center, d, h, bore, depth }], nodes: [{ rib, s, ok }], missing: number } – Wege [[x, z], …] in mm; free: [Beginn, Ende]
 *   darf eine Rampe bekommen (Throat, Mund, Rand oder offenes Ende; nicht, wo die Rippe an eine andere oder einen Zylinder stößt);
 *   form/range: Weg als Formel (ribCurve) und Bereich des Stücks; rim: Ende auf dem Rand des Deckels; trunk: Ast einer Teilung, Kennung des Stamms
 */
export function resolveWallRibs(s, spec, outline, zShell = 0) {
  if (!s || s.round || s.oval || !spec || !(spec.thickness > 0) || !(spec.height > 0) || !outline?.length) return null;
  const footprint = deckFootprint(s, outline);
  const onDeck = p => p[1] >= zShell && insidePolygon(footprint, p);
  const zFirst = wavefrontAtAxis(s, -Infinity).zAxis, zMouth = s.zApex;
  const waveCache = new Map();
  const wave = z => { let w = waveCache.get(z); if (!w) waveCache.set(z, w = wavefrontAtAxis(s, z)); return w; };

  const ribs = [], hosts = {};
  const ribFrac = [];   // je Längsrippe (Wirt) f(z), für die Spanne der Querrippen

  // ---- Längsrippen
  let splitLength = null, splitInfo = null;
  const long = spec.long && spec.long.count >= 1 ? spec.long : null;
  if (long) {
    const n = Math.round(long.count);
    const zA = long.start.mode === "z" ? Math.min(Math.max(long.start.value, zFirst), zMouth - MIN_RUN) : zFirst;
    const zB = long.end.mode === "z" ? Math.min(Math.max(long.end.value, zA + MIN_RUN), zMouth) : zMouth;
    // Teilung höchstens am Fokus: davor ginge der Übergang auf die Strahlen nur mit Wendepunkt (splitPath)
    const zF = s.zFocus, wantSplit = long.split && long.split.into >= 2 ? long.split : null;
    const zSplit = wantSplit ? Math.min(wantSplit.z, zF) : null;
    if (wantSplit) splitInfo = { focus: zF, z: zSplit, limited: wantSplit.z > zF + 1e-6, blocked: !(zSplit > zA + MIN_RUN && zSplit < zB - MIN_RUN), inflections: [] };
    const split = wantSplit && !splitInfo.blocked ? { ...wantSplit, z: zSplit } : null;
    const k = split ? Math.round(split.into) : 1;
    const base = fractions(n), all = fractions(n * k);
    // Eingang geglättet: die Wellenfronten wechseln dort ihre Form (Traktrix, Klothoide/Kreisbogen, Gerade), ein Weg genau bei f·θ
    // hat Krümmungssprünge (≈ 2,6 → 4 → 5,4 → 0 /m) und wirkt eierig. Bis zum Beginn des geraden Bereichs zJ deshalb eine
    // quintische Hermite-Kurve: Ort, Richtung und Krümmung des Wellenfront-Wegs am Beginn, Ort, Richtung und Krümmung 0 am Strahl.
    const zJ = (() => {
      if (wave(zMouth).part !== "linear") return zA;
      if (wave(zA).part === "linear") return zA;
      let lo = zA, hi = zMouth;
      for (let it = 0; it < 40; it++) { const mid = (lo + hi) / 2; wave(mid).part === "linear" ? (hi = mid) : (lo = mid); }
      return hi;
    })();
    const longPoint = longPointOf(s, zA, zJ);
    const zs = split ? split.z : zB;
    const stations = (a, b) => {
      const m = Math.max(2, Math.ceil((b - a) / LONG_STEP));
      return Array.from({ length: m + 1 }, (_, i) => a + (b - a) * i / m);
    };
    // Querschnitt zur Seite (Flanke, mit Kehle bis zu deren Fuß): eine schräg aus dem Flansch laufende Rippe reicht so weit
    // hinein, dass ihre Stirnfläche ganz im Flansch liegt (sonst stünde sie samt Kehle auf einer Seite davor)
    const side = spec.thickness / 2 + edgesOf(spec.edges, spec.thickness).long.root;
    // Throat-Wellenfront liegt hinter der Ebene z = 0: bis dorthin (bzw. in den Flansch) verlängern, gerade in Richtung der Tangente
    // (ribCurve „long“ ebenso); ts: Parameter z der Punkte
    const throatExtension = (p, ts, f) => {
      if (long.start.mode === "z" || p.length < 2) return { p, ts };
      const [x0, z0] = p[0], D0 = longStart(longPoint, ts[0], f), slant = Math.abs(D0[0]) / Math.hypot(...D0);
      const target = zShell > 0 ? Math.max(0, zShell - THROAT_OVERLAP - side * slant) : 0, near = zShell + THROAT_OVERLAP;
      const tAt = z => ts[0] - (z0 - z) / D0[1], at = z => [x0 - D0[0] / D0[1] * (z0 - z), z];
      // dazu ein Punkt knapp hinter dem Beginn des Deckels: von dort übernimmt der Punkt im Flansch die Höhen
      if (!(z0 > target + 1e-9)) return { p, ts };
      const zs_ = [target, ...(z0 > near + 0.1 ? [near] : [])];
      return { p: [...zs_.map(at), ...p], ts: [...zs_.map(tAt), ...ts] };
    };
    // Beginn je Weg im Flansch: um die Schräglage an der Flanschfläche tiefer, damit die Stirnfläche ganz darin liegt
    const deckFrom = p => {
      if (!(zShell > 0) || p.length < 2) return zShell > 0 ? zShell - THROAT_OVERLAP : 0;
      const k = Math.min(Math.max(1, p.findIndex(q => q[1] >= zShell)), p.length - 1), [x0, z0] = p[k - 1], [x1, z1] = p[k];
      return Math.max(0, zShell - THROAT_OVERLAP - side * Math.abs(x1 - x0) / (Math.hypot(x1 - x0, z1 - z0) || 1));
    };
    const keepDeck = zMin => p => p[1] >= zMin - 1e-9 && (p[1] < zShell + 1 || insidePolygon(footprint, p));
    const trunkRaw = base.map(f => { const st = stations(zA, zs); return throatExtension(st.map(z => longPoint(z, f)), st, f); });
    const trunkPaths = trunkRaw.map(r => r.p), trunkTs = trunkRaw.map(r => r.ts);
    const longForm = f => ({ type: "long", f, zA, zJ });
    // Äste der Teilung erst nach den Stämmen: in dieser Reihenfolge entstehen die Körper im STEP, und OpenCascade vereint
    // die am Stamm deckungsgleich beginnenden Äste nur zuverlässig, wenn der Stamm schon am Horn ist (umgekehrt am Boden
    // eines Nutzerentwurfs 3 Körper statt einem)
    const branches = [];
    // Wirt j: der ganze Weg der Rippe j (alter Teil bis zs, dann der eigene)
    for (let j = 0; j < n * k; j++) {
      const parent = Math.floor(j / k), fp = base[parent], fc = all[j];
      ribFrac.push(z => z <= zs ? fp : fc);   // nur Rückfall für die Spanne der Querrippen (sonst über die Wege)
      let own = [], ownTs = [], branchForm = null;
      if (split) {
        // Richtung des Stamms am Aufteilungspunkt genau wie seine Formel (ribCurve, Differenz ±10⁻³ mm: Stamm und Ast stoßen im STEP
        // ohne Knick aneinander), Krümmung aus zentralen Differenzen über die Achsenstelle
        const d = 0.5, Pm = longPoint(Math.max(zA, zs - d), fp), P0 = longPoint(zs, fp), Pp = longPoint(zs + d, fp);
        const T0 = ribCurve(s, longForm(fp)).D(zs), h0 = Math.atan2(T0[0], T0[1]);
        const ha = Math.atan2(P0[0] - Pm[0], P0[1] - Pm[1]), hb = Math.atan2(Pp[0] - P0[0], Pp[1] - P0[1]);
        const k0 = (hb - ha) / ((dist(Pm, P0) + dist(P0, Pp)) / 2 || 1);
        const wEnd = wave(zMouth), F = [0, wEnd.zCenter], phi = fc * wEnd.halfAngle;
        const sp = splitPath(P0, h0, k0, F, phi, dist(F, longPoint(zB, fc)), Math.max(1, split.length));
        own = sp.points; ownTs = sp.ts;
        branchForm = { type: "branch", fp, zA, zJ, zs, g: sp.g, Q: sp.Q, phi };
        splitLength = Math.max(splitLength ?? 0, sp.length);
        if (sp.inflection) splitInfo.inflections.push(`L${j + 1}`);
      }
      const full = [...trunkPaths[parent], ...own.slice(1)];
      const run = splitRuns(full, keepDeck(deckFrom(trunkPaths[parent]))).sort((a, b) => b.path.length - a.path.length)[0];
      if (run) hosts[`L${j + 1}`] = run.path;
      if (split) {
        // neue Rippe ab kurz vor der Teilungsstelle, auf dem alten Weg
        const zBefore = Math.max(zA, zs - SPLIT_OVERLAP), before = longPoint(zBefore, fp);
        for (const r of splitRuns([before, ...own], keepDeck(deckFrom(trunkPaths[parent])), [false, true], true, ribCurve(s, branchForm), [zBefore - zs, ...ownTs],
          [false, long.end.mode !== "z"]))
          branches.push({ id: `L${j + 1}`, kind: "long", ...r, form: branchForm, trunk: `T${parent + 1}` });
      }
    }
    trunkPaths.forEach((p, i) => {
      const form = longForm(base[i]);
      // Rand: Throat-Ebene (ohne Flansch; mit Flansch reicht die Rippe absichtlich hinein) und Mund
      const rim = [long.start.mode !== "z" && !(zShell > 0), !split && long.end.mode !== "z"];
      for (const r of splitRuns(p, keepDeck(deckFrom(p)), [true, !split], true, ribCurve(s, form), trunkTs[i], rim)) ribs.push({ id: split ? `T${i + 1}` : `L${i + 1}`, kind: "long", ...r, form });
    });
    ribs.push(...branches);
  }

  // ---- Querrippen: auf Wellenfronten, von Wand zu Wand oder zwischen den äußeren Längsrippen
  const cross = spec.cross && spec.cross.count >= 1 ? spec.cross : null;
  let crossZs = [];
  if (cross) {
    crossZs = crossAxes(cross, s);
    crossZs.forEach((z, i) => {
      const w = wave(z);
      // über die Seite verbunden: hinter der Innenwand gerade auf der Wandnormalen weiter (ribCurve). Auf dem Bogen träfe die Rippe die Außenkante
      // neben der Seitenrippe (5 mm bei Wand 26 mm) und schräg
      const joins = spec.flank?.connect && cross.span === "wall";
      const form = { type: "arc", R: w.radius, zc: w.zCenter, ...(joins ? { th: w.halfAngle } : {}) }, curve = ribCurve(s, form);
      let psi;
      if (cross.span === "ribs" && ribFrac.length >= 2) {
        // bis zur Mittellinie der äußeren Längsrippen: Winkel, unter dem ihr Weg den Bogen kreuzt (im Eingang geglättet, nicht f·θ)
        const crossing = path => {
          for (let q = 0; q + 1 < path.length; q++) {
            const ra = dist(path[q], [0, w.zCenter]), rb = dist(path[q + 1], [0, w.zCenter]);
            if ((ra - w.radius) * (rb - w.radius) > 0 || ra === rb) continue;
            const p = lerp2(path[q], path[q + 1], (w.radius - ra) / (rb - ra));
            return Math.abs(Math.atan2(p[0], p[1] - w.zCenter));
          }
          return null;
        };
        const ids = Object.keys(hosts).filter(id => id.startsWith("L"));
        const angles = [ids[0], ids.at(-1)].map(id => crossing(hosts[id])).filter(a => a !== null);
        psi = angles.length ? Math.max(...angles) : Math.max(Math.abs(ribFrac[0](z)), Math.abs(ribFrac.at(-1)(z))) * w.halfAngle;
      }
      else {
        // bis zur Außenkontur: ψ über θ hinaus, bis der Punkt die Grundfläche verlässt
        // obere Grenze sicher außerhalb: auf dem Bogen eine Vierteldrehung weiter, auf der Geraden neben der breitesten Stelle der Grundfläche
        const beside = () => { const [x] = curve.P(w.halfAngle), [dx] = curve.D(w.halfAngle); return Math.max(0, Math.max(...footprint.map(p => p[0])) - x) / dx; };
        let lo = w.halfAngle * 0.5, hi = joins ? w.halfAngle + beside() : Math.min(Math.PI * 0.95, w.halfAngle + Math.PI / 2);
        if (!onDeck(curve.P(lo))) lo = 0;
        for (let it = 0; it < 40; it++) { const mid = (lo + hi) / 2; onDeck(curve.P(mid)) ? (lo = mid) : (hi = mid); }
        psi = hi + 1e-3;   // knapp darüber: der Rand wird beim Beschneiden genau gesucht
      }
      const steps = Math.max(4, Math.ceil(2 * psi * w.radius / ARC_STEP));
      const even = Array.from({ length: steps + 1 }, (_, q) => -psi + 2 * psi * q / steps);
      // der Beginn des geraden Stücks ist ein Punkt des Wegs (statt eines gleichmäßigen, der auf ihn fällt)
      const angles = joins && psi > w.halfAngle ? [...even.filter(p => Math.abs(Math.abs(p) - w.halfAngle) > 1e-6), -w.halfAngle, w.halfAngle].sort((p, q) => p - q) : even;
      const path = angles.map(curve.P);
      // zwischen den Längsrippen bzw. über die Seite verbunden: an beiden Enden angebunden (keine Rampe)
      const tied = (cross.span === "ribs" && ribFrac.length >= 2) || joins;
      const runs = splitRuns(path, onDeck, tied ? [false, false] : [true, true], !tied, curve, angles);
      const host = runs.sort((x, y) => y.path.length - x.path.length)[0];
      if (host) hosts[`Q${i + 1}`] = host.path;
      // über die Seite verbunden: die Rippe läuft als Ring über die Kante die Seite hinunter (ringOf)
      const connected = joins && spec.flank.height > 0;
      const corner = connected ? { side: spec.flank.height, r: Math.max(0, spec.flank.corner ?? 0) } : null;
      for (const r of runs) ribs.push({ id: `Q${i + 1}`, kind: "cross", ...r, form, ...(corner ? { corner, z } : tied ? {} : { rimZ: z }) });
    });
  }

  // ---- Kreuzungen von Längs- und Querrippen (Mittellinien der Wirte); Zylinder an allen oder ausgewählten
  const crossings = [];
  for (const [l, lp] of Object.entries(hosts).filter(([id]) => id.startsWith("L"))) {
    for (const [q, qp] of Object.entries(hosts).filter(([id]) => id.startsWith("Q"))) {
      const point = intersectPaths(lp, qp);
      if (point) crossings.push({ id: `${l}${q}`, point });
    }
  }
  const bosses = [], nodes = [];
  const addBoss = (center, boss, src) => {   // src: "cross" (Kreuzungen) oder Nummer des Knotens – wessen Höhenregler gilt
    if (!(boss?.d > 0)) return;
    const d = Math.max(boss.d, (boss.bore > 0 ? boss.bore : 0) + 2 * BOSS_MIN_WALL);
    if (bosses.some(b => dist(b.center, center) < (b.d + d) / 4)) return;   // schon einer an dieser Stelle
    bosses.push({ id: `Z${bosses.length + 1}`, center, d, h: boss.h, bore: boss.bore > 0 ? boss.bore : 0, depth: boss.depth, src });
  };
  const xb = spec.crossBosses;
  if (xb) {
    // dicht beieinander liegende Kreuzungen (Äste einer Teilung kreuzen dieselbe Querrippe nebeneinander) teilen sich einen
    // Zylinder in ihrer Mitte – sonst säße er an der zuerst gefundenen
    const near = Math.max(xb.boss?.d ?? 0, 0) / 2, groups = [];
    for (const c of crossings.filter(c => xb.all || xb.ids.includes(c.id))) {
      const g = groups.find(g => g.some(p => dist(p, c.point) < near));
      g ? g.push(c.point) : groups.push([c.point]);
    }
    for (const g of groups) addBoss([0, 1].map(i => g.reduce((sum, p) => sum + p[i], 0) / g.length), xb.boss, "cross");
  }

  // ---- Abzweige und Zylinder an Knoten
  let missing = 0;
  for (const [i, node] of (spec.nodes ?? []).entries()) {
    const host = hosts[node.rib];
    if (!host) { missing++; nodes.push({ rib: node.rib, s: node.s, ok: false }); continue; }
    const total = cumulative(host).at(-1);
    const { point, dir } = along(host, node.s);
    nodes.push({ rib: node.rib, s: Math.min(Math.max(node.s, 0), total), length: total, ok: true, point });
    const normal = [dir[1], -dir[0]];
    for (const sp of node.spokes ?? []) {
      for (const sign of node.mirror ? [1, -1] : [1]) {
        if (!(sp.length > 0)) continue;
        const a = sign * sp.angle * Math.PI / 180;
        const d = [Math.cos(a) * dir[0] + Math.sin(a) * normal[0], Math.cos(a) * dir[1] + Math.sin(a) * normal[1]];
        const steps = Math.max(1, Math.ceil(sp.length / SPOKE_STEP));
        const us = Array.from({ length: steps + 1 }, (_, q) => sp.length * q / steps);
        const path = us.map(u => [point[0] + d[0] * u, point[1] + d[1] * u]), form = { type: "line", P0: point, d };
        for (const r of splitRuns(path, onDeck, [false, true], true, ribCurve(s, form), us)) ribs.push({ id: `${node.rib}.${i + 1}`, kind: "spoke", ...r, form });
      }
    }
    if (node.boss) addBoss(point, node.boss, i);
  }

  // ---- Rippen enden in der Wand der Zylinder (die Bohrung bleibt frei)
  let cut = ribs;
  if (bosses.length) {
    const t = spec.thickness;
    const radius = b => {
      const R = b.d / 2, r = b.bore / 2;
      // Stirn der Rippe zwischen Bohrung und Außenwand; die Ecken (± t/2) sollen noch in der Wand liegen
      const c = r > 0 ? r + 0.35 * (R - r) : 0.5 * R;
      return Math.min(c, Math.sqrt(Math.max(0, R * R - t * t / 4)) - 0.05);
    };
    for (const b of bosses) b.cut = Math.max(0, radius(b));
    const keep = p => bosses.every(b => dist(p, b.center) >= b.cut);
    // whole: Lage des Stücks auf der ungeschnittenen Rippe – für Rampen, die durch die Zylinder hindurch gemessen werden;
    // ends: welche Enden des Stücks die der ganzen Rippe sind (hier bekannt; aus der Länge zurückgerechnet ging es verloren, sobald ein Ende am
    // Zylinder verschoben war, fitEnds: der verbundenen Rippe fehlte die Seite, 2026-12-26)
    cut = ribs.flatMap(r => {
      const length = cumulative(r.path).at(-1);
      return splitRuns(r.path, keep, r.free, false, ribCurve(s, r.form), r.ts, r.rim).map(x => ({
        ...r, ...x, free: [x.free[0], x.free[1]], whole: { length, offset: arcPosition(r.path, x.path[0]), free: r.free, ends: [x.ts[0] === r.ts[0], x.ts.at(-1) === r.ts.at(-1)] },
      }));
    });
  }

  // ---- Seitenwände (flank-ribs.js)
  const flank = spec.flank ? resolveFlankRibs(s, spec.flank, outline, cross ? {
    zs: crossZs, span: cross.span, top: spec.side !== "bottom", bottom: spec.side !== "top",
  } : null) : null;

  return {
    side: spec.side, thickness: spec.thickness, height: spec.height, ramps: rampsOf(spec.ramps), edges: edgesOf(spec.edges, spec.thickness), cap: spec.cap ?? null, normal: !!spec.normal, bossNormal: !!spec.normal && !!spec.bossNormal, zShell, flank,
    splitLength, split: splitInfo,
    // form/range: Weg als Formel (ribCurve) und Bereich des Stücks darauf – für den STEP aus den Formeln
    ribs: cut.map(({ ts, ...r }) => ({ ...r, range: [ts[0], ts.at(-1)] })), hosts: Object.fromEntries(Object.entries(hosts).map(([id, p]) => [id, { path: p, length: cumulative(p).at(-1) }])),
    bosses, nodes, missing, crossings,
  };
}

/** Umrisse der Rippen in der Draufsicht (Zeichnung, DXF, PDF): je Rippe { left, right }, Zylinder als Kreise. */
export function wallRibOutlines(resolved) {
  if (!resolved || resolved.mantle) return { ribs: [], bosses: [] };   // Rippen auf dem Mantel: ohne Draufsicht
  return {
    ribs: [...resolved.ribs.map(r => plateOutline(r.path, resolved.thickness)), ...flankOutlines(resolved.flank, resolved.thickness, !(resolved.zShell > 0))],
    bosses: resolved.bosses.map(b => ({ center: b.center, r: b.d / 2, bore: b.bore / 2 })),
  };
}

// ---------------------------------------------------------------------------------------------
// Körper

/**
 * Höhe über die Lauflänge mit Rampen an Beginn und Ende: Faktor 0 … 1 je Punkt. Rampen nur an Enden, die nicht an einer anderen
 * Rippe oder einem Zylinder hängen (free); reichen beide zusammen über die Rippe hinaus, werden sie anteilig gekürzt und treffen
 * sich in voller Höhe – eine Rampe allein darf über die ganze Länge gehen.
 */
/**
 * Rampen je Rippenart: { long: { start, end, through, shape }, cross: { … } } – Längen [mm], fehlend oder ≤ 0 = keine Rampe;
 * through: über die ganze Rippe gemessen, Zylinder schneiden nur aus (sonst endet die Rampe am Zylinder); shape: Form
 * (RAMP_SHAPES: linear, Kreisbogen mit Radius = Länge, Viertelellipse Länge × Rippenhöhe); flush: auf der gerundeten Außenkante bis bündig
 * zur Seitenwand (rib-corner.js).
 */
function rampsOf(ramps) {
  const len = v => v > 0 ? v : 0;
  const one = r => ({ start: len(r?.start), end: len(r?.end), through: !!r?.through, flush: !!r?.flush, shape: RAMP_SHAPES.includes(r?.shape) ? r.shape : "linear" });
  return { long: one(ramps?.long), cross: one(ramps?.cross) };
}


/**
 * Verrundete Kanten je Rippenart: { long, cross, flank: { head, root } } – Kopfradius (höchstens halbe Dicke: vollrund) und
 * Wurzelradius (Kehle zur Wand) [mm], fehlend oder ≤ 0 = scharfkantig. Querrippen und Abzweige nutzen cross, Ringe über die
 * Kante ebenso; die Seitenwände flank.
 */
function edgesOf(edges, thickness) {
  const one = e => ({ head: e?.head > 0 ? Math.min(e.head, thickness / 2) : 0, root: e?.root > 0 ? e.root : 0 });
  return { long: one(edges?.long), cross: one(edges?.cross), flank: one(edges?.flank) };
}

/**
 * Höhenfaktor je Punkt. whole (optional): das Stück liegt ab offset auf einer längeren Rippe – Länge, Lage und freie
 * Enden gelten dann für diese (Rampe durch Zylinder hindurch).
 */
function taperFactors(path, free, rampStart, rampEnd, whole = null, shape = "linear", H = 1) {
  const offset = whole ? whole.offset : 0;
  const cum = cumulative(path).map(a => a + offset), total = whole ? whole.length : cum.at(-1);
  if (whole) free = whole.free;
  let Ls = free[0] ? rampStart : 0, Le = free[1] ? rampEnd : 0;
  if (Ls + Le > total) { const k = total / (Ls + Le); Ls *= k; Le *= k; }
  return cum.map(a => Math.max(0, Math.min(rampShape(shape, a, Ls, H), rampShape(shape, total - a, Le, H))));
}

/**
 * Abstand rho der Rippenstirn vom Kreuzungspunkt eines Zylinders: auf halber Höhe hm; in jeder Höhe liegen ihre Ecken im Mantel, vor der
 * Bohrung bleibt BORE_GAP. np, ny: Wandnormale (Draufsicht, senkrecht) gekippter Rippen am senkrechten Zylinder, sonst [0, 0], 1; dir: vom
 * Kreuzungspunkt zur Rippe; root: Kehlradius; fits: die volle Kehle passt in den Mantel. Netz (fitEnds) und STEP (brep/zylinder.js).
 */
export function bossEndReach({ boss: b, t, hm, np, ny, dir, ring, root: rW }) {
  // Ringe neigen sich nicht entlang der Rippe (lean 0): ihre Stirn bleibt längs an der Stelle
  const a = ring ? 0 : np[0] * dir[0] + np[1] * dir[1], q = np[1] * dir[0] - np[0] * dir[1];
  const R = b.d / 2 - 0.05, r = b.bore / 2;
  const inside = (h, w) => { const d = h - hm; return Math.sqrt(Math.max(0, R * R - (Math.abs(d * q) + w) ** 2)) - d * a; };
  let lo = 0.2, hi = Infinity;
  for (let i = 0; i <= 8; i++) {
    const h = 2 * hm * i / 8, d = h - hm, lat = Math.abs(d * q);
    hi = Math.min(hi, inside(h, t / 2));
    if (r > 0 && h * ny >= b.h - b.depth - 0.5) {
      const lm = Math.max(0, lat - t / 2);
      lo = Math.max(lo, Math.sqrt(Math.max(0, (r + BORE_GAP) ** 2 - lm * lm)) - d * a);
    }
  }
  // Kehle: ihr Fuß (± (t/2 + rW)) auf der Fläche; passt die volle nicht: so tief wie möglich
  const hiRoot = rW > 0 ? Math.min(hi, inside(0, t / 2 + rW)) : hi, fits = lo <= hiRoot, top = fits ? hiRoot : hi;
  return { rho: fits ? Math.min(top, Math.max(lo, b.cut)) : lo > hi ? lo : Math.min(lo, hi), a, q, R, fits };
}

/**
 * Wandrippen als eigene geschlossene Körper (Rippen: ebene Platten; Zylinder mit Bohrung).
 * @param resolved   resolveWallRibs-Ergebnis
 * @param outerTris  Dreiecke des Außenkörpers der Schale
 * @param wall       Wandstärke [mm]
 * @param edgeRound  z ↦ Radius der äußeren Längskante an der Wellenfront mit Achsenstelle z [mm] (Kantenradius, runder
 *                   Throat, Mundverrundung); ohne: aus dem Netz gemessen (Deckel voll hoch)
 * @param cornerRound z ↦ davon der Eckradius aus rundem Throat bzw. Mundverrundung [mm]; dort folgen freie Enden der Querrippen der Rundung
 * @param wallRound  dasselbe am Punkt der Innenwand mit der Achsenstelle z (Seitenrippen)
 * @returns {{ surfaces: object[], overlap: number, count: number, bosses: number, volume: number, limitedBores: number, droppedBosses: number,
 *   bossShort: { src, need, over }[] }}  bossShort: Zylinder, über die Rippen hinausragen, je Höhenregler (src): nötige Höhe, größter Überstand
 *   surfaces: Rippen (section "wandrippen", rib: true, faces eben) und Zylinder (body: Kennung, Flächen wie die Schale);
 *   overlap: Volumen [mm³], das doppelt im Netz steckt (Einbettung in die Wand, Kreuzungen, Abzweige, Zylinder);
 *   volume: Werkstoff, den die Rippen der Schale hinzufügen [mm³]
 */
export function wallRibBodies(resolved, outerTris, wall, edgeRound = null, cornerRound = null, wallRound = null) {
  const none = { surfaces: [], overlap: 0, count: 0, bosses: 0, volume: 0, limitedBores: 0, droppedBosses: 0, bossShort: [] };
  if (!resolved || !(wall > 0)) return none;
  const probe = heightIndex(outerTris);
  const e = Math.min(EMBED_MAX, EMBED_FRACTION * wall);
  const H = resolved.height, t = resolved.thickness, cap = resolved.cap;
  const sides = resolved.side === "top" ? [1] : resolved.side === "bottom" ? [-1] : [1, -1];
  // u: Höhe nach außen (Deckel +h, Boden −h); null, wo kein Deckel ist
  const surfaceU = (sign, x, z) => { const hs = probe(x, z); return hs ? (sign > 0 ? hs.top : -hs.bottom) : null; };
  const surfaces = [], columns = new Map();   // Raster: Zelle → { top, surf } (u), je Seite
  let bodyVolume = 0, count = 0, bossCount = 0, limitedBores = 0, droppedBosses = 0;
  const bossShort = new Map();

  const mark = (sign, key, top, surf) => {
    const c = columns.get(key);
    if (!c) columns.set(key, { top, surf });
    else if (top > c.top) c.top = top;
  };
  const cellKey = (sign, i, j) => `${sign}:${i}:${j}`;
  // Steigung der Fläche in x und z (u-Raum) an (x, z), u0: Fläche dort
  const slopeAt = (sign, x, z, u0) => [
    slopeOf(surfaceU(sign, x - TILT_PROBE, z), u0, surfaceU(sign, x + TILT_PROBE, z), TILT_PROBE),
    slopeOf(surfaceU(sign, x, z - TILT_PROBE), u0, surfaceU(sign, x, z + TILT_PROBE), TILT_PROBE),
  ];

  // Über die Seite verbundene Querrippe (Ring um das Horn): EIN Körper je Seite (oben/unten) mit einer Außenkontur. Die
  // Wellenfront trifft die Wand senkrecht, die Rippe läuft deshalb ab der Innenwand gerade und um Hs über die Außenwand hinaus. Dort
  // reicht sie senkrecht bis zur Achshöhe (der Körper der anderen Seite schließt an, OV Überlapp) bzw. bei „nur oben“ bis
  // knapp über die andere Kante. Ihre Oberkante ist die Kantenrundung der Schale (Radius re), um Hs nach außen versetzt und
  // um H − Hs nach oben verschoben: ein Bogen mit Ro = re + Eckradius, oben waagerecht auf Deckel + H, außen senkrecht bei Hs.
  // Höhe des Rings über ref im Abstand dOut von der Wand (negativ: über dem Deckel)
  const arc = (end, dOut) => {
    const u = dOut + end.Ro - end.Hs;
    return u <= 0 ? H : H - end.Ro + Math.sqrt(Math.max(0, end.Ro * end.Ro - u * u));
  };
  const ringOf = (rib, sign) => {
    const cum = cumulative(rib.path), len = cum.at(-1);
    // Enden als Eck- und Seitenstück (ringEnd): mit verrundeten Kanten und senkrecht zur Wand (die Ecke dreht die Rippe von der
    // Normalen des Deckels zu der der Seite; als ein Körper mit senkrechter Seite müsste sie sich davor aufrichten – sichtbar als
    // Eiern vor der Kante)
    const ed = resolved.edges?.[rib.kind === "long" ? "long" : "cross"], roundEnd = resolved.normal || (!!ed && (ed.root > 0 || ed.head > 0));
    const Hs = rib.corner.side;
    const ends = [0, 1].map(end => {
      if (rib.whole && !rib.whole.ends[end]) return null;   // Stück endet an einem Zylinder
      const at = d => along(rib.path, end === 0 ? d : len - d).point;
      const p0 = rib.path[end === 0 ? 0 : rib.path.length - 1], p1 = at(1);
      const l = dist(p0, p1) || 1, dir = [(p0[0] - p1[0]) / l, (p0[1] - p1[1]) / l];   // nach außen
      let re = edgeRound ? edgeRound(rib.z) : null;
      const ref = surfaceU(sign, ...at(Math.max(2 * wall, (re ?? wall) + wall + 2)));
      if (ref === null) return null;
      if (re === null) {   // ohne Vorgabe: gemessen, ab wo der Deckel voll hoch ist
        const full = d => { const u = surfaceU(sign, ...at(d)); return u !== null && u >= ref - FULL_TOL; };
        let lo = 0, hi = 2 * wall;
        for (let it = 0; it < BISECTIONS; it++) { const mid = (lo + hi) / 2; full(mid) ? (hi = mid) : (lo = mid); }
        re = full(0) ? 0 : hi;
      }
      const Ro = re + Math.min(rib.corner.r, Hs);
      // unten: Achshöhe (Gegenstück von der anderen Seite) bzw. knapp über der anderen Kante
      let low = -RING_OVERLAP;
      if (resolved.side !== "both") {
        const other = surfaceU(-sign, ...at(wall + 1));
        low = other === null ? -RING_OVERLAP : -Math.max(RING_OVERLAP, other - re - END_GAP);
      }
      // verrundet: das Deckelstück endet, wo die Kantenrundung beginnt (rv, mindestens e + 1 vor der Wand), dort Ecke und Seite
      const rv = roundEnd ? Math.max(re, e + 1) : null;
      // dazu der Weg vom Ende des Deckelstücks bis zur Außenkontur (nach außen, ohne den Endpunkt des Deckelstücks): Ecke und
      // Seite folgen ihm, ist der Ring gebogen (gerade weitergeführt standen sie um den Stich des Bogens seitlich versetzt)
      const curve = rv === null ? null : rib.path.map((p, k) => ({ p, s: end === 0 ? cum[k] : len - cum[k] }))
        .filter(c => c.s < rv - 1e-6).sort((x, y) => y.s - x.s).map(c => c.p);
      return { re, ref, Ro, Hs, dir, p0, low, reach: re + 2, rv, curve };
    });
    // Weg: an den Enden dicht (Bogen), dazu die Verlängerung über die Wand
    const pts = [];
    const ext = end => {
      const e2 = ends[end];
      if (!e2) return [];
      const n = Math.max(2, Math.ceil(Hs / RING_STEP));
      return Array.from({ length: n }, (_, i) => ({ p: [e2.p0[0] + e2.dir[0] * Hs * (i + 1) / n, e2.p0[1] + e2.dir[1] * Hs * (i + 1) / n], dOut: Hs * (i + 1) / n, end: e2 }));
    };
    pts.push(...ext(0).reverse());
    for (let k = 0; k < rib.path.length; k++) {
      const a = cum[k], d0 = a, d1 = len - a;
      const near = (ends[0] && d0 < ends[0].reach + e + 1) || (ends[1] && d1 < ends[1].reach + e + 1);
      if (k > 0 && near) {   // im Bogenbereich dicht
        const m = Math.max(1, Math.ceil((cum[k] - cum[k - 1]) / RING_STEP));
        for (let i = 1; i < m; i++) {
          const q = cum[k - 1] + (cum[k] - cum[k - 1]) * i / m;
          pts.push({ p: lerp2(rib.path[k - 1], rib.path[k], i / m), a: q });
        }
      }
      pts.push({ p: rib.path[k], a });
    }
    // verrundet: ein Punkt genau am Ende des Deckelstücks
    for (const a of [ends[0]?.rv, ends[1]?.rv != null ? len - ends[1].rv : null]) {
      if (a == null || !(a > 0 && a < len) || pts.some(q => q.a !== undefined && Math.abs(q.a - a) < 1e-6)) continue;
      const i = pts.findIndex(q => q.a !== undefined && q.a > a);
      const q = { p: along(rib.path, a).point, a };
      if (i < 0) pts.push(q); else pts.splice(i, 0, q);
    }
    pts.push(...ext(1));
    // Abstand zur Wand für die Deckelpunkte
    for (const q of pts) if (q.end === undefined) {
      const c0 = ends[0] ? q.a : Infinity, c1 = ends[1] ? len - q.a : Infinity;
      if (c0 <= c1 && ends[0]) { q.dOut = -c0; q.end = ends[0]; }
      else if (ends[1]) { q.dOut = -c1; q.end = ends[1]; }
      else q.end = null;
    }
    return { pts, ends };
  };

  // Freie Enden der Querrippen auf der Kantenrundung (runder Throat, Mundecken), ohne „Verbinden“: das Deckelstück endet, wo die Rundung
  // beginnt (rv vor der Außenkontur), der Rest folgt ihr bis kurz vor ihre Mitte (DECK_END) – senkrecht zur Wand, Höhe entlang der
  // Flächennormalen. whole: Lauflängen für die Rampen, auf der Rundung entlang der Fläche gezählt
  const zFlange = resolved.zShell > 0 ? resolved.zShell : 0;
  const wrapOf = (rib, sign) => {
    const same = { rib, wraps: [null, null], whole: w => w };
    if (rib.rimZ === undefined || !edgeRound || !(cornerRound?.(rib.rimZ) > 0)) return same;
    const re = edgeRound(rib.rimZ), cum = cumulative(rib.path), len = cum.at(-1);
    if (re < e + 1) return same;   // Rundung kleiner als die Einbettung: kein eigener Mittelpunkt, Ende wie an scharfer Kante
    // Enden an der Throat-Ebene bzw. im Flansch liegen nicht auf der Außenkontur
    const rims = [0, 1].map(end => rib.free[end] && rib.path[end === 0 ? 0 : rib.path.length - 1][1] > zFlange + 1e-3), n = rims.filter(Boolean).length, rv = Math.min(re, (len - MIN_RUN) / n);
    if (!n || rv < re / 2) return same;   // das Stück beginnt erst auf der Rundung (Zylinder dort)
    // Länge der Rippe auf der Rundung: entlang der Fläche bis zum stumpfen Ende, bündig quer zur Seitenwand
    const cr = resolved.ramps.cross, flushAt = end => cr.flush && (end === 0 ? cr.start : cr.end) > 0, arcOf = (end, r) => flushAt(end) ? r : (Math.PI / 2 - DECK_END) * r;
    const wraps = rims.map((rim, end) => {
      if (!rim) return null;
      const at = d => along(rib.path, end === 0 ? d : len - d).point, p0 = at(0), p1 = at(1), l = dist(p0, p1) || 1;
      const ref = surfaceU(sign, ...at(Math.min(rv + 1, n === 2 ? len / 2 : len)));
      if (ref === null) return null;
      const curve = rib.path.map((p, k) => ({ p, s: end === 0 ? cum[k] : len - cum[k] })).filter(c => c.s < rv - 1e-6).sort((x, y) => y.s - x.s).map(c => c.p);
      return { rv, ref, curve, dir: [(p0[0] - p1[0]) / l, (p0[1] - p1[1]) / l], arc: arcOf(end, rv), flush: flushAt(end) };
    });
    if (rims.some((rim, end) => rim && !wraps[end])) return same;
    const a = wraps[0] ? rv : 0, b = len - (wraps[1] ? rv : 0), arcs = wraps.map(w => w?.arc ?? 0);
    const path = [along(rib.path, a).point, ...rib.path.filter((_, k) => cum[k] > a + 1e-6 && cum[k] < b - 1e-6), along(rib.path, b).point];
    // auf der ganzen Rippe (Rampen durch Zylinder) sind beide Enden gleich lang gekürzt
    const both = rib.whole?.free ?? rib.free, cutAt = end => both[end] ? rv : 0, arcAt = end => both[end] ? arcOf(end, rv) : 0;
    const full = w => ({ free: w.free, offset: w.offset + a - cutAt(0) + arcAt(0), length: w.length - cutAt(0) - cutAt(1) + arcAt(0) + arcAt(1) });
    const own = { free: rib.free, offset: arcs[0], length: b - a + arcs[0] + arcs[1] };
    const whole = w => w ? full(w) : own;
    for (const [end, w] of wraps.entries()) if (w) w.rest = (ramps => ramps.length - arcs[end])(resolved.ramps.cross.through && rib.whole ? full(rib.whole) : own);
    return { rib: { ...rib, path }, wraps, whole };
  };

  // Rampe und Beginn (Winkel lo) der Rippe auf der Rundung an einem Ende; zu lange Rampen anteilig gekürzt wie in taperFactors
  const endRamp = (rib, w, end) => {
    const r = resolved.ramps.cross, own = { length: end === 0 ? r.start : r.end, shape: r.shape }, total = w.arc + w.rest;
    const other = rib.free[1 - end] || (r.through && rib.whole?.free[1 - end]) ? (end === 0 ? r.end : r.start) : 0;
    if (own.length + other > total) own.length *= total / (own.length + other);
    const gap = rampGap(own, H);
    return { own, lo: w.flush ? Math.acos(Math.max(-1, 1 - gap / w.rv)) : DECK_END + gap / w.rv };
  };
  // Deckel- bzw. Bodenrippe an der Wellenfront z: Punkt und Richtung an der Außenkontur (rechts), Beginn auf der Rundung [rechts, links]
  const mate = (z, sign) => {
    if (!sides.includes(sign)) return null;
    let line = null;
    const lo = [1, -1].map(m => {
      for (const rib of resolved.ribs) {
        if (rib.rimZ === undefined || Math.abs(rib.rimZ - z) > 1e-6) continue;
        for (const [end, w] of wrapOf(rib, sign).wraps.entries()) {
          if (!w) continue;
          const p = rib.path[end === 0 ? 0 : rib.path.length - 1];
          if (Math.sign(p[0]) !== m) continue;
          if (m > 0) line = { P: p, N: w.dir };
          const at = endRamp(rib, w, end).lo;
          return at < Math.PI / 2 - 1e-3 && (cap === null || cap > w.ref + CAP_FLUSH) ? at : null;
        }
      }
      return null;
    });
    return line && { line, lo };
  };

  // Seitenwände zuerst: ihre Zylinder an den Kreuzungen mit dem Ring sparen diesen aus
  const flank = flankRibBodies(resolved.flank, probe, wall, { thickness: t, embed: e, cap, edgeRound, cornerRound, wallRound, normal: resolved.normal, edges: resolved.edges?.flank, throatPlane: !(resolved.zShell > 0), mate });
  let ringAdded = 0;   // Werkstoff der Ringe über der Wand (außerhalb des Rasters)
  // Ring über die Kante: Ketten je Hälfte (Deckelstück mit Ecken und Seiten), startKey/endKey: Ende an der Achshöhe, an dem die
  // Kette der anderen Hälfte anschließt
  const links = [...flank.links];
  const stationsOf = sec => { const pl = stationPlaces(sec.path, sec.rows, sec.map); return sec.rows.map((row, k) => ({ row, width: t, place: pl[k] })); };
  // Querrichtung einer Zeilenfolge an die vorige Zeile angleichen: die Stücke eines Rings haben je eigene Rahmen (am hinteren
  // Ende ist die Ecke quer gegen das Deckelstück gespiegelt) – sonst läge Profilpunkt k am Stoß auf der Gegenseite, das Band
  // verdrehte sich. Gespiegelt: Kehle und Kopf tauschen die Seiten, die Lage nimmt −o
  const mirrorStation = st => ({ ...st, row: { ...st.row, ...(st.row.root ? { root: [st.row.root[1], st.row.root[0]] } : {}), ...(st.row.head ? { head: [st.row.head[1], st.row.head[0]] } : {}) }, place: (o, h) => st.place(-o, h) });
  const aligned = (prev, list) => {
    if (!prev || !list.length) return list;
    // Richtungen vergleichen, nicht Punkte: die Höhe zählt je Stück von einem anderen Bezug, gekippt verschob das die Punkte quer
    const across = s => { const h = (s.row.top + s.row.bottom) / 2, a = s.place(t / 2, h), b = s.place(-t / 2, h); return a.map((v, i) => v - b[i]); };
    const p = across(prev), q = across(list[0]);
    return p[0] * q[0] + p[1] * q[1] + p[2] * q[2] < 0 ? list.map(mirrorStation) : list;
  };
  for (const sign of sides) {
    // Zylinder bei senkrecht zur Wand gekippten Rippen: beide Mittelebenen enthalten die Wandnormale im Kreuzungspunkt, die
    // Mittelfasern kreuzen sich auf halber Rippenhöhe auf ihr. Standard: Zylinder senkrecht, die Achse durch diesen Punkt
    // (np: Normale in der Draufsicht, ny: senkrechter Anteil, hm: halbe Höhe); bossNormal: Achse entlang der Normalen durch den
    // Fußpunkt – die Stirn der Rippen liegt dann in jeder Höhe gleich weit von ihr (wie bei senkrechten Rippen: np = 0)
    const axes = resolved.bosses.map(b => {
      const [cx, cz] = b.center, uc = surfaceU(sign, cx, cz);
      if (uc === null) return { center: b.center, np: [0, 0], ny: 1, hm: H / 2, ribs: [] };
      const tilted = resolved.normal && !resolved.bossNormal;
      const [sx, sz] = tilted ? slopeAt(sign, cx, cz, uc) : [0, 0], l = Math.hypot(1, sx, sz), ny = 1 / l;
      const top = cap === null ? H : Math.min(H, (cap - uc - t / 2 * Math.sqrt(Math.max(0, 1 - ny * ny))) / ny);
      const hm = Math.max(0, top) / 2;
      return { center: [cx - hm * sx / l, cz - hm * sz / l], np: [-sx / l, -sz / l], ny: tilted ? ny : 1, hm, ribs: [] };
    });
    // Rippenenden an Zylindern: auf halber Höhe im Abstand cut von der Achse, aber in jeder Höhe in der Wand des Zylinders (die
    // Ecken ± t/2 innerhalb des Mantels), mit Kehle tief genug, dass ihr Fuß im Mantel liegt (sonst endete sie davor – sie wurde
    // bisher zum Mantel hin flach ausgeblendet und hörte sichtbar auf), und von der Bohrung frei; geht das nicht, bleibt die
    // Bohrung frei und die Kehle wird an der Stirn flach (endFade). Gekippte Rippen am senkrechten Zylinder: die Stirn wandert
    // mit der Höhe (quer um tilt, mit Neigung längs auch entlang der Rippe)
    const fitEnds = rib => {
      const endFade = [1, 1];
      if (!resolved.bosses.length) return { ...rib, endFade };
      const edge = resolved.edges?.[rib.kind === "long" ? "long" : "cross"], rW = edge?.root > 0 ? edge.root : 0;
      let path = rib.path, whole = rib.whole;
      for (const end of [0, 1]) {
        if (rib.free[end]) continue;
        const E = end === 0 ? path[0] : path.at(-1);
        const bi = resolved.bosses.findIndex(b => Math.abs(dist(E, b.center) - b.cut) < 0.05), ax = axes[bi];
        if (bi < 0) continue;
        const b = resolved.bosses[bi], C = b.center, rho0 = dist(E, C);
        if (!(rho0 > 1e-6)) continue;
        const dir = [(E[0] - C[0]) / rho0, (E[1] - C[1]) / rho0];
        const { rho, a, q, R, fits } = bossEndReach({ boss: b, t, hm: ax.hm, np: ax.np, ny: ax.ny, dir, ring: !!rib.corner, root: rW });
        if (!fits && rW > 0) {
          const d = -ax.hm, w = Math.sqrt(Math.max(0, R * R - (rho + d * a) ** 2)) - Math.abs(d * q);
          endFade[end] = Math.max(MIN_FIT, Math.min(1, (w - t / 2) / rW));
        }
        if (Math.abs(rho - rho0) < 1e-6) continue;
        const pts = end === 0 ? path : [...path].reverse(), proj = p => (p[0] - C[0]) * dir[0] + (p[1] - C[1]) * dir[1];
        let j = 1;
        while (j < pts.length - 1 && proj(pts[j]) <= rho + 0.01) j++;
        if (proj(pts[j]) <= rho + 0.01) continue;   // Stück zu kurz
      const moved = [[C[0] + rho * dir[0], C[1] + rho * dir[1]], ...pts.slice(j)];
        path = end === 0 ? moved : moved.reverse();
        if (end === 0 && whole) whole = { ...whole, offset: whole.offset + rho - rho0 };
      }
      return { ...rib, path, whole, endFade };
    };
    resolved.ribs.forEach((ribIn, ri) => {
      const { rib: rib0, wraps, whole: wrapWhole } = wrapOf(fitEnds(ribIn), sign);
      const ring = rib0.corner ? ringOf(rib0, sign) : null;
      const ramp = resolved.ramps[rib0.kind === "long" ? "long" : "cross"];   // Abzweige wie Querrippen
      // gebogene Rampe: an den Enden dicht abtasten (der Bogen steht am Ende senkrecht)
      const curved = !ring && ramp.shape !== "linear" && (ramp.start > 0 || ramp.end > 0);
      const rib = ring ? { ...rib0, path: ring.pts.map(q => q.p) } : curved ? { ...rib0, path: densifyEnds(rib0.path, Math.max(ramp.start, ramp.end) + 1) } : rib0;
      const normals = pathNormals(rib.path);
      const ringCuts = ring ? flank.cylinders.filter(b => b.cross === rib0.id).map(b => [sign * b.yc - b.rc, sign * b.yc + b.rc, b.d / 2, b.rc]).sort((a, b) => a[0] - b[0]) : [];
      const factors = taperFactors(rib.path, rib.free, ramp.start, ramp.end, wrapWhole(ramp.through ? rib.whole : null), ramp.shape, H);
      // Höhe der Rippe am Zylinder (für den Überstand über seine Oberseite)
      for (const end of [0, 1]) {
        if (ribIn.free[end]) continue;
        const E = end === 0 ? ribIn.path[0] : ribIn.path.at(-1), bi = resolved.bosses.findIndex(b => Math.abs(dist(E, b.center) - b.cut) < 0.05);
        if (bi >= 0) axes[bi].ribs.push({ q: Math.atan2(E[1] - resolved.bosses[bi].center[1], E[0] - resolved.bosses[bi].center[0]), h: H * (end === 0 ? factors[0] : factors.at(-1)) });
      }
      // verrundete Kanten: Kehle (Wurzel) und Kopfrundung je Rippenart
      const edge = resolved.edges?.[rib0.kind === "long" ? "long" : "cross"] ?? { head: 0, root: 0 };
      const rW = edge.root, rK = Math.min(edge.head, t / 2), dip = Math.min(ROOT_DIP, e / 2);
      // Kehle voll bis in den Zylinder (fitEnds); nur wo die Stirn sie nicht im Mantel unterbringt, an der Stirnzeile flach
      const fadeAt = k => k === 0 ? rib0.endFade[0] : k === rib.path.length - 1 ? rib0.endFade[1] : 1;
      // Fläche in der Mitte und an beiden Seiten (± t/2 entlang der Normalen), mit Kehle auch an ihrem Fuß; null ohne Deckel
      // unter der Mitte
      // Punkte hinter dem Beginn der Schale (im Throat-Flansch) messen an dessen Fläche: der Punkt der Rippe im Flansch selbst
      // und, bei schräg aus dem Flansch laufender Rippe, ein Fuß, der dort noch im Flansch liegt (nähme er die Höhe der Mitte,
      // stünde die Kehle als Keil aus dem Flansch; übernähme der Punkt im Flansch die Höhen des Nachbarn, stünde sie über der
      // Schale, wo sein anderer Fuß schon vor dem Flansch liegt)
      const zFace = resolved.zShell > 0 ? resolved.zShell + FACE_STEP : null;
      const shellAt = (x, z) => surfaceU(sign, x, z) ?? (zFace !== null && z < zFace ? surfaceU(sign, x, zFace) : null);
      // Senkrecht zur Wand (resolved.normal): der Querschnitt wird um den Punkt der Fläche in der Mitte auf ihre Normale quer zur
      // Rippe gekippt (tilt = sin β, plate-body.js: tiltOf); Flanken, Fuß der Kehlen und Höhe gelten in diesem Querschnitt. Am
      // verrundeten Ring über die Kante läuft sie gekippt bis ans Ende des Deckelstücks, die Ecke richtet sie mit der Wandnormalen
      // auf (ringEnd – auch ohne Verrundung). Nirgends zur Senkrechten aufgerichtet: vor der Ecke war die Verwindung als Beule
      // bzw. Eiern zu sehen, vor Zylindern ebenso – die Rippe läuft gekippt in den Zylinder
      // fixed: Neigung vorgegeben ({ tilt, lean } einer Nachbarzeile) statt gemessen
      const surfaceAt = (p, n, fixed = null) => {
        const c = shellAt(p[0], p[1]);
        if (c === null) return null;
        const h = t / 2, tg = [-n[1], n[0]];   // tg: Richtung des Wegs im Grundriss
        const u = (a, b = 0) => shellAt(p[0] + a * n[0] + b * tg[0], p[1] + a * n[1] + b * tg[1]);
        const sides = at => ({ c, l: at(-h), r: at(h), ...(rW > 0 ? { fl: at(-h - rW), fr: at(h + rW) } : {}) });
        if (!resolved.normal) return sides(d => u(d) ?? c);
        // Normale der Fläche aus ihrer Steigung quer (n) und entlang des Wegs (t); am Ring nur quer (lean = 0: das Deckelstück
        // übergibt Ecke und Seite seine Endzeile, deren Querschnitte in senkrechten Ebenen liegen – auf den Wellenfronten steigt
        // der Deckel entlang der Querrippe ohnehin kaum)
        const sn = slopeOf(u(-TILT_PROBE), c, u(TILT_PROBE), TILT_PROBE);
        const st = ring || wraps[0] || wraps[1] ? 0 : slopeOf(u(0, -TILT_PROBE), c, u(0, TILT_PROBE), TILT_PROBE);
        const len = Math.hypot(1, sn, st);
        const tl = fixed ? tiltOf({ tilt: fixed.tilt ?? 0, lean: fixed.lean ?? 0, pivot: c }) : tiltOf({ tilt: -sn / len, lean: -st / len, pivot: c });
        if (!tl) return sides(d => u(d) ?? c);
        // Lage der Fläche im gekippten Querschnitt bei o: Höhe c + d, bei der (o, c + d) auf der Fläche liegt (Sekante)
        const at = o => {
          const F = d => { const [a, b, y] = framePoint(tl, o, c + d), w = u(a, b); return w === null ? null : y - w; };
          let d0 = 0, f0 = F(0);
          if (f0 === null) return c;
          let d1 = -f0 / tl.c, f1 = F(d1);
          for (let i = 0; i < TILT_ITER && f1 !== null && Math.abs(f1) > 1e-7; i++) {
            const d2 = d1 - f1 * (d1 - d0) / ((f1 - f0) || 1e-12);
            d0 = d1; f0 = f1; d1 = d2; f1 = F(d1);
          }
          return c + (f1 === null ? d0 : d1);
        };
        return { ...sides(at), tilt: tl.s, lean: tl.l, frame: tl };
      };
      const headOf = () => rK > 0 ? { head: [{ a: rK, b: rK }, { a: rK, b: rK }] } : {};
      // Ring verrundet, Ende über der Kante: Ecke und Seite als eigene Körper; das Deckelstück endet, wo die Kantenrundung beginnt
      // (dOut = −rv, dort ist der Deckel eben). Lokal: a quer (entlang T), d nach außen (Wegrichtung über die Wand, 0 = Außenkontur),
      // u Höhe. Ecke: Querschnitte radial um den Mittelpunkt C der Kantenrundung (d = −rv, u = ref − rv) – Kehle und Kopf liegen in
      // jedem Schnitt senkrecht zur Kante, die Kehle tangential an der Rundung. Seite: Weg senkrecht von low bis ref − rv,
      // Querschnitt (a, d). An beiden Stoßstellen sind die Querschnitte gleich (Deckel: Schnitt nach oben, Seite: nach außen).
      // deck: Endzeile des Deckelstücks (in u, quer wie dessen Weg; swap: quer gegen T gedreht) – die Ecke übernimmt sie genau,
      // ebenso die Seite und die Ecke ihre gemeinsame Zeile (zwei getrennt gemessene, fast gleiche Querschnitte ließen OpenCascade
      // beim Vereinen einen ungültigen Körper bilden)
      // tJ: Richtung des Deckelstücks an seinem Ende J (nach außen, wie es seinen letzten Querschnitt stellt), J sein Endpunkt
      const ringEnd = (end, name, deck, swap, J, tJ) => {
        const rv = end.rv, hw = t / 2;
        // Lage in der Draufsicht: d entlang des Wegs J … p0 (d = −Länge … 0), dahinter gerade weiter; a quer zur dort
        // gemittelten Richtung (an J genau die des Deckelstücks – der gemeinsame Querschnitt liegt dann genau auf dessen Zeile)
        const pt = edgeFrame(J, end.curve, tJ, end.dir);
        const has = (a, d, u) => (surfaceU(sign, ...pt(a, d)) ?? -Infinity) >= u;
        // äußerste Stelle mit inside() auf [lo, hi] (inside(lo) wahr), null sonst
        const reach = (lo, hi, inside) => {
          if (!inside(lo)) return null;
          if (inside(hi)) return hi;
          for (let i = 0; i < WALL_BISECTIONS; i++) { const mid = (lo + hi) / 2; inside(mid) ? (lo = mid) : (hi = mid); }
          return lo;
        };
        const yFlat = end.ref + H - end.Ro, uTop = Math.min(end.ref + H, cap ?? Infinity);
        const dMax = u => u <= yFlat ? end.Hs : end.Hs - end.Ro + Math.sqrt(Math.max(0, end.Ro * end.Ro - (u - yFlat) ** 2));
        const inOuter = (d, u) => u <= uTop && u - yFlat <= end.Ro && d <= dMax(u);
        const flip = sign < 0;
        const feet = [-hw - rW, hw + rW], flanks = [-hw, hw], span = hw + rW, da = 2 * span / RING_SAMPLES;
        const toWorld = (a, d, u) => { const [x, z] = pt(a, d); return [x, sign * u, z]; };
        // Abschnitt als eigener Körper (Stücke unter Zylindern, die nicht an der Kette hängen)
        const emit = sec => {
          const body = plateBody(sec.path, sec.path.map(() => t), sec.rows, { map: sec.map, flip });
          const faces = mapFacesOf(body.faces, sec.map, flip), triangles = faces.flat();
          surfaces.push({ name: `${name}${sec.suffix}`, section: "wandrippen", oriented: true, rib: true, wallRib: true, triangles, faces, ruled: body.ruled });
          bodyVolume += volumeOf(triangles);
          ringAdded += sec.extra;
          count++;
        };
        // Kehle: Fuß auf der Fläche (minus dip), geschert an ihrer Neigung zwischen Flanke und Fuß; shell(a): Lage der Fläche
        // dipAt(a): Abstand des Fußes entlang der Messrichtung (Ecke: so, dass er senkrecht zur Fläche dip beträgt)
        const rootOf = (shell, floor, f, dipAt = () => dip) => {
          const fl = flanks.map(a => shell(a)), ft = feet.map((a, q) => shell(a) ?? fl[q]);
          return ft.map((w, q) => ({ a: rW * f, v: rW * f, base: Math.max((w ?? floor) - dipAt(feet[q]), floor + RING_FOOT), slope: fl[q] === null || w === null ? 0 : (w - fl[q]) / rW }));
        };

        // Neigung quer zur Rippe aus der Lage der Fläche shell(a) (nach außen) ± TILT_PROBE neben der Mitte: { s, c, p } (p: Lage
        // in der Mitte, Drehpunkt) oder null (nicht senkrecht zur Wand, eben)
        const tiltFrom = shell => {
          if (!resolved.normal) return null;
          const p = shell(0);
          if (p === null) return null;
          const sl = slopeOf(shell(-TILT_PROBE), p, shell(TILT_PROBE), TILT_PROBE), s2 = -sl / Math.hypot(1, sl);
          return tiltOf({ tilt: s2, pivot: p });
        };

        // ---- Seite: u von low bis ref − rv, Unterkante −e (die Wand steht dort senkrecht bei d ≈ 0). Beide Seiten: bis genau zur
        // Achshöhe, dort schließt die Seite der anderen Hälfte im selben Körper an (chainBody, statt sich 0,5 mm zu überlappen)
        const low = resolved.side === "both" ? 0 : end.low;
        const uc = Math.min(end.ref - rv, uTop);
        const wallAt = (a, u) => reach(-rv - wall, end.Hs + 1, d => has(a, d, u));
        const u0 = Math.min(Math.max(0, low), uc), straight = new Map();
        const wall0 = a => { if (!straight.has(a)) straight.set(a, wallAt(a, u0)); return straight.get(a); };
        // senkrecht zur Wand: der Querschnitt (a, d) gekippt auf die gemessene Normale der Seitenwand quer zur Rippe
        const wallAtT = (a, u, tl) => tl ? reach(-rv - wall, end.Hs + 1, h => { const [a2, d2] = tiltPoint(tl, a, h); return has(a2, d2, u); }) : wallAt(a, u);
        const sideRow = u => {
          const tl = tiltFrom(a => wallAt(a, u));
          const row = { c: -e, top: Math.max(dMax(u), -e + RING_FOOT), bottom: -e, ...headOf(), ...(tl ? { tilt: tl.s, pivot: tl.p } : {}) };
          // Kehle voll bis in den Zylinder; an der Stirn im Zylinder so klein, dass sie im Mantel bleibt (fit)
          if (rW > 0) {
            const at = ringCuts.find(([a, b]) => Math.abs(u - a) < 1e-6 || Math.abs(u - b) < 1e-6);
            row.root = rootOf(a => wallAtT(a, u, tl), -e, at ? rootFit(at[2], at[3], t, rW) : 1);
          }
          return row;
        };
        const clip0 = low === -RING_OVERLAP ? 0 : low, joint = sideRow(uc);
        const pieces = ringCuts.reduce((list, [a, b]) => list.flatMap(([lo, hi]) => [[lo, Math.min(hi, a)], [Math.max(lo, b), hi]]
          .filter(([p0, p1]) => p1 - p0 > MIN_SEGMENT)), uc - low > MIN_SEGMENT ? [[low, uc]] : []);
        const sides = [];
        pieces.forEach(([s0, s1], pi) => {
          const n = Math.max(1, Math.ceil((s1 - s0) / RING_STEP));
          const us = Array.from({ length: n + 1 }, (_, i) => s0 + (s1 - s0) * i / n), rs = us.map(u => u === uc ? joint : sideRow(u));
          // Werkstoff außerhalb der Schale (und über der Achshöhe bzw. low), quer abgetastet
          let extra = 0;
          for (let k = 0; k + 1 < us.length; k++) {
            const lo = Math.max(us[k], clip0), hi = us[k + 1];
            if (hi <= lo) continue;
            for (let i = 0; i < RING_SAMPLES; i++) {
              const a = -span + (i + 0.5) * da, top = (profileTop(rs[k], hw, a) ?? -e) / 2 + (profileTop(rs[k + 1], hw, a) ?? -e) / 2;
              extra += Math.max(0, top - Math.max(-e, wall0(a) ?? -Infinity)) * da * (hi - lo);
            }
          }
          const kept = simplifyPlate(us.map(u => [0, u]), rs, undefined, RING_TOL);
          sides.push({ suffix: `s${pi}`, path: kept.path, rows: kept.rows, map: ([a, d, u]) => toWorld(a, d, u), extra, s0, s1 });
        });
        // Seitenstücke einordnen: das oberste hängt an der Ecke, eines ab der Achshöhe an der anderen Hälfte, der Rest für sich
        const out = { corner: null, side: null, low: null, emit };
        const settle = toSide => {
          for (const sec of sides) {
            if (toSide && Math.abs(sec.s1 - uc) < 1e-9) out.side = sec;
            else if (low === 0 && Math.abs(sec.s0) < 1e-9) out.low = sec;
            else emit(sec);
          }
          if (out.side && low === 0 && Math.abs(out.side.s0) < 1e-9) out.side.axis = true;
          return out;
        };

        // ---- Ecke: Strahlen um C, von der Seite (φ = 0, nach außen) bis zum Deckel (φ = 90°, nach oben)
        const cd = -rv, cu = end.ref - rv, R = rv + Math.max(H, end.Hs) + 2, bottom = rv - e;
        const at = (r, phi) => [cd + r * Math.cos(phi), cu + r * Math.sin(phi)];
        const rTop = phi => reach(0, R, r => inOuter(...at(r, phi)));
        const shift = (r, dr, flipSides = false) => ({ c: r.c + dr, top: r.top + dr, bottom: r.bottom + dr, ...(r.head ? { head: r.head } : {}),
          ...(r.root ? { root: (flipSides ? [r.root[1], r.root[0]] : r.root).map(x => ({ ...x, base: x.base + dr })) } : {}),
          ...(r.tilt ? { tilt: flipSides ? -r.tilt : r.tilt, pivot: r.pivot + dr } : {}) });
        const rShell = (a, phi) => reach(0, R, r => has(a, ...at(r, phi)));
        // senkrecht zur Wand: gekippt auf die gemessene Normale (wie das Deckelstück); Lage der Fläche entlang der gedrehten Hochachse
        const rShellT = (a, phi, tl) => tl ? reach(0, R, h => { const [a2, r2] = tiltPoint(tl, a, h); return has(a2, ...at(r2, phi)); }) : rShell(a, phi);
        if (!(uTop - cu > bottom + 1)) return settle(false);
        // Schritt aus der Sehnenhöhe: außen (R) für die Oberkante, mit Kehle am Fuß (rv) feiner – sonst tauchte er zwischen
        // zwei Zeilen 0,03 mm tiefer ein, die Kante der Kehle wanderte mit
        const step = Math.min(2 * Math.sqrt(2 * RING_TOL / R), rW > 0 ? 2 * Math.sqrt(2 * RING_ROOT_TOL / rv) : Infinity);
        // Zylinder einer Seitenlängsrippe, dessen Aussparung über den Beginn der Kantenrundung reicht (großer Radius am runden
        // Throat): die Ecke beginnt erst über ihr – sonst stand sie in seiner Bohrung. Ihre Zeile liegt in der Ebene durch C, am
        // Fuß (bottom) auf der Höhe der Aussparung, nach außen höher
        const cutTop = Math.max(-Infinity, ...ringCuts.filter(([a, b]) => b > cu && a < cu + bottom).map(([, b]) => b));
        const phi0 = cutTop > cu ? Math.asin(Math.min(0.9, (cutTop - cu) / bottom)) : 0;
        const n = Math.max(2, Math.ceil((Math.PI / 2 - phi0) / step));
        const phis = Array.from({ length: n + 1 }, (_, i) => phi0 + (Math.PI / 2 - phi0) * i / n);
        // senkrecht zur Wand: an den Stößen die gemessenen Normalen von Seitenwand (oberste Seitenzeile, φ = 0) und Deckel (Endzeile
        // des Deckelstücks, φ = 90°); dazwischen dreht die Normale um die Kante von der einen zur anderen, N(φ) = cos φ·N0 + sin φ·NJ –
        // auf einer Kantenrundung ist das ihre Flächennormale (einzeln gemessen ≈ 1° gleich, aber von Facette zu Facette um ≈ 0,5°
        // springend: die Ecke warf Falten), an einer scharfen Kante gibt es dazwischen keine Normale (gemessen sprang sie bei 45° von
        // der des Deckels auf die der Seite, die Rippe knickte). Quer zur Rippe hat N(φ) cos φ·s0 + sin φ·sJ, entlang des Strahls
        // cos²φ·cos β0 + sin²φ·cos βJ
        const s0 = joint.tilt ?? 0, sJ = deck?.tilt ? (swap ? -deck.tilt : deck.tilt) : 0;
        const tilts = phis.map(phi => {
          if (!s0 && !sJ) return null;
          const q = Math.cos(phi) * s0 + Math.sin(phi) * sJ;
          const w = Math.cos(phi) ** 2 * Math.sqrt(1 - s0 * s0) + Math.sin(phi) ** 2 * Math.sqrt(1 - sJ * sJ), s2 = q / Math.hypot(q, w), p = rShell(0, phi);
          return p !== null ? tiltOf({ tilt: s2, pivot: p }) : null;
        });
        const rows = phis.map((phi, i) => {
          if (i === 0 && phi0 === 0) return shift(joint, rv);
          if (i === n && deck) return shift(deck, -cu, swap);
          const tl = tilts[i];
          // gekippt: Oberkante an der Außenkontur entlang der Hochachse (die Kontur ist ein Bogen um C: genähert über den Radius)
          const row = { c: bottom, top: Math.max(rTop(phi) ?? bottom, bottom + RING_FOOT), bottom, ...headOf(), ...(tl ? { tilt: tl.s, pivot: tl.p } : {}) };
          // Kehle am Netz gemessen (früher bei vorgegebenem Radius aus einem idealen Kreis um C übergeblendet – der passt nicht, wenn
          // der Ring die Kante schräg trifft, und die Rundung des Netzes ist facettiert). Die Rundung ist nicht genau konzentrisch
          // zu C, der Strahl trifft die Fläche schräg (Neigung r'/r): der Fuß wird so tief gelegt, dass er senkrecht zur Fläche dip
          // beträgt – entlang des Strahls abgetragen lag er 0,10 … 0,19 mm unter ihr, die Kante der Kehle wanderte
          const slant = a => {
            const r = rShellT(a, phi, tl), e1 = rShellT(a, phi + DPHI, tl), e0 = rShellT(a, phi - DPHI, tl);
            return r && e1 !== null && e0 !== null ? Math.hypot(1, (e1 - e0) / (2 * DPHI * r)) : 1;
          };
          if (rW > 0) row.root = rootOf(a => rShellT(a, phi, tl), bottom, 1, a => dip * Math.min(slant(a), 2));
          return row;
        });
        let extra = 0;
        for (let k = 0; k + 1 < phis.length; k++) {
          const pm = (phis[k] + phis[k + 1]) / 2, dphi = phis[k + 1] - phis[k];
          for (let i = 0; i < RING_SAMPLES; i++) {
            const a = -span + (i + 0.5) * da, top = (profileTop(rows[k], hw, a) ?? bottom) / 2 + (profileTop(rows[k + 1], hw, a) ?? bottom) / 2;
            const w = Math.max(bottom, rShell(a, pm) ?? bottom);
            if (top > w) extra += (top * top - w * w) / 2 * dphi * da;
          }
        }
        // die Ecke hängt am Deckelstück (ihre Zeile bei 90° ist dessen Endzeile) und, wenn sie bei 0° beginnt, an der Seite
        out.corner = { suffix: "e", path: phis.map(phi => [0, phi * rv]), rows, map: ([a, r, y]) => toWorld(a, ...at(r, y / rv)), extra, deck: !!deck };
        return settle(phi0 === 0);
      };
      const rowOf = (v, factor, base = v.c, f = 1) => {
        const low = Math.min(v.c, v.l, v.r, ...(rW > 0 ? [v.fl, v.fr] : [])), high = Math.max(v.c, v.l, v.r);
        if (cap !== null && cap < high + CAP_FLUSH) return null;
        // gekippt: Höhenbegrenzung an der höheren oberen Ecke (die Oberkante steht schräg)
        const fr = v.frame, limit = cap === null ? Infinity : fr ? v.c + (cap - v.c - t / 2 * Math.abs(fr.B[2])) / fr.c : cap;
        const row = { c: v.c, top: Math.max(Math.min(base + H * factor, limit), low + 1e-3), bottom: low - e, ...headOf(), ...(fr ? { tilt: fr.s, lean: fr.l, pivot: v.c } : {}) };
        // Kehle tangential an der quer geneigten Fläche (Steigung von der Flanke zum Fuß)
        // f < 1 nur an der Stirn im Zylinder (fitEnds): Kehle verkleinert, damit sie im Mantel bleibt
        if (rW > 0) row.root = [[v.fl, v.l], [v.fr, v.r]].map(([s, fl]) => ({ a: rW * f, v: rW * f, base: s - dip, slope: (s - fl) / rW }));
        return row;
      };
      // je Punkt; ein Punkt genau am Rand (Außenkontur, Mundbogen als Sehnen) oder im Flansch trifft den Deckel nicht:
      // er übernimmt die Höhen des Nachbarn, wenn der höchstens BORROW entfernt ist
      const raw = rib.path.map((p, k) => surfaceAt(p, normals[k]));
      // Ring: an den Enden bezieht sich die Oberkante auf die volle Deckelhöhe ref (Bogen über der Kantenrundung)
      const base = ring ? ring.pts.map((q, k) => q.end && -q.dOut < q.end.reach + wall ? Math.max(raw[k]?.c ?? q.end.ref, q.end.ref) : raw[k]?.c ?? null) : null;
      if (ring) ring.pts.forEach((q, k) => { if (q.end) factors[k] *= arc(q.end, q.dOut) / H; });
      const filled = raw.map((v, k) => v ?? [raw[k - 1], raw[k + 1]].find((n, q) => n && dist(rib.path[k], rib.path[k + (q ? 1 : -1)]) <= BORROW) ?? null);
      let path = rib.path.slice(), rows = filled.map((v, k) => {
        const q = ring?.pts[k];
        // über der Wand (verrundet: ab dem Ende des Deckelstücks): senkrecht bis zur Achshöhe bzw. zur anderen Kante
        if (q?.end && (q.end.rv != null ? q.dOut > -q.end.rv + 1e-6 : q.dOut >= -e)) {
          const top = Math.min(q.end.ref + arc(q.end, q.dOut), cap ?? Infinity);
          // Zylinder an Kreuzungen mit Seitenlängsrippen: dort ausgespart; der Körper behält das Stück am Deckel, die Stücke
          // darunter werden eigene Körper (segs: alle Stücke von unten nach oben)
          const segs = ringCuts.reduce((list, [a, b]) => list.flatMap(([lo, hi]) => [[lo, Math.min(hi, a)], [Math.max(lo, b), hi]]
            .filter(([p0, p1]) => p1 - p0 > MIN_SEGMENT)), [[q.end.low, top]]);
          if (!segs.length) return null;
          return { c: top, top, bottom: segs.at(-1)[0], side: true, surf: raw[k]?.c ?? null, low: q.end.low, segs, dOut: q.dOut, end: q.end, ...headOf() };
        }
        return v && rowOf(v, factors[k], base?.[k] ?? v.c, fadeAt(k));
      });
      // Übergänge (Höhenbegrenzung erreicht, Deckel zu Ende) genau suchen und dort einen Endpunkt setzen: die Rippe läuft bis an
      // den Rand bzw. als Keil bündig in die Fläche der Begrenzung aus, statt eine Stützstelle davor stumpf zu enden
      for (let k = path.length - 2; k >= 0; k--) {
        if (!rows[k] === !rows[k + 1]) continue;
        const [a, b] = rows[k] ? [k, k + 1] : [k + 1, k];   // a hat Höhen, b nicht
        const n = normals[a], fa = factors[a], fb = factors[b];
        // senkrecht zur Wand: die Endzeile kippt wie die Zeile davor – sie liegt meist genau am Knick zwischen Deckel und Plateau
        // am Mund (Höhenbegrenzung „bündig mit Mund“) bzw. am Rand; gemessen mischte sich beides, die Zeile kippte anders und
        // eine obere Ecke sprang weg (im CAD eine Kerbe am Ende der Rippe)
        const fixed = rows[a].tilt != null || rows[a].lean != null ? { tilt: rows[a].tilt, lean: rows[a].lean } : null;
        let lo = 0, hi = 1, best = null;
        for (let it = 0; it < EDGE_BISECTIONS; it++) {
          const u = (lo + hi) / 2, p = lerp2(path[a], path[b], u), v = surfaceAt(p, n, fixed);
          const row = v && rowOf(v, fa + (fb - fa) * u, base ? Math.max(v.c, base[a] ?? v.c) : v.c);
          if (row) { lo = u; best = { p, row }; } else hi = u;
        }
        if (!best || dist(best.p, path[a]) < 1e-3) continue;
        path.splice(k + 1, 0, best.p);
        rows.splice(k + 1, 0, best.row);
      }
      // zusammenhängende Stücke mit Höhen
      let k = 0;
      while (k < rows.length) {
        if (!rows[k]) { k++; continue; }
        let m = k;
        while (m + 1 < rows.length && rows[m + 1]) m++;
        const piece = path.slice(k, m + 1), pieceRows = rows.slice(k, m + 1), start = k;
        k = m + 1;
        // fast deckungsgleiche Nachbarpunkte (eingefügter Endpunkt knapp neben einer Stützstelle) entfallen
        const keep = piece.map((p, q) => q === 0 || dist(p, piece[q - 1]) > 0.05);
        // Ring über der Wand: Werkstoff über der Schale (bzw. über der Achshöhe – die Gegenseite zählt ab dort); verrundet
        // rechnet ihn ringEnd
        const rounded = rW > 0 || rK > 0 || resolved.normal;   // senkrecht zur Wand: Ring-Enden wie verrundet (ringOf)
        // Enden über der Kante (verrundet) als eigene Körper, das Deckelstück nur aus den Zeilen auf dem Deckel
        const ringEnds = ring && rounded ? [...new Set(pieceRows.filter(r => r.side).map(r => r.end))] : [];
        if (ringEnds.length) for (let q = 0; q < piece.length; q++) if (pieceRows[q].side) keep[q] = false;
        for (let q = 0; q + 1 < piece.length && !rounded; q++) {
          const ra = pieceRows[q], rb = pieceRows[q + 1];
          if (!ra.side || !rb.side) continue;
          // die Außenkontur (dOut = 0) ist eine Stützstelle, die Schale springt dort von voller Höhe auf nichts: je Abschnitt zählt, auf
          // welcher Seite er liegt – mit der Höhe am Punkt selbst zählte der erste Abschnitt außen nur halb (≈ 130 mm³ je Ende, 2026-12-22)
          const outside = ra.dOut + rb.dOut > 0;
          const over = r => {
            const surf = outside ? -Infinity : r.surf ?? ra.surf ?? rb.surf ?? -Infinity;
            const clip = Math.max(surf, r.low === -RING_OVERLAP ? 0 : r.low);
            return r.segs.reduce((v, [lo, hi]) => v + Math.max(0, hi - Math.max(lo, clip)), 0);
          };
          ringAdded += t * dist(piece[q], piece[q + 1]) * (over(ra) + over(rb)) / 2;
        }
        // Ring: Bogen fein lassen (Höhen auf 0,02 mm), sonst sind seine Sehnen als Facetten zu sehen
        const kept = simplifyPlate(piece.filter((_, q) => keep[q]), pieceRows.filter((_, q) => keep[q]), undefined, ring || curved ? RING_TOL : undefined);
        const part = kept.path, partRows = kept.rows;
        // Enden auf der Kantenrundung (wrapOf): Zeilen um ihren Mittelpunkt, mit dem Deckelstück ein Körper
        const wrapped = [start === 0 ? wraps[0] : null, m === rows.length - 1 ? wraps[1] : null];
        const attached = ringEnds.map((end, j) => {
          // Deckelstück davor (Seitenzeilen vorn: Ende 0 des Stücks) – sein Endpunkt und seine Richtung dort, nach außen
          const i = pieceRows.findIndex(r => r.side && r.end === end), first = i === 0;
          const deck = pieceRows[first ? pieceRows.findLastIndex(r => r.side && r.end === end) + 1 : i - 1] ?? null;
          const J = first ? part[0] : part.at(-1), J1 = part.length > 1 ? (first ? part[1] : part.at(-2)) : null;
          const tJ = J1 && dist(J, J1) > 1e-9 ? [(J[0] - J1[0]) / dist(J, J1), (J[1] - J1[1]) / dist(J, J1)] : null;
          const r = ringEnd(end, `wallRib${sign > 0 ? "T" : "B"}${ri}_${start}x${j}`, deck && !deck.side ? deck : null, end === ring.ends[1], J, tJ);
          return { first, r, key: `${ri}:${end === ring.ends[1] ? 1 : 0}` };
        });
        const deckOk = part.length >= 2 && cumulative(part).at(-1) >= MIN_RUN;
        if (attached.length) {
          // Ring über die Kante: Deckelstück, Ecken und Seiten als EINE Kette (chainBody); an der Achshöhe schließt die andere
          // Hälfte an (links), nach dem Durchlauf beider Seiten zusammengesetzt. Was nicht anschließt (Ecke ohne Deckelstück,
          // Stücke unter Zylindern), bleibt ein eigener Körper
          const name = `wallRib${sign > 0 ? "T" : "B"}${ri}_${start}`;
          const deck = deckOk ? stationsOf({ path: part, rows: partRows, map: sign > 0 ? p => p : mirrorH }) : null;
          let stations = deck, startKey = null, endKey = null, extra = 0;
          for (const { first, r, key } of attached) {
            if (r.low) links.push({ stations: stationsOf(r.low), startKey: key, endKey: null, extra: r.low.extra, name: `${name}_${key}` });
            if (!deck || !r.corner?.deck) {
              if (r.corner) r.emit(r.corner);
              if (r.side) r.emit(r.side);
              continue;
            }
            // von außen zum Deckel: Seite (unten → oben), Ecke (0° → 90°) ohne ihre Stoßzeilen (deckungsgleich mit Seite bzw. Deckel)
            // an die Endzeile des Deckelstücks angeglichen (vom Deckel aus nach außen: Ecke 90° → 0°, dann Seite oben → unten)
            const join = first ? stations[0] : stations.at(-1);
            const corner = aligned(join, stationsOf(r.corner).reverse());
            const side = r.side ? aligned(corner.at(-1), stationsOf(r.side).reverse()) : [];
            const outward = [...corner.slice(1), ...side.slice(1)];
            extra += r.corner.extra + (r.side?.extra ?? 0);
            const axis = !!r.side?.axis;
            if (first) { stations = [...outward.reverse(), ...stations]; if (axis) startKey = key; }
            else { stations = [...stations, ...outward]; if (axis) endKey = key; }
          }
          if (stations) links.push({ stations, startKey, endKey, extra, name });
        } else if (!deckOk) continue;
        else if (wrapped[0] || wrapped[1]) {
          let stations = stationsOf({ path: part, rows: partRows, map: sign > 0 ? p => p : mirrorH }), extra = 0;
          const wrapKeys = [null, null];
          wrapped.forEach((w, end) => {
            if (!w) return;
            const J = end === 0 ? part[0] : part.at(-1), J1 = end === 0 ? part[1] : part.at(-2), l = dist(J, J1);
            const pt = edgeFrame(J, w.curve, [(J[0] - J1[0]) / l, (J[1] - J1[1]) / l], w.dir);
            const { own, lo } = endRamp(rib, w, end), joined = flank.corners.get(`${rib.rimZ.toFixed(6)}:${sign}:${Math.sign(J[0])}`);
            if (lo > Math.PI / 2 - 1e-3 && !joined) return;   // die Rippe beginnt erst auf dem Deckel
            const knick = w.flush ? flushBreak(w.rv, H, own) : null, height = phi => w.flush ? flushHeight(phi, { rv: w.rv, H, ramp: own }) : H * rampAt(own, (phi - DECK_END) * w.rv, H);
            const angles = cornerAngles(lo, Math.PI / 2, { rv: w.rv, H, root: rW > 0, ramp: w.flush ? null : own, end: lo, extra: knick === null ? [] : [knick] });
            // Seitenrippe an derselben Stelle: eine durchgehende Rippe, Kehle und Kopf gehen über die Rundung ineinander über
            const both = joined && joinedCorner(joined.from, { lo, height, angles }, joined), mix = (a, b) => joined ? phi => a + (b - a) * phi / (Math.PI / 2) : b;
            const phis = both?.phis ?? angles;
            const c = cornerStations((a, d, u) => (surfaceU(sign, ...pt(a, d)) ?? -Infinity) >= u, (a, d, u) => { const [x, z] = pt(a, d); return [x, sign * u, z]; }, phis, both?.height ?? height,
              { rv: w.rv, cu: w.ref - w.rv, t, e, rW: mix(joined?.rW, rW), rK: mix(joined?.rK, rK), dip, normal: resolved.normal, limit: cap ?? Infinity, H: joined ? Math.min(H, joined.full) : H, tip: joined ? undefined : phis[0] });
            if (joined?.key) wrapKeys[end] = joined.key;
            // vom Deckel nach außen, ohne die Stoßzeile (deckungsgleich mit der Endzeile des Deckelstücks)
            const outward = aligned(end === 0 ? stations[0] : stations.at(-1), c.stations.slice(0, -1).reverse());
            stations = end === 0 ? [...outward.reverse(), ...stations] : [...stations, ...outward];
            extra += c.added;
          });
          links.push({ stations, startKey: wrapKeys[0], endKey: wrapKeys[1], extra, name: `wallRib${sign > 0 ? "T" : "B"}${ri}_${start}` });
        } else if (!rounded) {
          // gekippt: am Boden gespiegelt kippt die Zeile gegensinnig um den gespiegelten Drehpunkt
          const tl = r => r.tilt || r.lean ? (sign > 0 ? { tilt: r.tilt, lean: r.lean, pivot: r.pivot } : { tilt: -r.tilt, lean: -(r.lean ?? 0), pivot: -r.pivot }) : {};
          const hRows = partRows.map(r => sign > 0 ? { top: r.top, bottom: r.bottom, ...tl(r) } : { top: -r.bottom, bottom: -r.top, ...tl(r) });
          const { triangles, faces, ruled } = plateBody(part, part.map(() => t), hRows);
          surfaces.push({ name: `wallRib${sign > 0 ? "T" : "B"}${ri}_${start}`, section: "wandrippen", oriented: true, rib: true, wallRib: true, triangles, faces, ruled });
          bodyVolume += volumeOf(triangles);
          count++;
        } else {
          // verrundet: Querschnitt in u (Kopf nach außen), am Boden gespiegelt
          const body = plateBody(part, part.map(() => t), partRows, sign > 0 ? undefined : { map: mirrorH, flip: true });
          const faces = sign > 0 ? body.faces : body.faces.map(f => f.map(([a, b, c]) => [mirrorH(a), mirrorH(c), mirrorH(b)]));
          const triangles = faces.flat();
          surfaces.push({ name: `wallRib${sign > 0 ? "T" : "B"}${ri}_${start}`, section: "wandrippen", oriented: true, rib: true, wallRib: true, triangles, faces, ruled: body.ruled });
          bodyVolume += volumeOf(triangles);
          count++;
        }
        if (!deckOk) continue;
        // Ring unter einem Zylinder: die Stücke darunter als eigene Körper über die Punkte jenseits der Wand (verrundet: ringEnd)
        let g = rounded ? partRows.length : 0;
        while (g < partRows.length) {
          if (!partRows[g].segs || partRows[g].segs.length < 2) { g++; continue; }
          let h = g;
          while (h + 1 < partRows.length && partRows[h + 1].segs?.length === partRows[g].segs.length) h++;
          const gp = part.slice(g, h + 1), gr = partRows.slice(g, h + 1);
          g = h + 1;
          if (gp.length < 2) continue;
          for (let j = 0; j + 1 < gr[0].segs.length; j++) {
            const sr = gr.map(r => sign > 0 ? { top: r.segs[j][1], bottom: r.segs[j][0] } : { top: -r.segs[j][0], bottom: -r.segs[j][1] });
            const body = plateBody(gp, gp.map(() => t), sr);
            surfaces.push({ name: `wallRib${sign > 0 ? "T" : "B"}${ri}_${start}_${g}s${j}`, section: "wandrippen", oriented: true, rib: true, wallRib: true, triangles: body.triangles, faces: body.faces, ruled: body.ruled });
            bodyVolume += volumeOf(body.triangles);
            count++;
          }
        }
        // Fläche je Zelle gemessen (quer zur Rippe kann der Deckel steigen – die Kehle bergauf zählte sonst zu viel); jenseits
        // der Wand wie im Stück
        rasterPlate(part, partRows, t, (i, j, top, surf) => mark(sign, cellKey(sign, i, j), top, surfaceU(sign, (i + 0.5) * RASTER, (j + 0.5) * RASTER) ?? surf));
      }
    });

    resolved.bosses.forEach((b, bi) => {
      const [cx, cz] = axes[bi].center, R = b.d / 2, r = b.bore / 2;
      const uc = surfaceU(sign, cx, cz);
      if (uc === null) { droppedBosses++; return; }
      // Achse senkrecht zur Wand (resolved.bossNormal): die Wandnormale im Mittelpunkt – dort kreuzen sich die Mittelebenen der Rippen,
      // die beide die Normale enthalten. Lagen entlang der Achse ab dem Punkt der Fläche in der Mitte (u-Raum: x, u, z)
      const tilted = resolved.bossNormal ? (() => {
        const [sx, sz] = slopeAt(sign, cx, cz, uc);
        if (!sx && !sz) return null;
        const l = Math.hypot(1, sx, sz), A = [-sx / l, 1 / l, -sz / l], ul = Math.hypot(A[1], A[0]), U = [A[1] / ul, -A[0] / ul, 0];
        return { A, U, V: [A[1] * U[2] - A[2] * U[1], A[2] * U[0] - A[0] * U[2], A[0] * U[1] - A[1] * U[0]] };
      })() : null;
      // Lage der Fläche auf der Achsparallelen im Abstand rad unter dem Winkel q (Sekante; null ohne Fläche)
      const hit = (rad, q) => {
        if (!tilted) { const u = surfaceU(sign, cx + rad * Math.cos(q), cz + rad * Math.sin(q)); return u === null ? null : u - uc; }
        const { A, U, V } = tilted, o = [0, 1, 2].map(i => rad * (Math.cos(q) * U[i] + Math.sin(q) * V[i]));
        const F = d => { const w = surfaceU(sign, cx + o[0] + d * A[0], cz + o[2] + d * A[2]); return w === null ? null : uc + o[1] + d * A[1] - w; };
        let d0 = 0, f0 = F(0);
        if (f0 === null) return null;
        let d1 = -f0 / A[1], f1 = F(d1);
        for (let i = 0; i < TILT_ITER && f1 !== null && Math.abs(f1) > 1e-7; i++) { const d2 = d1 - f1 * (d1 - d0) / ((f1 - f0) || 1e-12); d0 = d1; f0 = f1; d1 = d2; f1 = F(d1); }
        return f1 === null ? d0 : d1;
      };
      const angles = Array.from({ length: 16 }, (_, q) => 2 * Math.PI * q / 16);
      const outer = angles.map(q => hit(R, q));
      if (outer.some(u => u === null)) { droppedBosses++; return; }
      const inner = r > 0 ? angles.map(q => hit(r, q)) : [];
      const low = Math.min(0, ...outer), highBore = Math.max(0, ...inner);
      // Höhenbegrenzung an der höchsten Stelle des oberen Rands
      const ay = tilted ? tilted.A[1] : 1, capAt = cap === null ? Infinity : (cap - uc - R * Math.sqrt(Math.max(0, 1 - ay * ay))) / ay;
      const top = Math.min(b.h, capAt);
      if (top < Math.max(0, ...outer) + MIN_HEIGHT) { droppedBosses++; return; }
      // Überstand der Rippen: ihre Oberkante am Mantel (Mitte und ± t/2), entlang der Achse gemessen – gekippte Rippen am senkrechten Zylinder
      // stehen dort h / ny über der Fläche
      const half = Math.asin(Math.min(1, t / 2 / R)), tops = tilted ? [] : axes[bi].ribs;
      if (tilted) for (const x of axes[bi].ribs) { const p = [Math.cos(x.q), Math.sin(x.q)]; tops.push({ ...x, q: Math.atan2(p[0] * tilted.V[0] + p[1] * tilted.V[2], p[0] * tilted.U[0] + p[1] * tilted.U[2]) }); }
      const need = Math.max(-Infinity, ...tops.flatMap(x => [-half, 0, half].map(q => Math.min(hit(R, x.q + q) + x.h / axes[bi].ny, capAt))));
      if (need > top + OVER_MIN) { const o = bossShort.get(b.src); bossShort.set(b.src, { src: b.src, need: Math.max(need, o?.need ?? 0), over: Math.max(need - top, o?.over ?? 0) }); }
      const bottom = low - e;
      let boreBottom = r > 0 ? top - b.depth : top;
      if (r > 0 && boreBottom < highBore) { boreBottom = highBore; limitedBores++; }
      if (r > 0 && top - boreBottom < MIN_BORE) boreBottom = top;   // Bohrung zu flach: keine
      const bossName = `boss${sign > 0 ? "T" : "B"}${bi}`, world = v => [v[0], sign * v[1], v[2]];
      const body = tilted
        ? cylinderBody(bossName, [cx, sign * uc, cz], world(tilted.A), world(tilted.U), world(tilted.V), R, boreBottom < top ? r : 0, bottom, top, boreBottom)
        : bossSurfaces(bossName, [cx, cz], R, boreBottom < top ? r : 0, uc + bottom, uc + top, uc + boreBottom, sign);
      surfaces.push(...body.surfaces);
      bodyVolume += body.volume;
      bossCount++;
      // Raster: Zylinder bis top, in der Bohrung bis zu ihrem Grund
      const i0 = Math.floor((cx - R) / RASTER), i1 = Math.floor((cx + R) / RASTER), j0 = Math.floor((cz - R) / RASTER), j1 = Math.floor((cz + R) / RASTER);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const x = (i + 0.5) * RASTER, z = (j + 0.5) * RASTER, d = Math.hypot(x - cx, z - cz);
        if (d > R) continue;
        const surf = surfaceU(sign, x, z) ?? uc;
        // gekippt genähert: Höhen entlang der Achse senkrecht über der Mitte
        mark(sign, cellKey(sign, i, j), uc + ay * (d < r && boreBottom < top ? boreBottom : top), surf);
      }
    });
  }

  // Ketten zusammensetzen: an gleichen Schlüsseln (Achshöhe) aneinander, ein Körper je Zug; ohne freies Ende ein geschlossener Ring
  const byKey = new Map();
  for (const l of links) for (const k of [l.startKey, l.endKey]) if (k !== null) byKey.has(k) ? byKey.get(k).push(l) : byKey.set(k, [l]);
  const used = new Set();
  const partner = (l, k) => k === null ? null : byKey.get(k).find(o => o !== l && !used.has(o)) ?? null;
  const walk = (first, closed) => {
    // vorwärts so, dass das freie Ende vorn liegt
    let forward = closed || first.startKey === null || !partner(first, first.startKey);
    let stations = forward ? first.stations : [...first.stations].reverse(), extra = first.extra, l = first;
    used.add(first);
    for (;;) {
      const k = forward ? l.endKey : l.startKey, o = partner(l, k);
      if (!o) break;
      used.add(o);
      forward = o.startKey === k;
      // die erste Zeile der nächsten Kette liegt auf der letzten (Achshöhe): entfällt
      stations = [...stations, ...aligned(stations.at(-1), forward ? o.stations : [...o.stations].reverse()).slice(1)];
      extra += o.extra;
      l = o;
    }
    // geschlossen: zurück am Anfang – die letzte Zeile liegt auf der ersten
    const ring = closed && (forward ? l.endKey : l.startKey) === first.startKey && first.startKey !== null;
    if (ring) stations = stations.slice(0, -1);
    const body = chainBody(stations, { closed: ring });
    surfaces.push({ name: first.name, section: "wandrippen", oriented: true, rib: true, wallRib: true, triangles: body.triangles, faces: body.faces, ruled: body.ruled });
    bodyVolume += volumeOf(body.triangles);
    ringAdded += extra;
    count++;
  };
  // erst die offenen Züge (ein Ende ohne Partner), dann die geschlossenen Ringe
  for (const l of links) if (!used.has(l) && (!partner(l, l.startKey) || !partner(l, l.endKey))) walk(l, false);
  for (const l of links) if (!used.has(l)) walk(l, true);

  // Seitenwände: Überlapp aus der Einbettung je Platte (die Raster-Rechnung gilt nur für Deckel und Boden)
  surfaces.push(...flank.surfaces);
  bodyVolume += flank.volume;
  count += flank.count;
  bossCount += flank.bosses;
  droppedBosses += flank.droppedBosses;
  limitedBores += flank.limitedBores;

  // Werkstoff über der Fläche: je Zelle höchste Oberkante − Fläche (alle Körper reichen von unter der Fläche nach oben)
  let added = flank.volume - flank.overlap + ringAdded;
  const nets = isAlong => surfaces.filter(f => !f.body && f.triangles && !!f.along === isAlong).map(f => f.triangles);
  const lengthwise = nets(true), crosswise = nets(false);
  for (const j of flank.joints) added -= jointOverlap(j, lengthwise, crosswise);
  for (const { top, surf } of columns.values()) added += Math.max(0, top - surf) * RASTER * RASTER;
  return { surfaces, overlap: Math.max(0, bodyVolume - added), count, bosses: bossCount, volume: added, limitedBores, droppedBosses, bossShort: [...bossShort.values()] };
}


/** Spiegeln an der Achshöhe (Boden: Körper in u gebaut). */
const mirrorH = p => [p[0], -p[1], p[2]];

/** Flächen abbilden (lokal → Welt), bei umgekehrter Orientierung umdrehen; nicht mehr ebene Flächen in Dreiecke teilen. */
function mapFacesOf(faces, map, flip) {
  return faces.flatMap(face => {
    const tris = face.map(tri => { const m = tri.map(map); return flip ? [m[0], m[2], m[1]] : m; });
    if (tris.length < 2) return [tris];
    const [p, q, r] = tris[0], n = [(q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1]), (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]), (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])];
    const l = Math.hypot(...n);
    const flat = l > 1e-12 && tris.every(tri => tri.every(x => Math.abs(((x[0] - p[0]) * n[0] + (x[1] - p[1]) * n[1] + (x[2] - p[2]) * n[2]) / l) < 1e-7));
    return flat ? [tris] : tris.map(tri => [tri]);
  });
}

/**
 * Zellen des Rasters unter einer Platte: je Stück das Viereck aus den Seitenlinien, Ober- und Flächenhöhe linear entlang des Stücks.
 * Mit verrundeten Kanten reicht das Viereck über die Kehlen, die Oberkante je Zelle aus dem Querschnitt (profileTop).
 * fn(i, j, top, surf) je Zelle (Mittelpunkt im Viereck). Abschnitte zwischen zwei Zeilen über der Seite (Ring) entfallen.
 */
function rasterPlate(path, rows, t, fn) {
  const shaped = rows.some(r => r.root || r.head || r.tilt);
  // gekippt reicht der Querschnitt um die Neigung über seine Höhe weiter zur Seite
  const reach = rows.map(r => shaped ? t + 2 * Math.max(0, ...(r.root ?? []).map(s => s?.a ?? 0)) + 2 * Math.abs(r.tilt ?? 0) * (r.top - r.bottom) : t);
  const { left, right } = plateOutline(path, shaped ? reach : t);
  for (let k = 0; k + 1 < path.length; k++) {
    if (rows[k].side && rows[k + 1].side) continue;   // Ring über der Seite: rechnet wallRibBodies selbst
    const quadPts = [left[k], left[k + 1], right[k + 1], right[k]];
    const xs = quadPts.map(p => p[0]), zs = quadPts.map(p => p[1]);
    const a = path[k], b = path[k + 1], d = [b[0] - a[0], b[1] - a[1]], len2 = d[0] * d[0] + d[1] * d[1] || 1;
    const len = Math.sqrt(len2), n = [d[1] / len, -d[0] / len];   // wie pathNormals
    for (let i = Math.floor(Math.min(...xs) / RASTER); i <= Math.floor(Math.max(...xs) / RASTER); i++) {
      for (let j = Math.floor(Math.min(...zs) / RASTER); j <= Math.floor(Math.max(...zs) / RASTER); j++) {
        const p = [(i + 0.5) * RASTER, (j + 0.5) * RASTER];
        if (!insidePolygon(quadPts, p)) continue;
        const u = Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / len2));
        const surf = rows[k].c + (rows[k + 1].c - rows[k].c) * u;
        if (!shaped) { fn(i, j, rows[k].top + (rows[k + 1].top - rows[k].top) * u, surf); continue; }
        const o = (p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1];
        const ha = rows[k].side ? null : profileTop(rows[k], t / 2, o), hb = rows[k + 1].side ? null : profileTop(rows[k + 1], t / 2, o);
        if (ha === null && hb === null) { if (Math.abs(o) <= t / 2) fn(i, j, rows[k].top + (rows[k + 1].top - rows[k].top) * u, surf); continue; }
        fn(i, j, (ha ?? hb) + ((hb ?? ha) - (ha ?? hb)) * u, surf);
      }
    }
  }
}

/** Zylinder auf Deckel (sign +1) bzw. Boden (−1): Achse senkrecht, u-Werte nach außen. */
const bossSurfaces = (name, [cx, cz], R, r, bottomU, topU, boreU, sign) =>
  cylinderBody(name, [cx, 0, cz], [0, sign, 0], [1, 0, 0], [0, 0, 1], R, r, bottomU, topU, boreU);

/**
 * Knotenliste prüfen (Projektdatei, gespeicherte Einstellungen): nur gültige Einträge, fehlende Felder mit Standard.
 * @returns {{ value: object[], invalid: boolean }}
 */
export const NODE_DEFAULT = { rib: "L1", s: 100, spokes: [{ angle: 90, length: 60 }], mirror: true, boss: false, bossD: 12, bossH: 15, boreD: 5.6, boreDepth: 8 };
/** Kennungen der Kreuzungen auf Deckel/Boden („L2Q1“) und an den Seiten („SL1S2“, „SL1Q3“). */
export const CROSSING_ID = /^L\d+Q\d+$/, FLANK_CROSSING_ID = /^SL\d+[SQ]\d+$/;
/** Auswahl der Kreuzungen prüfen: höchstens 256, nur gültige Kennungen. */
export function checkCrossingIds(value, pattern = CROSSING_ID) {
  if (!Array.isArray(value)) return { value: [], invalid: true };
  const out = value.filter(id => typeof id === "string" && pattern.test(id)).slice(0, 256);
  return { value: [...new Set(out)], invalid: out.length !== value.length };
}

export function checkRibNodes(value) {
  if (!Array.isArray(value)) return { value: [], invalid: true };
  let invalid = false;
  const num = (v, d, [lo, hi]) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : (invalid = true, d));
  const out = value.slice(0, 32).flatMap(n => {
    if (!n || typeof n !== "object" || Array.isArray(n) || typeof n.rib !== "string" || !/^[LQ]\d+$/.test(n.rib)) { invalid = true; return []; }
    const spokes = Array.isArray(n.spokes) ? n.spokes.slice(0, 8).flatMap(sp => sp && typeof sp === "object"
      ? [{ angle: num(sp.angle, 90, LIST_ITEM_BOUNDS.spokeAngle), length: num(sp.length, 60, LIST_ITEM_BOUNDS.spokeLength) }] : (invalid = true, [])) : (invalid = true, []);
    return [{
      rib: n.rib, s: num(n.s, NODE_DEFAULT.s, LIST_ITEM_BOUNDS.nodeS), spokes,
      mirror: typeof n.mirror === "boolean" ? n.mirror : (invalid = true, true),
      boss: typeof n.boss === "boolean" ? n.boss : (invalid = true, false),
      bossD: num(n.bossD, NODE_DEFAULT.bossD, LIST_ITEM_BOUNDS.bossD), bossH: num(n.bossH, NODE_DEFAULT.bossH, LIST_ITEM_BOUNDS.bossH),
      boreD: num(n.boreD, NODE_DEFAULT.boreD, LIST_ITEM_BOUNDS.boreD), boreDepth: num(n.boreDepth, NODE_DEFAULT.boreDepth, LIST_ITEM_BOUNDS.boreDepth),
    }];
  });
  if (value.length > 32) invalid = true;
  return { value: out, invalid };
}
