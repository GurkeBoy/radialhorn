/** Rampen der Wandrippen auf Deckel und Boden (Stufe "occ", wandrippen-rampen.js): Bau, STEP, Prüfung gegen die Formel. Aufbau: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases, CASES } from "./wandrippen-helfer.js";

describe("Rampen auf Deckel und Boden", () => {
  itCases(Object.keys(CASES).filter(n => n.startsWith("Rampe:")));
});
