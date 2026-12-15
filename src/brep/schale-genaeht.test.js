/**
 * Genähte Schale des Radialhorns (Stufe "occ"): Standard, Mutationsprobe, Abdeckung. Weitere Fälle: schale-genaeht-varianten.test.js.
 * Aufbau und Prüfung: schale-genaeht-helfer.js.
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { buildRadialSewnShell, shellPlan } from "./morph.js";
import { sewnShellCheck } from "./pruefung.js";
import { design, itCases } from "./schale-genaeht-helfer.js";

describe("Schale genäht", () => {
  itCases(["Standard"]);

  // Mutationsprobe: Wand 0,01 dicker gebaut, gegen den Entwurf geprüft – Volumen und Bohrungen melden
  it("Mutationsprobe: Wand + 0,01 wird erkannt", async () => {
    const d = design({}), kit = createKit(await initOC());
    const c = sewnShellCheck(kit, d, buildRadialSewnShell(kit, { ...d, wall: d.wall + 0.01 }).body, false);
    expect(c.volumen).toBeGreaterThan(c.volumenGrenze);
    expect(c.bohrungUeber).toBeGreaterThan(0);
  }, 600000);

  // dicke Wand: Höhenlinien der Außenseite reichen hinter den Fokus (25) bzw. die Höhenkoordinate wächst entlang der Wand nicht mehr (30, 40);
  // der Export nimmt dann radial.js (sewnShellCovered)
  it("nicht abgedeckt: Throat-Flansch, Lamellen, gerundete Kanten, runder Throat, Mund unter einem Winkel, Wand 25 und 40", () => {
    for (const p of [{ flangeOn: true }, { vanesOn: true, vaneStart: 0 }, { edgeOn: true, edgeR: 15 }, { morphOn: true }, { rimMode: "angle", rimAngle: 30 }, { wandstaerke: 25 }, { wandstaerke: 40 }])
      expect(() => shellPlan(design(p))).toThrow();
  });
});
