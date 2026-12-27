/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, Zylinder auf dünner Wand, die äußeren auf der Rundung. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, Zylinder auf dünner Wand", () => {
  itCases(["Rund: fünf Seitenlängsrippen mit Zylindern, Wand 8"]);
});
