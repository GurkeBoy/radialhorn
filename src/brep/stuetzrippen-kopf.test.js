/** Stützrippen mit gerundetem Kopf (Stufe "occ"): Kanten mit Radius, vollrund, verjüngt; was geprüft wird, steht in stuetzrippen-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./stuetzrippen-helfer.js";

describe("Stützrippen mit gerundetem Kopf aus den Formeln", () => {
  itCases(["Radialhorn, Kopf 1", "rund, Kopf vollrund", "oval, Kopf 2, verjüngt", "rechteckig, Kopf vollrund, verjüngt", "Radialhorn, Länge 200, Kopf vollrund"]);
});
