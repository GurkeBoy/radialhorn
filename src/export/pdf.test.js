// PDF-Datenblatt (pdf.js): Kennwerte, Maßstab, Layer, englisch, Lamellen, ovale Form
import { describe, it, expect } from "vitest";
import { solveHorn, makeProfile, computeFillet } from "../horn-math.js";
import { buildDatasheet } from "./pdf.js";
import { resolveVanes } from "../vanes.js";
import { ovalSolution, ovalAxisSpec } from "../oval.js";
import { layoutFlange } from "../bodies.js";

const RT = 25.4, H_MOUTH = 200;
const s = solveHorn(500, 60, RT, 120, 100);
const design = (extra = {}) => ({
  s, rt: RT, L: 500, hMouth: H_MOUTH, curve: "exponential", hypexT: 0.5, fillet: null,
  profile: makeProfile(s, RT, H_MOUTH, "exponential", 0.5),
  showRaumecke: true, showWandstaerke: false, wandstaerke: 20, ...extra,
});
const ALL = { draufsicht: true, mundbogen: true, fokus: true, seitenprofil: true, bemassung: true };
const DATE = new Date(2026, 9, 1);
const CUT_FILL = "#ececf2";   // Füllfarbe der Schnittflächen (C.cut in pdf.js)
const cuts = html => (html.match(new RegExp(`fill="${CUT_FILL}"`, "g")) || []).length;
const row = (html, key) => html.match(new RegExp(`<td>${key}</td><td>([^<]*)</td>`))?.[1];

describe("buildDatasheet", () => {
  it("DM Mono eingebettet (Normal + Medium als data:-URL), kein Fett über 500", () => {
    const h = buildDatasheet(design(), ALL, DATE);
    const faces = [...h.matchAll(/@font-face \{[^}]*font-weight: (\d+)[^}]*src: url\(data:font\/woff2;base64,([A-Za-z0-9+/=]+)\)/g)];
    expect(faces.map(f => f[1])).toEqual(["400", "500"]);
    for (const f of faces) expect(f[2].length).toBeGreaterThan(15000);   // ≈ 15 KB Schrift → ≈ 20 KB Base64
    expect(h).not.toMatch(/font-weight: ?[6-9]00/);
    expect(h).not.toContain('font-family="monospace"');
  });

  it("Englisch: Kennwerte, Beschriftungen und Datum übersetzt, Zahlen gleich", () => {
    const en = buildDatasheet(design(), ALL, DATE, "en");
    expect(en).toContain('<html lang="en">');
    expect(row(en, "Opening angle horiz.")).toBe("140 °");
    expect(row(en, "Total length L")).toBe("500 mm from the tip of the room corner");
    expect(row(en, "Flare")).toBe("Exponential");
    expect(row(en, "Room corner")).toBe("yes");
    expect(en).toContain("<b>Date</b> 01/10/2026");
    expect(en).toContain("TECHNICAL DATASHEET");
    expect(en).not.toMatch(/Kennwerte|Datum|Raumecke|Öffnungswinkel/);
  });

  const html = buildDatasheet(design(), ALL, DATE);

  it("Kennwerte", () => {
    expect(row(html, "Öffnungswinkel horiz.")).toBe("140 °");
    expect(row(html, "Gesamtlänge L")).toBe("500 mm ab der Spitze der Raumecke");
    expect(row(html, "Throat Ø")).toBe("50.8 mm");
    expect(row(html, "Mundbreite")).toBe((2 * s.xMouth).toFixed(0) + " mm");
    expect(row(html, "Teilkreis-Radius")).toBe(s.arcR.toFixed(1) + " mm");
    expect(row(html, "Verrundung Übergang")).toBe("–");
    expect(html).toContain("<b>Datum</b> 1.10.2026");
  });

  it("wählt den kleinsten Normmaßstab, bei dem die Zeichnung aufs Blatt passt", () => {
    expect(html).toContain("1 : 5");   // größte Ausdehnung ≈ 575 mm → 1:5 (115 mm ≤ 170 mm)
  });

  it("beide Zeichnungen mit Bemaßung", () => {
    expect(html.match(/<svg /g)).toHaveLength(2);
    expect(html).toContain(">340<");   // gezeichnete Länge Throat → Scheitel
    expect(html).toContain(">110<");   // Traktrix axial
  });

  it("Verrundung erscheint in den Kennwerten", () => {
    const fillet = computeFillet(s, RT, H_MOUTH, "exponential", 0.5, 100);
    const withFillet = buildDatasheet(design({ fillet, profile: makeProfile(s, RT, H_MOUTH, "exponential", 0.5, fillet) }), ALL, DATE);
    expect(row(withFillet, "Verrundung Übergang")).toBe("R 100.0 mm");
  });

  it("abgewählte Kurven und Bemaßungen fehlen", () => {
    const bare = buildDatasheet(design(), { seitenprofil: true }, DATE);
    expect(bare).not.toContain("DRAUFSICHT");
    expect(bare).toContain("SEITENRISS");
    expect(bare).not.toContain(">340<");
  });

  it("Wandstärke: Schnitt durch die Schale in beiden Zeichnungen, Maß t", () => {
        expect(cuts(html)).toBe(0);                               // ohne Wandstärke keine Schnittflächen
    const withWall = buildDatasheet(design({ wall: 37, showWandstaerke: true, wandstaerke: 37 }), ALL, DATE);
    expect(cuts(withWall)).toBe(4);                           // 2 Zeichnungen × 2 Seiten
    expect(row(withWall, "Mundbreite")).toBe((2 * s.xMouth).toFixed(0) + " mm");   // Innenmaß
    expect(withWall.match(/>37</g)).toHaveLength(2);          // Maß t in Draufsicht und Seitenriss
    expect(cuts(buildDatasheet(design({ wall: 37 }), { ...ALL, bemassung: false }, DATE))).toBe(4);
  });

  it("Stützrippen als Kennwert: Zahl (= Bohrungen), Dicke, Länge", () => {
    const flange = { diameter: 182, thickness: 10, holes: { count: 4 }, ribs: { thickness: 4, length: 30 } };
    expect(row(buildDatasheet(design({ wall: 20, flange }), ALL, DATE), "Stützrippen")).toBe("4 × 4 mm, Länge 30 mm");
    expect(row(buildDatasheet(design({ wall: 20, flange }), ALL, DATE, "en"), "Support ribs")).toBe("4 × 4 mm, length 30 mm");
    expect(row(buildDatasheet(design({ wall: 20, flange: { ...flange, ribs: null } }), ALL, DATE), "Stützrippen")).toBeUndefined();
  });

  it("mit Flansch zusätzlich dessen Schnitt", () => {
    const flange = { diameter: 182, thickness: 10 };
    const h = buildDatasheet(design({ wall: 20, flange }), ALL, DATE);
    expect(cuts(h)).toBe(8);
    expect(cuts(buildDatasheet(design({ wall: 0, flange }), ALL, DATE))).toBe(0);
  });
});

describe("buildDatasheet: Lamellen", () => {
  const vanes = resolveVanes(s, { count: 3, thickness: 2, start: { mode: "z", value: 160 }, end: { mode: "mouth", value: 0 } });
  const withWall = extra => design({ showWandstaerke: true, wandstaerke: 6, wall: 6, ...extra });

  it("Kennwert mit Anzahl, Dicke, Bereich und Sektoren; je Lamelle ein gefüllter Umriss in der Draufsicht", () => {
    const html = buildDatasheet(withWall({ vanes }), ALL, DATE);
    expect(row(html, "Lamellen")).toBe("3 × 2 mm, z = 160 … " + vanes.zEnd.toFixed(0) + " mm, 4 Sektoren");
    expect(html.match(/Z" fill="[^"]+" stroke="[^"]+" stroke-width="0.2"\/>/g) ?? []).toHaveLength(3);
    expect(row(buildDatasheet(withWall({ vanes }), ALL, DATE, "en"), "Vanes")).toContain("4 sectors");
  });

  it("auch ohne Wandstärke ein Eintrag; ohne Lamellen keiner", () => {
    expect(row(buildDatasheet(design({ wall: 0, vanes }), ALL, DATE), "Lamellen")).toContain("3 ×");
    expect(row(buildDatasheet(withWall({}), ALL, DATE), "Lamellen")).toBeUndefined();
  });
});

describe("buildDatasheet: ovale Form", () => {
  const axis = (family, mouth, o = {}) => ovalAxisSpec({ family, mouth, angle: 100, Lt: 60, T: 0.5, ...o });
  const so = ovalSolution({ rt: RT, L: 300, h: axis("tractrixStraight", 0, { angle: 100, Lt: 60 }), v: axis("hypex", 150) }).s;
  const FLANGE = { diameter: null, fallback: 0, thickness: 10, holes: { count: 4, circle: 101.6, diameter: 6.6, angle: 0 }, ribs: { thickness: 4, length: 30 } };
  const ovalDesign = (extra = {}) => ({ s: so, rt: RT, L: 300, ...extra });

  it("zwei Längsschnitte (horizontal, vertikal) und Kennwerte: Länge, Hals, Mundmaße, Fläche, Profile, Winkel", () => {
    const h = buildDatasheet(ovalDesign(), ALL, DATE);
    expect(h.match(/<svg /g)).toHaveLength(2);
    expect(h).toContain("Horizontales Profil");
    expect(h).toContain("Vertikales Profil");
    expect(row(h, "Throat Ø")).toBe("50.8 mm");
    expect(row(h, "Mundbreite")).toBe((2 * so.xMouth).toFixed(0) + " mm");
    expect(row(h, "Mund-Höhe")).toBe((2 * so.yMouth).toFixed(0) + " mm");
    expect(row(h, "Horizontales Profil")).toBe("Trakt.+Gerade (100°, Lₜ 60 mm)");
    expect(row(h, "Vertikales Profil")).toBe("Hypex (T=0.5)");
    expect(row(h, "Gesamtlänge L")).toContain("300 mm");
    expect(h).toContain("RADIALHORN");
    expect(h).toContain(">300<");                                 // Länge L bemaßt
    expect(cuts(h)).toBe(0);                                       // ohne Wandstärke keine Schnittflächen
  });

  it("Wandstärke: Schnitt durch die Schale in beiden Zeichnungen, mit Flansch zusätzlich dessen Schnitt; Außenmaße und Mundabschluss", () => {
    const withWall = buildDatasheet(ovalDesign({ wall: 8 }), ALL, DATE);
    expect(cuts(withWall)).toBe(4);                                // 2 Zeichnungen × 2 Seiten
    expect(row(withWall, "Wandstärke")).toBe("8 mm");
    expect(row(withWall, "Mundabschluss der Wand")).toBe("Mundebene");
    expect(row(withWall, "Außenbreite Mund")).toMatch(/^\d+\.\d mm$/);
    const flange = layoutFlange(so, RT, null, null, 8, FLANGE, 0, null);
    const full = buildDatasheet(ovalDesign({ wall: 8, flange }), ALL, DATE);
    expect(cuts(full)).toBe(8);
    expect(row(full, "Stützrippen")).toBe("4 × 4 mm, Länge 30 mm");
  });

  it("Englisch: Beschriftungen übersetzt; abgewählte Zeichnungen und Bemaßungen fehlen", () => {
    const en = buildDatasheet(ovalDesign(), ALL, DATE, "en");
    expect(en).toContain("Horizontal profile");
    expect(en).toContain("Vertical profile");
    expect(en).not.toMatch(/Mundbreite|Horizontales/);
    const bare = buildDatasheet(ovalDesign(), { draufsicht: true }, DATE);
    expect(bare.match(/<svg /g)).toHaveLength(1);
    expect(buildDatasheet(ovalDesign(), { ...ALL, bemassung: false }, DATE)).not.toContain(">300<");
  });
});
