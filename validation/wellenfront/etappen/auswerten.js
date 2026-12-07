// Auswertung der Etappenrechnung (README.md): Gegenprobe gegen die vorab festgelegten Kriterien, Stand der Hörner.
//   npm run etappen:auswerten
//   npm run etappen:auswerten -- --referenzen    Etappe 3: ../referenzen.json aus den 6-mm-Läufen neu schreiben
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DRIVERS, siDriver, splFromThroat } from "../treiber.js";
import {
  ALL_CASES, CELL, CHECK_CASES, CORNER_CASES, FAR, FAR_CHECK, FINE, F_MAX, F_MIN, JOBS, LONGER, LOW, LOW_CHECK_CASES, OUTER_CASES,
  THROAT_ANGLE, TIME_CASES, job, lowJob,
} from "./plan.js";

export const RESULTS = fileURLToPath(new URL("./ergebnisse/", import.meta.url));

/** Kriterien, vor dem ersten Lauf festgelegt (README.md): je Horn, Treiber und Band [dB]. Nicht nachträglich anpassen. */
export const LIMITS = { mean: 0.2, max: 0.5 };
const BANDS = [[F_MIN, 100], [100, 800], [800, 3000], [3000, F_MAX]];   // 20–100 Hz seit 2026-12-07 (README.md)
const LOW_BANDS = [[F_MIN, 100]];                                       // Tieflauf der Ecke

/** Gespeicherte Läufe; ältere (Beginn über F_MIN oder andere Laufzeit als der Plan) zählen als offen und werden überschrieben. */
export function readResults(folder = RESULTS) {
  if (!existsSync(folder)) return {};
  const planned = Object.fromEntries(JOBS.map(j => [j.id, j]));
  const files = readdirSync(folder).filter(f => f.endsWith(".json"));
  const all = files.map(f => [f.slice(0, -5), JSON.parse(readFileSync(join(folder, f), "utf8"))]);
  return Object.fromEntries(all.filter(([id, r]) => r.f[0] <= F_MIN + 0.5 && (!planned[id] || r.duration_ms === planned[id].duration)));
}

/** Größte Abweichung zweier Läufe desselben Horns über die Treiber, je Band (Frequenzen wie bei a, b hat dieselben oder mehr). */
export function compare(a, b, bands = BANDS) {
  const out = bands.map(() => ({ mean: 0, max: 0 }));
  for (const values of Object.values(DRIVERS)) {
    const driver = siDriver(values);
    const [x, y] = [a, b].map(r => splFromThroat(driver, r.f, r.z, r.space));
    bands.forEach(([lo, hi], i) => {
      const d = a.f.map((f, k) => f >= lo && f <= hi + 1 ? Math.abs(x[k] - y[k]) : null).filter(v => v !== null);
      out[i].mean = Math.max(out[i].mean, d.reduce((s, v) => s + v, 0) / d.length);
      out[i].max = Math.max(out[i].max, d.reduce((s, v) => Math.max(s, v), 0));
    });
  }
  return out;
}

const passes = bands => bands.every(b => b.mean <= LIMITS.mean && b.max <= LIMITS.max);
const line = (bands, edges = BANDS) => bands.map((b, i) => `${edges[i][0]}–${edges[i][1]}: ${b.mean.toFixed(2)} / ${b.max.toFixed(1)}`).join("   ");
const usable = r => r.tail < 1e-3 && r.z.every(([re]) => re > 0);
const verdict = ok => ok ? "bestanden" : "NICHT bestanden";

/**
 * Gegenprobe: Gitter (6 gegen 4,5 mm), Hals (ebene gegen gekrümmte Front), Außenraum (1 gegen 4 m), Laufzeit (einfach gegen doppelt) und
 * Tieflauf der Ecke (8 gegen 16 m, nur 20–100 Hz).
 * @returns { complete, grid, throat, outer, time, low, lines }  bestanden je Prüfung (nur gültig, wenn complete)
 */
export function crossCheck(results) {
  const out = { complete: true, grid: true, throat: true, outer: true, time: true, low: true, lines: [] };
  // je Prüfung: Läufe holen, Brauchbarkeit, Vergleich mit dem ersten
  const pair = (key, name, label, jobs, bands = BANDS) => {
    const runs = jobs.map(j => results[j.id]);
    if (runs.some(r => !r)) { out.complete = false; out.lines.push(`  ${name.padEnd(13)} ${label}: Läufe fehlen noch`); return; }
    for (const r of runs) if (!usable(r)) { out[key] = false; out.lines.push(`  ${name.padEnd(13)} ${label}: Lauf unbrauchbar (Nachklingen ${r.tail.toExponential(1)} oder negative Leistung)`); }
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
  return out;
}

/** Lauf eines Horns für das Band: bei Eckhörnern unter LOW.split aus dem Tieflauf (gleiche Frequenzen), sonst der normale Lauf. */
export function merged(results, name) {
  const r = results[job(2, name).id];
  if (!r || !CORNER_CASES.includes(name)) return r;
  const low = results[lowJob(2, name).id];
  if (!low) return undefined;
  return { ...r, z: r.z.map((z, i) => r.f[i] < LOW.split ? low.z[i] : z), tail: Math.max(r.tail, low.tail), low: { far_m: low.far_m, tail: low.tail } };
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
  }
  const done = ALL_CASES.filter(name => merged(results, name));
  console.log(`\n## Hörner mit ${CELL} mm: ${done.length} von ${ALL_CASES.length} (Eckhörner mit Tieflauf unter ${LOW.split} Hz)`);
  const bad = done.filter(name => !usable(merged(results, name)) || (CORNER_CASES.includes(name) && !usable(results[lowJob(2, name).id])));
  if (bad.length) console.log("  unbrauchbar (länger rechnen): " + bad.join(", "));
  // Übergang Tieflauf → normaler Lauf: im Bereich darüber sollten beide übereinstimmen
  for (const name of CORNER_CASES.filter(n => done.includes(n))) {
    const d = compare(results[lowJob(2, name).id], results[job(2, name).id], [[LOW.split, LOW.fTop]]);
    console.log(`  ${name.padEnd(17)} Tieflauf gegen normalen Lauf ${line(d, [[LOW.split, LOW.fTop]])}`);
  }

  // Etappe 3: ../referenzen.json aus den 6-mm-Läufen neu schreiben (nur wenn alle da und brauchbar sind)
  if (process.argv.includes("--referenzen")) {
    if (done.length < ALL_CASES.length || bad.length || !c.complete || !c.grid || !c.outer || !c.time || !c.low) throw new Error("--referenzen: erst alle Läufe vollständig und brauchbar");
    const round = v => +v.toPrecision(6);
    const lines = [...done].sort().map(name => {
      const r = merged(results, name);
      return `${JSON.stringify(name)}: ${JSON.stringify({ h_mm: r.h_mm, steps: r.steps, f: r.f, z: r.z.map(([re, im]) => [round(re), round(im)]) })}`;
    });
    writeFileSync(new URL("../referenzen.json", import.meta.url), `{\n${lines.join(",\n")}\n}\n`);
    console.log(`\n../referenzen.json neu geschrieben: ${lines.length} Hörner, ${CELL} mm, ${merged(results, done[0]).f.length} Frequenzen ${F_MIN}–${F_MAX} Hz`);
  }
}
