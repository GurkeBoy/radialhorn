/**
 * Körper für STL und STEP: zuerst aus den Formeln (brep/, im Worker, dort geprüft), sonst baut der Aufrufer ihn aus dem Netz.
 * Woher der Körper kommt, steht in source, immer genau eine Art:
 * - { kind: "formulas" }        aus den Formeln, data ist das Ergebnis von run
 * - { kind: "mesh" }            Netz, die Bauform gibt es nicht aus den Formeln
 * - { kind: "uncovered", why }  Netz, die Bauform wäre abgedeckt, dieser Entwurf nicht (Gründe aus brepUncovered)
 * - { kind: "failed", msg }     Netz, der Bau aus den Formeln ist gescheitert
 */
import { brepInput, brepUncovered } from "../brep/export.js";

/** @param run  (Eingabe für den Worker) ⇒ Promise; wirft, wenn der Bau scheitert */
export async function fromFormulas(design, run) {
  const input = brepInput(design), why = brepUncovered(input);
  if (why.includes("form")) return { source: { kind: "mesh" } };
  if (why.length) return { source: { kind: "uncovered", why } };
  try {
    return { source: { kind: "formulas" }, data: await run(input) };
  } catch (err) {
    return { source: { kind: "failed", msg: err?.message ?? String(err) } };
  }
}
