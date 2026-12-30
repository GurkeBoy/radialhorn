/**
 * Rampen der Wandrippen bis in den Zylinder und über eine Kreuzung mit Stoß zur Oberseite (Stufe "occ", wandrippen-rampen.js): Bau, STEP,
 * Prüfung gegen die Formel. Eigene Datei neben wandrippen-rampen.test.js, damit beide parallel laufen. Aufbau: wandrippen-helfer.js.
 */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Rampen bis in den Zylinder, über Kreuzungen", () => {
  itCases(["Rampe (Zylinder): senkrecht gerade"]);
});
