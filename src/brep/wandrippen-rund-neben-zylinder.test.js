/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, neben der Rundung mit Zylindern und Ring. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, neben der Rundung mit Zylindern und Ring", () => {
  itCases(["Rund daneben: Zylinder", "Rund daneben: Ring, Seitenlängsrippe"]);
});
