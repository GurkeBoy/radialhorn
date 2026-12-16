/** Wandrippen aus den Formeln (Stufe "occ"): gekippt nur oben und mit Throat-Flansch. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen", () => itCases(["gekippt, nur oben", "gekippt, Throat-Flansch mit Stützrippen"]));
