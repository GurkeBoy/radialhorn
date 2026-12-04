// Radialhorn (rechteckig, ohne Raumecke): Flächenkurve der App und die aus der 3D-Laplace-Rechnung (laplace3d.js) gegen die
// 3D-Wellenrechnung (fdtd.js).
//   npm run wellenfront:3d -- <Fall> [Zellgröße in mm] [Rechenzeit in ms]      ohne Fall: Liste der Fälle
// Grenzen der Referenz: ideales Modell (schallharte verlustfreie Wände, ebener Kolben am Hals, Schallwand bündig an der Mundkante),
// SPL aus der abgestrahlten Leistung, nicht der Frequenzgang auf Achse; verglichen von 100 Hz bis 3 kHz. Darunter strahlt ein großes
// Radialhorn so wenig ab, dass schon schwache Randreflexionen die Referenz um Dezibel verfälschen (±2,5 dB unter 100 Hz).
import { createGeometryEngine } from "../../src/geometry.js";
import { DESIGN_DEFAULTS } from "../../src/project.js";
import { makeProfile } from "../../src/horn-math.js";
import { airAt, driverSI, logFrequencies, areaCurve, propagate, radiationImpedance, driverResponse, SOLID_ANGLE, PLACEHOLDER_DRIVER } from "../../src/simulation.js";
import { solveLaplace3d, rimLevel, energyCurve3d, endRadius } from "./laplace3d.js";
import { radialMesh } from "./grids3d.js";
import { radialHorn, hornImpedance } from "./fdtd-horn.js";

const CASES = {
  standard: {},                                              // 140°, L 500, Lt 60, Mundhöhe 200
  schmal: { openingAngle: 70, L: 500, Lt: 80 },
  traktrix: { Lt: 250 },
  hoch: { openingAngle: 100, L: 350, Lt: 40, hMouth: 350 },
  // Blindtest: erst nach der Wahl des Verfahrens festgelegt und vor dem ersten Lauf nicht gerechnet
  "blind-kurz": { openingAngle: 120, L: 300, Lt: 50, hMouth: 150 },
  "blind-gross": { openingAngle: 90, L: 800, Lt: 120, hMouth: 300 },
  "blind-flach": { openingAngle: 160, L: 500, Lt: 100, hMouth: 120 },
  "blind-1zoll": { throatDiam: 25.4, openingAngle: 100, L: 450, Lt: 80, hMouth: 250, curve: "linear" },
};

const AIR = airAt(20);
const DRIVER = driverSI({ ...PLACEHOLDER_DRIVER, Sd: 60 }, AIR.rho);
const FREQS = logFrequencies(100, 3000, 24);
const BANDS = [[100, 200], [200, 800], [800, 2000], [2000, 3000]];

const splFromThroat = (z, f) => {
  const { uMouth: u } = driverResponse(DRIVER, AIR, f, z, { re: 1, im: 0 }, 2.83);
  return 20 * Math.log10(Math.sqrt(Math.max(z.re, 1e-12) * AIR.rho * AIR.c / SOLID_ANGLE["2pi"]) * Math.hypot(u.re, u.im) / 20e-6);
};

/** 1D-Rechnung, Abschluss "kolben" (wie die App) oder auslaufende Kugelwelle mit dem Radius end [m]. */
const oneD = (curve, end) => FREQS.map(f => {
  const rhoC = AIR.rho * AIR.c, k = 2 * Math.PI * f / AIR.c, S = curve.S.at(-1), q = k * end;
  const load = end !== "kolben" ? { re: rhoC / S * q * q / (1 + q * q), im: rhoC / S * q / (1 + q * q) } : radiationImpedance(S, k, rhoC, "2pi");
  const { p, U } = propagate(curve, k, rhoC, load);
  const d = U.re ** 2 + U.im ** 2;
  return splFromThroat({ re: (p.re * U.re + p.im * U.im) / d, im: (p.im * U.re - p.re * U.im) / d }, f);
});

const against = (ref, spl) => BANDS.map(([lo, hi]) => {
  const d = FREQS.map((f, i) => f >= lo && f <= hi ? Math.abs(spl[i] - ref[i]) : null).filter(v => v !== null);
  return `${(d.reduce((a, v) => a + v, 0) / d.length).toFixed(2)} / ${Math.max(...d).toFixed(1)}`.padStart(13);
}).join("");

const [name, cell = "8", ms = "40"] = process.argv.slice(2);
if (!CASES[name]) {
  console.log("Fälle: " + Object.keys(CASES).join(", "));
  process.exit(name ? 1 : 0);
}

const input = { ...DESIGN_DEFAULTS, showRaumecke: false, ...CASES[name] };
const g = createGeometryEngine()(input).values, s = g.s, rt = input.throatDiam / 2;
const profile = makeProfile(s, rt, input.hMouth, input.curve, input.hypexT, g.fillet);
console.log(`## ${name}: ${s.openingAngle}°, L ${input.L}, Lt ${s.Lt.toFixed(0)}, Mundhöhe ${input.hMouth}`);

const toSI = ({ x, S }) => ({ x: x.map(v => v / 1000), S: S.map(v => v / 1e6) });
const app = areaCurve(s, rt, profile);
const { mesh, mouth, ...outer } = radialMesh({ s, rt, profile, fillet: g.fillet, nx: 120, nu: 25, nv: 13, nOut: 50 });
const sol = solveLaplace3d(mesh);
const level = rimLevel(sol, mouth), raw = energyCurve3d(sol, level), wave = toSI(raw);
const sphere = curve => Math.sqrt(curve.S.at(-1) / (2 * Math.PI));
const radius = endRadius(sol, level, raw.S.at(-1), outer) / 1000;
console.log(`  Ende der Kurve: App x = ${(app.x.at(-1) * 1000).toFixed(0)} mm, S = ${(app.S.at(-1) * 1e4).toFixed(0)} cm²  |  3D x = ${(wave.x.at(-1) * 1000).toFixed(0)} mm, S = ${(wave.S.at(-1) * 1e4).toFixed(0)} cm²`);

const h = Number(cell) / 1000;
const ref = hornImpedance(radialHorn(s, profile), FREQS, AIR, { h, duration: Number(ms) / 1000 });
console.log(`  Referenz: ${cell} mm Zellen, ${(ref.cells / 1e6).toFixed(1)} Mio, ${ref.steps} Schritte, ${ref.seconds.toFixed(0)} s, Nachklingen ${ref.tail.toExponential(1)}`);
const negative = FREQS.filter((_, i) => ref.z[i].re <= 0);
if (negative.length) console.log(`  ACHTUNG: Referenz unbrauchbar bei ${negative.length} Frequenzen (${negative[0].toFixed(0)}–${negative.at(-1).toFixed(0)} Hz, negative abgestrahlte Leistung) – länger rechnen`);
const spl = ref.z.map((z, i) => splFromThroat(z, FREQS[i]));
console.log(`  Abweichung von der Referenz, Mittel / Größtwert [dB]:${BANDS.map(([a, b]) => `${a}–${b}`.padStart(13)).join("")}`);
console.log(`  Abschlussradius: halbe Kugel ${(sphere(wave) * 1000).toFixed(0)} mm, aus Laplace ${(radius * 1000).toFixed(0)} mm`);
for (const [label, curve, end] of [
  ["App (Kolben am Mund, heutiger Stand)", app, "kolben"], ["App + halbe Kugel", app, sphere(app)],
  ["3D-Energie + halbe Kugel", wave, sphere(wave)], ["3D-Energie + Radius aus Laplace", wave, radius],
]) console.log(`    ${label.padEnd(51)}${against(spl, oneD(curve, end))}`);
console.log("JSON " + JSON.stringify({ name, h, f: FREQS.map(f => +f.toFixed(1)), ref: spl.map(v => +v.toFixed(3)), z: ref.z.map(v => [v.re, v.im]) }));
