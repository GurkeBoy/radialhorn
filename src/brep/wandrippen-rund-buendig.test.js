/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, bündige Rampen. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, bündige Rampen", () => {
  itCases(["Rund: Rampen Ellipse bündig", "Rund: gekippt, Rampen Bogen bündig"]);
});
