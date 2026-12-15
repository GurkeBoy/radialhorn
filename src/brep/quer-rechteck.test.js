/** Rechteckig aus den Formeln, Schale: Mundebene und senkrecht zur Wand (Stufe "occ"). Aufbau und Prüfung: quer-helfer.js. */
import { describe } from "vitest";
import { itShell } from "./quer-helfer.js";

describe("Schale", () => itShell(["rechteckig, Mundebene", "rechteckig, senkrecht zur Wand"]));
