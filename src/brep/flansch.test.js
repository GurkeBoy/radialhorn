/**
 * Throat-Flansch aus den Formeln (Stufe "occ"): Radialhorn, rund, oval; gebohrt nur wie die App, Mutationsprobe. Rechteckig:
 * flansch-rechteck.test.js, flansch-rechteck-mund.test.js. Aufbau und Prüfung: flansch-helfer.js.
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";
import { CASES, design, itCases } from "./flansch-helfer.js";

const GEBOHRT = "rund, Bohrungen gebohrt, Randrundung 6, Mundflansch";

describe("Throat-Flansch", () => {
  itCases(["Radialhorn", "Radialhorn, Randrundung 4, Wand 60", "rund", GEBOHRT, "oval"]);

  it("gebohrt wird nur, was die App bohrt (Fall rund, gebohrt)", () => {
    const d = design(CASES[GEBOHRT]);
    expect(d.flange.centers.length).toBeGreaterThan(0);
  });

  // Mutationsprobe: Platte mit Ø + 0,02 gebaut, gegen die richtige geprüft (gemessen 2026-12-12: Rand 1,0·10⁻², Rundung 7,1·10⁻³;
  // ebenso Dicke + 0,01 → Seiten 1,0·10⁻², Bohrung Ø + 0,02 → 1,0·10⁻², Randradius 4,01 → 4,1·10⁻³, fehlende Bohrung oder Platte wirft)
  it("Mutationsprobe: Ø + 0,02 wird erkannt", async () => {
    const d = design({ hornShape: "round", roundOn: true, roundR: 4 }), kit = createKit(await initOC());
    const b = buildBody(kit, { ...d, flange: { ...d.flange, diameter: d.flange.diameter + 0.02 } });
    expect(formCheck(kit, d, b, false).over.some(x => x.startsWith("rand"))).toBe(true);
  }, 120000);
});
