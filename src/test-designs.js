// Zufällige Entwürfe für die Eigenschaftstests (fast-check): Reglerwerte über alle Bauformen, Profile,
// Wand, Flansch, Kanten, Lamellen und Rippen, auf DESIGN_DEFAULTS gesetzt. Die Bereiche folgen den
// Reglern der Oberfläche (min/max der Slider); die Engine begrenzt selbst, was davon nicht passt.
// Nur für Tests – später aus dem Schema der Entwurfswerte (Review G2). Dazu die Grundregeln (violations) und
// die bekannten Verstöße (KNOWN), die properties.test.js prüft.
import fc from "fast-check";
import { DESIGN_DEFAULTS } from "./project.js";
import { CURVES } from "./horn-math.js";
import { PROFILE_FAMILIES } from "./profiles.js";
import { RIM_MODES } from "./rim.js";
import { VANE_START_MODES, VANE_END_MODES } from "./vanes.js";
import { WALL_RIB_SIDES, WALL_RIB_CROSS_SPANS } from "./wall-ribs.js";
import { RAMP_SHAPES } from "./plate-body.js";
import { createGeometryEngine, exportDesign } from "./geometry.js";
import { hornGeometry } from "./export/stl.js";
import { hornStep } from "./export/step.js";
import { computeVolumes, meshVolume } from "./volume.js";
import { edgeCheck, bodiesOf } from "./test-helpers.js";

const int = (min, max) => fc.integer({ min, max });
/** Wert auf einem Raster (step), wie ein Regler ihn liefert. */
const stepped = (min, max, step) => fc.integer({ min: 0, max: Math.round((max - min) / step) }).map(i => +(min + i * step).toFixed(6));
const pick = list => fc.constantFrom(...list);

const SHAPE = {
  hornShape: pick(["radial", "round", "oval", "box"]),
  crossShape: pick(["rect", "ellipse"]),
  throatDiam: pick([25.4, 35.56, 50.8]),
  showRaumecke: fc.boolean(),
};

const PROFILE = {
  openingAngle: int(60, 160), L: stepped(100, 1200, 5), Lt: int(0, 400), dw: int(10, 300), dh: int(10, 250), hMouth: int(60, 600),
  curve: pick(CURVES), hypexT: stepped(0, 2, 0.05),
  roundAngle: int(10, 160), roundL: stepped(100, 1200, 5), roundLt: int(0, 400),
  ovalL: stepped(100, 1200, 5), ovalHFamily: pick(PROFILE_FAMILIES), ovalHMouth: int(80, 800), ovalHAngle: int(2, 170), ovalHLt: int(0, 400), ovalHT: stepped(0, 2, 0.05),
  ovalVFamily: pick(PROFILE_FAMILIES), ovalVMouth: int(80, 800), ovalVAngle: int(2, 170), ovalVLt: int(0, 400), ovalVT: stepped(0, 2, 0.05),
  boxCorner: int(0, 400),
  filletOn: fc.boolean(), filletR: int(1, 1000), clothoidOn: fc.boolean(), clothoidLength: int(1, 150),
  morphOn: fc.boolean(), mouthRoundOn: fc.boolean(), mouthRoundR: int(1, 100),
  rimMode: pick(RIM_MODES), rimAngle: int(0, 80), ovalRimMode: pick(RIM_MODES), ovalRimAngle: int(0, 80),
};

const BODY = {
  showWandstaerke: fc.boolean(), wandstaerke: int(1, 30),
  edgeOn: fc.boolean(), edgeR: int(1, 30),
  flangeOn: fc.boolean(), flangeT: int(2, 40), holeCount: int(0, 12), holeD: stepped(2, 20, 0.1),
  ribsOn: fc.boolean(), ribThickness: stepped(1, 20, 0.5), ribLength: int(5, 150), ribHeadR: stepped(0, 5, 0.25), ribRootR: stepped(0, 10, 0.5),
  mouthFlangeOn: fc.boolean(), mouthFlangeT: int(2, 40), mouthFlangeW: int(3, 100),
};

const VANES = {
  vanesOn: fc.boolean(), vaneCount: int(1, 8), vaneThickness: stepped(0.5, 10, 0.5),
  vaneStartMode: pick(VANE_START_MODES), vaneStart: int(0, 600), vaneEndMode: pick(VANE_END_MODES), vaneEnd: int(0, 900),
  vaneTipStart: fc.boolean(), vaneTipEnd: fc.boolean(), vaneTipLength: int(2, 40),
};

const WALL_RIBS = {
  wallRibsOn: fc.boolean(), wallRibSide: pick(WALL_RIB_SIDES), wallRibThickness: stepped(1, 20, 0.5), wallRibHeight: int(1, 80),
  wallRibLongOn: fc.boolean(), wallRibLongCount: int(1, 9),
  wallRibCrossOn: fc.boolean(), wallRibCrossCount: int(1, 12), wallRibCrossSpan: pick(WALL_RIB_CROSS_SPANS),
  wallRibLongHeadR: stepped(0, 5, 0.25), wallRibLongRootR: stepped(0, 10, 0.5),
  wallRibLongRampStartOn: fc.boolean(), wallRibLongRampEndOn: fc.boolean(), wallRibLongRampShape: pick(RAMP_SHAPES),
  wallRibCrossBossOn: fc.boolean(),
  wallRibFlankLongOn: fc.boolean(), wallRibFlankCrossOn: fc.boolean(),
};

const GROUPS = [SHAPE, PROFILE, BODY, VANES, WALL_RIBS];

/** Ein zufälliger Entwurf: vollständige Reglerwerte (DESIGN_DEFAULTS, darüber die gewürfelten). */
export const arbitraryDesign = fc.tuple(...GROUPS.map(g => fc.record(g)))
  .map(parts => Object.assign({ ...DESIGN_DEFAULTS }, ...parts));

/**
 * Zufälliger Entwurf mit Wand und mindestens einer Rippenart (Stütz-, Wand-, Seiten-, Mantelrippen, Lamellen), für das
 * Vereinen mit OpenCascade. Wenige Rippen je Art: OpenCascade braucht je Rippe Sekunden bis Minuten.
 */
export const arbitraryRibDesign = arbitraryDesign
  .map(p => ({ ...p, showWandstaerke: true, wallRibLongCount: Math.min(p.wallRibLongCount, 2), wallRibCrossCount: Math.min(p.wallRibCrossCount, 2), vaneCount: Math.min(p.vaneCount, 2) }))
  .filter(p => p.ribsOn || p.vanesOn || (p.wallRibsOn && (p.wallRibLongOn || p.wallRibCrossOn || p.wallRibFlankLongOn || p.wallRibFlankCrossOn)));

/** Schlüssel, die arbitraryDesign würfelt (für Änderungen einzelner Werte). */
export const DESIGN_KEYS = GROUPS.flatMap(g => Object.keys(g));

/**
 * Alle Grundregeln für einen Entwurf; Rückgabe: Liste der Verstöße als Text "Regel: Bauform wWand Körper: …"
 * (leer: alles erfüllt).
 * Wirft nicht – ein Absturz ist selbst ein Verstoß.
 */
export function violations(p) {
  const out = [];
  let where = p.hornShape;
  const add = (rule, detail) => out.push(`${rule}: ${where} ${detail}`);
  let v;
  try { v = createGeometryEngine()(p).values; } catch (e) { add("engine", e.message); return out; }
  if (!v.s) return out;   // keine Lösung zu diesen Werten: die App zeigt das an, kein Verstoß
  const d = exportDesign(p, v);
  where += ` w${d.wall}`;
  try {
    for (const [name, tris] of bodiesOf(hornGeometry(d).surfaces)) {
      const { open, flipped } = edgeCheck(tris);
      if (open || flipped) add("netz", `${name}: open ${open}, flipped ${flipped}`);
      else if (!(meshVolume(tris) > 0)) add("orientierung", `${name}: Volumen ${meshVolume(tris)}`);
    }
  } catch (e) { add("netz", `wirft: ${e.message}`); }
  try {
    const vol = computeVolumes(d);
    if (!(vol.air > 0)) add("volumen", `Luft ${vol.air}`);
    if (d.wall > 0 && !(vol.shell > 0)) add("volumen", `Schale ${vol.shell}`);
  } catch (e) { add("volumen", `wirft: ${e.message}`); }
  try { hornStep(d, { fileName: "x.step" }); } catch (e) { add("step", e.message); }
  return out;
}

/**
 * Bekannte Verstöße: id, was passiert, verkleinertes Beispiel (nur die auslösenden Werte, Rest DESIGN_DEFAULTS),
 * und die Muster, die sein Verstoß im Text von violations trifft. Ursachen noch nicht untersucht (Review, Schritt 3).
 */
export const KNOWN = [
  { id: "luft-offen", what: "Luftkörper undicht, STEP bricht ab",
    example: { throatDiam: 25.4, morphOn: true, openingAngle: 60, L: 100, Lt: 0, showRaumecke: false, filletOn: true, clothoidOn: true },
    match: [/^netz: radial w0 main: open [1-9]/, /^step: radial w0 .*Körper nicht geschlossen/] },
  { id: "rund-mundflansch", what: "rundes Horn ohne gerade Wand mit Mundflansch: Schale mit doppelten Flächen, STEP bricht ab",
    example: { hornShape: "round", L: 100, Lt: 100, showWandstaerke: true, mouthFlangeOn: true },
    match: [/^netz: round w\d+ main: open 0, flipped [1-9]/, /^step: round w\d+ .*Körper nicht geschlossen/] },
  { id: "schale-kanten-offen", what: "kurzes Radialhorn mit gerundeten Kanten und Übergang: Schale undicht (STEP geht durch)",
    example: { throatDiam: 25.4, morphOn: true, L: 100, showRaumecke: false, showWandstaerke: true, edgeOn: true },
    match: [/^netz: radial w\d+ main: open [1-9]/, /^step: radial w[1-9]\d* .*Körper nicht geschlossen/] },
  { id: "seitenquerrippe-offen", what: "Seiten-Querrippe dicker als die Wand: Rippenkörper undicht, STEP bricht ab",
    example: { throatDiam: 25.4, L: 100, showRaumecke: false, showWandstaerke: true, wandstaerke: 1, wallRibsOn: true, wallRibThickness: 7, wallRibFlankCrossOn: true, wallRibLongRootR: 0.5 },
    match: [/^netz: \w+ w\d+ flankCross\w*: open [1-9]/, /^step: .*Wandrippe \d+ nicht geschlossen/] },
  { id: "wandrippe-rampe-kehle", what: "Wandrippe mit Rampe am Ende und Kehle: STEP-Rippe nicht geschlossen (Netz dicht)",
    example: { curve: "linear", showWandstaerke: true, wallRibsOn: true, wallRibHeight: 1, wallRibLongRampEndOn: true, wallRibLongRootR: 1 },
    match: [/^step: .*Wandrippe \d+ nicht geschlossen/] },
  { id: "box-kleiner-mund", what: "rechteckiges Horn mit Mund kaum größer als der Throat: STEP-Körper nicht geschlossen (Netz dicht)",
    example: { hornShape: "box", boxCorner: 28, ovalHFamily: "exponential", ovalHMouth: 80, ovalVFamily: "exponential", ovalVMouth: 81, throatDiam: 25.4, showWandstaerke: true, wandstaerke: 1 },
    match: [/^step: box w\d+ .*Körper nicht geschlossen/] },
  { id: "box-doppelt", what: "rechteckiges Horn, lang und schmal: Hauptkörper mit doppelten Flächen, auch ohne Wand (STEP geht durch)",
    example: { hornShape: "box", boxCorner: 39, ovalL: 1040, ovalHFamily: "exponential", ovalHMouth: 80, ovalVFamily: "tractrixStraight", ovalVAngle: 58, ovalVLt: 0, throatDiam: 25.4 },
    match: [/^netz: box w\d+ main: open 0, flipped [1-9]/] },
  { id: "mantelrippe-offen", what: "Mantelrippe dicker als die Wand mit Kehle: Rippenkörper undicht, STEP bricht ab",
    example: { crossShape: "ellipse", throatDiam: 25.4, L: 100, Lt: 0, hMouth: 60, showRaumecke: false, showWandstaerke: true, wandstaerke: 1, wallRibsOn: true, wallRibThickness: 6, wallRibLongRootR: 2 },
    match: [/^netz: \w+ w\d+ mantle\w*: open [1-9]/, /^step: .*Wandrippe \d+ nicht geschlossen/] },
  { id: "radial-uebergang-doppelt", what: "Radialhorn mit Übergang und langer Traktrix: Schale mit doppelten Kanten (STEP geht durch)",
    example: { morphOn: true, openingAngle: 60, L: 380, Lt: 348, showRaumecke: false, showWandstaerke: true },
    match: [/^netz: radial w[1-9]\d* main: open 0, flipped [1-9]/] },
  { id: "schale-offen-kurz", what: "rechteckiges Horn, kurz mit kleinem Mund: Schale undicht (STEP geht durch)",
    example: { hornShape: "box", boxCorner: 29, ovalL: 100, ovalHFamily: "exponential", ovalHMouth: 80, ovalVFamily: "hyperbola", throatDiam: 25.4, showWandstaerke: true },
    match: [/^netz: box w[1-9]\d* main: open [1-9]/] },
  { id: "luft-uebergang-doppelt", what: "Radialhorn mit Übergang, lang bei kleinem Treiber: Luftkörper mit doppelten Kanten im Netz (STEP und STL kommen aus den Formeln, morph.js)",
    example: { morphOn: true, openingAngle: 130, L: 890, dw: 10, dh: 18 },
    match: [/^netz: radial w0 main: open 0, flipped [1-9]/] },
];

