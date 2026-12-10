# Radialhorn

[English](README.md) · **Deutsch**

[![CI](https://github.com/GurkeBoy/radialhorn/actions/workflows/ci.yml/badge.svg)](https://github.com/GurkeBoy/radialhorn/actions/workflows/ci.yml)

Desktop-App zur Auslegung von **Radialhörnern mit Traktrix-Eingang** für den Lautsprecher-Eigenbau. Aus wenigen
Parametern berechnet sie die Horngeometrie, zeichnet maßstäbliche Draufsicht und Seitenriss mit Bemaßung, zeigt das
Horn in 3D, simuliert den Frequenzgang und exportiert DXF und STEP für CAD, STL für den 3D-Druck und ein PDF-Datenblatt.

![Radialhorn: Eingabespalte, Draufsicht, 3D-Schale, Seitenriss und Frequenzgang](docs/images/app-de.png)

## Download

Installer für **Windows**, **macOS** (Apple Silicon und Intel) und **Linux** (.deb, .rpm, AppImage) hängen an jedem
[Release](https://github.com/GurkeBoy/radialhorn/releases). Sie sind nicht signiert:

- **Windows:** SmartScreen warnt eventuell – *Weitere Informationen → Trotzdem ausführen*.
- **macOS:** Meldet macOS die App als beschädigt oder lässt sie sich nicht öffnen, einmal im Terminal
  `xattr -cr /Applications/Radialhorn.app` ausführen.
- **Linux:** Das AppImage vor dem Start ausführbar machen.

**Updates:** Ab Version 1.5 sucht die Desktop-App beim Start nach einer neueren Version und fragt, bevor sie sie installiert
(Karte *Updates* in der Seitenleiste, dort auch *Nach Updates suchen*). Mit *Beta-Updates* folgt sie stattdessen dem
neuesten Stand von `master` – automatisch gebaut, nicht getestet wie eine Version. Wieder ausgeschaltet, bietet sie die
aktuelle stabile Version an. Unter Linux gibt es Updates für das AppImage (und .deb/.rpm stabiler Versionen); die Beta
nur als AppImage. Versionen vor 1.5 haben keinen Updater: 1.5 einmal von Hand installieren.

## Funktionen

- **Horizontales Profil:** Traktrix-Eingang → gerade Wand unter dem halben Öffnungswinkel → Mundbogen um den
  Fokuspunkt; optional krümmungsstetiger Übergang (Klothoide) zwischen Traktrix und Wand. Öffnungswinkel,
  Gesamtlänge, Traktrix-Länge, Throat (1", 1,4", 2" oder eigene Größe) und Treibermaße einstellbar.
- **Rundes Horn:** ein Schalter ganz oben macht aus dem Horn einen Rotationskörper – das Draufsicht-Profil (Traktrix-Eingang,
  gerade Wand) um die Achse gedreht, mit rundem Mund. Auch für kleine Hochtonhörner. Von Wand und Flansch über Rippen und
  Simulation bis zu allen Exporten funktioniert es ebenfalls.
- **Ovale und rechteckige Hörner:** zwei unabhängige Profile, horizontal und vertikal (exponentiell, Hypex, Konus,
  Hyperbel, Traktrix oder Traktrix + gerade Wand), ergeben einen elliptischen oder rechteckigen Querschnitt mit ebenem
  Mund; beim Rechteck wächst der Eckradius vom runden Hals bis zum Mund. Mit Wand, Throat-Flansch, Rippen und allen
  Exporten; noch ohne Lamellen und Klothoide. Das Radialhorn kann auch einen elliptischen Querschnitt haben.
- **Mundflansch** (runde, ovale und rechteckige Hörner): ebene Platte um den Mund zum Einbau in eine Box, mit Dicke,
  Breite, Eckradius, Schraubenlöchern und wahlweise Senkungen. Die Wand kann auch senkrecht zu sich selbst oder unter
  einem Winkel enden.
- **Vertikales Profil:** Aufweitung linear, exponentiell oder Hypex; optionale Verrundung des Übergangs Throat →
  Aufweitung; optional gerundete Mundecken, der Eckradius wächst gleichmäßig vom Throat bis zum Mund.
- **Raumecke:** begrenzt die Hornbreite auf die 45°-Diagonale einer Raumecke, optional mit Wandstärke.
- **Ansichten:** Draufsicht und Seitenriss (bzw. horizontales und vertikales Profil) mit Bemaßung, Zoom (Mausrad), Verschieben (Ziehen) und Vollbild;
  Querschnittsfläche A(z) als Diagramm.
- **3D-Ansicht:** das Luftvolumen oder – mit Wandstärke – die Schale des Horns zum Drehen und Zoomen, als Fläche oder
  Gitter, mit Treiber und Raumecke als Bezug; wahlweise parallele (technische) Projektion und Schnittebenen für alle
  drei Achsen.
- **Ausführung:** Wandstärke, gerundete Außenkanten und ein runder Flansch am Throat mit Bohrbild zum Anschrauben des
  Treibers – optional mit Stützrippen zwischen den Bohrungen (so viele wie Bohrungen, auf der Hornseite) und
  gerundetem Flanschrand. Optional Lamellen (Radialhorn): dünne senkrechte Platten, die den Wellenfronten vom Throat bis
  zum Mund folgen und sie in gleiche Winkelsektoren teilen, um den Schall weiter zu streuen; Anzahl, Dicke, Beginn und
  Ende nach z oder Kanalbreite einstellbar; wahlweise gestaffelt (neue Lamellen setzen in der Mitte eines Kanals ein, sobald er
  eine eingestellte Breite erreicht hat oder bei einem festen z) und mit spitzen Enden (auf druckbare 0,4 mm zulaufend).
- **Frequenzgang (1D-Simulation):** Webster-Horngleichung per Transfermatrizen aus der Wellenfrontfläche S(x);
  Treiber mit Thiele-Small-Parametern und Kompressionskammer; Abstrahlung in 2π (exakt) oder 4π / π / π/2 (Näherung).
  SPL bei 1 m / 2,83 V und elektrische Impedanz als Diagramm, Export als CSV.
- **Kennwerte:** Mundfläche, vertikaler Öffnungswinkel, Grenzfrequenzen (Näherung).
- **Volumen:** Luftvolumen, Wandmaterial (mit Flansch und Rippen) und Außenkörper in Litern, aus denselben
  geschlossenen 3D-Netzen wie die Exporte. Dazu der Schwerpunkt der Schale, auch als Markierung in der 3D-Ansicht.
- **Wandstärke-Empfehlung:** empfohlene Mindestwandstärke für deinen Werkstoff (PLA, PETG, ABS, Harz, Sperrholz, MDF,
  Alu oder eigene Werte), damit die Wand unter dem Schalldruck kaum nachgibt, mit Ampel für die aktuelle Wand und der
  tiefsten Wandmode als Information. Eine Faustregel, keine Messung.
- **Export:** DXF mit exakten Kurven (SPLINE/ARC/LINE statt Polylinien, damit CAD glatte Körper erzeugt), STEP des
  Körpers aus glatten Flächen (in CAD bearbeitbar), STL der Schale bzw. des Luftvolumens und PDF-Datenblatt mit
  maßstäblichen Zeichnungen.
- **Projektdateien:** Entwurf als `*.radialhorn.json` speichern, wieder öffnen oder weitergeben; beim Öffnen wird jeder Wert geprüft.
- **Deutsch und Englisch** umschaltbar; Einstellungen bleiben zwischen den Sitzungen erhalten (Desktop-App: zusätzlich
  als Datei, unter Windows `%APPDATA%\com.pilch.radialhorn\einstellungen.json`).

## Validierung

Der 1D-Rechenkern ist an Fällen mit bekannter Lösung getestet (Resonanzen eines Rohrs, unendlicher Konus und
Exponentialtrichter, Energieerhaltung, Konvergenz) und **mit [Hornresp](http://www.hornresp.net/) abgeglichen**: Für
ein Konushorn, ein Konushorn mit Kompressionskammer und ein Horn aus Konus + Exponentialabschnitt stimmen SPL und
elektrische Impedanz an allen 533 Frequenzen von 10 Hz bis 20 kHz mit Hornresp überein (SPL auf 0,01 dB). Die
Vergleiche laufen bei jedem Testlauf mit, siehe [validation/](validation/README.md).

## Grenzen

- Die Simulation ist **eindimensional** (Webster) und nimmt eine kugelförmige Wellenfront an. Oberhalb von etwa
  c / (2 · Halsbreite) sind im Hals Querwellen möglich; das Diagramm markiert diesen Bereich als „1D unsicher“. Über
  das Abstrahlverhalten sagt sie nichts.
- Das Wellenfrontmodell im Traktrix-Bereich und am ebenen Hals ist eine Annahme, nicht durch Messung oder
  3D-Simulation geprüft.
- Wandverluste sind noch nicht berücksichtigt.
- Die Simulation startet mit einem **Platzhalter-Treiber**; für aussagekräftige Ergebnisse die Daten des eigenen
  Treibers eintragen.

## Entwicklung

Voraussetzungen: Node.js (24), Rust und die [Tauri-Voraussetzungen](https://tauri.app/start/prerequisites/).

```bash
npm install
npm run tauri dev    # Desktop-App
npm run dev          # nur Web-Oberfläche, http://localhost:1420
npm test             # Tests (Vitest)
npm run lint         # ESLint
npm run tauri build  # Installer bauen
```

Aufbau, Konventionen und Bemaßungsregeln: [CLAUDE.md](CLAUDE.md) und [docs/architektur/](docs/architektur/). Weitere Sprachen brauchen nur ein Wörterbuch in
[`src/locales/`](src/locales/) – ein Test prüft, dass kein Schlüssel fehlt.

## Lizenz

[MIT](LICENSE) © 2026 Julius Schirmer

Fremdbestandteile: Die Schrift [DM Mono](https://github.com/googlefonts/dm-mono) ist unter der
[SIL Open Font License 1.1](src/assets/fonts/OFL.txt) eingebettet. Hornresp ist ein eigenständiges Programm von David
J McBean; dieses Projekt steht in keiner Verbindung dazu und enthält nur berechnete Hornresp-Ergebnisse als
Referenzdaten, mit freundlicher Genehmigung von David J McBean. Der STEP-Export kann die Stützrippen mit dem Horn zu
einem Körper vereinen, mit [OpenCascade](https://dev.opencascade.org/) als WebAssembly
([replicad-opencascadejs](https://github.com/sgenoud/replicad), LGPL-2.1); es wird nur für diesen Export geladen.
