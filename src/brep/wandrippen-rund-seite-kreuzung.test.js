/** Wandrippen aus den Formeln (Stufe "occ"): Kreuzungen der Seitenrippen ohne Zylinder am ganzen Horn, auch über der Faltung. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: Kreuzungen der Seitenrippen ohne Zylinder", () => {
  itCases(["Rund: Seitenrippen stumpf, Kreuzung ohne Zylinder", "Seite: Kreuzung über der Faltung"]);
});
