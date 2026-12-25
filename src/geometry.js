// Abgeleitete Geometrie aus den Reglerwerten: Grenzen, Lösung, Verrundung, Übergang, Flansch und
// die Schalen-Umrisse der Ansichten. Läuft im Web Worker (geometry.worker.js), damit der
// Haupt-Thread beim Ziehen nur zeichnet; die App rechnet nur den allerersten Stand direkt.
//
// Jede Stufe hängt nur an ihren eigenen Eingaben und ist zwischengespeichert (cached): ein Regler
// rechnet nur neu, was er betrifft. Jedes Ergebnis trägt eine Version; die App behält bei gleicher
// Version ihr bisheriges Objekt (adoptGeometry) – so bleiben memo/useMemo dahinter wirksam, auch
// wenn die Daten als Kopie aus dem Worker kommen.
import { createHornMath, computeFillet, computeFilletClothoid, makeProfile, throatMorph, mouthRounding, lengthOffset } from "./horn-math.js";
import { shellPlanOutline, shellProfileOutline } from "./horn-mesh.js";
import { layoutFlange, layoutMouthFlange } from "./bodies.js";
import { resolveVanes } from "./vanes.js";
import { resolveWallRibs } from "./wall-ribs.js";
import { linspace } from "./utils.js";
import { ovalSolution, ovalAxisSpec } from "./oval.js";
import { ovalShellOutline, ovalMantle } from "./oval-mesh.js";
import { roundMantle } from "./round-mesh.js";
import { ellipseMantle } from "./ellipse-mesh.js";
import { resolveMantleRibs, mantleRibSpec } from "./mantle-ribs.js";

export const L_MAX = 1200;   // Obergrenze des L-Reglers [mm]; mit Raumecke gilt maxLWithRaumecke, falls kleiner

export const FLARE_MIN_SPAN = 20;   // kürzeste senkrechte Aufweitung des Radialhorns [mm]
// Radialhorn bei größtem Lₜ: die Traktrix endet so weit vor dem Maximum, dass ein unsichtbar kurzer gerader Bereich bleibt – bei Länge null
// riss das Netz auf. Mit Wand muss er länger sein als der Betrag, um den die versetzte Naht sonst hinter dem Mund läge (≈ t²/2r), sonst
// war die Stirnfläche der Seitenwand nicht eben und der STEP-Export brach ab [mm]
const LT_SLACK = 0.05;

function solveWithStraight(m, L, Lt, LtMax, rt, dw, dh, t) {
  let lt = Math.max(0, Math.min(Lt, LtMax - LT_SLACK));
  let s = m.solveHorn(L, lt, rt, dw, dh);
  for (let i = 0; i < 20 && s && lt > 0; i++) {
    const missing = Math.hypot(s.rInner, t) + LT_SLACK - s.arcR;
    if (missing <= 0) break;
    lt = Math.max(0, lt - Math.max(missing, LT_SLACK));
    s = m.solveHorn(L, lt, rt, dw, dh);
  }
  return s;
}
const RIM_MARGIN = 0.5;   // so viel gerade Wand bleibt hinter dem schrägen Mundabschluss [mm]

/**
 * Winkel des schrägen Mundabschlusses [rad], soweit die gerade Wand reicht: Die Stirnfläche nimmt außen t·tan β von ihr weg. Reicht sie bis in die
 * Traktrix, entstand dort (mit rundem Throat) ein offenes Netz – dort endet sie ohnehin am Beginn der geraden Wand.
 */
function rimAngleFor(s, mode, angle, t) {
  if (mode !== "angle" || s.round) return angle;
  const straight = Math.hypot(s.xMouth - s.xTrans, s.zMouth - s.zTrans);
  return Math.min(angle, Math.atan(Math.max(0, straight - RIM_MARGIN) / t));
}

/** Reglerwerte, von denen die Geometrie abhängt (alles andere – Simulation, Ansicht – nicht). */
export const GEOMETRY_KEYS = [
  "hornShape", "boxCorner", "crossShape", "flareMode", "flareZ", "rimMode", "rimAngle", "ovalRimMode", "ovalRimAngle", "ovalL", "ovalHFamily", "ovalHMouth", "ovalHAngle", "ovalHLt", "ovalHT", "ovalVFamily", "ovalVMouth", "ovalVAngle", "ovalVLt", "ovalVT", "throatDiam", "openingAngle", "L", "Lt", "dw", "dh", "hMouth", "curve", "hypexT", "showRaumecke", "showWandstaerke",
  "wandstaerke", "filletOn", "filletR", "filletClothoidOn", "filletClothoidLength", "clothoidOn", "clothoidLength", "arcOn", "arcRadius", "morphOn", "morphLength", "mouthRoundOn", "mouthRoundR", "flangeOn", "flangeD",
  "flangeT", "holeCount", "holeCircle", "holeD", "holeAngle", "ribsOn", "ribThickness", "ribLength", "ribTaperOn", "ribEndRim", "ribEndTip", "ribHeadR", "ribRootR", "roundOn", "roundR", "edgeOn", "edgeR",
  "vanesOn", "vaneCount", "vaneThickness", "vaneStartMode", "vaneStart", "vaneEndMode", "vaneEnd", "vaneTipStart", "vaneTipEnd", "vaneTipLength",
  "vaneStagger", "vaneStages", "vaneStagesAuto", "vaneStageMode", "vaneStageChannel", "vaneStageZ1", "vaneStageZ2", "vaneStageZ3",
  "wallRibsOn", "wallRibSide", "wallRibThickness", "wallRibHeight", "wallRibLongRampStartOn", "wallRibLongRampStart", "wallRibLongRampEndOn", "wallRibLongRampEnd", "wallRibCrossRampStartOn", "wallRibCrossRampStart", "wallRibCrossRampEndOn", "wallRibCrossRampEnd", "wallRibLongRampThrough", "wallRibCrossRampThrough", "wallRibCrossRampFlush", "wallRibCapOn", "wallRibCap", "wallRibNormal", "wallRibBossNormal",
  "wallRibLongOn", "wallRibLongCount", "wallRibLongStartMode", "wallRibLongStart", "wallRibLongEndMode", "wallRibLongEnd",
  "wallRibSplitOn", "wallRibSplitZ", "wallRibSplitInto", "wallRibSplitLength",
  "wallRibCrossBossOn", "wallRibCrossBossAll", "wallRibCrossBossIds", "wallRibCrossBossD", "wallRibCrossBossH", "wallRibCrossBoreD", "wallRibCrossBoreDepth",
  "wallRibCrossOn", "wallRibCrossCount", "wallRibCrossFrom", "wallRibCrossTo", "wallRibCrossSpan", "wallRibNodes", "wallRibMantleLong", "wallRibRingMode",
  "wallRibFlankHeight", "wallRibFlankLongOn", "wallRibFlankLongCount", "wallRibFlankLongStartMode", "wallRibFlankLongStart", "wallRibFlankLongEndMode", "wallRibFlankLongEnd", "wallRibFlankCrossOn", "wallRibFlankCrossMode", "wallRibFlankCrossCount", "wallRibFlankCrossFrom", "wallRibFlankCrossTo", "wallRibConnectOn", "wallRibCornerR",
  "wallRibLongHeadR", "wallRibLongRootR", "wallRibCrossEdgesLikeLong", "wallRibCrossHeadR", "wallRibCrossRootR", "wallRibFlankEdgesLikeLong", "wallRibFlankHeadR", "wallRibFlankRootR",
  "wallRibFlankLongRampStartOn", "wallRibFlankLongRampStart", "wallRibFlankLongRampEndOn", "wallRibFlankLongRampEnd", "wallRibFlankLongRampThrough", "wallRibFlankCrossRampStartOn", "wallRibFlankCrossRampStart", "wallRibFlankCrossRampEndOn", "wallRibFlankCrossRampEnd", "wallRibFlankCrossRampThrough", "wallRibFlankCrossRampFlush", "wallRibFlankBossOn", "wallRibFlankBossAll", "wallRibFlankBossIds", "wallRibFlankBossD", "wallRibFlankBossH", "wallRibFlankBoreD", "wallRibFlankBoreDepth", "wallRibLongRampShape", "wallRibCrossRampShape", "wallRibFlankLongRampShape", "wallRibFlankCrossRampShape",
  "mouthFlangeOn", "mouthFlangeT", "mouthFlangeW", "mouthFlangeR", "mouthHoleMode", "mouthHolesX", "mouthHolesY", "mouthHoles", "mouthHoleAngle", "mouthHoleD", "mouthHoleEdge", "mouthSinkOn", "mouthSinkD",
];

/** Vorgabe des Mundflanschs (s.mouthFlange, mouth-flange.js) aus den Reglerwerten oder null: nur mit Wandstärke. */
const mouthSpec = p => p.showWandstaerke && p.mouthFlangeOn ? {
  thickness: p.mouthFlangeT, width: p.mouthFlangeW, radius: p.mouthFlangeR, mode: p.mouthHoleMode, nx: p.mouthHolesX, ny: p.mouthHolesY,
  count: p.mouthHoles, angle: p.mouthHoleAngle, holeD: p.mouthHoleD, sinkD: p.mouthSinkOn ? p.mouthSinkD : 0, edge: p.mouthHoleEdge,
} : null;

/** Reglerwerte des Flanschs (Schlüssel der Stufe) und die Vorgabe daraus; fallback: Ø ohne eigene Vorgabe. */
const FLANGE_KEYS = ["flangeOn", "flangeD", "flangeT", "holeCount", "holeCircle", "holeD", "holeAngle", "ribsOn", "ribThickness", "ribLength", "ribTaperOn", "ribEndRim", "ribEndTip", "ribHeadR", "ribRootR", "roundOn", "roundR"];
const flangeKey = p => FLANGE_KEYS.map(k => p[k]);
const flangeSpec = (p, fallback) => ({
  diameter: p.flangeD, fallback, thickness: p.flangeT,
  holes: { count: p.holeCount, circle: p.holeCircle, diameter: p.holeD, angle: p.holeAngle },
  ribs: p.ribsOn ? { thickness: p.ribThickness, length: p.ribLength, end: p.ribTaperOn ? { rim: Math.min(p.ribEndRim, p.ribThickness), tip: Math.min(p.ribEndTip, p.ribThickness) } : null,
    ...(p.ribHeadR > 0 || p.ribRootR > 0) && { edges: { head: Math.min(p.ribHeadR, p.ribThickness / 2), root: p.ribRootR } } } : null,
  round: p.roundOn ? p.roundR : 0,
});

/**
 * Vorgabe der Wandrippen (wall-ribs.js, resolveWallRibs) aus den Reglerwerten. Höhenbegrenzung ohne eigenen Wert: die halbe
 * Mundhöhe außen (hMouth/2 + Wand) – so steht das Horn weiter auf der Mundkante des Bodens.
 */
export const wallRibSpec = (p, wall) => ({
  side: p.wallRibSide, thickness: p.wallRibThickness, height: p.wallRibHeight, ramps: {
    long: { start: p.wallRibLongRampStartOn ? p.wallRibLongRampStart : 0, end: p.wallRibLongRampEndOn ? p.wallRibLongRampEnd : 0, through: p.wallRibLongRampThrough, shape: p.wallRibLongRampShape },
    cross: { start: p.wallRibCrossRampStartOn ? p.wallRibCrossRampStart : 0, end: p.wallRibCrossRampEndOn ? p.wallRibCrossRampEnd : 0, through: p.wallRibCrossRampThrough, flush: p.wallRibCrossRampFlush, shape: p.wallRibCrossRampShape },
  },
  cap: p.wallRibCapOn ? p.wallRibCap ?? p.hMouth / 2 + wall : null,
  normal: !!p.wallRibNormal, bossNormal: !!p.wallRibBossNormal,
  // verrundete Kanten: Querrippen und Seiten wahlweise wie die Längsrippen (nur, wenn es die gibt)
  edges: (() => {
    const long = { head: p.wallRibLongHeadR, root: p.wallRibLongRootR };
    const like = on => p.wallRibLongOn && on;
    return {
      long,
      cross: like(p.wallRibCrossEdgesLikeLong) ? long : { head: p.wallRibCrossHeadR, root: p.wallRibCrossRootR },
      flank: like(p.wallRibFlankEdgesLikeLong) ? long : { head: p.wallRibFlankHeadR, root: p.wallRibFlankRootR },
    };
  })(),
  long: p.wallRibLongOn ? {
    count: p.wallRibLongCount, start: { mode: p.wallRibLongStartMode, value: p.wallRibLongStart }, end: { mode: p.wallRibLongEndMode, value: p.wallRibLongEnd },
    split: p.wallRibSplitOn ? { z: p.wallRibSplitZ, into: p.wallRibSplitInto, length: p.wallRibSplitLength } : null,
  } : null,
  cross: p.wallRibCrossOn ? { count: p.wallRibCrossCount, from: p.wallRibCrossFrom, to: p.wallRibCrossTo, span: p.wallRibCrossSpan } : null,
  crossBosses: p.wallRibCrossBossOn ? {
    all: p.wallRibCrossBossAll, ids: p.wallRibCrossBossIds ?? [],
    boss: { d: p.wallRibCrossBossD, h: p.wallRibCrossBossH, bore: p.wallRibCrossBoreD, depth: p.wallRibCrossBoreDepth },
  } : null,
  flank: p.wallRibFlankLongOn || p.wallRibFlankCrossOn || p.wallRibConnectOn ? {
    height: p.wallRibFlankHeight, corner: p.wallRibCornerR, connect: p.wallRibConnectOn, ramps: {
      long: { start: p.wallRibFlankLongRampStartOn ? p.wallRibFlankLongRampStart : 0, end: p.wallRibFlankLongRampEndOn ? p.wallRibFlankLongRampEnd : 0, through: p.wallRibFlankLongRampThrough, shape: p.wallRibFlankLongRampShape },
      cross: { start: p.wallRibFlankCrossRampStartOn ? p.wallRibFlankCrossRampStart : 0, end: p.wallRibFlankCrossRampEndOn ? p.wallRibFlankCrossRampEnd : 0, through: p.wallRibFlankCrossRampThrough, flush: p.wallRibFlankCrossRampFlush, shape: p.wallRibFlankCrossRampShape },
    },
    bosses: p.wallRibFlankBossOn ? {
      all: p.wallRibFlankBossAll, ids: p.wallRibFlankBossIds ?? [],
      boss: { d: p.wallRibFlankBossD, h: p.wallRibFlankBossH, bore: p.wallRibFlankBoreD, depth: p.wallRibFlankBoreDepth },
    } : null,
    long: p.wallRibFlankLongOn ? {
      count: p.wallRibFlankLongCount, start: { mode: p.wallRibFlankLongStartMode, value: p.wallRibFlankLongStart },
      end: { mode: p.wallRibFlankLongEndMode, value: p.wallRibFlankLongEnd },
    } : null,
    cross: p.wallRibFlankCrossOn ? { mode: p.wallRibFlankCrossMode, count: p.wallRibFlankCrossCount, from: p.wallRibFlankCrossFrom, to: p.wallRibFlankCrossTo } : null,
  } : null,
  nodes: (p.wallRibNodes ?? []).map(n => ({
    rib: n.rib, s: n.s, spokes: n.spokes, mirror: n.mirror, boss: n.boss ? { d: n.bossD, h: n.bossH, bore: n.boreD, depth: n.boreDepth } : null,
  })),
});

/** Teilergebnisse mit Version (Objekte, deren Gleichheit nachgelagert zählt). */
const VERSIONED = ["s", "fillet", "morph", "flange", "mouthFlange", "vanes", "wallRibs", "shellOuter", "shellCut"];

/**
 * Rechenkern mit Zwischenspeichern. compute(params) → { params, values, versions }.
 * values: s, fillet, morph, flange, vanes (Lamellen, aufgelöst), wallRibs (Wandrippen, Draufsicht), shellOuter (Draufsicht), shellCut (Seitenriss), Grenzen
 * (LtMin, LtMax, LtClamped, LtMinClothoid, LMaxRaumecke, Lmin, Lmax, LClamped – Längen wie angezeigt,
 * mit Raumecke ab der Hut-Spitze, ohne ab dem Flansch; s rechnet intern immer ab der Hut-Spitze), warnings, wall, edge.
 * versions: je Eintrag aus VERSIONED, eindeutig über Kerne hinweg.
 */
export function createGeometryEngine() {
  // Kennung des Kerns: Worker und Haupt-Thread zählen getrennt, Versionen dürfen sich nicht verwechseln
  const id = Math.random().toString(36).slice(2, 10);
  const cache = {};
  // Stufe name: neu rechnen nur bei geändertem Schlüssel; Version zählt mit
  const stage = (name, deps, f) => {
    const key = JSON.stringify(deps);
    const c = cache[name] ??= { key: undefined, value: undefined, version: 0 };
    if (c.key !== key) { c.key = key; c.value = f(); c.version++; }
    return c;
  };

  // Ovale Form: Ellipsen aus zwei Profilkurven (oval.js). Ohne Raumecke, Treiberbreite/-tiefe, vertikales Profil des Radialhorns, Verrundungen,
  // Schale, Flansch und Lamellen (folgen später); die Längen der Regler gelten unmittelbar (Länge bis zur ebenen Mundfläche)
  function computeOval(input) {
    const rt = input.throatDiam / 2;
    const axis = k => ovalAxisSpec({ family: input[`oval${k}Family`], mouth: input[`oval${k}Mouth`], angle: input[`oval${k}Angle`], Lt: input[`oval${k}Lt`], T: input[`oval${k}T`] });
    const h = axis("H"), v = axis("V");
    const rim = { mode: input.ovalRimMode, angle: input.ovalRimAngle * Math.PI / 180 };
    // der Mundabschluss gehört zur Schale: ohne Wand ändert er die Lösung (und damit Simulation und Luftkörper) nicht
    const mouth = mouthSpec(input);
    const rimKey = JSON.stringify([input.showWandstaerke ? rim : "-", mouth]);
    const box = input.hornShape === "box" ? { r: input.boxCorner } : null;
    const shapeKey = JSON.stringify([h, v, box]);
    const sol = stage("ovalSolution", [rt, input.ovalL, shapeKey, rimKey], () => ovalSolution({ rt, L: input.ovalL, h, v, rim: input.showWandstaerke ? rim : undefined, box })).value;
    // Mundflansch: er ersetzt den Mundabschluss (die Platte ist eben)
    const s = stage("s", ["oval", rt, input.ovalL, shapeKey, rimKey], () => sol.s && mouth ? { ...sol.s, rim: { mode: "plane", angle: 0 }, mouthFlange: mouth } : sol.s);
    const none = name => stage(name, ["oval"], () => null);
    const sv = s.value, wall = input.showWandstaerke ? input.wandstaerke : 0;
    // Flansch nur an der Schale; Ø und Lochkreis gegen die Außenfläche aufgelöst (ohne Treiberbreite: kein Ersatz-Ø)
    const flange = stage("flange", [s.version, wall, ...flangeKey(input)],
      () => sv && wall > 0 && input.flangeOn ? layoutFlange(sv, rt, null, null, wall, flangeSpec(input, 0), 0, null) : null);
    // Schalen-Umriss der beiden Profilansichten (Schnitt durch die Wand), ab der Flanschebene
    const zShell = flange.value ? flange.value.thickness : 0;
    const mouthFlange = stage("mouthFlange", [s.version, wall, zShell], () => sv && wall > 0 ? layoutMouthFlange(sv, rt, wall, zShell) : null);
    const shellOuter = stage("shellOuter", [s.version, wall, zShell], () => sv && wall > 0 ? ovalShellOutline(sv, wall, zShell) : null);
    // Wandrippen auf dem Mantel (mantle-ribs.js): Längsrippen unter Winkeln, Ringe, Zylinder an Kreuzungen
    const ribSpec = wall > 0 && input.wallRibsOn ? mantleRibSpec(input) : null;
    const wallRibs = stage("wallRibs", ["oval", s.version, wall, zShell, JSON.stringify(ribSpec)],
      () => sv && ribSpec ? resolveMantleRibs(ribSpec, ovalMantle(sv, wall, zShell)) : null);
    const stages = { s, fillet: none("fillet"), morph: none("morph"), flange, mouthFlange, vanes: none("vanes"), wallRibs, shellOuter, shellCut: none("shellCut") };
    return {
      params: input,
      values: {
        ...Object.fromEntries(VERSIONED.map(k => [k, stages[k].value])),
        LtMin: 0, LtMax: 0, LtClamped: 0, LtMinClothoid: 0, LMaxRaumecke: null, Lmin: 20, Lmax: L_MAX, LClamped: input.ovalL, wall, edge: 0,
        warnings: { raumecke: false, ltMax: false, ltFollows: false, clothoid: null, arcNone: false, ovalProblems: sol.problems },
      },
      versions: Object.fromEntries(VERSIONED.map(k => [k, `${id}:${stages[k].version}`])),
    };
  }

  return function compute(input) {
    if (input.hornShape === "oval" || input.hornShape === "box") return computeOval(input);
    // Rundes Horn (Rotationskörper): ohne Treiberabmessungen, Raumecke, vertikales Profil und Kantenrundungen; L zählt vom Throat
    const round = input.hornShape === "round";
    // Radialhorn mit elliptischem Querschnitt (ellipse-mesh.js): rund am Throat, ohne Eckverrundungen, gerundete Längskanten und Lamellen
    const ellipse = input.hornShape === "radial" && input.crossShape === "ellipse";
    const p = round
      ? { ...input, dw: 0, dh: 0, showRaumecke: false, filletOn: false, filletClothoidOn: false, morphOn: false, mouthRoundOn: false, edgeOn: false }
      : ellipse ? { ...input, morphOn: false, mouthRoundOn: false, edgeOn: false, vanesOn: false } : input;
    const rt = p.throatDiam / 2;
    // Übergang Traktrix → Gerade: Klothoide (Länge) oder Kreisbogen (Radius), nie beides
    const blendClothoid = p.clothoidOn ? p.clothoidLength : 0, blendArc = !p.clothoidOn && p.arcOn ? p.arcRadius : 0;
    const math = stage("math", [p.openingAngle, blendClothoid, blendArc],
      () => createHornMath(p.openingAngle, { clothoid: blendClothoid, arc: blendArc }));
    const m = math.value;
    // Wandstärke vergrößert die Außenkante senkrecht zur Wand; ihre Projektion auf die
    // 45°-Raumecke verkleinert den verfügbaren Platz
    const extraBreite = p.showRaumecke && p.showWandstaerke ? (Math.cos(m.ALPHA2) + Math.sin(m.ALPHA2)) * p.wandstaerke : 0;
    const geo = [math.version, rt, p.dw, p.dh];
    // Angezeigtes L beginnt ohne Raumecke am Flansch (Throat-Ebene), gerechnet wird ab der Hut-Spitze
    // (dh + dw/2 dahinter): L hier intern, Grenzen und LClamped gehen angezeigt zurück
    // Untergrenze des Übergangsstücks (Klothoide passt, Kreisbogen beginnt hinter dem Throat) und Obergrenze (nur
    // Kreisbogen: er schrumpft sonst auf 0); gibt es für den Kreisbogen kein Fenster, bleibt Lₜ = 0 (keine Traktrix)
    const blendLimits = stage("ltBlend", [math.version, rt], () => ({ min: m.minLtForClothoid(rt), max: m.maxLtForBlend(rt) })).value;
    const LtMinClothoid = Number.isFinite(blendLimits.min) ? blendLimits.min : 0;
    const off = lengthOffset(p.dw, p.dh, p.showRaumecke);
    const ltMaxOf = Li => m.maxLt(Li, rt, p.dw, p.dh);
    // Rundes Horn: angezeigtes L reicht bis zur Mundkante (offener Mund, kein Scheitel); gerechnet wird mit dem Scheitel-L der Lösung.
    // zMouth wächst mit L – gesucht wird das Scheitel-L, dessen Mundkante bei p.L liegt (Halbieren; zu kurz → kürzestes Horn)
    const mouthOf = Li => {
      const lt = Math.min(Math.max(p.Lt, LtMinClothoid), Math.min(ltMaxOf(Li), blendLimits.max));
      return m.solveHorn(Li, lt, rt, 0, 0)?.zMouth ?? null;
    };
    const roundL = round ? stage("roundL", [...geo, p.L, p.Lt, LtMinClothoid, blendLimits.max], () => {
      const lo0 = m.minL(LtMinClothoid, rt, 0, 0);
      let lo = lo0, hi = L_MAX;
      if (mouthOf(hi) === null || mouthOf(hi) < p.L) return { L: hi, lo: lo0 };
      if ((mouthOf(lo) ?? -Infinity) >= p.L) return { L: lo, lo: lo0 };
      for (let i = 0; i < 50 && hi - lo > 1e-6; i++) { const mid = (lo + hi) / 2, z = mouthOf(mid); if (z !== null && z >= p.L) hi = mid; else lo = mid; }
      return { L: hi, lo: lo0 };
    }).value : null;
    const L = round ? roundL.L : p.L + off;

    // Grenzen für Lₜ hängen an L, nicht an Lₜ; die Klothoiden-Grenze nur an rt. Lₜ folgt der
    // Raumecke: wächst L, steigt die Untergrenze so, dass die Mundkante an der Wand bleibt – das
    // eingestellte Lₜ bleibt gespeichert und gilt wieder, sobald L kleiner wird
    const { LtMax, LtMinRaumecke } = stage("ltLimits", [...geo, L, p.showRaumecke, extraBreite], () => ({
      LtMax:         ltMaxOf(L),
      LtMinRaumecke: p.showRaumecke ? m.minLtForRaumecke(L, rt, p.dw, p.dh, extraBreite) : null,
    })).value;
    const LtMaxAll   = Math.min(LtMax, blendLimits.max);
    const LtMin     = Math.min(Math.max(LtMinRaumecke ?? 0, LtMinClothoid), LtMaxAll);
    const LtClamped = Math.min(Math.max(p.Lt, LtMin), LtMaxAll);
    // Obergrenze von L hängt am begrenzten Lₜ, nicht an L. LMaxForLt: mit diesem Lₜ (begrenzt nur,
    // wenn Lₜ nicht mehr folgen kann); LMaxRaumecke: Reglergrenze, mit folgendem Lₜ – hängt weder an L noch an Lₜ
    const { LMaxForLt } = stage("lLimits", [...geo, LtClamped, p.showRaumecke, extraBreite], () => ({
      LMaxForLt: p.showRaumecke ? m.maxLforRaumecke(LtClamped, rt, p.dw, p.dh, extraBreite) : null,
    })).value;
    // Untergrenze von L: das kürzeste Horn, das es gibt – Lₜ schrumpft dabei mit (LtMax folgt L), das eingestellte Lₜ bleibt
    // gespeichert. Hinge sie am eingestellten Lₜ, ließe sich ein kurzes L nicht eintippen (die Eingabe sprang auf minL(Lₜ))
    const Lmin = stage("lMin", [...geo, LtMinClothoid], () => m.minL(LtMinClothoid, rt, p.dw, p.dh)).value;
    const LMaxRaumecke = stage("lMaxRaumecke", [...geo, p.showRaumecke, extraBreite],
      () => p.showRaumecke ? m.maxLWithRaumecke(rt, p.dw, p.dh, extraBreite, L_MAX) : null).value;
    const LClamped = LMaxForLt !== null && L > LMaxForLt ? LMaxForLt : L;
    // Mundabschluss der Schale (rim.js): nur mit Wandstärke und nur, wenn er vom Standard (senkrecht zur Wand) abweicht – sonst bleibt s unverändert
    const rimOn = p.showWandstaerke && !!p.rimMode && p.rimMode !== "wall";
    // Beginn der senkrechten Aufweitung (nur Radialhorn): frühestens eine halbe Throat-Breite hinter dem Throat (davor höbe die Höhenregel
    // hinter dem Fokus die Throat-Ecken an), spätestens FLARE_MIN_SPAN vor dem Mundscheitel
    const flareZ = !round && p.flareMode === "z" ? p.flareZ : null;
    const mouth = round ? mouthSpec(p) : null;   // der Mund des Radialhorns ist gebogen: kein Mundflansch
    const s = stage("s", [JSON.stringify(mouth), ...geo, LClamped, LtClamped, round, ellipse, rimOn ? p.rimMode : "-", rimOn ? p.rimAngle : 0, p.showWandstaerke ? p.wandstaerke : 0, flareZ], () => {
      let solution = round ? m.solveHorn(LClamped, LtClamped, rt, p.dw, p.dh)
        : solveWithStraight(m, LClamped, LtClamped, LtMaxAll, rt, p.dw, p.dh, p.showWandstaerke ? p.wandstaerke : 0);
      if (solution && round) solution = { ...solution, round: true };
      if (solution && mouth) solution = { ...solution, mouthFlange: mouth };
      if (solution && ellipse) solution = { ...solution, ellipse: true };
      // gewählter Beginn, oder von selbst früher: reicht die Traktrix fast bis zum Mund, bliebe keine Länge für die Höhe (Sprung, offenes Netz)
      const latest = solution && solution.zApex - FLARE_MIN_SPAN;
      if (solution && !round && (flareZ !== null || solution.zInnerApex > latest))
        solution = { ...solution, zFlare: Math.min(Math.max(flareZ ?? latest, rt), latest) };
      if (solution && rimOn && !mouth) {
        const angle = p.rimAngle * Math.PI / 180, used = rimAngleFor(solution, p.rimMode, angle, p.wandstaerke);
        if (p.rimMode !== "angle" || used > 0) solution = { ...solution, rim: { mode: p.rimMode, angle: used } };
        if (used < angle - 1e-9) solution = { ...solution, rimLimited: used };
      }
      return solution;
    });
    const sv = s.value;

    // Verrundung des Übergangs Throat → Aufweitung im Seitenriss: Kreisbogen (Radius) oder Klothoide (Länge)
    const fillet = stage("fillet", [s.version, p.filletOn, p.filletClothoidOn, p.hMouth, p.curve, p.hypexT, p.filletR, p.filletClothoidLength],
      () => !sv ? null
        : p.filletOn ? computeFillet(sv, rt, p.hMouth, p.curve, p.hypexT, p.filletR)
        : p.filletClothoidOn ? computeFilletClothoid(sv, rt, p.hMouth, p.curve, p.hypexT, p.filletClothoidLength) : null);
    const profile = stage("profile", [s.version, fillet.version, p.hMouth, p.curve, p.hypexT],
      () => sv && makeProfile(sv, rt, p.hMouth, p.curve, p.hypexT, fillet.value));
    // Eckradius entlang der Wand: Übergang rund → eckig am Throat, auf das Machbare begrenzt, und/oder
    // Ecken am Mund gerundet (mouthRounding hängt am Profil)
    const morph = stage("morph", [s.version, p.morphOn, p.morphLength, p.mouthRoundOn, p.mouthRoundOn ? profile.version : 0, p.mouthRoundR], () => {
      const throat = p.morphOn && sv ? throatMorph(sv, rt, p.morphLength) : null;
      return p.mouthRoundOn && sv ? mouthRounding(sv, profile.value, throat, p.mouthRoundR) : throat;
    });

    const wall = p.showWandstaerke ? p.wandstaerke : 0;
    // gerundete Längskanten außen: Radius höchstens die Wandstärke (sonst würde die Wand an der Ecke dünner)
    const edge = wall > 0 && p.edgeOn ? Math.min(p.edgeR ?? wall, wall) : 0;
    // Flansch nur an der Schale; Ø und Lochkreis werden gegen den Außenkörper aufgelöst
    const flange = stage("flange", [profile.version, morph.version, wall, edge, p.dw, ...flangeKey(p)],
      () => sv && wall > 0 && p.flangeOn ? layoutFlange(sv, rt, profile.value, fillet.value, wall, flangeSpec(p, p.dw), edge, morph.value) : null);

    // Lamellen nur an der Schale des Radialhorns; Beginn und Ende werden gegen die Lösung aufgelöst und begrenzt
    const vanes = stage("vanes", [s.version, wall, round, p.vanesOn, p.vaneCount, p.vaneThickness, p.vaneStartMode, p.vaneStart, p.vaneEndMode, p.vaneEnd, p.vaneTipStart, p.vaneTipEnd, p.vaneTipLength,
      p.vaneStagger, p.vaneStages, p.vaneStagesAuto, p.vaneStageMode, p.vaneStageChannel, p.vaneStageZ1, p.vaneStageZ2, p.vaneStageZ3],
      () => sv && !round && p.vanesOn ? resolveVanes(sv, {
        count: p.vaneCount, thickness: p.vaneThickness,
        start: { mode: p.vaneStartMode, value: p.vaneStart }, end: { mode: p.vaneEndMode, value: p.vaneEnd },
        tip: { start: p.vaneTipStart, end: p.vaneTipEnd, length: p.vaneTipLength },
        stagger: p.vaneStagger ? { stages: p.vaneStages, auto: p.vaneStagesAuto, mode: p.vaneStageMode, channel: p.vaneStageChannel, z: [p.vaneStageZ1, p.vaneStageZ2, p.vaneStageZ3] } : null,
      }) : null);

    // Schalen-Umrisse der Ansichten (Schnitt durch die Wand), ab der Flanschebene
    const zShell = flange.value ? flange.value.thickness : 0;
    const mouthFlange = stage("mouthFlange", [s.version, wall, zShell], () => sv && wall > 0 ? layoutMouthFlange(sv, rt, wall, zShell) : null);
    const shellOuter = stage("shellOuter", [s.version, wall, zShell],
      () => sv && wall > 0 ? shellPlanOutline(sv, rt, wall, zShell) : null);
    // Wandrippen nur an der Schale des Radialhorns mit Rechteckquerschnitt: Wege in der Draufsicht, auf den Deckel beschnitten
    // rundes Horn und elliptischer Querschnitt: Rippen auf dem Mantel (mantle-ribs.js)
    const mantle = round || ellipse;
    const ribSpec = wall > 0 && p.wallRibsOn ? (mantle ? mantleRibSpec(p) : wallRibSpec(p, wall)) : null;
    const wallRibs = stage("wallRibs", [s.version, ellipse && ribSpec ? [profile.version, fillet.version] : null, shellOuter.version, wall, zShell, round, ellipse, JSON.stringify(ribSpec)],
      () => sv && ribSpec ? (round ? resolveMantleRibs(ribSpec, roundMantle(sv, rt, wall, zShell))
        : ellipse ? resolveMantleRibs(ribSpec, ellipseMantle(sv, rt, profile.value, fillet.value, wall, zShell))
        : resolveWallRibs(sv, ribSpec, shellOuter.value, zShell)) : null);
    const shellCut = stage("shellCut", [profile.version, wall, zShell, round], () => sv && wall > 0 && !round ? {
      inner: linspace(zShell, sv.zApex, 300).map(z => [profile.value(z), z]),
      outer: shellProfileOutline(sv, rt, profile.value, wall, zShell),
    } : null);

    const stages = { s, fillet, morph, flange, mouthFlange, vanes, wallRibs, shellOuter, shellCut };
    return {
      params: input,
      values: {
        ...Object.fromEntries(VERSIONED.map(k => [k, stages[k].value])),
        // Längen angezeigt (mit Raumecke ab der Hut-Spitze, ohne ab dem Flansch); LMaxRaumecke nur mit Raumecke, dort ist off = 0
        LtMin, LtMax: LtMaxAll, LtClamped, LtMinClothoid, LMaxRaumecke, Lmin: round ? mouthOf(Lmin) ?? Lmin : Lmin - off, Lmax: LMaxRaumecke ?? (round ? mouthOf(L_MAX) ?? L_MAX : L_MAX),
        LClamped: round ? sv?.zMouth ?? LClamped : LClamped - off, wall, edge,
        warnings: {
          raumecke:  LMaxRaumecke !== null && LMaxRaumecke < L_MAX && p.L >= LMaxRaumecke - 1,
          ltMax:     p.Lt > LtMaxAll,
          flareShifted: !round && flareZ === null && sv?.zFlare != null,
          rimLimited: !ellipse && sv?.rimLimited != null,
          ltFollows: LtMinRaumecke !== null && LtMinRaumecke >= LtMinClothoid && p.Lt < LtMinRaumecke - 1e-6,
          clothoid:  LtMinClothoid > LtMaxAll ? "tooLong" : p.Lt < LtMinClothoid ? "Lt" : null,
          // Kreisbogen ohne zulässige Traktrix-Länge (Radius zu klein für den Winkel): keine Traktrix
          arcNone:   blendArc > 0 && blendLimits.max <= 0,
        },
      },
      versions: Object.fromEntries(VERSIONED.map(k => [k, `${id}:${stages[k].version}`])),
    };
  };
}

/**
 * Entwurf für Exporte (DXF, PDF, STL, STEP) aus den Reglerwerten g und dem Ergebnis v der Engine –
 * derselbe Weg in App und Tests. profile: die Profilfunktion, falls schon gebaut (App: useMemo).
 */
export function exportDesign(g, v, profile = v.s && makeProfile(v.s, g.throatDiam / 2, g.hMouth, g.curve, g.hypexT, v.fillet)) {
  return {
    s: v.s, rt: g.throatDiam / 2, L: v.LClamped, hMouth: g.hMouth, curve: g.curve, hypexT: g.hypexT, fillet: v.fillet, profile,
    wall: v.wall, flange: v.flange, mouthFlange: v.mouthFlange, vanes: v.vanes, wallRibs: v.wallRibs,
    showRaumecke: g.showRaumecke, showWandstaerke: g.showWandstaerke, wandstaerke: g.wandstaerke, edgeR: v.edge, morph: v.morph,
  };
}

/**
 * Neues Ergebnis übernehmen: Teile mit gleicher Version behalten ihr bisheriges Objekt (die Kopie
 * aus dem Worker ist inhaltsgleich), damit nachgelagerte memo/useMemo nicht neu rechnen.
 */
export function adoptGeometry(prev, next) {
  if (!prev) return next;
  const values = { ...next.values };
  for (const k of VERSIONED) if (prev.versions[k] === next.versions[k]) values[k] = prev.values[k];
  return { ...next, values };
}
