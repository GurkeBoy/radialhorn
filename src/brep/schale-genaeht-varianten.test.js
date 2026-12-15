/** Genähte Schale des Radialhorns (Stufe "occ"): Verrundung im Seitenriss, Klothoide, Wand 20. Aufbau und Prüfung: schale-genaeht-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./schale-genaeht-helfer.js";

describe("Schale genäht", () => itCases(["Verrundung im Seitenriss", "Klothoide 150", "Wand 20"]));
