/** Seitenrippen mit Deckelrippen (Stufe "occ"): Bau, STEP, Prüfung gegen die Formel. Eigene Datei, damit sie parallel läuft. Aufbau: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Seitenrippen mit Deckelrippen", () => itCases(["Seite: Zylinder ohne Bohrung, mit Deckelrippen", "Seite: Querrippen wie auf dem Deckel, eckig, mit Deckelrippen"]));
