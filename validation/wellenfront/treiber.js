// Vom Referenzergebnis (Impedanz am Hals) zum Schalldruck: gemeinsame Treiber und Formel von unsicherheit.js und etappen/.
// Mehrere Treiber, weil die Abweichung in dB vom Treiber abhängt.
import { airAt, driverSI, driverResponse, SOLID_ANGLE, PLACEHOLDER_DRIVER } from "../../src/simulation.js";

export const AIR = airAt(20);

export const DRIVERS = {
  "wie die Vergleiche": { ...PLACEHOLDER_DRIVER, Sd: 60 },
  "schwacher Antrieb": { ...PLACEHOLDER_DRIVER, Sd: 60, Bl: PLACEHOLDER_DRIVER.Bl / 2 },
  "Konus am Horn": { Re: 6, Le: 0.5, Bl: 8, mass: 15, massIs: "Mmd", Cms: 600, Rms: 1.5, Sd: 200, Vtc: 150, Atc: 0, Vrc: 5000 },
};

/**
 * Schalldruck in 1 m aus der abgestrahlten Leistung.
 * @param driver  Treiber in SI (driverSI)
 * @param z       Impedanz am Hals je Frequenz, [[re, im]]
 * @param space   Schlüssel von SOLID_ANGLE
 */
export const splFromThroat = (driver, freqs, z, space) => freqs.map((f, i) => {
  const [re, im] = z[i];
  const { uMouth: u } = driverResponse(driver, AIR, f, { re, im }, { re: 1, im: 0 }, 2.83);
  return 20 * Math.log10(Math.sqrt(Math.max(re, 1e-12) * AIR.rho * AIR.c / SOLID_ANGLE[space]) * Math.hypot(u.re, u.im) / 20e-6);
});

export const siDriver = values => driverSI(values, AIR.rho);

export const spaceOf = solidAngle => Object.keys(SOLID_ANGLE).find(k => Math.abs(SOLID_ANGLE[k] - solidAngle) < 1e-9);
