/** Wandrippen aus den Formeln (Stufe "occ"): gekippter Ring über die scharfe Kante. Aufbau und Prüfung: wandrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./wandrippen-helfer.js";

describe("Wandrippen: gekippter Ring über die scharfe Kante", () => {
  itCases(["Ring: gekippt", "Ring: gekippt, nur oben, Eckradius 0"]);
});
