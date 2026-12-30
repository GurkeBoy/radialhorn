/** Wandrippen aus den Formeln (Stufe "occ"): Zylinder senkrecht zur Wand, mit Bauhöhe. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen", () => itCases(["Zylinder senkrecht zur Wand: Bauhöhe 97, beide Seiten"]));
