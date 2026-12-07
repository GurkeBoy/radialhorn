// Auswertung der Etappenrechnung (README.md): Gegenprobe gegen die vorab festgelegten Kriterien, Stand der Hörner.
//   npm run etappen:auswerten
//   npm run etappen:auswerten -- --referenzen    Etappe 3: ../referenzen.json aus den 6-mm-Läufen neu schreiben
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DRIVERS, siDriver, splFromThroat } from "../treiber.js";
import {
  ALL_CASES, CELL, CHECK_CASES, CORNER_CASES, FAR, FAR_CHECK, FINE, F_MAX, F_MIN, GRID, HIGH, HIGH_GRID_EXTRA, HIGH_OUTER_CASES, JOBS, LONGER, LOW,
  LOW_CHECK_CASES, OUTER_CASES, THROAT_ANGLE, TIME_CASES, frequenciesOf, highJob, job, lowJob,
} from "./plan.js";

export const RESULTS = fileURLToPath(new URL("./ergebnisse/", import.meta.url));

/** Kriterien, vor dem ersten Lauf festgelegt (README.md): je Horn, Treiber und Band [dB]. Nicht nachträglich anpassen. */
export const LIMITS = { mean: 0.2, max: 0.5 };
const BANDS = [[F_MIN, 100], [100, 800], [800, 3000], [3000, F_MAX]];   // 20–100 Hz seit 2026-12-07 (README.md)
const LOW_BANDS = [[F_MIN, 100]];                                       // Tieflauf der Ecke
const HIGH_BANDS = [[3000, 6000], [6000, 12000], [12000, 20000]];       // Hochtonlauf (Etappe 4)

/** Gespeicherte Läufe; ältere (anderer Rasteranfang oder andere Laufzeit als der Plan) zählen als offen und werden überschrieben. */
export function readResults(folder = RESULTS) {
  if (!existsSync(folder)) return {};
  const planned = Object.fromEntries(JOBS.map(j => [j.id, j]));
  const files = readdirSync(folder).filter(f => f.endsWith(".json"));
  const all = files.map(f => [f.slice(0, -5), JSON.parse(readFileSync(join(folder, f), "utf8"))]);
  const current = ([id, r]) => planned[id] ? Math.abs(r.f[0] - frequenciesOf(planned[id])[0]) < 0.6 && r.duration_ms === planned[id].duration : r.f[0] <= F_MIN + 0.5;
  return Object.fromEntries(all.filter(current));
}

/**
 * Größte Abweichung zweier Läufe desselben Horns über die Treiber, je Band. Verglichen wird an den Frequenzen von a, die auch b hat
 * (zugeordnet nach dem Wert, nicht nach der Stelle: Hochtonläufe beginnen erst bei 1 kHz).
 */
export function compare(a, b, bands = BANDS) {
  const out = bands.map(() => ({ mean: 0, max: 0 }));
  const inB = a.f.map(f => b.f.findIndex(g => Math.abs(g - f) < 0.06));
  for (const values of Object.values(DRIVERS)) {
    const driver = siDriver(values);
    const [x, y] = [a, b].map(r => splFromThroat(driver, r.f, r.z, r.space));
    bands.forEach(([lo, hi], i) => {
      const d = a.f.map((f, k) => f >= lo && f <= hi + 1 && inB[k] >= 0 ? Math.abs(x[k] - y[inB[k]]) : null).filter(v => v !== null);
      out[i].mean = Math.max(out[i].mean, d.reduce((s, v) => s + v, 0) / d.length);
      out[i].max = Math.max(out[i].max, d.reduce((s, v) => Math.max(s, v), 0));
    });
  }
  return out;
}

const passes = bands => bands.every(b => b.mean <= LIMITS.mean && b.max <= LIMITS.max);
const line = (bands, edges = BANDS) => bands.map((b, i) => `${edges[i][0]}–${edges[i][1]}: ${b.mean.toFixed(2)} / ${b.max.toFixed(1)}`).join("   ");
// Brauchbar: Nachklingen klein, nirgends negative Leistung, und der Rest des Nachklingens klein gegen den kleinsten Realteil-Anteil Re/|Z|
// (sonst verfälscht er den Realteil bei tiefen Frequenzen; Regel und Eichung README.md, Etappe 5)
export const TAIL_SHARE = 5e-4;
export const usable = r => r.tail < 1e-3 && r.z.every(([re]) => re > 0) && r.tail <= TAIL_SHARE * Math.min(...r.z.map(([re, im]) => re / Math.hypot(re, im)));
const verdict = ok => ok ? "bestanden" : "NICHT bestanden";

/**
 * Gegenprobe: Gitter (6 gegen 4,5 mm), Hals (ebene gegen gekrümmte Front), Außenraum (1 gegen 4 m), Laufzeit (einfach gegen doppelt) und
 * Tieflauf der Ecke (8 gegen 16 m, nur 20–100 Hz); Hochtonlauf: Gitter, Hals, Außenraum und Laufzeit in 3–20 kHz.
 * @returns { complete, grid, throat, outer, time, low, highGrid, highThroat, highOuter, highTime, lines }  bestanden je Prüfung (nur
 *   gültig, wenn complete)
 */
export function crossCheck(results) {
  const out = { complete: true, grid: true, throat: true, outer: true, time: true, low: true, highGrid: true, highThroat: true, highOuter: true, highTime: true, lines: [] };
  // je Prüfung: Läufe holen, Brauchbarkeit, Vergleich mit dem ersten
  const pair = (key, name, label, jobs, bands = BANDS) => {
    const runs = jobs.map(j => results[j.id]);
    if (runs.some(r => !r)) { out.complete = false; out.lines.push(`  ${name.padEnd(13)} ${label}: Läufe fehlen noch`); return; }
    for (const r of runs) if (!usable(r)) { out[key] = false; out.lines.push(`  ${name.padEnd(13)} ${label}: Lauf unbrauchbar (Nachklingen ${r.tail.toExponential(1)} zu groß oder negative Leistung)`); }
    const d = compare(runs[0], runs[1], bands);
    out[key] &&= passes(d);
    out.lines.push(`  ${name.padEnd(13)} ${label.padEnd(24)} ${line(d, bands)}   ${verdict(passes(d))}`);
  };
  for (const name of CHECK_CASES) {
    pair("grid", name, `Gitter ${CELL} gegen ${FINE} mm`, [job(1, name), job(1, name, FINE)]);
    pair("throat", name, `Hals eben gegen ${THROAT_ANGLE}°`, [job(1, name), job(1, name, CELL, THROAT_ANGLE)]);
  }
  for (const name of OUTER_CASES) pair("outer", name, `Außenraum ${FAR} gegen ${FAR_CHECK} m`, [job(1, name), job(1, name, CELL, 0, FAR_CHECK)]);
  for (const name of TIME_CASES) {
    const [a, b] = [job(1, name), job(1, name, CELL, 0, FAR, LONGER)];
    pair("time", name, `Laufzeit ${a.duration} gegen ${b.duration} ms`, [a, b]);
  }
  for (const name of LOW_CHECK_CASES) pair("low", name, `Tieflauf ${LOW.far} gegen ${LOW.check.far} m`, [lowJob(1, name), lowJob(1, name, LOW.check.far)], LOW_BANDS);
  for (const name of CHECK_CASES) {
    pair("highGrid", name, `Hoch: Gitter ${HIGH.cell} gegen ${HIGH.fine} mm`, [highJob(1, name), highJob(1, name, { cell: HIGH.fine })], HIGH_BANDS);
    pair("highThroat", name, `Hoch: Hals eben gegen ${THROAT_ANGLE}°`, [highJob(1, name), highJob(1, name, { angle: THROAT_ANGLE })], HIGH_BANDS);
  }
  for (const name of HIGH_GRID_EXTRA) pair("highGrid", name, `Hoch: Gitter ${HIGH.cell} gegen ${HIGH.fine} mm`, [highJob(1, name), highJob(1, name, { cell: HIGH.fine })], HIGH_BANDS);
  for (const name of HIGH_OUTER_CASES) {
    pair("highOuter", name, `Hoch: Außenraum ${HIGH.far} gegen ${HIGH.check.far} m`, [highJob(1, name), highJob(1, name, { far: HIGH.check.far })], HIGH_BANDS);
    pair("highTime", name, `Hoch: Laufzeit ${HIGH.duration} gegen ${HIGH.duration * HIGH.check.longer} ms`, [highJob(1, name), highJob(1, name, { longer: HIGH.check.longer })], HIGH_BANDS);
  }
  return out;
}

/** Bestanden alle Prüfungen, von denen das Weiterrechnen abhängt? (Hals ist keine Bedingung, siehe README.md) */
export const mayContinue = c => c.complete && c.grid && c.outer && c.time && c.low && c.highGrid && c.highOuter && c.highTime;

/**
 * Lauf eines Horns für das ganze Band (GRID): ab HIGH.split der Hochtonlauf, bei Eckhörnern unter LOW.split der Tieflauf, sonst der normale
 * Lauf. Fehlt ein nötiger Lauf: undefined.
 */
export function merged(results, name) {
  const r = results[job(2, name).id], high = results[highJob(2, name).id];
  const low = CORNER_CASES.includes(name) ? results[lowJob(2, name).id] : r;
  if (!r || !high || !low) return undefined;
  const at = (run, f) => run.z[run.f.findIndex(g => Math.abs(g - f) < 0.06)];
  const f = GRID.map(v => +v.toFixed(1));
  const z = f.map(v => at(v >= HIGH.split ? high : v < LOW.split ? low : r, v));
  if (z.some(v => !v)) throw new Error(`${name}: Frequenzraster der Läufe passt nicht zu GRID`);
  return { ...r, f, z, tail: Math.max(r.tail, low.tail, high.tail), high: { h_mm: high.h_mm, tail: high.tail } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const results = readResults();
  console.log(`\n## Gegenprobe (Mittel / Größtwert [dB], Grenzen ${LIMITS.mean} / ${LIMITS.max}, ungünstigster Treiber)`);
  const c = crossCheck(results);
  console.log(c.lines.join("\n"));
  const stop = "NICHT bestanden – nicht weiterrechnen, erst entscheiden (README.md)";
  if (c.complete) {
    console.log(`\n  Gitter: ${c.grid ? "bestanden – die Hörner können mit " + CELL + " mm gerechnet werden" : stop}`);
    console.log(`  Hals:   ${c.throat ? "die Krümmung der Front ist unerheblich" : "die Krümmung der Front ist NICHT unerheblich – der Hochton hängt am Treiber (README.md)"}`);
    console.log(`  Außen:  ${c.outer ? `bestanden – ${FAR} m Außenraum reichen (Schallwand, frei stehend)` : stop}`);
    console.log(`  Zeit:   ${c.time ? "bestanden – die Laufzeiten reichen" : stop}`);
    console.log(`  Ecke:   ${c.low ? `bestanden – der Tieflauf mit ${LOW.far} m Außenraum reicht` : stop}`);
    console.log(`  Hoch:   Gitter ${c.highGrid ? "bestanden" : stop}; Außenraum ${c.highOuter ? "bestanden" : stop}; Laufzeit ${c.highTime ? "bestanden" : stop}`);
    console.log(`          Hals ${c.highThroat ? "bestanden – die Krümmung der Front ist auch im Hochton unerheblich" : "NICHT bestanden – oberhalb der betroffenen Frequenz hängt das Ergebnis vom Treiber ab (README.md)"}`);
  }
  const done = ALL_CASES.filter(name => merged(results, name));
  console.log(`\n## Hörner: ${done.length} von ${ALL_CASES.length} vollständig (${CELL} mm, ab ${HIGH.split} Hz Hochtonlauf ${HIGH.cell} mm, Eckhörner unter ${LOW.split} Hz Tieflauf)`);
  const parts = name => [job(2, name), highJob(2, name), ...(CORNER_CASES.includes(name) ? [lowJob(2, name)] : [])].map(j => results[j.id]);
  const bad = done.filter(name => parts(name).some(r => !usable(r)));
  if (bad.length) console.log("  unbrauchbar (länger rechnen): " + bad.join(", "));
  // Übergang Tieflauf → normaler Lauf: im Bereich darüber sollten beide übereinstimmen
  for (const name of CORNER_CASES.filter(n => done.includes(n))) {
    const d = compare(results[lowJob(2, name).id], results[job(2, name).id], [[LOW.split, LOW.fTop]]);
    console.log(`  ${name.padEnd(17)} Tieflauf gegen normalen Lauf ${line(d, [[LOW.split, LOW.fTop]])}`);
  }
  // Übergang normaler Lauf → Hochtonlauf
  for (const name of done) {
    const d = compare(results[highJob(2, name).id], results[job(2, name).id], [[HIGH.fLow, HIGH.split]]);
    console.log(`  ${name.padEnd(17)} Hochtonlauf gegen normalen Lauf ${line(d, [[HIGH.fLow, HIGH.split]])}`);
  }

  // Etappe 3: ../referenzen.json aus den 6-mm-Läufen neu schreiben (nur wenn alle da und brauchbar sind)
  if (process.argv.includes("--referenzen")) {
    if (done.length < ALL_CASES.length || bad.length || !mayContinue(c)) throw new Error("--referenzen: erst alle Läufe vollständig und brauchbar");
    const round = v => +v.toPrecision(6);
    const lines = [...done].sort().map(name => {
      const r = merged(results, name);
      return `${JSON.stringify(name)}: ${JSON.stringify({ h_mm: r.h_mm, steps: r.steps, f: r.f, z: r.z.map(([re, im]) => [round(re), round(im)]) })}`;
    });
    writeFileSync(new URL("../referenzen.json", import.meta.url), `{\n${lines.join(",\n")}\n}\n`);
    console.log(`\n../referenzen.json neu geschrieben: ${lines.length} Hörner, ${CELL} mm, ${merged(results, done[0]).f.length} Frequenzen ${F_MIN}–${Math.round(GRID.at(-1))} Hz`);
  }
}
