// Lamellen: dünne senkrechte Platten im Horn, die die Wellenfront in Sektoren teilen und den Schall weiter streuen.
//
// Eine Lamelle ist ein Schallstrahl der Draufsicht: sie kreuzt jede Wellenfront (horn-math.js, wavefrontAt: Kreisbogen mit Halbwinkel θ)
// senkrecht. Ihr Punkt liegt beim Winkel ψ = rayAngle(s, f, θ) auf dem Bogen, tan(ψ/2) = tan(f·α/2)·tan(θ/2)/tan(α/2). Im geraden Bereich
// der Wand (Bogen um den Fokus, θ = α) ist das ein Strahl vom Fokus unter φ = f·α, dort und am Mund teilen die Lamellen die Wellenfront in
// n + 1 gleiche Winkel: fᵢ = −1 + 2·i/(n + 1). Im Eingang (Traktrix, Klothoide, Bogen) laufen sie gekrümmt und ohne Knick vom Throat
// dorthin; die Teilung ist dort ungleich, die Kanäle an der Achse sind die schmalsten (140°: am Throat ≈ 0,9 … 1,17 des gleichen Anteils).
// Feste Anteile ψ = f·θ auf jedem Bogen (so bis 2026-12) kreuzen die Wellenfronten im Eingang schief und knicken, wo die Wandkrümmung
// springt (docs/entscheidungen.md).
//
// Die Wellenfronten werden durch ihre Achsenstelle z (der Bogen schneidet die Hornachse bei z) gekennzeichnet – das Maß
// „z“ der Regler. Die lichte Kanalbreite ist die des schmalsten Kanals der Wellenfront: 2·R·sin(Δψ/2) − Dicke.
//
// Die Höhe jeder Lamelle (Boden und Deckel des Luftkanals an ihrer Stelle) wird aus dem Netz des Luftvolumens gelesen
// (senkrechter Strahl durch die Mittellinie): Verrundungen, runder Throat, Klothoide und gerundete Mundecken gelten ohne
// eigene Formel. Oben und unten reicht die Lamelle ein Stück in die Wand hinein, damit Slicer und CAD die Teile
// verschmelzen; dieser Überlapp wird im Volumen herausgerechnet.
//
// Koordinaten wie horn-mesh.js: [x, h, z], Ursprung auf der Hornachse in der Throat-Ebene.
import { surfaceTriangles } from "./flange-ribs.js";
import { plateBody, plateOutline, plateArea, heightsAt, volumeOf } from "./plate-body.js";
import { wavefrontAtAxis, rayAngle } from "./horn-math.js";

export const VANE_START_MODES = ["z", "channel"];
export const VANE_END_MODES = ["mouth", "z", "channel"];
export const VANE_STAGE_MODES = ["channel", "z"];

const MIN_LENGTH = 5;          // kürzeste Lamelle (Unterschied der Achsenstellen) [mm]
export const MIN_CHANNEL = 1;       // kleinste lichte Kanalbreite am Beginn [mm]
export const TIP_WIDTH = 0.4;         // Breite der Spitze [mm]: eine Düsenbahn, so schmal druckt ein 0,4-mm-Drucker noch sauber
export const TIP_MAX_SHARE = 0.4;     // eine Spitze nimmt höchstens diesen Anteil der Lamellenlänge ein
export const VANE_SAMPLES = 32;       // Stützstellen entlang der Lamelle
const EMBED_MAX = 3;           // Eintauchtiefe in die Wand, höchstens [mm]
const EMBED_NO_WALL = 0.2;    // Eintauchtiefe ohne Wand [mm]
const EMBED_FRACTION = 0.4;    // … und höchstens dieser Anteil der Wandstärke
export const AUTO_MAX_STAGES = 4;   // Obergrenze der Stufen bei „automatisch“ (aus 1 Lamelle werden dann 31)
const BISECTIONS = 60;
const LIMIT_TOLERANCE = 0.5;   // so weit darf ein Maß außerhalb des Bereichs liegen, ohne dass eine Begrenzung gemeldet wird [mm]

/** Anteile fᵢ der Lamellen am Halbwinkel der Wellenfront, symmetrisch zur Achse. */
const fractions = n => Array.from({ length: n }, (_, i) => -1 + 2 * (i + 1) / (n + 1));

/**
 * Winkel der n Lamellen und der Wand auf der Wellenfront w, aufsteigend: [−θ, ψ₁ … ψₙ, θ]. Die Sektoren dazwischen sind am Mund gleich,
 * im Eingang an der Achse am kleinsten.
 */
const vaneAngles = (s, n, w) => [-w.halfAngle, ...fractions(n).map(f => rayAngle(s, f, w.halfAngle)), w.halfAngle];

/** Maße der Wellenfront bei der Achsenstelle zAxis: lichte Breite des schmalsten Kanals und dessen Winkel. */
function measures(s, n, thickness, zAxis) {
  const w = wavefrontAtAxis(s, zAxis), g = vaneAngles(s, n, w);
  const sector = Math.min(...g.slice(1).map((v, i) => v - g[i]));
  return { w, sector, channel: 2 * w.radius * Math.sin(sector / 2) - thickness };
}

/**
 * Achsenstelle zu einem Maß (beide wachsen mit z): z selbst oder lichte Kanalbreite – gesucht per Halbieren,
 * auf den Bereich [lo0, hi0] begrenzt. limited: das Maß lag merklich außerhalb.
 */
function axisOf(s, n, thickness, mode, value, [lo0, hi0, floor]) {
  // z-Maß: alles von der Throat-Ebene (0) bis zur ersten Wellenfront gilt als Beginn am Throat
  if (mode === "z") return { z: Math.min(Math.max(value, lo0), hi0), limited: value < floor - LIMIT_TOLERANCE || value > hi0 + LIMIT_TOLERANCE };
  const at = z => measures(s, n, thickness, z)[mode];
  const first = at(lo0), last = at(hi0);
  if (value <= first) return { z: lo0, limited: value < first - LIMIT_TOLERANCE };
  if (value >= last) return { z: hi0, limited: value > last + LIMIT_TOLERANCE };
  let lo = lo0, hi = hi0;
  for (let i = 0; i < BISECTIONS; i++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    at(mid) < value ? (lo = mid) : (hi = mid);
  }
  return { z: (lo + hi) / 2, limited: false };
}

/**
 * Achsenstellen, zwischen denen eine Lamelle liegen kann: von der Throat-Wellenfront bis zum Mund, mit mindestens MIN_CHANNEL
 * lichter Breite – [von, bis, Untergrenze des z-Maßes]; die Untergrenze ist 0 (Throat-Ebene), solange die Lamellen am Throat
 * beginnen dürfen, sonst die erste zulässige Wellenfront.
 */
function axisRange(s, n, thickness) {
  const zMouth = s.zApex;
  const zThroat = wavefrontAtAxis(s, -Infinity).zAxis;
  let zMin = zThroat;
  if (measures(s, n, thickness, zMin).channel < MIN_CHANNEL) {
    let lo = zMin, hi = zMouth;
    for (let i = 0; i < BISECTIONS; i++) {
      const mid = (lo + hi) / 2;
      if (mid === lo || mid === hi) break;
      measures(s, n, thickness, mid).channel < MIN_CHANNEL ? (lo = mid) : (hi = mid);
    }
    zMin = hi;
  }
  return [zMin, zMouth, zMin === zThroat ? Math.min(0, zThroat) : zMin];
}

/**
 * Das Maß mode zur Achsenstelle zAxis (Umkehrung von resolveVanes' Eingabe, z. B. beim Wechsel der Betriebsart,
 * ohne dass sich die Lamelle ändert).
 */
export function vaneValue(s, count, thickness, mode, zAxis) {
  return mode === "z" ? zAxis : measures(s, Math.round(count), thickness, zAxis).channel;
}

/** Zulässiger Bereich je Maß [von, bis] (Regler): vom Throat bis zum Mund. */
export function vaneRanges(s, count, thickness) {
  const n = Math.round(count), [zMin, zMax, zFloor] = axisRange(s, n, thickness);
  const range = mode => [vaneValue(s, n, thickness, mode, zMin), vaneValue(s, n, thickness, mode, zMax)];
  return { z: [zFloor, zMax], channel: range("channel") };
}

/** Zweierpotenz im Teiler: wie oft 2 in j aufgeht. */
const twos = j => { let c = 0; while (j > 0 && j % 2 === 0) { j /= 2; c++; } return c; };

/**
 * Gestaffelter Beginn: Stufe s setzt in jeden Kanal der vorigen Anordnung (K Sektoren) eine Lamelle in die Mitte – danach 2·K
 * Sektoren. Beginn der Stufe: bei einer lichten Kanalbreite der vorigen Anordnung (mode "channel") oder bei einer festen
 * Achsenstelle z (mode "z"); nie vor der vorigen Stufe, nie dort, wo der neue Kanal unter MIN_CHANNEL fiele.
 * Automatisch (stagger.auto, nur mode "channel"): so viele Stufen, wie vor dem Ende noch Platz haben – eine Stufe kommt dazu, solange
 * ihr Beginn mindestens MIN_LENGTH vor dem Ende liegt und der Kanal der vorigen Anordnung die Breite noch nicht schon am Beginn
 * der vorigen Stufe erreicht hatte; höchstens AUTO_MAX_STAGES.
 * @returns {{ starts: number[], limited: boolean }}  Achsenstellen der Stufen 1…S (leer ohne Staffelung)
 */
/**
 * Beginn nach Kanalbreite gilt für alle Lamellen: dann beginnt jede Stufe, sobald die Kanäle, die ihre neuen Lamellen bilden,
 * dieselbe Breite haben wie am Beginn der ersten Lamellen (formed) – ein Wert für alle.
 */
function effectiveStagger(spec) {
  return spec.stagger && spec.start.mode === "channel" ? { ...spec.stagger, mode: "channel", channel: spec.start.value, formed: true } : spec.stagger;
}

function staggerStarts(s, n, t, stagger, zStart, zEnd) {
  const auto = !!stagger?.auto && stagger.mode !== "z";
  const stages = auto ? AUTO_MAX_STAGES : Math.min(3, Math.max(0, Math.round(stagger?.stages ?? 0)));
  const starts = [];
  let limited = false, prev = zStart;
  for (let k = 1; k <= stages; k++) {
    const sectors = (n + 1) * 2 ** (k - 1);
    const floor = Math.max(prev, axisRange(s, 2 * sectors - 1, t)[0]);
    let z, lim = false;
    if (stagger.mode === "z") {
      const want = stagger.z?.[k - 1] ?? prev;
      z = Math.min(Math.max(want, floor), zEnd);
      lim = Math.abs(z - want) > LIMIT_TOLERANCE;
    } else {
      // formed: die Kanalbreite nach dem Einsetzen (2·K Sektoren) – so misst auch der Beginn der ersten Lamellen; sonst die der laufenden
      const m = stagger.formed ? 2 * sectors - 1 : sectors - 1;
      const r = axisOf(s, m, t, "channel", stagger.channel, axisRange(s, m, t));
      if (auto && (r.z < floor - LIMIT_TOLERANCE || r.limited || r.z > zEnd - MIN_LENGTH)) break;   // Platz zu Ende
      z = Math.min(Math.max(r.z, floor), zEnd);
      lim = r.limited;
    }
    limited = limited || lim;
    starts.push(z);
    prev = z;
  }
  return { starts, limited };
}

/**
 * Ende nach lichter Kanalbreite: die Stelle, an der der Kanal zwischen zwei benachbarten Lamellen, die dort gerade laufen,
 * zum ersten Mal die Breite value erreicht. Mit Staffelung laufen nach jeder Stufe doppelt so viele Sektoren, der Kanal wird
 * an der Stufenstelle schmaler (Sprung nach unten) und wächst dann wieder – gesucht wird je Abschnitt zwischen zwei Stufen.
 * @param starts  Achsenstellen der Stufen (aufsteigend)
 * @returns {{ z: number, limited: boolean, range: [number, number] }}  range = kleinste und größte Kanalbreite zwischen Beginn und Mund
 */
function endByChannel(s, n, t, value, zStart, zMouth, starts) {
  const bounds = [zStart, ...starts.filter(z => z > zStart), zMouth];
  const chan = (z, i) => measures(s, (n + 1) * 2 ** i - 1, t, z).channel;
  const parts = [];
  for (let i = 0; i + 1 < bounds.length; i++) if (bounds[i + 1] > bounds[i]) parts.push({ i, lo: bounds[i], hi: bounds[i + 1] });
  // beginnt die Lamelle erst am Mund, gibt es keinen Abschnitt: dann zählt die Breite dort (nie ±Infinity im Bereich des Reglers)
  const values = parts.length ? parts.flatMap(p => [chan(p.lo, p.i), chan(p.hi, p.i)]) : [chan(zStart, 0)];
  const range = [Math.min(...values), Math.max(...values)];
  for (const { i, lo, hi } of parts) {
    if (chan(hi, i) < value) continue;
    if (chan(lo, i) >= value) return { z: lo, limited: lo === zStart && value < chan(lo, i) - LIMIT_TOLERANCE, range };
    let a = lo, b = hi;
    for (let k = 0; k < BISECTIONS; k++) {
      const mid = (a + b) / 2;
      if (mid === a || mid === b) break;
      chan(mid, i) < value ? (a = mid) : (b = mid);
    }
    return { z: (a + b) / 2, limited: false, range };
  }
  return { z: zMouth, limited: value > range[1] + LIMIT_TOLERANCE, range };
}

/**
 * Lamellen zu einer Lösung auflösen und auf das Machbare begrenzen.
 * @param s     Lösung aus solveHorn
 * @param spec  { count, thickness, start: { mode: "z" | "channel", value }, end: { mode: "mouth" | "z" | "channel", value } }
 *              Ende "channel": hier ist der Kanal so breit geworden, dass die Lamelle enden darf
 *              tip?: { start: boolean, end: boolean, length } – Beginn/Ende laufen in der Draufsicht über length [mm] auf TIP_WIDTH zu
 *              stagger?: { stages: 0…3, auto?: boolean, mode: "channel" | "z", channel, z: [z1, z2, z3] } – gestaffelter Beginn (bei Beginn nach
 *              Kanalbreite gilt dessen Wert auch für die Stufen, mode/channel sind dann ohne Wirkung): count Lamellen
 *              laufen ab start; jede Stufe setzt in jeden Kanal eine weitere Lamelle in die Mitte (Sektoren verdoppeln sich)
 * @returns {object | null}  null ohne Lamellen (rundes Horn, Anzahl 0, Dicke 0); sonst
 *   { count, baseCount, thickness, fractions, stages, stageStarts, starts (Achsenstelle des Beginns je Lamelle), staggerLimited, delta, zStart, zEnd, atThroat,
 *     channelStart, channelEnd (schmalster Kanal), startLimited, endLimited, endChannelRange, ok, paths, widths, tip } – Winkel im Bogenmaß, Längen
 *   in mm; count = tatsächliche Zahl der Lamellen (mit Staffelung (count + 1)·2^Stufen − 1, zu kurze entfallen); baseCount =
 *   Lamellen ab dem Beginn; stages = je Lamelle die Stufe (0 = ab dem Beginn); delta = Sektorwinkel am Mund; endAngle =
 *   Winkel, in dem sich der schmalste Kanal am Ende der Lamellen öffnet (auf der Wellenfront bei zEnd; im geraden Bereich und am Mund
 *   gleich delta, im Eingang kleiner); endAngles = Winkel der Wand, Lamellen und Gegenwand auf dieser Wellenfront, aufsteigend
 *   [−θ, ψ…, θ]; endWave = { zCenter, radius, halfAngle } dieser Wellenfront; zStart/zEnd =
 *   Achsenstellen der ersten und letzten Wellenfront; atThroat: die Lamellen der Stufe 0 beginnen an der Throat-Wellenfront und
 *   sind bis in die Throat-Ebene (z = 0) verlängert; paths = je Lamelle die Mittellinie [[x, z], …] mit VANE_SAMPLES + 1 Punkten
 *   (atThroat: ein Punkt mehr, in der Throat-Ebene; mit Spitzen Punkte am Spitzenende; leer, wenn nicht ok); ok = lang genug für
 *   eine Lamelle; widths = je Lamelle die Dicke an jedem Punkt; tip = { start, end, length } mit der wirksamen Spitzenlänge
 */
export function resolveVanes(s, spec) {
  if (!s || s.round || !spec || !(spec.count >= 1) || !(spec.thickness > 0)) return null;
  const n = Math.round(spec.count), t = spec.thickness, range = axisRange(s, n, t);
  const start = axisOf(s, n, t, spec.start.mode, spec.start.value, range);
  const zStart = start.z;
  // Ende nach Kanalbreite: gemeint ist der Kanal zwischen den Lamellen, die dort laufen – mit Staffelung nach den Stufen; deren
  // Beginn hängt nur vom Beginn ab (bei „automatisch“ gegen den Mund gerechnet)
  const stag = effectiveStagger(spec);
  const sizing = staggerStarts(s, n, t, stag, zStart, range[1]).starts;
  const byChannel = endByChannel(s, n, t, spec.end.mode === "channel" ? spec.end.value : 0, zStart, range[1], sizing);
  const end = spec.end.mode === "mouth" ? { z: range[1], limited: false }
    : spec.end.mode === "channel" ? byChannel : axisOf(s, n, t, spec.end.mode, spec.end.value, range);
  const zEnd = end.z, ok = zEnd - zStart >= MIN_LENGTH, atThroat = zStart === range[0] && range[2] <= 0;
  const stagger = ok ? staggerStarts(s, n, t, stag, zStart, zEnd) : { starts: [], limited: false };
  const S = stagger.starts.length, all = fractions((n + 1) * 2 ** S - 1);

  // Lamelle j (1…N): Stufe S − (Zweierpotenz von j), Stufe 0 ab dem Beginn; zu kurze Stufenlamellen entfallen
  const list = all.map((f, i) => {
    const stage = S - Math.min(twos(i + 1), S);
    return { f, stage, z: stage === 0 ? zStart : stagger.starts[stage - 1] };
  }).filter(v => !ok || zEnd - v.z >= MIN_LENGTH);
  const count = list.length;
  const a = measures(s, n, t, zStart), b = measures(s, count, t, zEnd);
  // Winkel der Lamellen und der Wand auf der letzten Wellenfront, aufsteigend (die laufenden Lamellen, auch nach entfallenen Stufenlamellen)
  const endAngles = [-b.w.halfAngle, ...list.map(v => rayAngle(s, v.f, b.w.halfAngle)).sort((x, y) => x - y), b.w.halfAngle];

  let paths = [];
  if (ok) {
    paths = list.map(({ f, z }) => {
      const p = [];
      for (let k = 0; k <= VANE_SAMPLES; k++) {
        const { zCenter, radius, halfAngle } = k === VANE_SAMPLES ? b.w : k === 0 && z === zStart ? a.w : measures(s, n, t, z + (zEnd - z) * k / VANE_SAMPLES).w;
        const psi = rayAngle(s, f, halfAngle);
        p.push([radius * Math.sin(psi), zCenter + radius * Math.cos(psi)]);
      }
      return p;
    });
    // Die Throat-Wellenfront schneidet die Achse ein paar Millimeter hinter der Throat-Ebene (r0 groß, Bogen flach): bis
    // in die Ebene verlängern, in Richtung des ersten Stücks
    if (atThroat) paths.forEach((p, i) => {
      if (list[i].stage !== 0) return;
      const [x0, z0] = p[0], [x1, z1] = p[1];
      if (z0 > 1e-9) p.unshift([x0 - (x1 - x0) / ((z1 - z0) || 1) * z0, 0]);
    });
  }
  // want: gewünschte Spitzenlänge (je Lamelle höchstens TIP_MAX_SHARE ihrer Länge, STEP aus den Formeln: brep/lamellen.js); length: kürzeste wirksame
  const tip = { start: !!spec.tip?.start && t > TIP_WIDTH, end: !!spec.tip?.end && t > TIP_WIDTH, length: 0, want: spec.tip?.length ?? 0 };
  const widths = paths.map(p => p.map(() => t));
  if (ok && (tip.start || tip.end) && spec.tip.length > 0) {
    let shortest = Infinity;
    paths = paths.map((p, i) => {
      const r = tapered(p, t, tip.start ? spec.tip.length : 0, tip.end ? spec.tip.length : 0);
      widths[i] = r.widths;
      shortest = Math.min(shortest, r.length);
      return r.path;
    });
    tip.length = shortest;
  }
  return {
    count, baseCount: n, thickness: t, fractions: list.map(v => v.f), stages: list.map(v => v.stage), stageStarts: stagger.starts, starts: list.map(v => v.z),
    staggerLimited: stagger.limited, delta: 2 * s.alpha2 / (count + 1),
    endAngle: Math.min(...endAngles.slice(1).map((g, i) => g - endAngles[i])), endAngles,
    endWave: { zCenter: b.w.zCenter, radius: b.w.radius, halfAngle: b.w.halfAngle },
    zStart, zEnd, atThroat, channelStart: a.channel, channelEnd: b.channel,
    startLimited: start.limited, endLimited: end.limited, endChannelRange: byChannel.range,
    ok, paths, widths, tip,
  };
}

/**
 * Weg und Dicken mit Spitzen: die Dicke läuft vom Ende über die Länge L (höchstens TIP_MAX_SHARE der Weglänge) linear von
 * TIP_WIDTH auf die volle Dicke; am Ende der Spitze kommt ein Punkt hinzu.
 * @returns {{ path, widths, length }}  length = kürzeste wirksame Spitzenlänge
 */
function tapered(path, t, startL, endL) {
  const cum = [0];
  for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]));
  const total = cum[cum.length - 1], cap = TIP_MAX_SHARE * total;
  const ls = Math.min(startL, cap), le = Math.min(endL, cap);
  const marks = [...cum];
  if (ls > 1e-6) marks.push(ls);
  if (le > 1e-6) marks.push(total - le);
  marks.sort((a, b) => a - b);
  const pts = [], widths = [];
  let seg = 0;
  for (const [i, a] of marks.entries()) {
    if (i && a - marks[i - 1] < 1e-6) continue;
    while (seg < path.length - 2 && cum[seg + 1] < a) seg++;
    const span = cum[seg + 1] - cum[seg] || 1, u = Math.min(1, Math.max(0, (a - cum[seg]) / span));
    pts.push({ a, p: [path[seg][0] + u * (path[seg + 1][0] - path[seg][0]), path[seg][1] + u * (path[seg + 1][1] - path[seg][1])] });
    widths.push(Math.min(t,
      ls > 0 ? TIP_WIDTH + (t - TIP_WIDTH) * a / ls : t,
      le > 0 ? TIP_WIDTH + (t - TIP_WIDTH) * (total - a) / le : t));
  }
  return { path: pts.map(q => q.p), widths, length: Math.min(ls || Infinity, le || Infinity) };
}

/** Umriss der Lamelle in der Draufsicht: die beiden Seitenlinien (±Dicke/2 senkrecht zur Mittellinie) [[x, z], …]; thickness: Zahl oder Dicke je Punkt. */
export const vaneOutline = plateOutline;

/**
 * Lamellen als eigene geschlossene Körper.
 * @param s       Lösung aus solveHorn
 * @param airTris Dreiecke des Luftkanals (Flächen ohne die Kappen)
 * @param vanes   resolveVanes-Ergebnis
 * @param wall    Wandstärke [mm]
 * @returns {{ surfaces: object[], overlap: number, cavity: number, count: number }}
 *   surfaces: je Lamelle ein Körper aus ebenen Flächen (section "lamellen", faces für STEP);
 *   overlap: Volumen [mm³], das die Lamellen in Deckel und Boden hinein überlappen (steckt doppelt im Netz-Volumen);
 *   cavity: Volumen [mm³] der Lamellen im Luftkanal (so viel weniger Luft)
 */
export function vaneBodies(s, airTris, vanes, wall) {
  const none = { surfaces: [], overlap: 0, cavity: 0, count: 0 };
  if (!vanes?.ok || !(wall >= 0)) return none;
  // ohne Wandstärke (nur Ansicht und Volumen) bleibt ein Hauch Eintauchtiefe, damit Deckel und Boden nicht mit den Flächen des Luftkanals flimmern
  const t = vanes.thickness, e = wall > 0 ? Math.min(EMBED_MAX, EMBED_FRACTION * wall) : EMBED_NO_WALL;
  const surfaces = [];
  let overlap = 0, cavity = 0;

  vanes.paths.forEach((path, i) => {
    // Höhen an den Stützstellen; am Mundbogen liegt der Punkt knapp außerhalb der Facetten (Sehne statt Bogen): ein Stück nach innen suchen
    const rows = [];
    for (let k = 0; k < path.length; k++) {
      const inward = k === 0 ? path[1] : k === path.length - 1 ? path[k - 1] : null;   // Nachbar nach innen (nur an den Enden)
      const gap = inward && Math.hypot(inward[0] - path[k][0], inward[1] - path[k][1]);
      let hs = null;
      for (const back of inward ? [0, 0.05, 0.2, 0.5] : [0]) {
        const f = back / (gap || 1);
        hs = heightsAt(airTris, path[k][0] + (inward ? (inward[0] - path[k][0]) * f : 0), path[k][1] + (inward ? (inward[1] - path[k][1]) * f : 0));
        if (hs) break;
      }
      if (!hs) return;
      rows.push({ top: hs.top + e, bottom: hs.bottom - e });
    }

    const widths = vanes.widths?.[i] ?? path.map(() => t);
    const { triangles, faces, ruled } = plateBody(path, widths, rows);
    surfaces.push({ name: `vane${i}`, section: "lamellen", oriented: true, rib: true, vane: true, triangles, faces, ruled });

    // Überlapp: 2e über die Grundfläche; Rest des Körpers liegt im Luftkanal
    const area = plateArea(path, widths);   // Grundfläche der Lamelle in der Draufsicht (Länge × Dicke, mit Spitzen)
    overlap += area * 2 * e;
    cavity += volumeOf(triangles) - area * 2 * e;
  });

  return { surfaces, overlap, cavity, count: surfaces.length };
}

/** Dreiecke des Luftkanals aus den Flächen des Körpers (Gitter oder fertige Dreiecke). */
export const airTriangles = surfaces => surfaceTriangles(surfaces);
