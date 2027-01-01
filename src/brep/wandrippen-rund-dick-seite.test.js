/**
 * Wandrippen am runden Throat mit dicker Wand (Stufe "occ"): Seitenrippen über die Innenkante der Außenwand. Aufbau und Prüfung: wandrippen-helfer.js.
 */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen am runden Throat, Seitenrippen über die Innenkante", () => {
  itCases(["Rund: Innenkante, Seitenrippen", "Rund: Innenkante, verbunden"]);
});
