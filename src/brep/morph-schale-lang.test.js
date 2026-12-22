/**
 * Schale mit rundem Throat, Übergang über den Eingang hinaus (Stufe "occ", morph.js): die äußere Rundung läuft über den Knick des Außendeckels
 * und den steigenden Deckel, bis zum Mund. Aufbau: morph-schale-helfer.js.
 */
import { describe, it, expect } from "vitest";
import { buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";
import { design, newKit, itCases } from "./morph-schale-helfer.js";

describe("runder Throat, Schale mit langem Übergang", () => {
  itCases([
    ["80 mm: Ende kurz hinter dem Knick des Außendeckels", { morphLength: 80 }],
    ["200 mm", { morphLength: 200 }],
    ["450 mm: Ende in der Begrenzung des Außendeckels", { morphLength: 450 }],
    ["bis zum Mund", { morphLength: 1e5 }],
    ["bis zum Mund, Übergangsbogen (Klothoide)", { morphLength: 1e5, clothoidOn: true }],
  ]);

  it("Gegenprobe: Übergang 200,5 statt 200 fällt innen und außen auf", async () => {
    const d = design({ morphLength: 200 }), kit = await newKit(), b = buildBody(kit, { ...d, morph: { ...d.morph, length: 200.5 } }), { over } = formCheck(kit, d, b, false);
    expect(over.some(x => x.startsWith("uebergangInnen"))).toBe(true);
    expect(over.some(x => x.startsWith("uebergangAussen"))).toBe(true);
  }, 1200000);
});
