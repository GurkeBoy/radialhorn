/** Wandrippen aus den Formeln (Stufe "occ"): Ring über die Kante, die Deckelrippe endet an Zylindern. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: Ring über die Kante mit Zylindern auf dem Deckel", () => {
  itCases(["Ring: Zylinder auf dem Deckel"]);
});
