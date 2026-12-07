// Auswertung der Etappenrechnung (README.md): Gegenprobe gegen die vorab festgelegten Kriterien, Stand der Hörner.
//   npm run etappen:auswerten
//   npm run etappen:auswerten -- --referenzen    Etappe 3: ../referenzen.json aus den 6-mm-Läufen neu schreiben
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DRIVERS, siDriver, splFromThroat } from "../treiber.js";
import { ALL_CASES, CELL, CHECK_CASES, FINE, F_MAX, THROAT_ANGLE, job } from "./plan.js";

export const RESULTS = fileURLToPath(new URL("./ergebnisse/", import.meta.url));

/** Kriterien, vor dem ersten Lauf festgelegt (README.md): je Horn, Treiber und Band [dB]. Nicht nachträglich anpassen. */
export const LIMITS = { mean: 0.2, max: 0.5 };
const BANDS = [[100, 800], [800, 3000], [3000, F_MAX]];

export function readResults(folder = RESULTS) {
  if (!existsSync(folder)) return {};
  const files = readdirSync(folder).filter(f => f.endsWith(".json"));
  return Object.fromEntries(files.map(f => [f.slice(0, -5), JSON.parse(readFileSync(join(folder, f), "utf8"))]));
}

/** Größte Abweichung zweier Läufe desselben Horns über die Treiber, je Band. */
export function compare(a, b) {
  const bands = BANDS.map(() => ({ mean: 0, max: 0 }));
  for (const values of Object.values(DRIVERS)) {
    const driver = siDriver(values);
    const [x, y] = [a, b].map(r => splFromThroat(driver, r.f, r.z, r.space));
    BANDS.forEach(([lo, hi], i) => {
      const d = a.f.map((f, k) => f >= lo && f <= hi + 1 ? Math.abs(x[k] - y[k]) : null).filter(v => v !== null);
      bands[i].mean = Math.max(bands[i].mean, d.reduce((s, v) => s + v, 0) / d.length);
      bands[i].max = Math.max(bands[i].max, d.reduce((s, v) => Math.max(s, v), 0));
    });
  }
  return bands;
}

const passes = bands => bands.every(b => b.mean <= LIMITS.mean && b.max <= LIMITS.max);
const line = bands => bands.map((b, i) => `${BANDS[i][0]}–${BANDS[i][1]}: ${b.mean.toFixed(2)} / ${b.max.toFixed(1)}`).join("   ");
const usable = r => r.tail < 1e-3 && r.z.every(([re]) => re > 0);

/**
 * Gegenprobe: Gitter (6 gegen 4,5 mm) und Hals (ebene gegen gekrümmte Front).
 * @returns { complete, grid, throat, lines }  grid / throat: bestanden (nur gültig, wenn complete)
 */
export function crossCheck(results) {
  const out = { complete: true, grid: true, throat: true, lines: [] };
  for (const name of CHECK_CASES) {
    const [base, curved, fine] = [job(1, name), job(1, name, CELL, THROAT_ANGLE), job(1, name, FINE)].map(j => results[j.id]);
    if (!base || !curved || !fine) { out.complete = false; out.lines.push(`  ${name}: Läufe fehlen noch`); continue; }
    for (const r of [base, curved, fine]) if (!usable(r)) { out.grid = false; out.lines.push(`  ${name}: Lauf unbrauchbar (Nachklingen ${r.tail.toExponential(1)} oder negative Leistung)`); }
    const g = compare(base, fine), t = compare(base, curved);
    out.grid &&= passes(g);
    out.throat &&= passes(t);
    out.lines.push(`  ${name.padEnd(10)} Gitter ${CELL} gegen ${FINE} mm   ${line(g)}   ${passes(g) ? "bestanden" : "NICHT bestanden"}`);
    out.lines.push(`  ${name.padEnd(10)} Hals eben gegen ${THROAT_ANGLE}°      ${line(t)}   ${passes(t) ? "bestanden" : "NICHT bestanden"}`);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const results = readResults();
  console.log(`\n## Gegenprobe (Mittel / Größtwert [dB], Grenzen ${LIMITS.mean} / ${LIMITS.max}, ungünstigster Treiber)`);
  const c = crossCheck(results);
  console.log(c.lines.join("\n"));
  if (c.complete) {
    console.log(`\n  Gitter: ${c.grid ? "bestanden – die Hörner können mit " + CELL + " mm gerechnet werden" : "NICHT bestanden – nicht weiterrechnen, erst entscheiden (README.md)"}`);
    console.log(`  Hals:   ${c.throat ? "die Krümmung der Front ist unerheblich" : "die Krümmung der Front ist NICHT unerheblich – der Hochton hängt am Treiber (README.md)"}`);
  }
  const done = ALL_CASES.filter(name => results[job(2, name).id]);
  console.log(`\n## Hörner mit ${CELL} mm: ${done.length} von ${ALL_CASES.length}`);
  const bad = done.filter(name => !usable(results[job(2, name).id]));
  if (bad.length) console.log("  unbrauchbar (länger rechnen): " + bad.join(", "));

  // Etappe 3: ../referenzen.json aus den 6-mm-Läufen neu schreiben (nur wenn alle da und brauchbar sind)
  if (process.argv.includes("--referenzen")) {
    if (done.length < ALL_CASES.length || bad.length || !c.complete || !c.grid) throw new Error("--referenzen: erst alle Läufe vollständig und brauchbar");
    const round = v => +v.toPrecision(6);
    const lines = [...done].sort().map(name => {
      const r = results[job(2, name).id];
      return `${JSON.stringify(name)}: ${JSON.stringify({ h_mm: r.h_mm, steps: r.steps, f: r.f, z: r.z.map(([re, im]) => [round(re), round(im)]) })}`;
    });
    writeFileSync(new URL("../referenzen.json", import.meta.url), `{\n${lines.join(",\n")}\n}\n`);
    console.log(`\n../referenzen.json neu geschrieben: ${lines.length} Hörner, ${CELL} mm, ${results[job(2, done[0]).id].f.length} Frequenzen bis ${F_MAX} Hz`);
  }
}
