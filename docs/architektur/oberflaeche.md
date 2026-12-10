# Oberfläche: Koordinaten, Seitenleiste, Projektdateien, Sprachen

Ausgelagert aus CLAUDE.md am 2026-12-10. Verlauf und Messungen: `docs/entscheidungen.md`.

## Koordinatensysteme

- **Draufsicht:** z-Achse vertikal (Treiber oben bei z = 0, Mund unten), x horizontal symmetrisch. `toX(x) = cx + x·scale`, `toY(z) = topOffset + (z − zMin)·scale`.
- **Seitenriss:** z horizontal (links Treiber, rechts Mund), h vertikal symmetrisch um `cy`.
- **Ansichtstitel** oben links auf Höhe der Knöpfe, als HTML (`ViewTitle` in Draufsicht und Seitenriss, Kopfzeile mit Flex in 3D): kürzt mit „…“, statt unter Zoom- und Vollbild-Knöpfe zu laufen (vorher mittig als SVG-Text – kollidierte bei langen Titeln, Englisch oder schmalem Fenster).
- **Zoom/Pan** (`useZoomPan`): Bildschirm-Transformation `p' = t + k·p` auf die Basis-Abbildung. Nur die Geometrie skaliert; Bemaßungsabstände, Text, Punkte und Strichstärken sind Pixelwerte. Titel bleiben fest.
- **Querschnitt:** Daten-Zoom (`minZoom: 1`, `unitsPerPx` wegen viewBox). Achsen im Datenursprung, wandern mit und bleiben am Plotrand, wenn der Ursprung aus dem Bild läuft. Achsenwerte: markante Werte plus beim Zoomen `niceTicks`.
- **DXF:** Draufsicht `[x, z] → (X = z, Y = x)`, Seitenprofil `[z, h] → (X = z, Y = 0, Z = h)`.

## Seitenleiste

**Kopf:** Öffnen | Speichern, darunter Rückgängig | Wiederherstellen, darunter „Alle Einstellungen zurücksetzen“ über die volle Breite (`useUndo` über `designValues` – dieselben Werte wie die Projektdatei, keine Ansichten/Anzeige-Schalter; Öffnen einer Datei ist ein Schritt). Ein Schritt wird erst nach 500 ms Ruhe festgehalten: ein Reglerzug oder eine getippte Zahl ist ein Schritt. Strg+Z, Strg+Y, Strg+Umschalt+Z (Mac ⌘), nicht in Textfeldern (dort gehört Strg+Z dem Feld). Verlauf nur im Speicher, höchstens 200 Schritte; „Alle Einstellungen zurücksetzen“ lädt neu und leert ihn.

Reihenfolge der Karten: Throat → Horizontales Profil → Vertikales Profil → Treiber → Aufstellung (Raumecke) → Ausführung (Wandstärke, Kanten, Flansch mit Bohrungen, Stützrippen und Verrundung, Lamellen) → Wandrippen → Simulation → Kennwerte (Kacheln + Grenzfrequenzen) → Volumen (Luftvolumen, Wandmaterial, Außenkörper in Litern) → Wandstärke-Empfehlung → Querschnitt → Export. Bausteine nur aus `ui.jsx`, keine Ad-hoc-Stile in `App.jsx`:

- **Throat:** Knöpfe 1" | 1,4" (35,5 mm, Herstellerangabe; Beschriftung je Sprache mit Dezimalkomma bzw. -punkt) | 2" | Eigene (`THROAT_SIZES`, `THROAT_CUSTOM`); „Eigene“ zeigt den Regler Durchmesser Ø (10–150 mm). Eigene gilt, wenn gewählt (Einstellung `throatCustom`) oder wenn der gespeicherte `throatDiam` keiner Knopfgröße entspricht – so werden früher gespeicherte 1½" (38,1 mm) und 3" (76,2 mm) zu „Eigene“. Darunter der Schalter „Rund → eckig (Übergang)“ mit Regler „Länge (Wand)“ (1 mm … `maxMorphLength`).
- `Card title id`: mit `id` über die Überschrift einklappbar, Zustand gespeichert (Einstellung `open.<id>`). Jede Karte hat einen Titel.
- `Group title [id] [first]`: Unterabschnitt mit kleiner Überschrift und Trennlinie darüber (`first`: direkt unter dem Kartentitel, ohne Linie); mit `id` einklappbar (Treiberdaten der Simulation: `simulation.treiber`).
- `Slider`: festes Raster Beschriftung 116 px | Regler | Zahl 70 px mit eigenen ▲▼ (rechtsbündig, gleich breite Ziffern) | Einheit 30 px, Zeilenabstand 8 px. Zahlenfeld: Getipptes gilt erst bei Enter oder Verlassen, Enter verlässt danach das Feld (kein blinkender Cursor), Esc verwirft und verlässt; ▲▼ (Klick, Halten wiederholt) und ↑/↓ wirken sofort. **Nicht die Pfeile des Browsers:** die zählen ab `min` (bei gerechnetem min wie einem begrenzten Lₜ landet „nach oben“ wieder auf demselben Wert) und verhalten sich in WebView2 (Tauri) anders als in Chrome – deshalb ausgeblendet (`GLOBAL_CSS`). Ein Schritt geht vom auf die Schrittweite gerundeten Wert aus (126,341 → 127) und wird auf [min, max] begrenzt. Angezeigt mit einer Nachkommastelle (bei feinerer Schrittweite wie Le 0,01 deren Stellen), ohne unnötige Null; gerechnet wird mit dem genauen Wert; Längen in Beschriftungen mit `fmtLength` (höchstens eine Nachkommastelle).
- **Erklärtexte nur hinter dem Info-Knopf (i):** `Card info`, `Group info`, `Toggle info` – ein Klick blendet den Text ein und aus (nicht gespeichert). Keine dauerhaft sichtbaren Erklärungen. Sichtbar bleiben nur Meldungen zum aktuellen Zustand (`Note`: Zusammenfassungen, „Lₜ folgt“, begrenzte Werte, fehlende Wand) und Warnungen (`Warn`). `Toggle`: Text grau, eingeschaltet hell.
- `Note` (graue Zustandsmeldung) und `Warn` (volle Breite, ⚠ wird automatisch vorangestellt – nicht in den Text schreiben).
- `Button [primary]`: volle Breite; primary nur für die Hauptaktion (DXF).
- Abstände: Karten 10 px oben/unten innen (letztes Element bringt 8 px mit), 8 px zwischen Karten.
- **Schrift DM Mono** ist eingebettet (`fonts.js`, `assets/fonts/`: woff2 aus Google Fonts v16, latin + latin-ext, Lizenz `OFL.txt` liegt bei) – offline und auf jedem Rechner gleich. Nur die Schnitte 400 und 500 (DM Mono hat keinen fetteren): Hervorhebungen mit `fontWeight: 500`, nie 700 (sonst künstliches Fett). Zeichen außerhalb der Schrift (π, Ω, ₜ, ⚠ …) kommen aus der Systemschrift. Das PDF-Datenblatt läuft in eigenem Fenster bzw. als gespeicherte HTML-Datei und kommt an die Schriftdateien nicht heran: dort ist DM Mono als data:-URL eingebettet (`FONT_CSS_EMBEDDED`, Vite `?inline`, nur „latin“, ≈ 40 KB; das Datenblatt wächst auf ≈ 80 KB), auch für die Bemaßungstexte der Zeichnungen.
- Globale Regeln in `theme.js` (`GLOBAL_CSS`, von `main.jsx` eingehängt und beim Hot-Reload erneuert): dunkle, schmale Scrollbars, Zahlenfelder ohne Browser-Pfeile (eigene ▲▼ im `Slider`), sichtbarer Tastaturfokus.

## Projektdateien

Ein Entwurf als JSON-Datei `*.radialhorn.json` (`project.js`), Knöpfe **Öffnen… / Speichern** im Kopf der Seitenleiste; Speichern über `downloadFile`, Öffnen über ein verstecktes `<input type=file>` – beides in Browser und Tauri ohne zusätzliche Abhängigkeit.

- Inhalt: `{ format: "radialhorn-project", version: 1, app, saved, design }`. `design` = alle Schlüssel aus `DESIGN_DEFAULTS` (194, Stand 2026-12-10: Bauform, Geometrie, Profil, Treibermaße, Raumecke, Ausführung mit Flansch, Rippen, Verrundung und Lamellen, Mundecken, Werkstoff der Wandstärke-Empfehlung, Abstrahlung, Wellenfront-Methode und Aufstellung am Mund, Lufttemperatur, Treiberdaten), Schlüssel wie die gespeicherten Einstellungen. **Nicht** im Entwurf: Sprache, Kartenzustand, Export-Auswahl, Frequenzgang an/aus, Phase.
- `DESIGN_DEFAULTS` ist die einzige Quelle der Entwurfswerte: `App.jsx` hält sie als ein gespeichertes Objekt (`usePersistentRecord` → `designValues`, Setter `set.<Schlüssel>`, `applyDesign` für Öffnen und Verlauf), der Live-Wert übernimmt sie ganz. Neuer Entwurfswert: dort eintragen; ändert er die Geometrie, auch in `GEOMETRY_KEYS` (`geometry.js`) samt Stufen-Abhängigkeiten – `project.test.js` zwingt zur Entscheidung Geometrie / nicht Geometrie (`NOT_GEOMETRY`). Kommt der Wert nach der ersten Fassung des Formats dazu, in `ADDED_LATER` eintragen.
- Öffnen und gespeicherte Einstellungen prüfen jeden Wert gleich (`checkDesignValue`): Typ wie `readSetting` (`checkSetting`), zusätzlich feste Auswahlen (`CHOICES`: `curve`, `abstrahlung`, `areaMethod`, `driver.massIs` …) und `null` nur bei automatischen Werten (`morphLength`, `edgeR`, `flangeD`, `holeCircle`) – eine Datei kann von überall kommen. Ungültige oder fehlende Werte → Standard, die Meldung nennt sie; unbekannte Werte werden ignoriert; neuere Formatversion → Hinweis. Kein JSON bzw. keine Projektdatei → Fehlermeldung, der Entwurf bleibt unverändert.
- Erfolgsmeldung verschwindet nach 5 s, Hinweise und Fehler bleiben bis zur nächsten Aktion.

## Sprachen

Oberfläche, Ansichten und PDF-Datenblatt in Deutsch und Englisch (`i18n.js`, Wörterbücher `locales/de.js`, `locales/en.js`), ohne Bibliothek. Umschalter DE | EN im Kopf der Seitenleiste; beim ersten Start die Systemsprache (de-* → Deutsch, sonst Englisch), danach gespeichert (Einstellung `sprache`); `<html lang>` folgt.

- **Keine Texte im Code**, nur Schlüssel: in `App.jsx` `t("…")`, in Komponenten `const tr = useT()` (`t` steht dort oft für Wandstärke oder Kurvenparameter), im PDF `translate(lang, …)`. Platzhalter `{name}`: `t("warn.ltMax", { mm: 120 })`.
- `de.js` ist die Referenz. `i18n.test.js` prüft, dass jede Sprache dieselben Schlüssel und Platzhalter hat und kein Text leer ist. Neue Sprache: `locales/<code>.js` anlegen und in `LANGUAGES` eintragen.
- **Nicht übersetzt:** DXF-Layernamen (technische Bezeichner, CAD-Vorlagen hängen daran), Formelzeichen und Einheiten (Re, Bl, mm, …), Bemaßungen, Code-Kommentare und diese Datei.
- Texte müssen ins Zeilenraster passen (Beschriftung 116 px, ≈ 17 Zeichen): beim Übersetzen kürzen statt abschneiden lassen.
