/** Ring über die Kante mit Zylindern (Stufe "occ"): Bau, STEP, Prüfung gegen die Formel. Eigene Datei, damit sie parallel läuft. Aufbau: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Ring über die Kante mit Zylindern", () => itCases(["Ring: mit Zylindern, drei Seitenlängsrippen"]));
