/** Genähte Schale des Radialhorns (Stufe "occ"): Verrundung im Seitenriss, Klothoide, Wand 10, Throat-Flansch. Aufbau und Prüfung: schale-genaeht-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./schale-genaeht-helfer.js";

describe("Schale genäht", () => itCases(["Verrundung im Seitenriss", "Klothoide 150", "Wand 10", "Throat-Flansch, Randrundung 4", "Throat-Flansch mit Stützrippen"]));
