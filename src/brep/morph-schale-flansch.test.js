/**
 * Throat-Flansch mit runder Öffnung (Stufe "occ"): Schale mit rundem Throat (morph.js, kanten.js) und Platte (flansch.js, Öffnung aus der Luft
 * mit dem verlängerten Kreis). Mit Stützrippen: morph-schale-rippen.test.js. Aufbau: morph-schale-helfer.js.
 */
import { describe, it, expect } from "vitest";
import { buildBody } from "./export.js";
import { withThroatFlange } from "./flansch.js";
import { formCheck } from "./pruefung.js";
import { design, newKit, itCases } from "./morph-schale-helfer.js";

const F = { flangeOn: true };

describe("runder Throat mit Throat-Flansch", () => {
  itCases([
    ["Standard", F],
    ["kurzer Übergang 20, Randrundung 4", { ...F, morphLength: 20, roundOn: true, roundR: 4 }],
    ["Wand 10, vier Bohrungen", { ...F, wandstaerke: 10, flangeD: 120, holeCircle: 101.6, holeD: 6.6 }],
    ["Klothoide, Übergang 200", { ...F, clothoidOn: true, morphLength: 200 }],
    ["Kantenradius 10", { ...F, edgeOn: true, edgeR: 10 }],
    ["bis zum Mund, Kantenradius = Wand", { ...F, morphLength: 1e5, edgeOn: true }],
  ]);

  // nur die Öffnung der Platte ist falsch (Luft eines längeren Übergangs), die Schale darüber richtig
  it("Gegenprobe: Öffnung der Platte aus Übergang + 0,5 mm fällt auf", async () => {
    const d = design(F), kit = await newKit(), shell = buildBody(kit, { ...d, flange: null });
    const air = buildBody(kit, { ...d, flange: null, morph: { ...d.morph, length: d.morph.length + 0.5 } }).air();
    const { over } = formCheck(kit, d, { ...shell, body: withThroatFlange(kit, shell.body, air, d.flange) }, false);
    expect(over.some(x => x.startsWith("uebergangInnen"))).toBe(true);
  }, 1200000);
});
