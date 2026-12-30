// Unsicherheitsband (uncertainty.js): Bereich 20 Hz – 20 kHz, Werte positiv und geordnet, wann es keines gibt
import { describe, it, expect } from "vitest";
import { uncertaintyBand, uncertaintyGap } from "./uncertainty.js";
import { UNCERTAINTY, UNCERTAINTY_F, UNCERTAINTY_HORNS } from "./uncertainty-data.js";
import { logFrequencies } from "./simulation.js";

describe("Unsicherheitsband", () => {
  it("Daten: aufsteigende Frequenzen von 20 Hz bis 20 kHz, 9 von 10 nie über der größten Abweichung", () => {
    expect(UNCERTAINTY_HORNS).toBeGreaterThanOrEqual(30);
    expect(UNCERTAINTY_F[0]).toBeCloseTo(20, 0);
    expect(UNCERTAINTY_F.at(-1)).toBeGreaterThanOrEqual(20000);
    expect(UNCERTAINTY_F.every((v, i) => !i || v > UNCERTAINTY_F[i - 1])).toBe(true);
    for (const { most, worst } of Object.values(UNCERTAINTY)) {
      expect(most).toHaveLength(UNCERTAINTY_F.length);
      expect(worst).toHaveLength(UNCERTAINTY_F.length);
      expect(most.every((v, i) => v > 0 && v <= worst[i])).toBe(true);
    }
  });

  it("nur im verglichenen Bereich, an den Stützstellen genau die Daten, dazwischen dazwischen", () => {
    const f = logFrequencies(10, 25000, 24), band = uncertaintyBand(true, f);
    f.forEach((v, i) => expect(band[i] === null).toBe(v < UNCERTAINTY_F[0] * 0.999 || v > UNCERTAINTY_F.at(-1) * 1.001));
    const [at] = uncertaintyBand(true, [UNCERTAINTY_F[10]]);
    expect(at.most).toBeCloseTo(UNCERTAINTY.computed.most[10], 9);
    const [between] = uncertaintyBand(false, [Math.sqrt(UNCERTAINTY_F[10] * UNCERTAINTY_F[11])]);
    const ends = [UNCERTAINTY.assumed.worst[10], UNCERTAINTY.assumed.worst[11]];
    expect(between.worst).toBeGreaterThanOrEqual(Math.min(...ends) - 1e-9);
    expect(between.worst).toBeLessThanOrEqual(Math.max(...ends) + 1e-9);
  });

  it("berechnete Fronten: unter 800 Hz viel schmaler als angenommene", () => {
    const f = [150, 300, 600], computed = uncertaintyBand(true, f), assumed = uncertaintyBand(false, f);
    f.forEach((_, i) => expect(computed[i].most).toBeLessThan(0.4 * assumed[i].most));
  });

  it("kein Band mit Lamellen oder π/2", () => {
    expect(uncertaintyGap({ vanes: true, mouth: "2pi" })).toBe("vanes");
    expect(uncertaintyGap({ vanes: false, mouth: "pi/2" })).toBe("mouth");
    expect(uncertaintyGap({ vanes: false, mouth: "pi" })).toBeNull();
  });
});
