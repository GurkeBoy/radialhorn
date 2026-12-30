// Berechnete Wellenfronten in der App (engine.js): Kurve mit Abschluss, Zwischenspeicher, Fehler als Ergebnis, Simulation gegen Handrechnung mit mouthLoad
import { describe, it, expect } from "vitest";
import { createGeometryEngine } from "../geometry.js";
import { DESIGN_DEFAULTS } from "../project.js";
import { makeProfile } from "../horn-math.js";
import {
  airAt, createSimulationEngine, driverResponse, driverSI, mouthLoad, propagate, simulate, PLACEHOLDER_DRIVER,
} from "../simulation.js";
import { createWavefrontEngine } from "./engine.js";

const input = { ...DESIGN_DEFAULTS, showRaumecke: false };
const g = createGeometryEngine()(input).values;
const geometry = { s: g.s, rt: input.throatDiam / 2, hMouth: input.hMouth, curve: input.curve, hypexT: input.hypexT, fillet: g.fillet, morph: g.morph };

describe("berechnete Wellenfronten in der App", () => {
  const run = createWavefrontEngine({ h: 0.016 });
  // die Eingaben gehen an einen Worker: sie müssen übertragbar sein
  const first = run(structuredClone({ key: "a", geometry, mount: "baffle" }));

  it("Flächenkurve mit Abschluss in den halben Raum; derselbe Schlüssel rechnet nicht neu", () => {
    const { x, S, end } = first.curve;
    expect(x.length).toBe(S.length);
    expect(x[0]).toBe(0);
    expect(end.solidAngle).toBe(2 * Math.PI);
    expect(end.radius).toBeGreaterThan(0);
    expect(run({ key: "a", geometry, mount: "baffle" })).toBe(first);
  }, 120000);

  it("ein Fehler kommt als Ergebnis an, nicht als Absturz", () => {
    const broken = createWavefrontEngine()({ key: "b", geometry: { ...geometry, s: null }, mount: "baffle" });
    expect(broken.key).toBe("b");
    expect(broken.error).toBeTruthy();
    expect(broken.curve).toBeUndefined();
  });

  it("die Simulation nimmt Kurve und Abschluss der Rechnung, ohne sie bleibt alles wie bisher", () => {
    const sim = createSimulationEngine(), freqs = [100, 500, 2000];
    const profile = makeProfile(g.s, geometry.rt, input.hMouth, input.curve, input.hypexT, g.fillet);
    expect(profile(0)).toBeGreaterThan(0);
    const common = { geoKey: "k", geometry, temp: 20, mouth: "2pi", driver: PLACEHOLDER_DRIVER, freqs };
    const assumed = sim(common), computed = sim({ ...common, wave: first.curve });
    expect(assumed.computed).toBe(false);
    expect(computed.computed).toBe(true);
    expect(sim(common).result.spl).toEqual(assumed.result.spl);
    expect(computed.result.spl).not.toEqual(assumed.result.spl);
    expect(computed.delayPath).toBeCloseTo(first.curve.x.at(-1) + PLACEHOLDER_DRIVER.Vtc / PLACEHOLDER_DRIVER.Atc / 100, 6);

    // von Hand: abgestrahlte Leistung am Hals der verlustfreien Kette mit mouthLoad am Ende
    const air = airAt(20), rhoC = air.rho * air.c, { curve } = first, Sm = curve.S.at(-1), dr = driverSI(PLACEHOLDER_DRIVER, air.rho);
    simulate({ curve, air, driver: dr, freqs, adaptive: false }).spl.forEach((spl, i) => {
      const f = freqs[i], k = 2 * Math.PI * f / air.c;
      const z = mouthLoad(k, Sm, curve.end.radius, curve.end.solidAngle);
      const { p, U } = propagate(curve, k, rhoC, { re: z.re * rhoC / Sm, im: z.im * rhoC / Sm });
      const d = U.re ** 2 + U.im ** 2, throat = { re: (p.re * U.re + p.im * U.im) / d, im: (p.im * U.re - p.re * U.im) / d };
      const u = driverResponse(dr, air, f, throat, { re: 1, im: 0 }, 2.83).uMouth;
      const expected = 20 * Math.log10(Math.sqrt(throat.re * rhoC / curve.end.solidAngle) * Math.hypot(u.re, u.im) / 20e-6);
      expect(spl).toBeCloseTo(expected, 6);
    });
  }, 120000);
});
