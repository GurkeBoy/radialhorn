/**
 * Verzeichnis der Module aus ihren Kopfzeilen: npm run struktur [-- <Teil des Pfads>] [-- --tests]. Ersetzt eine von Hand gepflegte Liste, die veraltete;
 * dass jedes Modul eine Kopfzeile hat, prüft src/regeln.test.js.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";

const args = process.argv.slice(2), tests = args.includes("--tests"), part = args.find(a => !a.startsWith("--")) ?? "";
const walk = dir => readdirSync(dir).flatMap(n => { const f = `${dir}/${n}`; return n === "node_modules" || f === "validation/prototyp/out" ? [] : statSync(f).isDirectory() ? walk(f) : [f]; });
/** Erster Satz des Kopfkommentars. */
const head = f => {
  const s = readFileSync(f, "utf8"), block = s.match(/^\/\*\*?([\s\S]*?)\*\//), text = block ? block[1].replace(/^\s*\* ?/gm, " ") : (s.match(/^(\/\/.*\r?\n?)+/)?.[0] ?? "").replace(/^\/\/ ?/gm, " ");
  const one = text.replace(/\s+/g, " ").trim(), end = one.search(/\.(?= [A-ZÄÖÜ]|$)/);
  return (end < 0 ? one : one.slice(0, end)).slice(0, 180);
};
for (const f of ["src", "validation"].flatMap(walk)) if (/\.(jsx?|mjs|py)$/.test(f) && f.includes(part) && tests === /\.test\./.test(f)) console.log(`${f}  ${head(f)}`);
