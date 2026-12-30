/** Ring über die scharfe Kante mit Bauhöhe (Stufe "occ"): Bau, STEP, Prüfung gegen die Formel. Eigene Datei, damit sie parallel läuft. Aufbau: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Ring über die Kante mit Bauhöhe", () => itCases(["Ring: Bauhöhe 60", "Ring: Bauhöhe 70"]));
