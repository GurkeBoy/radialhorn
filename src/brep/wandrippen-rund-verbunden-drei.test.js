/** Wandrippen: senkrechte, über die Kante verbundene Querrippen an Seitenlängsrippen auf der Rundung (Stufe "occ", siehe wandrippen-helfer.js). */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: runder Throat, senkrecht verbunden an Längsrippen", () => itCases(["Rund: verbunden, drei Seitenlängsrippen, Wand 10"]));
