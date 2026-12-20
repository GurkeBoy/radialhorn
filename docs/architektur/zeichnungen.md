# Zeichnungen: Farben, Bemaßung, Strichstärken

Ausgelagert aus CLAUDE.md am 2026-12-10. Verlauf und Messungen: `docs/entscheidungen.md`.

## Farbschema

Alle Werte in `theme.js` über CSS-Custom-Properties (umschaltbar **Hell** = Braun/Technisches Zeichenbrett `#f6f5f1` / `#ebe9e3` mit Millimeter-Raster und **Dunkel** = warmes Graphit `#141413` / `#1a1917` mit Sandbeige `#d6cbb8` für aktive Controls) sowie 5 wählbare Industrie-Akzentfarben (`ACCENTS`: RAL 2002 `#c83e2b`, Petrol `#1a6b73`, Tannengrün, Stahlblau, Messing). `THEME_HEX` liefert die zugehörigen Hex-Werte für WebGL/three.js (3D-Ansicht mit **Material | Zonen**-Umschalter, zusammengeführten Schalen-Kantenlinien und 50-mm-Bodenraster). Das PDF-Datenblatt (`export/pdf.js`) übernimmt die gewählte Akzentfarbe.

## Bemaßungsregeln

**Platzierung**
- Alle Maßlinien außerhalb der Konstruktionsgeometrie – und außerhalb der Raumecke
- Engeres/inneres Maß → 1. Lage (näher am Konstrukt); breiteres/äußeres → 2. Lage
- 1. Lage: 18 px vom äußersten Geometriepunkt; 2. Lage: +22 px Lagenabstand (= 40 px)
- Zusammenhängende Maße als Kette auf derselben Lage (z.B. Hut-Spitze → Treiberrückseite → Treiberfront)

**Hilfslinien:** gestrichelt `3 3`, Stärke `0.35` (`S.dimRef`), Start 2 px vom Geometriepunkt, Ende 2 px über die Maßlinie hinaus.

**Betrag (Text):** `textAnchor="middle"`, 8 px neben der Maßlinie auf der **äußeren Seite**. Senkrecht: `rotate(-90, ax ± 8, Mitte)` mit `dominantBaseline="central"`. Schräg: parallel zur Maßlinie, nie auf dem Kopf.

**Farbe:** Maßlinie, Hilfslinien und Text immer in der Farbe des bemaßten Elements.

**Komponenten**
- `Dim`: Orientierung aus der größeren Ausdehnung (`|dy| ≥ |dx|` → senkrecht); bei 45°-Strecken mit `orient="v"|"h"` erzwingen, sonst entscheidet die Rundung. `arrowPos` = Lage der Maßlinie (x senkrecht, y waagerecht).
- `DimAligned`: parallel zur Strecke, `offset` senkrecht dazu (positiv = links von p1 → p2). Die Seitenwand-Bemaßung berechnet den Offset dynamisch (`wallDimOff` in `Draufsicht.jsx`): 18 px außerhalb aller Hindernisse (Raumecke, Treiber, Traktrix) im Bereich der Bemaßung.

**Bemaßungswerte: axiale Projektion vs. physische Länge.** Eine parallel zur Wand platzierte Bemaßung zeigt die physische Wandlänge, nicht die axiale Projektion. Beide Ansichten zeigen für dasselbe physische Element denselben Wert. Bei Widersprüchen zwischen Nutzerbeschreibung und Geometrie aktiv nachfragen: „Meinst du die axiale Projektion oder die physische Länge?" – niemals stillschweigend eine korrekte Implementierung auf Zuruf ändern. Maßbeschriftungen zeigen immer die tatsächlich überspannte Strecke.

**Lagen werden berechnet, nicht festgelegt** (`dim-layout.js`): jedes Maß gibt nur seine Seite (links, rechts, oben, unten) und seine beiden Punkte an; `layoutDims` vergibt die Lagen je Seite nach den Regeln oben – umschließt ein Maß ein anderes, liegt es weiter außen (das kleinste innen, Hilfslinien kreuzen keine fremde Maßlinie), sich nur berührende Maße teilen eine Lage (Kette), teilweise überlappende kommen auf verschiedene Lagen. Die 1. Lage liegt 18 px vor dem äußersten Punkt der Zeichnung auf dieser Seite (`topViewOutline`/`sideViewOutline`: Treiber, Mund samt Wandstärke, Schale, Flansch, Raumecke), jede weitere 22 px weiter außen (`DIM_FIRST`, `DIM_STEP`). Neues Maß: in `topViewDims` bzw. `sideViewDims` eintragen, nicht in der Komponente platzieren; ragt neue Geometrie hinaus, gehört sie in die Outline. **Texte stehen mittig an ihrer eigenen Linie** – auch wenn sie breiter sind als das Maß und dabei eine gestrichelte Hilfslinie schneiden. Ist ein Kettenglied zu kurz für seinen Text und stieße er mittig an den Text eines Nachbarn derselben Lage, rückt das ganze Maß eine Lage nach außen (das kürzere von beiden; was es umschließt, rückt mit nach außen) – so bekommt jeder Text Platz an seiner Linie, statt seitlich neben den Nachbarn zu rutschen, wo man ihn falsch zuordnet. Bei genug Platz bleibt die Kette auf einer Lage. Textbreite exakt aus der Zeichenzahl (DM Mono: 0,6 em = 5,4 px bei 9 px, `labelWidth`). Brauchen die Maße mehr Lagen, wachsen die Ränder der Ansicht um genau so viel (`dimsOverflow`, ohne Zoom ermittelt). `dim-layout.test.js` prüft die Regeln über viele Geometrien und vier Maßstäbe (außerhalb der Zeichnung, keine Kreuzung, kleineres innen, keine Überlappung auf einer Lage, kein Text über einem anderen, jeder Text an seiner Linie). Die schrägen Wandmaße der Draufsicht weichen ihren Hindernissen selbst aus (`wallDimOff`).

**Welche Maße es gibt** (Lagen ergeben sich daraus)
- Ohne Raumecke beginnt L am Flansch (Throat-Ebene; in der Draufsicht an der Ecke der Treiberfront, im Seitenriss bei z = 0), die Achse an der Treiberrückseite; das Kettenglied Hut-Spitze → Treiberrückseite (dw/2) und im Seitenriss die Raumecken-Linie entfallen.
- Draufsicht links: L. Rechts: Kette (Hut-Spitze →) Treiberrückseite (dw/2, Raumecke-Farbe) → Treiberfront (dh), mit Klothoide weiter → Traktrix-Ende → Beginn der Geraden (axial an der Wand, Summe = Lt); Eingang auf der Achse (0 → zInnerApex – ohne Klothoide schließt er die Kette fort, mit Klothoide umschließt er deren Glieder und liegt außen). Oben: Throat und Treiberbreite. Schräg links: gerader Bereich (1.), Fokus → Mund (2., beschriftet als Teilkreis-Radius „R …“). Schräg rechts (mit Wandstärke): t parallel zur Stirnfläche der Seitenwand, Mundkante → E, außerhalb des Horns. Unten: Mundbreite.
- Seitenriss links: Throat, Treiberbreite, Flansch-Ø. Rechts: Kette Mundhöhe → Wandstärke t (mit Wandstärke). Unten: Flanschdicke, L (die Flanschdicke liegt in L, also innen). Oben: Kette (dw/2 →) dh → Traktrix → Mund (axial), eine Lage. Der obere Rand `mT` reserviert Platz für Titel + zwei Lagen, der untere mit Flansch für zwei.

**Endpunkte von Linien:** gefüllter Kreis `r = DOT`, Farbe der zugehörigen Linie.

## Strichstärken (SVG)

- Hauptkurven (Traktrix, gerade Wand, Mundbogen, Wandstärke): `1.4`
- Throat-Linien, Raumecke, Querschnittskurve: `1.2`
- Innerer gestrichelter Übergangsbogen: `0.9`
- Bemaßungspfeil: `0.7` (L: `0.8`)
- Bemaßungshilfslinien: `0.35`
- Mittelachse: `0.6`
- Treiber-Rahmen: `1.3`

## Raumecke

Strichpunktlinie `raumDash(scale)`: Strich 75 / Lücke 10 / Punkt 5 / Lücke 10 mm = **100 mm pro Zyklus** (1 Strich + Punkt = 10 cm) – gibt beim Ablesen ein Maßgefühl. Im Seitenriss liegt per `raumDashCenter` die Strichmitte auf der Achse.
