/** Wandrippen aus den Formeln (Stufe "occ"): Querrippen nahe am Throat. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: Querrippen nahe am Throat", () => {
  itCases(["Nahe am Throat: senkrecht, Querrippen 30 bis 100", "Nahe am Throat: Bauhöhe 55", "Nahe am Throat: Bauhöhe bündig mit dem Mund"]);
});
