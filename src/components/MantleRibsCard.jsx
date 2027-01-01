// Karte „Wandrippen“ für runde, ovale und rechteckige Hörner und die Radial-Ellipse (Rippen auf dem Mantel).
import { memo } from "react";
import { Card, Group, Slider, Toggle, SegmentedButtons, Button, Note, Warn } from "./ui.jsx";
import { MANTLE_RING_MODES, MANTLE_MIRRORS, MANTLE_LONG_DEFAULT, spreadMantleLong } from "../mantle-ribs.js";
import { MmSlider, Ramps, Edges } from "./WallRibsCard.jsx";
import { clamp } from "../utils.js";
import { sliderBounds } from "../bounds.js";

const MAX_LONG = 24;

/**
 * Abschnitt „Wandrippen“ für die übrigen Bauformen (mantle-ribs.js):
 * Basis → Längsrippen → Ringe → Zylinder an Kreuzungen.
 */
export const MantleRibsCard = memo(function MantleRibsCard({ v, set, ribs, wall, L, stats, t }) {
  const list = v.wallRibMantleLong;
  const setLong = (i, patch) => set.wallRibMantleLong(all => all.map((r, k) => k === i ? { ...r, ...patch } : r));
  const crossIds = ribs?.crossings?.map(c => c.id) ?? [];
  const hasBosses = (ribs?.bosses?.length ?? 0) > 0;
  const rampMax = Math.max(50, Math.ceil(L));
  const add = () => set.wallRibMantleLong(all => [...all, { ...MANTLE_LONG_DEFAULT, to: Math.round(L), mirror: "none" }]);
  const numbers = (() => {
    let n = 0;
    return (ribs?.long ?? []).length ? list.map((r, i) => {
      const own = (ribs?.longOf ?? [])[i] ?? 0, from = n + 1;
      n += own;
      return own > 0 ? (own > 1 ? `L${from}–L${n}` : `L${from}`) : null;
    }) : list.map(() => null);
  })();

  if (!(wall > 0)) {
    return (
      <Card title={t("card.wallRibs")} id="wandrippen" info={t("mantleRibs.info")}>
        <Note>{t("wallRibs.needsWall")}</Note>
      </Card>
    );
  }

  return (
    <Card title={t("card.wallRibs")} info={t("mantleRibs.info")} toggle={{ checked: v.wallRibsOn, onChange: set.wallRibsOn }}>
      <Slider label={t("wallRibs.thickness")} value={v.wallRibThickness} {...sliderBounds("wallRibThickness")} step={0.5} unit="mm" onChange={set.wallRibThickness} />
      <Slider label={t("wallRibs.height")} value={v.wallRibHeight} {...sliderBounds("wallRibHeight")} step={1} unit="mm" onChange={set.wallRibHeight} />

      <Group title={t("wallRibs.long")} info={t("mantleRibs.longInfo")} toggle={{ checked: v.wallRibLongOn, onChange: set.wallRibLongOn }}>
        {list.map((r, i) => (
          <Group key={i} title={`${t("mantleRibs.entry", { n: i + 1 })}${numbers[i] ? ` (${numbers[i]})` : ""}`}
            action={{ label: "✕", title: t("mantleRibs.remove"), onClick: () => set.wallRibMantleLong(all => all.filter((_, k) => k !== i)) }}>
            <Slider label={t("mantleRibs.angle")} value={clamp(r.angle, -180, 180)} {...sliderBounds("mantleAngle")} step={1} unit="°" onChange={angle => setLong(i, { angle })} />
            <MmSlider label={t("mantleRibs.from")} value={r.from} lo={0} hi={L} onChange={from => setLong(i, { from })} />
            <MmSlider label={t("mantleRibs.to")} value={r.to} lo={0} hi={L} onChange={to => setLong(i, { to })} />
            <SegmentedButtons options={MANTLE_MIRRORS} labels={{ none: t("mantleRibs.mirror.none"), lr: t("mantleRibs.mirror.lr"), tb: t("mantleRibs.mirror.tb"), both: t("mantleRibs.mirror.both") }}
              value={r.mirror} onChange={mirror => setLong(i, { mirror })} />
          </Group>
        ))}
        {list.length < MAX_LONG && <Button onClick={add}>{t("mantleRibs.add")}</Button>}
        {list.length > 1 && <Button onClick={() => set.wallRibMantleLong(all => spreadMantleLong(all))}>{t("mantleRibs.spread")}</Button>}
        {!list.length && <Note>{t("mantleRibs.empty")}</Note>}
        <Ramps kind="Long" v={v} set={set} max={rampMax} hasBosses={hasBosses} t={t} />
        <Edges kind="Long" v={v} set={set} t={t} />
      </Group>

      <Group title={t("mantleRibs.rings")} info={t("mantleRibs.ringsInfo")} toggle={{ checked: v.wallRibCrossOn, onChange: set.wallRibCrossOn }}>
        <SegmentedButtons options={MANTLE_RING_MODES} labels={{ wave: t("mantleRibs.mode.wave"), plane: t("mantleRibs.mode.plane") }} value={v.wallRibRingMode} onChange={set.wallRibRingMode} />
        <Slider label={t("wallRibs.count")} value={v.wallRibCrossCount} {...sliderBounds("wallRibCrossCount")} step={1} unit="" onChange={set.wallRibCrossCount} />
        <MmSlider label={t(v.wallRibCrossCount > 1 ? "wallRibs.crossFrom" : "wallRibs.crossAt")} value={v.wallRibCrossFrom} lo={0} hi={L} onChange={set.wallRibCrossFrom} />
        {v.wallRibCrossCount > 1 && <MmSlider label={t("wallRibs.crossTo")} value={v.wallRibCrossTo} lo={0} hi={L} onChange={set.wallRibCrossTo} />}
        <Edges kind="Cross" v={v} set={set} t={t} />
      </Group>

      {v.wallRibLongOn && v.wallRibCrossOn && <Group title={t("wallRibs.crossBoss")} info={t("mantleRibs.bossInfo")} toggle={{ checked: v.wallRibCrossBossOn, onChange: set.wallRibCrossBossOn }}>
        <SegmentedButtons options={["all", "some"]} labels={{ all: t("wallRibs.crossBossAll"), some: t("wallRibs.crossBossSome") }}
          value={v.wallRibCrossBossAll ? "all" : "some"} onChange={m => set.wallRibCrossBossAll(m === "all")} />
        {!v.wallRibCrossBossAll && crossIds.map(id => (
          <Toggle key={id} label={id.replace("Q", " × Q")} checked={v.wallRibCrossBossIds.includes(id)}
            onChange={on => set.wallRibCrossBossIds(all => on ? [...all.filter(x => x !== id), id] : all.filter(x => x !== id))} />
        ))}
        {!v.wallRibCrossBossAll && !crossIds.length && <Note>{t("wallRibs.noCrossings")}</Note>}
        <Slider label={t("wallRibs.bossD")} value={v.wallRibCrossBossD} {...sliderBounds("wallRibCrossBossD")} step={0.5} unit="mm" onChange={set.wallRibCrossBossD} />
        <Slider label={t("wallRibs.bossH")} value={v.wallRibCrossBossH} min={1} max={100} step={0.5} unit="mm" onChange={set.wallRibCrossBossH} />
        <Slider label={t("wallRibs.boreD")} value={v.wallRibCrossBoreD} {...sliderBounds("wallRibCrossBoreD")} step={0.1} unit="mm" onChange={set.wallRibCrossBoreD} />
        {v.wallRibCrossBoreD > 0 && <Slider label={t("wallRibs.boreDepth")} value={v.wallRibCrossBoreDepth} {...sliderBounds("wallRibCrossBoreDepth")} step={0.5} unit="mm" onChange={set.wallRibCrossBoreDepth} />}
      </Group>}

      {stats?.droppedRings > 0 && <Warn>{t("mantleRibs.ringsDropped", { n: stats.droppedRings })}</Warn>}
      {stats?.droppedBosses > 0 && <Warn>{t("wallRibs.bossesDropped", { n: stats.droppedBosses })}</Warn>}
      {stats?.limitedBores > 0 && <Warn>{t("wallRibs.boresLimited", { n: stats.limitedBores })}</Warn>}
      {stats && <Note>{t("wallRibs.summary", { n: stats.count, b: stats.bosses, cm3: (stats.volume / 1000).toFixed(0) })}</Note>}
    </Card>
  );
});
