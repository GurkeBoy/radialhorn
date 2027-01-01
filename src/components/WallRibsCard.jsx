// Karte „Wandrippen“ des Radialhorns: Längs- und Querrippen auf Deckel, Boden und Seitenwänden, Rampen, Zylinder, Kanten.
import { memo } from "react";
import { Card, Group, Slider, Toggle, SegmentedButtons, Button, Note, Warn } from "./ui.jsx";
import { WALL_RIB_SIDES, WALL_RIB_START_MODES, WALL_RIB_END_MODES, WALL_RIB_CROSS_SPANS, NODE_DEFAULT, bossHeightFor } from "../wall-ribs.js";
import { FLANK_CROSS_MODES } from "../flank-ribs.js";
import { RAMP_SHAPES } from "../plate-body.js";
import { clamp } from "../utils.js";
import { sliderBounds } from "../bounds.js";

const MAX_NODES = 32, MAX_SPOKES = 8;

/** Längenregler in mm mit gerechnetem Bereich (ganze Millimeter, Wert in den Bereich gezogen). */
export function MmSlider({ label, value, lo, hi, onChange }) {
  const min = Math.floor(lo), max = Math.max(min + 1, Math.ceil(hi));
  return <Slider label={label} value={clamp(value, min, max)} min={min} max={max} step={1} unit="mm" onChange={onChange} />;
}

/** Rippen ragen über den Zylinder hinaus: Hinweis und Knopf, der die Höhe so stellt, dass er sie um mindestens 1 mm überdeckt. */
function BossShort({ short, src, onRaise, t }) {
  const b = short?.find(x => x.src === src);
  if (!b) return null;
  const mm = bossHeightFor(b.need);
  return <>
    <Warn>{t("wallRibs.bossShort", { mm: b.over.toFixed(1) })}</Warn>
    <Button onClick={() => onRaise(mm)}>{t("wallRibs.bossRaise", { mm })}</Button>
  </>;
}

/**
 * Rampen am Beginn und Ende einer Rippenart (kind "Long" | "Cross" | "FlankLong" | "FlankCross": Schlüssel wallRib<kind>Ramp…),
 * mit Form (linear, Kreisbogen, Viertelellipse) für beide Enden.
 */
export function Ramps({ kind, v, set, max, hasBosses, t }) {
  const rounded = v.morphOn || v.mouthRoundOn;   // gerundete Außenkante: runder Throat oder Mundecken
  const key = end => `wallRib${kind}Ramp${end}`;
  const any = v[key("Start") + "On"] || v[key("End") + "On"], shape = v[key("Shape")];
  return <>
    {["Start", "End"].map(end => (
      <div key={end}>
        <Toggle label={t(`wallRibs.ramp${end}`)} checked={v[key(end) + "On"]} onChange={set[key(end) + "On"]} info={end === "Start" ? t(`wallRibs.rampInfo${kind}`) : undefined} />
        {v[key(end) + "On"] && <Slider label={t(shape === "round" ? "wallRibs.rampRadius" : "wallRibs.rampLength")} value={v[key(end)]} min={1} max={max} step={1} unit="mm" onChange={set[key(end)]} />}
      </div>
    ))}
    {any && <Group title={t("wallRibs.rampShape")} info={t("wallRibs.rampShapeInfo")}>
      <SegmentedButtons options={RAMP_SHAPES} labels={{ linear: t("wallRibs.rampShape.linear"), round: t("wallRibs.rampShape.round"), ellipse: t("wallRibs.rampShape.ellipse") }}
        value={shape} onChange={set[key("Shape")]} />
    </Group>}
    {any && hasBosses &&
      <Toggle label={t("wallRibs.rampThrough")} checked={v[key("Through")]} onChange={set[key("Through")]} info={t("wallRibs.rampThroughInfo")} />}
    {any && rounded && key("Flush") in v &&
      <Toggle label={t(`wallRibs.rampFlush${kind}`)} checked={v[key("Flush")]} onChange={set[key("Flush")]} info={t("wallRibs.rampFlushInfo")} />}
  </>;
}

/**
 * Verrundete Kanten einer Rippenart (kind "Long" | "Cross" | "Flank": Schlüssel wallRib<kind>HeadR / RootR): Kopfradius bis zur
 * halben Dicke (vollrund) und Kehle zur Wand. Querrippen und Seiten wahlweise wie die Längsrippen (wallRib<kind>EdgesLikeLong).
 */
export function Edges({ kind, v, set, t }) {
  const like = kind !== "Long" && v.wallRibLongOn ? v[`wallRib${kind}EdgesLikeLong`] : false;
  const headMax = v.wallRibThickness / 2;
  return <Group title={t("wallRibs.edges")} info={t("wallRibs.edgesInfo")}>
    {kind !== "Long" && v.wallRibLongOn && <Toggle label={t("wallRibs.edgesLikeLong")} checked={like} onChange={set[`wallRib${kind}EdgesLikeLong`]} />}
    {!like && <>
      <Slider label={t(v[`wallRib${kind}HeadR`] >= headMax ? "wallRibs.headRFull" : "wallRibs.headR")} value={clamp(v[`wallRib${kind}HeadR`], 0, headMax)} min={0} max={headMax} step={0.25} unit="mm" onChange={set[`wallRib${kind}HeadR`]} />
      <Slider label={t("wallRibs.rootR")} value={v[`wallRib${kind}RootR`]} {...sliderBounds(`wallRib${kind}RootR`)} step={0.5} unit="mm" onChange={set[`wallRib${kind}RootR`]} />
    </>}
  </Group>;
}

/**
 * Abschnitt „Wandrippen“ (wall-ribs.js) in kausaler Reihenfolge:
 * Basis (Seite, Dicke, Höhe, Ausrichtung, Bauhöhe) → Längsrippen → Querrippen → Seitenwände → Zylinder & Knoten.
 */
export const WallRibsCard = memo(function WallRibsCard({ v, set, ribs, wall, zMouth, capAuto, capMin, stats, t }) {
  const nodes = v.wallRibNodes;
  const setNode = (i, patch) => set.wallRibNodes(list => list.map((n, k) => k === i ? { ...n, ...patch } : n));
  const setSpoke = (i, j, patch) => set.wallRibNodes(list => list.map((n, k) => k === i ? { ...n, spokes: n.spokes.map((sp, q) => q === j ? { ...sp, ...patch } : sp) } : n));
  const hostIds = ribs ? Object.keys(ribs.hosts) : [];
  const crossIds = ribs?.crossings?.map(c => c.id) ?? [];
  const hasBosses = (ribs?.bosses?.length ?? 0) > 0;
  const flankIds = ribs?.flank?.crossings?.map(c => c.id) ?? [];
  const hasFlankBosses = (ribs?.flank?.bosses?.length ?? 0) > 0;
  const rampMax = Math.max(50, Math.ceil(Math.max(0, ...Object.values(ribs?.hosts ?? {}).map(h => h.length))));
  const capLo = Math.floor(capMin * 2) / 2, capHi = Math.ceil((capAuto + v.wallRibHeight) * 2) / 2;
  const addNode = () => set.wallRibNodes(list => [...list, { ...NODE_DEFAULT, rib: hostIds[Math.floor(hostIds.length / 2)] ?? "L1", spokes: NODE_DEFAULT.spokes.map(sp => ({ ...sp })) }]);

  if (!(wall > 0)) {
    return (
      <Card title={t("card.wallRibs")} id="wandrippen" info={t("wallRibs.info")}>
        <Note>{t("wallRibs.needsWall")}</Note>
      </Card>
    );
  }

  return (
    <Card title={t("card.wallRibs")} info={t("wallRibs.info")} toggle={{ checked: v.wallRibsOn, onChange: set.wallRibsOn }}>
      <SegmentedButtons options={WALL_RIB_SIDES} labels={{ both: t("wallRibs.side.both"), top: t("wallRibs.side.top"), bottom: t("wallRibs.side.bottom") }} value={v.wallRibSide} onChange={set.wallRibSide} />
      <Slider label={t("wallRibs.thickness")} value={v.wallRibThickness} {...sliderBounds("wallRibThickness")} step={0.5} unit="mm" onChange={set.wallRibThickness} />
      <Slider label={t("wallRibs.height")} value={v.wallRibHeight} {...sliderBounds("wallRibHeight")} step={1} unit="mm" onChange={set.wallRibHeight} />
      <Toggle label={t("wallRibs.normal")} checked={v.wallRibNormal} onChange={set.wallRibNormal} info={t("wallRibs.normalInfo")} />
      <Toggle label={t("wallRibs.cap")} checked={v.wallRibCapOn} onChange={set.wallRibCapOn} info={t("wallRibs.capInfo")} />
      {v.wallRibCapOn && <>
        <Toggle label={t("wallRibs.capMouth")} checked={v.wallRibCap === null} onChange={on => set.wallRibCap(on ? null : Math.round(capAuto * 2) / 2)} />
        {v.wallRibCap !== null && <Slider label={t("wallRibs.capValue")} value={clamp(v.wallRibCap, capLo, capHi)} min={capLo} max={capHi} step={0.5} unit="mm" onChange={set.wallRibCap} />}
        {v.wallRibCap === null && <Note>{t("wallRibs.capAuto", { mm: capAuto.toFixed(1) })}</Note>}
      </>}

      {/* 1. Längsrippen */}
      <Group title={t("wallRibs.long")} info={t("wallRibs.longInfo")} toggle={{ checked: v.wallRibLongOn, onChange: set.wallRibLongOn }}>
        <Slider label={t("wallRibs.count")} value={v.wallRibLongCount} {...sliderBounds("wallRibLongCount")} step={1} unit="" onChange={set.wallRibLongCount} />
        <SegmentedButtons options={WALL_RIB_START_MODES} labels={{ throat: t("wallRibs.fromThroat"), z: t("wallRibs.fromZ") }} value={v.wallRibLongStartMode} onChange={set.wallRibLongStartMode} />
        {v.wallRibLongStartMode === "z" && <MmSlider label={t("wallRibs.startZ")} value={v.wallRibLongStart} lo={0} hi={zMouth} onChange={set.wallRibLongStart} />}
        <SegmentedButtons options={WALL_RIB_END_MODES} labels={{ mouth: t("wallRibs.toMouth"), z: t("wallRibs.toZ") }} value={v.wallRibLongEndMode} onChange={set.wallRibLongEndMode} />
        {v.wallRibLongEndMode === "z" && <MmSlider label={t("wallRibs.endZ")} value={v.wallRibLongEnd} lo={0} hi={zMouth} onChange={set.wallRibLongEnd} />}
        <Toggle label={t("wallRibs.split")} checked={v.wallRibSplitOn} onChange={set.wallRibSplitOn} info={t("wallRibs.splitInfo")} />
        {v.wallRibSplitOn && <>
          <MmSlider label={t("wallRibs.splitZ")} value={v.wallRibSplitZ} lo={0} hi={Math.min(zMouth, ribs?.split?.focus ?? zMouth)} onChange={set.wallRibSplitZ} />
          {ribs?.split?.limited && !ribs.split.blocked && <Note>{t("wallRibs.splitFocusLimited", { mm: ribs.split.z.toFixed(1) })}</Note>}
          {ribs?.split?.blocked && <Warn>{t("wallRibs.splitBlocked", { mm: ribs.split.focus.toFixed(1) })}</Warn>}
          <Slider label={t("wallRibs.splitInto")} value={v.wallRibSplitInto} {...sliderBounds("wallRibSplitInto")} step={1} unit="" onChange={set.wallRibSplitInto} />
          <Slider label={t("wallRibs.splitLength")} value={v.wallRibSplitLength} {...sliderBounds("wallRibSplitLength")} step={1} unit="mm" onChange={set.wallRibSplitLength} />
          {ribs?.split?.inflections?.length > 0 && <Note>{t("wallRibs.splitInflection", { ribs: ribs.split.inflections.join(", ") })}</Note>}
        </>}
        <Ramps kind="Long" v={v} set={set} max={rampMax} hasBosses={hasBosses} t={t} />
        <Edges kind="Long" v={v} set={set} t={t} />
      </Group>

      {/* 2. Querrippen (direkt nach Längsrippen, vor den Kreuzungs-Zylindern) */}
      <Group title={t("wallRibs.cross")} info={t("wallRibs.crossInfo")} toggle={{ checked: v.wallRibCrossOn, onChange: set.wallRibCrossOn }}>
        <Slider label={t("wallRibs.count")} value={v.wallRibCrossCount} {...sliderBounds("wallRibCrossCount")} step={1} unit="" onChange={set.wallRibCrossCount} />
        <MmSlider label={t(v.wallRibCrossCount > 1 ? "wallRibs.crossFrom" : "wallRibs.crossAt")} value={v.wallRibCrossFrom} lo={0} hi={zMouth} onChange={set.wallRibCrossFrom} />
        {v.wallRibCrossCount > 1 && <MmSlider label={t("wallRibs.crossTo")} value={v.wallRibCrossTo} lo={0} hi={zMouth} onChange={set.wallRibCrossTo} />}
        <SegmentedButtons options={WALL_RIB_CROSS_SPANS} labels={{ wall: t("wallRibs.span.wall"), ribs: t("wallRibs.span.ribs") }} value={v.wallRibCrossSpan} onChange={set.wallRibCrossSpan} />
        <Toggle label={t("wallRibs.connect")} checked={v.wallRibConnectOn} onChange={set.wallRibConnectOn} info={t("wallRibs.connectInfo")} />
        {v.wallRibConnectOn && v.wallRibCrossSpan !== "wall" && <Note>{t("wallRibs.connectNeedsWall")}</Note>}
        <Ramps kind="Cross" v={v} set={set} max={rampMax} hasBosses={hasBosses} t={t} />
        <Edges kind="Cross" v={v} set={set} t={t} />
      </Group>

      {/* 3. Seitenwände */}
      <Group title={t("wallRibs.flank")} info={t("wallRibs.flankInfo")}>
        <Slider label={t("wallRibs.flankHeight")} value={v.wallRibFlankHeight} {...sliderBounds("wallRibFlankHeight")} step={0.5} unit="mm" onChange={set.wallRibFlankHeight} />
        <Toggle label={t("wallRibs.flankLong")} checked={v.wallRibFlankLongOn} onChange={set.wallRibFlankLongOn} />
        {v.wallRibFlankLongOn && <>
          <Slider label={t("wallRibs.count")} value={v.wallRibFlankLongCount} {...sliderBounds("wallRibFlankLongCount")} step={1} unit="" onChange={set.wallRibFlankLongCount} />
          <SegmentedButtons options={WALL_RIB_START_MODES} labels={{ throat: t("wallRibs.fromThroat"), z: t("wallRibs.fromZ") }} value={v.wallRibFlankLongStartMode} onChange={set.wallRibFlankLongStartMode} />
          {v.wallRibFlankLongStartMode === "z" && <MmSlider label={t("wallRibs.startZ")} value={v.wallRibFlankLongStart} lo={0} hi={zMouth} onChange={set.wallRibFlankLongStart} />}
          <SegmentedButtons options={WALL_RIB_END_MODES} labels={{ mouth: t("wallRibs.toMouth"), z: t("wallRibs.toZ") }} value={v.wallRibFlankLongEndMode} onChange={set.wallRibFlankLongEndMode} />
          {v.wallRibFlankLongEndMode === "z" && <MmSlider label={t("wallRibs.endZ")} value={v.wallRibFlankLongEnd} lo={0} hi={zMouth} onChange={set.wallRibFlankLongEnd} />}
          <Ramps kind="FlankLong" v={v} set={set} max={rampMax} hasBosses={hasFlankBosses} t={t} />
        </>}
        <Toggle label={t("wallRibs.flankCross")} checked={v.wallRibFlankCrossOn} onChange={set.wallRibFlankCrossOn} />
        {v.wallRibFlankCrossOn && <>
          <SegmentedButtons options={FLANK_CROSS_MODES} labels={{ own: t("wallRibs.flankCrossOwn"), deck: t("wallRibs.flankCrossDeck") }} value={v.wallRibFlankCrossMode} onChange={set.wallRibFlankCrossMode} />
          {v.wallRibFlankCrossMode === "own" && <>
            <Slider label={t("wallRibs.count")} value={v.wallRibFlankCrossCount} {...sliderBounds("wallRibFlankCrossCount")} step={1} unit="" onChange={set.wallRibFlankCrossCount} />
            <MmSlider label={t(v.wallRibFlankCrossCount > 1 ? "wallRibs.crossFrom" : "wallRibs.crossAt")} value={v.wallRibFlankCrossFrom} lo={0} hi={zMouth} onChange={set.wallRibFlankCrossFrom} />
            {v.wallRibFlankCrossCount > 1 && <MmSlider label={t("wallRibs.crossTo")} value={v.wallRibFlankCrossTo} lo={0} hi={zMouth} onChange={set.wallRibFlankCrossTo} />}
          </>}
          {v.wallRibFlankCrossMode === "deck" && !v.wallRibCrossOn && <Note>{t("wallRibs.flankNoDeckCross")}</Note>}
          <Ramps kind="FlankCross" v={v} set={set} max={Math.max(50, Math.ceil(capAuto * 2))} hasBosses={hasFlankBosses} t={t} />
        </>}
        {v.wallRibFlankLongOn && (v.wallRibFlankCrossOn || (v.wallRibConnectOn && v.wallRibCrossOn && v.wallRibCrossSpan === "wall")) && <>
          <Toggle label={t("wallRibs.flankBossOn")} checked={v.wallRibFlankBossOn} onChange={set.wallRibFlankBossOn} info={t("wallRibs.flankBossInfo")} />
          {v.wallRibFlankBossOn && <>
            <SegmentedButtons options={["all", "some"]} labels={{ all: t("wallRibs.crossBossAll"), some: t("wallRibs.crossBossSome") }}
              value={v.wallRibFlankBossAll ? "all" : "some"} onChange={m => set.wallRibFlankBossAll(m === "all")} />
            {!v.wallRibFlankBossAll && flankIds.map(id => (
              <Toggle key={id} label={id.replace(/^(SL\d+)/, "$1 × ")} checked={v.wallRibFlankBossIds.includes(id)}
                onChange={on => set.wallRibFlankBossIds(list => on ? [...list.filter(x => x !== id), id] : list.filter(x => x !== id))} />
            ))}
            {!v.wallRibFlankBossAll && !flankIds.length && <Note>{t("wallRibs.noCrossings")}</Note>}
            <Slider label={t("wallRibs.bossD")} value={v.wallRibFlankBossD} {...sliderBounds("wallRibFlankBossD")} step={0.5} unit="mm" onChange={set.wallRibFlankBossD} />
            <Slider label={t("wallRibs.bossH")} value={v.wallRibFlankBossH} min={1} max={100} step={0.5} unit="mm" onChange={set.wallRibFlankBossH} />
            <Slider label={t("wallRibs.boreD")} value={v.wallRibFlankBoreD} {...sliderBounds("wallRibFlankBoreD")} step={0.1} unit="mm" onChange={set.wallRibFlankBoreD} />
            {v.wallRibFlankBoreD > 0 && <Slider label={t("wallRibs.boreDepth")} value={v.wallRibFlankBoreDepth} {...sliderBounds("wallRibFlankBoreDepth")} step={0.5} unit="mm" onChange={set.wallRibFlankBoreDepth} />}
          </>}
        </>}
        {(v.wallRibFlankLongOn || v.wallRibFlankCrossOn) && <Edges kind="Flank" v={v} set={set} t={t} />}
        {(v.wallRibFlankCrossOn || (v.wallRibCrossOn && v.wallRibConnectOn && v.wallRibCrossSpan === "wall")) && (() => {
          const rMax = Math.max(0.5, v.wallRibFlankHeight);
          return <Slider label={t("wallRibs.cornerR")} value={clamp(v.wallRibCornerR, 0, rMax)} min={0} max={rMax} step={0.5} unit="mm" onChange={set.wallRibCornerR} />;
        })()}
      </Group>

      {/* 4. Zylinder an Kreuzungen (erst nach Längs- und Querrippen) */}
      {v.wallRibLongOn && v.wallRibCrossOn && <Group title={t("wallRibs.crossBoss")} info={t("wallRibs.crossBossInfo")} toggle={{ checked: v.wallRibCrossBossOn, onChange: set.wallRibCrossBossOn }}>
        {v.wallRibNormal && <Toggle label={t("wallRibs.bossNormal")} checked={v.wallRibBossNormal} onChange={set.wallRibBossNormal} info={t("wallRibs.bossNormalInfo")} />}
        <SegmentedButtons options={["all", "some"]} labels={{ all: t("wallRibs.crossBossAll"), some: t("wallRibs.crossBossSome") }}
          value={v.wallRibCrossBossAll ? "all" : "some"} onChange={m => set.wallRibCrossBossAll(m === "all")} />
        {!v.wallRibCrossBossAll && crossIds.map(id => (
          <Toggle key={id} label={id.replace("Q", " × Q")} checked={v.wallRibCrossBossIds.includes(id)}
            onChange={on => set.wallRibCrossBossIds(list => on ? [...list.filter(x => x !== id), id] : list.filter(x => x !== id))} />
        ))}
        {!v.wallRibCrossBossAll && !crossIds.length && <Note>{t("wallRibs.noCrossings")}</Note>}
        <Slider label={t("wallRibs.bossD")} value={v.wallRibCrossBossD} {...sliderBounds("wallRibCrossBossD")} step={0.5} unit="mm" onChange={set.wallRibCrossBossD} />
        <Slider label={t("wallRibs.bossH")} value={v.wallRibCrossBossH} min={1} max={100} step={0.5} unit="mm" onChange={set.wallRibCrossBossH} />
        <BossShort short={stats?.bossShort} src="cross" onRaise={set.wallRibCrossBossH} t={t} />
        <Slider label={t("wallRibs.boreD")} value={v.wallRibCrossBoreD} {...sliderBounds("wallRibCrossBoreD")} step={0.1} unit="mm" onChange={set.wallRibCrossBoreD} />
        {v.wallRibCrossBoreD > 0 && <Slider label={t("wallRibs.boreDepth")} value={v.wallRibCrossBoreDepth} {...sliderBounds("wallRibCrossBoreDepth")} step={0.5} unit="mm" onChange={set.wallRibCrossBoreDepth} />}
      </Group>}

      {/* 5. Abzweige und freie Knoten */}
      <Group title={t("wallRibs.nodes")} info={t("wallRibs.nodesInfo")}>
        {v.wallRibNormal && hasBosses && !(v.wallRibLongOn && v.wallRibCrossOn && v.wallRibCrossBossOn) && (
          <Toggle label={t("wallRibs.bossNormal")} checked={v.wallRibBossNormal} onChange={set.wallRibBossNormal} info={t("wallRibs.bossNormalInfo")} />
        )}
        {nodes.map((node, i) => {
          const host = ribs?.hosts[node.rib];
          return (
            <Group key={i} title={t("wallRibs.node", { n: i + 1 })} action={{ label: "✕", title: t("wallRibs.removeNode"), onClick: () => set.wallRibNodes(list => list.filter((_, k) => k !== i)) }}>
              {hostIds.length > 0 && <SegmentedButtons options={hostIds.includes(node.rib) ? hostIds : [...hostIds, node.rib]} value={node.rib} onChange={rib => setNode(i, { rib })} />}
              {!host && <Warn>{t("wallRibs.hostMissing", { rib: node.rib })}</Warn>}
              <MmSlider label={t("wallRibs.nodeS")} value={node.s} lo={0} hi={host ? host.length : Math.max(node.s, 1)} onChange={s => setNode(i, { s })} />
              {node.spokes.map((sp, j) => (
                <Group key={j} title={t("wallRibs.spoke", { n: j + 1 })} action={{ label: "✕", title: t("wallRibs.removeSpoke"), onClick: () => setNode(i, { spokes: node.spokes.filter((_, q) => q !== j) }) }}>
                  <Slider label={t("wallRibs.spokeAngle")} value={sp.angle} {...sliderBounds("spokeAngle")} step={1} unit="°" onChange={angle => setSpoke(i, j, { angle })} />
                  <Slider label={t("wallRibs.spokeLength")} value={sp.length} {...sliderBounds("spokeLength")} step={1} unit="mm" onChange={length => setSpoke(i, j, { length })} />
                </Group>
              ))}
              {node.spokes.length < MAX_SPOKES && <Button onClick={() => setNode(i, { spokes: [...node.spokes, { angle: 90, length: 60 }] })}>{t("wallRibs.addSpoke")}</Button>}
              {node.spokes.length > 0 && <Toggle label={t("wallRibs.mirror")} checked={node.mirror} onChange={mirror => setNode(i, { mirror })} />}
              <Toggle label={t("wallRibs.boss")} checked={node.boss} onChange={boss => setNode(i, { boss })} info={t("wallRibs.bossInfo")} />
              {node.boss && <>
                <Slider label={t("wallRibs.bossD")} value={node.bossD} {...sliderBounds("bossD")} step={0.5} unit="mm" onChange={bossD => setNode(i, { bossD })} />
                <Slider label={t("wallRibs.bossH")} value={node.bossH} min={1} max={100} step={0.5} unit="mm" onChange={bossH => setNode(i, { bossH })} />
                <BossShort short={stats?.bossShort} src={i} onRaise={bossH => setNode(i, { bossH })} t={t} />
                <Slider label={t("wallRibs.boreD")} value={node.boreD} {...sliderBounds("boreD")} step={0.1} unit="mm" onChange={boreD => setNode(i, { boreD })} />
                {node.boreD > 0 && <Slider label={t("wallRibs.boreDepth")} value={node.boreDepth} {...sliderBounds("boreDepth")} step={0.5} unit="mm" onChange={boreDepth => setNode(i, { boreDepth })} />}
              </>}
            </Group>
          );
        })}
        {!v.wallRibCrossOn && nodes.length > 0 && <>
          <Ramps kind="Cross" v={v} set={set} max={rampMax} hasBosses={hasBosses} t={t} />
          <Edges kind="Cross" v={v} set={set} t={t} />
        </>}
        {nodes.length < MAX_NODES && <Button onClick={addNode} disabled={!hostIds.length}>{t("wallRibs.addNode")}</Button>}
        {!hostIds.length && <Note>{t("wallRibs.noHosts")}</Note>}
      </Group>
      {ribs?.missing > 0 && <Warn>{t("wallRibs.nodesMissing", { n: ribs.missing })}</Warn>}
      {stats?.droppedBosses > 0 && <Warn>{t("wallRibs.bossesDropped", { n: stats.droppedBosses })}</Warn>}
      {stats?.limitedBores > 0 && <Warn>{t("wallRibs.boresLimited", { n: stats.limitedBores })}</Warn>}
      {stats && <Note>{t("wallRibs.summary", { n: stats.count, b: stats.bosses, cm3: (stats.volume / 1000).toFixed(0) })}</Note>}
    </Card>
  );
});
