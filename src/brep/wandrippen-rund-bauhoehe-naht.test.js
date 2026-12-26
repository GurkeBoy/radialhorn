/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, Rampe trifft die Bauhöhe am Deckelrand der Rundung. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, Rampe trifft die Bauhöhe am Deckelrand", () => {
  itCases(["Rund: Bauhöhe 55,2, Rampen", "Rund: gekippt, Bauhöhe 55,2, Rampen"]);
});
