/** Genähte Schale des Radialhorns (Stufe "occ"): Klothoide als Verrundung im Seitenriss, Höhenlinien hinter dem Fokus (Wand 25). Aufbau und Prüfung: schale-genaeht-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./schale-genaeht-helfer.js";

describe("Schale genäht", () => itCases(["Wand 25", "Verrundung Klothoide", "Verrundung Klothoide 10", "Verrundung Klothoide, Throat-Flansch"]));
