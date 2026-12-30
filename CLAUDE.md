# Radialhorn-Konfigurator

React + Vite + Tauri App zur Berechnung und Visualisierung von Radialhörnern mit Traktrix-Eingang. Lautsprecher-Horn-Design-Tool für den Eigenbau.

**Etappenrechnung** (abgeschlossen 2026-12-07): 3D-Referenz 20 Hz – 20 kHz gerechnet, Unsicherheitsband steht. Neu rechnen nur, wenn sich Geometrie oder Wandmodell ändern – vorher `validation/wellenfront/etappen/README.md` lesen.

## Befehle

| | |
|---|---|
| `npm run dev` | Web-Version, http://localhost:1420 |
| `npm run tauri dev` | Desktop-App (startet Vite selbst, Port 1420 muss frei sein) |
| `npm test` | Vitest, schnelle Stufe (ohne OpenCascade) |
| `npm run test:occ` | Vitest, Stufe mit OpenCascade (Vereinen: `step-fuse.test.js`, `fuse-properties.test.js`; STEP aus den Formeln: `brep/rund.test.js`, `brep/quer-*.test.js`, `brep/radial.test.js`, `brep/kanten.test.js`, `brep/vereinen.test.js`, `brep/flansch*.test.js`, `brep/lamellen.test.js` und `-varianten`, `brep/stuetzrippen*.test.js`, `brep/wandrippen-*.test.js`, `brep/stl.test.js`, `brep/morph*.test.js`, `brep/schale-genaeht*.test.js`, `brep/oberseiten.test.js` – schwere Dateien nach Fallgruppen geteilt, damit sie parallel laufen; ≈ 70 min auf 16 Threads); `npm run test:alle` beide Stufen |
| `npm run lint` | ESLint (inkl. React-Hook-Regeln) |
| `npm run hornresp` | Hornresp-Referenzdokument neu erzeugen → `validation/hornresp/referenz.md`, `modell-*.csv` |
| `npm run hornresp:import -- <Fall> <Export.txt>` | Hornresp-Export → Referenzdatei `validation/hornresp/hornresp-<Fall>.csv` |
| `npm run wellenfront` | Empfindlichkeit des Frequenzgangs auf die Wellenfront-Form (Konsolenausgabe) |
| `npm run wellenfront:laplace` | App-S(x) und gerechnete Wellenfronten gegen eine Helmholtz-Referenz, runde Hörner (≈ 1 min, Konsole, `validation/wellenfront/fronten.svg`) |
| `npm run wellenfront:3d -- <Fall>` | Radial, oval, rechteckig, auch frei stehend (`frei-*`): App- und 3D-Flächenkurve gegen eine 3D-Wellenrechnung (Minuten je Fall, Konsole; `FAR=2` verdoppelt den Außenraum) |
| `npm run etappen` | 3D-Referenz 20 Hz – 20 kHz in Etappen (auf der CPU nicht machbar, mit `-- --gpu` auf einer NVIDIA-Karte einige Stunden; jederzeit abbrechbar); Auswertung: `npm run etappen:auswerten`. **Vorher `validation/wellenfront/etappen/README.md` lesen** (Kriterien, Stand, nächste Schritte) |

Vor jedem Commit: `npm run lint` und `npm test` grün, bei Änderungen an Export, Rippen oder Körpern auch `npm run test:occ`. Ausnahme: ändert ein Commit nur Doku oder Kommentare – nichts, was ausgeführt wird, und nichts, worauf der Code zugreift (Daten, Konfiguration, Wörterbücher) –, genügt `npm run lint`. Die CI prüft bei jedem Push auf `master` und jedem PR beide Stufen, `vite build` und `cargo check` (`.github/workflows/ci.yml`, Ubuntu, Node 24).

**App nie aus der Sandbox starten (Claude Code):** `tauri dev`, `radialhorn.exe` und andere GUI-Programme über das Terminal-Panel starten, nicht mit dem Bash- oder PowerShell-Werkzeug. Dort gestartete Programme laufen in der Sandbox, ihre Schreibzugriffe auf `%LOCALAPPDATA%` / `%APPDATA%` (WebView2-Speicher, Einstellungsdatei) landen in einer Sandbox-Ansicht, die normal gestartete Programme nicht sehen – die Einstellungen schienen dadurch einmal verloren. Aus demselben Grund AppData nur über ein Skript im Terminal-Panel prüfen oder ändern; die Werkzeuge zeigen sonst die Sandbox-Ansicht. Wirklich auf der Platte landen ihre Schreibzugriffe im Projekt, im Arbeitsordner und im Scratchpad.

**Weitere Arbeitsregeln:** in PowerShell `npm.cmd` statt `npm`; kein `-ExecutionPolicy Bypass`. Commit, Push und Merge nur nach ausdrücklichem Ja. FreeCAD zum Prüfen von STEP: `"C:\Program Files\FreeCAD 26.3\bin\freecadcmd.exe" Skript.py` (Skripte in `validation/step-diagnose/`).

## Wo steht was

Diese Datei enthält nur, was in jeder Sitzung gilt. Die Einzelheiten stehen in `docs/architektur/` – **vor der Arbeit an einem Bereich die passende Datei lesen**:

| Datei | Inhalt | Lesen bei Arbeit an |
|---|---|---|
| `projektstruktur.md` | jede Datei in `src/` und `validation/` mit Aufgabe | Orientierung, neue Module |
| `architektur.md` | Worker, Stufen-Zwischenspeicher (`geometry.js`), flüssige Regler, 3D-Ansicht, Einstellungsdatei | `App.jsx`, `hooks.js`, Workern, `Ansicht3D.jsx`, `settings.js` |
| `geometrie.md` | Traktrix, Klothoide, Kreisbogen, L/Lₜ-Grenzen, vertikales Profil, Verrundungen, runder Throat, Mundecken, Querschnitt, Kennwerte | `horn-math.js`, `profiles.js`, `geometry.js` |
| `bauformen.md` | rund, Radial-Ellipse, oval, rechteckig, Mundabschluss, Mundflansch | `round-mesh.js`, `ellipse-mesh.js`, `oval*.js`, `rim.js`, `mouth-flange.js` |
| `koerper.md` | 3D-Körper, Schale, Kanten, Throat-Flansch, Wandstärke-Empfehlung, Schwerpunkt | `horn-mesh.js`, `volume.js`, `wall-advice.js` |
| `rippen.md` | Stützrippen, Lamellen, Wand-, Seiten- und Mantelrippen | `flange-ribs.js`, `vanes.js`, `wall-ribs.js`, `flank-ribs.js`, `mantle-ribs.js`, `plate-body.js` |
| `akustik.md` | 1D-Simulation, berechnete Wellenfronten, Unsicherheitsband, Etappenrechnung | `simulation.js`, `wavefront/`, `uncertainty*.js`, `validation/` |
| `oberflaeche.md` | Koordinaten, Seitenleiste, Bausteine, Projektdateien, Sprachen | Komponenten, `project.js`, `locales/` |
| `zeichnungen.md` | Farben, Bemaßungsregeln, Strichstärken, Raumecken-Linie | Draufsicht, Seitenriss, `dim-layout.js`, PDF |
| `export.md` | DXF, PDF, STL, STEP, Vereinen mit OpenCascade, Speichern | `export/` |
| `tests.md` | was welche Testdatei prüft, Konventionen | Tests |
| `release.md` | Release, automatische Updates, Beta, Signierung, Open Source, App-Icon | Workflows, `src-tauri/` |

Verworfene Versuche, frühere Stände und Messprotokolle mit Datum: `docs/entscheidungen.md`. Neue Erkenntnisse dorthin bzw. in die passende Architektur-Datei schreiben, nicht hierher.

## Aufbau in Kürze

```
src/          App (React), Geometrie, Netze, Simulation, Worker, Exporte (export/), Komponenten (components/), Sprachen (locales/)
src-tauri/    Desktop-App (Rust): Einstellungsdatei, Updater
validation/   Prüfcode und Referenzdaten außerhalb der App (Hornresp, Wellenfront-Studie, STEP-Diagnose)
docs/         Architektur, Entscheidungen, Bilder
```

- **Datenfluss:** Regler → Live-Wert → `p = useThrottledValue(live)` → Geometrie-Kern im Worker (`geometry.js`, Ergebnis `g` mit Lösung `s`) → Ansichten, 3D-Netz, Volumen, Simulation (je eigener Worker) und Exporte. Ansichten und Exporte nehmen `g`, nicht `p`.
- **Lösung `s`** (aus `solveHorn` bzw. `ovalSolution`) trägt alles Nachgelagerte mit: Winkel, Bauform (`s.round`, `s.oval`, `s.box`, `s.ellipse`), Mundabschluss (`s.rim`), Mundflansch (`s.mouthFlange`).
- **Bauformen:** Auswahl der Körper in `bodies.js` (`buildAir`, `buildShell`, `layoutFlange`, `layoutMouthFlange`).
- **Koordinaten:** z = Hornachse (Throat bei 0), x = Breite, h = Höhe. Export (STL, STEP): `toCad` [x, h, z] → [−x, z, h] (X Breite, Y Hornachse, Z Höhe).

## Feste Regeln

- **Mathematik nur in `horn-math.js`** (bzw. den Geometriemodulen), keine Geometrie in Komponenten; Funktionen rein, kein globaler Zustand.
- **Invarianten nie brechen:** `solveR0`, `solveHorn`, `zN`, `xN` – die Tests prüfen sie gegen unabhängige Referenzen.
- `hasTraktrix(s)` statt `s.Lt > 0.5` (Schwelle `LT_MIN`).
- **Farben/Stile** nur aus `theme.js`, keine hartkodierten Farbwerte in Komponenten. Bausteine der Oberfläche nur aus `components/ui.jsx`, keine Ad-hoc-Stile in `App.jsx`.
- **Neuer Entwurfswert:** Standard in `DESIGN_DEFAULTS` (`project.js`) mit Standard = bisheriges Verhalten und in `ADDED_LATER`; feste Auswahl in `CHOICES`; ändert er die Geometrie, in `GEOMETRY_KEYS` (`geometry.js`) und in die Abhängigkeiten der betroffenen Stufe (`project.test.js` erzwingt die Entscheidung Geometrie / nicht Geometrie, nicht die richtige Stufe); Regler; beide Wörterbücher.
- **Keine Texte im Code**, nur Schlüssel (`t("…")`, in Komponenten `useT()`); `de.js` ist die Referenz, `en.js` muss dieselben Schlüssel haben. Nicht übersetzt: DXF-Layernamen, Formelzeichen, Einheiten, diese Datei.
- **Erklärtexte nur hinter dem Info-Knopf (i)**; sichtbar bleiben nur Zustandsmeldungen (`Note`) und Warnungen (`Warn`, ⚠ kommt automatisch).
- **Bemaßung:** Lagen werden berechnet (`dim-layout.js`), nie in der Komponente platziert; Maßbeschriftungen zeigen die tatsächlich überspannte Strecke. Bei Widerspruch zwischen Beschreibung und Geometrie nachfragen („axiale Projektion oder physische Länge?“) – nie stillschweigend eine korrekte Implementierung ändern. Einzelheiten: `docs/architektur/zeichnungen.md`.
- **DXF:** Kurven als SPLINE/ARC/LINE, nie POLYLINE (sonst facettierte Körper in NX).
- **Nicht flicken:** keine Toleranz verstellen, bis ein Test grün wird; eine Schwelle, die etwas errät, was die Konstruktion schon weiß, ist ein Befund. Beim dritten Nachbessern am selben Problem anhalten und einen anderen Ansatz vorschlagen.

## Tests (Kurzfassung)

- Netzprüfung nur aus `test-helpers.js` (`edgeCheck`, `signedVolume`), keine Kopien.
- Keine Zeitmessung als Prüfung; Einzel-Timeouts nur über 60 s (global `testTimeout` in `vite.config.js`); schwere Netz-Tests je Fall ein `it`.
- Festgehaltene Grenzwerte sind Regressionsgrenzen, keine Anforderung – im Kommentar so benennen.
- Ob ein Test das Richtige prüft: Mutationsprobe (Fehler einbauen, Test muss fehlschlagen).
- Zwei Stufen (`projects` in `vite.config.js`): Tests, die OpenCascade starten, gehören in `OCC_TESTS` (Stufe "occ"), alle anderen laufen in "schnell". Laufzeiten in `docs/architektur/tests.md`.
