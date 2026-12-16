// Netzprüfung: geschlossen und konsistent orientiert, je Körper. Die Tests nehmen sie über test-helpers.js, der STL- und der
// STEP-Export aus dem Netz prüfen damit, was sie schreiben (meshDefects), und melden Fehler statt sie still zu speichern.
import { triangulate } from "./horn-mesh.js";
import { meshVolume } from "./volume.js";

/** Rundung der Koordinaten, mit der Punkte als „gleich“ gelten (1e-6 mm). */
export const key = p => p.map(v => Math.round(v * 1e6)).join(",");

/**
 * Dreiecke je Körper: Rippen und Lamellen (rib) je Name, Zylinder je body, alles andere ist der Hauptkörper
 * ("main"). So zählt edgeCheck Berührstellen zwischen getrennten Körpern nicht als Fehler.
 */
export function bodiesOf(surfaces) {
  const bodies = new Map();
  for (const f of surfaces) {
    const name = f.rib ? f.name : f.body ?? "main";
    if (!bodies.has(name)) bodies.set(name, []);
    const list = bodies.get(name);
    for (const t of triangulate(f)) list.push(t);   // nicht push(...): eine Fläche kann mehr Dreiecke haben, als der Aufrufstapel Argumente fasst
  }
  return bodies;
}

/**
 * Gerichtete Kanten zählen: geschlossen und konsistent orientiert ⇔ jede Kante genau einmal je Richtung.
 * open: Kanten ohne Gegenkante (Loch im Netz); flipped: dieselbe gerichtete Kante mehrfach (zwei Flächen
 * mit gleichem Umlaufsinn über der Kante, falsch herum oder doppelt).
 */
export function edgeCheck(tris) {
  // Jeder Punkt bekommt eine Nummer (Punkte gleich bis auf key-Rundung: dieselbe); Kanten sind Zahlenpaare.
  // Zeichenketten je Kante waren der Flaschenhals (ein Schalennetz hat ≈ 80 000 Dreiecke); das Ergebnis
  // ist dasselbe. Punkt-Objekte, die mehrere Dreiecke teilen (Gitterpunkte), werden nur einmal verschlüsselt.
  const idOfKey = new Map(), idOfPoint = new WeakMap();
  const idOf = p => {
    let id = idOfPoint.get(p);
    if (id === undefined) {
      const k = key(p);
      id = idOfKey.get(k);
      if (id === undefined) { id = idOfKey.size; idOfKey.set(k, id); }
      idOfPoint.set(p, id);
    }
    return id;
  };
  const BASE = 2 ** 26;                                  // Punktnummern < 2²⁶ (≈ 67 Mio.)
  const directed = new Map();
  for (const t of tris) {
    const a = idOf(t[0]), b = idOf(t[1]), c = idOf(t[2]);
    for (const e of [a * BASE + b, b * BASE + c, c * BASE + a]) directed.set(e, (directed.get(e) || 0) + 1);
  }
  let open = 0, flipped = 0;
  for (const [e, n] of directed) {
    const a = Math.floor(e / BASE), b = e - a * BASE;
    if (!directed.has(b * BASE + a)) open++;
    if (n > 1) flipped++;
  }
  return { open, flipped };
}

/**
 * Fehler des Netzes je Körper (bodiesOf): Löcher (open), falsch herum liegende oder doppelte Flächen (flipped), nach innen gekehrt
 * (Volumen ≤ 0 bei sonst dichtem Netz). Leer: alles in Ordnung.
 * @returns {{ body: string, open: number, flipped: number, inverted: boolean }[]}
 */
export function meshDefects(surfaces) {
  const out = [];
  for (const [body, tris] of bodiesOf(surfaces)) {
    const { open, flipped } = edgeCheck(tris);
    const inverted = !open && !flipped && !(meshVolume(tris) > 0);
    if (open || flipped || inverted) out.push({ body, open, flipped, inverted });
  }
  return out;
}
