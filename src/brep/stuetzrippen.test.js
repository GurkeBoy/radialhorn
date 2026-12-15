/**
 * Stützrippen am Throat-Flansch aus den Formeln (Stufe "occ"): Radialhorn mit seinen Varianten; Mutationsprobe. Weitere Bauformen:
 * stuetzrippen-rund-oval.test.js, stuetzrippen-rechteck.test.js. Aufbau und Prüfung: stuetzrippen-helfer.js.
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";
import { design, itCases } from "./stuetzrippen-helfer.js";

describe("Stützrippen am Throat-Flansch", () => {
  itCases(["Radialhorn", "Radialhorn, verjüngt", "Radialhorn, Randrundung 4", "Radialhorn, Klothoide 150", "Radialhorn, Länge 200 (seitlich läuft die Wand weiter nach außen)"]);

  // Mutationsprobe: Rippe 0,02 dicker gebaut, gegen den Entwurf geprüft (gemessen 2026-12-13: Seiten 1,0·10⁻², Schräge 1,3·10⁻⁴ –
  // der Fuß am Rand rückt mit der Dicke)
  it("Mutationsprobe: Dicke + 0,02 wird erkannt", async () => {
    const d = design({}), kit = createKit(await initOC()), rb = d.flange.ribs;
    const b = buildBody(kit, { ...d, flange: { ...d.flange, ribs: { ...rb, thickness: rb.thickness + 0.02 } } });
    expect(formCheck(kit, d, b, false).over.some(x => x.startsWith("rippenSeiten"))).toBe(true);
  }, 300000);
});
