/** Ring über die scharfe Kante nahe am Throat, auch neben Stützrippen (Stufe "occ"): Bau, STEP, Prüfung gegen die Formel. Eigene Datei, damit sie parallel läuft. Aufbau: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Ring über die Kante nahe am Throat", () => itCases(["Ring: ab z 30", "Ring: Throat-Flansch mit Stützrippen, ab z 30"]));
