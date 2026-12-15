/** Stützrippen am Throat-Flansch aus den Formeln (Stufe "occ"): rechteckig. Aufbau und Prüfung: stuetzrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./stuetzrippen-helfer.js";

describe("Stützrippen am Throat-Flansch", () => itCases(["rechteckig"]));
