// Die Läufe der Etappenrechnung (README.md). Je Lauf eine Ergebnisdatei ergebnisse/<id>.json.
import { CASES } from "../faelle3d.js";

export const F_MAX = 6000;            // Auswertung bis hier [Hz]
export const PULSE_F_MAX = 8000;      // Anregung des Pulses [Hz]
export const CELL = 6;                // Zellgröße am Horn [mm]
export const FINE = 4.5;              // Gegenprobe [mm]
export const THROAT_ANGLE = 10;       // halber Austrittswinkel der gekrümmten Front [°] (Annahme, kein Treiberdatum)

/** Hörner der Gegenprobe. */
export const CHECK_CASES = ["standard", "neu-oval"];

/** Alle Hörner des Bandes: alles ohne Boden (wie referenzen.json). */
export const ALL_CASES = Object.keys(CASES).filter(name => !CASES[name].floor);

// Rechenzeit der Anregung [ms]: wie bei den gespeicherten 3-kHz-Referenzen, damit auch lange Hörner ausklingen
const DURATION = { traktrix: 320, "neu-radial": 120, "neu-rund": 120, "neu-ecke-weit": 120, "neu-ecke-schmal": 120, "neu-ecke-ellipse": 120 };

// grobe Schätzung [min] aus dem gemessenen Lauf "standard, 6 mm, 100 ms = 27 min" (i7-6500U); frei stehend gemessen ≈ 3,3-mal so lang
const estimate = (name, cell, duration) => Math.round(27 * duration / 100 * (CELL / cell) ** 4 * (CASES[name].mount === "free" ? 3.3 : 1));

/**
 * @param stage  1 = Gegenprobe, 2 = alle Hörner
 * @returns { id, stage, name, cell, angle (0 = ebene Front), duration [ms], minutes }
 */
export function job(stage, name, cell = CELL, angle = 0) {
  const duration = DURATION[name] ?? 100;
  const id = `${name}--${cell}mm${angle ? `-kappe${angle}` : ""}`;
  return { id, stage, name, cell, angle, duration, minutes: estimate(name, cell, duration) };
}

const check = CHECK_CASES.flatMap(name => [job(1, name), job(1, name, CELL, THROAT_ANGLE), job(1, name, FINE)]);

export const JOBS = [...check, ...ALL_CASES.map(name => job(2, name)).filter(j => !check.some(c => c.id === j.id))];
