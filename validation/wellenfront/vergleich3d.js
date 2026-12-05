// Alle Bauformen ohne Lamellen, in der Schallwand, in der Raumecke und frei stehend: Flächenkurve der App und die aus der 3D-Laplace-Rechnung (horn.js, src/wavefront/)
// gegen die 3D-Wellenrechnung (fdtd.js).
//   npm run wellenfront:3d -- <Fall> [Zellgröße in mm] [Rechenzeit in ms]      ohne Fall: Liste der Fälle
// Grenzen der Referenz: ideales Modell (schallharte verlustfreie Wände, ebener Kolben am Hals, Schallwand bündig an der Mundkante),
// SPL aus der abgestrahlten Leistung, nicht der Frequenzgang auf Achse; verglichen von 100 Hz bis 3 kHz. Darunter strahlt ein großes
// Radialhorn so wenig ab, dass schon schwache Randreflexionen die Referenz um Dezibel verfälschen (±2,5 dB unter 100 Hz).
import { DESIGN_DEFAULTS } from "../../src/project.js";
import { airAt, driverSI, logFrequencies, areaCurve, propagate, radiationImpedance, driverResponse, SOLID_ANGLE, PLACEHOLDER_DRIVER, mouthLoad } from "../../src/simulation.js";
import { hornOf } from "./horn.js";
import { gridCurve } from "../../src/wavefront/laplace.js";
import { hornImpedance } from "./fdtd-horn.js";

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
  // übrige Bauformen
  oval: { hornShape: "oval" },
  rechteck: { hornShape: "box" },
  ellipse: { crossShape: "ellipse" },
  "ellipse-schmal": { crossShape: "ellipse", openingAngle: 70, L: 500, Lt: 80 },
  "ellipse-flach": { crossShape: "ellipse", openingAngle: 160, L: 500, Lt: 100, hMouth: 120 },
  throat: { morphOn: true, Lt: 120 },
  ecken: { mouthRoundOn: true, mouthRoundR: 40, morphOn: true },
  // Raumecke (vor dem ersten Lauf festgelegt): Spalt zur Wand, Mundkante an der Wand, enger Winkel
  ecke: { showRaumecke: true },
  "ecke-lang": { showRaumecke: true, L: 1200 },
  "ecke-120": { showRaumecke: true, openingAngle: 120, L: 400, hMouth: 280 },
  // Blindtest Mundabschluss mit Raumwinkel: nach der Wahl der Formel festgelegt, vor dem ersten Lauf nicht gerechnet
  "neu-radial": { throatDiam: 35.5, openingAngle: 110, L: 650, Lt: 90, hMouth: 160 },
  "neu-rund": { hornShape: "round", roundAngle: 90, openingAngle: 90, L: 250, Lt: 50 },
  "neu-oval": { hornShape: "oval", ovalL: 450, ovalHMouth: 500, ovalVMouth: 120 },
  "neu-ecke-weit": { showRaumecke: true, openingAngle: 160, L: 600, Lt: 80, hMouth: 150 },
  "neu-ecke-schmal": { showRaumecke: true, openingAngle: 100, L: 900, Lt: 150, hMouth: 250 },
  "neu-ecke-ellipse": { showRaumecke: true, crossShape: "ellipse", L: 450 },
  // Frei stehend: Kriterien und Hörner vor dem ersten Lauf festgelegt (unter 800 Hz je Horn näher als die App mit 4π, in keinem Band
  // mehr als 0,1 dB schlechter, Mittel je Band höchstens 0,6 dB)
  "frei-radial": { mount: "free" },
  "frei-rund": { mount: "free", hornShape: "round", openingAngle: 90, L: 250, Lt: 50 },
  "frei-hochton": { mount: "free", hornShape: "round", throatDiam: 25.4, openingAngle: 70, L: 150, Lt: 30 },
  "frei-oval": { mount: "free", hornShape: "oval" },
  "frei-flansch": { mount: "free", hornShape: "box", showWandstaerke: true, wandstaerke: 12, mouthFlangeOn: true },
  "frei-ellipse": { mount: "free", crossShape: "ellipse", L: 450 },
  // Boden (floor: Höhe der Hornachse darüber, mm). Kriterien, Verfahren und Hörner vor dem ersten Lauf festgelegt. Kriterien wie
  // frei stehend, gegen die App mit halbiertem Raumwinkel: unter 800 Hz je Horn näher, in keinem Band mehr als 0,1 dB schlechter,
  // Mittel je Band höchstens 0,6 dB. boden-*: damit wird zwischen den beiden Verfahren gewählt; test-boden-*: erst danach gerechnet.
  // Gewählt nach den vier boden-Fällen und vor den Testläufen: das Spiegelbild (ohne Boden gerechnet). Es erfüllt die Kriterien in
  // dreien; bei boden-nah verfehlt es sie knapp (0,65 dB bei 100–200 Hz, 800–2000 Hz 0,11 dB schlechter als die App).
  "boden-nah": { floor: 120 },
  "boden-fern": { floor: 900 },
  "boden-frei": { mount: "free", floor: 300 },
  "boden-ecke": { showRaumecke: true, floor: 300 },
  "test-boden-rund": { mount: "free", hornShape: "round", openingAngle: 90, L: 220, Lt: 40, floor: 250 },
  "test-boden-oval": { hornShape: "oval", ovalL: 400, ovalHMouth: 450, ovalVMouth: 180, floor: 130 },
  "test-boden-rechteck": { mount: "free", hornShape: "box", floor: 1100 },
  "test-boden-ecke": { showRaumecke: true, openingAngle: 120, L: 700, Lt: 90, hMouth: 220, floor: 140 },
  "test-boden-ellipse": { crossShape: "ellipse", openingAngle: 110, L: 550, floor: 500 },
};

const AIR = airAt(20);
const DRIVER = driverSI({ ...PLACEHOLDER_DRIVER, Sd: 60 }, AIR.rho);
const FREQS = logFrequencies(100, 3000, 24);
const BANDS = [[100, 200], [200, 800], [800, 2000], [2000, 3000]];

// Raumwinkel der Abstrahlung: halber Raum (Schallwand), Viertelraum (Raumecke) oder ganzer Raum (frei stehend)
let space = "2pi";
const splFromThroat = (z, f) => {
  const { uMouth: u } = driverResponse(DRIVER, AIR, f, z, { re: 1, im: 0 }, 2.83);
  return 20 * Math.log10(Math.sqrt(Math.max(z.re, 1e-12) * AIR.rho * AIR.c / SOLID_ANGLE[space]) * Math.hypot(u.re, u.im) / 20e-6);
};

/**
 * Spiegelbild im Boden, ohne angepassten Wert: der Mund strahlt wie ohne Boden und bekommt den Druck seines Spiegelbilds im Abstand
 * d = 2·Bodenhöhe zurück. Wie stark der Mund bei der Frequenz als Punktquelle wirkt, folgt aus seinem Strahlungswiderstand:
 * Z = z + Re(z)·j·e^{−jkd}/(kd). Tief: Raumwinkel halbiert und Spiegelmasse; hoch: Anteil → 0.
 */
const mirrored = (z, k, d) => ({ re: z.re * (1 + Math.sin(k * d) / (k * d)), im: z.im + z.re * Math.cos(k * d) / (k * d) });

/** 1D-Rechnung, Abschluss "kolben" (wie die App), auslaufende Kugelwelle mit dem Radius end [m] oder end = { radius, solidAngle, floor? } (mouthLoad). */
const oneD = (curve, end) => FREQS.map(f => {
  const rhoC = AIR.rho * AIR.c, k = 2 * Math.PI * f / AIR.c, S = curve.S.at(-1), q = k * end;
  let load;
  if (end === "kolben") load = radiationImpedance(S, k, rhoC, space);
  else if (typeof end === "number") load = { re: rhoC / S * q * q / (1 + q * q), im: rhoC / S * q / (1 + q * q) };
  else {
    let z = mouthLoad(k, S, end.radius, end.solidAngle);
    if (end.floor) z = mirrored(z, k, 2 * end.floor);
    load = { re: rhoC / S * z.re, im: rhoC / S * z.im };
  }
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
const horn = hornOf(input), { s, profile, g } = horn, rt = input.throatDiam / 2;
space = Object.keys(SOLID_ANGLE).find(k => Math.abs(SOLID_ANGLE[k] - horn.solidAngle) < 1e-9);
if (horn.floor) console.log(`  Boden ${input.floor} mm unter der Achse`);
console.log(s.oval ? `## ${name}: ${input.hornShape}, L ${s.L}` : `## ${name}: ${s.openingAngle}°, L ${input.L}, Lt ${s.Lt.toFixed(0)}, Mundhöhe ${input.hMouth}`);

const app = areaCurve(s, rt, profile, undefined, g.morph);
const wave = gridCurve(horn);
const sphere = curve => Math.sqrt(curve.S.at(-1) / horn.solidAngle);
const { radius } = wave;
console.log(`  Ende der Kurve: App x = ${(app.x.at(-1) * 1000).toFixed(0)} mm, S = ${(app.S.at(-1) * 1e4).toFixed(0)} cm²  |  3D x = ${(wave.x.at(-1) * 1000).toFixed(0)} mm, S = ${(wave.S.at(-1) * 1e4).toFixed(0)} cm²`);

const h = Number(cell) / 1000;
// HMAX: größte Zelle weit weg [mm] (Gitterkonvergenz: mit der Zellgröße am Horn verkleinern)
const ref = hornImpedance(horn, FREQS, AIR, { h, duration: Number(ms) / 1000, far: Number(process.env.FAR ?? 1), hMax: Number(process.env.HMAX ?? 30) / 1000 });
console.log(`  Referenz: ${cell} mm Zellen, ${(ref.cells / 1e6).toFixed(1)} Mio, ${ref.steps} Schritte, ${ref.seconds.toFixed(0)} s, Nachklingen ${ref.tail.toExponential(1)}`);
const negative = FREQS.filter((_, i) => ref.z[i].re <= 0);
if (negative.length) console.log(`  ACHTUNG: Referenz unbrauchbar bei ${negative.length} Frequenzen (${negative[0].toFixed(0)}–${negative.at(-1).toFixed(0)} Hz, negative abgestrahlte Leistung) – länger rechnen`);
const spl = ref.z.map((z, i) => splFromThroat(z, FREQS[i]));
console.log(`  Abweichung von der Referenz, Mittel / Größtwert [dB]:${BANDS.map(([a, b]) => `${a}–${b}`.padStart(13)).join("")}`);
console.log(`  Abschlussradius: halbe Kugel ${(sphere(wave) * 1000).toFixed(0)} mm, aus Laplace ${(radius * 1000).toFixed(0)} mm`);
const variants = [
  ["App (Kolben am Mund, heutiger Stand)", app, "kolben"], ["App + halbe Kugel", app, sphere(app)],
  ["3D-Energie + halbe Kugel", wave, sphere(wave)], ["3D-Energie + Radius aus Laplace", wave, radius],
  ["3D-Energie + Laplace-Masse + Raumwinkel", wave, { radius, solidAngle: horn.solidAngle }],
];
if (horn.floor) {
  // zweites Verfahren: Flächenkurve und Radius ohne Boden, der Boden nur als Spiegelbild im Abschluss
  const alone = gridCurve({ ...horn, floor: undefined, solidAngle: 2 * horn.solidAngle });
  variants.push(["ohne Boden gerechnet + Spiegelbild", alone, { radius: alone.radius, solidAngle: 2 * horn.solidAngle, floor: horn.floor }]);
}
for (const [label, curve, end] of variants) console.log(`    ${label.padEnd(51)}${against(spl, oneD(curve, end))}`);
console.log("JSON " + JSON.stringify({ name, h, f: FREQS.map(f => +f.toFixed(1)), ref: spl.map(v => +v.toFixed(3)), z: ref.z.map(v => [v.re, v.im]) }));
