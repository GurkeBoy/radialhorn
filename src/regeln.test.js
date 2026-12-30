/**
 * Regeln des Projekts, die ein Test prüfen kann, statt als Text befolgt werden zu müssen: Verweise der Doku, Texte der Oberfläche, Stufen der Tests, Lizenz und
 * Versionen. Was am einzelnen Ausdruck erkennbar ist (Farben, Regler, Zeitmessung …), prüft ESLint (eslint.config.js).
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { fileURLToPath } from "node:url";
import { LANGUAGES } from "./i18n.js";
import { OCC_TESTS } from "../vite.config.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url)), read = f => readFileSync(join(ROOT, f), "utf8");
/** Dateien unter dir ohne Abhängigkeiten, Bauergebnisse und Ordner, die nur auf einem Rechner liegen (nicht im Repository). */
const LOCAL = ["validation/prototyp/out", "validation/tower", "validation/step-diagnose"];
const walk = dir => !existsSync(join(ROOT, dir)) ? [] : readdirSync(join(ROOT, dir)).flatMap(n => {
  const f = join(dir, n).replaceAll("\\", "/");
  if (["node_modules", "target", "gen", "__pycache__"].includes(n) || LOCAL.includes(f)) return [];
  return statSync(join(ROOT, f)).isDirectory() ? walk(f) : [f];
});
const top = ["package.json", "vite.config.js", "eslint.config.js", "index.html", "CLAUDE.md", "README.md", "README.de.md", "LICENSE"];
const files = [...top, ...["src", "src-tauri", "validation", "docs", ".github"].flatMap(walk)];
const sources = files.filter(f => /^src\/.*\.jsx?$/.test(f)), modules = sources.filter(f => !/\.test\./.test(f));

describe("Doku für Agents", () => {
  const code = files.filter(f => /\.(jsx?|mjs|rs|toml|yml|css|html|py)$/.test(f) || /^(package|src-tauri\/[\w.-]+)\.json$/.test(f)).filter(f => f !== "src/regeln.test.js").map(read).join("\n");
  const words = new Set(code.match(/[A-Za-z_$][\w$]*/g)), names = files.map(f => "/" + f);
  // Dinge außerhalb des Repos: vom Programm oder von GitHub erzeugt, fremde Programme, lokale Skripte (validation/prototyp/out), Beispiele
  const OUTSIDE = /(^|\/)(einstellungen(-dev)?\.json|latest\.json|tauri\.beta\.conf\.json|Skript\.py|Projekt\.json|\*\.radialhorn\.json)$|prototyp\/out\/|^(freecad|freecadcmd|FreeCADCmd|LICENSE|node_modules)$/;
  const docs = ["CLAUDE.md", ...files.filter(f => /^docs\/architektur\/.*\.md$/.test(f)), "validation/README.md", "validation/wellenfront/etappen/README.md"];
  for (const doc of docs) it(`${doc}: genannte Dateien und Namen gibt es`, () => {
    const missing = [];
    read(doc).split("\n").forEach((line, i) => { for (const [, t] of line.matchAll(/`([^`]+)`/g)) {
      const paths = t.match(/[\w*./-]+\.(jsx?|mjs|md|json|py|csv|yml|rs)\b(?!\.)/g) ?? [];
      for (const p of paths.map(p => p.replace(/^(\.\.?\/)+/, ""))) if (!OUTSIDE.test(p) && !(p.includes("*") ? names.some(n => matchesGlob(n, "/**/" + p)) : names.some(n => n.endsWith(p)))) missing.push(`${i + 1}: ${p}`);
      const name = paths.length ? null : t.match(/^([A-Za-z$][\w$]*)(\(.*\))?$/)?.[1];
      if (name && !OUTSIDE.test(name) && !words.has(name)) missing.push(`${i + 1}: ${name}`);
      // Konstanten mit Wert: NAME = 0,01
      const c = t.match(/^([A-Z][A-Z_0-9]+) = (\d+(?:[.,]\d+)?)$/), def = c && code.match(new RegExp(`const ${c[1]} = ([\\d.e-]+)\\s*[;,]`));
      if (def && Number(c[2].replace(",", ".")) !== Number(def[1])) missing.push(`${i + 1}: ${t}, im Code ${def[1]}`);
    } });
    expect(missing).toEqual([]);
  });
  it("jeder genannte npm-Befehl steht in package.json", () => {
    const scripts = JSON.parse(read("package.json")).scripts, used = docs.flatMap(d => [...read(d).matchAll(/npm run ([\w:]+)/g)].map(m => m[1]));
    expect([...new Set(used)].filter(s => !scripts[s])).toEqual([]);
  });
  it("jedes Modul und jede Testdatei sagt in der ersten Zeile, wofür sie da ist (npm run struktur)", () => {
    expect(files.filter(f => /^src\/.*\.jsx?$|^validation\/.*\.test\.js$/.test(f)).filter(f => !/^(\/\*\*?|\/\/)/.test(read(f)))).toEqual([]);
  });
});

describe("Texte der Oberfläche", () => {
  const dict = LANGUAGES.de.dict, text = modules.filter(f => !f.startsWith("src/locales/")).map(read).join("\n");
  it("jeder feste Schlüssel in t(…) steht im Wörterbuch", () => {
    const used = [...text.matchAll(/\b(?:t|tr)\(\s*"([\w.]+)"\s*[,)]/g)].map(m => m[1]);
    expect(used.length).toBeGreaterThan(200);
    expect([...new Set(used)].filter(k => !(k in dict))).toEqual([]);
  });
  // Hinweise zu Wandstärke und Volumen: seit dem neuen Design (c63d97a) nicht mehr angezeigt. Ob sie zurückkommen, ist offen; wieder eingebaut hier streichen
  const DROPPED = ["wall.wallOff", "wall.noteSteep", "wall.noteRound", "wall.note", "volume.hint"];
  it("kein Text im Wörterbuch ohne Verwendung", () => {
    const strings = new Set([...text.matchAll(/["'`]([\w.]+)["'`]/g)].map(m => m[1]));
    // zusammengesetzte Schlüssel: "export.progress." + phase oder als Vorlage
    const prefixes = [...new Set([...text.matchAll(/["'`](\w+\.[\w.]*)["'`]\s*\+/g), ...text.matchAll(/`(\w+\.[\w.]*)\$\{/g)].map(m => m[1]))];
    expect(Object.keys(dict).filter(k => !strings.has(k) && !prefixes.some(p => k.startsWith(p)))).toEqual(DROPPED);
  });
});

describe("Stufen der Tests", () => {
  // dass OpenCascade nur dort startet, erzwingt test-ohne-occ.js
  it("jeder Eintrag in OCC_TESTS trifft eine Datei", () => { expect(OCC_TESTS.filter(g => !sources.some(f => matchesGlob(f, g)))).toEqual([]); });
});

describe("Desktop-App und Lizenz", () => {
  const pkg = JSON.parse(read("package.json")), cargo = read("src-tauri/Cargo.toml"), minor = v => v.match(/(\d+)\.(\d+)/).slice(1, 3).map(Number);
  it("@tauri-apps/api und cli mit gleicher Minor-Version", () => {
    const all = { ...pkg.dependencies, ...pkg.devDependencies };
    expect(minor(all["@tauri-apps/api"])).toEqual(minor(all["@tauri-apps/cli"]));
  });
  it("MIT in LICENSE, package.json und Cargo.toml", () => {
    expect(read("LICENSE")).toMatch(/^MIT License/);
    expect(pkg.license).toBe("MIT");
    expect(cargo).toMatch(/^license\s*=\s*"MIT"/m);
  });
});

