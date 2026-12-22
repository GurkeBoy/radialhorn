/**
 * Testvorbereitung der Stufe "occ": mit RH_FORTSCHRITT=<Datei> hängt jede Etappe (brep/fortschritt.js) eine Zeile an die Datei an –
 * { t, test, text, rss } als JSON, test = Datei > Testname. Ohne die Variable ohne Wirkung.
 */
import { appendFileSync } from "node:fs";
import { expect } from "vitest";

const file = process.env.RH_FORTSCHRITT;
if (file) {
  globalThis.__radialhornFortschritt = text => {
    const s = expect.getState(), test = `${(s.testPath ?? "").split(/[\\/]/).pop()} > ${s.currentTestName ?? "?"}`;
    appendFileSync(file, JSON.stringify({ t: Date.now(), test, text, rss: Math.round(process.memoryUsage().rss / 1e6) }) + "\n");
  };
}
