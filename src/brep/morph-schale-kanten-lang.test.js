/** Schale mit rundem Throat und gerundeten Längskanten, langer Übergang (Stufe "occ", kanten.js mit morphTurn). Aufbau: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

describe("runder Throat, Schale mit gerundeten Kanten, langer Übergang", () => {
  itCases([
    ["80 mm, Kantenradius 10, Wand 20", { morphLength: 80, edgeOn: true, edgeR: 10 }],
    ["200 mm, Kantenradius 10, Wand 20", { morphLength: 200, edgeOn: true, edgeR: 10 }],
    ["200 mm, Kantenradius = Wand 20", { morphLength: 200, edgeOn: true }],
  ]);
});
