/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, Rampe endet 0,2 mm hinter dem Deckelrand der Rundung. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, Rampe endet dicht am Deckelrand der Rundung", () => {
  itCases(["Rund: Rampe endet hinter dem Deckelrand"]);
});
