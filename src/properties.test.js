/**
 * Eigenschaftstests (fast-check): zufällige Entwürfe über alle Bauformen und Ausstattungen (test-designs.js)
 * gehen denselben Weg wie in der App (Engine → exportDesign → Netz, Volumen, STEP) und müssen Grundregeln
 * erfüllen (violations).
 *
 * Standardlauf (npm test): fester Startwert, also immer dieselben RUNS Entwürfe. Ihre Verstöße sind wortgleich
 * festgehalten (__snapshots__/properties.test.js.snap); der Test schlägt bei jeder Änderung fehl – neuer
 * Verstoß, anderer Text oder behobener. Nach einer gewollten Änderung (Fehler behoben, Erzeuger geändert)
 * den Stand bewusst neu schreiben: npx vitest run src/properties.test.js -u, und den Unterschied prüfen.
 *
 * Suche von Hand: FC_RUNS=500 und/oder FC_SEED=<Zahl> prüft andere bzw. mehr Entwürfe ohne festgehaltenen
 * Stand; der erste Verstoß wird auf einen kleinsten Entwurf verkleinert und ausgegeben.
 *
 * Bekannte Verstöße (KNOWN in test-designs.js, gefunden 2026-12-10): verkleinerte Beispiele mit Beschreibung,
 * je ein fester Test. Er schlägt fehl, sobald der Fehler behoben ist – dann den Eintrag entfernen.
 */
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { arbitraryDesign, DESIGN_KEYS, violations, KNOWN } from "./test-designs.js";
import { createGeometryEngine } from "./geometry.js";
import { DESIGN_DEFAULTS } from "./project.js";

const SEARCH = Boolean(process.env.FC_RUNS || process.env.FC_SEED);
const RUNS = Number(process.env.FC_RUNS ?? 30);
const SEED = Number(process.env.FC_SEED ?? 20261210);

/** Werte samt typisierter Felder vergleichbar machen. */
const json = v => JSON.stringify(v, (_, x) => ArrayBuffer.isView(x) ? Array.from(x) : x);

describe("Bekannte Verstöße: verkleinerte Beispiele (schlägt einer fehl, ist er behoben – Eintrag aus KNOWN nehmen)", () => {
  it.each(KNOWN.map(k => [k.id, k]))("%s", (_, k) => {
    const found = violations({ ...DESIGN_DEFAULTS, ...k.example });
    expect(found.length, `${k.what}: tritt nicht mehr auf`).toBeGreaterThan(0);
    expect(found.filter(x => !k.match.some(m => m.test(x))), "anderer Verstoß als beschrieben").toEqual([]);
  }, 120000);
});

describe("Eigenschaften zufälliger Entwürfe", () => {
  it.skipIf(SEARCH)(`Grundregeln: Verstöße der ${RUNS} festen Entwürfe wie festgehalten`, () => {
    const designs = fc.sample(arbitraryDesign, { numRuns: RUNS, seed: SEED });
    const found = {};
    designs.forEach((p, i) => { const x = violations(p); if (x.length) found[`#${i} ${p.hornShape}`] = x; });
    expect(found).toMatchSnapshot();
  }, 600000);

  it.runIf(SEARCH)(`Grundregeln, Suche: ${RUNS} Entwürfe ab Startwert ${SEED} ohne Verstoß`, () => {
    fc.assert(fc.property(arbitraryDesign, p => {
      const found = violations(p);
      if (found.length) throw new Error(found.join("; "));
    }), { numRuns: RUNS, seed: SEED });
  }, 3600000);

  it(`Zwischenspeicher: schrittweise gerechnet = frisch gerechnet (${RUNS} Paare)`, () => {
    const pair = fc.tuple(arbitraryDesign, arbitraryDesign, fc.subarray(DESIGN_KEYS, { minLength: 1, maxLength: 3 }));
    fc.assert(fc.property(pair, ([a, other, keys]) => {
      const b = { ...a, ...Object.fromEntries(keys.map(k => [k, other[k]])) };
      const engine = createGeometryEngine();
      engine(a);
      const step = engine(b).values, fresh = createGeometryEngine()(b).values;
      const stale = Object.keys(fresh).filter(k => json(step[k]) !== json(fresh[k]));
      expect(stale, `geändert: ${keys.join(", ")}`).toEqual([]);
    }), { numRuns: RUNS, seed: SEED });
  }, 600000);
});
