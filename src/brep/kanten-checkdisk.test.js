/**
 * Unabhängige Stichprobenprüfung (ohne OpenCascade) für das frühere checkDisk-Raster:
 * Da Hx(x, z) = min(H_rot, H_prism) und das Minimum über die Kreisscheibe D_r mit dem punktweisen Minimum vertauscht,
 * stimmt min(erodeCore, erodePrism) mit dem 432-Punkt-Raster über D_r überein (keine Eindringung > 1e-9 mm).
 * Prüft mindestens 25 Entwürfe inkl. gefalteter Außenkurven (makeOuterAt).
 */
import { describe, it, expect } from "vitest";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { DESIGN_DEFAULTS } from "../project.js";
import { hasTraktrix } from "../horn-math.js";
import { innerSide } from "../edge-limit.js";
import { entrancePieces, LS_APP } from "./formen.js";
import { sideProfile } from "./radial.js";
import { kehleOf, makeOuterAt } from "./kanten.js";

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bisect(g, lo, hi) {
  let glo = g(lo);
  if ((glo < 0) === (g(hi) < 0)) return null;
  for (let i = 0; i < 120; i++) {
    const m = (lo + hi) / 2, gm = g(m);
    if ((gm < 0) === (glo < 0)) { lo = m; glo = gm; } else hi = m;
    if (hi - lo <= 1e-13 * (1 + Math.abs(lo))) break;
  }
  return (lo + hi) / 2;
}

describe("kanten.js: checkDisk-Unabhängigkeitsprüfung (min(erodeCore, erodePrism) gegen 432-Punkt-Raster)", () => {
  it("keine Eindringung > 1e-9 mm über >= 25 Entwürfe inkl. gefalteter Außenkurven", () => {
    const rGen = rng(20270101);
    const pick = arr => arr[Math.floor(rGen() * arr.length)];
    const unif = (lo, hi) => lo + rGen() * (hi - lo);
    const eng = createGeometryEngine();

    let checked = 0, foldedChecked = 0, balls = 0, maxPen = 0;
    for (let i = 0; i < 120; i++) {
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
      const { s, wall: t, edgeR: r } = d, zF = s.zFocus, del = t - r;
      const side = innerSide(s, sideProfile(d), d.fillet), { par, h0, flatEnd } = side;
      const wFlat = kx ? kx.wq : flatEnd, P0 = h0 + t;
      const { outerAt, fold } = makeOuterAt(d, side, kx);
      // Alle gefalteten Entwürfe prüfen sowie die ersten 25 nicht-gefalteten
      if (!fold && checked - foldedChecked >= 25) continue;

      const Hx = (x, z) => { try { return outerAt(Math.min(zF + Math.hypot(x, z - zF), z + Math.abs(x))).h; } catch { return null; } };
      const erodeCore = (x, z) => {
        const rho = Math.hypot(x, z - zF);
        if (kx && rho >= kx.m0 && rho <= kx.m1) {
          const sp = Math.min(kx.sb, (rho - kx.m0) / (kx.R + r)), cp = Math.sqrt(1 - sp * sp);
          return kx.P + kx.R - (kx.R + r) * cp;
        }
        const wC = zF + rho;
        if (wC <= wFlat) return h0 + del;
        const zLo = kx && rho > kx.m1 ? Math.max(kx.zq, wC - Math.abs(del) - 1) : Math.max(flatEnd, wC - Math.abs(del) - 1);
        const zp = del === 0 ? wC : bisect(zq => { const q = par(zq); return zq - del * q.m * q.n - wC; }, zLo, wC + Math.abs(del) + 1);
        if (zp === null) return null;
        const q = par(zp);
        return q.h + del * q.n;
      };
      const erodePrism = (x, z) => {
        if (!(x > r)) return z + Math.abs(x) + r * Math.SQRT2 <= wFlat ? P0 - r : null;
        const xi = (x + z) / Math.SQRT2;
        const w = bisect(wq => {
          let o;
          try { o = outerAt(wq); } catch { return 1; }
          const l = Math.sqrt(o.s * o.s + 0.5);
          return wq / Math.SQRT2 + r * o.s / l - xi;
        }, Math.SQRT2 * (xi - r) - 1e-9, Math.SQRT2 * xi + 1e-9);
        if (w === null) return null;
        const o = outerAt(w), l = Math.sqrt(o.s * o.s + 0.5);
        return o.h - r / (Math.SQRT2 * l);
      };

      const pieces = entrancePieces(s);
      const a2 = s.alpha2, dir = [Math.sin(a2), Math.cos(a2)], T0 = pieces.at(-1).P(1);
      if (s.Ls > LS_APP) {
        const len = s.Ls;
        pieces.push({ P: u => [T0[0] + len * u * dir[0], T0[1] + len * u * dir[1]], D: () => [len * dir[0], len * dir[1]] });
      }
      let any = false;
      for (const p of pieces) {
        for (let k = 0; k <= 24; k++) {
          const u = k / 24, W = p.P(u), D = p.D(u), l = Math.hypot(D[0], D[1]);
          const x = W[0] + del * D[1] / l, z = W[1] - del * D[0] / l;
          if (Math.abs(z - zF) >= r) continue;
          const hC = erodeCore(x, z), hP = erodePrism(x, z);
          if (hC === null || hP === null) continue;
          const hFormula = Math.min(hC, hP);
          let hGrid = Infinity, ok = true;
          for (let ii = 0; ii <= 12 && ok; ii++) {
            const dd = ii === 0 ? 0 : r * ii / 12 * 0.999999;
            const jMax = ii === 0 ? 1 : 36;
            for (let jj = 0; jj < jMax; jj++) {
              const ang = 2 * Math.PI * jj / 36;
              const hv = Hx(x + dd * Math.cos(ang), z + dd * Math.sin(ang));
              if (hv === null) { ok = false; break; }
              hGrid = Math.min(hGrid, hv - Math.sqrt(r * r - dd * dd));
            }
          }
          if (!ok) continue;
          any = true; balls++;
          const pen = hFormula - hGrid;
          if (pen > maxPen) maxPen = pen;
          expect(pen, `Entwurf #${i} (${filletMode}, fold=${!!fold})`).toBeLessThanOrEqual(1e-9);
        }
      }
      if (any) { checked++; if (fold) foldedChecked++; }
    }
    expect(checked).toBeGreaterThanOrEqual(25);
    expect(foldedChecked).toBeGreaterThanOrEqual(2);
    expect(balls).toBeGreaterThan(200);
    expect(maxPen).toBeLessThanOrEqual(1e-9);
  });
});
