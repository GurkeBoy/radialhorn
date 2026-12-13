/**
 * STEP aus den Formeln für einen Entwurf (exportDesign), mit Sicherung: OpenCascade ist Parameter (Worker im Browser, direkt in Node).
 *
 * Sicherung bei jedem Export: der Körper muss gültig und genau einer sein, der geschriebene STEP-Text (ohne Kegel auf dem zweiten Ast,
 * stepConeCheck) zurückgelesen ebenfalls, mit demselben Volumen. Gegen ein aus der Formel gerechnetes Volumen wird nicht geprüft:
 * BRepGProp rechnet gedrehte B-Spline-Flächen je nach Genauigkeitsvorgabe auf ≈ 2·10⁻⁵ relativ verschieden (gemessen 2026-12-11, siehe
 * pruefung.js), mehr als die Baugenauigkeit – die Formelprüfung mit Strahlen läuft in den Tests (rund.test.js, quer.test.js). Scheitert etwas, wirft
 * brepStep; der Aufrufer nimmt dann den Weg über das Netz.
 */
import { createKit } from "./kern.js";
import { buildRound } from "./rund.js";
import { buildRadial } from "./radial.js";
import { buildRadialEdges, kehleOf } from "./kanten.js";
import { rimDelta } from "../rim.js";
import { hasClothoid } from "../horn-math.js";
import { withThroatFlange } from "./flansch.js";
import { ribPlan, withFlangeRibs } from "./stuetzrippen.js";
import { formCheck } from "./pruefung.js";
import { createSurfaces } from "./flaeche.js";
import { buildHull, buildHullAir } from "./huelle.js";
import { ovalSection, boxSection } from "./quer.js";

/**
 * Was am Entwurf nicht aus den Formeln gebaut wird (Schlüssel export.brepWhy.*); leer: der Entwurf wird aus den Formeln gebaut. Bauformen:
 * rund, oval, rechteckig, Radialhorn (nicht Radial-Ellipse), mit Throat-Flansch und seinen Stützrippen, beim Radialhorn mit Lamellen. Die
 * Netze (bodies.js) nehmen außerdem Stützrippen mit gerundeten Kanten, Wand- und Mantelrippen, beim Radialhorn auch Morph und gerundete
 * Kanten in den Fällen, die edgesCovered nicht abdeckt – die fehlen hier noch.
 */
export function brepUncovered(d) {
  const why = [];
  if (!d.s || d.s.ellipse) why.push("form");
  if (d.flange?.ribs?.edges) why.push("flangeRibs");   // Stützrippen mit gerundeten Kanten (Kopf, Kehlen) nur über das Netz
  if (d.wallRibs) why.push("ribs");
  if (d.edgeR > 0 && !edgesCovered(d)) why.push("edges");
  // morph trägt den Übergang rund → eckig am Throat und die gerundeten Mundecken (horn-math.js: throatMorph, mouthRounding)
  if (d.morph?.mouth) why.push("mouthRound");
  if (d.morph?.r > 0) why.push("morph");   // throatMorph: r = rt; nur Mundecken: r = 0
  return why;
}

/**
 * Gerundete Längskanten aus den Formeln (kanten.js): Radialhorn mit Rechteckquerschnitt und Wand, senkrechte Stirn, ohne Übergangsbogen
 * (Klothoide/Kreisbogen zwischen Traktrix und Gerade), Kehle am Aufweitungsbeginn ausrundbar (edge-limit.js). Was kanten.js darüber hinaus
 * nicht baut (z. B. dicke Wände: Deckel hinter dem Fokus nicht flach), wirft dort; der Export nimmt dann das Netz.
 */
function edgesCovered(d) {
  const s = d.s;
  if (s.round || s.oval || s.ellipse || !(d.wall > 0)) return false;
  if (hasClothoid(s) || Math.abs(rimDelta(s.rim, s.alpha2) - s.alpha2) > 1e-12) return false;
  try { kehleOf(d); return true; } catch { return false; }
}

/**
 * Körper des Entwurfs aus den Formeln, App-Koordinaten (x Breite, h Höhe, z Achse). Rund: Meridian gedreht (rund.js); oval und rechteckig:
 * Querschnitt (quer.js) zur Hülle bzw. zum Luftvolumen (huelle.js); Radialhorn: Draufsicht ∩ Höhenkörper (radial.js).
 * @returns {{ body, log, w?, F?, sec?, plain?, shell?, ribs? }}  w, F, sec, plain, shell, ribs für die Formelprüfung (pruefung.js)
 */
export function buildBody(kit, d) {
  let b;
  if (d.s.round) b = buildRound(kit, d);
  else if (!d.s.oval) b = d.edgeR > 0 ? buildRadialEdges(kit, d) : buildRadial(kit, d);
  else {
    const F = createSurfaces(kit), sec = (d.s.box ? boxSection : ovalSection)(F, d);
    // Luft oval/rechteckig beginnt bei z = 0: Rückseite der Platte und Throat-Deckel liegen in einer Ebene
    b = { ...(d.wall > 0 ? buildHull(kit, F, sec, d) : buildHullAir(kit, F, sec)), F, sec, air: () => buildHullAir(kit, F, sec).body };
  }
  // Throat-Flansch nur an der Schale (geometry.js: flange nur mit Wand); Stützrippen danach (stuetzrippen.js) – plain: Körper ohne Rippen
  // für die Formelprüfung der Schale und des Flanschs, shell: Schale ohne Flansch (Wandlage), ribs: Lage der Rippen
  if (d.flange && d.wall > 0) {
    const shell = b.body, air = b.air();
    b.body = withThroatFlange(kit, shell, air, d.flange);
    if (d.flange.ribs) {
      b.shell = shell;
      b.ribs = ribPlan(kit, shell, d.flange, d.wall);
      b.plain = b.body;
      b.body = withFlangeRibs(kit, b.body, air, b.ribs);
    }
  }
  return b;
}

/** Die Teile des Entwurfs, die der Bau braucht – klonbar für den Worker (exportDesign trägt auch Funktionen). */
export const brepInput = d => ({
  s: d.s, rt: d.rt, wall: d.wall ?? 0, flange: d.flange ?? null, wallRibs: d.wallRibs ?? null, mouthFlange: d.mouthFlange ?? null,
  // Radialhorn: Seitenprofil (im Worker neu gebaut, radial.js: sideProfile) und was es noch nicht kann
  hMouth: d.hMouth, curve: d.curve, hypexT: d.hypexT, fillet: d.fillet ?? null, vanes: d.vanes ?? null, edgeR: d.edgeR ?? 0, morph: d.morph ?? null,
});

/**
 * @param oc          OpenCascade-Instanz (replicad-opencascadejs)
 * @param d           brepInput(exportDesign(…))
 * @param fileName    Dateiname für den STEP-Kopf
 * @param onProgress  optional ({ phase: "brep" | "check" })
 * @returns {{ step: string, volume: number, faces: object }}
 */
export function brepStep(oc, d, fileName, onProgress = () => {}) {
  const why = brepUncovered(d);
  if (why.length) throw new Error(`nicht aus den Formeln: ${why.join(", ")}`);
  const kit = createKit(oc);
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
  // zurückgelesen dasselbe Volumen bis auf die Fehlerschätzungen beider Rechnungen (OpenCascade, je ≈ 2·10⁻⁸ relativ)
  if (!back.valid || back.solids !== 1 || !kit.sameVolume(r, back))
    throw new Error(`STEP zurückgelesen: ${back.valid ? "gültig" : "ungültig"}, ${back.solids} Körper, Volumen ${back.volume.toFixed(1)} statt ${r.volume.toFixed(1)} mm³`);
  return { step, volume: r.volume, faces: r.faces };
}
