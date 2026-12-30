// DXF (dxf.js): Struktur, Entities je Layer, lückenlose Verrundung, Klothoide, Flansch, Lamellen
import { describe, it, expect } from "vitest";
import { solveHorn, computeFillet, makeProfile, createHornMath } from "../horn-math.js";
import { flangeLayout } from "../horn-mesh.js";
import { buildDXF } from "./dxf.js";
import { resolveVanes, VANE_SAMPLES } from "../vanes.js";
import { ovalSolution, ovalAxisSpec } from "../oval.js";
import { layoutFlange } from "../bodies.js";
import { ALL_LAYERS } from "./dxf.js";

const RT = 25.4, H_MOUTH = 200;
const s = solveHorn(500, 60, RT, 120, 100);
const ALL = { draufsicht: true, mundbogen: true, fokus: true, seitenprofil: true, uebergang: true };
const design = (extra = {}) => ({ s, rt: RT, hMouth: H_MOUTH, curve: "exponential", hypexT: 0.5, fillet: null, ...extra });

/** DXF in Entities zerlegen: [{ type, codes: [[code, value], …] }]. */
function parse(dxf) {
  const lines = dxf.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  expect(lines.length % 2).toBe(0);   // immer Paare aus Gruppencode und Wert
  const pairs = [];
  for (let i = 0; i < lines.length; i += 2) pairs.push([lines[i], lines[i + 1]]);
  const entities = [];
  for (const [code, value] of pairs) {
    if (code === "0") entities.push({ type: value, codes: [] });
    else entities[entities.length - 1].codes.push([code, value]);
  }
  return entities;
}
const get = (e, code) => e.codes.filter(([c]) => c === code).map(([, v]) => parseFloat(v));
const layerOf = e => e.codes.find(([c]) => c === "8")?.[1];
const count = (entities, type, layer) => entities.filter(e => e.type === type && layerOf(e) === layer).length;

describe("buildDXF", () => {
  it("Rahmen: ENTITIES-Sektion, EOF am Ende", () => {
    const e = parse(buildDXF(design(), ALL));
    expect(e[0].type).toBe("SECTION");
    expect(e[0].codes).toEqual([["2", "ENTITIES"]]);
    expect(e.at(-2).type).toBe("ENDSEC");
    expect(e.at(-1).type).toBe("EOF");
  });

  it("exakte Entities je Layer, keine Polylinien", () => {
    const e = parse(buildDXF(design(), ALL));
    expect(count(e, "SPLINE", "Draufsicht_Traktrix")).toBe(2);   // Traktrix links/rechts
    expect(count(e, "LINE", "Draufsicht_Gerade")).toBe(2);       // gerade Wand
    expect(count(e, "SPLINE", "Draufsicht_Klothoide")).toBe(0);  // ohne Klothoide
    expect(count(e, "ARC", "Mundbogen")).toBe(1);
    expect(count(e, "POINT", "Fokus")).toBe(1);
    expect(count(e, "LINE", "Seitenprofil_Throat")).toBe(2);
    expect(count(e, "SPLINE", "Seitenprofil_Flare")).toBe(2);
    expect(count(e, "POINT", "Uebergang")).toBe(12);
    expect(e.some(x => /POLYLINE/.test(x.type))).toBe(false);
  });

  it("lineare Aufweitung als LINE statt SPLINE", () => {
    const e = parse(buildDXF(design({ curve: "linear" }), ALL));
    expect(count(e, "LINE", "Seitenprofil_Flare")).toBe(2);
    expect(count(e, "SPLINE", "Seitenprofil_Flare")).toBe(0);
  });

  it("Mundbogen: Mittelpunkt im Fokus, Winkel ±halber Öffnungswinkel", () => {
    const arc = parse(buildDXF(design(), { mundbogen: true }))[1];
    expect(get(arc, "10")[0]).toBeCloseTo(s.zFocus, 3);
    expect(get(arc, "40")[0]).toBeCloseTo(s.arcR, 3);
    expect(get(arc, "50")[0]).toBeCloseTo(-70, 3);
    expect(get(arc, "51")[0]).toBeCloseTo(70, 3);
  });

  it("Verrundung: ARCs schließen lückenlos an Throat-Linie und Flare-Spline an", () => {
    const fillet = computeFillet(s, RT, H_MOUTH, "exponential", 0.5, 100);
    const e = parse(buildDXF(design({ fillet }), { seitenprofil: true }));
    const arc = e.find(x => x.type === "ARC" && get(x, "20")[0] > 0);
    // OCS mit Extrusion (0,−1,0): OCS-x = Welt-X, OCS-y = Welt-Z
    expect([get(arc, "210")[0], get(arc, "220")[0], get(arc, "230")[0]]).toEqual([0, -1, 0]);
    const [cx, cy, r] = [get(arc, "10")[0], get(arc, "20")[0], get(arc, "40")[0]];
    const at = deg => [cx + r * Math.cos(deg * Math.PI / 180), cy + r * Math.sin(deg * Math.PI / 180)];
    const start = at(get(arc, "50")[0]), end = at(get(arc, "51")[0]);

    const throat = e.find(x => x.type === "LINE" && layerOf(x) === "Seitenprofil_Throat" && get(x, "31")[0] > 0);
    expect(Math.hypot(start[0] - get(throat, "11")[0], start[1] - get(throat, "31")[0])).toBeLessThan(1e-3);

    const flare = e.find(x => x.type === "SPLINE" && get(x, "31")[0] > 0);
    expect(Math.hypot(end[0] - get(flare, "11")[0], end[1] - get(flare, "31")[0])).toBeLessThan(1e-3);
  });

  it("ohne Traktrix: keine Throat-Linie, keine Traktrix-Splines", () => {
    const s0 = solveHorn(500, 0, RT, 120, 100);
    const e = parse(buildDXF(design({ s: s0 }), ALL));
    expect(count(e, "SPLINE", "Draufsicht_Traktrix")).toBe(0);
    expect(count(e, "LINE", "Seitenprofil_Throat")).toBe(0);
  });

  it("Flansch: Kreise in der Ebene quer zur Achse, quadratische Öffnung, Bohrungen", () => {
    const flange = { diameter: 180, thickness: 10, holes: { count: 4, circle: 150, diameter: 6.5, angle: 45 },
      centers: [[53, 53], [-53, 53], [-53, -53], [53, -53]], conflicts: [[0, 40]] };
    const e = parse(buildDXF(design({ flange }), { flansch: true }));
    const circles = e.filter(x => x.type === "CIRCLE" && layerOf(x) === "Flansch");
    expect(circles).toHaveLength(2 + 4);
    for (const c of circles) expect([get(c, "210")[0], get(c, "220")[0], get(c, "230")[0]]).toEqual([1, 0, 0]);
    expect(circles.slice(0, 2).map(c => [get(c, "40")[0], get(c, "30")[0]])).toEqual([[90, 0], [90, 10]]);
    expect(get(circles[2], "10")[0]).toBeCloseTo(53, 6);
    expect(get(circles[2], "40")[0]).toBeCloseTo(3.25, 6);
    const lines = e.filter(x => x.type === "LINE" && layerOf(x) === "Flansch");
    expect(lines).toHaveLength(4);
    expect(count(e, "CIRCLE", "Flansch_Konflikt")).toBe(1);
    for (const l of lines) for (const v of [...get(l, "20"), ...get(l, "30")]) expect(Math.abs(v)).toBeCloseTo(RT, 6);
    expect(count(parse(buildDXF(design(), { flansch: true })), "CIRCLE", "Flansch")).toBe(0);   // ohne Flansch
  });

  it("Stützrippen: Profil in der Rippenebene und Grundriss auf der Plattenfläche, Layer Flansch_Rippen", () => {
    const WALL = 10, profile = makeProfile(s, RT, H_MOUTH, "exponential", 0.5);
    const spec = ribs => ({ diameter: null, fallback: 120, thickness: 10, holes: { count: 4, circle: 101.6, diameter: 6.6, angle: 0 }, ribs });
    const withRibs = flangeLayout(s, RT, profile, null, WALL, spec({ thickness: 4, length: 30 }));
    const e = parse(buildDXF(design({ flange: withRibs, profile, wall: WALL }), { flansch: true }));
    const lines = e.filter(x => x.type === "LINE" && layerOf(x) === "Flansch_Rippen");
    // 4 Rippen mit gleich vielen Linien: Profilkanten (Wand mit vielen Stützpunkten) + 4 Kanten des Grundrisses
    expect(lines.length % 4).toBe(0);
    expect(lines.length / 4).toBeGreaterThan(4 + 5);
    const R = withRibs.diameter / 2;
    for (const l of lines) {
      for (const k of ["10", "11"]) {
        const [x, y, z] = [get(l, k)[0], get(l, String(+k + 10))[0], get(l, String(+k + 20))[0]];
        expect(Math.hypot(y, z)).toBeLessThanOrEqual(R);        // nie über dem Flanschrand
        expect(x).toBeGreaterThanOrEqual(9 - 1e-9);              // X = Hornachse: ab der Plattenfläche (abzüglich Einbettung)
      }
    }
    // ohne Rippenvorgabe oder ohne Schale: keine
    const plain = flangeLayout(s, RT, profile, null, WALL, spec(null));
    expect(count(parse(buildDXF(design({ flange: plain, profile, wall: WALL }), { flansch: true })), "LINE", "Flansch_Rippen")).toBe(0);
    expect(count(parse(buildDXF(design({ flange: withRibs, profile, wall: 0 }), { flansch: true })), "LINE", "Flansch_Rippen")).toBe(0);
  });

  it("Flansch mit rundem Throat: Öffnung als Kreis Ø 2·rt statt Quadrat", () => {
    const flange = { diameter: 180, thickness: 10, holes: { count: 0, circle: 150, diameter: 6.5, angle: 0 }, centers: [], conflicts: [] };
    const e = parse(buildDXF(design({ flange, morph: { r: RT, length: 50 } }), { flansch: true }));
    expect(count(e, "LINE", "Flansch")).toBe(0);
    const circles = e.filter(x => x.type === "CIRCLE" && layerOf(x) === "Flansch");
    expect(circles.map(c => get(c, "40")[0])).toEqual([90, 90, RT]);
  });

  it("ohne ausgewählte Layer nur der leere Rahmen", () => {
    expect(parse(buildDXF(design(), {})).map(e => e.type)).toEqual(["SECTION", "ENDSEC", "EOF"]);
  });
});

describe("DXF mit Klothoide", () => {
  it("Klothoide als eigener SPLINE je Seite auf eigenem Layer, kein POLYLINE", () => {
    const clothoidHorn = createHornMath(140, { clothoid: 30 }).solveHorn(500, 60, RT, 120, 100);
    const dxf = buildDXF({ s: clothoidHorn, rt: RT, hMouth: 200, curve: "exponential", hypexT: 0.5, fillet: null },
      { draufsicht: true, uebergang: true });
    const splines = layer => dxf.split("\n0\n").filter(e => e.startsWith("SPLINE") && e.includes(`\n8\n${layer}\n`));
    expect(splines("Draufsicht_Traktrix")).toHaveLength(2);    // je links/rechts
    expect(splines("Draufsicht_Klothoide")).toHaveLength(2);
    expect(dxf).not.toMatch(/POLYLINE/);
  });
});

describe("buildDXF: Lamellen", () => {
  const vanes = resolveVanes(s, { count: 3, thickness: 2, start: { mode: "z", value: 160 }, end: { mode: "mouth", value: 0 } });
  const lines = (d, opts = ALL) => parse(buildDXF(d, opts)).filter(e => e.type === "LINE" && layerOf(e) === "Draufsicht_Lamellen");

  it("je Lamelle ein geschlossener Umriss in der Draufsicht (beide Seitenlinien und die Stirnen), innerhalb der Wand", () => {
    const outline = lines(design({ wall: 6, vanes }));
    expect(outline).toHaveLength(3 * 2 * (VANE_SAMPLES + 1));
    // DXF der Draufsicht: x = Achse (z), y = Breite
    for (const e of outline) {
      expect(Math.abs(get(e, "20")[0])).toBeLessThan(s.xMouth);
      expect(get(e, "10")[0]).toBeGreaterThanOrEqual(0);
    }
    // die Stirn am Beginn ist so breit wie die Dicke
    const widths = outline.map(e => Math.hypot(get(e, "11")[0] - get(e, "10")[0], get(e, "21")[0] - get(e, "20")[0]));
    expect(widths.some(w => Math.abs(w - vanes.thickness) < 1e-3)).toBe(true);
  });

  it("auch ohne Wandstärke gezeichnet (Draufsicht); ohne Lamellen oder ohne Draufsicht-Layer keine", () => {
    expect(lines(design({ wall: 0, vanes })).length).toBeGreaterThan(0);
    expect(lines(design({ wall: 6 }))).toHaveLength(0);
    expect(lines(design({ wall: 6, vanes }), { ...ALL, draufsicht: false })).toHaveLength(0);
  });
});

describe("buildDXF: ovale Form", () => {
  const axis = (family, mouth, o = {}) => ovalAxisSpec({ family, mouth, angle: 100, Lt: 60, T: 0.5, ...o });
  const solution = (h, v, L = 300) => ovalSolution({ rt: RT, L, h, v }).s;
  const so = solution(axis("tractrixStraight", 0, { angle: 100, Lt: 60 }), axis("hypex", 150));
  const FLANGE = { diameter: null, fallback: 0, thickness: 10, holes: { count: 4, circle: 101.6, diameter: 6.6, angle: 0 }, ribs: { thickness: 4, length: 30 } };
  const ovalDesign = (s2, extra = {}) => ({ s: s2, rt: RT, L: s2.L, ...extra });

  it("Profile beider Achsen auf eigenen Layern: Spline (Traktrix) + Gerade, Hypex als Spline; Enden stimmen mit Hals und Mund überein", () => {
    const es = parse(buildDXF(ovalDesign(so), ALL_LAYERS));
    expect(count(es, "SPLINE", "Profil_Horizontal")).toBe(2);
    expect(count(es, "LINE", "Profil_Horizontal")).toBe(2);            // gerade Wand hinter der Traktrix, beide Seiten
    expect(count(es, "SPLINE", "Profil_Vertikal")).toBe(2);
    expect(count(es, "LINE", "Profil_Vertikal")).toBe(0);
    const first = es.find(e => e.type === "SPLINE" && layerOf(e) === "Profil_Horizontal");
    expect(get(first, "11")[0]).toBeCloseTo(0, 4);                       // erster Fit-Punkt: Hals
    expect(Math.abs(get(first, "21")[0])).toBeCloseTo(RT, 3);
    const vert = es.filter(e => e.type === "SPLINE" && layerOf(e) === "Profil_Vertikal");
    const last = vert[0].codes.filter(([c]) => c === "11").at(-1), lastZ = vert[0].codes.filter(([c]) => c === "31").at(-1);
    expect(parseFloat(last[1])).toBeCloseTo(so.L, 3);                     // letzter Fit-Punkt: Mund
    expect(Math.abs(parseFloat(lastZ[1]))).toBeCloseTo(so.yMouth, 3);
  });

  it("Mundfläche als Ellipse in der Ebene X = L (große Halbachse in Y bzw. Z, Verhältnis klein/groß), Hals als Kreis", () => {
    const wide = parse(buildDXF(ovalDesign(so), ALL_LAYERS)).find(e => e.type === "ELLIPSE");
    expect(layerOf(wide)).toBe("Mund");
    expect(get(wide, "10")[0]).toBeCloseTo(so.L, 4);
    expect([get(wide, "21")[0], get(wide, "31")[0]]).toEqual([so.xMouth, 0].map(v => expect.closeTo(v, 3)));
    expect(get(wide, "40")[0]).toBeCloseTo(so.yMouth / so.xMouth, 6);
    expect([get(wide, "210")[0], get(wide, "220")[0], get(wide, "230")[0]]).toEqual([1, 0, 0]);
    const tall = solution(axis("exponential", 100), axis("exponential", 220));
    const e2 = parse(buildDXF(ovalDesign(tall), ALL_LAYERS)).find(e => e.type === "ELLIPSE");
    expect(get(e2, "31")[0]).toBeCloseTo(tall.yMouth, 3);                  // große Halbachse in Z
    expect(get(e2, "21")[0]).toBeCloseTo(0, 6);
    expect(get(e2, "40")[0]).toBeCloseTo(tall.xMouth / tall.yMouth, 6);
    const hals = parse(buildDXF(ovalDesign(so), ALL_LAYERS)).find(e => e.type === "CIRCLE" && layerOf(e) === "Hals");
    expect(get(hals, "40")[0]).toBeCloseTo(RT, 4);
  });

  it("Konus: Geraden statt Spline; ohne Wandstärke keine Schalen-Layer, ohne Flansch kein Flansch", () => {
    const cone = solution(axis("conic", 200), axis("conic", 100));
    const es = parse(buildDXF(ovalDesign(cone), ALL_LAYERS));
    expect(count(es, "LINE", "Profil_Horizontal")).toBe(2);
    expect(count(es, "SPLINE", "Profil_Horizontal")).toBe(0);
    expect(es.some(e => layerOf(e)?.startsWith("Schale") || layerOf(e)?.startsWith("Flansch"))).toBe(false);
  });

  it("mit Wandstärke und Flansch samt Rippen: Schalen-Umrisse beider Hauptschnitte, Stirnflächen, Flansch, Bohrungen, Rippen", () => {
    for (const rim of [undefined, { mode: "wall", angle: 0 }, { mode: "angle", angle: 0.5 }]) {
      const s2 = rim ? ovalSolution({ rt: RT, L: 300, h: so.h, v: so.v, rim }).s : so;
      const flange = layoutFlange(s2, RT, null, null, 8, FLANGE, 0, null);
      const es = parse(buildDXF(ovalDesign(s2, { wall: 8, flange }), ALL_LAYERS));
      expect(count(es, "SPLINE", "Schale_Horizontal")).toBe(2);
      expect(count(es, "SPLINE", "Schale_Vertikal")).toBe(2);
      expect(count(es, "LINE", "Schale_Stirn")).toBe(8);                    // 2 Hauptschnitte × 2 Seiten × (Throat, Mund)
      expect(count(es, "CIRCLE", "Flansch")).toBeGreaterThanOrEqual(2 + 1 + flange.centers.length);
      expect(count(es, "LINE", "Flansch_Rippen")).toBeGreaterThan(0);
      for (const e of es) for (const [, v] of e.codes) expect(v).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it("Punkte an Hals, Mund und Ende der Traktrix", () => {
    const es = parse(buildDXF(ovalDesign(so), ALL_LAYERS)).filter(e => e.type === "POINT");
    expect(es.length).toBe(2 * 4 + 2);                                       // beide Seiten: Hals H/V, Mund H/V, dazu Ende der horizontalen Traktrix
    expect(es.every(e => layerOf(e) === "Punkte")).toBe(true);
  });
});
