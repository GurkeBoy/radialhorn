// Die Läufe der Etappenrechnung (README.md). Je Lauf eine Ergebnisdatei ergebnisse/<id>.json.
import { CASES } from "../faelle3d.js";

export const F_MIN = 20;              // Auswertung ab hier [Hz] (bis 2026-12-07: 100)
export const F_MAX = 6000;            // Auswertung bis hier [Hz]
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

/** Hörner der Gegenprobe: Gitter und Hals; Außenraum 1 gegen 4 m (frei stehend); Laufzeit; Tieflauf der Ecke 8 gegen 16 m. */
export const CHECK_CASES = ["standard", "neu-oval"];
export const OUTER_CASES = ["frei-radial"];
export const TIME_CASES = ["ecke-lang", "frei-radial"];
export const LOW_CHECK_CASES = ["ecke-lang", "neu-ecke-weit"];

/** Alle Hörner des Bandes: alles ohne Boden (wie referenzen.json). */
export const ALL_CASES = Object.keys(CASES).filter(name => !CASES[name].floor);

/** Hörner in der Raumecke (Raumwinkel π; etappen.test.js prüft die Liste gegen horn.js). */
export const CORNER_CASES = ["ecke", "ecke-lang", "ecke-120", "neu-ecke-weit", "neu-ecke-schmal", "neu-ecke-ellipse"];

// Rechenzeit der Anregung [ms]: doppelt so lang wie bei den früheren 3-kHz-Referenzen – ab 20 Hz verfälscht sonst der Rest des Nachklingens
// den sehr kleinen Realteil am Hals (README.md, 2026-12-07)
const DURATION = { traktrix: 640, "neu-radial": 240, "neu-rund": 240, "neu-ecke-weit": 240, "neu-ecke-schmal": 240, "neu-ecke-ellipse": 240 };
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

/** Tieflauf eines Eckhorns (far = LOW.far) bzw. seine Gegenprobe (LOW.check.far). */
export const lowJob = (stage, name, far = LOW.far) => job(stage, name, CELL, 0, far, 1, true);

const check = [
  ...CHECK_CASES.flatMap(name => [job(1, name), job(1, name, CELL, THROAT_ANGLE), job(1, name, FINE)]),
  ...OUTER_CASES.flatMap(name => [job(1, name), job(1, name, CELL, 0, FAR_CHECK)]),
  ...TIME_CASES.flatMap(name => [job(1, name), job(1, name, CELL, 0, FAR, LONGER)]),
  ...LOW_CHECK_CASES.flatMap(name => [lowJob(1, name), lowJob(1, name, LOW.check.far)]),
];
const unique = jobs => jobs.filter((j, i) => jobs.findIndex(k => k.id === j.id) === i);

export const JOBS = unique([
  ...check,
  ...ALL_CASES.flatMap(name => [job(2, name), ...(CORNER_CASES.includes(name) ? [lowJob(2, name)] : [])]),
]);
