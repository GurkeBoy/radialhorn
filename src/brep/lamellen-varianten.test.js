/** Lamellen aus den Formeln (Stufe "occ"): Klothoide, Throat-Flansch, Mund 30°, Ende vor dem Mund. Aufbau und Prüfung: lamellen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./lamellen-helfer.js";

describe("Lamellen", () => itCases(["Klothoide 150 (ohne Knick)", "Throat-Flansch, 5 Lamellen", "Mund 30°", "Ende bei z 300"]));
