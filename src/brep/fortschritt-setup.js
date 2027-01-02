/**
 * Testvorbereitung der Stufe "occ": mit RH_FORTSCHRITT=<Datei> hängt jede Etappe (brep/fortschritt.js) eine Zeile an die Datei an –
 * { t, test, text, rss, pid, limit } als JSON, test = Datei > Testname, limit = Zeitgrenze des Tests [ms] (damit beendet
 * ein Wächter außerhalb von Vitest hängende Tests). Ohne die Variable ohne Wirkung.
 * Außerdem: Fehler eines Tests sofort ausgeben, nicht erst am Ende des Laufs.
 */
import { appendFileSync } from "node:fs";
import { afterEach, beforeEach, expect } from "vitest";

beforeEach(({ onTestFailed }) => onTestFailed(({ task }) => {
  for (const e of task.result?.errors ?? []) console.error(`ROT ${task.name}: ${e.message}\n${(e.stack ?? "").split("\n").filter(l => l.includes("src")).slice(0, 4).join("\n")}`);
}));

const file = process.env.RH_FORTSCHRITT;
if (file) {
  let limit = null;
  globalThis.__radialhornFortschritt = text => {
    const s = expect.getState(), test = `${(s.testPath ?? "").split(/[\\/]/).pop()} > ${s.currentTestName ?? "?"}`;
    appendFileSync(file, JSON.stringify({ t: Date.now(), test, text, rss: Math.round(process.memoryUsage().rss / 1e6), pid: process.pid, limit }) + "\n");
  };
  // Beginn und Ende: wer eine Weile nichts meldet, hängt oder ist fertig
  beforeEach(({ task }) => { limit = task.timeout; globalThis.__radialhornFortschritt("Beginn"); });
  afterEach(() => globalThis.__radialhornFortschritt("Ende"));
}
