/** Schale mit rundem Throat und gerundeten Längskanten, Übergang bis zum Mund (Stufe "occ", kanten.js mit morphTurn). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

describe("runder Throat, Schale mit gerundeten Kanten, Übergang bis zum Mund", () => {
  itCases([
    ["450 mm, Kantenradius = Wand 20", { morphLength: 450, edgeOn: true }],
    ["bis zum Mund, Kantenradius 10, Wand 20", { morphLength: 1e5, edgeOn: true, edgeR: 10 }],
    ["bis zum Mund, Kantenradius = Wand 10", { morphLength: 1e5, wandstaerke: 10, edgeOn: true }],
  ]);
});
