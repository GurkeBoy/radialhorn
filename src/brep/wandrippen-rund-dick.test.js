/**
 * Wandrippen am runden Throat mit dicker Wand (Stufe "occ"): der Außendeckel steigt schon hinter dem Fokus – senkrecht. Aufbau und Prüfung: wandrippen-helfer.js.
 */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen am runden Throat, dicke Wand: senkrecht", () => {
  itCases(["Rund: dicke Wand", "Rund: dicke Wand, Rampen"]);
});
