/**
 * Wandrippen bei weiter Öffnung (Stufe "occ"): die mittlere Längsrippe reicht bis an den Mundbogen (radial-draufsicht.test.js). Aufbau und Prüfung:
 * wandrippen-helfer.js.
 */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen bei weiter Öffnung", () => {
  itCases(["gekippt, Öffnung 147°, nur oben"]);
});
