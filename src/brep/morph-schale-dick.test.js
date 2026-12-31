/**
 * Schale mit rundem Throat und dicker Wand (Stufe "occ", morph.js): der Außendeckel steigt schon hinter dem Fokus, die Außenwand hat eine Innenkante
 * (wallFold). Die Form der Außenwand gegen das Netz: morph-aussenwand.test.js. Aufbau und Prüfung: morph-schale-helfer.js.
 */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

describe("runder Throat, dicke Schale", () => {
  itCases([
    ["Wand 25 (Außendeckel steigt hinter dem Fokus)", { wandstaerke: 25 }],
    ["Wand 25, Throat-Flansch", { wandstaerke: 25, flangeOn: true }],
    ["Wand 30, Verrundung im Seitenriss (Innenkante)", { wandstaerke: 30, filletOn: true }],
    ["Wand 25, gerundete Längskanten", { wandstaerke: 25, edgeOn: true }],
  ]);
});
