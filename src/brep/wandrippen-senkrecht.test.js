/** Wandrippen aus den Formeln (Stufe "occ"): senkrecht, beide Seiten und Zylinder mit Bauhöhe. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen", () => itCases(["senkrecht, Längs- und Querrippen, beide Seiten", "senkrecht, Zylinder, Bauhöhe 120, nur unten"]));
