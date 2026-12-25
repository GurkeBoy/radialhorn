/** Lamellen aus den Formeln (Stufe "occ"): Klothoide (auch mit Spitzen), Throat-Flansch, Mund 30°, Ende vor dem Mund. Aufbau und Prüfung: lamellen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./lamellen-helfer.js";

describe("Lamellen", () => itCases(["Klothoide 150 (ohne Knick)", "Klothoide 150, Spitzen", "Throat-Flansch, 5 Lamellen", "Throat-Flansch, 5 Lamellen, Spitzen", "Mund 30°", "Ende bei z 300"]));
