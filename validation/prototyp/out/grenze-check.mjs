// Kehle-Ausrundung und Kantenradius-Grenze aus src/edge-limit.js gegen die Messreihe des Prototyps
import { DESIGN_DEFAULTS } from "../../../src/project.js";
import { createGeometryEngine } from "../../../src/geometry.js";
import { makeProfile } from "../../../src/horn-math.js";
import { kehleRounding, edgeRadiusMax } from "../../../src/edge-limit.js";

const faelle = [
  ["standard r20", {}, 20, "R 38.74 Füll 0.039"],
  ["w24", { wandstaerke: 24 }, 24, "R 78.2 Füll 0.080"],
  ["w25", { wandstaerke: 25 }, 25, "R 98.8 Füll 0.102"],
  ["w26", { wandstaerke: 26 }, 26, "R 147.46 Füll 0.154"],
  ["duenn", { wandstaerke: 6 }, 6, "R 6.3076 Füll 0.0063"],
  ["r5", {}, 5, "R 4.4899 Füll 0.0045"],
];
const engine = createGeometryEngine();
for (const [name, extra, r, soll] of faelle) {
  const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, edgeOn: true, ...extra };
  const g = engine(q).values, s = g.s, t = q.wandstaerke; g.rt = q.throatDiam / 2;
  const prof = makeProfile(s, g.rt, q.hMouth, q.curve, q.hypexT, null);
  const t0 = Date.now(), k = kehleRounding(s, g.rt, prof, t, r, Infinity), dt = Date.now() - t0;
  console.log(name.padEnd(14), "R", k?.R.toFixed(4), "Füll", k?.fill.toFixed(4), "Winkel", (k?.angle * 180 / Math.PI).toFixed(3), "zq", k?.zq.toFixed(4), "wq", k?.wq.toFixed(4), `(${dt} ms) | Prototyp: ${soll}`);
}
for (const w of process.env.GRENZE ? [20, 24, 25, 26, 30, 40, 6] : []) {
  const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, edgeOn: true, wandstaerke: w };
  const g = engine(q).values; g.rt = q.throatDiam / 2; const prof = makeProfile(g.s, g.rt, q.hMouth, q.curve, q.hypexT, null);
  const t0 = Date.now(), m = edgeRadiusMax(g.s, g.rt, prof, w);
  console.log("Wand", w, "größter Kantenradius", m.toFixed(2), `(${Date.now() - t0} ms)`);
}
if (process.env.RASTER) for (const w of [26, 30, 34, 40]) {
  const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, edgeOn: true, wandstaerke: w };
  const g = engine(q).values, rt = q.throatDiam / 2, prof = makeProfile(g.s, rt, q.hMouth, q.curve, q.hypexT, null);
  const row = []; for (let r = 1; r <= w; r += w <= 30 ? 1 : 2) { const k = kehleRounding(g.s, rt, prof, w, r); row.push(`${r}:${k ? k.fill.toFixed(3) : "–"}`); }
  console.log("Wand", w, "Füllhöhe je r:", row.join(" "));
}
