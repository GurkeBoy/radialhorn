/** Wandrippen aus den Formeln (Stufe "occ"): gekippt mit Verrundung im Seitenriss. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen", () => itCases(["gekippt, Verrundung im Seitenriss"]));
