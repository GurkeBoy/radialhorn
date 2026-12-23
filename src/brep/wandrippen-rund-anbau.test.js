/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat mit Flansch, Stützrippen, Lamellen. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat mit Flansch, Stützrippen, Lamellen", () => {
  itCases(["Rund: Throat-Flansch, Stützrippen", "Rund: Lamellen"]);
});
