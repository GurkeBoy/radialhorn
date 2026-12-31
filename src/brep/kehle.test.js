/**
 * Außenwand am runden Throat, nur die Formel (kehle.js, morph.js, schalennaht.js; ohne OpenCascade): Kehle am Beginn des steigenden Deckels
 * ausgerundet, kein Knick an den Stellen, an denen die Wand nicht geteilt wird, Ende der gemeinsamen Fläche abseits der Rippen.
 */
import { describe, it, expect } from "vitest";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { FILL_MAX } from "../edge-limit.js";
import { makeProfile } from "../horn-math.js";
import { brepInput } from "./export.js";
import { outerCrease } from "./kehle.js";
import { shellPlan } from "./morph.js";
import { deckStart, joinEnd } from "./schalennaht.js";
import { deckGeometry } from "./wandrippen.js";
import { endFoot, roundEnds } from "./wandrippen-rundung.js";
import { flankGeometry } from "./seitenrippen.js";

const engine = createGeometryEngine();
const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, morphOn: true, morphLength: 200, ...p }; return brepInput(exportDesign(q, engine(q).values)); };
const sub = (a, b) => a.map((v, i) => v - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Winkel [Grad] zwischen den Flächennormalen dicht vor und hinter der Stelle τ auf der Zeile v der Rundung. */
const kinkAt = (mo, tau, v) => {
  const at = (x, y) => { const k = Math.min(1, Math.floor(x)); return mo.at(k, x - k, y); }, h = 1e-5, P = at(tau, v), dv = sub(at(tau, v + 1e-4), at(tau, v - 1e-4));
  const [a, b] = [sub(P, at(tau - h, v)), sub(at(tau + h, v), P)].map(D => { const n = cross(dv, D), l = Math.hypot(...n); return n.map(x => x / l); });
  return Math.asin(Math.min(1, Math.hypot(...cross(a, b)))) * 180 / Math.PI;
};
const tauOf = (sp, w) => { let lo = sp.tauN, hi = sp.K; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (sp.wOut(sp.offAt(m)) < w) lo = m; else hi = m; } return (lo + hi) / 2; };

describe("Kehle außen am runden Throat", () => {
  for (const wall of [5, 20]) it(`Wand ${wall}: füllt die Ecke höchstens FILL_MAX dick, trägt nirgends ab, ohne Knick und ohne Sprung der Krümmung`, () => {
    const d = design({ wandstaerke: wall }), kx = outerCrease(d), sp = shellPlan(d), hp = makeProfile(d.s, d.rt, d.hMouth, d.curve, d.hypexT), t = d.wall, step = 0.01;
    // unabhängig: Außenprofil ohne Ausrundung als Hüllkurve der Kreise t um das Innenprofil (Raster)
    const from = kx.wq - 5, n = Math.round((kx.wb - kx.wq + 10) / step), k = Math.ceil(t / step), zs = Array.from({ length: n + 1 + 2 * k }, (_, i) => hp(from + (i - k) * step));
    const hull = Array.from({ length: n + 1 }, (_, i) => { let m = -Infinity; for (let j = -k; j <= k; j++) m = Math.max(m, zs[i + k + j] + Math.sqrt(Math.max(0, t * t - (j * step) ** 2))); return m; });
    let most = 0;
    hull.forEach((h, i) => {
      const w = from + i * step, m = (sp.hOut(w + 1e-4) - sp.hOut(w - 1e-4)) / 2e-4, dh = sp.hOut(w) - h;
      expect(dh).toBeGreaterThan(-1e-5);
      if (w < kx.wq || w > kx.wb) expect(dh).toBeLessThan(1e-4);
      most = Math.max(most, dh / Math.hypot(1, m));
    });
    if (wall < 20) expect(most).toBeGreaterThan(0.98 * FILL_MAX);   // dicke Wand: kürzer, der Übergang beginnt erst, wo die Außenwand am Fokus vorbei ist
    else expect(most).toBeGreaterThan(0.5 * FILL_MAX);
    expect(most).toBeLessThan(1.02 * FILL_MAX);
    // Höhe, Steigung und Krümmung zu beiden Seiten der Enden (einseitige Differenzen, Schritt 0,02)
    const e = 0.02, side = (w, sg) => { const [a, b, c, g] = [0, 1, 2, 3].map(j => sp.hOut(w + sg * (j * e + 1e-9))); return [a, sg * (-11 * a + 18 * b - 9 * c + 2 * g) / (6 * e), (2 * a - 5 * b + 4 * c - g) / (e * e)]; };
    for (const w of [kx.wq, kx.wb]) { const L = side(w, -1), R = side(w, 1); [1e-8, 1e-5, 2e-4].forEach((lim, j) => expect(Math.abs(L[j] - R[j]), `Ende ${w.toFixed(1)}, Ableitung ${j}`).toBeLessThan(lim)); }
    expect(kx.R).toBeGreaterThan(40);   // weit genug für gekippte Rippen (Regressionsgrenze)
  });

  // Rippe und gleich hoher Zylinder: begänne die Ausrundung schon an ihm, bliebe eine Stufe von 0,01 mm (2026-12-29)
  for (const [wall, to, sharp] of [[5, 100, true], [20, 100, true], [20, 80, false], [20, 125, false]]) it(`Wand ${wall}, Zylinder bei z ${to}: Ecke ${sharp ? "bleibt scharf, der Deckel ist bis zu ihr eben" : "ausgerundet"}`, () => {
    const p = { wandstaerke: wall, wallRibsOn: true, wallRibLongOn: true, wallRibCrossOn: true, wallRibCrossBossOn: true, wallRibCrossFrom: 30, wallRibCrossTo: to }, d = design(p), sp = shellPlan(d), free = outerCrease({ ...d, bossExits: null }), corner = (free.wq + free.wb) / 2;
    expect(outerCrease(d) === null).toBe(sharp);
    // Stellen auf dem Umriss der Zylinder, die in einer Rippe liegen (Abstand zu ihrem Weg), unabhängig von bossExits
    const exits = d.wallRibs.bosses.flatMap(b => Array.from({ length: 720 }, (_, i) => [b.center[0] + b.d / 2 * Math.cos(i * Math.PI / 360), b.center[1] + b.d / 2 * Math.sin(i * Math.PI / 360)])).filter(q => d.wallRibs.ribs.some(r => r.path.slice(1).some((e, j) => {
      const a = r.path[j], D = [e[0] - a[0], e[1] - a[1]], t = Math.min(1, Math.max(0, ((q[0] - a[0]) * D[0] + (q[1] - a[1]) * D[1]) / (D[0] ** 2 + D[1] ** 2)));
      return Math.hypot(q[0] - a[0] - t * D[0], q[1] - a[1] - t * D[1]) < d.wallRibs.thickness / 2;
    }))).map(q => sp.zF + Math.hypot(q[0], q[1] - sp.zF)).filter(w => w < corner - 0.01);
    expect(exits.length).toBeGreaterThan(0);
    for (const w of exits) expect(sp.hOut(w)).toBeCloseTo(free.P, 9);
    expect(sp.outer.round.secs.some(sc => sc.joined)).toBe(!sharp);
  });

  it("nur wo es einen Knick gibt und keine andere Ausrundung zuständig ist", () => {
    const d = design({ wandstaerke: 10 });
    expect(outerCrease(d)).not.toBeNull();
    expect(outerCrease(design({ wandstaerke: 10, morphOn: false }))).toBeNull();
    expect(outerCrease(design({ wandstaerke: 10, filletOn: true }))).toBeNull();
    expect(outerCrease({ ...d, edgeR: 3 })).toBeNull();
    expect(outerCrease({ ...d, wall: 0 })).toBeNull();
  });
});

describe("Außenwand ohne Knick", () => {
  // Grenze 0,02°: Differenzenquotient über 2 · 10⁻⁵ in τ auf Bögen (Regressionsgrenze)
  for (const wall of [5, 10, 20]) it(`Wand ${wall}: Enden der Kehle und Ende der Traktrix auf der Rundung`, () => {
    const d = design({ wandstaerke: wall }), sp = shellPlan(d), kx = outerCrease(d), old = shellPlan(d, { even: false });
    for (const v of [0.2, 0.5, 0.8, 0.95]) for (const [name, tau] of [["Beginn", tauOf(sp, kx.wq)], ["Ende", tauOf(sp, kx.wb)], ["Traktrix", sp.K - 1]]) expect(kinkAt(sp.mo, tau, v), `${name}, v ${v}`).toBeLessThan(0.02);
    // Gegenprobe: Radius bei gleicher Stelle τ der Innenwand (bis 2026-12-28)
    expect(Math.max(...[0.2, 0.5, 0.8].map(v => kinkAt(old.mo, sp.K - 1, v)))).toBeGreaterThan(1);
  });
});

/** Querrippen von z an über die Kante verbunden, count Seitenlängsrippen, runder Throat. */
const ribs = (wandstaerke, count, z, p) => design({ wandstaerke, wallRibsOn: true, wallRibLongOn: false, wallRibCrossOn: true, wallRibConnectOn: true, wallRibCrossFrom: z, wallRibCrossTo: z + 70, wallRibFlankLongOn: true, wallRibFlankLongCount: count, ...p });

describe("Beginn der steigenden Deckelfläche", () => {
  for (const [wall, z] of [[5, 30], [10, 30], [10, 42], [20, 34]]) it(`Wand ${wall}, Querrippen ab z ${z}: auf dem ebenen Stück, nicht unter einer Querrippe`, () => {
    const d = ribs(wall, 3, z), w0 = deckStart(d).w, sp = shellPlan(d, { deckStart: deckStart(d), joinEnd: joinEnd(d) }), whole = shellPlan(d), kx = sp.crease, G = deckGeometry(d);
    expect(w0).toBeLessThan(kx.wq - 1);
    // Rand der Fläche: erste Zeile des Deckelstreifens, ein Bogen um den Fokus auf der Höhe des ebenen Deckels
    const { secs, Fs } = sp.outer.round, i = secs.findIndex(sc => sc.part === "steigend"), row = Array.from({ length: 201 }, (_, k) => Fs[2][i](0, k / 200));
    for (const p of row) { expect(p[1]).toBeCloseTo(kx.P, 9); expect(Math.hypot(p[0], p[2] - sp.zF)).toBeCloseTo(row[0][2] - sp.zF, 9); }
    for (const rib of d.wallRibs.ribs.filter(r => r.kind === "cross")) {
      const c = G.curveOf(rib), near = Math.min(...Array.from({ length: 401 }, (_, k) => { const q = c.P(c.a + (c.b - c.a) * k / 400); return Math.min(...row.map(p => Math.hypot(Math.abs(q[0]) - p[0], q[1] - p[2]))); }));
      expect(near, rib.id).toBeGreaterThan(d.wallRibs.thickness / 2 + 0.5);
    }
    // die Form der Wand bleibt dieselbe
    for (const tau of [0.4, 0.8, sp.K - 1, sp.K - 0.9]) for (const v of [0, 0.5, 1]) { const k = Math.min(sp.K - 1, Math.floor(tau)); sp.mo.at(k, tau - k, v).forEach((x, j) => expect(x).toBeCloseTo(whole.mo.at(k, tau - k, v)[j], 9)); }
  });
  // Steigender Deckel und Rundung treffen sich auf derselben Linie, sonst bleibt die Schale offen (2026-12-29: kurze Rundung, Beginn vor dem Fokus)
  for (const morphLength of [null, 40, 80, 120, 200]) it(`Rundung ${morphLength ?? "wie voreingestellt"} lang: der steigende Deckel endet überall auf dem Rand der Rundung`, () => {
    const d = design({ morphLength, wallRibsOn: true, wallRibLongOn: true, wallRibCrossOn: true, wallRibNormal: true }), sp = shellPlan(d, { deckStart: deckStart(d), joinEnd: joinEnd(d) });
    for (const side of [sp.inner, sp.outer]) {
      const { secs, Fs: [, round, deck] } = side.round;
      secs.forEach((sc, i) => { if (sc.part === "steigend") for (const w of [0, 0.3, 0.7, 1]) expect(Math.hypot(...sub(deck[i](w, 1), round[i](w, 1)))).toBeLessThan(1e-9); });
      expect(secs.some(sc => sc.part === "steigend")).toBe(true);
    }
  });
  it("ohne Rippen: am Beginn des Übergangs", () => expect(deckStart(design({ wandstaerke: 10 }))).toBeUndefined());
});

describe("gekippte Querrippe an einer Seitenlängsrippe: Teilung oberhalb", () => {
  // bis 2026-12-29 galt der Abstand nur außen, am Fuß blieben 0,008 bis 0,24 mm neben der Kante der Längsrippe
  for (const [wall, count, z] of [[10, 4, 30], [14, 3, 24], [20, 5, 36]]) it(`Wand ${wall}, ${count} Längsrippen, ab z ${z}`, () => {
    const d = ribs(wall, count, z, { wallRibNormal: true }), F = flankGeometry(d), half = F.t / 2;
    for (const X of roundEnds(d, deckGeometry(d)).filter(X => !X.side)) for (const sc of X.secs.filter(sc => sc.span)) for (const vq of [-half, 0, half]) {
      const f = endFoot(X, sc, 1, vq), tau = X.match.c.tau;
      for (const L of F.long) for (const e of [-half, half]) for (const lam of [0, f.h]) expect(Math.abs(f.P[1] + lam * f.N[1] - L.yc(tau) - e)).toBeGreaterThan(0.5);
    }
  });
});

describe("Ende der gemeinsamen Fläche", () => {
  for (const [wall, count] of [[10, 3], [20, 5]]) it(`Wand ${wall}, ${count} Seitenlängsrippen: nicht neben einer Querrippe`, () => {
    const d = design({ wandstaerke: wall, wallRibsOn: true, wallRibCrossOn: true, wallRibConnectOn: true, wallRibCrossFrom: 30, wallRibCrossTo: 100, wallRibFlankLongOn: true, wallRibFlankLongCount: count });
    const sp = shellPlan(d), end = joinEnd(d), P = sp.offAt(end), G = deckGeometry(d);
    expect(end).toBeGreaterThan(sp.K - 1);
    expect(end).toBeLessThan(sp.mo.tauL);
    for (const rib of d.wallRibs.ribs.filter(r => r.kind === "cross")) {
      const c = G.curveOf(rib), near = Math.min(...Array.from({ length: 2001 }, (_, i) => { const q = c.P(c.a + (c.b - c.a) * i / 2000); return Math.hypot(Math.abs(q[0]) - P[0], q[1] - P[1]); }));
      expect(near, rib.id).toBeGreaterThan(5);
    }
  });
});
