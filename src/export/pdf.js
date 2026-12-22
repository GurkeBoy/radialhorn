// PDF-Datenblatt: maßstäbliche Zeichnungen (Draufsicht, Seitenriss) und Kennwerte als
// HTML, das in einem neuen Fenster geöffnet und über den Druckdialog als PDF gespeichert
// wird. Die Hut-Spitze der Raumecke wird nicht gezeichnet; Längenmaße zeigen deshalb die
// gezeichnete Strecke, L steht in den Kennwerten.
import {
  hasTraktrix, entrancePoints, linearWallPoints, mouthArea, verticalMouthAngle, flareStart, hasThroatSection,
} from "../horn-math.js";
import { LANGUAGES, translate } from "../i18n.js";
import { FONT_CSS_EMBEDDED } from "../fonts.js";
import { shellPlanOutline, shellProfileOutline, flangeSectionOutline } from "../horn-mesh.js";
import { linspace, svgPath, clipFromZ, fmtLength } from "../utils.js";
import { vaneOutline } from "../vanes.js";
import { wallRibOutlines } from "../wall-ribs.js";
import { curvesOf } from "../oval.js";
import { ovalShellOutline } from "../oval-mesh.js";
import { downloadFile } from "./download.js";

const SCALES = [1, 2, 5, 10, 20, 50];
const SHEET_MM = 170;             // verfügbare Zeichnungsbreite auf A4
const C = { dim: "#7c5cff", dimText: "#5a4bbf", line: "#1a1a24", axis: "#c8c8d0", arc: "#7c5cff", cut: "#ececf2" };

/** Kontur der Draufsicht (rechte Hälfte) als Punkte [x, z]: Eingang (Traktrix, Klothoide), gerade Wand. */
function planOutline(s) {
  const trak = entrancePoints(s, 500, 100);
  const wall = linearWallPoints(s, 50);
  return trak.length ? [...trak, ...wall.slice(1)] : wall;
}

/** Kontur des Seitenrisses (obere Hälfte) als Punkte [z, h]. */
function sideOutline(s, rt, profile, fillet) {
  if (fillet) return [[0, rt], ...linspace(fillet.zT1, s.zApex, 500).map(z => [z, profile(z)])];
  const throat = hasThroatSection(s) ? [[0, rt], [flareStart(s), rt]] : [];
  return [...throat, ...linspace(hasThroatSection(s) ? flareStart(s) : 0, s.zApex, 500).map(z => [z, profile(z)])];
}

/**
 * Schnittflächen von Schale und Flansch (rechte Hälfte) als Polygone [halbe Breite, z].
 * inner = Innenkontur von z = 0 bis zum Mund, outer = Außenkontur der Schale ab zShell.
 */
function cutSections(inner, outer, flange) {
  const zShell = flange ? flange.thickness : 0;
  const shell = [...clipFromZ(inner, zShell), ...[...outer].reverse()];
  return flange ? [shell, flangeSectionOutline(inner, flange.diameter / 2, flange.thickness)] : [shell];
}

/** Schnitt des Mundflanschs (rechte Hälfte) als Polygon [halbe Breite, z]; rAt: Innenwand r(z), half: Halbmaß des Umrisses in diesem Schnitt. */
const mouthFlangeSection = (m, rAt, half) => [...linspace(m.z0, m.z1, 24).map(z => [rAt(z), z]), [half, m.z1], [half, m.z0]];

/** Halbe Breite der Innenkontur [[x, z]] an der Stelle z. */
function xAt(contour, z) {
  const i = Math.max(1, contour.findIndex(p => p[1] >= z));
  const [[xa, za], [xb, zb]] = [contour[i - 1], contour[i]];
  return zb > za ? xa + (xb - xa) * Math.min(1, (z - za) / (zb - za)) : xb;
}

/** Kennwertzeilen des Mundflanschs. */
const mouthFlangeRows = (m, tr) => !m ? [] : [
  [tr("mouthFlange.title"), `${(2 * m.halfW).toFixed(0)} × ${(2 * m.halfH).toFixed(0)} × ${fmtLength(m.thickness)} mm, R ${m.radius.toFixed(0)}`],
  [tr("pdf.mouthHoles"), `${m.holes.length} × Ø ${m.holeD}` + (m.sinkD ? ` (${tr("pdf.sink")} Ø ${fmtLength(m.sinkD)}, 90°)` : "")],
  [tr("pdf.cutout"), `≥ ${Math.ceil(2 * m.backHalfW)} × ${Math.ceil(2 * m.backHalfH)} mm`],
];

/** Bemaßungs-Primitive in Zeichnungseinheiten (mm) für einen Maßstab. */
function dimensioning(massstab) {
  const ts = massstab * 2.4, tick = massstab * 1.2;
  const line = (x1, y1, x2, y2, w = 0.25) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${C.dim}" stroke-width="${w}"/>`;
  const f = v => v.toFixed(2);

  const dimH = (x1, x2, y, label, below) => `
    ${line(x1, y, x2, y)}
    ${line(x1, y - tick, x1, y + tick)}
    ${line(x2, y - tick, x2, y + tick)}
    <text x="${(x1 + x2) / 2}" y="${y + (below ? ts * 1.1 : -ts * 0.5)}" font-size="${ts}" fill="${C.dimText}" text-anchor="middle" font-family="'DM Mono', monospace">${label}</text>`;

  const dimV = (y1, y2, x, label, right) => {
    const tx = x + (right ? ts * 0.6 : -ts * 0.6), my = (y1 + y2) / 2;
    return `
    ${line(x, y1, x, y2)}
    ${line(x - tick, y1, x + tick, y1)}
    ${line(x - tick, y2, x + tick, y2)}
    <text x="${tx}" y="${my}" font-size="${ts}" fill="${C.dimText}" text-anchor="${right ? "start" : "end"}" dominant-baseline="middle" font-family="'DM Mono', monospace" transform="rotate(-90 ${tx} ${my})">${label}</text>`;
  };

  // Schräge Bemaßung parallel zur Strecke; offset positiv = links von (x1,y1) → (x2,y2)
  const dimParallel = (x1, y1, x2, y2, offset, label) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 0.01) return "";
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const nx = uy, ny = -ux;
    const d1x = x1 + nx * offset, d1y = y1 + ny * offset;
    const d2x = x2 + nx * offset, d2y = y2 + ny * offset;
    let angle = Math.atan2(uy, ux) * 180 / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle < -90) angle += 180;
    const tx = (d1x + d2x) / 2 + nx * ts * 0.9, ty = (d1y + d2y) / 2 + ny * ts * 0.9;
    const sg = Math.sign(offset || 1) * 0.8;
    return `
    ${line(f(x1 + nx * sg), f(y1 + ny * sg), f(d1x + nx * sg), f(d1y + ny * sg), 0.15)}
    ${line(f(x2 + nx * sg), f(y2 + ny * sg), f(d2x + nx * sg), f(d2y + ny * sg), 0.15)}
    ${line(f(d1x), f(d1y), f(d2x), f(d2y))}
    ${line(f(d1x - uy * tick), f(d1y + ux * tick), f(d1x + uy * tick), f(d1y - ux * tick))}
    ${line(f(d2x - uy * tick), f(d2y + ux * tick), f(d2x + uy * tick), f(d2y - ux * tick))}
    <text x="${f(tx)}" y="${f(ty)}" font-size="${ts}" fill="${C.dimText}" text-anchor="middle" dominant-baseline="central" font-family="'DM Mono', monospace" transform="rotate(${angle.toFixed(1)} ${f(tx)} ${f(ty)})">${label}</text>`;
  };

  return { dimH, dimV, dimParallel };
}

/**
 * Erzeugt das HTML des Datenblatts.
 * @param design  { s, rt, L, hMouth, curve, hypexT, fillet, profile,
 *                  showRaumecke, showWandstaerke, wandstaerke, wall?, flange? }
 *                  wall > 0: Schnitt durch die Schale (und den Flansch) in beiden Zeichnungen
 * @param opts    { draufsicht, mundbogen, fokus, seitenprofil, bemassung }
 */
export function buildDatasheet(design, opts, date = new Date(), lang = "de") {
  if (design.s.oval) return buildOvalDatasheet(design, opts, date, lang);
  const tr = (key, params) => translate(lang, key, params);
  const { s, rt, L, hMouth, curve, hypexT, fillet, profile, morph, showRaumecke, showWandstaerke, wandstaerke } = design;
  const wall = design.wall ?? 0, flange = wall > 0 ? design.flange ?? null : null;
  const vanes = !s.round && design.vanes?.ok ? design.vanes : null;
  const wallRibs = !s.round && !design.wallRibs?.mantle ? design.wallRibs ?? null : null;
  const ribDraw = wallRibOutlines(wallRibs);
  const trakOn = hasTraktrix(s);
  const round = !!s.round;   // rundes Horn: nur ein Längsschnitt (das Draufsicht-Profil), kein Seitenriss
  const wallPts = planOutline(s);
  const profPts = round ? [] : sideOutline(s, rt, profile, fillet);
  const halfMundB = Math.max(...wallPts.map(p => p[0]));
  const zShell = flange ? flange.thickness : 0;
  const planOuter = wall > 0 ? shellPlanOutline(s, rt, wall, zShell) : null;
  const profOuter = wall > 0 && !round ? shellProfileOutline(s, rt, profile, wall, zShell) : null;
  const flangeHalf = flange ? flange.diameter / 2 : 0;
  const mouthFlange = wall > 0 ? design.mouthFlange ?? null : null;
  const maxX = Math.max(halfMundB, mouthFlange?.halfW ?? 0, flangeHalf, planOuter ? planOuter[planOuter.length - 1][0] : 0) * 2;
  const maxZ = s.zApex;
  const profMaxH = round ? 0 : Math.max(...profPts.map(p => p[1]), flangeHalf, profOuter ? profOuter[profOuter.length - 1][0] : 0) * 2;

  const massstab = SCALES.find(sc => Math.max(maxX, maxZ, profMaxH) / sc <= SHEET_MM) || 100;
  const mm2px = 96 / 25.4 / massstab;
  const { dimH, dimV, dimParallel } = dimensioning(massstab);
  const path = (pts, color, width = 0.5) => `<path d="${svgPath(pts, 2)}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
  // Schnittflächen (Schale, Flansch): hell gefüllt, dünn umrandet, beide Seiten
  const cuts = (polys, map) => polys.flatMap(poly => [1, -1].map(sign =>
    `<path d="${svgPath(poly.map(([a, z]) => map(sign * a, z)), 2)} Z" fill="${C.cut}" stroke="${C.line}" stroke-width="0.3"/>`)).join("");
  const svg = (w, h, body) =>
    `<svg width="${w * mm2px}px" height="${h * mm2px}px" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
  const dimPad = massstab * 14;
  const mundB = (halfMundB * 2).toFixed(0);   // Innenmaß, ohne Schale

  // ── Draufsicht ──────────────────────────────────────────────────
  const dsTopPad = massstab * 8;
  const dsW = maxX + 20 + dimPad * 2, dsH = maxZ + dsTopPad + dimPad;
  const dsOX = dsW / 2, dsOY = dsTopPad;
  const arcPts = linspace(-s.alpha2, s.alpha2, 60)
    .map(a => [dsOX + s.arcR * Math.sin(a), dsOY + s.zFocus + s.arcR * Math.cos(a)]);
  const dsSVG = svg(dsW, dsH, `
      <line x1="${dsOX}" y1="${dsOY}" x2="${dsOX}" y2="${dsOY + maxZ}" stroke="${C.axis}" stroke-width="0.2" stroke-dasharray="3 2"/>
      ${opts.draufsicht && planOuter ? cuts(cutSections(wallPts, planOuter, flange), (x, z) => [dsOX + x, dsOY + z]) : ""}
      ${opts.draufsicht && mouthFlange ? cuts([mouthFlangeSection(mouthFlange, z => xAt(wallPts, z), mouthFlange.halfW)], (x, z) => [dsOX + x, dsOY + z]) : ""}
      ${opts.draufsicht ? [1, -1].map(sign => path(wallPts.map(([x, z]) => [dsOX + sign * x, dsOY + z]), C.line)).join("") : ""}
      ${opts.draufsicht ? ribDraw.ribs.map(({ left, right }) => `<path d="${svgPath([...left, ...right.slice().reverse()].map(([x, z]) => [dsOX + x, dsOY + z]), 2)}Z" fill="none" stroke="${C.line}" stroke-width="0.15" stroke-dasharray="1 0.6"/>`).join("")
        + ribDraw.bosses.map(({ center: [x, z], r, bore }) => `<circle cx="${(dsOX + x).toFixed(2)}" cy="${(dsOY + z).toFixed(2)}" r="${r.toFixed(2)}" fill="none" stroke="${C.line}" stroke-width="0.15"/>`
          + (bore > 0 ? `<circle cx="${(dsOX + x).toFixed(2)}" cy="${(dsOY + z).toFixed(2)}" r="${bore.toFixed(2)}" fill="none" stroke="${C.line}" stroke-width="0.15"/>` : "")).join("") : ""}
      ${opts.draufsicht && vanes ? vanes.paths.map((p, i) => { const { left, right } = vaneOutline(p, vanes.widths[i]); return `<path d="${svgPath([...left, ...right.slice().reverse()].map(([x, z]) => [dsOX + x, dsOY + z]), 2)}Z" fill="${C.line}" stroke="${C.line}" stroke-width="0.2"/>`; }).join("") : ""}
      ${opts.mundbogen ? path(arcPts, C.arc) : ""}
      ${opts.fokus ? `<circle cx="${dsOX}" cy="${dsOY + s.zFocus}" r="0.7" fill="${C.arc}"/>` : ""}
      ${opts.bemassung ? [
        dimH(dsOX - rt, dsOX + rt, dsOY - massstab * 5, "Ø" + (rt * 2).toFixed(1), false),
        dimH(dsOX - halfMundB, dsOX + halfMundB, dsOY + maxZ + massstab * 5, mundB, true),
        dimV(dsOY, dsOY + maxZ, dsOX - halfMundB - dimPad * 0.5, s.zApex.toFixed(0), false),
        trakOn ? dimV(dsOY, dsOY + s.zInnerApex, dsOX + halfMundB + dimPad * 0.5, s.zInnerApex.toFixed(0), true) : "",
        dimParallel(dsOX - s.xMouth, dsOY + s.zMouth, dsOX - s.xTrans, dsOY + s.zTrans, massstab * 5, (s.arcR - s.rInner).toFixed(0)),
        planOuter && !mouthFlange ? (([xE, zE]) => dimParallel(dsOX + xE, dsOY + zE, dsOX + s.xMouth, dsOY + s.zMouth, massstab * 5, wall + ""))(planOuter[planOuter.length - 1]) : "",
      ].join("") : ""}`);

  // ── Seitenriss ──────────────────────────────────────────────────
  const spLeftPad = massstab * 8;
  const spW = maxZ + spLeftPad + dimPad, spH = profMaxH + 20 + dimPad * 2;
  const spOX = spLeftPad, spOY = spH / 2;
  const spZStart = hasThroatSection(s) ? flareStart(s) : 0;
  const spTopY = spOY - profMaxH / 2 - massstab * 5;
  const spSVG = round ? "" : svg(spW, spH, `
      <line x1="${spOX}" y1="${spOY}" x2="${spOX + maxZ}" y2="${spOY}" stroke="${C.axis}" stroke-width="0.2" stroke-dasharray="3 2"/>
      ${opts.seitenprofil && profOuter ? cuts(cutSections(profPts.map(([z, h]) => [h, z]), profOuter, flange), (h, z) => [spOX + z, spOY - h]) : ""}
      ${opts.seitenprofil ? [1, -1].map(sign => path(profPts.map(([z, h]) => [spOX + z, spOY - sign * h]), C.line)).join("") : ""}
      ${opts.bemassung ? [
        dimV(spOY - hMouth / 2, spOY + hMouth / 2, spOX + maxZ + massstab * 5, hMouth + "", true),
        wall > 0 ? dimV(spOY - hMouth / 2 - wall, spOY - hMouth / 2, spOX + maxZ + massstab * 5, wall + "", true) : "",
        dimV(spOY - rt, spOY + rt, spOX - massstab * 5, "Ø" + (rt * 2).toFixed(1), false),
        dimH(spOX, spOX + maxZ, spOY + profMaxH / 2 + massstab * 8, s.zApex.toFixed(0), true),
        hasThroatSection(s) ? dimH(spOX, spOX + flareStart(s), spTopY, flareStart(s).toFixed(0), false) : "",
        dimH(spOX + spZStart, spOX + s.zApex, spTopY, (s.zApex - spZStart).toFixed(0), false),
      ].join("") : ""}`);

  // ── Kennwerte ───────────────────────────────────────────────────
  const kv = round ? [
    [tr("pdf.openingAngle"),   s.openingAngle + " °"],
    [tr("pdf.length"),         fmtLength(L) + " mm " + tr("geometry.lengthFromThroat")],
    [tr("pdf.tractrixLength"), s.Lt.toFixed(0) + " mm"],
    [tr("pdf.throat"),         (rt * 2).toFixed(1) + " mm"],
    [tr("pdf.mouthDiameter"),  mundB + " mm"],
    [tr("pdf.mouthArea"),      (mouthArea(s, 0) / 1e6).toFixed(4) + " m²"],
    [tr("pdf.arcRadius"),      s.arcR.toFixed(1) + " mm"],
    [tr("pdf.wall"),           showWandstaerke ? wandstaerke + " mm" : "–"],
    ...(flange?.ribs ? [[tr("pdf.ribs"), tr(flange.ribs.end != null ? "pdf.ribsValueTaper" : "pdf.ribsValue", { n: flange.holes.count, w: flange.ribs.thickness, r: flange.ribs.end?.rim, s: flange.ribs.end?.tip, l: flange.ribs.length })]] : []),
    ...mouthFlangeRows(mouthFlange, tr),
  ] : [
    [tr("pdf.openingHoriz"),   s.openingAngle + " °"],
    [tr("pdf.openingVert"),    verticalMouthAngle(s, profile).toFixed(1) + " °"],
    [tr("pdf.length"),         fmtLength(L) + " mm " + tr(showRaumecke ? "geometry.lengthFromCorner" : "geometry.lengthFromFlange")],
    [tr("pdf.tractrixLength"), s.Lt.toFixed(0) + " mm"],
    [tr("pdf.throat"),         (rt * 2).toFixed(1) + " mm"],
    [tr("pdf.mouthWidth"),     mundB + " mm"],
    [tr("pdf.mouthHeight"),    hMouth + " mm"],
    [tr("pdf.mouthArea"),      (mouthArea(s, hMouth, morph) / 1e6).toFixed(4) + " m²"],
    [tr("pdf.arcRadius"),      s.arcR.toFixed(1) + " mm"],
    [tr("pdf.flare"),          tr("profile." + curve) + (curve === "hypex" ? ` (T=${hypexT})` : "")],
    [tr("pdf.fillet"),         !fillet ? "–" : fillet.kind === "clothoid" ? tr("pdf.filletClothoid", { l: fillet.length.toFixed(1) }) : "R " + fillet.R.toFixed(1) + " mm"],
    ...(s.clothoid ? [[tr("pdf.blend"), s.clothoid.kind === "arc" ? tr("pdf.blendArc", { r: (1 / s.clothoid.kappa0).toFixed(1) }) : tr("pdf.blendClothoid", { l: s.clothoid.length.toFixed(1) })]] : []),
    [tr("pdf.corner"),         showRaumecke ? tr("pdf.yes") : tr("pdf.no")],
    [tr("pdf.wall"),           showWandstaerke ? wandstaerke + " mm" : "–"],
    ...(flange?.ribs ? [[tr("pdf.ribs"), tr(flange.ribs.end != null ? "pdf.ribsValueTaper" : "pdf.ribsValue", { n: flange.holes.count, w: flange.ribs.thickness, r: flange.ribs.end?.rim, s: flange.ribs.end?.tip, l: flange.ribs.length })]] : []),
    ...(vanes ? [[tr("pdf.vanes"), tr("pdf.vanesValue", { n: vanes.count, t: vanes.thickness, z0: vanes.atThroat ? "0" : vanes.zStart.toFixed(0), z1: vanes.zEnd.toFixed(0), sectors: vanes.count + 1 })]] : []),
    ...(wallRibs ? [[tr("pdf.wallRibs"), tr("pdf.wallRibsValue", { n: wallRibs.ribs.length, t: wallRibs.thickness, h: wallRibs.height, b: wallRibs.bosses.length })]] : []),
  ];
  const kvRows = kv.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("");

  const body = `${opts.draufsicht || opts.mundbogen || opts.fokus ? `<div class="section-label">${tr(round ? "pdf.sectionView" : "pdf.topView")}</div>
        <div class="drawing">${dsSVG}</div>` : ""}
        ${opts.seitenprofil && !round ? `<div class="section-label">${tr("pdf.sideView")}</div>
        <div class="drawing">${spSVG}</div>` : ""}`;
  return sheetHtml({ tr, lang, date, massstab, kvRows, body, accent: opts.accent });
}


/**
 * Datenblatt der ovalen Form: zwei maßstäbliche Längsschnitte (horizontales und vertikales Profil, je mit Schale und Flansch im Schnitt) und
 * die Kennwerte; Maße: Hals, Mundbreite bzw. -höhe, Länge L, mit Wand deren Dicke.
 */
function buildOvalDatasheet(design, opts, date, lang) {
  const tr = (key, params) => translate(lang, key, params);
  const { s, rt, L } = design;
  const wall = design.wall ?? 0, flange = wall > 0 ? design.flange ?? null : null;
  const { h: ch, v: cv } = curvesOf(s);
  const zShell = flange ? flange.thickness : 0;
  const outline = wall > 0 ? ovalShellOutline(s, wall, zShell) : null;
  const flangeHalf = flange ? flange.diameter / 2 : 0;
  const mouthFlange = wall > 0 ? design.mouthFlange ?? null : null;
  const plateHalf = axis => !mouthFlange ? 0 : axis === "h" ? mouthFlange.halfW : mouthFlange.halfH;
  const rMax = axis => Math.max(axis === "h" ? s.xMouth : s.yMouth, plateHalf(axis), rt, flangeHalf, ...(outline?.[axis] ?? []).map(p => p[0]));
  const massstab = SCALES.find(sc => Math.max(L, 2 * rMax("h"), 2 * rMax("v")) / sc <= SHEET_MM) || 100;
  const mm2px = 96 / 25.4 / massstab;
  const { dimH, dimV } = dimensioning(massstab);
  const path = (pts, color, width = 0.5) => `<path d="${svgPath(pts, 2)}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
  const cuts = (polys, map) => polys.flatMap(poly => [1, -1].map(sign =>
    `<path d="${svgPath(poly.map(([a, z]) => map(sign * a, z)), 2)} Z" fill="${C.cut}" stroke="${C.line}" stroke-width="0.3"/>`)).join("");
  const svg = (w, h, inner) => `<svg width="${w * mm2px}px" height="${h * mm2px}px" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
  const dimPad = massstab * 14;

  // Längsschnitt einer Achse: z waagerecht (Throat links), Halbmaß senkrecht, gespiegelt
  const section = (curve, axis, mouthHalf) => {
    const half = rMax(axis), W = L + massstab * 8 + dimPad, H = 2 * half + massstab * 8 + dimPad * 1.6;
    const ox = massstab * 8, oy = massstab * 4 + half;
    const inner = linspace(0, L, 300).map(z => [curve.r(z), z]);
    const map = (a, z) => [ox + z, oy - a];
    const drawn = [1, -1].map(sign => path(inner.map(([a, z]) => [ox + z, oy - sign * a]), C.line)).join("");
    const mouthLine = path([[ox + L, oy - mouthHalf], [ox + L, oy + mouthHalf]], C.arc, 0.3);
    return svg(W, H, `
      <line x1="${ox - massstab * 3}" y1="${oy}" x2="${ox + L + massstab * 3}" y2="${oy}" stroke="${C.axis}" stroke-width="0.2" stroke-dasharray="3 2"/>
      ${outline ? cuts(cutSections(inner, outline[axis], flange), map) : ""}
      ${mouthFlange ? cuts([mouthFlangeSection(mouthFlange, z => curve.r(z), plateHalf(axis))], map) : ""}
      ${drawn}${mouthLine}
      ${opts.bemassung ? [
        dimV(oy - rt, oy + rt, ox - massstab * 5, "Ø" + (rt * 2).toFixed(1), false),
        dimV(oy - mouthHalf, oy + mouthHalf, ox + L + massstab * 5, (2 * mouthHalf).toFixed(0), true),
        wall > 0 && !mouthFlange ? dimV(oy - outline[axis].at(-1)[0], oy - mouthHalf, ox + L + massstab * 11, Math.abs(outline[axis].at(-1)[0] - mouthHalf).toFixed(1), true) : "",
        mouthFlange ? dimV(oy - plateHalf(axis), oy + plateHalf(axis), ox + L + massstab * 11, (2 * plateHalf(axis)).toFixed(0), true) : "",
        dimH(ox, ox + L, oy + half + massstab * 6, L.toFixed(0), true),
      ].join("") : ""}`);
  };

  const family = spec => tr("oval.family." + spec.family)
    + (spec.family === "tractrixStraight" ? ` (${(2 * spec.angle * 180 / Math.PI).toFixed(0)}°, Lₜ ${spec.Lt.toFixed(0)} mm)` : spec.family === "hypex" ? ` (T=${spec.T})` : "");
  const deg = a => (2 * a * 180 / Math.PI).toFixed(1) + " °";
  const outerW = outline ? 2 * Math.max(...outline.h.map(p => p[0])) : null, outerH = outline ? 2 * Math.max(...outline.v.map(p => p[0])) : null;
  const rimName = s.rim ? tr("oval.rim." + (s.rim.mode === "angle" ? "angle" : s.rim.mode)) + (s.rim.mode === "angle" ? " " + (s.rim.angle * 180 / Math.PI).toFixed(0) + " °" : "") : tr("oval.rim.plane");
  const kv = [
    [tr("pdf.length"),         fmtLength(L) + " mm " + tr("geometry.lengthFromThroat")],
    [tr("pdf.throat"),         (rt * 2).toFixed(1) + " mm"],
    [tr("pdf.mouthWidth"),     (2 * s.xMouth).toFixed(0) + " mm"],
    [tr("pdf.mouthHeight"),    (2 * s.yMouth).toFixed(0) + " mm"],
    [tr("pdf.mouthArea"),      (mouthArea(s, 0) / 1e6).toFixed(4) + " m²"],
    ...(s.box ? [[tr("pdf.boxCorner"), fmtLength(s.box.r) + " mm"]] : []),
    [tr("oval.horizontal"),    family(s.h)],
    [tr("key.ovalAngleH"),     deg(s.throatAngleH) + " / " + deg(s.mouthAngleH)],
    [tr("oval.vertical"),      family(s.v)],
    [tr("key.ovalAngleV"),     deg(s.throatAngleV) + " / " + deg(s.mouthAngleV)],
    [tr("pdf.wall"),           wall > 0 ? wall + " mm" : "–"],
    ...(wall > 0 && !mouthFlange ? [[tr("oval.rim.title"), rimName]] : []),
    ...mouthFlangeRows(mouthFlange, tr),
    ...(outerW ? [[tr("key.outerWidth"), outerW.toFixed(1) + " mm"], [tr("key.outerHeight"), outerH.toFixed(1) + " mm"]] : []),
    ...(flange?.ribs ? [[tr("pdf.ribs"), tr(flange.ribs.end != null ? "pdf.ribsValueTaper" : "pdf.ribsValue", { n: flange.holes.count, w: flange.ribs.thickness, r: flange.ribs.end?.rim, s: flange.ribs.end?.tip, l: flange.ribs.length })]] : []),
  ];
  const kvRows = kv.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("");
  const body = `${opts.draufsicht ? `<div class="section-label">${tr("oval.horizontal")}</div>
        <div class="drawing">${section(ch, "h", s.xMouth)}</div>` : ""}
        ${opts.seitenprofil ? `<div class="section-label">${tr("oval.vertical")}</div>
        <div class="drawing">${section(cv, "v", s.yMouth)}</div>` : ""}`;
  return sheetHtml({ tr, lang, date, massstab, kvRows, body, accent: opts.accent });
}

/** Seitengerüst des Datenblatts: Kopf mit Maßstab und Datum, links die Kennwerte (kvRows), rechts die Zeichnungen (body). */
function sheetHtml({ tr, lang, date, massstab, kvRows, body, accent = "#c83e2b" }) {
  return `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"><title>${tr("pdf.docTitle")}</title>
<style>
  ${FONT_CSS_EMBEDDED}
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; }
  body { font-family: 'DM Mono', ui-monospace, monospace; color: ${C.line}; margin: 0; background: #fff; }
  .page { padding: 16mm 18mm; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid ${C.line}; padding-bottom: 5mm; margin-bottom: 7mm; }
  .title { font-size: 22pt; font-weight: 500; letter-spacing: 0.08em; color: ${C.line}; line-height: 1; }
  .subtitle { font-size: 8pt; letter-spacing: 0.25em; color: ${accent}; margin-top: 2mm; }
  .docmeta { text-align: right; font-size: 8pt; color: #78746c; line-height: 1.7; }
  .docmeta b { color: ${C.line}; }
  .scale-badge { display: inline-block; background: ${accent}; color: #fff; font-size: 11pt; font-weight: 500; padding: 1.5mm 4mm; border-radius: 1.5mm; letter-spacing: 0.05em; }
  .grid { display: grid; grid-template-columns: 1fr 1.6fr; gap: 8mm; }
  table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
  td { padding: 1.6mm 2mm; border-bottom: 1px solid #e6e3dc; }
  td:first-child { color: #78746c; }
  td:last-child { text-align: right; font-weight: 500; }
  .section-label { font-size: 8pt; letter-spacing: 0.2em; color: ${accent}; margin: 0 0 3mm; font-weight: 500; }
  .drawing { border: 1px solid #e6e3dc; border-radius: 2mm; padding: 6mm; background: #faf9f6; text-align: center; margin-bottom: 6mm; }
  .footer { margin-top: 8mm; padding-top: 4mm; border-top: 1px solid #e6e3dc; font-size: 7.5pt; color: #9a968e; display: flex; justify-content: space-between; }
  .hint { background: #f6f5f1; color: ${C.line}; border-left: 3px solid ${accent}; padding: 3mm 4mm; border-radius: 1mm; font-size: 8.5pt; margin-bottom: 6mm; }
  @media print { .hint { display: none; } .page { padding: 14mm 16mm; } }
</style></head>
<body>
  <div class="page">
    <div class="hint">${tr("pdf.hint", { scale: massstab })}</div>
    <div class="header">
      <div>
        <div class="title">RADIALHORN</div>
        <div class="subtitle">${tr("pdf.subtitle")}</div>
      </div>
      <div class="docmeta">
        <span class="scale-badge">1 : ${massstab}</span><br>
        <b>${tr("pdf.date")}</b> ${date.toLocaleDateString(LANGUAGES[lang]?.locale ?? "de-DE")}<br>
        <b>${tr("pdf.unit")}</b> ${tr("pdf.millimetre")}
      </div>
    </div>
    <div class="grid">
      <div>
        <div class="section-label">${tr("pdf.keyFigures")}</div>
        <table>${kvRows}</table>
      </div>
      <div>
        ${body}
      </div>
    </div>
    <div class="footer">
      <span>${tr("pdf.footerLeft")}</span>
      <span>${tr("pdf.footerRight")}</span>
    </div>
  </div>
</body></html>`;
}

/**
 * Öffnet das Datenblatt zum Drucken (im Druckdialog „Als PDF speichern“). Im Browser in einem
 * eigenen Fenster; wo keins aufgeht – in der Desktop-App liefert window.open null – aus einem
 * unsichtbaren Rahmen in der Seite selbst. Scheitert auch das: als HTML-Datei.
 * @returns Ergebnis wie downloadFile, beim Druckdialog status "opened"
 */
export async function exportPDF(design, opts, lang = "de") {
  const html = buildDatasheet(design, opts, new Date(), lang);
  const win = window.open("", "_blank");
  if (win) {
    win.document.write(html);
    win.document.close();
    setTimeout(() => win.print(), 400);
    return { status: "opened", name: "" };
  }
  if (await printInFrame(html)) return { status: "opened", name: "" };
  const result = await downloadFile(html, `radialhorn_${design.s.box ? "rechteck_" : design.s.oval ? "oval_" : design.s.round ? "rund_" : ""}${design.s.oval ? "" : design.s.openingAngle + "deg_"}L${design.L}_${translate(lang, "pdf.fileName")}.html`, "text/html");
  return { ...result, html: true };
}

/** Druckt html aus einem unsichtbaren Rahmen; false, wenn das nicht geht. */
function printInFrame(html) {
  return new Promise(resolve => {
    try {
      const frame = document.createElement("iframe");
      frame.setAttribute("aria-hidden", "true");
      // nicht display:none – sonst rendert und druckt der Rahmen nichts
      Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0", opacity: "0" });
      frame.onload = () => {
        const w = frame.contentWindow;
        if (!w) { frame.remove(); resolve(false); return; }
        w.addEventListener("afterprint", () => setTimeout(() => frame.remove(), 0));
        setTimeout(() => {   // Schriften und Bilder des Datenblatts kurz laden lassen
          try { w.focus(); w.print(); resolve(true); } catch { frame.remove(); resolve(false); }
        }, 400);
      };
      frame.srcdoc = html;
      document.body.appendChild(frame);
    } catch { resolve(false); }
  });
}
