/** Throat-Flansch aus den Formeln (Stufe "occ"): rechteckig mit Mundflansch. Aufbau und Prüfung: flansch-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./flansch-helfer.js";

describe("Throat-Flansch", () => itCases(["rechteckig, Mundflansch"]));
