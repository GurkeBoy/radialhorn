/**
 * Schale mit rundem Throat aus den Formeln (Stufe "occ", morph.js): scharfe Außenkanten, Übergang im Eingang, nicht abgedeckte
 * Entwürfe, Gegenproben. Lange Übergänge: morph-schale-lang.test.js; gerundete Kanten: morph-schale-kanten*.test.js. Aufbau und Prüfung: morph-schale-helfer.js.
 */
import { describe, it, expect } from "vitest";
import { brepUncovered, buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";
import { design, newKit, itCases } from "./morph-schale-helfer.js";

describe("runder Throat, Schale", () => {
  itCases([
    ["Standard", {}],
    ["Wand 10", { wandstaerke: 10 }],
    ["Übergangsbogen (Klothoide) im Eingang", { clothoidOn: true }],
    ["kurzer Übergang 20 mm", { morphLength: 20 }],
    ["lange Traktrix", { Lt: 250 }],
  ]);

  it("nicht abgedeckt: Flansch, Wandrippen, Lamellen, Verrundung im Seitenriss, ohne Traktrix", () => {
    for (const p of [{ flangeOn: true }, { wallRibsOn: true }, { vanesOn: true }, { filletOn: true }, { Lt: 0 }])
      expect(brepUncovered(design(p)), JSON.stringify(p)).toContain("morph");
  });

  it("Gegenprobe: Übergang + 0,1 mm fällt innen und außen auf, der scharfe Körper trifft die Rundung nicht", async () => {
    const d = design({}), kit = await newKit();
    const longer = buildBody(kit, { ...d, morph: { ...d.morph, length: d.morph.length + 0.1 } }), { over } = formCheck(kit, d, longer, false);
    expect(over.some(x => x.startsWith("uebergangInnen"))).toBe(true);
    expect(over.some(x => x.startsWith("uebergangAussen"))).toBe(true);
    const sharp = buildBody(kit, { ...d, morph: null });
    let found;
    try { found = formCheck(kit, d, sharp, false).over.length > 0; } catch { found = true; }   // ein Strahl ohne Treffer wirft
    expect(found).toBe(true);
  }, 1200000);
});
