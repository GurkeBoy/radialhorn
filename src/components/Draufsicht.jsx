// Draufsicht (horizontaler Schnitt): Traktrix, gerade Wand, Mundbogen, Raumecke, Treiber.
import { memo, useMemo, useRef } from "react";
import { useT } from "../i18n.js";
import { hasTraktrix, hasClothoid, traktrixPoints, clothoidPoints, entrancePoints, linearWallPoints } from "../horn-math.js";
import { COLOR, DOT, FONT, S, raumDash } from "../theme.js";
import { svgPath, clipFromZ } from "../utils.js";
import { vaneOutline } from "../vanes.js";
import { wallRibOutlines } from "../wall-ribs.js";
import { topViewDims, dimsOverflow, raumeckeEndX as cornerEndX, DIM_FIRST, DIM_STEP } from "../dim-layout.js";
import { useSize, useZoomPan } from "../hooks.js";
import { ZoomControls, ArrowMarker, ViewTitle, MillimeterGrid } from "./ui.jsx";
import { Dim, DimAligned } from "./Dim.jsx";
import { FlanschSchnitt } from "./FlanschSchnitt.jsx";
import { WandSchnitt } from "./WandSchnitt.jsx";

const TRAKTRIX_SAMPLES = 600;
const CLOTHOID_SAMPLES = 120;
const WALL_SAMPLES = 80;

/** @param flange  aufgelöster Throat-Flansch (flangeLayout) oder null */
export const Draufsicht = memo(function Draufsicht({ s, rt, dw, dh, L, showRaumecke, showWandstaerke, wandstaerke, flange, shellOuter = null, vanes = null, wallRibs = null, mouthFlange = null }) {
  const tr = useT();
  const containerRef = useRef(null);
  const { w: VW, h: VH } = useSize(containerRef);
  const zoom = useZoomPan(containerRef);

  // Kurven in Geometrie-Koordinaten: hängen nur von der Geometrie ab, nicht von Zoom und
  // Verschieben – einmal je Änderung berechnen statt bei jedem Neuzeichnen
  const t = showWandstaerke ? wandstaerke : 0;
  const zShell = flange ? flange.thickness : 0;
  const curves = useMemo(() => s && {
    trak: traktrixPoints(s, TRAKTRIX_SAMPLES),
    klo: clothoidPoints(s, CLOTHOID_SAMPLES),
    wall: linearWallPoints(s, WALL_SAMPLES),
    innerWall: hasTraktrix(s) ? [...entrancePoints(s, 200, 60), ...linearWallPoints(s, 40).slice(1)] : linearWallPoints(s, 40),
  }, [s]);
  // Außenkontur der Schale (shellPlanOutline) kommt fertig aus dem Geometrie-Worker
  const ribDraw = useMemo(() => wallRibs && !wallRibs.mantle && {
    ...wallRibOutlines(wallRibs),
    // Bezeichnung je Wirtsrippe (Auswahl der Knoten in der Karte): bei 40 % der Länge
    labels: Object.entries(wallRibs.hosts).map(([id, { path }]) => ({ id, at: path[Math.floor(0.4 * (path.length - 1))] })),
  }, [wallRibs]);

  // s kann kurz noch die Lösung der ovalen Form sein (die Geometrie kommt aus dem Worker): dann nichts zeichnen
  if (!s || s.oval || VW < 10 || VH < 10) return (
    <div ref={containerRef} style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", color: COLOR.trans, fontSize: 12, fontFamily: FONT }}>
      {!s ? tr("view.invalid") : ""}
    </div>
  );

  // ── Abbildung Geometrie (x, z) → Bildschirm ───────────────────────
  const raumeckeEndX = cornerEndX(s, dw, dh);
  const zMin = s.hatTipZ - 140;
  const zEnd = s.round ? s.zMouth : s.zApex;   // rundes Horn: Mundkante, kein Scheitel
  const zMax = zEnd + Math.max(16, Math.ceil((zEnd - zMin) * 30 / 432));
  // Schale: Schnitt zwischen Innenwand und Außenkontur, mit Flansch erst ab dessen Dicke
  const { innerWall } = curves;
  const xMax = Math.max(s.xMouth, mouthFlange?.halfW ?? 0, dw / 2, flange ? flange.diameter / 2 : 0, shellOuter ? shellOuter[shellOuter.length - 1][0] : 0,
    showRaumecke ? raumeckeEndX + 4 : 0) + 20;

  // Ränder [px]: Standard für zwei Lagen; brauchen die Maße mehr (mehr Lagen, dim-layout.js), wachsen
  // sie um genau so viel – ermittelt ohne Zoom, damit die Ausgangsansicht alles zeigt
  const mapping = ({ ml, mr, mt, mb }, { k, tx, ty }) => {
    const drawW = VW - ml - mr, drawH = VH - mt - mb;
    const scale0 = Math.max(1e-3, Math.min(drawW / (2 * xMax), drawH / (zMax - zMin)));   // > 0 auch im noch winzigen Fenster
    const scale = scale0 * k, cx = tx + k * (ml + drawW / 2);
    const topOffset = ty + k * (mt + (drawH - (zMax - zMin) * scale0) / 2);
    return { scale, cx, toX: x => cx + x * scale, toY: z => topOffset + (z - zMin) * scale };
  };
  const dimInput = { s, rt, dw, dh, L, showRaumecke, flange, shellOuter, mouthFlange };
  let margins = { ml: 50, mr: 58, mt: 22, mb: 40 };
  for (let i = 0; i < 2; i++) {
    const base = mapping(margins, { k: 1, tx: 0, ty: 0 });
    const over = dimsOverflow(topViewDims({ ...dimInput, toX: base.toX, toY: base.toY }).dims, VW, VH);
    if (!(over.left || over.right || over.top || over.bottom)) break;
    margins = { ml: margins.ml + over.left, mr: margins.mr + over.right, mt: margins.mt + over.top, mb: margins.mb + over.bottom };
  }
  const { scale, cx, toX, toY } = mapping(margins, zoom.view);
  const { k } = zoom.view;

  // Wandpunkte: rechte Seite und gespiegelte linke Seite
  const screen = pts => ({
    right: pts.map(([x, z]) => [toX(x), toY(z)]),
    left:  pts.map(([x, z]) => [toX(-x), toY(z)]),
  });
  const trak = screen(curves.trak);
  const klo  = screen(curves.klo);
  const wall = screen(curves.wall);
  const entrance = { left: [...trak.left, ...klo.left.slice(1)], right: [...trak.right, ...klo.right.slice(1)] };

  const fy  = toY(s.zFocus);
  const mRx = toX(s.xMouth), mLx = toX(-s.xMouth), mY = toY(s.zMouth);
  const rp  = s.arcR * scale;
  const { dims } = topViewDims({ ...dimInput, toX, toY });
  const reRx = toX(raumeckeEndX), reLx = toX(-raumeckeEndX), reY = toY(s.zApex);
  const hatX = toX(0), hatY = toY(s.hatTipZ);
  const tLx = toX(-s.xTrans), tLy = toY(s.zTrans);

  // Seitenwand-Bemaßung: Abstand senkrecht zur Wand so, dass die Maßlinie außerhalb von
  // Raumecke, Treiber und Traktrix liegt – berücksichtigt nur, was in Wandrichtung neben
  // der Bemaßung liegt.
  const wallDimOff = (() => {
    const len = Math.hypot(cx - mLx, fy - mY);
    const ux = (cx - mLx) / len, uy = (fy - mY) / len;
    const nx = uy, ny = -ux;                     // wie in DimAligned: links von Mund → Fokus
    const obstacles = [...entrance.left];
    const seg = (x1, y1, x2, y2, n = 40) => {
      for (let i = 0; i <= n; i++) obstacles.push([x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n]);
    };
    if (showRaumecke) seg(hatX, hatY, reLx, reY);
    seg(toX(-dw / 2), toY(-dh), toX(dw / 2), toY(-dh));
    seg(toX(-dw / 2), toY(-dh), toX(-dw / 2), toY(0));
    let need = 0;
    for (const [qx, qy] of obstacles) {
      const t = (qx - mLx) * ux + (qy - mY) * uy;
      if (t >= 0 && t <= len) need = Math.max(need, (qx - mLx) * nx + (qy - mY) * ny);
    }
    return Math.max(DIM_FIRST, need + DIM_FIRST);
  })();

  const angleR = Math.min(rp * 0.13, 26);   // Radius des Öffnungswinkel-Bogens
  const sinA = Math.sin(s.alpha2), cosA = Math.cos(s.alpha2);

  return (
    <div ref={containerRef} {...zoom.handlers}
      style={{ position: "relative", width: "100%", height: "100%", cursor: "grab", touchAction: "none", userSelect: "none" }}>
      <ViewTitle>{tr("view.topTitle")}</ViewTitle>
      <ZoomControls k={k} onReset={zoom.reset} />
      <svg width="100%" height="100%" viewBox={`0 0 ${VW} ${VH}`} style={{ display: "block" }}>
        <defs><ArrowMarker id="arrH" /></defs>
        <MillimeterGrid id="gridPlan" scale={scale} originX={toX(0)} originY={toY(0)} />

        <line x1={cx} y1={toY((showRaumecke ? s.hatTipZ : -dh) - 6)} x2={cx} y2={toY(zEnd) + 6} stroke={COLOR.axis} strokeWidth="0.6" strokeDasharray="5 4" />

        {showRaumecke && <>
          {[reRx, reLx].map(x => (
            <line key={x} x1={hatX} y1={hatY} x2={x} y2={reY} stroke={COLOR.raum} strokeWidth="1.2" strokeLinecap="butt" strokeDasharray={raumDash(scale)} />
          ))}
          {[[hatX, hatY], [toX(dw / 2), toY(-dh)], [toX(-dw / 2), toY(-dh)], [reRx, reY], [reLx, reY]].map(([x, y]) => (
            <circle key={`${x},${y}`} cx={x} cy={y} r={DOT} fill={COLOR.raum} />
          ))}
          <RightAngleMark x={toX(dw / 2)} y={toY(-dh)} dx={-1} dy={1} size={8} color={COLOR.raum} />
        </>}

        <Treiber toX={toX} toY={toY} dw={dw} dh={dh} scale={scale} cx={cx} />

        {/* Sektionsflächen wie im 3D-Körper: Eingang bis zum inneren Bogen (Radius rInner um den
            Fokus), linearer Bereich vom inneren Bogen bis zum Mundbogen */}
        {/* Rundes Horn: der innere Bogen ist Konstruktion des Radialhorns und kommt im Rotationskörper nicht vor – eine Fläche, kein Bogen */}
        {hasTraktrix(s) && s.round && (() => {
          const [tRx, tRy] = entrance.right[entrance.right.length - 1];
          const back = svgPath([...entrance.right].reverse()).replace(/^M/, "L");
          return <path d={`${svgPath(entrance.left)} L${mLx},${mY} L${mRx},${mY} L${tRx},${tRy} ${back} Z`} fill={COLOR.fillHorn} />;
        })()}
        {hasTraktrix(s) && !s.round && (() => {
          const irp = s.rInner * scale, [tRx, tRy] = entrance.right[entrance.right.length - 1];
          const back = svgPath([...entrance.right].reverse()).replace(/^M/, "L");
          return <>
            <path d={`${svgPath(entrance.left)} A${irp},${irp} 0 0 0 ${tRx},${tRy} ${back} Z`} fill={COLOR.fillTrak} />
            <path d={`M${tRx},${tRy} L${mRx},${mY} A${rp},${rp} 0 0 1 ${mLx},${mY} L${tLx},${tLy} A${irp},${irp} 0 0 0 ${tRx},${tRy} Z`}
              fill={COLOR.fillHorn} />
          </>;
        })()}
        {!hasTraktrix(s) &&
          <path d={`M${wall.right[0][0]},${wall.right[0][1]} L${mRx},${mY} ${s.round ? `L${mLx},${mY}` : `A${rp},${rp} 0 0 1 ${mLx},${mY}`} L${wall.left[0][0]},${wall.left[0][1]} Z`}
            fill={COLOR.fillHorn} />}
        {/* Rundes Horn: Mundbogen, Fokusstrahlen, Fokus und rechter Winkel sind Konstruktion des Radialhorns – der Mund ist offen, Wand endet an der Kante */}
        {!s.round && <path d={`M${mRx},${mY} A${rp},${rp} 0 0 1 ${mLx},${mY}`} fill="none" stroke={COLOR.arc} strokeWidth="1.4" />}

        {hasTraktrix(s) && !s.round && (() => {
          const irp = s.rInner * scale;
          return <path d={`M${toX(s.xTrans)},${tLy} A${irp},${irp} 0 0 1 ${tLx},${tLy}`}
            fill="none" stroke={COLOR.trak} strokeWidth="0.9" strokeDasharray="6 3" />;
        })()}

        {!s.round && [mRx, mLx].map(x => <line key={x} x1={cx} y1={fy} x2={x} y2={mY} stroke={COLOR.arc} strokeWidth="0.7" strokeDasharray="4 3" />)}
        {!s.round && <circle cx={cx} cy={fy} r={DOT} fill={COLOR.arc} />}
        {!s.round && <circle cx={cx} cy={toY(s.zApex)} r={DOT} fill={COLOR.arc} />}
        {/* rechter Winkel zwischen Fokusstrahl und Mundbogen */}
        {!s.round && (() => {
          const len = Math.hypot(mRx - cx, mY - fy);
          const wx = (mRx - cx) / len, wy = (mY - fy) / len;
          return <path d={`M${mRx-wx*7},${mY-wy*7} L${mRx-wx*7-wy*7},${mY-wy*7+wx*7} L${mRx-wy*7},${mY+wx*7}`}
            fill="none" stroke={COLOR.arc} strokeWidth="0.9" />;
        })()}

        <circle cx={toX(rt)} cy={toY(0)} r={DOT} fill={COLOR.trak} />
        <circle cx={toX(-rt)} cy={toY(0)} r={DOT} fill={COLOR.trak} />

        {trak.left.length > 1 && <>
          <path d={svgPath(trak.left)} {...S.trakWall} />
          <path d={svgPath(trak.right)} {...S.trakWall} />
        </>}
        {klo.left.length > 1 && <>
          <path d={svgPath(klo.left)} {...S.kloWall} />
          <path d={svgPath(klo.right)} {...S.kloWall} />
        </>}
        <path d={svgPath(wall.left)} {...S.hornWall} />
        <path d={svgPath(wall.right)} {...S.hornWall} />

        {shellOuter && <WandSchnitt inner={clipFromZ(innerWall, zShell)} outer={shellOuter} closeThroat={!flange}
          map={(x, z) => [toX(x), toY(z)]} />}
        {shellOuter && [1, -1].map(sign => {
          const [x, z] = shellOuter[shellOuter.length - 1];
          return <circle key={sign} cx={toX(sign * x)} cy={toY(z)} r={DOT} fill={COLOR.wand} />;
        })}
        {/* Wandstärke: rechts parallel zur Stirnfläche der Seitenwand, außerhalb des Horns */}
        {shellOuter && !mouthFlange && (() => {
          const [xE, zE] = shellOuter[shellOuter.length - 1];
          return <DimAligned p1={[toX(xE), toY(zE)]} p2={[mRx, mY]} offset={DIM_FIRST}
            color={COLOR.wand} marker="url(#arrH)" label={`${Math.abs(Math.hypot(xE - s.xMouth, zE - s.zMouth) - t) < 1e-6 ? t : Math.hypot(xE - s.xMouth, zE - s.zMouth).toFixed(1)} mm`} />;
        })()}
        {/* Lamellen: Umriss entlang der Wellenfronten (mit Spitzen), mindestens als dünne Linie sichtbar */}
        {vanes?.ok && vanes.paths.map((path, i) => {
          const { left, right } = vaneOutline(path, vanes.widths[i]);
          return <path key={i} d={svgPath([...left, ...right.slice().reverse()].map(([x, z]) => [toX(x), toY(z)])) + "Z"} fill={COLOR.lamelle}
            stroke={COLOR.lamelle} strokeWidth={1} strokeLinejoin="round" />;
        })}
        {/* Wandrippen auf Deckel/Boden: liegen über der Schnittebene, deshalb nur halb deckend; Zylinder als Kreise mit Bohrung */}
        {ribDraw && <g>
          {ribDraw.ribs.map(({ left, right }, i) => <path key={i} d={svgPath([...left, ...right.slice().reverse()].map(([x, z]) => [toX(x), toY(z)])) + "Z"}
            fill={COLOR.wandrippe} fillOpacity={0.35} stroke={COLOR.wandrippe} strokeWidth={0.8} strokeLinejoin="round" />)}
          {ribDraw.bosses.map(({ center: [x, z], r, bore }, i) => <g key={i}>
            <circle cx={toX(x)} cy={toY(z)} r={r * scale} fill={COLOR.wandrippe} fillOpacity={0.35} stroke={COLOR.wandrippe} strokeWidth={0.8} />
            {bore > 0 && <circle cx={toX(x)} cy={toY(z)} r={bore * scale} fill="none" stroke={COLOR.wandrippe} strokeWidth={0.8} />}
          </g>)}
          {ribDraw.labels.map(({ id, at: [x, z] }) => <text key={id} x={toX(x) + 5} y={toY(z)} dominantBaseline="central" fontSize="9"
            fill={COLOR.wandrippe} fontFamily={FONT}>{id}</text>)}
        </g>}
        {flange && <FlanschSchnitt flange={flange} map={(x, z) => [toX(x), toY(z)]} inner={innerWall} />}
        {/* Mundflansch (rundes Horn): Schnitt der Platte von der Innenwand bis zum Außenrand */}
        {mouthFlange && [1, -1].map(sign => {
          const { z0, z1, halfW } = mouthFlange;
          const i = innerWall.findIndex(p => p[1] >= z0);
          const [[xa, za], [xb, zb]] = [innerWall[Math.max(0, i - 1)], innerWall[Math.max(0, i)]];
          const x0 = zb > za ? xa + (xb - xa) * (z0 - za) / (zb - za) : xb;
          const pts = [[x0, z0], ...innerWall.slice(Math.max(0, i)), [s.xMouth, z1], [halfW, z1], [halfW, z0]].map(([x, z]) => [toX(sign * x), toY(z)]);
          return <path key={sign} d={svgPath(pts) + "Z"} fill={COLOR.fillFlansch} stroke={COLOR.flansch} strokeWidth="1.2" />;
        })}

        {/* Übergangspunkte: Traktrix → (Klothoide →) gerade Wand */}
        {[trak.right, trak.left, klo.right, klo.left].filter(side => side.length > 1).map(side => {
          const [x, y] = side[side.length - 1];
          return <circle key={`${x},${y}`} cx={x} cy={y} r={DOT} fill={COLOR.trans} />;
        })}

        {!s.round && <>
        <path d={`M${cx+angleR*sinA},${fy+angleR*cosA} A${angleR},${angleR} 0 0 1 ${cx-angleR*sinA},${fy+angleR*cosA}`}
          fill="none" stroke={COLOR.dim} strokeWidth="0.8" />
        <text x={cx} y={fy + angleR * 0.5} textAnchor="middle" fontSize="9" fill={COLOR.dim} fontFamily={FONT}>{s.openingAngle}°</text>
        </>}

        {/* Kanalwinkel am Ende der Lamellen: der Winkel, in dem sich ein Kanal dort öffnet (zwischen den Lamellenwinkeln auf der Wellenfront
            bei zEnd, vanes.endAngles – am Mund und im geraden Bereich der gleiche Sektorwinkel, im Eingang kleiner und an der Achse am kleinsten). Winkelmaß um den Mittelpunkt dieser Wellenfront
            (am Mund der Fokus), Hilfslinien radial entlang der Lamellenenden. Bemaßungsregeln: Bogen 18 px hinter dem äußersten Punkt
            (am Mund hinter der Wandstärke, sonst hinter den Lamellenenden), Hilfslinien gestrichelt (3 3, 0,35) von 2 px hinter dem Ende
            der Lamelle bis 2 px über den Bogen, Betrag 8 px außen am Bogen, parallel zur Maßlinie, alles in der Farbe der Lamellen. Am Mund
            wird ein Sektor bemaßt, der weder die senkrechten Hilfslinien der Mundbreite noch deren Maßlinie schneidet, sonst der äußerste;
            davor (mit mindestens zwei Lamellen) ein Sektor zwischen zwei Lamellen. */}
        {vanes?.ok && (() => {
          const { zCenter, radius, halfAngle: th } = vanes.endWave, atMouth = vanes.zEnd >= s.zApex - 1e-6;
          const vx = cx, vy = toY(zCenter), R = radius * scale, G = [...vanes.endAngles].reverse();   // von der Wand (θ) zur Gegenwand
          const [oxE, oyE] = shellOuter ? [toX(shellOuter[shellOuter.length - 1][0]), toY(shellOuter[shellOuter.length - 1][1])] : [mRx, mY];
          const r = (atMouth ? Math.max(R, Math.hypot(oxE - vx, oyE - vy)) : R) + DIM_FIRST;
          const cross = Math.asin(Math.min(1, Math.sin(th) * R / r)) - 0.02, axis = Math.acos(r / (r + 2)) + 0.02;
          let k = atMouth ? 0 : Math.min(1, vanes.count - 1);
          if (atMouth) for (let i = 0; i <= vanes.count; i++) if (G[i] <= cross && G[i + 1] >= axis) { k = i; break; }
          const hi = G[k], lo = G[k + 1], d = hi - lo, mid = (hi + lo) / 2;
          const pt = (ang, rr) => [vx + rr * Math.sin(ang), vy + rr * Math.cos(ang)];
          const [tx, ty] = pt(mid, r + 8), [ax, ay] = pt(hi, r), [bx, by] = pt(lo, r);
          const ext = ang => { const [x0, y0] = pt(ang, R + 2), [x1, y1] = pt(ang, r + 2); return <line key={ang} x1={x0} y1={y0} x2={x1} y2={y1} stroke={COLOR.lamelle} strokeWidth="0.35" strokeDasharray="3 3" />; };
          // Kanalbreite am Ende: lichte Breite zwischen zwei benachbarten Lamellen (Sehne zwischen den Lamellenmitten − Dicke), auf der
          // gegenüberliegenden Seite. Maßlinie parallel zur Sehne, 18 px
          // hinter dem äußersten Punkt (wie der Winkelbogen), Hilfslinien/Text von DimAligned; Wand statt Lamelle als Begrenzung ohne Dickenabzug
          const kc = k, edge = j => (j === 0 || j === vanes.count + 1 ? 0 : (vanes.thickness * scale) / 2);
          const pa = pt(-G[kc], R), pb = pt(-G[kc + 1], R);
          const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), u = [(pb[0] - pa[0]) / len, (pb[1] - pa[1]) / len];
          let q1 = [pa[0] + u[0] * edge(kc), pa[1] + u[1] * edge(kc)], q2 = [pb[0] - u[0] * edge(kc + 1), pb[1] - u[1] * edge(kc + 1)];
          const mx = (pa[0] + pb[0]) / 2 - vx, my = (pa[1] + pb[1]) / 2 - vy;
          if (u[1] * mx - u[0] * my < 0) [q1, q2] = [q2, q1];   // Normale (uy, −ux) zeigt vom Mittelpunkt weg
          const off = r - Math.hypot(mx, my);
          const spanned = Math.hypot(q2[0] - q1[0], q2[1] - q1[1]) / scale;
          return <g>
            <DimAligned p1={q1} p2={q2} offset={off} color={COLOR.lamelle} marker="url(#arrH)" label={`${spanned.toFixed(1)} mm`} />
            {ext(hi)}{ext(lo)}
            <path d={`M${ax},${ay} A${r},${r} 0 0 1 ${bx},${by}`} fill="none" stroke={COLOR.lamelle} strokeWidth="0.8" />
            <text x={tx} y={ty} transform={`rotate(${-mid * 180 / Math.PI} ${tx} ${ty})`} textAnchor="middle" dominantBaseline="central"
              fontSize="9" fill={COLOR.lamelle} fontFamily={FONT}>{(d * 180 / Math.PI).toFixed(1)}°</text>
          </g>;
        })()}

        {/* Maße links, rechts, oben, unten: Lagen nach den Bemaßungsregeln (dim-layout.js) */}
        {dims.map(d => <Dim key={d.id} p1={d.p1} p2={d.p2} orient={d.orient} arrowPos={d.arrowPos}
          color={d.color} marker="url(#arrH)" label={d.label} sw={d.sw} textAt={d.text.at} />)}

        {/* Seitenwand parallel zur Wand: gerader Bereich (1. Lage), Fokus → Mund (2. Lage); der
            Teilkreis-Radius steht am schrägen Maß Fokus → Mund */}
        <DimAligned p1={[mLx, mY]} p2={[tLx, tLy]} offset={wallDimOff}
          color={COLOR.horn} marker="url(#arrH)" label={`${(s.arcR - s.rInner).toFixed(1)} mm`} />
        {!s.round && <DimAligned p1={[mLx, mY]} p2={[cx, fy]} offset={wallDimOff + DIM_STEP}
          color={COLOR.arc} marker="url(#arrH)" label={`R ${s.arcR.toFixed(1)} mm`} />}
      </svg>

      <Legend showWandstaerke={showWandstaerke} blend={hasClothoid(s) ? s.clothoid.kind ?? "clothoid" : null} showFlange={!!flange || !!mouthFlange} showVanes={!!vanes?.ok} showWallRibs={!!ribDraw} />
    </div>
  );
});

function Treiber({ toX, toY, dw, dh, scale, cx }) {
  const tr = useT();
  const x0 = toX(-dw / 2), y0 = toY(-dh);
  return <>
    <rect x={x0} y={y0} width={dw * scale} height={dh * scale} fill={COLOR.drivPlanFill} stroke={COLOR.drivPlan} strokeWidth="1.3" rx="2" />
    <text x={cx} y={toY(-dh / 2)} textAnchor="middle" dominantBaseline="central" fontSize="10" fill={COLOR.text} fontFamily={FONT}>{tr("view.driver")}</text>
  </>;
}

/** Winkelzeichen im Punkt (x, y), Schenkel in Richtung dx bzw. dy (±1). */
function RightAngleMark({ x, y, dx, dy, size, color }) {
  return <path d={`M${x + dx*size},${y} L${x + dx*size},${y + dy*size} L${x},${y + dy*size}`} fill="none" stroke={color} strokeWidth="0.9" />;
}

function Legend({ showWandstaerke, blend, showFlange, showVanes, showWallRibs }) {
  const tr = useT();
  const items = [
    { col: COLOR.trak,     label: tr("legend.tractrix") },
    ...(blend ? [{ col: COLOR.klo, label: tr(blend === "arc" ? "legend.blendArc" : "legend.clothoid") }] : []),
    { col: COLOR.horn,     label: tr("legend.linear") },
    { col: COLOR.arc,      label: tr("legend.arc") },
    { col: COLOR.trans,    label: tr("legend.transition"), kind: "dot" },
    { col: COLOR.drivPlan, label: tr("legend.driver"),     kind: "fill" },
    { col: COLOR.raum,     label: tr("legend.corner"),     dash: true },
    ...(showWandstaerke ? [{ col: COLOR.wand, label: tr("legend.wall") }] : []),
    ...(showFlange ? [{ col: COLOR.flansch, label: tr("legend.flange"), kind: "fill" }] : []),
    ...(showVanes ? [{ col: COLOR.lamelle, label: tr("legend.vanes") }] : []),
    ...(showWallRibs ? [{ col: COLOR.wandrippe, label: tr("legend.wallRibs"), kind: "fill" }] : []),
    { col: COLOR.dim,      label: tr("legend.dimension") },
  ];
  return (
    <div style={{ position: "absolute", bottom: 8, right: 8, display: "flex", flexDirection: "column", gap: 3 }}>
      {items.map(({ col, label, kind, dash }) => (
        <div key={label} style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {kind === "dot"
            ? <div style={{ width: 10, height: 10, borderRadius: "50%", background: col, flexShrink: 0 }} />
            : kind === "fill"
            ? <div style={{ width: 12, height: 7, background: col, opacity: 0.5, borderRadius: 1, flexShrink: 0 }} />
            : <svg width="12" height="6" style={{ flexShrink: 0 }}>
                <line x1="0" y1="3" x2="12" y2="3" stroke={col} strokeWidth="1.4" strokeDasharray={dash ? "4 2" : "none"} />
              </svg>}
          <span style={{ fontSize: 8, color: COLOR.dim, fontFamily: FONT, whiteSpace: "nowrap" }}>{label}</span>
        </div>
      ))}
    </div>
  );
}
