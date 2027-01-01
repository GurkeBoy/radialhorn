// Projektdateien: ein Entwurf als JSON (*.radialhorn.json) zum Speichern, Öffnen und Teilen.
// Enthält alles, was das Horn festlegt – nicht persönliche Einstellungen (Sprache, eingeklappte
// Karten, Export-Auswahl, Ansicht an/aus). Beim Öffnen wird jeder Wert nach denselben Regeln geprüft
// wie gespeicherte Einstellungen (settings.js); ungültige oder fehlende Werte → Standard.
import { checkSetting, readSetting, writeSetting } from "./settings.js";
import { inBounds } from "./bounds.js";
import { CURVES } from "./horn-math.js";
import { PLACEHOLDER_DRIVER } from "./simulation.js";
import { fmtLength } from "./utils.js";
import { MATERIAL_KEYS } from "./wall-advice.js";
import { VANE_START_MODES, VANE_END_MODES, VANE_STAGE_MODES } from "./vanes.js";
import { PROFILE_FAMILIES } from "./profiles.js";
import { OVAL_RIM_MODES } from "./oval.js";
import { WALL_RIB_SIDES, WALL_RIB_START_MODES, WALL_RIB_END_MODES, WALL_RIB_CROSS_SPANS, checkRibNodes, checkCrossingIds, FLANK_CROSSING_ID } from "./wall-ribs.js";
import { MANTLE_RING_MODES, checkMantleLong } from "./mantle-ribs.js";
import { FLANK_CROSS_MODES } from "./flank-ribs.js";
import { RAMP_SHAPES } from "./plate-body.js";

export const PROJECT_FORMAT = "radialhorn-project";
/** L mit Raumecke ab der Hut-Spitze, ohne ab dem Flansch. Ohne Raumecke zählte L in Version 1 ab der Hut-Spitze, in 2 ab der Treiberrückseite (legacyLength, legacyLength2). */
export const PROJECT_VERSION = 3;
export const PROJECT_EXTENSION = ".radialhorn.json";

/**
 * L aus der Zeit vor Version 2 umrechnen: ohne Raumecke zählte L ab der Hut-Spitze, dann ab der
 * Treiberrückseite – um dw/2 kürzer, das Horn bleibt dasselbe. Mit Raumecke unverändert.
 */
export const legacyLength = (L, dw, showRaumecke) => showRaumecke ? L : L - dw / 2;

/**
 * L aus der Zeit vor Version 3 umrechnen: ohne Raumecke zählte L ab der Treiberrückseite, jetzt ab dem
 * Flansch (Throat-Ebene) – um die Treibertiefe dh kürzer, das Horn bleibt dasselbe. Mit Raumecke und beim
 * runden Horn (zählte schon vom Throat) unverändert.
 */
export const legacyLength2 = (L, dh, showRaumecke, round = false) => showRaumecke || round ? L : L - dh;

/**
 * Gespeicherte Einstellungen einmalig auf den aktuellen Stand bringen (Schlüssel "schema", fehlt =
 * Stand 1). Vor dem ersten Rendern aufrufen (main.jsx), nach initSettings.
 */
export function migrateSettings(storage) {
  const schema = readSetting("schema", 1, storage);
  if (schema >= 3) return;
  const L = readSetting("L", null, storage);
  if (L !== null) {
    const raumecke = readSetting("showRaumecke", DESIGN_DEFAULTS.showRaumecke, storage);
    let l = L;
    if (schema < 2) l = legacyLength(l, readSetting("dw", DESIGN_DEFAULTS.dw, storage), raumecke);
    l = legacyLength2(l, readSetting("dh", DESIGN_DEFAULTS.dh, storage), raumecke, readSetting("hornShape", DESIGN_DEFAULTS.hornShape, storage) === "round");
    writeSetting("L", l, storage);
  }
  writeSetting("schema", 3, storage);
}

/**
 * Entwurf: Schlüssel (wie die gespeicherten Einstellungen) → Standardwert. Einzige Quelle für die
 * Standardwerte dieser Einstellungen in App.jsx.
 */
export const DESIGN_DEFAULTS = {
  roundAngle: 60,          // rundes Horn: Öffnungswinkel [°], Länge ab dem Throat und Traktrix-Länge [mm] (eigene Werte, getrennt vom Radialhorn)
  roundL: 300,
  roundLt: 60,
  hornShape: "radial",     // Bauform: "radial" (Sektor mit Höhenprofil), "round" (Draufsicht-Profil um die Achse gedreht), "oval" (Ellipsen aus zwei Profilen) oder "box" (Rechteck aus denselben zwei Profilen)
  boxCorner: 20,           // rechteckig: Eckradius am Mund [mm]; er läuft vom Treiberkreis dorthin (Profile und Länge: die Werte der ovalen Form)
  ovalL: 300,              // oval: Länge Throat → ebene Mundfläche [mm]
  ovalHFamily: "tractrixStraight",   // oval: horizontales Profil (Halbachse a): Familie (profiles.js), volle Mundbreite [mm], ganzer Winkel [°], Traktrix-Länge [mm], Hypex-T
  ovalHMouth: 260,
  ovalHAngle: 100,
  ovalHLt: 60,
  ovalHT: 0.5,
  ovalVFamily: "hypex",    // oval: vertikales Profil (Halbachse b), gleiche Werte
  ovalVMouth: 150,
  ovalVAngle: 40,
  ovalVLt: 60,
  ovalVT: 0.5,
  flareMode: "tractrix",   // Radialhorn: senkrechte Aufweitung beginnt am Ende der Traktrix oder an einer gewählten Stelle ("z")
  flareZ: 200,             // gewählter Beginn der senkrechten Aufweitung, ab dem Throat [mm]
  crossShape: "rect",      // Radialhorn: Querschnitt – "rect" (Rechteck aus Bogenlänge × Höhe) oder "ellipse" (Ellipse in der Wellenfront, ellipse-mesh.js)
  rimMode: "wall",         // Radialhorn, rundes Horn, Schale: Mundabschluss der Wand – "wall" (senkrecht zur Wand, Standard), "plane" (Mundebene), "angle" (Winkel zur Mundebene [°])
  rimAngle: 30,
  ovalRimMode: "plane",    // oval, Schale: Mundabschluss – "plane" (Mundebene), "wall" (senkrecht zur Wand), "angle" (Winkel zur Mundebene [°])
  ovalRimAngle: 30,
  throatDiam: 50.8,
  throatCustom: false,
  morphOn: false,          // Übergang rund → eckig am Throat
  morphLength: null,       // Länge entlang der Wand [mm]; null: Throat-Durchmesser
  mouthRoundOn: false,     // Ecken am Mund gerundet (weicher Übergang vom Throat)
  mouthRoundR: 20,         // Eckradius am Mund [mm]
  openingAngle: 140,
  L: 500,
  Lt: 60,
  dw: 182,                 // BMS 4591: Ø 182 mm
  dh: 90,                  // BMS 4591: Tiefe 90 mm
  hMouth: 200,
  curve: "exponential",
  hypexT: 0.5,
  showRaumecke: true,
  showWandstaerke: false,
  wandstaerke: 20,
  filletOn: false,
  filletR: 100,
  clothoidOn: false,
  clothoidLength: 30,
  arcOn: false,            // Übergang Traktrix → Gerade als Kreisbogen (statt Klothoide), Radius [mm]
  arcRadius: 120,
  filletClothoidOn: false, // Verrundung Throat → Aufweitung als Klothoide (statt Kreisbogen), Länge [mm]
  filletClothoidLength: 60,
  edgeOn: false,
  edgeR: null,             // null: Wandstärke
  flangeOn: false,
  flangeD: null,           // null: Treiberbreite dw, mind. Schale + Bohrungen
  flangeT: 10,
  holeCount: 4,
  holeCircle: 101.6,       // Bohrbild BMS 4591: 4 × M6 auf Ø 101,6 mm; null: mittig im Flanschring
  holeD: 6.6,
  holeAngle: 0,            // 0°: Bohrungen auf 3, 12, 9, 6 Uhr
  ribsOn: false,           // Stützrippen am Flansch, mittig zwischen den Bohrungen (so viele wie Bohrungen)
  ribThickness: 4,
  ribTaperOn: false,       // Stützrippen laufen zum Flanschrand und zur Spitze am Horn spitz zu
  ribEndRim: 1,            // Endbreite der verjüngten Stützrippen am Flanschrand [mm], höchstens die Rippendicke
  ribEndTip: 1,            // Endbreite an der Spitze am Horn (Richtung Mund) [mm]
  ribHeadR: 0,             // Kopfradius der Stützrippen an der Schräge [mm], höchstens die halbe Dicke (0 = scharfkantig)
  ribRootR: 0,             // Kehle der Stützrippen zu Platte und Wand [mm] (0 = keine)
  vanesOn: false,          // Lamellen: senkrechte Platten entlang der Wellenfronten, teilen sie in Sektoren (vanes.js)
  vaneCount: 2,
  vaneThickness: 2,
  vaneStartMode: "z",      // Beginn: z (Abstand vom Throat) | channel (lichte Kanalbreite)
  vaneStart: 150,
  vaneEndMode: "mouth",    // Ende: mouth | z | channel (Kanalbreite, ab der die Lamellen enden dürfen)
  vaneEnd: 250,
  vaneTipStart: false,     // spitzer Beginn: die Dicke läuft über vaneTipLength auf 0,4 mm zu (druckbare Spitze)
  vaneTipEnd: false,       // spitzes Ende
  vaneTipLength: 10,       // Länge der Spitzen [mm]
  vaneStagger: false,      // gestaffelter Beginn: weitere Lamellen setzen später in der Mitte jedes Kanals ein
  vaneStages: 1,           // Stufen (1–3); jede verdoppelt die Sektoren
  vaneStagesAuto: false,   // Stufen automatisch: so viele, wie bis zum Ende noch Platz haben (nur Kanalbreite)
  vaneStageMode: "channel", // Beginn der Stufen: channel (lichte Kanalbreite der laufenden Lamellen) | z (feste Achsenstelle)
  vaneStageChannel: 30,    // Kanalbreite [mm], ab der die nächste Stufe einsetzt
  vaneStageZ1: 200,        // feste Achsenstellen der Stufen [mm]
  vaneStageZ2: 300,
  vaneStageZ3: 400,
  wallRibsOn: false,       // Wandrippen außen auf Deckel und Boden (wall-ribs.js), nur Radialhorn mit Wandstärke
  wallRibSide: "both",     // auf "both" | "top" | "bottom"
  wallRibThickness: 4,     // Dicke [mm]
  wallRibHeight: 15,       // Höhe über der Wand [mm]
  wallRibLongRampStartOn: false, // Rampe der Längsrippen am Beginn: die Höhe steigt über …Start [mm] von 0 auf die volle Höhe
  wallRibLongRampStart: 20,
  wallRibLongRampEndOn: false,   // … am Ende: fällt über …End [mm] auf 0 (nicht an Enden an Rippen oder Zylindern)
  wallRibLongRampEnd: 20,
  wallRibCrossRampStartOn: false, // dasselbe für Querrippen und Abzweige an Knoten
  wallRibCrossRampStart: 20,
  wallRibCrossRampEndOn: false,
  wallRibCrossRampEnd: 20,
  wallRibLongRampThrough: false,  // Rampe über die ganze Rippe gemessen, Zylinder schneiden nur aus (false: Rampe endet am Zylinder)
  wallRibCrossRampThrough: false,
  wallRibCrossRampFlush: false,   // Rampe auf der gerundeten Außenkante bis bündig zur Seitenwand (rib-corner.js; false: endet auf der Rundung)
  wallRibNormal: false,    // Deckel- und Bodenrippen senkrecht zur Wand (gekippt auf die Wandnormale quer zur Rippe), Höhe entlang der Normalen
  wallRibBossNormal: false, // dabei Zylinder mit Achse entlang der Wandnormalen statt senkrecht durch die Mittelfasern auf halber Höhe
  wallRibCapOn: false,     // Höhe begrenzen: höchstens bis |h| = wallRibCap [mm]; null: halbe Mundhöhe außen
  wallRibCap: null,
  wallRibLongOn: true,     // Längsrippen entlang der Wellenfronten (wie die Lamellen)
  wallRibLongCount: 3,
  wallRibLongStartMode: "throat", // Beginn: throat | z (Achsenstelle der Wellenfront)
  wallRibLongStart: 100,
  wallRibLongEndMode: "mouth",    // Ende: mouth | z
  wallRibLongEnd: 300,
  wallRibSplitOn: false,   // Aufteilen: ab z teilt sich jede Längsrippe in wallRibSplitInto Rippen
  wallRibSplitZ: 150,
  wallRibSplitInto: 2,
  wallRibSplitLength: 60,  // Übergangslänge, über die die neuen Rippen auseinanderlaufen [mm]
  wallRibCrossOn: false,   // Querrippen auf Wellenfronten
  wallRibCrossCount: 2,
  wallRibCrossFrom: 150,   // erste und letzte Achsenstelle [mm], dazwischen gleichmäßig
  wallRibCrossTo: 300,
  wallRibCrossSpan: "wall", // von Wand zu Wand | zwischen den äußeren Längsrippen ("ribs")
  wallRibCrossBossOn: false,   // Zylinder an Kreuzungen von Längs- und Querrippen
  wallRibCrossBossAll: true,   // an allen (true) oder an den ausgewählten wallRibCrossBossIds („L2Q1“)
  wallRibCrossBossIds: [],
  wallRibCrossBossD: 12, wallRibCrossBossH: 15, wallRibCrossBoreD: 5.6, wallRibCrossBoreDepth: 8,
  wallRibFlankHeight: 10,  // seitliche Rippen (flank-ribs.js): Höhe, von der Wand nach außen gemessen [mm]
  wallRibFlankLongOn: false, // Längsrippen an den Seitenwänden, hochkant auf festem Anteil der Wandhöhe
  wallRibFlankLongCount: 1,
  wallRibFlankLongStartMode: "throat", wallRibFlankLongStart: 100,
  wallRibFlankLongEndMode: "mouth", wallRibFlankLongEnd: 300,
  wallRibFlankCrossOn: false, // Querrippen an den Seitenwänden: eigene Lage ("own") oder wie die Querrippen auf Deckel/Boden ("deck")
  wallRibFlankCrossMode: "own",
  wallRibFlankCrossCount: 2, wallRibFlankCrossFrom: 150, wallRibFlankCrossTo: 300,
  wallRibConnectOn: false,  // Querrippen von Deckel und Boden über die Seiten verbinden (Ring um das Horn)
  wallRibCornerR: 10,       // Verbinden: Eckradius außen über der Kantenrundung der Wand [mm] (bis zur Seitenhöhe; 0 und scharfe Kante = eckig)
  wallRibFlankLongRampStartOn: false, wallRibFlankLongRampStart: 20, wallRibFlankLongRampEndOn: false, wallRibFlankLongRampEnd: 20,
  wallRibFlankLongRampThrough: false,   // seitliche Längsrippen: Rampen (eigene Werte, wie auf dem Deckel)
  wallRibFlankCrossRampStartOn: false, wallRibFlankCrossRampStart: 20, wallRibFlankCrossRampEndOn: false, wallRibFlankCrossRampEnd: 20,
  wallRibFlankCrossRampFlush: false,    // … bis bündig zu Deckel und Boden
  wallRibFlankCrossRampThrough: false,  // seitliche Querrippen: Rampen an freien Enden (unten = Beginn, oben = Ende)
  wallRibLongRampShape: "linear",       // Form der Rampen (RAMP_SHAPES): linear, Kreisbogen (Radius = Länge), Viertelellipse
  wallRibCrossRampShape: "linear", wallRibFlankLongRampShape: "linear", wallRibFlankCrossRampShape: "linear",
  wallRibFlankBossOn: false,   // Zylinder an Kreuzungen seitlicher Längs- und Querrippen, Achse senkrecht zur Wand
  wallRibFlankBossAll: true,   // an allen (true) oder an den ausgewählten wallRibFlankBossIds („SL1S2“)
  wallRibFlankBossIds: [],
  wallRibFlankBossD: 12, wallRibFlankBossH: 15, wallRibFlankBoreD: 5.6, wallRibFlankBoreDepth: 8,
  wallRibLongHeadR: 0,     // verrundete Kanten der Längsrippen: Kopfradius (≤ halbe Dicke, = vollrund) und Kehle zur Wand [mm], 0 = scharf
  wallRibLongRootR: 0,
  wallRibCrossEdgesLikeLong: true,   // Querrippen, Abzweige und Ringe: Radien wie die Längsrippen, sonst eigene
  wallRibCrossHeadR: 0, wallRibCrossRootR: 0,
  wallRibFlankEdgesLikeLong: true,   // Seitenwände: Radien wie die Längsrippen, sonst eigene
  wallRibFlankHeadR: 0, wallRibFlankRootR: 0,
  wallRibMantleLong: [{ angle: 90, from: 0, to: 300, mirror: "tb" }, { angle: 0, from: 0, to: 300, mirror: "lr" }],
                           // übrige Bauformen (mantle-ribs.js): Längsrippen je Eintrag { angle [°], from, to (Wandstelle z [mm]), mirror }
  wallRibRingMode: "wave", // … Ringe (Querrippen) auf der Wellenfront ("wave", senkrecht zur Wand) oder in der Ebene z = konst. ("plane")
  wallRibNodes: [],        // Abzweige und Zylinder: [{ rib, s, spokes: [{ angle, length }], mirror, boss, bossD, bossH, boreD, boreDepth }]
  roundOn: false,          // Verrundungen auf der Hornseite des Flanschs (Plattenkanten, Rippen)
  roundR: 2,
  stepFuse: true,          // STEP: Rippen und Horn zu einem Körper vereinen (OpenCascade im Worker)
  mouthFlangeOn: false,    // Mundflansch (rund, oval, rechteckig; mouth-flange.js): Platte zum Einbau in eine Box
  mouthFlangeT: 12,        // Dicke [mm]
  mouthFlangeW: 25,        // Breite über Mund bzw. Wand hinaus [mm]
  mouthFlangeR: 15,        // Eckradius des Umrisses [mm]
  mouthHoleMode: "sides",  // Löcher: "sides" (je Seite, mit Ecken) oder "even" (gleichmäßig auf der Lochlinie)
  mouthHolesX: 3,          // oben und unten je, mit Ecken
  mouthHolesY: 2,          // links und rechts je, mit Ecken
  mouthHoles: 8,           // gleichmäßig: Anzahl
  mouthHoleAngle: 0,       // gleichmäßig: Drehung [°]
  mouthHoleD: 4.5,         // Loch-Ø [mm] (M4)
  mouthHoleEdge: null,     // Abstand Lochmitte – Außenrand [mm]; null: halbe Breite
  mouthSinkOn: true,       // 90°-Senkung für Senkkopfschrauben
  mouthSinkD: 9,           // Senk-Ø [mm]
  wallMaterial: "pla",     // Werkstoff der Wandstärke-Empfehlung (wall-advice.js: MATERIAL_KEYS)
  wallE: 3,                // eigener Werkstoff: E-Modul [GPa]
  wallRho: 1250,           // eigener Werkstoff: Dichte [kg/m³]
  wallLimit: 5,            // zulässige Nachgiebigkeit der Wand [%]
  ribLength: 30,           // entlang des Horns ab der Plattenfläche, soweit die Wand unter dem Flanschrand bleibt
  abstrahlung: "auto",
  areaMethod: "assumed",
  mouthMount: "baffle",
  simTemp: 20,
  driver: PLACEHOLDER_DRIVER,
};

// Werte, die nach der ersten Fassung des Formats dazugekommen sind und deren Standard genau das
// frühere Verhalten ergibt (runder Throat aus): fehlen sie in einer älteren Datei, wird still der
// Standard eingesetzt – der Entwurf ist dann genau der gespeicherte, es gibt nichts zu melden.
// Fehlt dagegen ein Wert, den es von Anfang an gab, ist die Datei beschädigt oder bearbeitet.
export const ADDED_LATER = new Set(["wallRibCrossRampFlush", "wallRibFlankCrossRampFlush", "wallRibMantleLong", "wallRibRingMode", "ribHeadR", "ribRootR", "wallRibLongHeadR", "wallRibLongRootR", "wallRibCrossEdgesLikeLong", "wallRibCrossHeadR", "wallRibCrossRootR", "wallRibFlankEdgesLikeLong", "wallRibFlankHeadR", "wallRibFlankRootR", "ribTaperOn", "ribEndRim", "ribEndTip", "wallRibLongRampShape", "wallRibCrossRampShape", "wallRibFlankLongRampShape", "wallRibFlankCrossRampShape", "wallRibsOn", "wallRibSide", "wallRibThickness", "wallRibHeight", "wallRibLongRampStartOn", "wallRibLongRampStart", "wallRibLongRampEndOn", "wallRibLongRampEnd", "wallRibCrossRampStartOn", "wallRibCrossRampStart", "wallRibCrossRampEndOn", "wallRibCrossRampEnd", "wallRibLongRampThrough", "wallRibCrossRampThrough", "wallRibCapOn", "wallRibCap", "wallRibNormal", "wallRibBossNormal", "wallRibLongOn", "wallRibLongCount", "wallRibLongStartMode", "wallRibLongStart", "wallRibLongEndMode", "wallRibLongEnd", "wallRibSplitOn", "wallRibSplitZ", "wallRibSplitInto", "wallRibSplitLength", "wallRibCrossOn", "wallRibCrossCount", "wallRibCrossFrom", "wallRibCrossTo", "wallRibCrossSpan", "wallRibNodes", "wallRibFlankHeight", "wallRibFlankLongOn", "wallRibFlankLongCount", "wallRibFlankLongStartMode", "wallRibFlankLongStart", "wallRibFlankLongEndMode", "wallRibFlankLongEnd", "wallRibFlankCrossOn", "wallRibFlankCrossMode", "wallRibFlankCrossCount", "wallRibFlankCrossFrom", "wallRibFlankCrossTo", "wallRibConnectOn", "wallRibCornerR", "wallRibFlankLongRampStartOn", "wallRibFlankLongRampStart", "wallRibFlankLongRampEndOn", "wallRibFlankLongRampEnd", "wallRibFlankLongRampThrough", "wallRibFlankCrossRampStartOn", "wallRibFlankCrossRampStart", "wallRibFlankCrossRampEndOn", "wallRibFlankCrossRampEnd", "wallRibFlankCrossRampThrough", "wallRibFlankBossOn", "wallRibFlankBossAll", "wallRibFlankBossIds", "wallRibFlankBossD", "wallRibFlankBossH", "wallRibFlankBoreD", "wallRibFlankBoreDepth", "wallRibCrossBossOn", "wallRibCrossBossAll", "wallRibCrossBossIds", "wallRibCrossBossD", "wallRibCrossBossH", "wallRibCrossBoreD", "wallRibCrossBoreDepth", "mouthFlangeOn", "mouthFlangeT", "mouthFlangeW", "mouthFlangeR", "mouthHoleMode", "mouthHolesX", "mouthHolesY", "mouthHoles", "mouthHoleAngle", "mouthHoleD", "mouthHoleEdge", "mouthSinkOn", "mouthSinkD", "boxCorner", "flareMode", "flareZ", "crossShape", "rimMode", "rimAngle", "ovalRimMode", "ovalRimAngle", "ovalL", "ovalHFamily", "ovalHMouth", "ovalHAngle", "ovalHLt", "ovalHT", "ovalVFamily", "ovalVMouth", "ovalVAngle", "ovalVLt", "ovalVT", "arcOn", "arcRadius", "filletClothoidOn", "filletClothoidLength", "hornShape", "roundAngle", "roundL", "roundLt", "morphOn", "morphLength", "mouthRoundOn", "mouthRoundR", "stepFuse", "ribsOn", "ribThickness", "ribLength", "vanesOn", "vaneCount", "vaneThickness", "vaneStartMode", "vaneStart", "vaneEndMode", "vaneEnd", "vaneTipStart", "vaneTipEnd", "vaneTipLength", "vaneStagger", "vaneStages", "vaneStagesAuto", "vaneStageMode", "vaneStageChannel", "vaneStageZ1", "vaneStageZ2", "vaneStageZ3", "roundOn", "roundR", "wallMaterial", "wallE", "wallRho", "wallLimit", "areaMethod", "mouthMount"]);

// Werte, für die null „automatisch“ bedeutet; sonst ist null ungültig (ein Regler mit null bräche)
const NULLABLE = new Set(["wallRibCap", "mouthHoleEdge", "morphLength", "edgeR", "flangeD", "holeCircle"]);

// Werte, die aus einer festen Auswahl kommen müssen (der Code verzweigt danach)
const CHOICES = {
  curve: CURVES,
  hornShape: ["radial", "round", "oval", "box"],
  mouthHoleMode: ["sides", "even"],
  ovalHFamily: PROFILE_FAMILIES,
  ovalVFamily: PROFILE_FAMILIES,
  ovalRimMode: OVAL_RIM_MODES,
  rimMode: OVAL_RIM_MODES,
  crossShape: ["rect", "ellipse"],
  flareMode: ["tractrix", "z"],
  vaneStartMode: VANE_START_MODES,
  vaneEndMode: VANE_END_MODES,
  vaneStageMode: VANE_STAGE_MODES,
  wallRibSide: WALL_RIB_SIDES,
  wallRibLongStartMode: WALL_RIB_START_MODES,
  wallRibLongEndMode: WALL_RIB_END_MODES,
  wallRibCrossSpan: WALL_RIB_CROSS_SPANS,
  wallRibRingMode: MANTLE_RING_MODES,
  wallRibFlankLongStartMode: WALL_RIB_START_MODES,
  wallRibFlankLongEndMode: WALL_RIB_END_MODES,
  wallRibFlankCrossMode: FLANK_CROSS_MODES,
  wallRibLongRampShape: RAMP_SHAPES, wallRibCrossRampShape: RAMP_SHAPES, wallRibFlankLongRampShape: RAMP_SHAPES, wallRibFlankCrossRampShape: RAMP_SHAPES,
  abstrahlung: ["auto", "4pi", "2pi", "pi", "pi/2"],
  areaMethod: ["assumed", "computed"],
  mouthMount: ["baffle", "free"],
  "driver.massIs": ["Mmd", "Mms"],
  wallMaterial: MATERIAL_KEYS,
};

/**
 * Entwurfswert prüfen – für Projektdateien und gespeicherte Einstellungen (beide können von überall kommen):
 * Typ wie der Standard (checkSetting), null nur bei automatischen Werten, feste Auswahlen, Objekte (Treiber) je Feld.
 * @returns {{ value, invalid: string[] }}  value: der Wert oder (je Feld) der Standard; invalid: ersetzte Schlüssel
 */
export function checkDesignValue(key, value) {
  const initial = DESIGN_DEFAULTS[key];
  const choice = (k, v) => !CHOICES[k] || CHOICES[k].includes(v);
  if (key === "wallRibCrossBossIds" || key === "wallRibFlankBossIds") {
    const r = checkCrossingIds(value, key === "wallRibFlankBossIds" ? FLANK_CROSSING_ID : undefined);
    return { value: r.value, invalid: r.invalid ? [key] : [] };
  }
  if (key === "wallRibNodes") { const r = checkRibNodes(value); return { value: r.value, invalid: r.invalid ? [key] : [] }; }
  if (key === "wallRibMantleLong") { const r = checkMantleLong(value); return { value: r.value, invalid: r.invalid ? [key] : [] }; }
  if (value === null) return NULLABLE.has(key) ? { value, invalid: [] } : { value: initial, invalid: [key] };
  if (initial !== null && typeof initial === "object") {
    if (typeof value !== "object" || Array.isArray(value)) return { value: initial, invalid: [key] };
    const out = { ...initial }, invalid = [];
    for (const k of Object.keys(initial)) {
      const v = value[k];
      if (checkSetting(v, initial[k]) === v && v !== null && choice(`${key}.${k}`, v) && inBounds(`${key}.${k}`, v)) out[k] = v;
      else invalid.push(`${key}.${k}`);
    }
    return { value: out, invalid };
  }
  return checkSetting(value, initial) === value && choice(key, value) && inBounds(key, value) ? { value, invalid: [] } : { value: initial, invalid: [key] };
}

/** Projektdatei (Text) aus dem aktuellen Entwurf. */
export function buildProject(design, { appVersion = "", date = new Date() } = {}) {
  const out = {};
  for (const key of Object.keys(DESIGN_DEFAULTS)) out[key] = design[key] ?? DESIGN_DEFAULTS[key];
  return JSON.stringify({
    format: PROJECT_FORMAT, version: PROJECT_VERSION, app: appVersion, saved: date.toISOString(), design: out,
  }, null, 2) + "\n";
}

/** Vorschlag für den Dateinamen, z. B. radialhorn_140deg_L500.radialhorn.json. */
export const projectFileName = design =>
  `radialhorn_${design.openingAngle}deg_L${fmtLength(design.L)}${PROJECT_EXTENSION}`;

/** Fehler beim Öffnen: code = "json" (kein JSON) | "format" (keine Radialhorn-Projektdatei). */
export class ProjectError extends Error {
  constructor(code) { super(code); this.code = code; }
}

/**
 * Projektdatei lesen und prüfen.
 * @returns {{ design, invalid: string[], missing: string[], newer: boolean }}
 *   design vollständig (jeder Schlüssel aus DESIGN_DEFAULTS); invalid/missing: Schlüssel, für die
 *   der Standard eingesetzt wurde (später dazugekommene Werte fehlen still, ADDED_LATER); newer:
 *   Datei aus einer neueren Formatversion
 * @throws {ProjectError}
 */
export function parseProject(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new ProjectError("json"); }
  if (!data || typeof data !== "object" || data.format !== PROJECT_FORMAT || typeof data.design !== "object" || !data.design) {
    throw new ProjectError("format");
  }
  const design = {}, invalid = [], missing = [];
  for (const [key, initial] of Object.entries(DESIGN_DEFAULTS)) {
    const value = data.design[key];
    if (value === undefined) { design[key] = initial; if (!ADDED_LATER.has(key)) missing.push(key); continue; }
    const checked = checkDesignValue(key, value);
    design[key] = checked.value;
    invalid.push(...checked.invalid);
  }
  // vor Version 2 zählte L ohne Raumecke ab der Hut-Spitze, vor Version 3 ab der Treiberrückseite (fehlende Version: die erste)
  const version = Number(data.version) >= 1 ? Number(data.version) : 1;
  if (version < 2) design.L = legacyLength(design.L, design.dw, design.showRaumecke);
  if (version < 3) design.L = legacyLength2(design.L, design.dh, design.showRaumecke, design.hornShape === "round");
  return { design, invalid, missing, newer: Number(data.version) > PROJECT_VERSION };
}
