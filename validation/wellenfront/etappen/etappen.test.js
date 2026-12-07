import { describe, it, expect } from "vitest";
import { ALL_CASES, CHECK_CASES, CORNER_CASES, JOBS } from "./plan.js";
import { LIMITS, compare, crossCheck, merged } from "./auswerten.js";
import { DESIGN_DEFAULTS } from "../../../src/project.js";
import { CASES } from "../faelle3d.js";
import { hornOf } from "../horn.js";
import { hornImpedance, hornImpedanceGpu, sphericalDelay } from "../fdtd-horn.js";

describe("Etappenrechnung", () => {
  it("Plan: eindeutige Läufe, Gegenprobe zuerst, jedes Horn des Bandes einmal mit 6 mm", () => {
    expect(new Set(JOBS.map(j => j.id)).size).toBe(JOBS.length);
    expect(ALL_CASES).toHaveLength(30);
    expect(JOBS.slice(0, 3 * CHECK_CASES.length).every(j => j.stage === 1)).toBe(true);
    for (const name of ALL_CASES) expect(JOBS.filter(j => j.id === `${name}--6mm`)).toHaveLength(1);
    for (const name of CORNER_CASES) expect(JOBS.filter(j => j.id === `${name}--6mm-tief8m`)).toHaveLength(1);
  });

  it("Eckhörner: die Liste stimmt mit der Aufstellung in horn.js überein", () => {
    const corner = ALL_CASES.filter(name => hornOf({ ...DESIGN_DEFAULTS, showRaumecke: false, ...CASES[name] }).solidAngle === Math.PI);
    expect([...CORNER_CASES].sort()).toEqual(corner.sort());
  });

  it("Auswertung: gleiche Läufe bestehen, ein anderer Strahlungswiderstand nicht; fehlende Läufe zählen als offen", () => {
    const f = [50, 200, 1000, 4000], z = f.map(() => [2e5, 1e5]);
    const a = { f, z, space: "2pi", tail: 0 }, b = { ...a, z: z.map(([re, im]) => [2 * re, im]) };
    expect(compare(a, a).every(v => v.max === 0)).toBe(true);
    expect(compare(a, b).some(v => v.max > LIMITS.max)).toBe(true);
    expect(crossCheck({}).complete).toBe(false);
    const all = Object.fromEntries(JOBS.filter(j => j.stage === 1).map(j => [j.id, a]));
    expect(crossCheck(all)).toMatchObject({ complete: true, grid: true, throat: true, outer: true, time: true, low: true });
    expect(crossCheck({ ...all, "standard--4.5mm": b })).toMatchObject({ grid: false, throat: true, outer: true });
    expect(crossCheck({ ...all, "frei-radial--6mm-aussen4m": b })).toMatchObject({ grid: true, throat: true, outer: false, time: true });
    expect(crossCheck({ ...all, "ecke-lang--6mm-400ms": b })).toMatchObject({ outer: true, time: false, low: true });
    expect(crossCheck({ ...all, "neu-ecke-weit--6mm-tief16m": b })).toMatchObject({ time: true, low: false });
  });

  it("Eckhorn: unter 100 Hz aus dem Tieflauf, darüber aus dem normalen Lauf", () => {
    const f = [50, 200], normal = { f, z: [[1, 1], [2, 2]], space: "pi", tail: 0 }, low = { f, z: [[9, 9], [8, 8]], space: "pi", tail: 0 };
    expect(merged({ "ecke--6mm": normal, "ecke--6mm-tief8m": low }, "ecke").z).toEqual([[9, 9], [2, 2]]);
    expect(merged({ "ecke--6mm": normal }, "ecke")).toBeUndefined();
    expect(merged({ "standard--6mm": normal }, "standard")).toBe(normal);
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
