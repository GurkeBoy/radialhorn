/**
 * Schneller Formeltest (ohne OpenCascade) für gefaltete Außenkurven in kanten.js (makeOuterAt):
 * Prüft alle 8 gefalteten Entwürfe aus der 500er-Stichprobe (Kreisbogen- und Klothoiden-Verrundung mit R_min < Wandstärke t)
 * über das gesamte Faltfenster [wValley − 3, wPeak + 3] gegen die unabhängige Hüllkurve envelope(sideProfile, t).
 */
import { describe, it, expect } from "vitest";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { DESIGN_DEFAULTS } from "../project.js";
import { hasTraktrix } from "../horn-math.js";
import { innerSide } from "../edge-limit.js";
import { sideProfile } from "./radial.js";
import { kehleOf, makeOuterAt } from "./kanten.js";
import { envelope } from "./pruefung.js";

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("kanten.js: Faltung der Außenkurve (makeOuterAt gegen envelope)", () => {
  it("alle 8 gefalteten Entwürfe stimmen über das Faltfenster mit der Hüllkurve überein", () => {
    const rGen = rng(20270101);
    const pick = arr => arr[Math.floor(rGen() * arr.length)];
    const unif = (lo, hi) => lo + rGen() * (hi - lo);
    const eng = createGeometryEngine();
    let foldedCount = 0;

    for (let i = 0; i < 500; i++) {
      const filletMode = pick(["off", "off", "arc", "clothoid"]);
      const wall = Math.round(unif(6, 40));
      const edgeR = Math.max(1, Math.round(unif(Math.max(1, wall * 0.4), wall)));
      const dRaw = {
        ...DESIGN_DEFAULTS,
        hornShape: "radial", crossShape: "rect", showWandstaerke: true, wandstaerke: wall,
        edgeOn: true, edgeR,
        openingAngle: Math.round(unif(65, 150)),
        L: Math.round(unif(250, 750)),
        Lt: Math.round(unif(20, 180)),
        hMouth: Math.round(unif(90, 340)),
        curve: pick(["exponential", "hypex", "conical"]),
        showRaumecke: rGen() < 0.5,
        filletOn: filletMode === "arc", filletR: Math.round(unif(20, 220)),
        filletClothoidOn: filletMode === "clothoid", filletClothoidLength: Math.round(unif(20, 160)),
        flareMode: rGen() < 0.3 ? "z" : "tractrix", flareZ: Math.round(unif(40, 200)),
      };
      const v = eng(dRaw).values;
      if (!v.s || !hasTraktrix(v.s)) continue;
      const d = exportDesign(dRaw, v);
      let kx;
      try { kx = kehleOf(d); } catch { continue; }
      const prof = sideProfile(d), side = innerSide(d.s, prof, d.fillet);
      const { outerAt, fold } = makeOuterAt(d, side, kx);
      if (!fold) continue;
      foldedCount++;

      const N = 20000, t = d.wall;
      const pts = Array.from({ length: N + 1 }, (_, k) => {
        const z = -2 * t + (d.s.zApex + 2 * t) * k / N;
        return [prof(z), z];
      });
      const env = envelope(pts, t);
      let maxErr = 0;
      for (let k = 0; k <= 40; k++) {
        const w = (fold.wValley - 3) + ((fold.wPeak + 3) - (fold.wValley - 3)) * k / 40;
        maxErr = Math.max(maxErr, Math.abs(outerAt(w).h - env(w)));
      }
      expect(maxErr, `Entwurf #${i} (${filletMode}, wall=${wall})`).toBeLessThan(1e-4);
    }
    expect(foldedCount).toBe(8);
  });
});
