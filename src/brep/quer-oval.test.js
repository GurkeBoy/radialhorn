/** Oval aus den Formeln, Schale: alle Mundabschlüsse, dicke Wand, Mundflansch (Stufe "occ"). Aufbau und Prüfung: quer-helfer.js. */
import { describe } from "vitest";
import { itShell } from "./quer-helfer.js";

describe("Schale", () => itShell(["oval, Mundebene", "oval, senkrecht zur Wand", "oval, Winkel 30°", "oval, Winkel 80°", "oval, Wand 60, senkrecht zur Wand", "oval, Mundflansch"]));
