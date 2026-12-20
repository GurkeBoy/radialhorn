// Frequenzgang aus der 1D-Simulation: SPL (oben) und elektrische Impedanz (unten) über log f.
import { memo, useRef, useState } from "react";
import { useT } from "../i18n.js";
import { abs } from "../simulation.js";
import { COLOR, FONT, S, UI } from "../theme.js";
import { niceTicks, svgPath } from "../utils.js";
import { uncertaintyBand } from "../uncertainty.js";
import { UNCERTAINTY_HORNS } from "../uncertainty-data.js";
import { useSize } from "../hooks.js";

const F_TICKS = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const SPL_SPAN = 50;                              // dB im SPL-Diagramm
const MOUTH_LABEL = { "4pi": "4π", "2pi": "2π", "pi": "π", "pi/2": "π/2" };

const fmtHz = f => f >= 1000 ? `${+(f / 1000).toFixed(f >= 10000 ? 1 : 2)}k` : f.toFixed(0);

/**
 * @param result     simulate(...) oder null
 * @param fLimit     Frequenz, ab der das 1D-Modell unsicher ist (Querwellen im Hals) [Hz]
 * @param mouth      Raumwinkel der Abstrahlung
 * @param computed   mit berechneten Wellenfronten gerechnet; pending: diese Rechnung läuft noch
 * @param showPhase  Phase des Schalldrucks einblenden
 * @param placeholder  Treiberdaten sind der Platzhalter
 * @param band       Unsicherheitsband um den SPL zeigen (uncertainty.js)
 * @param reference  { label: "A"|"B", result } der inaktiven A/B-Variante als gestrichelte Vergleichskurve oder null
 */
export const Frequenzgang = memo(function Frequenzgang({ result, fLimit, mouth, computed, pending, showPhase, placeholder, band, reference = null }) {
  const tr = useT();
  const ref = useRef(null);
  const { w: VW, h: VH } = useSize(ref);
  const [hover, setHover] = useState(null);   // Index der Frequenz unter dem Mauszeiger

  if (!result || VW < 10 || VH < 10) return <div ref={ref} style={{ width: "100%", height: "100%" }} />;

  const { f, spl, phase, zel } = result;
  const zMag = zel.map(abs);
  const refSpl = reference?.result?.f?.length === f.length ? reference.result.spl : null;
  const refZMag = reference?.result?.zel?.length === f.length ? reference.result.zel.map(abs) : null;
  const ml = 44, mr = showPhase ? 40 : 14, mt = 34, mb = 22, gap = 26;
  const pw = VW - ml - mr, plotH = VH - mt - mb - gap;
  const hSpl = plotH * 0.6, hImp = plotH - hSpl;
  const ySpl0 = mt, yImp0 = mt + hSpl + gap;

  const fMin = f[0], fMax = f.at(-1);
  const gx = v => ml + Math.log(v / fMin) / Math.log(fMax / fMin) * pw;

  const spread = band ? uncertaintyBand(computed, f) : null;
  const upper = spread ? spl.map((v, i) => v + (spread[i]?.worst ?? 0)) : spl;   // das Band soll oben nicht abgeschnitten werden
  const splTop = Math.ceil(Math.max(...upper, ...(refSpl ?? [])) / 5) * 5, splBot = splTop - SPL_SPAN;
  const gySpl = v => ySpl0 + (splTop - Math.max(splBot, Math.min(splTop, v))) / SPL_SPAN * hSpl;
  const zTicks = niceTicks(0, Math.max(...zMag, ...(refZMag ?? [])), 4);
  const zTop = Math.max(zTicks.at(-1) ?? 1, ...zMag, ...(refZMag ?? []));
  const gyImp = v => yImp0 + (1 - v / zTop) * hImp;
  const gyPh = v => ySpl0 + (180 - v) / 360 * hSpl;

  // Band als Fläche zwischen SPL + Abweichung und SPL − Abweichung, nur wo verglichen wurde
  const bandPath = key => {
    const at = spread.map((v, i) => v ? i : -1).filter(i => i >= 0);
    const line = sign => at.map(i => [gx(f[i]), gySpl(spl[i] + sign * spread[i][key])]);
    return at.length > 1 ? svgPath([...line(1), ...line(-1).reverse()], 1) + "Z" : "";
  };

  // Frequenz-Beschriftungen nur mit genug Abstand (schmales Panel): bei Bedarf jede zweite weglassen
  const ticksInRange = F_TICKS.filter(v => v >= fMin && v <= fMax);
  const minGap = Math.min(...ticksInRange.slice(1).map((v, i) => gx(v) - gx(ticksInRange[i])));
  const fLabels = minGap >= 26 ? ticksInRange : ticksInRange.filter((v, i) => i % 2 === 0);
  const xLim = fLimit < fMax ? gx(Math.max(fMin, fLimit)) : null;
  const onMove = e => {
    const r = e.currentTarget.getBoundingClientRect();
    const fx = fMin * (fMax / fMin) ** ((e.clientX - r.left - ml) / pw);
    if (fx < fMin || fx > fMax) { setHover(null); return; }
    let best = 0;
    for (let i = 1; i < f.length; i++) if (Math.abs(Math.log(f[i] / fx)) < Math.abs(Math.log(f[best] / fx))) best = i;
    setHover(best);
  };

  const frame = (y0, h) => <rect x={ml} y={y0} width={pw} height={h} fill="none" stroke={COLOR.axis} strokeWidth="0.7" />;
  const grid = (y0, h) => F_TICKS.filter(v => v >= fMin && v <= fMax).map(v =>
    <line key={v} x1={gx(v)} y1={y0} x2={gx(v)} y2={y0 + h} stroke={COLOR.axis} strokeWidth="0.4" opacity="0.6" />);
  const limitBand = (y0, h) => xLim !== null && <rect x={xLim} y={y0} width={ml + pw - xLim} height={h} fill={COLOR.fill1D} />;
  const tickText = { fontSize: "9", fontFamily: FONT, fill: COLOR.tick };

  return (
    <div ref={ref} style={{ width: "100%", height: "100%" }}>
      <svg width={VW} height={VH} onPointerMove={onMove} onPointerLeave={() => setHover(null)} style={{ display: "block", userSelect: "none" }}>
        <text x={ml} y={14} {...S.label} fill={COLOR.text} letterSpacing="0.1em">
          {tr("fr.title", { mouth: MOUTH_LABEL[mouth] })}{computed ? " · " + tr("fr.computed") : pending ? " · " + tr("fr.pending") : ""}
        </text>
        {placeholder && <text x={ml} y={26} {...S.label} fontSize="8" fill={UI.error}>{tr("fr.placeholder")}</text>}

        {/* SPL */}
        {limitBand(ySpl0, hSpl)}
        {grid(ySpl0, hSpl)}
        {niceTicks(splBot, splTop, 5).map(v => <g key={v}>
          <line x1={ml} y1={gySpl(v)} x2={ml + pw} y2={gySpl(v)} stroke={COLOR.axis} strokeWidth="0.4" opacity="0.6" />
          <text x={ml - 5} y={gySpl(v)} textAnchor="end" dominantBaseline="central" {...tickText}>{v}</text>
        </g>)}
        <text x={ml - 5} y={ySpl0 - 6} textAnchor="end" {...tickText} fill={COLOR.spl}>dB</text>
        {spread && <g>
          <path d={bandPath("worst")} fill={COLOR.splWorst} />
          <path d={bandPath("most")} fill={COLOR.splMost} />
          <text x={ml + 5} y={ySpl0 + 11} {...tickText}>
            <title>{tr("fr.bandTitle", { n: UNCERTAINTY_HORNS })}</title>
            {tr("fr.bandLead")} <tspan fill={COLOR.splMost} stroke={COLOR.spl} strokeWidth="0.4" fontSize="11">■</tspan> {tr("fr.bandMost")}  <tspan fill={COLOR.splWorst} stroke={COLOR.spl} strokeWidth="0.4" fontSize="11">■</tspan> {tr("fr.bandWorst")}
          </text>
        </g>}
        {showPhase && <>
          <path d={svgPath(f.map((v, i) => [gx(v), gyPh(phase[i])]), 1)} fill="none" stroke={COLOR.phase} strokeWidth="0.9" strokeDasharray="3 2" />
          {[-180, -90, 0, 90, 180].map(v => <text key={v} x={ml + pw + 5} y={gyPh(v)} dominantBaseline="central" {...tickText} fill={COLOR.phase}>{v}°</text>)}
        </>}
        {refSpl && <>
          <path d={svgPath(f.map((v, i) => [gx(v), gySpl(refSpl[i])]), 1)} fill="none" stroke={COLOR.spl} strokeWidth="1.1" strokeDasharray="4 3" opacity="0.45" />
          <text x={ml + pw - 6} y={ySpl0 + 12} textAnchor="end" {...tickText} fill={UI.muted}>
            {tr("fr.refCurve", { slot: reference.label })}
          </text>
        </>}
        <path d={svgPath(f.map((v, i) => [gx(v), gySpl(spl[i])]), 1)} fill="none" stroke={COLOR.spl} strokeWidth="1.4" strokeLinejoin="round" />
        {frame(ySpl0, hSpl)}

        {/* Impedanz */}
        {limitBand(yImp0, hImp)}
        {grid(yImp0, hImp)}
        {zTicks.map(v => <g key={v}>
          <line x1={ml} y1={gyImp(v)} x2={ml + pw} y2={gyImp(v)} stroke={COLOR.axis} strokeWidth="0.4" opacity="0.6" />
          <text x={ml - 5} y={gyImp(v)} textAnchor="end" dominantBaseline="central" {...tickText}>{v}</text>
        </g>)}
        <text x={ml - 5} y={yImp0 - 6} textAnchor="end" {...tickText} fill={COLOR.imp}>Ω</text>
        {refZMag && <path d={svgPath(f.map((v, i) => [gx(v), gyImp(refZMag[i])]), 1)} fill="none" stroke={COLOR.imp} strokeWidth="1.0" strokeDasharray="4 3" opacity="0.45" />}
        <path d={svgPath(f.map((v, i) => [gx(v), gyImp(zMag[i])]), 1)} fill="none" stroke={COLOR.imp} strokeWidth="1.4" strokeLinejoin="round" />
        {frame(yImp0, hImp)}

        {fLabels.map(v =>
          <text key={v} x={gx(v)} y={yImp0 + hImp + 13} textAnchor="middle" {...tickText}>{fmtHz(v)}</text>)}

        {xLim !== null && <text x={xLim + 4} y={ySpl0 + hSpl - 6} {...tickText} fill={UI.error} opacity="0.8">
          <title>{tr("fr.uncertainTitle", { f: fmtHz(fLimit) })}</title>
          {tr("fr.uncertain")}
        </text>}

        {hover !== null && <g pointerEvents="none">
          <line x1={gx(f[hover])} y1={ySpl0} x2={gx(f[hover])} y2={yImp0 + hImp} stroke={UI.muted} strokeWidth="0.6" />
          <circle cx={gx(f[hover])} cy={gySpl(spl[hover])} r="2.5" fill={COLOR.spl} />
          <circle cx={gx(f[hover])} cy={gyImp(zMag[hover])} r="2.5" fill={COLOR.imp} />
          <text x={ml + pw} y={26} textAnchor="end" {...S.label} fill={UI.label}>
            {fmtHz(f[hover])} Hz · <tspan fill={COLOR.spl}>{spl[hover].toFixed(1)} dB</tspan>
            {refSpl && (() => {
              const d = spl[hover] - refSpl[hover];
              return <tspan fill={UI.muted}> ({d >= 0 ? "+" : ""}{d.toFixed(1)} vs {reference.label})</tspan>;
            })()}
            {spread?.[hover] && <tspan> ({tr("fr.bandHover", { most: spread[hover].most.toFixed(1), worst: spread[hover].worst.toFixed(1) })})</tspan>}
            {showPhase && <tspan fill={COLOR.phase}> · {phase[hover].toFixed(0)}°</tspan>}
            {" · "}<tspan fill={COLOR.imp}>{zMag[hover].toFixed(1)} Ω</tspan>
          </text>
        </g>}
      </svg>
    </div>
  );
});
