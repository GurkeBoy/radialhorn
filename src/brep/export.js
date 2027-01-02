/**
 * STEP aus den Formeln für einen Entwurf (exportDesign), mit Sicherung: OpenCascade ist Parameter (Worker im Browser, direkt in Node).
 *
 * Sicherung bei jedem Export: der Körper muss gültig und genau einer sein, der geschriebene STEP-Text (ohne Kegel auf dem zweiten Ast,
 * stepConeCheck) zurückgelesen ebenfalls, mit demselben Volumen. Gegen ein aus der Formel gerechnetes Volumen wird nicht geprüft:
 * BRepGProp rechnet gedrehte B-Spline-Flächen je nach Genauigkeitsvorgabe auf ≈ 2·10⁻⁵ relativ verschieden (gemessen 2026-12-11, siehe
 * pruefung.js), mehr als die Baugenauigkeit – die Formelprüfung mit Strahlen läuft in den Tests (rund.test.js, quer-*.test.js). Scheitert etwas, wirft
 * brepStep; der Aufrufer nimmt dann den Weg über das Netz.
 */
import { createKit } from "./kern.js";
import { buildRound } from "./rund.js";
import { buildRadial } from "./radial.js";
import { buildRadialEdges, kehleOf, edgePlan } from "./kanten.js";
import { buildRadialMorph, morphPlan, buildRadialSewnShell, shellPlan } from "./morph.js";
import { rimDelta } from "../rim.js";
import { hasRounding } from "../horn-math.js";
import { withThroatFlange } from "./flansch.js";
import { ribPlan, withFlangeRibs } from "./stuetzrippen.js";
import { checkParts, formCheck } from "./pruefung.js";
import { createSurfaces } from "./flaeche.js";
import { buildHull, buildHullAir } from "./huelle.js";
import { ovalSection, boxSection } from "./quer.js";
import { wallRibsCovered, withWallRibs } from "./wandrippen.js";
import { mantleRibsCovered, mouthOpen, withMantleRibs } from "./mantelrippen.js";
import { deckStart, joinEnd } from "./schalennaht.js";
import { ringsOnRounding } from "./wandrippen-rundung.js";
import { meshDefects } from "../mesh-check.js";
import { bossExits } from "./kehle.js";
import { step } from "./fortschritt.js";
import { meshVolume } from "../volume.js";

/**
 * Was am Entwurf nicht aus den Formeln gebaut wird (Schlüssel export.brepWhy.*); leer: der Entwurf wird aus den Formeln gebaut. Bauformen:
 * rund, oval, rechteckig, Radialhorn (nicht Radial-Ellipse), mit Throat-Flansch und seinen Stützrippen, beim Radialhorn mit Lamellen und
 * Wandrippen (wallRibsCovered), mit rundem Throat (morphCovered), rund mit Mantelrippen (mantleRibsCovered). Die Netze (bodies.js) nehmen außerdem
 * Stützrippen mit gerundeten Kanten, die übrigen Wand- und Mantelrippen, beim Radialhorn auch gerundete Mundecken und gerundete
 * Kanten in den Fällen, die edgesCovered nicht abdeckt – die fehlen hier noch.
 */
export function brepUncovered(d) {
  const why = [];
  if (!d.s || d.s.ellipse) why.push("form");
  if (d.flange?.ribs?.edges) why.push("flangeRibs");   // Stützrippen mit gerundeten Kanten (Kopf, Kehlen) nur über das Netz
  if (d.wallRibs && !(d.wallRibs.mantle ? mantleRibsCovered(d) : wallRibsCovered(d))) why.push("ribs");   // wandrippen.js / mantelrippen.js
  if (d.edgeR > 0 && !edgesCovered(d)) why.push("edges");
  // morph trägt den Übergang rund → eckig am Throat und die gerundeten Mundecken (horn-math.js: throatMorph, mouthRounding)
  if (hasRounding(d.morph) && !morphCovered(d)) why.push("morph");   // throatMorph: r = rt; nur Mundecken: r = 0
  return why;
}

/**
 * Runder Throat aus den Formeln (morph.js): Radialhorn, nur der Übergang am Throat – Luftvolumen, Schale scharf (shellPlan) und mit gerundeten
 * Kanten (kanten.js), auch mit Throat-Flansch, Stützrippen und Lamellen; Wandrippen nach wallRibsCovered. Was die Pläne darüber hinaus nicht abdecken (ohne Traktrix, Deckel
 * steigt schon hinter dem Fokus, gerundete Kanten mit Übergangsbogen, …), wirft dort – hier geprüft, damit der Export gleich das Netz nimmt.
 */
function morphCovered(d) {
  if (!d.s || d.s.round || d.s.oval || d.s.ellipse) return false;
  try { if (!(d.wall > 0)) morphPlan(d); else if (d.edgeR > 0) edgePlan(d); else shellPlan(d); return true; } catch { return false; }
}

/**
 * Schale des Radialhorns genäht statt mit Booleans (morph.js, buildRadialSewnShell): scharf, mit Throat-Flansch und Stützrippen (Luft aus
 * denselben Innenflächen), Wandrippen (Draufsicht und Höhenkörper außen aus radial.js, ohne dessen Schale) und Lamellen, ohne gerundete
 * Kanten (die bauen auf Außenkörper und Luft aus radial.js auf). Grund: an der Kante Seitenwand/Deckel der mit Booleans gebauten Schale
 * scheitern in OpenCascade Bohrungen, und ihr Volumen weicht um 5·10⁻⁶ von der Formel ab (entscheidungen.md, 2026-12-15). Was
 * shellPlan darüber hinaus nicht abdeckt (Mundabschluss nicht senkrecht zur Wand, Klothoiden-Verrundung ab dem Throat, …), wirft dort – dann radial.js.
 */
function sewnShellCovered(d) {
  const s = d.s;
  if (!s || s.round || s.oval || s.ellipse || !(d.wall > 0) || d.edgeR > 0) return false;
  try { shellPlan(d); return true; } catch { return false; }
}

/**
 * Gerundete Längskanten aus den Formeln (kanten.js): Radialhorn mit Rechteckquerschnitt und Wand, senkrechte Stirn (auch mit Übergangsbogen
 * Klothoide/Kreisbogen zwischen Traktrix und Gerade), Kehle am Aufweitungsbeginn ausrundbar (edge-limit.js). Was kanten.js darüber hinaus
 * nicht baut (z. B. dicke Wände: Deckel hinter dem Fokus nicht flach), wirft dort; der Export nimmt dann das Netz.
 */
function edgesCovered(d) {
  const s = d.s;
  if (s.round || s.oval || s.ellipse || !(d.wall > 0)) return false;
  if (Math.abs(rimDelta(s.rim, s.alpha2) - s.alpha2) > 1e-12) return false;
  try { kehleOf(d); return true; } catch { return false; }
}

/**
 * Körper des Entwurfs aus den Formeln, App-Koordinaten (x Breite, h Höhe, z Achse). Rund: Meridian gedreht (rund.js); oval und rechteckig:
 * Querschnitt (quer.js) zur Hülle bzw. zum Luftvolumen (huelle.js); Radialhorn: Draufsicht ∩ Höhenkörper (radial.js), die Schale ohne
 * Anbauten genäht (morph.js, sewnShellCovered).
 * Wandrippen (wandrippen.js) zuletzt, an Schale, Flansch und Stützrippen.
 * @returns {{ body, log, w?, F?, sec?, plain?, shell?, ribParts?, holes?, ribs? }}  w, F, sec, plain, shell, ribParts (Seitenrippen und ihre Zylinder einzeln) und holes (ihre Bohrungen), ribs für die Formelprüfung (pruefung.js); plain:
 *   Körper ohne Stütz- und Wandrippen
 */
export function buildBody(kit, d) {
  let b;
  step("Bau: Schale");
  if (d.s.round) b = buildRound(kit, d, !!d.wallRibs?.mantle && mouthOpen(d));
  else if (!d.s.oval) b = d.edgeR > 0 ? buildRadialEdges(kit, d) : hasRounding(d.morph) && !(d.wall > 0) ? buildRadialMorph(kit, d) : hasRounding(d.morph) || sewnShellCovered(d) ? buildRadialSewnShell(kit, d, { joinEnd: joinEnd(d), deckStart: deckStart(d) }) : buildRadial(kit, d);
  else {
    const F = createSurfaces(kit), sec = (d.s.box ? boxSection : ovalSection)(F, d);
    // Luft oval/rechteckig beginnt bei z = 0: Rückseite der Platte und Throat-Deckel liegen in einer Ebene
    b = { ...(d.wall > 0 ? buildHull(kit, F, sec, d) : buildHullAir(kit, F, sec)), F, sec, air: () => buildHullAir(kit, F, sec).body };
  }
  const shell0 = b.body;   // Schale ohne Flansch (Fläche unter den Zylindern der Wandrippen)
  // Throat-Flansch nur an der Schale (geometry.js: flange nur mit Wand); Stützrippen danach (stuetzrippen.js) – plain: Körper ohne Rippen
  // für die Formelprüfung der Schale und des Flanschs, shell: Schale ohne Flansch (Wandlage), ribs: Lage der Rippen
  if (d.flange && d.wall > 0) {
    const shell = b.body;
    step("Bau: Throat-Flansch");
    b.body = withThroatFlange(kit, shell, d.wall, d.flange, b.turned);
    if (d.flange.ribs) {
      b.shell = shell;
      b.ribs = ribPlan(kit, shell, d.flange, d.wall);
      b.plain = b.body;
      step("Bau: Stützrippen");
      b.body = withFlangeRibs(kit, b.body, shell, d.wall, b.ribs);
    }
  }
  if (d.wallRibs) {
    if (d.wallRibs.mantle) {
      const { cutMouth } = b.meridian, r = withMantleRibs(kit, d, b.body, b.meridian, b.air());
      if (cutMouth) for (const k of ["plain", "shell"]) if (b[k]) b[k] = cutMouth(b[k]);
      b.plain ??= cutMouth ? cutMouth(b.body) : b.body;
      b.body = r.body;
      b.log.mantelrippen = r.log;
    } else {
      if (!b.deck) throw new Error("Wandrippen nur am Radialhorn mit Wand ohne gerundete Kanten");
      b.plain ??= b.body;
      const r = withWallRibs(kit, d, b.body, { ...b.deck, shell: shell0 }, b.air());
      b.body = r.body;
      b.ribParts = r.ribParts;
      b.holes = r.holes;
      b.log.wandrippen = r.log;
    }
  }
  return b;
}

/** Die Teile des Entwurfs, die der Bau braucht – klonbar für den Worker (exportDesign trägt auch Funktionen); Ringe am runden Throat: ringsOnRounding. */
export const brepInput = d => ringsOnRounding({
  s: d.s, rt: d.rt, wall: d.wall ?? 0, flange: d.flange ?? null, wallRibs: d.wallRibs ?? null, mouthFlange: d.mouthFlange ?? null,
  // Radialhorn: Seitenprofil (im Worker neu gebaut, radial.js: sideProfile) und was es noch nicht kann
  hMouth: d.hMouth, curve: d.curve, hypexT: d.hypexT, fillet: d.fillet ?? null, vanes: d.vanes ?? null, edgeR: d.edgeR ?? 0, morph: d.morph ?? null,
  bossExits: hasRounding(d.morph) ? bossExits(d) : null,   // runder Throat: die Ausrundung der Kehle weicht Zylindern aus (kehle.js)
});

/**
 * Körper bauen und als STEP schreiben (Instanz von kit). Mit Wandrippen dazu Schale ohne Flansch und Körper ohne Rippen als STEP-Text für
 * die Prüfung in frischen Instanzen (checkStep).
 * @param b  fertiger Körper (buildBody), wenn er schon gebaut ist (Tests)
 * @returns {{ step, r, parts: { plain?, shell?, ribParts, holes? }, ribs?, log }}  r: kit.report des Körpers in CAD-Koordinaten
 */
export function buildStep(kit, d, fileName, b = buildBody(kit, d)) {
  step("Bau: Bericht und STEP schreiben");
  const cad = kit.toCad(b.body), r = kit.report(cad);
  if (!r.valid || r.solids !== 1) throw new Error(`Körper ${r.valid ? "gültig" : "ungültig"}, ${r.solids} Körper`);
  const text = shape => shape && kit.stepText(kit.toCad(shape), "teil.step");
  return { step: kit.stepText(cad, fileName), r: { valid: r.valid, solids: r.solids, volume: r.volume, volumeError: r.volumeError, stepRound: r.stepRound, rimSlack: r.rimSlack, faces: r.faces },
    parts: { plain: text(b.plain), shell: text(b.shell), ribParts: (b.ribParts ?? []).map(text), holes: b.holes }, ribs: b.ribs, log: b.log };
}

/**
 * Prüfung am zurückgelesenen STEP (in einer anderen Instanz als der Bau: der wasm-Speicher einer Instanz wächst nur, Bau und Prüfung der
 * gekippten Wandrippen brauchen zusammen über 4 GB, gemessen 2026-12-14): gültig, ein Körper, Volumen wie gebaut bis auf die
 * Fehlerschätzungen, Formelprüfung (formCheck) am zurückgelesenen Körper – geprüft wird die Datei, die der Nutzer bekommt.
 * Je Abschnitt (checkParts) eine frische Instanz: jeder Schnitt der Strahlen mit dem Horn hält einige hundert MB fest, auch wenn alles freigegeben ist;
 * am Stück endete die Prüfung bei dicker Wand mit gekippten Rippen bei 4,28 GB, der Grenze einer Instanz (gemessen 2026-12-31).
 * @param openKit  () => Promise<kit>, je Aufruf eine neue Instanz
 * @param built  Ergebnis von buildStep
 * @returns {{ r, over }}  formCheck
 */
export async function checkStep(openKit, d, built, dense = false) {
  const all = { r: {}, over: [] };
  for (const part of checkParts(d)) {
    const fc = checkPart(await openKit(), d, built, dense, part);
    Object.assign(all.r, fc.r);
    all.over.push(...fc.over);
    if (dense && all.over.length) break;
  }
  return all;
}

function checkPart(kit, d, built, dense, part) {
  step("Prüfung: STEP zurücklesen");
  const back = kit.readStep(built.step), rb = kit.report(back);
  if (!rb.valid || rb.solids !== 1 || !kit.sameVolume(built.r, rb))
    throw new Error(`STEP zurückgelesen: ${rb.valid ? "gültig" : "ungültig"}, ${rb.solids} Körper, Volumen ${rb.volume.toFixed(1)} statt ${built.r.volume.toFixed(1)} mm³`);
  const read = text => text && kit.fromCad(kit.readStep(text));
  const b = { body: kit.fromCad(back), plain: read(built.parts.plain), shell: read(built.parts.shell), ribParts: built.parts.ribParts.map(read), holes: built.parts.holes, ribs: built.ribs };
  const fc = formCheck(kit, d, b, dense, part);
  if (part !== "schale" || (dense && fc.over.length)) return fc;
  return { ...fc, r: { ...fc.r, splitter: kit.slivers(b.body) } };
}

/**
 * @param openOC      () => Promise<OpenCascade-Instanz> (replicad-opencascadejs); mit Wandrippen viermal aufgerufen (Bau, Abschnitte der Prüfung)
 * @param d           brepInput(exportDesign(…))
 * @param fileName    Dateiname für den STEP-Kopf
 * @param onProgress  optional ({ phase: "brep" | "check" })
 * @returns {Promise<{ step: string, volume: number, faces: object }>}
 */
export async function brepStep(openOC, d, fileName, onProgress = () => {}) {
  const why = brepUncovered(d);
  if (why.length) throw new Error(`nicht aus den Formeln: ${why.join(", ")}`);
  if (d.wallRibs) {
    onProgress({ phase: "brep", done: 0, total: 0 });
    const built = buildStep(createKit(await openOC()), d, fileName);
    onProgress({ phase: "check", done: 0, total: 0 });
    const fc = await checkStep(async () => createKit(await openOC()), d, built);
    if (fc.over.length) throw new Error(`Formelprüfung: ${fc.over.join(", ")}`);
    return { step: built.step, volume: built.r.volume, faces: built.r.faces };
  }
  const kit = createKit(await openOC());
  onProgress({ phase: "brep", done: 0, total: 0 });
  const b = buildBody(kit, d);
  onProgress({ phase: "check", done: 0, total: 0 });
  // gegen die Formel (dünn): ein still verlorenes Stück bleibt sonst gültig und ein Körper
  const fc = formCheck(kit, d, b);
  if (fc.over.length) throw new Error(`Formelprüfung: ${fc.over.join(", ")}`);
  const cad = kit.toCad(b.body), r = kit.report(cad);
  if (!r.valid || r.solids !== 1) throw new Error(`Körper ${r.valid ? "gültig" : "ungültig"}, ${r.solids} Körper`);
  const step = kit.stepText(cad, fileName);
  const back = kit.report(kit.readStep(step));
  // zurückgelesen dasselbe Volumen bis auf die Fehlerschätzungen beider Rechnungen (kern.js, sameVolume)
  if (!back.valid || back.solids !== 1 || !kit.sameVolume(r, back))
    throw new Error(`STEP zurückgelesen: ${back.valid ? "gültig" : "ungültig"}, ${back.solids} Körper, Volumen ${back.volume.toFixed(1)} statt ${r.volume.toFixed(1)} mm³`);
  return { step, volume: r.volume, faces: r.faces };
}

/** Netz des STL aus dem Formelkörper: Abstand der Dreiecke zur Fläche (mm; das Netz-STL hat ≈ 0,016 mm, EXPORT_RES) und Winkel (rad). */
export const STL_LIN = 0.01, STL_ANG = 0.1;

/**
 * STL aus den Formeln: den geprüften STEP (brepStep) in einer frischen Instanz einlesen und vernetzen (meshTriangles) – das STL ist genau
 * der Körper der STEP-Datei. Geprüft: dicht und richtig herum (meshDefects), Volumen wie der Körper bis auf die Sehnen (|ΔV| ≤ Fläche ·
 * STL_LIN, jedes Dreieck liegt höchstens STL_LIN von der Fläche).
 * @returns {Promise<{ triangles: Float64Array, volume: number }>} Dreiecke flach (je 9 Zahlen, App-Koordinaten [x, h, z]), Volumen des Körpers
 */
export async function brepStl(openOC, d, onProgress = () => {}) {
  const { step } = await brepStep(openOC, d, "stl.step", onProgress);
  onProgress({ phase: "mesh", done: 0, total: 0 });
  const kit = createKit(await openOC()), body = kit.readStep(step), r = kit.report(body);
  const { triangles } = kit.meshTriangles(body, STL_LIN, STL_ANG);
  const app = triangles.map(t => t.map(([X, Y, Z]) => [-X, Z, Y]));   // CAD → App ([x, h, z]; toCad rückwärts)
  const defects = meshDefects([{ name: "stl", triangles: app, oriented: true }]);
  if (defects.length) throw new Error(`STL-Netz: ${JSON.stringify(defects)}`);
  const vol = meshVolume(app), bound = kit.areaOf(body) * STL_LIN;
  if (!(Math.abs(vol - r.volume) <= bound)) throw new Error(`STL-Netz: Volumen ${vol.toFixed(1)} statt ${r.volume.toFixed(1)} mm³ (Grenze ±${bound.toFixed(1)})`);
  const flat = new Float64Array(app.length * 9);
  app.forEach((t, i) => t.forEach((p, k) => flat.set(p, 9 * i + 3 * k)));
  return { triangles: flat, volume: r.volume };
}
