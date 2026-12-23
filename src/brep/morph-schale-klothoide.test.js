/** Schale mit rundem Throat (Stufe "occ"): lange Klothoiden im Eingang (bis 2026-12-23 über das Netz, morph.js: Deckel im Eingang eben). Aufbau und Prüfung: morph-schale-helfer.js. */
import { describe } from "vitest";
import { itCases } from "./morph-schale-helfer.js";

describe("Schale mit rundem Throat, lange Klothoide", () => {
  itCases([
    ["Klothoide 60", { clothoidOn: true, clothoidLength: 60 }],
    ["Klothoide 150, Lamellen", { clothoidOn: true, clothoidLength: 150, vanesOn: true, vaneStart: 0, vaneCount: 3 }],
    ["Klothoide 300, Throat-Flansch", { clothoidOn: true, clothoidLength: 300, flangeOn: true }],
  ]);
});
