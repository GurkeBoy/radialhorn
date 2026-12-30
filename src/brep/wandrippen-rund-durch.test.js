/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, Seitenrippen und durchgehende Rippen. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, Seitenrippen und durchgehende Rippen", () => {
  itCases(["Rund: Seitenrippen allein, bündig", "Rund: durchgehend"]);
});
