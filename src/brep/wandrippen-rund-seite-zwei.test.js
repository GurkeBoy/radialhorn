/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat mit zwei Seitenlängsrippen. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, zwei Seitenlängsrippen", () => {
  itCases(["Rund: zwei Seitenlängsrippen, eigene Querrippen", "Rund: zwei Seitenlängsrippen, Zylinder und Rampen"]);
});
