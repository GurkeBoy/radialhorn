/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, Längsrippen und Zylinder an Deckel und Seite. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, Rippen mit Zylindern", () => {
  itCases(["Rund: durchgehend, Zylinder", "Rund: Seitenrippen stumpf, Zylinder"]);
});
