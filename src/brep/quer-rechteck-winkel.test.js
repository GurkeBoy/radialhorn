/** Rechteckig aus den Formeln, Schale: Mund unter 30° (Stufe "occ"). Aufbau und Prüfung: quer-helfer.js. */
import { describe } from "vitest";
import { itShell } from "./quer-helfer.js";

describe("Schale", () => itShell(["rechteckig, Winkel 30°"]));
