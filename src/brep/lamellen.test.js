/**
 * Lamellen aus den Formeln (Stufe "occ"): ab dem Throat, mit Spitzen, gestaffelt; Mutationsprobe, ohne Wand. Weitere Fälle:
 * lamellen-varianten.test.js. Aufbau und Prüfung: lamellen-helfer.js.
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { brepUncovered, buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";
import { design, itCases } from "./lamellen-helfer.js";

describe("Lamellen", () => {
  itCases(["ab dem Throat (Knick 7,2° am Beginn der geraden Wand)", "Beginn bei z 150, Spitzen", "ab dem Throat, Spitzen", "gestaffelt, 2 Stufen"]);

  // Mutationsprobe: Lamellen 0,02 dicker gebaut, gegen die richtigen geprüft (gemessen 2026-12-12: Dicke 1,0·10⁻²). Die Prüfung fand auch
  // den ersten Aufbau ohne Knick (Seitenlinien der Geraden am Ende der Kurve angesetzt): Dicke 6,0·10⁻³.
  it("Mutationsprobe: Dicke + 0,02 wird erkannt", async () => {
    const d = design({ vaneStart: 0, vaneCount: 3 }), kit = createKit(await initOC());
    const b = buildBody(kit, { ...d, vanes: { ...d.vanes, thickness: d.vanes.thickness + 0.02 } });
    expect(formCheck(kit, d, b, false).over.some(x => x.startsWith("dicke"))).toBe(true);
  }, 300000);

  it("ohne Wand (Luftvolumen) ohne Lamellen, wie die App", async () => {
    const d = design({ showWandstaerke: false, vaneStart: 0 });
    expect(d.wall).toBe(0);
    expect(brepUncovered(d)).toEqual([]);
  });
});
