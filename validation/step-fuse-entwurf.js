// Prüfung von Hand: Projektdatei → STEP wie der Export der App → Rippen vereinen (step-fuse.js), mit Fortschritt.
// Aufruf: node validation/step-fuse-entwurf.js <Datei.radialhorn.json> [Ausgabe.step]
import { readFileSync, writeFileSync } from "node:fs";
import initOC from "replicad-opencascadejs";
import { parseProject } from "../src/project.js";
import { createGeometryEngine } from "../src/geometry.js";
import { makeProfile } from "../src/horn-math.js";
import { hornStep } from "../src/export/step.js";
import { fuseStepBodies } from "../src/export/step-fuse.js";

const [file, out] = process.argv.slice(2);
const { design: p } = parseProject(readFileSync(file, "utf8"));
const g = createGeometryEngine()(p).values, rt = p.throatDiam / 2;
const profile = g.s && makeProfile(g.s, rt, p.hMouth, p.curve, p.hypexT, g.fillet);
const design = {
  s: g.s, rt, L: g.LClamped, hMouth: p.hMouth, curve: p.curve, hypexT: p.hypexT, fillet: g.fillet, profile, wall: g.wall,
  flange: g.flange, mouthFlange: g.mouthFlange, vanes: g.vanes, wallRibs: g.wallRibs, edgeR: g.edge, morph: g.morph,
};
let t0 = Date.now();
const step = hornStep(design, { fileName: "entwurf.step" });
console.log(`STEP gebaut: ${(step.length / 1e6).toFixed(1)} MB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
t0 = Date.now();
let last = "";
const result = await fuseStepBodies(() => initOC(), step, "entwurf.step", ({ phase, done, total }) => {
  const line = `${phase} ${done}/${total}`;
  if (line !== last && (phase !== "fuse" || done % 10 === 0)) console.log(line, `${((Date.now() - t0) / 1000).toFixed(0)} s`);
  last = line;
});
console.log(`vereint: ${result.bodies} Körper → 1, Volumen ${(result.volume / 1e6).toFixed(4)} L, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
if (out) writeFileSync(out, result.step);
