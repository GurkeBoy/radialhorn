/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, Rampen auf der Rundung. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, Rampen auf der Rundung", () => {
  itCases(["Rund: Rampen gerade", "Rund: Rampen Bogen kleiner als die Rippe"]);
});
