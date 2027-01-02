/** Schale mit rundem Throat und Verrundung im Seitenriss (Stufe "occ", bis 2027-01-02 über das Netz): Klothoide scharf und mit Anbauten, gerundete Längskanten mit Kreisbogen und Klothoide. Aufbau und Prüfung: morph-schale-helfer.js. */
import { describe, it, expect } from "vitest";
import { buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";
import { design, newKit, itCases } from "./morph-schale-helfer.js";

// der Deckel beginnt vor dem Fokus zu steigen (beim Standardentwurf mit Klothoide 60 nicht: weiter über das Netz)
const FLACH = { openingAngle: 110, L: 525, Lt: 73, hMouth: 221, curve: "hypex", wandstaerke: 15 };

describe("Schale mit rundem Throat, Verrundung im Seitenriss", () => {
  itCases([
    ["Klothoide, Wand 15", { ...FLACH, filletClothoidOn: true, filletClothoidLength: 70 }],
    ["Klothoide, runde Mundecken, Throat-Flansch", { ...FLACH, filletClothoidOn: true, filletClothoidLength: 70, mouthRoundOn: true, flangeOn: true }],
    ["Klothoide, Kantenradius 7", { ...FLACH, filletClothoidOn: true, filletClothoidLength: 70, edgeOn: true, edgeR: 7 }],
    ["Kreisbogen, Kantenradius 10", { filletOn: true, edgeOn: true, edgeR: 10 }],
    ["Kreisbogen, Kantenradius = Wand 10, runde Mundecken", { filletOn: true, wandstaerke: 10, edgeOn: true, edgeR: 10, mouthRoundOn: true }],
  ]);

  it("Gegenprobe: Kantenradius + 0,02 fällt an der Rundung auf", async () => {
    const d = design({ filletOn: true, edgeOn: true, edgeR: 10 }), kit = await newKit(), b = buildBody(kit, { ...d, edgeR: 10.02 });
    expect(formCheck(kit, d, b, false).over.some(x => x.startsWith("uebergangAussen"))).toBe(true);
  }, 1200000);
});
