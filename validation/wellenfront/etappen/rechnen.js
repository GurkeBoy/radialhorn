// Etappenrechnung der 3D-Referenz bis 6 kHz (README.md). Jeder fertige Lauf wird sofort gespeichert; Abbrechen (Strg+C) geht jederzeit,
// beim nächsten Start geht es beim ersten fehlenden Lauf weiter.
//   npm run etappen                         alle offenen Läufe der Reihe nach
//   npm run etappen -- --liste              Stand anzeigen, nichts rechnen
//   npm run etappen -- --stunden 6          nach 6 Stunden keinen neuen Lauf mehr beginnen
//   npm run etappen -- --teil 1/2           auf zwei Rechnern gleichzeitig: dieser nimmt jeden zweiten Lauf (der andere 2/2)
//   npm run etappen -- --probe              Selbsttest in etwa einer Minute (grobes Gitter, schreibt nicht ins Projekt)
//   npm run etappen -- --gpu                Zeitschleife auf der NVIDIA-Karte (Python mit cupy, Pfad in FDTD_PYTHON; README.md)
//   npm run etappen -- --probe --gpu        Selbsttest der GPU: gleiche Probe auf CPU und GPU, Ergebnisse müssen übereinstimmen
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DESIGN_DEFAULTS } from "../../../src/project.js";
import { CASES } from "../faelle3d.js";
import { hornImpedance, hornImpedanceGpu } from "../fdtd-horn.js";
import { hornOf } from "../horn.js";
import { AIR, spaceOf } from "../treiber.js";
import { RESULTS, crossCheck, mayContinue, readResults } from "./auswerten.js";
import { HIGH, JOBS, LOW, PULSE_F_MAX, THROAT_ANGLE, frequenciesOf, job } from "./plan.js";

const args = process.argv.slice(2);
const option = name => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const gpu = args.includes("--gpu");
const hours = minutes => minutes < 90 ? `${minutes} min` : `${(minutes / 60).toFixed(1)} h`;

function commit() {
  try { return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(); } catch { return null; }
}

async function run(j, folder, scale = 1, onGpu = gpu) {
  const input = { ...DESIGN_DEFAULTS, showRaumecke: false, ...CASES[j.name] };
  const horn = hornOf(input), h = j.cell * scale / 1000;
  // Tieflauf (Raumecke): großer Außenraum, außen grobe Zellen, langsamer Puls; Hochtonlauf: feines Gitter, kleiner Außenraum, schneller Puls
  const f = frequenciesOf(j);
  const pulse = j.low ? LOW.pulse : j.high ? HIGH.pulse : PULSE_F_MAX;
  const started = Date.now();
  const ref = await (onGpu ? hornImpedanceGpu : hornImpedance)(horn, f, AIR, {
    h, hMax: j.hMax ? j.hMax * scale / 1000 : 2.5 * h, far: j.far, ...(j.high ? { margin: HIGH.margin } : {}), duration: j.duration / 1000, fMax: pulse,
    throat: j.angle ? { radius: input.throatDiam / 2000, angle: j.angle } : undefined,
    progress: (step, steps) => {
      if (!step) return;
      const rest = (Date.now() - started) / step * (steps - step) / 60000;
      process.stdout.write(`\r    ${(100 * step / steps).toFixed(0).padStart(3)} %, noch etwa ${hours(Math.max(1, Math.round(rest)))}   `);
    },
  });
  const result = {
    case: j.name, eingabe: CASES[j.name], h_mm: j.cell * scale, angle: j.angle, far_m: j.far, hMax_mm: j.hMax ? j.hMax * scale : 2.5 * j.cell * scale, tief: j.low, hoch: !!j.high, duration_ms: j.duration, fMaxPulse: pulse,
    space: spaceOf(horn.solidAngle), cells: ref.cells, steps: ref.steps, seconds: Math.round(ref.seconds), tail: ref.tail, rechner: onGpu ? "gpu" : "cpu", commit: commit(),
    f: f.map(v => +v.toFixed(1)), z: ref.z.map(v => [v.re, v.im]),
  };
  // erst vollständig schreiben, dann umbenennen: ein Abbruch hinterlässt keine halbe Ergebnisdatei
  const file = join(folder, `${j.id}.json`);
  writeFileSync(file + ".tmp", JSON.stringify(result) + "\n");
  renameSync(file + ".tmp", file);
  process.stdout.write(`\r    fertig: ${(ref.cells / 1e6).toFixed(1)} Mio Zellen, ${hours(Math.round(ref.seconds / 60))}, Nachklingen ${ref.tail.toExponential(1)}\n`);
  return result;
}

if (args.includes("--probe")) {
  const folder = mkdtempSync(join(tmpdir(), "etappen-probe-"));
  for (const j of [job(1, "standard"), job(1, "standard", 6, THROAT_ANGLE)]) {
    console.log(`  Probe ${j.id} (4-fach gröber, Ergebnis nicht belastbar)`);
    const r = await run(j, folder, 4, false);
    if (!r.z.every(([re, im]) => Number.isFinite(re) && Number.isFinite(im))) throw new Error("Probe: keine gültigen Zahlen");
    if (!gpu) continue;
    console.log(`  dieselbe Probe auf der GPU`);
    const g = await run(j, mkdtempSync(join(tmpdir(), "etappen-probe-gpu-")), 4, true);
    const diff = Math.max(...r.z.map(([re, im], i) => Math.hypot(re - g.z[i][0], im - g.z[i][1]) / Math.hypot(re, im)));
    if (!(diff < 1e-9)) throw new Error(`Probe: GPU weicht von der CPU ab (relativ ${diff.toExponential(1)})`);
    console.log(`  GPU gleich CPU (größte relative Abweichung ${diff.toExponential(1)})`);
  }
  console.log(`Probe in Ordnung${gpu ? ", GPU einsatzbereit" : ""}. (Dateien: ${folder})`);
  process.exit(0);
}

mkdirSync(RESULTS, { recursive: true });
const [part, parts] = (option("--teil") ?? "1/1").split("/").map(Number);
if (!(parts >= 1 && part >= 1 && part <= parts)) throw new Error("--teil erwartet z. B. 1/2");
const limit = Number(option("--stunden") ?? Infinity) * 3600000;

const done = readResults();
const open = JOBS.filter(j => !done[j.id]);
console.log(`Läufe: ${JOBS.length - open.length} von ${JOBS.length} fertig, offen etwa ${hours(open.reduce((s, j) => s + j.minutes, 0))} Rechenzeit (Schätzung für einen i7-6500U${gpu ? ", die GPU ist viel schneller" : ""}).`);
if (args.includes("--liste")) {
  for (const j of JOBS) console.log(`  ${done[j.id] ? "fertig" : "offen "}  Etappe ${j.stage}  ${j.id.padEnd(32)} ${done[j.id] ? "" : "≈ " + hours(j.minutes)}`);
  process.exit(0);
}

const start = Date.now();
const mine = JOBS.filter((j, i) => i % parts === part - 1);
for (const j of mine) {
  const results = readResults();
  if (results[j.id]) continue;
  // Etappe 2 erst, wenn die Gegenprobe vollständig ist und das Gitter besteht
  if (j.stage === 2) {
    const check = crossCheck(results);
    if (!check.complete) { console.log("Etappe 2 wartet: die Gegenprobe ist noch nicht vollständig (andere Rechner? erst git pull)."); break; }
    if (!mayContinue(check)) { console.log("Etappe 2 beginnt nicht: eine Gegenprobe ist nicht bestanden (npm run etappen:auswerten, README.md)."); break; }
  }
  if (Date.now() - start > limit) { console.log("Zeitgrenze erreicht."); break; }
  console.log(`  ${new Date().toLocaleTimeString("de-DE")}  Etappe ${j.stage}: ${j.id}, etwa ${hours(j.minutes)}`);
  await run(j, RESULTS);
}
console.log("Auswertung: npm run etappen:auswerten. Ergebnisse sichern: git add validation/wellenfront/etappen/ergebnisse, dann committen.");
