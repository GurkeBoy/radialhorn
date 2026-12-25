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

const engine = createGeometryEngine();
const RIBS = { wallRibsOn: true, wallRibLongOn: true, wallRibCrossOn: true };
export const design = p => { const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, ...RIBS, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

// Bau und Prüfung je in einer frischen OpenCascade-Instanz: der wasm-Speicher einer Instanz wächst nur (zusammen über 4 GB, export.js)
export const check = async (built, d, dense) => checkStep(createKit(await initOC()), d, built, dense);
export const build = async d => buildStep(createKit(await initOC()), d, "t.step");

export const NEAR = { wallRibCrossFrom: 30, wallRibCrossTo: 100 }, ROUND = { ...NEAR, morphOn: true, morphLength: 200 };
const RAMPS = { wallRibCrossRampStartOn: true, wallRibCrossRampEndOn: true }, SIDES = { wallRibLongOn: false, wallRibFlankCrossOn: true, wallRibFlankCrossMode: "deck" };
const SIDE_RAMPS = { wallRibFlankCrossRampStartOn: true, wallRibFlankCrossRampEndOn: true, wallRibFlankCrossRampFlush: true, wallRibFlankCrossRampShape: "ellipse" };
export const CASES = {
  "senkrecht, Längs- und Querrippen, beide Seiten": {},
  "senkrecht, Teilung": { wallRibSplitOn: true },
  "senkrecht, Zylinder, Bauhöhe 120, nur unten": { wallRibCrossBossOn: true, wallRibCapOn: true, wallRibCap: 120, wallRibSide: "bottom" },
  "gekippt, nur oben": { wallRibNormal: true, wallRibSide: "top" },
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
  "Ring: Querrippen über die Kante, Seitenlängsrippe": { wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true },
  "Ring: nur oben": { wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true, wallRibSide: "top" },
  "Ring: mit Zylindern, drei Seitenlängsrippen": { wallRibCrossOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true, wallRibFlankLongCount: 3, wallRibFlankBossOn: true },
  "Ring: eckig, mit Längsrippen auf dem Deckel": { wallRibCrossOn: true, wallRibConnectOn: true, wallRibCornerR: 0, wallRibLongOn: true },
  "Ring: nur Querrippen": { wallRibCrossOn: true, wallRibConnectOn: true },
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
  // neben der Rundung wie ohne runden Throat
  "Rund daneben: gekippte Längsrippen": { morphOn: true, wallRibCrossOn: false, wallRibNormal: true },
  "Rund daneben: Zylinder": { morphOn: true, wallRibCrossBossOn: true },
  "Rund daneben: Rampen": { morphOn: true, wallRibCrossOn: false, wallRibLongRampStartOn: true, wallRibLongRampEndOn: true },
  "Rund daneben: Ring, Seitenlängsrippe": { morphOn: true, wallRibConnectOn: true, wallRibFlankLongOn: true },
  "Seite: Throat-Flansch, Längsrippe ab z 50": { wallRibLongOn: false, wallRibCrossOn: false, flangeOn: true, wallRibFlankLongOn: true, wallRibFlankLongStartMode: "z", wallRibFlankLongStart: 50, wallRibFlankCrossOn: true },
};

/** Werkstoff der Rippen über der Schale: Körper mit minus ohne Rippen gegen das unabhängig gebaute Netz der App (wall-ribs.js). */
async function ribVolumeError(p, built) {
  const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, ...RIBS, ...p }, d = exportDesign(q, engine(q).values), kit = createKit(await initOC());
  const net = buildShell(d.s, d.rt, makeProfile(d.s, d.rt, d.hMouth, d.curve, d.hypexT, d.fillet), d.fillet, d.wall, d.flange, d.edgeR, d.morph, undefined, d.vanes, d.wallRibs);
  return (built.r.volume - kit.volumeOf(kit.readStep(built.parts.plain))) / net.wallRibs.volume - 1;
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
  "Ring: nur Querrippen": [["Ring 0,02 zu hoch", d => ribs(d, { height: d.wallRibs.height - 0.02 }), ["seiteRingOben"]]],
  "Rund: Bauhöhe 55": [["Bauhöhe 0,02 zu hoch", d => ribs(d, { cap: d.wallRibs.cap - 0.02 }), ["rundungHoehe"]]],
  "Rund: gekippt, Bauhöhe 60": [["Bauhöhe 0,02 zu hoch", d => ribs(d, { cap: d.wallRibs.cap - 0.02 }), ["rundungHoehe", "wandrippeHoehe"]]],
  "Rampe: gerade an allen freien Enden, nur unten": [["Längsrampe 0,1 zu lang", longRamp, ["wandrippeHoehe"]]],
  "Rampe (Stoß): gekippt gerade an beiden Enden längs": [["Längsrampe 0,1 zu lang", longRamp, ["wandrippeHoehe"]]],
};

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
      expect(f.over, f.r?.wandrippeSeitenOrt ? `größte Seitenabweichung: ${f.r.wandrippeSeitenOrt}` : undefined).toEqual([]);
      if (d.wallRibs.ribs.length) expect(f.r.wandrippeStrahlen).toBeGreaterThan(0);
      if (d.wallRibs.flank) expect(f.r.seiteStrahlen + (f.r.rundungStrahlen ?? 0)).toBeGreaterThan(0);
      if (name.startsWith("Rund:")) expect(f.r.rundungStrahlen).toBeGreaterThan(0);
      // Splitter (kern.js, slivers), Regressionsgrenzen: gemessen ab 0,157 bzw. 0,27 mm (2026-12-24); vorher 0,007 und 0,02. Nicht mit
      // Seitenlängsrippe: an ihrer Faltung liegt ein Stück von 0,03 mm neben der Grenze der Wand (seitenrippen.js, offen)
      if (name.startsWith("Rund:") && !d.wallRibs.flank?.long) {
        const { breite, breiteOrt, kante, kanteOrt } = f.r.splitter;
        expect(breite, `schmalste Fläche bei ${breiteOrt}`).toBeGreaterThan(0.13);
        expect(kante, `kürzeste Kante bei ${kanteOrt}`).toBeGreaterThan(0.25);
      }
      // Bündige Rampen sind im STEP zum freien Ende hin abgesenkt (wandrippen-rundung.js, TAIL_DEPTH), im Netz nicht: kostet bei Seitenrippen
      // allein 1,23 % (aus der Formel gerechnet, 2026-12-24; ohne Absenkung 0,17 % neben dem Netz)
      const flush = d.wallRibs.ramps?.cross?.flush || d.wallRibs.flank?.ramps?.cross?.flush;
      // Regressionsgrenze: gemessen höchstens 0,7 % (das Netz zählt Kreuzungen über ein Raster); mit Flansch und gekippt zählt es anders
      if (/^(Nahe|Rund:)/.test(name) && !d.flange && !d.wallRibs.normal) expect(Math.abs(await ribVolumeError(CASES[name], built))).toBeLessThan(flush ? 0.015 : 0.01);
      // Zeitgrenze nur gegen Hängen: allein bis 947 s (gekippt, Zylinder, Bauhöhe 120; 2026-12-15), mit allen OCC-Dateien parallel über 1200 s
    }, 3600000);
    for (const [what, wrong, keys] of PROBES[name] ?? []) it(`${name} – Gegenprobe: ${what}`, async () => {
      expect(done, "Horn des Falls nicht gebaut").not.toBeNull();
      const { over } = await check(done, wrong(design(CASES[name])), false);
      for (const k of keys) expect(over.filter(x => x.startsWith(k)), `${k} in ${over.join("; ")}`).not.toEqual([]);
    }, 3600000);
  }
}
