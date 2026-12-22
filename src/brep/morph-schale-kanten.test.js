/** Schale mit rundem Throat und gerundeten Längskanten aus den Formeln, Übergang im Eingang (Stufe "occ", kanten.js mit morphTurn). Aufbau: morph-schale-helfer.js. */
import { describe, it, expect } from "vitest";
import { buildBody } from "./export.js";
import { formCheck } from "./pruefung.js";
import { design, newKit, itCases } from "./morph-schale-helfer.js";

describe("runder Throat, Schale mit gerundeten Kanten", () => {
  itCases([
    ["Kantenradius 10, Wand 20", { edgeOn: true, edgeR: 10 }],
    ["Kantenradius = Wand 20 (Voreinstellung)", { edgeOn: true }],
    ["Kantenradius = Wand 5", { wandstaerke: 5, edgeOn: true }],
    ["Übergang 65, Kantenradius = Wand", { morphLength: 65, edgeOn: true }],
  ]);

  it("Gegenprobe: Kantenradius + 0,02 fällt an der Rundung auf", async () => {
    const d = design({ edgeOn: true, edgeR: 10 }), kit = await newKit(), b = buildBody(kit, { ...d, edgeR: 10.02 });
    expect(formCheck(kit, d, b, false).over.some(x => x.startsWith("uebergangAussen"))).toBe(true);
  }, 1200000);
});
