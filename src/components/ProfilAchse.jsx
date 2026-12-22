// Profil einer Achse der ovalen Form: Halbmaß r(z) vom Throat (links) bis zur Mundebene (rechts), gespiegelt um die Achse.
// Horizontal = Halbachse a(z), vertikal = Halbachse b(z); Wandwinkel am Hals und am Mund im Titel.
import { memo, useRef } from "react";
import { useT } from "../i18n.js";
import { curvesOf } from "../oval.js";
import { COLOR, DOT, FONT } from "../theme.js";
import { linspace } from "../utils.js";
import { useSize, useZoomPan } from "../hooks.js";
import { ArrowMarker, MillimeterGrid, ViewTitle, ZoomControls } from "./ui.jsx";
import { Dim } from "./Dim.jsx";
import { FlanschSchnitt } from "./FlanschSchnitt.jsx";

const SAMPLES = 240;
const toDeg = a => a * 180 / Math.PI;

/**
 * @param s      Lösung der ovalen Form (oval.js)
 * @param axis   "h" (horizontal) oder "v" (vertikal)
 * @param color  Farbe der Wand und der Maße
 * @param flange aufgelöster Throat-Flansch (ovalFlangeLayout) oder null: sein Schnitt liegt in beiden Hauptschnitten (Kreisplatte)
 * @param mouthFlange aufgelöster Mundflansch (mouth-flange.js) oder null
 * @param shell  Außenumriss der Schale in diesem Hauptschnitt [[r, z], …] (ovalShellOutline) oder null
 */
export const ProfilAchse = memo(function ProfilAchse({ s, axis, title, color, shell = null, flange = null, mouthFlange = null }) {
  const tr = useT();
  const ref = useRef(null);
  const { w: VW, h: VH } = useSize(ref);
  const zoom = useZoomPan(ref);
  // s kann kurz noch die Lösung der vorigen Bauform sein (die Geometrie kommt aus dem Worker): dann nichts zeichnen
  if (!s?.oval || VW < 10 || VH < 10) return <div ref={ref} style={{ width: "100%", height: "100%", color: COLOR.trans, fontSize: 12, fontFamily: FONT, display: "flex", alignItems: "center", justifyContent: "center" }}>{!s ? tr("view.invalid") : ""}</div>;

  const curve = curvesOf(s)[axis], L = s.L, rt = s.rt, rm = curve.rm;
  const mL = 62, mR = 78, mT = 46, mB = 50;
  const mouthHalf = mouthFlange ? (axis === "h" ? mouthFlange.halfW : mouthFlange.halfH) : 0;
  const rMax = Math.max(rm, rt, mouthHalf, flange ? flange.diameter / 2 : 0, ...(shell ?? []).map(p => p[0])) * 1.04;
  const scale = Math.max(1e-3, Math.min((VW - mL - mR) / L, (VH - mT - mB) / (2 * rMax)));   // > 0 auch im noch winzigen Fenster
  const x0 = mL + (VW - mL - mR - L * scale) / 2, cy = mT + (VH - mT - mB) / 2;
  // Zoom/Verschieben als Bildschirm-Transformation: nur die Geometrie skaliert, Maßabstände, Text und Striche sind Pixelwerte
  const { k, tx, ty } = zoom.view;
  const toX = z => tx + k * (x0 + z * scale), toY = r => ty + k * (cy - r * scale);
  const yAxis = toY(0);

  const zs = linspace(0, L, SAMPLES), upper = zs.map(z => [toX(z), toY(curve.r(z))]), lower = zs.map(z => [toX(z), toY(-curve.r(z))]);
  const path = pts => "M" + pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" L");
  const body = `${path(upper)} L${[...lower].reverse().map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" L")} Z`;
  const yBottom = toY(-rMax);
  // Schale: Band zwischen Innenkurve und Außenumriss (beide Seiten), mit Flansch beginnt der Außenumriss erst an dessen Vorderseite
  const wallPath = sign => {
    const outer = shell.map(([r, z]) => [toX(z), toY(sign * r)]);
    // Innenkurve vom Mund (dort beginnt die Stirnfläche) zurück bis zum Beginn der Außenfläche
    const innerBack = zs.filter(z => z >= shell[0][1]).map(z => [toX(z), toY(sign * curve.r(z))]).reverse();
    return path(outer) + " L" + innerBack.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" L") + " Z";
  };

  return (
    <div ref={ref} {...zoom.handlers}
      style={{ position: "relative", width: "100%", height: "100%", cursor: "grab", touchAction: "none", userSelect: "none" }}>
      <ViewTitle>{title}</ViewTitle>
      <ZoomControls k={k} onReset={zoom.reset} />
      <svg width="100%" height="100%" viewBox={`0 0 ${VW} ${VH}`} style={{ display: "block" }}>
        <defs><ArrowMarker id="arrO" /></defs>
        <MillimeterGrid id={`gridOval_${axis}`} scale={scale} originX={toX(0)} originY={toY(0)} />
        <line x1={toX(0) - 14} y1={yAxis} x2={toX(L) + 14} y2={yAxis} stroke={COLOR.axis} strokeWidth="0.6" strokeDasharray="5 4" />
        <path d={body} fill={COLOR.fillHorn} />
        {flange && <FlanschSchnitt flange={flange} inner={zs.map(z => [curve.r(z), z])} map={(r, z) => [toX(z), toY(r)]} />}
        {shell && [1, -1].map(sign => <g key={sign}>
          <path d={wallPath(sign)} fill={COLOR.wand} fillOpacity="0.28" />
          <path d={path(shell.map(([r, z]) => [toX(z), toY(sign * r)]))} fill="none" stroke={COLOR.wand} strokeWidth="1.4" />
        </g>)}
        {mouthFlange && [1, -1].map(sign => {
          // Schnitt der Platte: von der Innenwand bis zum Außenrand, zwischen Rück- und Vorderseite
          const { z0, z1 } = mouthFlange;
          const inner = linspace(z0, z1, 24).map(z => [curve.r(z), z]);
          const pts = [...inner, [mouthHalf, z1], [mouthHalf, z0]].map(([r, z]) => [toX(z), toY(sign * r)]);
          return <path key={sign} d={path(pts) + " Z"} fill={COLOR.fillFlansch} stroke={COLOR.flansch} strokeWidth="1.2" />;
        })}
        <path d={path(upper)} fill="none" stroke={color} strokeWidth="1.4" />
        <path d={path(lower)} fill="none" stroke={color} strokeWidth="1.4" />
        <line x1={toX(0)} y1={toY(rt)} x2={toX(0)} y2={toY(-rt)} stroke={COLOR.trak} strokeWidth="1.2" />
        <line x1={toX(L)} y1={toY(rm)} x2={toX(L)} y2={toY(-rm)} stroke={COLOR.arc} strokeWidth="1.4" />
        {[rt, -rt].map(r => <circle key={`t${r}`} cx={toX(0)} cy={toY(r)} r={DOT} fill={COLOR.trak} />)}
        {[rm, -rm].map(r => <circle key={`m${r}`} cx={toX(L)} cy={toY(r)} r={DOT} fill={COLOR.arc} />)}

        {/* Maße: Hals links, Mund rechts, Länge unten */}
        <Dim p1={[toX(0), toY(rt)]} p2={[toX(0), toY(-rt)]} arrowPos={toX(0) - 26} color={COLOR.trak} marker="url(#arrO)" label={`Ø ${(2 * rt).toFixed(1)} mm`} />
        <Dim p1={[toX(L), toY(rm)]} p2={[toX(L), toY(-rm)]} arrowPos={toX(L) + 26} color={COLOR.arc} marker="url(#arrO)" label={`${(2 * rm).toFixed(0)} mm`} />
        {mouthFlange && <Dim p1={[toX(L), toY(mouthHalf)]} p2={[toX(L), toY(-mouthHalf)]} arrowPos={toX(L) + 48} color={COLOR.flansch} marker="url(#arrO)" label={`${(2 * mouthHalf).toFixed(0)} mm`} />}
        <Dim p1={[toX(0), yBottom]} p2={[toX(L), yBottom]} arrowPos={yBottom + 22} color={COLOR.dimL} marker="url(#arrO)" label={`L=${L.toFixed(0)} mm`} sw="0.8" />
        <text x={(toX(0) + toX(L)) / 2} y={yBottom + 48} textAnchor="middle" fontSize="9" fill={COLOR.dim} fontFamily={FONT}>{`${tr("oval.throatAngle")} ${(2 * toDeg(curve.throatAngle)).toFixed(1)}° · ${tr("oval.mouthAngle")} ${(2 * toDeg(curve.mouthAngle)).toFixed(1)}°`}</text>
      </svg>
    </div>
  );
});
