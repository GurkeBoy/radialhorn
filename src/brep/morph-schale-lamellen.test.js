/** Schale mit rundem Throat (Stufe "occ"): mit Lamellen ab dem Throat, auch mit Spitzen, Flansch, langem Übergang und gerundeten Kanten. Aufbau und Prüfung: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

const V = { vanesOn: true, vaneStart: 0, vaneCount: 3 };
describe("Schale mit rundem Throat und Lamellen", () => {
  itCases([
    ["3 Lamellen, Spitzen", { ...V, vaneTipStart: true, vaneTipEnd: true }],
    ["5 Lamellen, Throat-Flansch", { ...V, vaneCount: 5, flangeOn: true }],
    ["Übergang 200", { ...V, morphLength: 200 }],
    ["gerundete Kanten", { ...V, edgeOn: true, edgeR: 10 }],
  ]);
});
