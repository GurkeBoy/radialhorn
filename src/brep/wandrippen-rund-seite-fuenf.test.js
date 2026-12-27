/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat mit fünf Seitenlängsrippen, die äußeren auf der Rundung. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, fünf Seitenlängsrippen", () => {
  itCases(["Rund: fünf Seitenlängsrippen, eigene Querrippen"]);
});
