/** Senkrechte Rampen mit Stoß auf der gekrümmten Oberseite (Stufe "occ"): Bau, STEP, Prüfung gegen die Formel. Aufbau: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases, CASES } from "./wandrippen-helfer.js";

describe("Senkrechte Rampen mit Stoß zur Oberseite", () => itCases(Object.keys(CASES).filter(n => n.startsWith("Rampe (Stoß senkrecht):"))));
