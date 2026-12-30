/** Gekippte Rampen mit Stoß zur Oberseite, Ellipse (Stufe "occ", wandrippen-rampen.js): Bau, STEP, Prüfung gegen die Formel. Eigene Datei, damit sie parallel läuft. Aufbau: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases, CASES } from "./wandrippen-helfer.js";

describe("Gekippte Rampen mit Stoß zur Oberseite, Ellipse", () => {
  itCases(Object.keys(CASES).filter(n => n.startsWith("Rampe (Stoß Ellipse):")));
});
