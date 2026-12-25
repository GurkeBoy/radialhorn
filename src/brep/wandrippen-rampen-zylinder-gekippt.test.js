/** Rampen bis in den Zylinder, gekippt (Stufe "occ"): Bau, STEP, Prüfung gegen die Formel. Eigene Datei, damit sie parallel läuft. Aufbau: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Rampen bis in den Zylinder, gekippt", () => itCases(["Rampe (Zylinder): gekippt Ellipse"]));
