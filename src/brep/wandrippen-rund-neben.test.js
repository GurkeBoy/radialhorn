/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, neben der Rundung gekippt und mit Rampen. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, neben der Rundung gekippt und mit Rampen", () => {
  itCases(["Rund daneben: gekippte Längsrippen", "Rund daneben: Rampen"]);
});
