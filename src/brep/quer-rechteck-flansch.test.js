/** Rechteckig aus den Formeln, Schale: Mundflansch (Stufe "occ"). Aufbau und Prüfung: quer-helfer.js. */
import { describe } from "vitest";
import { itShell } from "./quer-helfer.js";

describe("Schale", () => itShell(["rechteckig, Mundflansch"]));
