/** Wandrippen aus den Formeln (Stufe "occ"): runder Throat, über die Seiten verbundene Rippen, andere Umrisse. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, über die Seiten verbundene Rippen, andere Umrisse", () => {
  itCases(["Rund: verbunden, nur oben, Eckradius 0", "Rund: verbunden, Höhe 8, Bauhöhe 51"]);
});
