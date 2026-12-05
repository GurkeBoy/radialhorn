// Wie weit liegen die 1D-Rechnungen der App von der 3D-Referenz, je Frequenz über alle Hörner ohne Boden?
//   node validation/wellenfront/unsicherheit.js [Ausgabe.json] [--app]    --app: Band der App neu schreiben (src/uncertainty-data.js)
// Referenzen aus referenzen.json (je Fall Zellgröße, Frequenzen und die Impedanz am Hals aus vergleich3d.js, 100 Hz – 3 kHz).
// „angenommen“ und „berechnet“ rechnen mit den Funktionen der App. Der Treiber ist wählbar, weil die Abweichung in dB von ihm abhängt.
import { readFileSync, writeFileSync } from "node:fs";
import { DESIGN_DEFAULTS } from "../../src/project.js";
import { airAt, driverSI, areaCurve, driverResponse, simulate, SOLID_ANGLE, PLACEHOLDER_DRIVER } from "../../src/simulation.js";
import { wavefrontCurve } from "../../src/wavefront/engine.js";
import { hornOf } from "./horn.js";
import { CASES } from "./faelle3d.js";

const AIR = airAt(20);
const DRIVERS = {
  "wie die Vergleiche": { ...PLACEHOLDER_DRIVER, Sd: 60 },
  "schwacher Antrieb": { ...PLACEHOLDER_DRIVER, Sd: 60, Bl: PLACEHOLDER_DRIVER.Bl / 2 },
  "Konus am Horn": { Re: 6, Le: 0.5, Bl: 8, mass: 15, massIs: "Mmd", Cms: 600, Rms: 1.5, Sd: 200, Vtc: 150, Atc: 0, Vrc: 5000 },
};
const references = JSON.parse(readFileSync(new URL("./referenzen.json", import.meta.url), "utf8"));

const result = { f: null, drivers: {}, cases: Object.keys(references) };
const curves = {};
for (const [name, ref] of Object.entries(references)) {
  const input = { ...DESIGN_DEFAULTS, showRaumecke: false, ...CASES[name] };
  const horn = hornOf(input), { s, profile, g } = horn, rt = input.throatDiam / 2;
  const space = Object.keys(SOLID_ANGLE).find(k => Math.abs(SOLID_ANGLE[k] - horn.solidAngle) < 1e-9);
  const mount = input.mount ?? (input.showRaumecke && !s.round && !s.oval ? "corner" : "baffle");
  const wave = wavefrontCurve({ s, rt, hMouth: input.hMouth, curve: input.curve, hypexT: input.hypexT, fillet: g.fillet, morph: g.morph, wall: g.wall, driver: { dw: input.dw, dh: input.dh } }, mount);
  curves[name] = { space, angenommen: areaCurve(s, rt, profile, undefined, g.morph), berechnet: wave };
  result.f ??= ref.f;
}

for (const [label, values] of Object.entries(DRIVERS)) {
  const driver = driverSI(values, AIR.rho), cases = {};
  for (const [name, ref] of Object.entries(references)) {
    const { space, angenommen, berechnet } = curves[name];
    const truth = ref.f.map((f, i) => {
      const z = { re: ref.z[i][0], im: ref.z[i][1] };
      const { uMouth: u } = driverResponse(driver, AIR, f, z, { re: 1, im: 0 }, 2.83);
      return 20 * Math.log10(Math.sqrt(Math.max(z.re, 1e-12) * AIR.rho * AIR.c / SOLID_ANGLE[space]) * Math.hypot(u.re, u.im) / 20e-6);
    });
    const run = curve => simulate({ curve, air: AIR, driver, mouth: space, freqs: ref.f }).spl;
    const [a, b] = [run(angenommen), run(berechnet)];
    cases[name] = { ref: truth, angenommen: a, berechnet: b };
  }
  result.drivers[label] = cases;

  console.log(`\n## Treiber ${label}: Abweichung von der Referenz [dB], je Frequenz über ${result.cases.length} Hörner, dann über das Band`);
  console.log("                          100–200      200–800     800–2000    2000–3000   (Mittel | 9 von 10 | größte)");
  for (const method of ["angenommen", "berechnet"]) {
    const bands = [[99, 200], [200, 800], [800, 2000], [2000, 3001]].map(([lo, hi]) => {
      const all = [];
      for (const c of Object.values(cases)) result.f.forEach((f, i) => { if (f >= lo && f < hi) all.push(Math.abs(c[method][i] - c.ref[i])); });
      all.sort((x, y) => x - y);
      return `${(all.reduce((s, v) => s + v, 0) / all.length).toFixed(2)}|${all[Math.ceil(0.9 * all.length) - 1].toFixed(1)}|${all.at(-1).toFixed(1)}`.padStart(13);
    });
    console.log(`  ${method.padEnd(22)}${bands.join("")}`);
  }
  console.log("  größte Einzelabweichungen mit „berechnet“:");
  Object.entries(cases).map(([name, c]) => {
    const d = c.berechnet.map((v, i) => Math.abs(v - c.ref[i])), max = Math.max(...d);
    return { name, max, f: result.f[d.indexOf(max)] };
  }).sort((x, y) => y.max - x.max).slice(0, 5).forEach(o => console.log(`    ${o.name.padEnd(18)} ${o.max.toFixed(1)} dB bei ${o.f.toFixed(0)} Hz`));
}
const [out] = process.argv.slice(2).filter(a => a !== "--app");
if (out) writeFileSync(out, JSON.stringify(result));

if (process.argv.includes("--app")) {
  // je Frequenz der ungünstigste Treiber, dann über etwa eine Terz geglättet: erst der größte Wert im Fenster, dann das Mittel davon –
  // so liegt das Band nie unter dem Einzelwert, und leicht verschobene Spitzen sind abgedeckt
  const window = (values, i) => values.slice(Math.max(0, i - 4), i + 5);
  const smooth = values => {
    const peaks = values.map((_, i) => Math.max(...window(values, i)));
    return peaks.map((_, i) => window(peaks, i).reduce((a, v) => a + v, 0) / window(peaks, i).length);
  };
  const stats = method => {
    const sorted = Object.values(result.drivers).map(cases => result.f.map((_, i) => Object.values(cases).map(c => Math.abs(c[method][i] - c.ref[i])).sort((a, b) => a - b)));
    const pick = at => smooth(result.f.map((_, i) => Math.max(...sorted.map(d => d[i][at(d[i].length)])))).map(v => +(Math.ceil(v * 100) / 100).toFixed(2));
    return { most: pick(n => Math.ceil(0.9 * n) - 1), worst: pick(n => n - 1) };
  };
  const lines = [
    "// Erzeugt von validation/wellenfront/unsicherheit.js --app – nicht von Hand ändern. Abweichung des Schalldrucks [dB] von der",
    "// 3D-Wellenrechnung, je Frequenz über alle Referenzhörner: most = 9 von 10, worst = größte beobachtete.",
    `export const UNCERTAINTY_HORNS = ${result.cases.length};`,
    `export const UNCERTAINTY_F = ${JSON.stringify(result.f)};`,
    `export const UNCERTAINTY = ${JSON.stringify({ assumed: stats("angenommen"), computed: stats("berechnet") })};`,
  ];
  writeFileSync(new URL("../../src/uncertainty-data.js", import.meta.url), lines.join("\n") + "\n");
}
