/**
 * Gemeinsamer Lauf des Prototyps „Formel statt Netz“ für jede Bauform: je Fall alt (Netz → hornStep → Vereinen, wie der Export der App)
 * gegen neu (form-<Bauform>.mjs: build), STEP schreiben (mit Prüfung der geschriebenen Datei) und zurücklesen, Formel- und Mundprüfung
 * der Bauform (check), Scheiben entlang der Hornachse alt gegen neu.
 *
 * Schnittstelle einer Bauform: CASES, describe(c, p, d), build(d) → { body (App-Koordinaten), log, … }, details(d, built) → Zeilen,
 * check(d, built) → Zeilen (wirft bei einem Fehler); wahlweise slices(d) → Stellen z, compare(d, alt, neu) → Zeilen, done().
 *
 * Aufruf: node validation/prototyp/lauf.mjs <rund|rippen|radial|…>   (FALL=<Name> für einen Fall; STEP nach validation/prototyp/out/)
 */
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { DESIGN_DEFAULTS } from "../../src/project.js";
import { createGeometryEngine, exportDesign } from "../../src/geometry.js";
import { hornStep } from "../../src/export/step.js";
import { fuseStepBodies } from "../../src/export/step-fuse.js";
import { oc, OUT, ZEIT, common, volumeOf, report, writeStep, readStep, toCad } from "./kern.mjs";

const name = process.argv[2];
if (!name) throw new Error("Bauform fehlt: node lauf.mjs <rund|rippen|radial|…>");
const form = await import(`./form-${name}.mjs`);
const ms = t0 => Math.round(performance.now() - t0);

for (const c of form.CASES.filter(c => !process.env.FALL || c.name === process.env.FALL)) {
  const p = { ...DESIGN_DEFAULTS, ...c.p };
  const d = exportDesign(p, createGeometryEngine()(p).values);
  if (!d.s) { console.log(`\n══ ${c.name}: keine Lösung`); continue; }
  console.log(`\n══ ${form.describe(c, p, d)}`);

  let t0 = performance.now(), alt = null;
  try {
    const step = hornStep(d, { fileName: `${c.name}.step` });
    const fused = await fuseStepBodies(async () => oc, step, `${c.name}.step`);
    alt = readStep(fused.step);
    const r = report(alt);
    writeFileSync(new URL(`${c.name}-alt.step`, OUT), fused.step);
    console.log(`alt: ${ms(t0)} ms, gültig ${r.valid}, Körper ${r.solids} (aus ${fused.bodies}), Volumen ${r.volume.toFixed(4)} mm³, STEP ${(fused.step.length / 1024).toFixed(1)} KB, Flächen ${JSON.stringify(r.faces)}`);
  } catch (e) {
    console.log(`alt: scheitert nach ${ms(t0)} ms: ${e.message}`);
  }

  t0 = performance.now();
  try {
    for (const k in ZEIT) delete ZEIT[k];
    const built = form.build(d);
    form.done?.();
    const t = ms(t0);
    console.log("ZEIT " + Object.entries(ZEIT).map(([k, v]) => `${k} ${Math.round(v)}`).join(", "));
    const cad = toCad(built.body), r = report(cad), size = writeStep(cad, `${c.name}-neu.step`);
    const back = report(readStep(new TextDecoder().decode(oc.FS.readFile("/p1.step"))));
    console.log(`neu: ${t} ms, gültig ${r.valid}, Körper ${r.solids}, Volumen ${r.volume.toFixed(4)} mm³, STEP ${(size / 1024).toFixed(1)} KB, Flächen ${JSON.stringify(r.faces)}`);
    console.log(`neu, STEP zurückgelesen: gültig ${back.valid}, Körper ${back.solids}, Volumen ${back.volume.toFixed(4)} mm³`);
    for (const l of form.details?.(d, built) ?? []) console.log("neu: " + l);
    for (const l of form.check?.(d, built) ?? []) console.log("neu: " + l);
    if (alt && form.slices) {
      // Scheiben entlang der Hornachse (CAD-Y): Schnitt mit Quadern ist robust, Differenzen deckungsgleicher Körper nicht
      const zs = [...new Set(form.slices(d).map(z => Math.round(z * 10) / 10))].sort((a, b) => a - b), rows = [];
      const slab = (y0, y1) => new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(-1e5, y0, -1e5), new oc.gp_Pnt(1e5, y1, 1e5)).Shape();
      for (let i = 0; i + 1 < zs.length; i++) {
        const bx = slab(zs[i], zs[i + 1]), va = volumeOf(common(alt, bx)), vn = volumeOf(common(cad, bx));
        rows.push(`y ${zs[i]}…${zs[i + 1]}: alt ${va.toFixed(1)}, neu ${vn.toFixed(1)}, Δ ${(vn - va).toFixed(1)}${va ? ` (${((vn - va) / va * 100).toFixed(3)} %)` : ""}`);
      }
      console.log("  Scheiben [mm³]:\n    " + rows.join("\n    "));
    }
    if (alt) for (const l of form.compare?.(d, alt, cad) ?? []) console.log(l);
  } catch (e) {
    console.log(`neu: scheitert nach ${ms(t0)} ms${form.step ? ` im Schritt ${form.step}` : ""}: ${e?.message ?? e}\n${e?.stack?.split("\n").slice(1, 3).join("\n")}`);
  }
}
