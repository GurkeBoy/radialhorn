/**
 * Wandrippen am runden Throat mit dicker Wand (Stufe "occ"): der Außendeckel steigt schon hinter dem Fokus – Innenkante und Seitenrippe. Aufbau und Prüfung: wandrippen-helfer.js.
 */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen am runden Throat, dicke Wand: Innenkante und Seitenrippe", () => {
  itCases(["Rund: Innenkante", "Rund: dicke Wand, Seitenlängsrippe"]);
});
