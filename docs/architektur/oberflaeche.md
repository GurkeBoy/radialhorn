# Oberfläche: Koordinaten, Seitenleiste, Projektdateien, Sprachen

Ausgelagert aus CLAUDE.md am 2026-12-10. Verlauf und Messungen: `docs/entscheidungen.md`.

## Koordinatensysteme

- **Draufsicht:** z-Achse vertikal (Treiber oben bei z = 0, Mund unten), x horizontal symmetrisch. `toX(x) = cx + x·scale`, `toY(z) = topOffset + (z − zMin)·scale`.
- **Seitenriss:** z horizontal (links Treiber, rechts Mund), h vertikal symmetrisch um `cy`.
- **Ansichtstitel** oben links auf Höhe der Knöpfe, als HTML (`ViewTitle` in Draufsicht und Seitenriss, Kopfzeile mit Flex in 3D): kürzt mit „…“, statt unter Zoom- und Vollbild-Knöpfe zu laufen (vorher mittig als SVG-Text – kollidierte bei langen Titeln, Englisch oder schmalem Fenster).
- **Zoom/Pan** (`useZoomPan`): Bildschirm-Transformation `p' = t + k·p` auf die Basis-Abbildung. Nur die Geometrie skaliert; Bemaßungsabstände, Text, Punkte und Strichstärken sind Pixelwerte. Titel bleiben fest.
- **Querschnitt:** Daten-Zoom (`minZoom: 1`, `unitsPerPx` wegen viewBox). Achsen im Datenursprung, wandern mit und bleiben am Plotrand, wenn der Ursprung aus dem Bild läuft. Achsenwerte: markante Werte plus beim Zoomen `niceTicks`.
- **DXF:** Draufsicht `[x, z] → (X = z, Y = x)`, Seitenprofil `[z, h] → (X = z, Y = 0, Z = h)`.

## Top-Bar, Seitenleiste & Live-KPI-Leiste

**Top-Bar (40 px):** Marken-Punkt + `RADIALHORN` + Projektname (mit Ungespeichert-Punkt; `Strg+S` / `⌘S` speichert direkt), Öffnen | Speichern | Rückgängig | Wiederherstellen | Zurücksetzen (`useUndo` über `designValues`, 500 ms Ruhe, max. 200 Schritte), **A/B-Profile** (`A | B | A→B`: schaltet den kompletten Entwurf um und zeigt die inaktive Variante im Frequenzgang gestrichelt als Referenz samt dB-Delta), **Layout-Presets** (`2×2 | 2D + 3D | Akustik`), **Akzentfarbe** (5 kuratierte Industrie-Töne: RAL 2002, Petrol, Tannengrün, Stahlblau, Messing), **Hell/Dunkel**-Umschalter, **DE | EN** und **Export ▾**-Popover (DXF, PDF mit Akzentfarbe, STL, STEP).

**Seitenleiste (3 Tabs, Breite per Splitter ziehbar):**
- **Form:** Bauform → Throat → Horizontales Profil (bzw. Oval/Rechteck) → Vertikales Profil → Ecken & Übergang (`Rund → eckig` + `Mundecken verrunden`) → Treiber & Aufstellung (`dw`, `dh`, Raumecke).
- **Körper:** Wandstärke (Toggle im Header + integrierte Wandstärke-Empfehlung + Kanten + Mundabschluss inkl. Mundflansch) → Flansch am Throat (Toggle im Header direkt mit allen Reglern & Stützrippen) → Lamellen (Toggle im Header) → Wand-/Mantelrippen (kausale Reihenfolge: Basis → Längsrippen → Querrippen (mit „Über die Seiten verbinden“)/Ringe → Seitenwände → Zylinder & Knoten).
- **Akustik:** Frequenzgang (1D, Toggle im Header) → Wellenfront & Querschnitt A(z) → Treiber (Thiele-Small, inkl. 4 typischer Kompressionstreiber-Presets + eigene gespeicherte Presets) → Updates (Tauri).

**Live-KPI-Leiste (32 px unten):** Zeigt Mundmaß, Fläche, f_c, Luftvolumen und Wand-Ampel permanent an; Klick öffnet das vollständige Kennwerte- & Volumen-Drawer. Zwischen Seitenleiste/Ansichten und oberer/unterer Ansichtsreihe sitzen ziehbare **Splitter** (Doppelklick setzt zurück).

Bausteine nur aus `ui.jsx`, keine Ad-hoc-Stile in `App.jsx`:
- `Card title [id] [toggle] [info]`: Hairline-getrennter Abschnitt; mit `toggle` sitzt der 28×16-px-Schalter direkt im Kopf und klappt den Abschnitt ein/aus.
- `Group title [id] [toggle] [first] [info]`: Unterabschnitt mit Trennlinie darüber.
- `Slider`: festes Raster Beschriftung 112 px | Skalen-Regler (vertikaler Griff, Akzent-Füllung) | Zahl 66 px mit eigenen ▲▼ | Einheit 28 px. Mit `defaultValue` setzt ein Doppelklick auf Label oder Regler auf den Standardwert zurück.
- **Schriften:** System-UI-Sans (`FONT_UI`) für Labels, Titel, Tabs und Buttons; eingebettetes **DM Mono** (`FONT`, Schnitte 400/500) für alle Zahlen, Einheiten, Bemaßungen und Zeichnungen.

## Projektdateien

Ein Entwurf als JSON-Datei `*.radialhorn.json` (`project.js`), Knöpfe **Öffnen… / Speichern** im Kopf der Seitenleiste; Speichern über `downloadFile`, Öffnen über ein verstecktes `<input type=file>` – beides in Browser und Tauri ohne zusätzliche Abhängigkeit.

- Inhalt: `{ format: "radialhorn-project", version: 1, app, saved, design }`. `design` = alle Schlüssel aus `DESIGN_DEFAULTS` (194, Stand 2026-12-10: Bauform, Geometrie, Profil, Treibermaße, Raumecke, Ausführung mit Flansch, Rippen, Verrundung und Lamellen, Mundecken, Werkstoff der Wandstärke-Empfehlung, Abstrahlung, Wellenfront-Methode und Aufstellung am Mund, Lufttemperatur, Treiberdaten), Schlüssel wie die gespeicherten Einstellungen. **Nicht** im Entwurf: Sprache, Kartenzustand, Export-Auswahl, Frequenzgang an/aus, Phase.
- `DESIGN_DEFAULTS` ist die einzige Quelle der Entwurfswerte: `App.jsx` hält sie als ein gespeichertes Objekt (`usePersistentRecord` → `designValues`, Setter `set.<Schlüssel>`, `applyDesign` für Öffnen und Verlauf), der Live-Wert übernimmt sie ganz. Neuer Entwurfswert: dort eintragen; ändert er die Geometrie, auch in `GEOMETRY_KEYS` (`geometry.js`) samt Stufen-Abhängigkeiten – `project.test.js` zwingt zur Entscheidung Geometrie / nicht Geometrie (`NOT_GEOMETRY`). Kommt der Wert nach der ersten Fassung des Formats dazu, in `ADDED_LATER` eintragen.
- Als gespeichert gilt der Stand erst, wenn er geschrieben ist, und genau der geschriebene; nach Abbruch oder Fehler bleibt der Punkt für ungespeicherte Änderungen.
- STL und STEP: immer nur ein Export zugleich (`exportBody` in `App.jsx`), jeder braucht bis zu 4 GB.
- Öffnen und gespeicherte Einstellungen prüfen jeden Wert gleich (`checkDesignValue`): Typ wie `readSetting` (`checkSetting`), zusätzlich feste Auswahlen (`CHOICES`: `curve`, `abstrahlung`, `areaMethod`, `driver.massIs` …) und `null` nur bei automatischen Werten (`morphLength`, `edgeR`, `flangeD`, `holeCircle`) – eine Datei kann von überall kommen. Ungültige oder fehlende Werte → Standard, die Meldung nennt sie; unbekannte Werte werden ignoriert; neuere Formatversion → Hinweis. Kein JSON bzw. keine Projektdatei → Fehlermeldung, der Entwurf bleibt unverändert.
- Erfolgsmeldung verschwindet nach 5 s, Hinweise und Fehler bleiben bis zur nächsten Aktion.

## Sprachen

Oberfläche, Ansichten und PDF-Datenblatt in Deutsch und Englisch (`i18n.js`, Wörterbücher `locales/de.js`, `locales/en.js`), ohne Bibliothek. Umschalter DE | EN im Kopf der Seitenleiste; beim ersten Start die Systemsprache (de-* → Deutsch, sonst Englisch), danach gespeichert (Einstellung `sprache`); `<html lang>` folgt.

- **Keine Texte im Code**, nur Schlüssel: in `App.jsx` `t("…")`, in Komponenten `const tr = useT()` (`t` steht dort oft für Wandstärke oder Kurvenparameter), im PDF `translate(lang, …)`. Platzhalter `{name}`: `t("warn.ltMax", { mm: 120 })`.
- `de.js` ist die Referenz. `i18n.test.js` prüft, dass jede Sprache dieselben Schlüssel und Platzhalter hat und kein Text leer ist. Neue Sprache: `locales/<code>.js` anlegen und in `LANGUAGES` eintragen.
- **Nicht übersetzt:** DXF-Layernamen (technische Bezeichner, CAD-Vorlagen hängen daran), Formelzeichen und Einheiten (Re, Bl, mm, …), Bemaßungen, Code-Kommentare und diese Datei.
- Texte müssen ins Zeilenraster passen (Beschriftung 116 px, ≈ 17 Zeichen): beim Übersetzen kürzen statt abschneiden lassen.
