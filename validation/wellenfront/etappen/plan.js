// Die Läufe der Etappenrechnung (README.md). Je Lauf eine Ergebnisdatei ergebnisse/<id>.json.
import { logFrequencies } from "../../../src/simulation.js";
import { CASES } from "../faelle3d.js";

export const F_MIN = 20;              // Auswertung ab hier [Hz] (bis 2026-12-07: 100)
export const F_MAX = 6000;            // normaler Lauf bis hier [Hz]
export const F_TOP = 20000;           // Hochtonlauf: bis zum ersten Rasterpunkt ab hier [Hz]
export const PULSE_F_MAX = 8000;      // Anregung des Pulses [Hz]
export const CELL = 6;                // Zellgröße am Horn [mm]
export const FINE = 4.5;              // Gegenprobe [mm]
export const THROAT_ANGLE = 10;       // halber Austrittswinkel der gekrümmten Front [°] (Annahme, kein Treiberdatum)
export const FAR = 1;                 // Außenraum bis zur absorbierenden Schicht [m]
export const FAR_CHECK = 4;           // Gegenprobe des Außenraums [m]

/**
 * Tieflauf der Raumecke (README.md, 2026-12-07): großer Außenraum mit groben Zellen weit draußen, langsamer Puls, nur tiefe Frequenzen.
 * Unter split gilt er statt des normalen Laufs. check: Gegenprobe des Außenraums.
 */
export const LOW = { far: 8, hMax: 40, pulse: 1500, fTop: 300, split: 100, check: { far: 16, hMax: 60 } };

/**
 * Hochtonlauf (README.md, Etappe 4): feines Gitter, kleiner Außenraum, kurze Laufzeit, Puls bis 26,7 kHz, Frequenzen ab fLow. Ab split gilt
 * er statt des normalen Laufs. fine / check: Gegenproben von Gitter, Außenraum und Laufzeit.
 */
export const HIGH = { cell: 1.8, fine: 1.35, far: 0.15, margin: 0.03, duration: 50, pulse: 26700, fLow: 1000, split: 3000, check: { far: 0.3, longer: 2 } };

/** Frequenzraster aller Läufe: logFrequencies(F_MIN, F_MAX, 24), mit derselben Schrittweite fortgesetzt bis zum ersten Punkt ≥ F_TOP. */
export const GRID = (() => {
  const base = logFrequencies(F_MIN, F_MAX, 24), r = base[1] / base[0], out = [...base];
  while (out.at(-1) < F_TOP) out.push(F_MIN * r ** out.length);
  return out;
})();

/** Hörner der Gegenprobe: Gitter und Hals; Außenraum 1 gegen 4 m (frei stehend); Laufzeit; Tieflauf der Ecke 8 gegen 16 m. */
export const CHECK_CASES = ["standard", "neu-oval"];
export const OUTER_CASES = ["frei-radial"];
export const TIME_CASES = ["ecke-lang", "frei-radial", "hoch-ellipse-frei"];
export const LOW_CHECK_CASES = ["ecke-lang", "neu-ecke-weit"];
export const HIGH_OUTER_CASES = ["ecke-lang", "frei-radial"];
export const HIGH_GRID_EXTRA = ["hoch-dreiviertel"];   // Etappe 5: kleinster Hals, nur Gitter im Hochtonlauf

/** Alle Hörner des Bandes: alles ohne Boden (wie referenzen.json). */
export const ALL_CASES = Object.keys(CASES).filter(name => !CASES[name].floor);

/** Hörner in der Raumecke (Raumwinkel π; etappen.test.js prüft die Liste gegen horn.js). */
export const CORNER_CASES = ["ecke", "ecke-lang", "ecke-120", "neu-ecke-weit", "neu-ecke-schmal", "neu-ecke-ellipse"];

// Rechenzeit der Anregung [ms]: doppelt so lang wie bei den früheren 3-kHz-Referenzen – ab 20 Hz verfälscht sonst der Rest des Nachklingens
// den sehr kleinen Realteil am Hals (README.md, 2026-12-07)
const DURATION = { traktrix: 640, "neu-radial": 240, "neu-rund": 240, "neu-ecke-weit": 240, "neu-ecke-schmal": 240, "neu-ecke-ellipse": 240,
  // kleine Hörner: der Realteil am Hals ist unter 30 Hz winzig, mit 200 ms verletzten sie die Brauchbarkeitsregel (auswerten.js, README.md)
  "hoch-ellipse-frei": 1600, "hoch-rund-frei": 800, "hoch-dreiviertel": 800, "frei-hochton": 800, "hoch-oval": 800, "hoch-rechteck": 800, "hoch-radial": 800 };
export const LONGER = 2;              // Gegenprobe der Laufzeit: so viel länger

// grobe Schätzung [min] aus dem gemessenen Lauf "standard, 6 mm, 100 ms = 27 min" (i7-6500U); frei stehend gemessen ≈ 3,3-mal so lang,
// 4 m Außenraum ≈ 10-mal so viele Zellen, Tieflauf ≈ 5-mal (16 m: 10-mal)
const estimate = (name, cell, duration, far, low) => Math.round(27 * duration / 100 * (CELL / cell) ** 4 * (CASES[name].mount === "free" ? 3.3 : 1)
  * (low ? (far > LOW.far ? 10 : 5) : far > FAR ? 10 : 1));

/**
 * @param stage   1 = Gegenprobe, 2 = alle Hörner
 * @param longer  Laufzeit × longer (Gegenprobe der Laufzeit)
 * @param low     Tieflauf (LOW): far ist dann LOW.far oder LOW.check.far
 * @returns { id, stage, name, cell, angle (0 = ebene Front), far [m], hMax [mm, nur Tieflauf], low, duration [ms], minutes }
 */
export function job(stage, name, cell = CELL, angle = 0, far = FAR, longer = 1, low = false) {
  const duration = (DURATION[name] ?? 200) * longer;
  const id = `${name}--${cell}mm${angle ? `-kappe${angle}` : ""}${low ? `-tief${far}m` : far !== FAR ? `-aussen${far}m` : ""}${longer !== 1 ? `-${duration}ms` : ""}`;
  const hMax = low ? (far > LOW.far ? LOW.check.hMax : LOW.hMax) : undefined;
  return { id, stage, name, cell, angle, far, hMax, low, duration, minutes: estimate(name, cell, duration, far, low) };
}

/** Tieflauf eines Eckhorns (far = LOW.far) bzw. seine Gegenprobe (LOW.check.far, doppelte Laufzeit: sonst zu viel Nachklingen). */
export const lowJob = (stage, name, far = LOW.far) => job(stage, name, CELL, 0, far, far > LOW.far ? 2 : 1, true);

/** Hochtonlauf (HIGH) bzw. seine Gegenproben: andere Zellgröße, gekrümmte Front, größerer Außenraum, längere Laufzeit. */
export function highJob(stage, name, { cell = HIGH.cell, angle = 0, far = HIGH.far, longer = 1 } = {}) {
  const duration = HIGH.duration * longer;
  const id = `${name}--hoch${cell}mm${angle ? `-kappe${angle}` : ""}${far !== HIGH.far ? `-aussen${far}m` : ""}${longer !== 1 ? `-${duration}ms` : ""}`;
  // grobe CPU-Schätzung wie oben, kleiner Außenraum ≈ ein Viertel der Zellen
  const minutes = Math.round(27 * duration / 100 * (CELL / cell) ** 4 * (CASES[name].mount === "free" ? 3.3 : 1) / 4 * (far > HIGH.far ? 3 : 1));
  return { id, stage, name, cell, angle, far, hMax: 2.5 * cell, high: true, duration, minutes };
}

/** Frequenzen eines Laufs aus GRID: normal bis F_MAX, Tieflauf bis LOW.fTop, Hochtonlauf ab HIGH.fLow. */
export const frequenciesOf = j => GRID.filter(f => j.high ? f >= HIGH.fLow - 0.5 : f <= (j.low ? LOW.fTop : F_MAX) + 0.5);

const check = [
  ...CHECK_CASES.flatMap(name => [job(1, name), job(1, name, CELL, THROAT_ANGLE), job(1, name, FINE)]),
  ...OUTER_CASES.flatMap(name => [job(1, name), job(1, name, CELL, 0, FAR_CHECK)]),
  ...TIME_CASES.flatMap(name => [job(1, name), job(1, name, CELL, 0, FAR, LONGER)]),
  ...LOW_CHECK_CASES.flatMap(name => [lowJob(1, name), lowJob(1, name, LOW.check.far)]),
  ...CHECK_CASES.flatMap(name => [highJob(1, name), highJob(1, name, { cell: HIGH.fine }), highJob(1, name, { angle: THROAT_ANGLE })]),
  ...HIGH_OUTER_CASES.flatMap(name => [highJob(1, name), highJob(1, name, { far: HIGH.check.far }), highJob(1, name, { longer: HIGH.check.longer })]),
  ...HIGH_GRID_EXTRA.flatMap(name => [highJob(1, name), highJob(1, name, { cell: HIGH.fine })]),
];
const unique = jobs => jobs.filter((j, i) => jobs.findIndex(k => k.id === j.id) === i);

export const JOBS = unique([
  ...check,
  ...ALL_CASES.flatMap(name => [job(2, name), ...(CORNER_CASES.includes(name) ? [lowJob(2, name)] : []), highJob(2, name)]),
]);
