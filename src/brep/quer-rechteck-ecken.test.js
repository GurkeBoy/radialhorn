/** Rechteckig aus den Formeln, Schale: Eckradius 0 am Mund und größter Eckradius (Stufe "occ"). Aufbau und Prüfung: quer-helfer.js. */
import { describe } from "vitest";
import { itShell } from "./quer-helfer.js";

describe("Schale", () => itShell(["rechteckig, Eckradius 0 am Mund", "rechteckig, größter Eckradius"]));
