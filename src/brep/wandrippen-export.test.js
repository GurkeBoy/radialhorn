/**
 * Weg des Exports mit Wandrippen (Stufe "occ"): brepStep wie im Worker, ein Horn. Die übrigen Wandrippen-Tests rufen Bau und Prüfung einzeln auf;
 * ein Fehler dazwischen ließe die App ohne roten Test das Netz nehmen (2026-12-31: auf checkStep wurde nicht gewartet).
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { brepStep } from "./export.js";
import { design } from "./wandrippen-helfer.js";

describe("Export mit Wandrippen", () => {
  it("brepStep baut und prüft in eigenen Instanzen und liefert die Datei", async () => {
    const phases = [];
    let instances = 0;
    const r = await brepStep(() => { instances++; return initOC(); }, design({ wallRibCrossOn: false }), "t.step", p => phases.push(p.phase));
    expect(r.step.startsWith("ISO-10303-21;")).toBe(true);
    expect(r.volume).toBeGreaterThan(0);
    expect(phases).toEqual(["brep", "check"]);
    expect(instances).toBe(3);   // Bau, Schale, Wandrippen (keine Rippenenden auf einer Rundung)
  }, 3600000);
});
