// Etappenrechnung der 3D-Referenz: Plan der Läufe, Auswertung, Zusammensetzen der Kurven, gekrümmte Front
import { describe, it, expect } from "vitest";
import { ALL_CASES, CHECK_CASES, CORNER_CASES, GRID, JOBS, frequenciesOf, highJob, job, lowJob } from "./plan.js";
import { LIMITS, compare, crossCheck, mayContinue, merged, usable } from "./auswerten.js";
import { DESIGN_DEFAULTS } from "../../../src/project.js";
import { CASES } from "../faelle3d.js";
import { hornOf } from "../horn.js";
import { hornImpedance, hornImpedanceGpu, sphericalDelay } from "../fdtd-horn.js";

describe("Etappenrechnung", () => {
  it("Plan: eindeutige Läufe, Gegenprobe zuerst, jedes Horn des Bandes einmal mit 6 mm", () => {
    expect(new Set(JOBS.map(j => j.id)).size).toBe(JOBS.length);
    expect(ALL_CASES).toHaveLength(39);   // 30 bis Etappe 4, dazu 9 Hochtonhörner (Etappe 5)
    expect(JOBS.slice(0, 3 * CHECK_CASES.length).every(j => j.stage === 1)).toBe(true);
    for (const name of ALL_CASES) expect(JOBS.filter(j => j.id === `${name}--6mm`)).toHaveLength(1);
    for (const name of CORNER_CASES) expect(JOBS.filter(j => j.id === `${name}--6mm-tief8m`)).toHaveLength(1);
  });

  it("Eckhörner: die Liste stimmt mit der Aufstellung in horn.js überein", () => {
    const corner = ALL_CASES.filter(name => hornOf({ ...DESIGN_DEFAULTS, showRaumecke: false, ...CASES[name] }).solidAngle === Math.PI);
    expect([...CORNER_CASES].sort()).toEqual(corner.sort());
  });

  it("Auswertung: gleiche Läufe bestehen, ein anderer Strahlungswiderstand nicht; fehlende Läufe zählen als offen", () => {
    const f = [50, 200, 1000, 4000, 8000, 15000], z = f.map(() => [2e5, 1e5]);
    const a = { f, z, space: "2pi", tail: 0 }, b = { ...a, z: z.map(([re, im]) => [2 * re, im]) };
    expect(compare(a, a).every(v => v.max === 0)).toBe(true);
    // nach Frequenz zugeordnet, nicht nach Stelle: ein Lauf, der erst später beginnt, vergleicht nur die gemeinsamen Frequenzen
    const later = { ...a, f: f.slice(2), z: z.slice(2) };
    expect(compare(later, a, [[1000, 15000]]).every(v => v.max === 0)).toBe(true);
    expect(compare(a, { ...later, z: later.z.map(([re, im]) => [2 * re, im]) }, [[1000, 15000]])[0].max).toBeGreaterThan(LIMITS.max);
    expect(compare(a, b).some(v => v.max > LIMITS.max)).toBe(true);
    expect(crossCheck({}).complete).toBe(false);
    const all = Object.fromEntries(JOBS.filter(j => j.stage === 1).map(j => [j.id, a]));
    expect(crossCheck(all)).toMatchObject({ complete: true, grid: true, throat: true, outer: true, time: true, low: true });
    expect(crossCheck({ ...all, "standard--4.5mm": b })).toMatchObject({ grid: false, throat: true, outer: true });
    expect(crossCheck({ ...all, "frei-radial--6mm-aussen4m": b })).toMatchObject({ grid: true, throat: true, outer: false, time: true });
    expect(crossCheck({ ...all, "ecke-lang--6mm-400ms": b })).toMatchObject({ outer: true, time: false, low: true });
    expect(crossCheck({ ...all, [lowJob(1, "neu-ecke-weit", 16).id]: b })).toMatchObject({ time: true, low: false });
    expect(crossCheck({ ...all, "neu-oval--hoch1.35mm": b })).toMatchObject({ low: true, highGrid: false, highThroat: true });
    expect(crossCheck({ ...all, "standard--hoch1.8mm-kappe10": b })).toMatchObject({ highGrid: true, highThroat: false });
    expect(mayContinue(crossCheck({ ...all, "standard--hoch1.8mm-kappe10": b }))).toBe(true);
    expect(mayContinue(crossCheck({ ...all, "frei-radial--hoch1.8mm-aussen0.3m": b }))).toBe(false);
  });

  it("zusammengesetzt: Eckhorn unter 100 Hz aus dem Tieflauf, ab 3 kHz der Hochtonlauf, dazwischen der normale Lauf", () => {
    const run = (fs, value) => ({ f: fs.map(v => +v.toFixed(1)), z: fs.map(() => [value, value]), space: "pi", tail: 0 });
    const normal = run(frequenciesOf(job(2, "ecke")), 1), low = run(frequenciesOf(lowJob(2, "ecke")), 2), high = run(frequenciesOf(highJob(2, "ecke")), 3);
    const m = merged({ "ecke--6mm": normal, "ecke--6mm-tief8m": low, "ecke--hoch1.8mm": high }, "ecke");
    expect(m.f).toHaveLength(GRID.length);
    m.f.forEach((v, i) => expect(m.z[i][0]).toBe(v >= 3000 ? 3 : v < 100 ? 2 : 1));
    expect(merged({ "ecke--6mm": normal, "ecke--hoch1.8mm": high }, "ecke")).toBeUndefined();
    expect(merged({ "standard--6mm": normal, "standard--hoch1.8mm": high }, "standard").z[0][0]).toBe(1);
  });

  it("Brauchbarkeit: Nachklingen klein gegen den kleinsten Realteil-Anteil", () => {
    const run = (tail, re) => ({ f: [20, 200], z: [[re, 1e4], [1e3, 1e4]], tail });
    expect(usable(run(1e-7, 10))).toBe(true);            // Re/|Z| = 1e-3, Nachklingen 1e-4 davon
    expect(usable(run(1e-6, 10))).toBe(false);           // 1e-3 davon: zu viel
    expect(usable(run(1e-7, -1))).toBe(false);           // negative Leistung
  });

  it("gekrümmte Front: in der Mitte keine Verzögerung, am Rand der Weg r·tan(θ/2)", () => {
    const delay = sphericalDelay({ radius: 0.025, angle: 10 }, 343);
    expect(delay(0, 0)).toBe(0);
    expect(delay(0.025, 0) * 343).toBeCloseTo(0.025 * Math.tan(5 * Math.PI / 180), 9);
    expect(delay(0.04, 0)).toBe(delay(0.025, 0));
  });

  it("gekrümmte Front im Löser: bei tiefen Frequenzen wie eben, hoch verschieden", () => {
    const r0 = 0.025, r1 = 0.07, length = 0.1;
    const radius = z => r0 + (r1 - r0) * z / length;
    const top = (x, z) => z >= length ? Infinity : x < radius(z) ? Math.sqrt(radius(z) ** 2 - x * x) : 0;
    const run = throat => hornImpedance({ top, size: { x: r1, y: r1, z: length } }, [600, 6000], { c: 343, rho: 1.2 },
      { h: 0.01, margin: 0.05, far: 0.1, duration: 0.012, fMax: 6000, throat }).z;
    const flat = run(), curved = run({ radius: r0, angle: 30 });
    const change = i => Math.hypot(curved[i].re - flat[i].re, curved[i].im - flat[i].im) / Math.hypot(flat[i].re, flat[i].im);
    expect(change(0)).toBeLessThan(0.02);
    expect(change(1)).toBeGreaterThan(change(0));
  }, 120000);

  // nur mit einer NVIDIA-Karte und FDTD_PYTHON (README.md, „Hardware prüfen“); die CI überspringt ihn
  it.skipIf(!process.env.FDTD_PYTHON)("GPU-Lauf gleich CPU-Lauf, auch mit gekrümmter Front", async () => {
    const r0 = 0.025, r1 = 0.07, length = 0.1;
    const radius = z => r0 + (r1 - r0) * z / length;
    const top = (x, z) => z >= length ? Infinity : x < radius(z) ? Math.sqrt(radius(z) ** 2 - x * x) : 0;
    const horn = { top, size: { x: r1, y: r1, z: length } }, f = [600, 3000, 6000], air = { c: 343, rho: 1.2 };
    for (const throat of [undefined, { radius: r0, angle: 30 }]) {
      const options = { h: 0.01, margin: 0.05, far: 0.1, duration: 0.012, fMax: 6000, throat };
      const cpu = hornImpedance(horn, f, air, options).z, gpu = (await hornImpedanceGpu(horn, f, air, options)).z;
      cpu.forEach((z, i) => expect(Math.hypot(z.re - gpu[i].re, z.im - gpu[i].im) / Math.hypot(z.re, z.im)).toBeLessThan(1e-9));
    }
  }, 120000);
});
