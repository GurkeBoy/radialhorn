// Rippen auf der gerundeten Außenkante (runder Throat, Mundecken): Zeilen auf Strahlen um den Mittelpunkt der Kantenrundung.
// Gemeinsam für die Enden der Deckel- und Bodenrippen (wall-ribs.js) und die Querrippen der Seitenwände (flank-ribs.js).
//
// Lokal: a quer zur Rippe, d nach außen (0 = Außenkontur), u Höhe über der Achse. Mittelpunkt der Rundung C = (−rv, cu), Winkel φ von der
// Seitenwand (0, nach außen) bis zum Deckel (90°, nach oben). Die Rippe steht in jeder Zeile senkrecht zur Fläche: Höhe entlang des
// Strahls, freie Enden liegen in einer Strahlebene (stumpf, senkrecht zur Wand). Rampen zählen die Länge entlang der Fläche.
// Rampe „bündig zur Seite“ (flush): die Rippe läuft über die ganze Rundung, ihre Außenkante mündet in die Ebene der nächsten Wand (Deckelrippe
// in die Seitenwand, Seitenrippe in Deckel bzw. Boden); die Länge zählt dann waagrecht entlang der Rippe bis zu dieser Wand (flushHeight).

import { cumulative, profileTop, rampShape, tiltOf, tiltPoint } from "./plate-body.js";

/** Enden auf der Rundung, wenn „Verbinden“ aus ist: beidseits der Mitte (45°), damit Deckel- und Seitenrippe einander nicht berühren [rad]. */
export const DECK_END = Math.PI * 50 / 180, SIDE_END = Math.PI * 40 / 180;

const BISECTIONS = 20;
const SAMPLES = 16;           // Stichproben quer für den Werkstoff über der Fläche
const CHORD = 0.02;           // Sehnenhöhe der Oberkante höchstens [mm]
const CHORD_ROOT = 0.005;     // … am Fuß einer Kehle [mm]
const FOOT = 0.05;            // Oberkante bzw. Fuß der Kehle mindestens so weit über der Unterkante [mm]
const PROBE = 1;              // Neigung der Fläche quer zur Rippe: so weit neben der Mitte [mm]
const STEP_PHI = 1e-3;        // Stufe am stumpfen Ende einer Rippe auf der anderen: Abstand der beiden Zeilen [rad]
const RAMP_POINTS = 16;       // gebogene Rampe: zusätzliche Zeilen, zum Ende hin dichter

const lerp2 = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = ([x, z]) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };

/**
 * Lage in der Draufsicht am Ende einer Deckelrippe: (a, d) → [x, z]. d entlang des Wegs vom Ende J des Deckelstücks bis zur Außenkontur
 * (d = −Länge … 0), dahinter gerade weiter; a quer zur dort gemittelten Richtung (an J genau die des Deckelstücks).
 * @param curve  Wegpunkte zwischen J und der Außenkontur, nach außen
 * @param tJ     Richtung des Deckelstücks an J nach außen (null: aus dem Weg)
 * @param dir    Richtung über die Außenkontur hinaus, falls der Weg nur aus J besteht
 */
export function edgeFrame(J, curve, tJ, dir) {
  const Q = [J, ...curve.filter((p, i) => i > 0 || dist(p, J) > 1e-6)];
  const D = Q.slice(1).map((p, i) => { const l = dist(p, Q[i]) || 1; return [(p[0] - Q[i][0]) / l, (p[1] - Q[i][1]) / l]; });
  const V = Q.map((_, i) => i === 0 ? (tJ ?? D[0] ?? dir) : i === Q.length - 1 ? D[i - 1] : unit([D[i - 1][0] + D[i][0], D[i - 1][1] + D[i][1]]));
  const cum = cumulative(Q), total = cum.at(-1), dv = cum.map(c => c - total);
  return (a, d) => {
    let base, tan;
    if (Q.length < 2 || d <= dv[0]) { tan = V[0]; base = [Q[0][0] + (d - dv[0]) * tan[0], Q[0][1] + (d - dv[0]) * tan[1]]; }
    else if (d >= 0) { tan = V.at(-1); base = [Q.at(-1)[0] + d * tan[0], Q.at(-1)[1] + d * tan[1]]; }
    else {
      let i = 0;
      while (i + 2 < Q.length && d > dv[i + 1]) i++;
      const w = (d - dv[i]) / (dv[i + 1] - dv[i] || 1);
      base = lerp2(Q[i], Q[i + 1], w);
      tan = unit([V[i][0] + (V[i + 1][0] - V[i][0]) * w, V[i][1] + (V[i + 1][1] - V[i][1]) * w]);
    }
    return [base[0] - a * tan[1], base[1] + a * tan[0]];
  };
}

/**
 * Winkel der Zeilen von lo bis hi: gleichmäßig nach der Sehnenhöhe, mit gebogener Rampe zu deren freiem Ende hin dichter.
 * @param o  { rv, H, root (Kehle vorhanden), ramp: { length, shape } | null, end: freies Ende (= lo oder hi) }
 */
export function cornerAngles(lo, hi, { rv, H, root, ramp, end, extra = [] }) {
  const step = Math.min(2 * Math.sqrt(2 * CHORD / (rv + H)), root ? 2 * Math.sqrt(2 * CHORD_ROOT / rv) : Infinity);
  const n = Math.max(2, Math.ceil((hi - lo) / step)), list = [...Array.from({ length: n + 1 }, (_, i) => lo + (hi - lo) * i / n), ...extra];
  if (ramp?.length > 0) {
    const L = ramp.length / rv, sg = end === lo ? 1 : -1;
    for (let i = 1; i <= RAMP_POINTS; i++) list.push(end + sg * L * (ramp.shape === "linear" ? 1 : (i / RAMP_POINTS) ** 2));
  }
  return list.filter(p => p >= lo - 1e-12 && p <= hi + 1e-12).sort((a, b) => a - b).filter((p, i, l) => i === 0 || p - l[i - 1] > 1e-5);
}

/** Höhenanteil einer Rampe im Abstand x (entlang der Fläche) vom freien Ende; ohne Rampe 1. */
export const rampAt = (ramp, x, H) => ramp?.length > 0 ? rampShape(ramp.shape, x, ramp.length, H) : 1;

/** Länge vor der Rampe, auf der die Rippe noch keine Höhe hat (Kreisbogen mit größerem Radius als die Rippenhöhe): sie beginnt erst dahinter. */
export const rampGap = (ramp, H) => ramp?.shape === "round" && ramp.length > H ? ramp.length - Math.sqrt(2 * ramp.length * H - H * H) : 0;

/**
 * Höhe einer bündig auslaufenden Rippe über der Rundung auf dem Strahl im Winkel psi gegen die Wand, in deren Ebene sie ausläuft (Deckelrippe:
 * φ, Seitenrippe: 90° − φ). Außenkante: im Abstand x vor dieser Ebene um H · Rampe(x) über der Rundung, parallel zur Ebene gemessen – sie
 * läuft am Ende in die Ebene hinein und steht nirgends über sie hinaus.
 * Trifft die Rippe schräg auf die Wand, ist die Rundung im Schnitt entlang der Rippe eine Ellipse: a ihre Tiefe entlang des Wegs (quer zur Wand rv),
 * m der Weg entlang der Rippe je mm Höhe waagrecht nach außen (1: Höhe in der Ebene der Rippe; a / rv: Höhe senkrecht zur Wand). x zählt entlang der Rippe.
 */
export function flushHeight(psi, { rv, H, ramp, a = rv, m = 1 }) {
  const inside = h => {
    const w = (a + m * h) * Math.cos(psi), x = a - w;
    return x >= -1e-9 && (rv + h) * Math.sin(psi) <= Math.sqrt(Math.max(0, a * a - w * w)) * rv / a + H * rampAt(ramp, Math.max(0, x), H);
  };
  let lo = 0, hi = 2 * H;
  if (inside(hi)) return 2 * H;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; inside(mid) ? (lo = mid) : (hi = mid); }
  return lo;
}

/**
 * Winkel und Höhe über der Rundung zu einem Punkt der Außenkante (Umkehrung zu flushHeight): w entlang der Rippe ab der Mitte der Rundung, u über ihr.
 * Fuß (a·cos θ, rv·sin θ), Höhenrichtung (m·cos θ, sin θ); Newton vom Kreis aus (a = m·rv: schon genau).
 */
export function flushPoint(w, u, { rv, a = rv, m = 1 }) {
  const c = a - m * rv;
  let th = Math.atan2(m * u, w);
  for (let i = 0; i < 30; i++) {
    const s = Math.sin(th), k = Math.cos(th), d = (w * s - m * u * k - c * s * k) / (w * k + m * u * s - c * (k * k - s * s));
    th -= d;
    if (Math.abs(d) < 1e-15) break;
  }
  const s = Math.sin(th), k = Math.cos(th);
  return { th, h: ((w - a * k) * m * k + (u - rv * s) * s) / (m * m * k * k + s * s) };
}

/** Winkel psi des Knicks am Beginn einer bündigen Rampe auf der Rundung (null: sie beginnt davor). */
export const flushBreak = (rv, H, ramp, { a = rv, m = 1 } = {}) => ramp.length < a ? flushPoint(a - ramp.length, Math.sqrt(a * a - (a - ramp.length) ** 2) * rv / a + H, { rv, a, m }).th : null;

/**
 * Zeilen der Rippe auf der Rundung.
 * @param has      (a, d, u) → liegt der Punkt in der Schale?
 * @param toWorld  (a, d, u) → Weltpunkt
 * @param phis     Winkel der Zeilen (cornerAngles)
 * @param height   φ → Höhe über der Fläche [mm]
 * @param o        { rv, cu, t, e (Einbettung), rW, rK, dip, normal (Querschnitt auf die Flächennormale gekippt), limit (Bauhöhe, u), H (volle Höhe), tip (Winkel am freien Ende; fehlt: die Rippe läuft
 *                 durch) }; rW und rK auch als Funktion von φ
 * @returns {{ stations, added, embedded }}  stations wie für chainBody; added: Werkstoff über der Fläche, embedded: darunter [mm³]
 */
export function cornerStations(has, toWorld, phis, height, { rv, cu, t, e, rW, rK, dip, normal, limit = Infinity, H, tip }) {
  const joint = tip === phis[0] ? phis.at(-1) : phis[0], root = typeof rW === "function" ? rW : () => rW, head = typeof rK === "function" ? rK : () => rK;
  // Anteil, mit dem sich die Oberkante zur Fläche dreht (s. u.); durchgehende Rippe (ohne tip): an beiden Stößen null
  const weight = phi => tip === undefined ? Math.sin(2 * phi) ** 2 : Math.abs(phi - joint) / Math.abs(tip - joint);
  const hw = t / 2, span = hw + Math.max(root(phis[0]), root(phis.at(-1))), da = 2 * span / SAMPLES;
  const at = (r, phi) => [-rv + r * Math.cos(phi), cu + r * Math.sin(phi)];
  // Lage der Fläche auf dem Strahl φ im Querabstand a (gekippt: entlang der Hochachse des Querschnitts)
  const shell = (a, phi, tl = null) => {
    const inside = h => { const [a2, r] = tl ? tiltPoint(tl, a, h) : [a, h]; return has(a2, ...at(r, phi)); };
    let lo = 0, hi = 2 * rv + e;
    if (!inside(lo)) return null;
    for (let i = 0; i < BISECTIONS; i++) { const mid = (lo + hi) / 2; inside(mid) ? (lo = mid) : (hi = mid); }
    return lo;
  };
  const slope = phi => { const l = shell(-PROBE, phi), r = shell(PROBE, phi); return l === null || r === null ? 0 : (r - l) / (2 * PROBE); };
  // Neigung quer zur Rippe: an Seitenwand und Deckel gemessen, dazwischen dreht die Normale um die Kante (einzeln gemessen spränge sie von
  // Facette zu Facette, die Rippe warf Falten)
  // Senkrechte Rippen drehen sich nur zum Ende einer Rampe hin mit (sink: 0 am Stoß bzw. in voller Höhe, 1 am Ende auf null): die Fläche ist
  // quer zur Rippe oft leicht geneigt, mit gerader Oberkante verschwand eine Kante früher in ihr als die andere – es blieb eine dünne Lippe
  const s0 = slope(0), s1 = slope(Math.PI / 2);
  const rows = phis.map(phi => {
    const c = shell(0, phi) ?? rv, h = height(phi), rw = root(phi), rk = head(phi), sink = (1 - Math.min(1, h / H)) * weight(phi);
    const m = (normal ? 1 : sink) * (Math.cos(phi) ** 2 * s0 + Math.sin(phi) ** 2 * s1);
    const tl = m ? tiltOf({ tilt: -m / Math.hypot(1, m), pivot: c }) : null;
    const flank = [-hw, hw].map(a => shell(a, phi, tl) ?? c), low = Math.min(c, ...flank), bottom = low - e;
    // der Rest (Facetten, Krümmung quer zur Rippe): Oberkante am Ende auf der tieferen Flanke
    const top = Math.max(low + 1e-3, bottom + FOOT, Math.min(c + h - (c - low) * sink, Math.sin(phi) > 1e-6 ? (limit - cu) / Math.sin(phi) : Infinity));
    const row = { c, top, bottom, ...(rk > 0 ? { head: [{ a: rk, b: rk }, { a: rk, b: rk }] } : {}), ...(tl ? { tilt: tl.s, pivot: c } : {}) };
    if (rw > 0) row.root = [-hw - rw, hw + rw].map((a, q) => {
      const w = shell(a, phi, tl) ?? flank[q];
      return { a: rw, v: rw, base: Math.max(w - dip, bottom + FOOT), slope: (w - flank[q]) / rw };
    });
    return row;
  });
  const stations = rows.map((row, k) => {
    const tl = tiltOf(row);
    return { row, width: t, place: (o, h) => { const [a, r] = tiltPoint(tl, o, h); return toWorld(a, ...at(r, phis[k])); } };
  });
  let added = 0, embedded = 0;
  for (let k = 0; k + 1 < phis.length; k++) {
    const pm = (phis[k] + phis[k + 1]) / 2, dphi = phis[k + 1] - phis[k], bottom = (rows[k].bottom + rows[k + 1].bottom) / 2;
    for (let i = 0; i < SAMPLES; i++) {
      const a = -span + (i + 0.5) * da, tops = [rows[k], rows[k + 1]].map(r => profileTop(r, hw, a));
      if (tops.some(v => v === null)) continue;
      const w = shell(a, pm) ?? bottom, top = (tops[0] + tops[1]) / 2;
      if (top > w) added += (top * top - w * w) / 2 * dphi * da;
      const under = Math.min(top, w);
      if (under > bottom) embedded += (under * under - bottom * bottom) / 2 * dphi * da;
    }
  }
  return { stations, added, embedded };
}

/**
 * Durchgehende Rippe, wo Deckel- und Seitenrippe derselben Stelle sich auf der Rundung überlappen (Rampe bündig): je Winkel die höhere von
 * beiden. Als zwei Körper lagen sie seitlich nicht genau in einer Spur (Wellenfront gebogen, Seitenrippe eben) – das Ende der einen schaute
 * als kleine Ecke neben der anderen heraus.
 * @param from  Beginn (0 an der Seitenwand, größer hinter einem Zylinder)
 * @param deck  { lo, height, angles } der Deckelrippe ab lo; side { hi, height, angles } der Seitenrippe bis hi
 */
export function joinedCorner(from, deck, side) {
  // stumpfes Ende der einen auf der anderen: Stufe zwischen zwei dichten Zeilen
  const steps = [side.hi, side.hi + STEP_PHI, deck.lo - STEP_PHI, deck.lo].filter(p => p > from && p < Math.PI / 2);
  const phis = [from, Math.PI / 2, ...steps, ...deck.angles, ...side.angles].filter(p => p >= from && p <= Math.PI / 2).sort((a, b) => a - b).filter((p, i, l) => i === 0 || p - l[i - 1] > 1e-5);
  const height = phi => Math.max(phi >= deck.lo - STEP_PHI / 2 ? deck.height(Math.max(phi, deck.lo)) : 0, phi <= side.hi + STEP_PHI / 2 ? side.height(Math.min(phi, side.hi)) : 0);
  return { phis, height };
}
