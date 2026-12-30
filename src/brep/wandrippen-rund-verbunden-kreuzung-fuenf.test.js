/** Wandrippen: gekippte, über die Kante verbundene Querrippen an Seitenlängsrippen auf der Rundung (Stufe "occ", siehe wandrippen-helfer.js). */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, gekippt verbunden an Längsrippen", () => itCases(["Rund: gekippt verbunden, fünf Seitenlängsrippen, Wand 20"]));
