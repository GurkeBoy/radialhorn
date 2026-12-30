/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, gekippt auf der Rundung. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, gekippt auf der Rundung", () => {
  itCases(["Rund: gekippt", "Rund: über einer Grenze der Wand, gekippt"]);
});
