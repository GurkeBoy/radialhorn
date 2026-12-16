/**
 * Oval und rechteckig aus den Formeln (Stufe "occ"): senkrechte Bohrungen durch Deckel und Boden gegen die Formel (hullBoreCheck), dazu die
 * Mutationsprobe. An der früheren rationalen Innenwand scheiterten solche Bohrungen in FreeCAD (entscheidungen.md, 2026-12-16).
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { createKit } from "./kern.js";
import { buildBody } from "./export.js";
import { hullBoreCheck } from "./pruefung.js";
import { wallOf } from "./huelle.js";
import { design, itBores } from "./quer-helfer.js";

describe("Bohrungen oval/rechteckig", () => {
  itBores(["oval, Mundebene", "rechteckig, Mundebene"]);

  // Wand 0,01 dicker gebaut, gegen den Entwurf geprüft: das Schnittstück wird um ≈ 2·0,01·Kreisfläche größer
  it("Mutationsprobe: Wand + 0,01 wird erkannt", async () => {
    const d = design({ hornShape: "oval", showWandstaerke: true }), kit = createKit(await initOC());
    const b = buildBody(kit, { ...d, wall: d.wall + 0.01 });
    const r = hullBoreCheck(kit, d, { ...b, w: wallOf(b.sec, d) }, false);
    expect(r.bohrungUeber).toBeGreaterThan(0);
  }, 900000);
});
