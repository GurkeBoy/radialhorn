/** Rampen über eine Kreuzung (Stufe "occ"): Bau, STEP, Prüfung gegen die Formel. Eigene Datei, damit sie parallel läuft. Aufbau: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Rampen über eine Kreuzung", () => itCases(["Rampe (Zylinder): senkrecht Ellipse über die Kreuzung, Verrundung"]));
