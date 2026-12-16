/** Oval und rechteckig aus den Formeln, Luftvolumen (Stufe "occ"). Aufbau und Prüfung: quer-helfer.js. */
import { describe } from "vitest";
import { itAir } from "./quer-helfer.js";

describe("Luftvolumen", () => itAir(["oval", "rechteckig", "rechteckig, größter Eckradius"]));
