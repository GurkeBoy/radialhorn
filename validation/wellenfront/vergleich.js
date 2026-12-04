// Vergleich der Flächenentwicklung S(x) der App (Kugelkappen senkrecht zur Wand) mit gerechneten Wellenfronten (laplace.js).
//   npm run wellenfront:laplace
// Maßgeblich ist die offene Mündung: hinter dem Mund Halbraum vor einer Schallwand, die Front am Mund ergibt sich aus der Rechnung.
// Die vorgegebene Mundkappe läuft nur zum Vergleich mit. Nur runde Hörner – dort ist die Rechnung als Rotationsproblem vollständig.
// Zwei Wege zu S(x): „Fronten“ (Fläche der Front über ihrer Lage auf der Achse) und „Energie“ (je Abschnitt gleiches Volumen und
// gleicher Strömungswiderstand wie in der Lösung – das, was eine 1D-Rechnung bei tiefen Frequenzen braucht).
// Maßstab für alle drei ist die Helmholtz-Referenz (helmholtz.js): volle Wellengleichung, keine Annahme über Fronten oder Mund.
// Ausgabe: Tabellen und Frequenzgang-Unterschiede in der Konsole, Bild der Fronten in fronten.svg.
// Grenze: Laplace ist die Näherung für tiefe Frequenzen; darüber hängt die Form der Wellenfront von der Frequenz ab.
import { writeFileSync } from "node:fs";
import { createGeometryEngine } from "../../src/geometry.js";
import { DESIGN_DEFAULTS } from "../../src/project.js";
import { wallPoint, crossSectionRound } from "../../src/horn-math.js";
import { airAt, driverSI, logFrequencies, simulate, areaCurve, propagate, radiationImpedance, driverResponse, SOLID_ANGLE, PLACEHOLDER_DRIVER } from "../../src/simulation.js";
import { solveLaplace, frontAt, frontCurve, energyCurve, lastLevel } from "./laplace.js";
import { endRadius } from "../../src/wavefront/laplace.js";
import { mouthLoad } from "../../src/simulation.js";
import { throatImpedance, meshFor } from "./helmholtz.js";

const SELECTION = {
  "Rund 60°, L 300, Lt 60": { openingAngle: 60, L: 300, Lt: 60 },
  "Rund 90°, L 500, Lt 100": { openingAngle: 90, L: 500, Lt: 100 },
  "Rund 60°, L 300, Kegel (ohne Traktrix)": { openingAngle: 60, L: 300, Lt: 0 },
  "Rund 150°, L 250, Traktrix bis zum Mund": { openingAngle: 150, L: 250, Lt: 2000 },
};
// Blindtest (npm run wellenfront:laplace -- blind): Hörner, an denen das Verfahren nicht ausgesucht wurde; vor dem ersten Lauf festgelegt
const BLIND = {
  "1″, 90°, L 120, Lt 30 (Hochtöner)": { throatDiam: 25.4, openingAngle: 90, L: 120, Lt: 30 },
  "2″, 60°, L 800, Lt 150 (groß)": { openingAngle: 60, L: 800, Lt: 150 },
  "2″, 30°, L 500, Lt 60 (eng)": { openingAngle: 30, L: 500, Lt: 60 },
  "1,4″, 110°, L 350, Lt 90, Klothoide 30": { throatDiam: 35.5, openingAngle: 110, L: 350, Lt: 90, clothoidOn: true, clothoidLength: 30 },
  // dazu war 2″, 160°, L 400, Lt 40 vorgesehen: Mund Ø 2,3 m, Referenz zu teuer – nicht gerechnet
};
const blind = process.argv.includes("blind");
const DESIGNS = blind ? BLIND : SELECTION;
const MESH = { nx: 240, ny: 32, outside: 8, nOut: 60 };
const BANDS = [[20, 200], [200, 2000], [2000, 20000]];
const FREQS = logFrequencies(20, 20000, 24);
const AIR = airAt(20);
const DRIVER = driverSI({ ...PLACEHOLDER_DRIVER, Sd: 60 }, AIR.rho);
const axi = (x, y) => 2 * Math.PI * y;
// Referenz bis 5 kHz (darüber wird die Rechnung teuer, und die Unterschiede der 1D-Varianten sind dort klein)
const REF_FREQS = logFrequencies(20, 5000, 24);
const REF_BANDS = [[20, 200], [200, 800], [800, 2000], [2000, 5000]];

/** SPL wie simulate (1 m, 2,83 V, aus der Leistung, 2π) aus der Halsimpedanz z: verlustfrei geht alle Leistung am Hals auch ab. */
function splFromThroat(z, f) {
  const { uMouth: u } = driverResponse(DRIVER, AIR, f, z, { re: 1, im: 0 }, 2.83);   // Verhältnis 1: Volumenfluss am Hals
  return 20 * Math.log10(Math.sqrt(Math.max(z.re, 1e-12) * AIR.rho * AIR.c / SOLID_ANGLE["2pi"]) * Math.hypot(u.re, u.im) / 20e-6);
}

const referenceSpl = (wall, freqs, perWave) => freqs.map(f =>
  splFromThroat(throatImpedance({ wall, f, c: AIR.c, rho: AIR.rho, mesh: meshFor({ wall, f, c: AIR.c, perWave }) }), f));

/**
 * 1D-Rechnung mit wählbarem Abschluss am Ende der Kurve (Fläche S):
 *   "kolben"  Kolben der Fläche S in der Schallwand (wie die App)
 *   "kugel"   auslaufende Kugelwelle im Halbraum: Halbkugel der Fläche S, Z = ρc/S·jkr/(1 + jkr), r = √(S/2π)
 *   Funktion  k ⇒ Impedanz bezogen auf ρc/S (mouthLoad)
 */
const oneD = (curve, end, freqs) => freqs.map(f => {
  const rhoC = AIR.rho * AIR.c, k = 2 * Math.PI * f / AIR.c, S = curve.S.at(-1);
  const x = k * (typeof end === "number" ? end : Math.sqrt(S / (2 * Math.PI)));
  const z = typeof end === "function" ? end(k) : null;
  const load = z ? { re: rhoC / S * z.re, im: rhoC / S * z.im }
    : end !== "kolben" ? { re: rhoC / S * x * x / (1 + x * x), im: rhoC / S * x / (1 + x * x) } : radiationImpedance(S, k, rhoC, "2pi");
  const { p, U } = propagate(curve, k, rhoC, load);
  const d = U.re ** 2 + U.im ** 2;
  return splFromThroat({ re: (p.re * U.re + p.im * U.im) / d, im: (p.im * U.re - p.re * U.im) / d }, f);
});

/** Abweichung von der Referenz je Band: Mittel und Größtwert [dB]. */
const against = (freqs, ref, spl) => REF_BANDS.map(([lo, hi]) => {
  const d = freqs.map((f, i) => f >= lo && f <= hi ? Math.abs(spl[i] - ref[i]) : null).filter(v => v !== null);
  return `${(d.reduce((a, v) => a + v, 0) / d.length).toFixed(2)} / ${Math.max(...d).toFixed(1)}`.padStart(13);
}).join("");

const toSI = ({ x, S }) => ({ x: x.map(v => v / 1000), S: S.map(v => v / 1e6) });
const run = curve => simulate({ curve, air: AIR, driver: DRIVER, mouth: "2pi", freqs: FREQS }).spl;
const stats = (a, b) => BANDS.map(([lo, hi]) => {
  const idx = FREQS.map((_, i) => i).filter(i => FREQS[i] >= lo && FREQS[i] <= hi);
  const d = idx.map(i => Math.abs(a[i] - b[i]));
  const iMax = idx[d.indexOf(Math.max(...d))];
  const median = [...d].sort((p, q) => p - q)[d.length >> 1];
  return `max ${Math.max(...d).toFixed(1)} dB @${Math.round(FREQS[iMax])} Hz, Median ${median.toFixed(2)}`;
}).join("  |  ");

/** S bei x, linear interpoliert; außerhalb der Kurve null. */
function at({ x, S }, pos) {
  if (pos > x.at(-1) + 1e-9) return null;
  let i = 1;
  while (i < x.length - 1 && x[i] < pos) i++;
  return S[i - 1] + (pos - x[i - 1]) / (x[i] - x[i - 1]) * (S[i] - S[i - 1]);
}

/** Potential der Front, die die Achse bei pos schneidet (Halbierung). */
function levelAtAxis(sol, pos) {
  let lo = 0, hi = lastLevel(sol);
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (frontAt(sol, mid).x < pos) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

const engine = createGeometryEngine();
const drawings = [];

for (const [name, design] of Object.entries(DESIGNS)) {
  const input = { ...DESIGN_DEFAULTS, hornShape: "round", ...design };
  const { s } = engine(input).values;
  const rt = input.throatDiam / 2, throatOnly = () => rt;

  const wall = [[0, rt]];
  for (let i = 1; i <= 600; i++) {
    const z = s.zMouth * i / 600, x = wallPoint(s, throatOnly, z).xWall;
    if (z - wall.at(-1)[0] > 1e-9) wall.push([z, x]);
  }
  const open = solveLaplace({ wall, weight: axi, ...MESH });
  const cap = solveLaplace({ wall, weight: axi, nx: MESH.nx, ny: MESH.ny });
  const fine = solveLaplace({ wall, weight: axi, nx: 2 * MESH.nx, ny: 48, outside: 2 * MESH.outside, nOut: 120 });

  const curves = {
    app: areaCurve(s, rt, throatOnly),
    fronts: toSI(frontCurve(open)),
    energy: toSI(energyCurve(open)),
    capFronts: toSI(frontCurve(cap)),
  };
  const spl = Object.fromEntries(Object.entries(curves).map(([k, c]) => [k, run(c)]));

  console.log(`\n## ${name}  (Lt ${s.Lt.toFixed(0)} mm, Mund Ø ${(2 * s.xMouth).toFixed(0)} mm)`);
  console.log(`  Netzkontrolle (doppelt so fein, Außenraum doppelt so groß): Energie ${stats(spl.energy, run(toSI(energyCurve(fine))))}`);
  console.log("  Fläche S [cm²] über der Lage x auf der Achse:");
  console.log("    x [mm]      App   Fronten   Energie");
  const xEnd = Math.max(curves.app.x.at(-1), curves.fronts.x.at(-1), curves.energy.x.at(-1));
  for (const share of [0, 0.05, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9]) {
    const pos = share * xEnd;
    const cells = [curves.app, curves.fronts, curves.energy].map(c => at(c, pos)).map(v => v === null ? "–".padStart(10) : (v * 1e4).toFixed(1).padStart(10));
    console.log(`    ${(pos * 1000).toFixed(0).padStart(6)}${cells.join("")}`);
  }
  console.log("  Mundfront (Ende der Kurve):");
  for (const [label, c] of [["App            ", curves.app], ["Fronten, offen ", curves.fronts], ["Energie, offen ", curves.energy], ["Fronten, Kappe ", curves.capFronts]]) {
    console.log(`    ${label} x = ${(c.x.at(-1) * 1000).toFixed(0).padStart(4)} mm, S = ${(c.S.at(-1) * 1e4).toFixed(0).padStart(6)} cm²`);
  }
  console.log("  Frequenzgang (SPL), Bänder 20–200 | 200–2000 | 2000–20000 Hz:");
  console.log(`    App ↔ Fronten offen      ${stats(spl.app, spl.fronts)}`);
  console.log(`    App ↔ Energie offen      ${stats(spl.app, spl.energy)}`);
  console.log(`    Fronten ↔ Energie        ${stats(spl.fronts, spl.energy)}`);
  console.log(`    Kappe ↔ offen (Fronten)  ${stats(spl.capFronts, spl.fronts)}`);

  // Helmholtz-Referenz: erst die Netzkontrolle an wenigen Frequenzen, dann der Vergleich
  const wallM = wall.map(([x, y]) => [x / 1000, y / 1000]);
  const probe = [100, 400, 1500, 4000];
  const coarse = referenceSpl(wallM, probe, 3), finer = referenceSpl(wallM, probe, 4.5);
  console.log(`  Helmholtz-Netzkontrolle (1,5-mal so fein, ${probe.join("/")} Hz): größter Unterschied ${Math.max(...coarse.map((v, i) => Math.abs(v - finer[i]))).toFixed(2)} dB`);
  const ref = referenceSpl(wallM, REF_FREQS, 3);
  console.log(`  Abweichung von der Referenz, Mittel / Größtwert [dB]:${REF_BANDS.map(([a, b]) => `${a}–${b}`.padStart(13)).join("")}`);
  for (const [label, key, end] of [
    ["App (Kolben am Mund, heutiger Stand)", "app", "kolben"], ["Fronten, offen + Kolben", "fronts", "kolben"], ["Energie, offen + Kolben", "energy", "kolben"],
    ["App + Kugelwelle", "app", "kugel"], ["Fronten, offen + Kugelwelle", "fronts", "kugel"], ["Energie, offen + Kugelwelle", "energy", "kugel"],
  ]) console.log(`    ${label.padEnd(51)}${against(REF_FREQS, ref, oneD(curves[key], end, REF_FREQS))}`);
  const radius = endRadius(open, lastLevel(open), curves.energy.S.at(-1) * 1e6, { far: MESH.outside * wall.at(-1)[1], solidAngle: 2 * Math.PI }) / 1000;
  console.log(`    ${"Energie, offen + Radius aus Laplace".padEnd(51)}${against(REF_FREQS, ref, oneD(curves.energy, radius, REF_FREQS))}`);
  const matched = k => mouthLoad(k, curves.energy.S.at(-1), radius, 2 * Math.PI);
  console.log(`    ${"Energie, offen + Laplace-Masse + Raumwinkel".padEnd(51)}${against(REF_FREQS, ref, oneD(curves.energy, matched, REF_FREQS))}`);

  // Bild: Fronten an denselben Stellen der Achse, App (oberhalb) und Rechnung (beide auf dieselbe Hälfte gelegt)
  const app = crossSectionRound(s, 400).slice(1);
  const last = Math.min(app.at(-1).z, frontAt(open, lastLevel(open)).x);
  const arcOf = a => {
    const R = a.xWall / Math.sin(a.theta);
    return Array.from({ length: 33 }, (_, i) => { const t = a.theta * i / 32; return [a.z - R * (1 - Math.cos(t)), R * Math.sin(t)]; });
  };
  const fronts = Array.from({ length: 9 }, (_, k) => {
    const pos = last * (k + 1) / 10;
    const a = app.reduce((best, p) => Math.abs(p.z - pos) < Math.abs(best.z - pos) ? p : best);
    return { app: arcOf(a), computed: frontAt(open, levelAtAxis(open, a.z)).points };
  });
  // zuletzt die beiden Fronten durch die Mundkante – dort endet die Flächenkurve; auf der Achse liegen sie verschieden weit vorn
  fronts.push({ app: arcOf(app.at(-1)), computed: frontAt(open, lastLevel(open)).points, mouth: true });
  drawings.push({ name, wall, fronts });
}

// SVG: je Horn der Längsschnitt, beide Hälften symmetrisch; gerechnete Fronten durchgezogen, Fronten der App gestrichelt
const W = 900, PAD = 20, HEAD = 24;
let y0 = PAD + 16, body = "";
for (const { name, wall, fronts } of drawings) {
  const all = [...wall, ...fronts.flatMap(f => [...f.app, ...f.computed])];
  const zMax = Math.max(...all.map(p => p[0])), rMax = Math.max(...all.map(p => p[1]));
  const k = Math.min((W - 2 * PAD) / zMax, 220 / rMax), cy = y0 + HEAD + rMax * k;
  const path = (points, sign) => "M" + points.map(([z, r]) => `${(PAD + z * k).toFixed(1)} ${(cy - sign * r * k).toFixed(1)}`).join("L");
  body += `<text x="${PAD}" y="${y0 + 8}" fill="#222" font-size="14">${name}</text>`;
  for (const sign of [1, -1]) {
    body += `<path d="${path(wall, sign)}" fill="none" stroke="#222" stroke-width="1.6"/>`;
    for (const f of fronts) {
      body += `<path d="${path(f.computed, sign)}" fill="none" stroke="#2f7d5b" stroke-width="${f.mouth ? 2.4 : 1.2}"/>`;
      body += `<path d="${path(f.app, sign)}" fill="none" stroke="#c0566b" stroke-width="${f.mouth ? 2 : 1}" stroke-dasharray="4 3"/>`;
    }
  }
  y0 = cy + rMax * k + 30;
}
const legend = `<text x="${PAD}" y="16" font-size="13" fill="#2f7d5b">— gerechnet (offene Mündung), fett: durch die Mundkante</text><text x="440" y="16" font-size="13" fill="#c0566b">- - App (Kugelkappen)</text>`;
writeFileSync(new URL(blind ? "./fronten-blind.svg" : "./fronten.svg", import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Math.ceil(y0)}" font-family="sans-serif"><rect width="100%" height="100%" fill="#fff"/>${legend}${body}</svg>\n`);
console.log("\nBild der Wellenfronten: validation/wellenfront/" + (blind ? "fronten-blind.svg" : "fronten.svg"));
