/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, über einer Grenze der Wand; Seitenrippen. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, über einer Grenze der Wand; Seitenrippen", () => {
  itCases(["Rund: über einer Grenze der Wand", "Rund: Seitenrippen stumpf"]);
});
