/** Wandrippen aus den Formeln (Stufe "occ"): gekippt mit Zylindern und Bauhöhe. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen", () => itCases(["gekippt, Zylinder, Bauhöhe 120"]));
