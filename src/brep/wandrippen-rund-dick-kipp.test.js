/**
 * Wandrippen am runden Throat mit dicker Wand (Stufe "occ"): der Außendeckel steigt schon hinter dem Fokus – gekippt. Aufbau und Prüfung: wandrippen-helfer.js.
 */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen am runden Throat, dicke Wand: gekippt", () => {
  itCases(["Rund: dicke Wand, gekippt", "Rund: Innenkante, gekippt"]);
});
