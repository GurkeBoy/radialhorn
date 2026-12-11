/**
 * STEP aus den Formeln für einen Entwurf (exportDesign), mit Sicherung: OpenCascade ist Parameter (Worker im Browser, direkt in Node).
 *
 * Sicherung bei jedem Export: der Körper muss gültig und genau einer sein, der geschriebene STEP-Text (ohne Kegel auf dem zweiten Ast,
 * stepConeCheck) zurückgelesen ebenfalls, mit demselben Volumen. Gegen ein aus der Formel gerechnetes Volumen wird nicht geprüft:
 * BRepGProp rechnet gedrehte B-Spline-Flächen je nach Genauigkeitsvorgabe auf ≈ 2·10⁻⁵ relativ verschieden (gemessen 2026-12-11, siehe
 * pruefung.js), mehr als die Baugenauigkeit – die Formelprüfung mit Strahlen läuft in den Tests (rund.test.js). Scheitert etwas, wirft
 * brepStep; der Aufrufer nimmt dann den Weg über das Netz.
 */
import { createKit } from "./kern.js";
import { buildRound, roundUncovered } from "./rund.js";

/** Was am Entwurf nicht aus den Formeln gebaut wird (Schlüssel export.brepWhy.*); leer: der Entwurf wird aus den Formeln gebaut. */
export const brepUncovered = d => roundUncovered(d);

/** Die Teile des Entwurfs, die der Bau braucht – klonbar für den Worker (exportDesign trägt auch Funktionen). */
export const brepInput = d => ({ s: d.s, rt: d.rt, wall: d.wall ?? 0, flange: d.flange ?? null, wallRibs: d.wallRibs ?? null, mouthFlange: d.mouthFlange ?? null });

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
  const cad = kit.toCad(buildRound(kit, d).body);
  onProgress({ phase: "check", done: 0, total: 0 });
  const r = kit.report(cad);
  if (!r.valid || r.solids !== 1) throw new Error(`Körper ${r.valid ? "gültig" : "ungültig"}, ${r.solids} Körper`);
  const step = kit.stepText(cad, fileName);
  const back = kit.report(kit.readStep(step));
  // zurückgelesen dieselbe Rechnung wie vorher: der Rest kommt nur aus den geschriebenen Zahlen (rund.test.js: unter 5·10⁻¹⁰ relativ)
  if (!back.valid || back.solids !== 1 || Math.abs(back.volume / r.volume - 1) > 1e-9)
    throw new Error(`STEP zurückgelesen: ${back.valid ? "gültig" : "ungültig"}, ${back.solids} Körper, Volumen ${back.volume.toFixed(1)} statt ${r.volume.toFixed(1)} mm³`);
  return { step, volume: r.volume, faces: r.faces };
}
