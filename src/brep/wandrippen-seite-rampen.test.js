/** Seitenrippen mit Rampen (Stufe "occ"): Bau, STEP, Prüfung gegen die Formel. Eigene Datei, damit sie parallel läuft. Aufbau: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Seitenrippen mit Rampen", () => itCases(["Seite: Rampen gerade an allen freien Enden", "Seite: Rampen Ellipse mit Zylindern, Querrampen gekürzt", "Seite: Rampen Bogen kurz und lang, Längsrippe mitten"]));
