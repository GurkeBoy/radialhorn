/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, mit Bauhöhe. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, mit Bauhöhe", () => {
  itCases(["Rund: Bauhöhe 55", "Rund: Bauhöhe 120"]);
});
