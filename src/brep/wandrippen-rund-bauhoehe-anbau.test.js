/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, Bauhöhe mit Rampen und Seitenrippen. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, Bauhöhe mit Rampen und Seitenrippen", () => {
  itCases(["Rund: Bauhöhe 55, Rampen", "Rund: Bauhöhe 55, Seitenrippen"]);
});
