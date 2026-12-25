/** Ring über die Kante, eckig und ohne Längsrippen (Stufe "occ"): Bau, STEP, Prüfung gegen die Formel. Eigene Datei, damit sie parallel läuft. Aufbau: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Ring über die Kante, eckig und ohne Längsrippen", () => itCases(["Ring: eckig, mit Längsrippen auf dem Deckel", "Ring: nur Querrippen"]));
