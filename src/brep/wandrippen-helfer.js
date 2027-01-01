/**
 * Gemeinsames der Wandrippen-Tests (Stufe "occ", wandrippen-*.test.js): Entwurf, Bau und Prüfung wie der Export, die Fälle. Aufgeteilt auf
 * mehrere Dateien, weil Vitest die Fälle einer Datei nacheinander in einem Worker rechnet – so laufen sie parallel.
 *
 * Je Fall wie der Export (brepStep): Bau und STEP in einer Instanz (buildStep), in einer frischen zurückgelesen gültig, ein Körper, Volumen
 * gleich, Prüfung gegen die Formel dicht am zurückgelesenen Körper (checkStep → formCheck mit wallRibCheck: Höhe über der Wand bzw. entlang
 * der Normalen, Breite bzw. Lage der Seitenflächen, Zylinder – Oberseite, Bohrungsboden, Radien –, nichts verloren; Grenzen EPS_FORM,
 * gekippte Seitenflächen 2·EPS_FORM; Seitenrippen mit flankRibCheck, Grenzen EPS_FORM).
 */
import { it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { createKit } from "./kern.js";
import { buildShell } from "../bodies.js";
import { makeProfile } from "../horn-math.js";
import { brepUncovered, brepInput, buildStep, checkStep } from "./export.js";
import { deckGeometry } from "./wandrippen.js";
import { endFoot, roundEnds, roundSides } from "./wandrippen-rundung.js";
import { flankGeometry } from "./seitenrippen.js";
import { flankRibCheck } from "./pruefung.js";

const engine = createGeometryEngine();
const RIBS = { wallRibsOn: true, wallRibLongOn: true, wallRibCrossOn: true };
export const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, ...RIBS, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

// Bau und Prüfung je in einer frischen OpenCascade-Instanz: der wasm-Speicher einer Instanz wächst nur (zusammen über 4 GB, export.js)
export const check = async (built, d, dense) => checkStep(async () => createKit(await initOC()), d, built, dense);
export const build = async d => buildStep(createKit(await initOC()), d, "t.step");

export const NEAR = { wallRibCrossFrom: 30, wallRibCrossTo: 100 }, ROUND = { ...NEAR, morphOn: true, morphLength: 200 };
const RAMPS = { wallRibCrossRampStartOn: true, wallRibCrossRampEndOn: true }, SIDES = { wallRibLongOn: false, wallRibFlankCrossOn: true, wallRibFlankCrossMode: "deck" };
const SIDE_RAMPS = { wallRibFlankCrossRampStartOn: true, wallRibFlankCrossRampEndOn: true, wallRibFlankCrossRampFlush: true, wallRibFlankCrossRampShape: "ellipse" };
const CROSSING = { wallRibLongOn: false, wallRibCrossOn: false, wallRibFlankLongOn: true, wallRibFlankLongCount: 1, wallRibFlankCrossOn: true, wallRibFlankCrossMode: "own", wallRibFlankCrossCount: 3, wallRibFlankCrossFrom: 38, wallRibFlankCrossTo: 158 };
const TILTED = { ...NEAR, morphOn: true, morphLength: 200, wallRibNormal: true, wallRibLongOn: false, wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true };
/** Senkrechte Querrippen am runden Throat, deren Rampen auf der Aufweitung des Deckels an die Rippe stoßen; dazu Seitenrippen. */
const JOINT = { morphOn: true, morphLength: 105, wandstaerke: 9, hMouth: 280, wallRibThickness: 6, wallRibHeight: 28, wallRibLongOn: false, wallRibCrossCount: 2,
  wallRibFlankLongOn: true, wallRibFlankLongCount: 1, wallRibFlankCrossOn: true, wallRibFlankCrossMode: "deck",
  wallRibFlankCrossRampStartOn: true, wallRibFlankCrossRampEndOn: true, wallRibFlankCrossRampStart: 20, wallRibFlankCrossRampEnd: 20 };
export const CASES = {
  // dicke Wand am runden Throat: der Deckel steigt außen schon hinter dem Fokus (shellPlan, zTurn), bei 27 mm und 145° hat die Außenwand eine Innenkante
  "Rund: dicke Wand": { ...ROUND, wandstaerke: 25 },
  "Rund: dicke Wand, gekippt": { ...ROUND, wandstaerke: 25, wallRibNormal: true },
  "Rund: dicke Wand, Rampen": { ...ROUND, ...RAMPS, wandstaerke: 25 },
  "Rund: dicke Wand, Seitenlängsrippe": { ...ROUND, wandstaerke: 25, wallRibFlankLongOn: true },
  "Rund: Innenkante": { ...ROUND, wandstaerke: 26, openingAngle: 147 },
  "Rund: Innenkante, Seitenrippen": { ...ROUND, wandstaerke: 26, openingAngle: 147, wallRibFlankLongOn: true, wallRibFlankCrossOn: true },
  // zweite Querrippe (bis 76) abseits der Linien von Außenwand und Deckel, vor der Ausrundung der Innenkante wie vor dem geraden Weg über der Wand: bei 100 endet ihr Fuß 0,2 mm vor deren Ende, zwischen
  // beiden bleibt ein ebenso schmaler Streifen blanker Wand. Keine Eigenschaft der Rippen, er entsteht an jeder Rippe, die so steht (2027-01-01)
  "Rund: Innenkante, verbunden": { ...ROUND, wallRibCrossTo: 76, wandstaerke: 26, openingAngle: 147, wallRibFlankLongOn: true, wallRibConnectOn: true, wallRibLongOn: false },
  "Rund: Innenkante, gekippt": { ...ROUND, wandstaerke: 26, openingAngle: 147, wallRibNormal: true },
  "senkrecht, Längs- und Querrippen, beide Seiten": {},
  "senkrecht, Teilung": { wallRibSplitOn: true },
  "senkrecht, Zylinder, Bauhöhe 120, nur unten": { wallRibCrossBossOn: true, wallRibCapOn: true, wallRibCap: 120, wallRibSide: "bottom" },
  "gekippt, nur oben": { wallRibNormal: true, wallRibSide: "top" },
  "gekippt, Öffnung 147°, nur oben": { wallRibNormal: true, wallRibSide: "top", openingAngle: 147, wallRibCrossOn: false },
  "gekippt, Teilung": { wallRibNormal: true, wallRibSplitOn: true },
  "gekippt, Zylinder, Bauhöhe 120": { wallRibNormal: true, wallRibCrossBossOn: true, wallRibCapOn: true, wallRibCap: 120 },
  // Zylinder mit Achse entlang der Wandnormalen (zylinder.js)
  "Zylinder senkrecht zur Wand: nur oben": { wallRibNormal: true, wallRibBossNormal: true, wallRibCrossBossOn: true, wallRibSide: "top" },
  "Zylinder senkrecht zur Wand: Bauhöhe 97, beide Seiten": { wallRibNormal: true, wallRibBossNormal: true, wallRibCrossBossOn: true, wallRibCapOn: true, wallRibCap: 97 },
  "Zylinder senkrecht zur Wand: Rampe Ellipse": { wallRibNormal: true, wallRibBossNormal: true, wallRibSide: "bottom", wallRibCrossBossOn: true, wallRibLongRampEndOn: true, wallRibLongRampEnd: 879, wallRibLongRampShape: "ellipse" },
  "gekippt, Verrundung im Seitenriss": { wallRibNormal: true, filletOn: true },
  "gekippt, Throat-Flansch mit Stützrippen": { wallRibNormal: true, flangeOn: true, ribsOn: true },
  // Seitenrippen (seitenrippen.js)
  "Seite: drei Längsrippen, eigene Querrippen, ohne Deckelrippen": { wallRibLongOn: false, wallRibCrossOn: false, wallRibFlankLongOn: true, wallRibFlankLongCount: 3, wallRibFlankCrossOn: true, wallRibFlankCrossCount: 3 },
  "Seite: Querrippen wie auf dem Deckel, eckig, mit Deckelrippen": { wallRibFlankLongOn: true, wallRibFlankCrossOn: true, wallRibFlankCrossMode: "deck", wallRibCornerR: 0 },
  // über die scharfe Kante: Ecke um eine gedachte Rundung in der Wand gedreht (wandrippen-rundung.js, sharpRounding)
  "Ring: Querrippen über die Kante, Seitenlängsrippe": { wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true },
  // die zweite Querrippe steht der Länge nach auf dem Ende der Traktrix (Knick des Deckels): Stoß mit geteilter Stirn (wandrippen-rundung.js, split)
  "Ring: Stoß auf der Knicklinie": { wallRibLongOn: true, wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true, wallRibCrossFrom: 38, wallRibCrossTo: 108 },
  "Ring: Stoß auf der Knicklinie, 110°, Rippen 6 mm": { openingAngle: 110, wallRibThickness: 6, wallRibLongOn: true, wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true, wallRibCrossFrom: 24, wallRibCrossTo: 94 },
  // gekippt ist die durchgehende Rippe so hoch wie die Seitenlängsrippe: ihre Außenseiten lagen aufeinander (wandrippen-rundung.js, meetSections)
  "Ring: gekippt, Seitenlängsrippe, ab z 50": { wallRibNormal: true, wallRibLongOn: false, wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true, wallRibCrossFrom: 50, wallRibCrossTo: 120 },
  // bis 92: die Querrippe steht mitten auf der Faltung der Außenwand (bei 100 seit dem geraden Weg 0,3 mm dahinter, mit einem Streifen Wand dazwischen)
  "Ring: gekippt, Seitenlängsrippe, an deren Faltung": { wallRibNormal: true, wallRibLongOn: false, wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true, wallRibCrossFrom: 30, wallRibCrossTo: 92 },
  // Längsrippen auf der Rundung: dort angeglichen, die Längsrippe endet an den gekrümmten Seiten der Querrippe (wandrippen-rundung.js, levelEnds)
  "Rund: gekippt verbunden, drei Seitenlängsrippen, Wand 20": { ...TILTED, wallRibFlankLongCount: 3, wandstaerke: 20 },
  "Rund: gekippt verbunden, drei Seitenlängsrippen, Wand 10": { ...TILTED, wallRibFlankLongCount: 3, wandstaerke: 10 },
  "Rund: gekippt verbunden, fünf Seitenlängsrippen, Wand 20": { ...TILTED, wallRibFlankLongCount: 5, wandstaerke: 20 },
  // senkrecht: die Teilung der Querrippe am Rand der Rundung lag 0,05 mm neben der Kante der Längsrippe (wandrippen-rampen.js, nahtlos)
  "Rund: verbunden, drei Seitenlängsrippen, Wand 10": { ...TILTED, wallRibNormal: false, wallRibFlankLongCount: 3, wandstaerke: 10 },
  // der Vernetzer faltet hier Dreiecke im Inneren einer Fläche (pruefung.js, meshTight)
  "Ring: erste Querrippe bei z 46": { wallRibLongOn: false, wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true, wallRibCrossFrom: 46, wallRibCrossTo: 116 },
  "Ring: nur oben": { wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true, wallRibSide: "top" },
  "Ring: mit Zylindern, drei Seitenlängsrippen": { wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true, wallRibFlankLongCount: 3, wallRibFlankBossOn: true },
  "Ring: eckig, mit Längsrippen auf dem Deckel": { wallRibCrossOn: true, wallRibConnectOn: true, wallRibCornerR: 0, wallRibLongOn: true },
  "Ring: Zylinder auf dem Deckel": { wallRibCrossOn: true, wallRibConnectOn: true, wallRibCrossBossOn: true },
  "Ring: gekippt": { wallRibCrossOn: true, wallRibConnectOn: true, wallRibNormal: true },
  "Ring: gekippt, nur oben, Eckradius 0": { wallRibCrossOn: true, wallRibConnectOn: true, wallRibNormal: true, wallRibSide: "top", wallRibCornerR: 0 },
  "Ring: gekippt, Zylinder": { wallRibCrossOn: true, wallRibConnectOn: true, wallRibNormal: true, wallRibCrossBossOn: true, wallRibFlankLongOn: true, wallRibFlankBossOn: true },
  "Ring: nur Querrippen": { wallRibCrossOn: true, wallRibConnectOn: true },
  // schmal am Throat (bis 2026-12-26 Fläche von 0,006 mm Breite); Bauhöhe 60 unter dem Deckel der zweiten Rippe, 70 knapp darüber (0,14 mm)
  "Ring: ab z 30": { wallRibLongOn: false, wallRibConnectOn: true, wallRibCrossFrom: 30, wallRibCrossTo: 400 },
  "Ring: Bauhöhe 60": { wallRibLongOn: false, wallRibConnectOn: true, wallRibCapOn: true, wallRibCap: 60 },
  "Ring: Bauhöhe 70": { wallRibLongOn: false, wallRibConnectOn: true, wallRibCapOn: true, wallRibCap: 70 },
  "Ring: Throat-Flansch mit Stützrippen, ab z 30": { wallRibLongOn: false, wallRibConnectOn: true, wallRibCrossFrom: 30, wallRibCrossTo: 400, flangeOn: true, ribsOn: true },
  "Seite: Zylinder an allen Kreuzungen": { wallRibLongOn: false, wallRibCrossOn: false, wallRibFlankLongOn: true, wallRibFlankLongCount: 3, wallRibFlankCrossOn: true, wallRibFlankBossOn: true },
  "Seite: Zylinder ohne Bohrung, mit Deckelrippen": { wallRibFlankLongOn: true, wallRibFlankCrossOn: true, wallRibFlankBossOn: true, wallRibFlankBoreD: 0 },
  "Seite: Rampen gerade an allen freien Enden": { wallRibLongOn: false, wallRibCrossOn: false, wallRibFlankLongOn: true, wallRibFlankCrossOn: true, wallRibFlankLongRampStartOn: true, wallRibFlankLongRampEndOn: true, wallRibFlankCrossRampStartOn: true, wallRibFlankCrossRampEndOn: true },
  "Seite: Rampen Ellipse mit Zylindern, Querrampen gekürzt": { wallRibLongOn: false, wallRibCrossOn: false, wallRibFlankLongOn: true, wallRibFlankLongCount: 3, wallRibFlankCrossOn: true, wallRibFlankBossOn: true, wallRibFlankLongRampStartOn: true, wallRibFlankLongRampEndOn: true, wallRibFlankCrossRampStartOn: true, wallRibFlankCrossRampEndOn: true, wallRibFlankLongRampShape: "ellipse", wallRibFlankCrossRampShape: "ellipse", wallRibFlankCrossRampStart: 60, wallRibFlankCrossRampEnd: 60 },
  "Seite: Rampen Bogen kurz und lang, Längsrippe mitten": { wallRibLongOn: false, wallRibCrossOn: false, wallRibFlankLongOn: true, wallRibFlankLongStartMode: "z", wallRibFlankLongStart: 60, wallRibFlankLongEndMode: "z", wallRibFlankLongEnd: 250, wallRibFlankCrossOn: true, wallRibFlankLongRampStartOn: true, wallRibFlankLongRampEndOn: true, wallRibFlankCrossRampStartOn: true, wallRibFlankCrossRampEndOn: true, wallRibFlankLongRampShape: "round", wallRibFlankCrossRampShape: "round", wallRibFlankLongRampStart: 6, wallRibFlankLongRampEnd: 30, wallRibFlankCrossRampStart: 6, wallRibFlankCrossRampEnd: 30 },
  // Rampen auf Deckel und Boden (wandrippen-rampen.js)
  "Rampe: gerade an allen freien Enden, nur unten": { wallRibSide: "bottom", wallRibLongRampStartOn: true, wallRibLongRampEndOn: true, wallRibCrossRampStartOn: true, wallRibCrossRampEndOn: true },
  "Rampe: Ellipse längs, Bogen quer kurz und lang, nur unten": { wallRibSide: "bottom", wallRibLongRampStartOn: true, wallRibLongRampEndOn: true, wallRibLongRampShape: "ellipse", wallRibCrossRampStartOn: true, wallRibCrossRampStart: 30, wallRibCrossRampEndOn: true, wallRibCrossRampEnd: 10, wallRibCrossRampShape: "round" },
  "Rampe: Bogen am Mund, beide Seiten": { wallRibCrossOn: false, wallRibLongRampEndOn: true, wallRibLongRampEnd: 40, wallRibLongRampShape: "round" },
  // Rampen bis in den Zylinder bzw. über eine Kreuzung mit Stoß zur Oberseite (wandrippen-rampen-zylinder.test.js): die Längsrampen am Ende
  // reichen über das ganze Stück bis in die Zylinder der Querrippe; vorn über die Fokuslinie, L2 auf der Achse (Grat längs der Mitte)
  "Rampe (Zylinder): senkrecht gerade": { wallRibSide: "bottom", wallRibCrossBossOn: true, wallRibLongRampEndOn: true, wallRibLongRampEnd: 879 },
  "Rampe (Zylinder): gekippt Ellipse": { wallRibNormal: true, wallRibSide: "bottom", wallRibCrossBossOn: true, wallRibLongRampEndOn: true, wallRibLongRampEnd: 879, wallRibLongRampShape: "ellipse" },
  // gekippt mit Stoß zur Oberseite und mit Stufe (wandrippen-rampen-stoss*.test.js, -stufe). Bogen 12 mm: kürzer als die Höhe (15, also mit Stufe), aber
  // lang genug für die Prüfstellen in der Rampe (ab 6 mm vom Ende)
  "Rampe (Stoß): gekippt gerade an beiden Enden längs": { wallRibNormal: true, wallRibSide: "bottom", wallRibLongRampStartOn: true, wallRibLongRampStart: 40, wallRibLongRampEndOn: true, wallRibLongRampEnd: 60 },
  "Rampe (Stoß Ellipse): gekippt längs und quer": { wallRibNormal: true, wallRibSide: "bottom", wallRibLongRampStartOn: true, wallRibLongRampStart: 40, wallRibLongRampShape: "ellipse", wallRibCrossRampStartOn: true, wallRibCrossRampEndOn: true, wallRibCrossRampShape: "ellipse" },
  "Rampe (Stufe): gekippt Bogen am Rand": { wallRibNormal: true, wallRibSide: "bottom", wallRibLongRampStartOn: true, wallRibLongRampStart: 12, wallRibLongRampShape: "round", wallRibCrossRampStartOn: true, wallRibCrossRampStart: 12, wallRibCrossRampShape: "round" },
  "Rampe (Stufe): gekippt Bogen, freies Ende mitten auf dem Deckel": { wallRibNormal: true, wallRibSide: "bottom", wallRibCrossOn: false, wallRibLongStartMode: "z", wallRibLongStart: 60, wallRibLongRampStartOn: true, wallRibLongRampStart: 12, wallRibLongRampShape: "round" },
  "Rampe (Zylinder): senkrecht Ellipse über die Kreuzung, Verrundung": { filletOn: true, wallRibSide: "bottom", wallRibLongRampStartOn: true, wallRibLongRampStart: 200, wallRibLongRampShape: "ellipse" },
  // Stoßkante aus der Formel (wandrippen-rampen.js, cutAtJoints): angenähert lag sie hier 4,2 bzw. 3,0·10⁻⁵ mm neben der Oberseite (2026-12-30)
  "Rampe (Stoß senkrecht): runder Throat, zweite Querrippe bei 98": { ...JOINT, wallRibCrossFrom: 58, wallRibCrossTo: 98 },
  "Rampe (Stoß senkrecht): runder Throat, zweite Querrippe bei 112": { ...JOINT, wallRibCrossFrom: 72, wallRibCrossTo: 112 },
  // nahe am Throat bis zur Seitenwand: am zweiten Anpassen derselben Außenkontur scheiterte das Vereinen (morph.js, ribTop)
  "Nahe am Throat: senkrecht, Querrippen 30 bis 100": NEAR,
  "Nahe am Throat: Bauhöhe 55": { ...NEAR, wallRibCapOn: true, wallRibCap: 55 },
  "Nahe am Throat: Bauhöhe bündig mit dem Mund": { ...NEAR, wallRibCapOn: true, wallRibCap: 120 },
  // runder Throat: die Enden der Querrippen im Übergang liegen auf der gerundeten Außenkante, die Oberkante folgt ihr
  "Rund: Querrippen im Übergang 200": ROUND,
  "Rund: Wand 5": { ...ROUND, wandstaerke: 5 },
  "Rund: Übergang bis zum Mund": { ...ROUND, morphLength: 5000, wallRibCrossTo: 300 },
  "Rund: Teilung": { ...ROUND, wallRibSplitOn: true },
  "Rund: Throat-Flansch, Stützrippen": { ...ROUND, flangeOn: true, ribsOn: true },
  "Rund: Lamellen": { ...ROUND, vanesOn: true, vaneStart: 0, vaneCount: 3 },
  // Enden auf der Rundung (wandrippen-rundung.js): Rampen entlang der Fläche, bündig bis zur nächsten Wand, gekippt
  "Rund: Rampen gerade": { ...ROUND, ...RAMPS },
  "Rund: Rampen Bogen kleiner als die Rippe": { ...ROUND, ...RAMPS, wallRibCrossRampShape: "round", wallRibCrossRampStart: 10 },
  "Rund: Rampen Ellipse bündig": { ...ROUND, ...RAMPS, wallRibCrossRampFlush: true, wallRibCrossRampShape: "ellipse" },
  "Rund: gekippt": { ...ROUND, wallRibNormal: true },
  "Rund: gekippt, Rampen Bogen bündig": { ...ROUND, ...RAMPS, wallRibNormal: true, wallRibCrossRampFlush: true, wallRibCrossRampShape: "round" },
  "Rund: über einer Grenze der Wand": { ...ROUND, wallRibCrossFrom: 100, wallRibCrossTo: 160 },
  "Rund: über einer Grenze der Wand, gekippt": { ...ROUND, wallRibNormal: true, wallRibCrossFrom: 100, wallRibCrossTo: 160 },
  // Bauhöhe: waagerecht abgeschnitten, auch über der Rundung
  "Rund: Bauhöhe 55": { ...ROUND, wallRibLongOn: true, wallRibCapOn: true, wallRibCap: 55 },
  "Rund: Bauhöhe 120": { ...ROUND, wallRibLongOn: true, wallRibCapOn: true, wallRibCap: 120 },
  "Rund: Bauhöhe 55, Rampen": { ...ROUND, ...RAMPS, wallRibLongOn: true, wallRibCapOn: true, wallRibCap: 55 },
  // Rampe erreicht die Bauhöhe 0,2 bis 0,3 mm hinter dem Deckelrand der Rundung (55 darüber: 0,05 mm davor): die Naht rückt auf die Kreuzung
  "Rund: Bauhöhe 55,2, Rampen": { ...ROUND, ...RAMPS, wallRibLongOn: false, wallRibCapOn: true, wallRibCap: 55.2 },
  "Rund: gekippt, Bauhöhe 55,2, Rampen": { ...ROUND, ...RAMPS, wallRibLongOn: false, wallRibNormal: true, wallRibCapOn: true, wallRibCap: 55.2 },
  // gekippt: die Ebene gehört zur Form der Rippenenden (wandrippen-rundung.js, capSections); 60 und 58 bündig verloren beim Schneiden alle Rippen
  "Rund: gekippt, Bauhöhe 60": { ...ROUND, wallRibNormal: true, wallRibCapOn: true, wallRibCap: 60 },
  "Rund: gekippt, Bauhöhe 58, Rampen Bogen bündig": { ...ROUND, ...RAMPS, wallRibNormal: true, wallRibCrossRampFlush: true, wallRibCrossRampShape: "round", wallRibCapOn: true, wallRibCap: 58 },
  "Rund: gekippt, Bauhöhe 60, durchgehend": { ...ROUND, ...SIDES, ...SIDE_RAMPS, ...RAMPS, wallRibCrossRampFlush: true, wallRibNormal: true, wallRibCapOn: true, wallRibCap: 60 },
  "Rund: Bauhöhe 55, Seitenrippen": { ...ROUND, ...SIDES, wallRibCapOn: true, wallRibCap: 55 },
  // Seitenrippen auf der Rundung: eigene Enden bzw. mit der Deckelrippe durchgehend
  "Rund: Seitenrippen stumpf": { ...ROUND, ...SIDES },
  "Rund: Seitenrippen allein, bündig": { ...ROUND, ...SIDES, ...SIDE_RAMPS, wallRibCrossOn: false, wallRibFlankCrossMode: "own", wallRibFlankCrossFrom: 30, wallRibFlankCrossTo: 100 },
  "Rund: durchgehend": { ...ROUND, ...SIDES, ...SIDE_RAMPS, ...RAMPS, wallRibCrossRampFlush: true },
  "Rund: durchgehend, gekippt": { ...ROUND, ...SIDES, ...SIDE_RAMPS, ...RAMPS, wallRibCrossRampFlush: true, wallRibNormal: true },
  "Rund: durchgehend, Zylinder": { ...ROUND, ...SIDES, ...SIDE_RAMPS, ...RAMPS, wallRibCrossRampFlush: true, wallRibCrossTo: 80, wallRibLongOn: true, wallRibCrossBossOn: true, wallRibFlankLongOn: true, wallRibFlankBossOn: true },
  // stumpf: Längsrippe, Querrippen und Zylinder der Seite überlappen sich gegenseitig (Vereinen in einem Schritt verlor sie, kern.js fuseMany)
  "Rund: Seitenrippen stumpf, Zylinder": { ...ROUND, ...SIDES, wallRibCrossTo: 80, wallRibLongOn: true, wallRibCrossBossOn: true, wallRibFlankLongOn: true, wallRibFlankBossOn: true },
  // Zylinder dicht neben der Rundung, Achse mit der Rippe gekippt
  "Rund: gekippt, Zylinder": { ...ROUND, wallRibNormal: true, wallRibLongOn: true, wallRibCrossBossOn: true },
  // über die Seiten verbunden (ringsOnRounding): Umriss des Rings folgt der Rundung
  "Rund: verbunden": { ...ROUND, wallRibConnectOn: true },
  "Rund: verbunden, gekippt": { ...ROUND, wallRibConnectOn: true, wallRibNormal: true },
  "Rund: verbunden, nur oben, Eckradius 0": { ...ROUND, wallRibLongOn: false, wallRibConnectOn: true, wallRibSide: "top", wallRibCornerR: 0 },
  "Rund: verbunden, Höhe 8, Bauhöhe 51": { ...ROUND, wallRibLongOn: false, wallRibConnectOn: true, wallRibHeight: 8, wallRibCapOn: true, wallRibCap: 51 },
  "Rund: Rampe endet hinter dem Deckelrand": { ...ROUND, ...RAMPS, wallRibCrossRampFlush: true, wallRibCrossRampStart: 20.3, wallRibCrossRampEnd: 20.3, wallRibCrossTo: 80, wallRibLongOn: true },
  "Rund: verbunden, Zylinder": { ...ROUND, wallRibConnectOn: true, wallRibCrossTo: 80, wallRibLongOn: true, wallRibCrossBossOn: true, wallRibFlankLongOn: true, wallRibFlankBossOn: true },
  // neben der Rundung wie ohne runden Throat
  "Rund daneben: gekippte Längsrippen": { morphOn: true, wallRibCrossOn: false, wallRibNormal: true },
  "Rund daneben: Zylinder": { morphOn: true, wallRibCrossBossOn: true },
  "Rund daneben: Rampen": { morphOn: true, wallRibCrossOn: false, wallRibLongRampStartOn: true, wallRibLongRampEndOn: true },
  "Rund daneben: Ring, Seitenlängsrippe": { morphOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true },
  // Kreuzungen der Seitenrippen ohne Zylinder (matched in seitenrippen.js); die mittlere Querrippe steht über der Faltung der Längsrippe
  "Rund: Seitenrippen stumpf, Kreuzung ohne Zylinder": { ...CROSSING, morphOn: true, morphLength: 200 },
  // am Übergang auf der ebenen Seite über und unter der Mitte (bis 2026-12-27 nicht abgedeckt)
  "Rund: zwei Seitenlängsrippen, eigene Querrippen": { ...CROSSING, morphOn: true, morphLength: 200, wallRibFlankLongCount: 2, wallRibFlankCrossFrom: 30, wallRibFlankCrossTo: 150 },
  "Rund: zwei Seitenlängsrippen, Zylinder und Rampen": { ...ROUND, ...SIDES, ...SIDE_RAMPS, ...RAMPS, wallRibCrossRampFlush: true, wallRibCrossTo: 80, wallRibLongOn: true, wallRibCrossBossOn: true, wallRibFlankLongOn: true, wallRibFlankLongCount: 2, wallRibFlankBossOn: true, wallRibFlankLongRampStartOn: true, wallRibFlankLongRampEndOn: true },
  "Rund: drei Seitenlängsrippen, eigene Querrippen": { ...CROSSING, morphOn: true, morphLength: 200, wallRibFlankLongCount: 3, wallRibFlankCrossFrom: 30, wallRibFlankCrossTo: 150 },
  "Rund: drei Seitenlängsrippen mit Zylindern": { ...CROSSING, morphOn: true, morphLength: 200, wallRibFlankLongCount: 3, wallRibFlankCrossFrom: 30, wallRibFlankCrossTo: 150, wallRibFlankBossOn: true },
  // Zylinder Ø 20 stehen dichter als ihr Durchmesser und auf stark gerundeter, dünner Wand
  "Rund: fünf Seitenlängsrippen mit Zylindern, Wand 8": { ...CROSSING, morphOn: true, morphLength: 200, wandstaerke: 8, wallRibFlankLongCount: 5, wallRibFlankCrossFrom: 25, wallRibFlankCrossTo: 145, wallRibFlankBossOn: true, wallRibFlankBossD: 20 },
  // ohne Faltung am Ende der Traktrix; bis 2026-12-27 ging beim Vereinen ein Stück verloren (Streifen zwischen zwei Teilungen)
  "Dünne Wand: fünf Seitenlängsrippen, runder Throat, Wand 12": { ...CROSSING, morphOn: true, morphLength: 200, wandstaerke: 12, wallRibFlankLongCount: 5, wallRibFlankCrossFrom: 30, wallRibFlankCrossTo: 150 },
  "Rund: fünf Seitenlängsrippen, eigene Querrippen": { ...CROSSING, morphOn: true, morphLength: 200, wallRibFlankLongCount: 5, wallRibFlankCrossFrom: 34, wallRibFlankCrossTo: 154 },
  "Seite: Kreuzung über der Faltung": CROSSING,
  "Seite: Throat-Flansch, Längsrippe ab z 50": { wallRibLongOn: false, wallRibCrossOn: false, flangeOn: true, wallRibFlankLongOn: true, wallRibFlankLongStartMode: "z", wallRibFlankLongStart: 50, wallRibFlankCrossOn: true },
};

/** Werkstoff der Rippen über der Schale: Körper mit minus ohne Rippen gegen das unabhängig gebaute Netz der App (wall-ribs.js). */
async function ribVolumeError(p, built) {
  const kit = createKit(await initOC()), net = q => {
    const d = exportDesign(q, engine(q).values);
    return buildShell(d.s, d.rt, makeProfile(d.s, d.rt, d.hMouth, d.curve, d.hypexT, d.fillet), d.fillet, d.wall, d.flange, d.edgeR, d.morph, undefined, d.vanes, d.wallRibs).wallRibs.volume;
  };
  const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, ...RIBS, ...p }, all = net(q), only = { ...p, wallRibLongOn: false, wallRibFlankLongOn: false }, rings = design(only);
  // Über die Seiten verbundene Querrippen zählt das Netz zu niedrig (ringVolume): ihren Anteil aus der Formel nehmen
  const want = all + (formulaRings(rings.wallRibs) ? ringVolume(rings) - net({ ...q, ...only }) : 0);
  return (built.r.volume - kit.volumeOf(kit.readStep(built.parts.plain))) / want - 1;
}
/** Sind alle Rippen über die Seiten verbundene, senkrechte Querrippen ohne Längsrippen, gilt ringVolume. */
const formulaRings = w => !!w && w.ribs.length > 0 && w.ribs.every(r => r.ring && !r.sharp) && !w.flank?.long && !w.normal;

/**
 * Werkstoff der über die Seiten verbundenen Rippen aus der Formel, wenn nichts sie kreuzt: Enden (Fußfläche × Höhe, mit der Drehung der
 * Höhenrichtung und dem schrägen Anschnitt an der Seitenwand) und Deckelstück dazwischen. Das Netz zählt den schrägen Anschnitt nicht und lag bei
 * niedrigen Rippen 1,9 % darunter, der STEP 0,001 % neben der Formel (gemessen 2026-12-26).
 */
function ringVolume(d) {
  const G = deckGeometry(d), w = d.wallRibs, cap = w.cap ?? Infinity, O = G.outer(), N = 20, M = 300, K = 4000, D = 1e-3;
  const sub = (a, b) => a.map((v, k) => v - b[k]), top = (f, y) => f.P.map((v, k) => v + y * f.N[k]);
  let V = 0;
  for (const X of roundEnds(d, G)) for (let i = 0; i < N; i++) {
    const vq = ((i + 0.5) / N - 0.5) * w.thickness;
    for (const sc of X.secs) for (let m = 0; m < M; m++) {
      const [f, a, b, g, e] = [[0.5, 0], [0, 0], [1, 0], [0.5, D], [0.5, -D]].map(([x, q]) => endFoot(X, sc, (m + x) / M, vq + q));
      const h = Math.min(f.h, f.N[1] > 1e-9 ? (cap - f.P[1]) / f.N[1] : Infinity), n = Math.max(1, Math.ceil(h / 0.25));
      for (let j = 0; j < n; j++) {
        const y = (j + 0.5) / n * h, p = sub(top(b, y), top(a, y)), q = sub(top(g, y), top(e, y)).map(v => v / (2 * D)), u = f.N;
        V += Math.abs(p[0] * (q[1] * u[2] - q[2] * u[1]) - p[1] * (q[0] * u[2] - q[2] * u[0]) + p[2] * (q[0] * u[1] - q[1] * u[0])) * h / n * w.thickness / N;
      }
    }
    if (X.side) continue;   // Deckelstück je Rippe einmal
    const c = G.curveOf(X.rib, false), s0 = X.s1(vq), L = X.m.L - 2 * s0;
    for (let m = 0; m < K; m++) {
      const t = X.m.tOf(s0 + L * (m + 0.5) / K), P = c.P(t), D1 = c.D(t), D2 = c.D2(t), l = Math.hypot(...D1), k = (D1[0] * D2[1] - D1[1] * D2[0]) / l ** 3;
      V += Math.min(w.height, cap - O.h(P[0] + vq * D1[1] / l, P[1] - vq * D1[0] / l)) * L / K * (1 + vq * k) * w.thickness / N;
    }
  }
  return V * (w.side === "both" ? 2 : 1);
}

/**
 * Gegenproben (Mutationsproben) am fertigen Horn eines Falls: gegen ein absichtlich falsches Sollmaß geprüft, muss die dünne Prüfung den
 * genannten Kennwert melden. Spart den Bau eines falschen Horns; der Unterschied zwischen Körper und Soll ist derselbe.
 */
const ribs = (d, o) => ({ ...d, wallRibs: { ...d.wallRibs, ...o } }), flank = (d, o) => ribs(d, { flank: { ...d.wallRibs.flank, ...o } });
const thicker = d => ribs(d, { thickness: d.wallRibs.thickness - 0.02 }), slimmer = l => l.map(o => ({ ...o, d: o.d - 0.02 })), shorter = r => ({ ...r, start: r.start - 0.1, end: r.end - 0.1 });
const longRamp = d => { const r = d.wallRibs.ramps; return ribs(d, { ramps: { ...r, long: { ...r.long, start: r.long.start - 0.1 } } }); };
const PROBES = {
  "senkrecht, Längs- und Querrippen, beide Seiten": [["Dicke 0,02 zu groß", thicker, ["wandrippeSeiten"]]],
  "gekippt, nur oben": [["Dicke 0,02 zu groß", thicker, ["wandrippeSeiten"]]],
  "senkrecht, Zylinder, Bauhöhe 120, nur unten": [["Zylinder 0,02 zu dick", d => ribs(d, { bosses: slimmer(d.wallRibs.bosses) }), ["zylinderRadius"]]],
  "Zylinder senkrecht zur Wand: nur oben": [["Zylinder mit falscher Achse", d => ribs(d, { bossNormal: false }), ["zylinder"]]],
  "Seite: drei Längsrippen, eigene Querrippen, ohne Deckelrippen": [["Dicke 0,02 zu groß", thicker, ["seiteLaengs", "seiteQuerDicke"]]],
  "Seite: Zylinder an allen Kreuzungen": [["Zylinder 0,02 zu dick", d => flank(d, { bosses: slimmer(d.wallRibs.flank.bosses) }), ["seiteZylinderRadius"]]],
  "Seite: Rampen gerade an allen freien Enden": [["Rampen 0,1 zu lang", d => { const r = d.wallRibs.flank.ramps; return flank(d, { ramps: { long: shorter(r.long), cross: shorter(r.cross) } }); }, ["seiteRampe"]]],
  "Ring: nur Querrippen": [["Ring 0,02 zu hoch", d => ribs(d, { height: d.wallRibs.height - 0.02 }), ["rundungHoehe"]]],
  "Ring: gekippt": [["Ring 0,02 zu hoch", d => ribs(d, { height: d.wallRibs.height - 0.02 }), ["rundungHoehe"]]],
  "Rund: verbunden": [["Ring 0,02 zu hoch", d => ribs(d, { height: d.wallRibs.height - 0.02 }), ["rundungHoehe"]]],
  "Rund: Bauhöhe 55": [["Bauhöhe 0,02 zu hoch", d => ribs(d, { cap: d.wallRibs.cap - 0.02 }), ["rundungHoehe"]]],
  "Rund: gekippt, Bauhöhe 60": [["Bauhöhe 0,02 zu hoch", d => ribs(d, { cap: d.wallRibs.cap - 0.02 }), ["rundungHoehe", "wandrippeHoehe"]]],
  "Rampe: gerade an allen freien Enden, nur unten": [["Längsrampe 0,1 zu lang", longRamp, ["wandrippeHoehe"]], ["Dicke 0,02 zu groß: Ecken der Rampe am Throat 0,01 daneben", thicker, ["rampeKante"]]],
  "Rampe (Stoß): gekippt gerade an beiden Enden längs": [["Längsrampe 0,1 zu lang", longRamp, ["wandrippeHoehe"]]],
};

/** Gegenprobe am Körper: ein Loch in der untersten Seitenlängsrippe, dort wo OpenCascade sie im Strahl übersieht – der Quader (bandAt) muss es merken. */
const HOLED = "Rund: gekippt verbunden, drei Seitenlängsrippen, Wand 10";
function holed(kit, d, body) {
  const { oc } = kit, G = flankGeometry(d, roundSides(d, deckGeometry(d)).joined), L = G.long.reduce((a, b) => b.f < a.f ? b : a), tau = L.a + (L.b - L.a) * 0.55, { P, N } = G.frame(tau);
  const c = [-(P[0] + G.Hs / 2 * N[0]), L.yc(tau), P[1] + G.Hs / 2 * N[1]], h = [1, G.t / 2 + 1, 1], corner = s => new oc.gp_Pnt(...c.map((v, i) => v + s * h[i]));
  return kit.cut(body, new oc.BRepPrimAPI_MakeBox(corner(-1), corner(1)).Shape());
}

const CROWDED = "Rund: fünf Seitenlängsrippen mit Zylindern, Wand 8";

/** Ein it je genanntem Fall, dazu seine Gegenproben: abgedeckt, Prüfung dicht ohne Überschreitung, Rippen getroffen. */
export function itCases(names) {
  for (const name of names) {
    if (!(name in CASES)) throw new Error(`Wandrippen: unbekannter Fall ${name}`);
    let done = null;
    it(name, async () => {
      const d = design(CASES[name]);
      expect(brepUncovered(d)).toEqual([]);
      const built = await build(d);
      done = built;
      const f = await check(built, d, true);
      expect(built.log.schaleGenaeht).toBeDefined();   // Radialhorn scharf: die genähte Schale (export.js, sewnShellCovered)
      // kein eingeschlossener Hohlraum (kern.js, fillCavities); hier lehnt sich die Querrippe an den Flansch und schlösse je Seite 51 mm³ ein
      expect(built.step).not.toContain("BREP_WITH_VOIDS");
      if (name === "Ring: Throat-Flansch mit Stützrippen, ab z 30") expect(built.log.wandrippen.hohlraumGefuellt).toBeGreaterThan(50);
      // gemeinsame Oberseiten an Kreuzungen (oberseiten.js): ungeteilt bleibt nur, was über einer Faltung liegt oder über mehrere Längsrippen reicht
      for (const why of [...(built.log.wandrippen?.oberseiten?.getrennt ?? []), ...(built.log.wandrippen?.seitenrippen?.oberseitenGetrennt ?? [])]) expect(why).toMatch(/Faltung unter|über mehrere/);
      expect(f.over, f.r?.wandrippeSeitenOrt ? `größte Seitenabweichung: ${f.r.wandrippeSeitenOrt}` : undefined).toEqual([]);
      if (d.wallRibs.ribs.length) expect(f.r.wandrippeStrahlen).toBeGreaterThan(0);
      if (d.wallRibs.flank) expect(f.r.seiteStrahlen + (f.r.rundungStrahlen ?? 0)).toBeGreaterThan(0);
      if (/^(Rund|Ring):/.test(name)) expect(f.r.rundungStrahlen).toBeGreaterThan(0);
      // Splitter (kern.js, slivers), Regressionsgrenzen: gemessen ab 0,157 bzw. 0,27 mm (2026-12-24); vorher 0,007 und 0,02.
      // An der Faltung der Seitenlängsrippe bis 2026-12-26 0,028 mm
      // Zylinder auf dem Deckel mit Ring: so hoch wie die Rippen, sie ragen über ihn hinaus (0,098 mm; die App warnt, bossShort)
      // Rampenende dicht am Deckelrand der Rundung bis 2026-12-27 0,069 mm (rampSeam)
      // Zylinder dichter als ihr Durchmesser: sie und ihre Bohrungen schneiden einander, wo auch immer die Eingabe sie hinstellt (0,011 und 0,094 mm)
      if (/^(Rund|Ring):/.test(name) && !(name.startsWith("Ring:") && d.wallRibs.bosses.length) && name !== CROWDED) {
        const { breite, breiteOrt, kante, kanteOrt } = f.r.splitter;
        expect(breite, `schmalste Fläche bei ${breiteOrt}`).toBeGreaterThan(0.13);
        expect(kante, `kürzeste Kante bei ${kanteOrt}`).toBeGreaterThan(0.25);
      }
      // Bündige Rampen sind im STEP zum freien Ende hin abgesenkt (wandrippen-rundung.js, TAIL_DEPTH), im Netz nicht: kostet bei Seitenrippen
      // allein 1,23 % (aus der Formel gerechnet, 2026-12-24; ohne Absenkung 0,17 % neben dem Netz)
      const flush = d.wallRibs.ramps?.cross?.flush || d.wallRibs.flank?.ramps?.cross?.flush;
      // Regressionsgrenze: gemessen höchstens 0,7 % (das Netz zählt Kreuzungen über ein Raster); mit Flansch und gekippt zählt es anders
      const alone = formulaRings(d.wallRibs);
      if (alone) {   // Regressionsgrenze: gemessen 0,001 %
        const plain = createKit(await initOC()), want = ringVolume(d);
        expect(Math.abs((built.r.volume - plain.volumeOf(plain.readStep(built.parts.plain))) / want - 1)).toBeLessThan(5e-4);
      } else if (/^(Nahe|Rund:)/.test(name) && !d.flange && !d.wallRibs.normal) expect(Math.abs(await ribVolumeError(CASES[name], built))).toBeLessThan(flush || name === CROWDED ? 0.015 : 0.01);   // dicht stehende Zylinder: gemessen 1,1 % (flank-ribs.js, crowdedOverlap)
      // Zeitgrenze nur gegen Hängen: allein bis 947 s (gekippt, Zylinder, Bauhöhe 120; 2026-12-15), mit allen OCC-Dateien parallel über 1200 s
    }, 3600000);
    if (name === HOLED) it(`${name} – Gegenprobe: Loch in einer Längsrippe`, async () => {
      expect(done, "Horn des Falls nicht gebaut").not.toBeNull();
      const d = design(CASES[name]), kit = createKit(await initOC()), body = kit.fromCad(kit.readStep(done.step));
      expect(() => flankRibCheck(kit, d, { ...done, body: holed(kit, d, body) }, true)).toThrow(/senkrecht bei τ .* Stücke statt 3/);
    }, 3600000);
    for (const [what, wrong, keys] of PROBES[name] ?? []) it(`${name} – Gegenprobe: ${what}`, async () => {
      expect(done, "Horn des Falls nicht gebaut").not.toBeNull();
      const { over } = await check(done, wrong(design(CASES[name])), false);
      for (const k of keys) expect(over.filter(x => x.startsWith(k)), `${k} in ${over.join("; ")}`).not.toEqual([]);
    }, 3600000);
  }
}
