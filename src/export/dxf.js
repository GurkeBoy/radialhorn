// DXF-Export der Konstruktionskurven (Einheit mm, nur ENTITIES-Sektion), immer alle Layer.
//
// Koordinaten: Draufsicht in der XY-Ebene (X = Achse z, Y = Breite x), Seitenprofil in
// der XZ-Ebene (X = Achse z, Z = Höhe h). Kurven werden als exakte Entities geschrieben –
// Traktrix und gekrümmte Aufweitung als SPLINE, Geraden als LINE, Kreisbögen als ARC –,
// damit CAD-Systeme glatte Körper daraus erzeugen.
import { hasTraktrix, hasClothoid, traktrixPoints, clothoidPoints, makeProfile, flareStart, hasThroatSection } from "../horn-math.js";
import { buildShell } from "../bodies.js";
import { curvesOf } from "../oval.js";
import { ovalShellOutline } from "../oval-mesh.js";
import { vaneOutline } from "../vanes.js";
import { wallRibOutlines } from "../wall-ribs.js";
import { ribWidth } from "../flange-ribs.js";
import { linspace } from "../utils.js";
import { fitBSpline } from "./bspline.js";
import { downloadFile } from "./download.js";

const TRAKTRIX_FIT_POINTS = 80;    // Stützpunkte für den Spline-Fit (Fit ist O(n³))
const CLOTHOID_FIT_POINTS = 40;
const FLARE_FIT_POINTS    = 100;

const num = v => v.toFixed(4);

export function dxfSpline(pts, layer) {
  const fit = fitBSpline(pts);
  if (!fit) return "";
  const { degree, knots, controlPoints, fitPoints } = fit;
  let s = `0\nSPLINE\n8\n${layer}\n100\nAcDbSpline\n210\n0\n220\n0\n230\n1\n`;
  s += `70\n8\n71\n${degree}\n72\n${knots.length}\n73\n${controlPoints.length}\n74\n${fitPoints.length}\n`;
  for (const k of knots) s += `40\n${k.toFixed(8)}\n`;
  for (const cp of controlPoints) s += `10\n${num(cp[0])}\n20\n${num(cp[1])}\n30\n${num(cp[2] || 0)}\n`;
  for (const fp of fitPoints) s += `11\n${num(fp[0])}\n21\n${num(fp[1])}\n31\n${num(fp[2] || 0)}\n`;
  return s;
}

export function dxfLine(p1, p2, layer) {
  return `0\nLINE\n8\n${layer}\n10\n${num(p1[0])}\n20\n${num(p1[1])}\n30\n${num(p1[2] || 0)}\n11\n${num(p2[0])}\n21\n${num(p2[1])}\n31\n${num(p2[2] || 0)}\n`;
}

/**
 * Kreisbogen, Winkel in Grad gegen den Uhrzeigersinn um die Extrusionsrichtung.
 * normal: Extrusionsrichtung (OCS). Für Bögen im Seitenprofil (Ebene y = 0) wird (0,-1,0)
 * verwendet: nach dem Arbitrary-Axis-Algorithmus ist dann OCS-x = Welt-X und
 * OCS-y = Welt-Z, Mittelpunkt und Winkel also direkt in (z, h) angebbar.
 */
export function dxfArc(cx, cy, r, startDeg, endDeg, layer, normal = null, elevation = 0) {
  const ext = normal ? `210\n${normal[0]}\n220\n${normal[1]}\n230\n${normal[2]}\n` : "";
  return `0\nARC\n8\n${layer}\n100\nAcDbCircle\n10\n${num(cx)}\n20\n${num(cy)}\n30\n${num(elevation)}\n40\n${num(r)}\n${ext}100\nAcDbArc\n50\n${num(startDeg)}\n51\n${num(endDeg)}\n`;
}

/**
 * Kreis; normal wie bei dxfArc. Für die Flanschebene X = const wird (1,0,0) verwendet:
 * dann ist OCS-x = Welt-Y (Breite), OCS-y = Welt-Z (Höhe) und elevation = Welt-X.
 */
export function dxfCircle(cx, cy, r, layer, normal = null, elevation = 0) {
  const ext = normal ? `210
${normal[0]}
220
${normal[1]}
230
${normal[2]}
` : "";
  return `0
CIRCLE
8
${layer}
100
AcDbCircle
10
${num(cx)}
20
${num(cy)}
30
${num(elevation)}
40
${num(r)}
${ext}`;
}

/**
 * Ellipse (vollständig) um center mit der großen Halbachse als Vektor major (relativ zum Mittelpunkt), Achsenverhältnis ratio (klein/groß);
 * normal: Normale der Ellipsenebene. Für die Mundfläche X = L: normal (1, 0, 0), Halbachsen in Y (Breite) bzw. Z (Höhe).
 */
export function dxfEllipse(center, major, ratio, layer, normal = [0, 0, 1]) {
  return `0\nELLIPSE\n8\n${layer}\n100\nAcDbEllipse\n10\n${num(center[0])}\n20\n${num(center[1])}\n30\n${num(center[2])}\n` +
    `11\n${num(major[0])}\n21\n${num(major[1])}\n31\n${num(major[2])}\n210\n${normal[0]}\n220\n${normal[1]}\n230\n${normal[2]}\n40\n${ratio.toFixed(8)}\n41\n0\n42\n${(2 * Math.PI).toFixed(8)}\n`;
}

export function dxfPoint(x, y, z, layer) {
  return `0\nPOINT\n8\n${layer}\n10\n${num(x)}\n20\n${num(y)}\n30\n${num(z)}\n`;
}

export const dxfDocument = entities => `0\nSECTION\n2\nENTITIES\n${entities.join("")}0\nENDSEC\n0\nEOF\n`;


/**
 * Flansch: Rückseite (X = 0) mit Throat-Öffnung (Quadrat, mit rundem Throat Kreis) und Bohrungen, Vorderseite (X = Dicke) als Außenkreis,
 * Stützrippen (Profil in der Rippenebene und Grundriss) – in der Ebene quer zur Achse (Y = Breite, Z = Höhe). Gemeinsam für alle Bauformen.
 */
function flangeEntities({ s, rt, flange, morph = null, wall = 0, profile = null, fillet = null, edgeR = 0 }) {
  const out = [];
  const X = [1, 0, 0], r = flange.diameter / 2;
  out.push(dxfCircle(0, 0, r, "Flansch", X, 0), dxfCircle(0, 0, r, "Flansch", X, flange.thickness));
  if (morph?.r > 0 || s.round || s.oval) out.push(dxfCircle(0, 0, rt, "Flansch", X, 0));   // runder Throat: Kreis des Treiberausgangs
  else {
    const sq = [[rt, rt], [-rt, rt], [-rt, -rt], [rt, -rt]];
    sq.forEach(([y, z], i) => out.push(dxfLine([0, y, z], [0, ...sq[(i + 1) % 4]], "Flansch")));
  }
  for (const [y, z] of flange.centers) out.push(dxfCircle(y, z, flange.holes.diameter / 2, "Flansch", X, 0));
  // Bohrungen im Konflikt mit der Schale: gleiches Bohrbild, eigener Layer
  for (const [y, z] of flange.conflicts ?? []) out.push(dxfCircle(y, z, flange.holes.diameter / 2, "Flansch_Konflikt", X, 0));
  // Stützrippen: Profil in der Rippenebene (Mittelschnitt) und Grundriss auf der Plattenfläche
  const ribs = flange.ribs && wall > 0 && (profile || s.round || s.oval)
    ? buildShell(s, rt, profile, fillet, wall, flange, edgeR, morph).ribs : null;
  for (const shape of ribs?.shapes ?? []) {
    const { phi, poly } = shape;
    const u = [Math.cos(phi), Math.sin(phi)], v = [-Math.sin(phi), Math.cos(phi)];
    const hw = rho => ribWidth(shape, [rho, flange.thickness], ribs.thickness) / 2;   // verjüngt: Trapez
    const at = ([rho, z], side = 0) => [z, rho * u[0] + side * v[0], rho * u[1] + side * v[1]];
    poly.forEach((p, i) => out.push(dxfLine(at(p), at(poly[(i + 1) % poly.length]), "Flansch_Rippen")));
    const rhoIn = poly[poly.length - 1][0], rhoOut = poly[0][0], zTop = flange.thickness;
    const foot = [[rhoIn, hw(rhoIn)], [rhoOut, hw(rhoOut)], [rhoOut, -hw(rhoOut)], [rhoIn, -hw(rhoIn)]].map(([rho, side]) => at([rho, zTop], side));
    foot.forEach((p, i) => out.push(dxfLine(p, foot[(i + 1) % 4], "Flansch_Rippen")));
  }
  return out;
}

/**
 * Erzeugt den DXF-Text.
 * @param design  { s, rt, hMouth, curve, hypexT, fillet, flange, morph, profile, wall, edgeR, vanes } (profile, wall, edgeR
 *                nur für die Stützrippen am Flansch; vanes: aufgelöste Lamellen; wallRibs: aufgelöste Wandrippen)
 * @param opts    Layer-Auswahl { draufsicht, mundbogen, fokus, seitenprofil, uebergang, flansch }
 */
function buildRadialDXF({ mouthFlange = null, s, rt, hMouth, curve, hypexT, fillet, flange = null, morph = null, profile = null, wall = 0, edgeR = 0, vanes = null, wallRibs = null }, opts) {
  const out = [];
  const mirrored = fn => [1, -1].forEach(fn);

  if (opts.draufsicht) {
    const trak = traktrixPoints(s, TRAKTRIX_FIT_POINTS);
    const klo = clothoidPoints(s, CLOTHOID_FIT_POINTS);
    // Kreisbogen als exakter ARC (Mittelpunkt von der Wand zur Krümmungsseite, Winkel in Grad gegen den Uhrzeigersinn)
    const arc = s.clothoid?.kind === "arc" ? (() => {
      const c = s.clothoid, R = 1 / c.kappa0;
      return { cz: c.start[1] - R * Math.sin(c.theta0), cx: c.start[0] + R * Math.cos(c.theta0), R, a0: c.theta0 * 180 / Math.PI - 90, a1: s.alpha2 * 180 / Math.PI - 90 };
    })() : null;
    mirrored(sign => {
      if (trak.length > 1) out.push(dxfSpline(trak.map(([x, z]) => [z, sign * x]), "Draufsicht_Traktrix"));
      if (arc) out.push(sign > 0 ? dxfArc(arc.cz, arc.cx, arc.R, arc.a0, arc.a1, "Draufsicht_Kreisbogen") : dxfArc(arc.cz, -arc.cx, arc.R, -arc.a1, -arc.a0, "Draufsicht_Kreisbogen"));
      else if (klo.length > 1) out.push(dxfSpline(klo.map(([x, z]) => [z, sign * x]), "Draufsicht_Klothoide"));
      out.push(dxfLine([s.zTrans, sign * s.xTrans], [s.zMouth, sign * s.xMouth], "Draufsicht_Gerade"));
    });
    // Lamellen: Umriss jeder Platte in der Draufsicht (Seitenlinien und Stirnen entlang der Wellenfronten)
    if (vanes?.ok && !s.round) {
      for (const center of vanes.paths) {
        const { left, right } = vaneOutline(center, vanes.widths[vanes.paths.indexOf(center)]);
        const box = [...left, ...right.slice().reverse()].map(([x, z]) => [z, x]);   // DXF der Draufsicht: [z, x]
        box.forEach((p, i) => out.push(dxfLine(p, box[(i + 1) % box.length], "Draufsicht_Lamellen")));
      }
    }
    // Wandrippen auf Deckel/Boden: Umriss in der Draufsicht, Zylinder als Kreise (Außen, Bohrung)
    if (wallRibs && !s.round) {
      const { ribs, bosses } = wallRibOutlines(wallRibs);
      for (const { left, right } of ribs) {
        const box = [...left, ...right.slice().reverse()].map(([x, z]) => [z, x]);
        box.forEach((p, i) => out.push(dxfLine(p, box[(i + 1) % box.length], "Draufsicht_Wandrippen")));
      }
      for (const { center: [x, z], r, bore } of bosses) {
        out.push(dxfCircle(z, x, r, "Draufsicht_Wandrippen"));
        if (bore > 0) out.push(dxfCircle(z, x, bore, "Draufsicht_Wandrippen"));
      }
    }
  }
  if (opts.mundbogen) {
    const a = s.alpha2 * 180 / Math.PI;
    out.push(dxfArc(s.zFocus, 0, s.arcR, -a, a, "Mundbogen"));
  }
  if (opts.fokus) out.push(dxfPoint(s.zFocus, 0, 0, "Fokus"));

  if (opts.seitenprofil && !s.round) {
    // Mit Verrundung endet der Throat an T1, die Aufweitung beginnt an T2, dazwischen ein ARC
    const throatEnd = fillet ? fillet.zT1 : flareStart(s);
    const zFrom = fillet ? fillet.zT2 : (hasThroatSection(s) ? flareStart(s) : 0);
    const profile = makeProfile(s, rt, hMouth, curve, hypexT);
    const flare = linspace(zFrom, s.zApex, FLARE_FIT_POINTS).map(z => [z, profile(z)]);
    if (fillet?.kind === "clothoid") {
      // Klothoiden-Verrundung: Spline durch Punkte der Tabelle, beide Seiten
      const n = fillet.zs.length, pts = Array.from({ length: 41 }, (_, k) => Math.round((n - 1) * k / 40)).map(i => [fillet.zs[i], fillet.hs[i]]);
      mirrored(sign => out.push(dxfSpline(pts.map(([z, h]) => [z, 0, sign * h]), "Seitenprofil_Verrundung")));
    } else if (fillet) {
      const a2 = Math.atan2(fillet.hT2 - fillet.hc, fillet.zT2 - fillet.zc) * 180 / Math.PI;   // −90° … 0°
      out.push(dxfArc(fillet.zc,  fillet.hc, fillet.R, 270, 360 + a2, "Seitenprofil_Verrundung", [0, -1, 0]));
      out.push(dxfArc(fillet.zc, -fillet.hc, fillet.R, -a2, 90,       "Seitenprofil_Verrundung", [0, -1, 0]));
    }
    if (hasThroatSection(s)) {
      mirrored(sign => out.push(dxfLine([0, 0, sign * rt], [throatEnd, 0, sign * rt], "Seitenprofil_Throat")));
    }
    mirrored(sign => {
      const pts3d = flare.map(([z, h]) => [z, 0, sign * h]);
      out.push(curve === "linear"
        ? dxfLine(pts3d[0], pts3d[pts3d.length - 1], "Seitenprofil_Flare")
        : dxfSpline(pts3d, "Seitenprofil_Flare"));
    });
  }

  if (opts.uebergang && hasTraktrix(s)) {
    // rundes Horn: nur das Profil (Längsschnitt), kein Seitenprofil
    const points = s.round ? [
      [0, rt, 0], [s.zTrans, s.xTrans, 0],
      ...(hasClothoid(s) ? [[s.clothoid.start[1], s.clothoid.start[0], 0]] : []),
      [s.zMouth, s.xMouth, 0],
    ] : [
      [0, rt, 0], [s.zTrans, s.xTrans, 0],                 // Draufsicht: Throat, Eingang → gerade Wand
      ...(hasClothoid(s) ? [[s.clothoid.start[1], s.clothoid.start[0], 0]] : []),   // Traktrix → Klothoide
      [0, 0, rt], [flareStart(s), 0, rt],                   // Seitenprofil: Throat, Throat → Aufweitung
      ...(fillet ? [[fillet.zT1, 0, rt], [fillet.zT2, 0, fillet.hT2]] : []),   // Tangentenpunkte der Verrundung
      [s.zMouth, s.xMouth, 0], [s.zApex, 0, hMouth / 2],   // Mund
    ];
    // jeweils beide Seiten: Draufsicht spiegelt y, Seitenprofil spiegelt z
    for (const [x, y, z] of points) mirrored(sign => out.push(dxfPoint(x, sign * y, sign * z, "Uebergang")));
  }
  if (opts.flansch && flange) out.push(...flangeEntities({ s, rt, flange, morph, wall, profile, fillet, edgeR }));
  if (opts.flansch && mouthFlange) out.push(...mouthFlangeEntities(mouthFlange));   // rundes Horn
  return dxfDocument(out);
}


/** Rechteck mit gerundeten Ecken in der Ebene X = x: halbe Breite a (Y), halbe Höhe b (Z), Eckradius r; Geraden als LINE, Ecken als ARC. */
function roundedRectangle(a, b, r, x, layer) {
  const line = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-9 ? [dxfLine([x, ...p], [x, ...q], layer)] : [];
  const corners = r > 1e-9 ? [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]]
    .map(([sy, sz, start]) => dxfArc(sy * (a - r), sz * (b - r), r, start, start + 90, layer, [1, 0, 0], x)) : [];
  return [
    ...[1, -1].flatMap(sign => line([sign * a, -(b - r)], [sign * a, b - r])),
    ...[1, -1].flatMap(sign => line([-(a - r), sign * b], [a - r, sign * b])),
    ...corners,
  ];
}

/**
 * Mundflansch: Umriss an Vorder- und Rückseite (X = const), Löcher an beiden Seiten, Senkungen an der Vorderseite; Löcher, die nicht in den
 * Ring passen, auf eigenem Layer.
 */
function mouthFlangeEntities(m) {
  const X = [1, 0, 0], layer = "Mundflansch";
  const out = [...roundedRectangle(m.halfW, m.halfH, m.radius, m.z0, layer), ...roundedRectangle(m.halfW, m.halfH, m.radius, m.z1, layer)];
  for (const [y, z] of m.holes) {
    out.push(dxfCircle(y, z, m.holeD / 2, layer, X, m.z0), dxfCircle(y, z, m.holeD / 2, layer, X, m.z1 - m.sinkDepth));
    if (m.sinkD) out.push(dxfCircle(y, z, m.sinkD / 2, layer, X, m.z1));
  }
  for (const [y, z] of m.conflicts) out.push(dxfCircle(y, z, Math.max(m.holeD, m.sinkD) / 2, "Mundflansch_Konflikt", X, m.z1));
  return out;
}

/**
 * DXF der ovalen und der rechteckigen Form: beide Profile (Halbachse a(z) in der XY-Ebene, b(z) in der XZ-Ebene, je beide Seiten), Mundfläche als Ellipse in der
 * Ebene X = L, Throat-Kreis, Schalen-Umrisse samt Stirnflächen, Flansch (wie die anderen Bauformen) und Konstruktionspunkte. Layer:
 * Profil_Horizontal, Profil_Vertikal, Mund, Hals, Schale_Horizontal, Schale_Vertikal, Schale_Stirn, Flansch, Flansch_Konflikt, Flansch_Rippen, Punkte.
 */
function buildOvalDXF({ s, rt, mouthFlange = null, flange = null, wall = 0, edgeR = 0, morph = null, profile = null, fillet = null }, opts = ALL_LAYERS) {
  const out = [], mirrored = fn => [1, -1].forEach(fn);
  const { h: ch, v: cv } = curvesOf(s), L = s.L;
  // Profilkurve als Spline (Gerade für Konus; bei Traktrix + gerade Wand Spline bis zum Ende der Traktrix, dann Gerade)
  const curveEntities = (curve, family, layer, place) => {
    const at = z => place(z, curve.r(z));
    const spline = (z0, z1, n) => dxfSpline(linspace(z0, z1, n).map(at), layer);
    if (family === "conic") return [dxfLine(at(0), at(L), layer)];
    if (family === "tractrixStraight") {
      const lt = Math.min(curve.params.Lt, L);
      return [...(lt > 1e-6 ? [spline(0, lt, TRAKTRIX_FIT_POINTS)] : []), ...(lt < L - 1e-6 ? [dxfLine(at(lt), at(L), layer)] : [])];
    }
    return [spline(0, L, FLARE_FIT_POINTS)];
  };
  if (opts.draufsicht) mirrored(sign => out.push(...curveEntities(ch, s.h.family, "Profil_Horizontal", (z, r) => [z, sign * r, 0])));
  if (opts.seitenprofil) mirrored(sign => out.push(...curveEntities(cv, s.v.family, "Profil_Vertikal", (z, r) => [z, 0, sign * r])));
  if (opts.mundbogen) {
    if (s.box) out.push(...roundedRectangle(s.xMouth, s.yMouth, s.box.r, L, "Mund"));
    else {
      const wide = s.xMouth >= s.yMouth;
      out.push(dxfEllipse([L, 0, 0], wide ? [0, s.xMouth, 0] : [0, 0, s.yMouth], wide ? s.yMouth / s.xMouth : s.xMouth / s.yMouth, "Mund", [1, 0, 0]));
    }
    out.push(dxfCircle(0, 0, rt, "Hals", [1, 0, 0], 0));
  }
  // Schale: Außenumrisse der beiden Hauptschnitte ab der Flanschebene bis zur Stirnfläche, dazu die Linien der Stirnflächen am Throat und am Mund
  if (wall > 0 && opts.seitenprofil) {
    const zStart = flange ? flange.thickness : 0, outline = ovalShellOutline(s, wall, zStart);
    for (const [pts, curve, layer, place] of [
      [outline.h, ch, "Schale_Horizontal", (z, r) => [z, r, 0]], [outline.v, cv, "Schale_Vertikal", (z, r) => [z, 0, r]],
    ]) mirrored(sign => {
      const q = (z, r) => place(z, sign * r);
      out.push(dxfSpline(pts.map(([r, z]) => q(z, r)), layer));
      const [r0, z0] = pts[0], [r1, z1] = pts[pts.length - 1];
      out.push(dxfLine(q(z0, r0), q(z0, curve.r(z0)), "Schale_Stirn"), dxfLine(q(z1, r1), q(L, curve.r(L)), "Schale_Stirn"));
    });
  }
  if (opts.flansch && flange) out.push(...flangeEntities({ s, rt, flange, morph, wall, profile, fillet, edgeR }));
  if (opts.flansch && mouthFlange) out.push(...mouthFlangeEntities(mouthFlange));
  if (opts.uebergang) {
    const pt = (x, y, z) => out.push(dxfPoint(x, y, z, "Punkte"));
    mirrored(sign => {
      pt(0, sign * rt, 0); pt(0, 0, sign * rt);                                  // Hals
      pt(L, sign * s.xMouth, 0); pt(L, 0, sign * s.yMouth);                      // Mund
      if (s.h.family === "tractrixStraight" && ch.params.Lt > 0 && ch.params.Lt < L) pt(ch.params.Lt, sign * ch.r(ch.params.Lt), 0);   // Ende der Traktrix
      if (s.v.family === "tractrixStraight" && cv.params.Lt > 0 && cv.params.Lt < L) pt(cv.params.Lt, 0, sign * cv.r(cv.params.Lt));
    });
  }
  return dxfDocument(out);
}

/** DXF der Konstruktionskurven; die ovale Form hat eigene Layer (buildOvalDXF), alle anderen Bauformen die Draufsicht-/Seitenprofil-Layer. */
export const buildDXF = (design, opts) => design.s.oval ? buildOvalDXF(design, opts) : buildRadialDXF(design, opts);

/** Alle Kurven und Punkte (Layer); der Export schreibt immer alles, die Layer bleiben zum Ein-/Ausblenden im CAD. */
export const ALL_LAYERS = { draufsicht: true, mundbogen: true, fokus: true, seitenprofil: true, uebergang: true, flansch: true };

export function exportDXF(design) {
  const { s, rt } = design;
  const fname = s.oval ? `radialhorn_${s.box ? "rechteck" : "oval"}_L${Math.round(s.L)}_T${(rt * 2).toFixed(0)}mm.dxf`
    : `radialhorn_${s.round ? "rund_" : ""}${Math.round(s.openingAngle)}deg_L${Math.round(design.L)}_T${(rt * 2).toFixed(0)}mm.dxf`;
  return downloadFile(() => buildDXF(design, ALL_LAYERS), fname, "application/dxf");
}
