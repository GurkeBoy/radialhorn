/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, Übergang bis zum Mund, Teilung. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, Übergang bis zum Mund, Teilung", () => {
  itCases(["Rund: Übergang bis zum Mund", "Rund: Teilung"]);
});
