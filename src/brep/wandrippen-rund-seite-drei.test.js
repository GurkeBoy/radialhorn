/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat mit drei Seitenlängsrippen, die äußeren auf der Rundung. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, drei Seitenlängsrippen", () => {
  itCases(["Rund: drei Seitenlängsrippen, eigene Querrippen"]);
});
