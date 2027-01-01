# Tests

Was welche Datei prüft, steht in ihrer ersten Zeile: `npm run struktur -- --tests`, mit einem Teil des Pfads nur die passenden (`npm run struktur -- wandrippen --tests`). Einzelheiten, Grenzen und Gründe stehen als Kommentar bei den Tests, Verlauf und Messungen in `docs/entscheidungen.md`.

**Stufen:**
- „schnell“ (`npm test`) ohne OpenCascade; `test-ohne-occ.js` bricht ab, wenn doch eine Datei es startet. „occ“ (`npm run test:occ`): die Dateien aus `OCC_TESTS` in `vite.config.js`.
- Neue Geometrie zuerst an der Formel prüfen (`*-form.test.js`, Sekunden), dann am gebauten Körper (Minuten je Fall).
- Schwere OCC-Dateien sind nach Fallgruppen geteilt (gemeinsame Teile in `*-helfer.js`, Fälle per Name über `itCases`): Vitest verteilt Dateien auf Worker, die Fälle einer Datei laufen nacheinander. Der längste Fall bestimmt die Dauer; neue schwere Fälle in eine eigene Datei. Jeder Fall aus `CASES` gehört in genau eine (`rippen-zuordnung.test.js`).
- Die CI teilt die Stufe „occ“ auf zehn Rechner auf (`ci.yml`, `--shard`): am Stück käme sie über die 6 Stunden, die ein Job laufen darf.
- Je schwerem Fall eine frische OpenCascade-Instanz: der Wasm-Speicher wächst trotz Freigabe, bis „memory access out of bounds“ kommt.

**Konventionen:**
- Netzprüfung nur aus `test-helpers.js` (reicht `mesh-check.js` durch, das auch der Export nimmt; `edgeCheck` → `{ open, flipped }`, `signedVolume`), keine Kopien in den Dateien.
- Keine Zeitmessung als Assertion. Einzel-Timeouts nur über 60 s; das globale `testTimeout` steht in `vite.config.js`. Schwere Netz-Tests je Fall ein `it`.
- Schnell bleiben: Punktnummern statt Zeichenketten je Kante, Raster statt aller Dreiecke, ein Bau je Fall statt je Test.
- Festgehaltene Grenzwerte (z. B. in `horn-mesh.outer.test.js`) sind Regressionsgrenzen, keine Anforderung – im Kommentar so benannt.
- Mutationsprobe: einen Fehler in den Quelltext einbauen (Wert ignorieren, Abhängigkeit streichen, Konstante ändern) und nachsehen, ob ein Test fehlschlägt. So fiel auf, dass ignoriertes `ribsOn`/`roundOn` unbemerkt blieb (jetzt in `geometry.test.js`). Bei den Körpern aus Formeln gehört sie zum Test: der fertige Körper wird gegen ein absichtlich falsches Sollmaß geprüft (`PROBES` in `wandrippen-helfer.js`).

**Festgehaltene Ergebnisse** (`properties.test.js`, `export/fuse-properties*.test.js`): zufällige Entwürfe mit festem Startwert, ihre Verstöße stehen wortgleich im Snapshot. Jede Änderung lässt den Test fehlschlagen. Nach einer gewollten Änderung mit `-u` neu schreiben und den Unterschied prüfen. Bekannte Verstöße stehen verkleinert in `KNOWN` (`test-designs.js`); schlägt einer fehl, ist der Fehler behoben. Suche nach weiteren: `FC_RUNS=500` bzw. `FC_SEED=<Zahl>`.

**Fehlersuche in der Stufe „occ“:** Fehler stehen sofort im Protokoll (`ROT …`, `brep/fortschritt-setup.js`), nicht erst am Ende. Mit `RH_FORTSCHRITT=<Datei>` schreibt jeder Test Beginn, Etappen und Ende mit Zeit: so fällt ein hängender auf (die Zeitgrenze von Vitest greift nicht, solange OpenCascade rechnet). `formCheck` hört dicht (`dense`) nach dem ersten Abschnitt mit einer Überschreitung auf.
