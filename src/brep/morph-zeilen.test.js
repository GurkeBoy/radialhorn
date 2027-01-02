/**
 * Zeilen des runden Throats mit Verrundung im Seitenriss (morph.js, rowBlend), ohne OpenCascade: Krümmung am Throat 0, am Wandpunkt q (Beginn
 * der Deckelsteigung) ohne Sprung in Wert und Ableitung, dahinter Höhenlinien des Deckels.
 */
import { describe, it, expect } from "vitest";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { brepInput } from "./export.js";
import { morphPlan, rowPoint } from "./morph.js";

const engine = createGeometryEngine();
const plan = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: false, morphOn: true, ...p }, d = brepInput(exportDesign(q, engine(q).values)); return { d, p: morphPlan(d) }; };

describe("runder Throat: Zeilen im Eingang", () => {
  it.each([["ohne Verrundung", {}], ["mit Verrundung", { filletOn: true }], ["kleiner Throat, mit Verrundung", { throatDiam: 25.4, filletOn: true }], ["Übergangsbogen, mit Verrundung", { clothoidOn: true, filletOn: true }], ["Klothoiden-Verrundung", { filletClothoidOn: true }],
    ["Klothoiden-Verrundung, kleiner Throat, Übergangsbogen", { throatDiam: 25.4, filletClothoidOn: true, arcOn: true }]])("%s", (_, o) => {
    const { d, p } = plan(o), zF = p.zF, w = P => zF + Math.hypot(P[0], P[1] - zF);
    // q unabhängig vom Plan: erste Stelle der Wand, deren Höhenkoordinate den Beginn der Steigung erreicht (Halbierung über alle Stücke)
    const at = tau => { const k = Math.min(p.pieces.length - 1, Math.floor(tau)); return [k, tau - k]; }, zq = d.fillet ? d.fillet.zT1 : w(p.pieces[p.kStraight].P(0));
    let lo = 0, hi = p.kStraight + 0.5;
    while (p.pieces[at(lo)[0]].P(at(lo)[1])[1] <= zF) lo += 0.01;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2, [k, u] = at(m); if (w(p.pieces[k].P(u)) < zq) lo = m; else hi = m; }
    const kappa = tau => p.kappaOf(...at(tau)), s = tau => { const [k, u] = at(tau); return p.pieces[k].sOf(u); }, h = 1e-4;
    if (d.fillet) expect(lo).toBeLessThan(p.kStraight - 0.01);   // sonst prüfte der Fall nichts Neues
    expect(kappa(0)).toBe(0);
    expect(Math.abs(kappa(lo - 1e-9) - kappa(hi + 1e-9))).toBeLessThan(1e-9);
    const left = (kappa(lo) - kappa(lo - h)) / (s(lo) - s(lo - h)), right = (kappa(hi + h) - kappa(hi)) / (s(hi + h) - s(hi));
    expect(Math.abs(left / right - 1)).toBeLessThan(0.01);
    // dahinter: Mitte und Viertel der Zeile gleich weit vom Fokus wie die Wand
    for (const tau of [hi + 0.02, (hi + p.kStraight) / 2 + 0.02, p.kStraight + 0.3]) {
      const [k, u] = at(tau), rw = p.gk({ k, u0: 0, u1: 1 }, u);
      for (const f of [0.25, 0.5, 1]) expect(Math.abs(w(rowPoint(rw.P, rw.kappa, f * rw.lAx)) - w(rw.P))).toBeLessThan(1e-9);
    }
  });

  it.each([["mit rundem Throat", {}], ["nur Mundecken", { morphOn: false }], ["großer Radius", { mouthRoundR: 60, hMouth: 140 }]])("Eckradius geht über die Mundkante ohne Sprung in Steigung und Krümmung weiter, %s", (_, o) => {
    const { p } = plan({ mouthRoundOn: true, mouthRoundR: 33, ...o }), r = x => p.rAt(p.kStraight, 1 + x / p.len), h = 0.05;
    const inside = [(3 * r(0) - 4 * r(-h) + r(-2 * h)) / (2 * h), (2 * r(0) - 5 * r(-h) + 4 * r(-2 * h) - r(-3 * h)) / h ** 2], past = [(r(h) - r(0)) / h, (r(2 * h) - 2 * r(h) + r(0)) / h ** 2];
    expect(Math.abs(past[0] - h * past[1] / 2 - inside[0])).toBeLessThan(1e-5);
    expect(Math.abs(past[1] - inside[1])).toBeLessThan(1e-5);
  });

  it("Klothoiden-Verrundung: Abschnittsgrenze in ihrer Mitte (dort springt die Ableitung der Krümmung)", () => {
    const { d, p } = plan({ filletClothoidOn: true }), w = P => p.zF + Math.hypot(P[0], P[1] - p.zF), F = d.fillet;
    // Mitte unabhängig vom Plan: halbe Bogenlänge der Tabelle der App
    const n = F.zs.length - 1, mid = F.zs[n / 2], at = p.sections.map(sc => w(p.pieces[sc.k].P(sc.u1)));
    for (const z of [F.zT1, mid, F.zT2]) expect(Math.min(...at.map(x => Math.abs(x - z)))).toBeLessThan(1e-3);
  });
});
