# Projektstruktur

Ausgelagert aus CLAUDE.md am 2026-12-10. Verlauf und Messungen: `docs/entscheidungen.md`.

## Projektstruktur

```
src/
  main.jsx, App.jsx        — Einstieg; App: Zustand, abgeleitete Geometrie (useMemo), Layout
  horn-math.js             — gesamte Geometrie-Mathematik, rein funktional
  simulation.js            — 1D-Akustik (Webster, Transfermatrizen, Treiber, Abstrahlung), rein funktional, SI; Rechenkern der App: createSimulationEngine
  simulation.worker.js     — Web Worker: Frequenzgang abseits des Haupt-Threads (useSimulation in hooks.js)
  rim.js                   — Mundabschluss der Wand bei Radialhorn und rundem Horn (rimDelta, rimEnd): senkrecht zur Wand, Mundebene oder Winkel zur Mundebene
  profiles.js              — Profilkurven r(z) vom Hals zur Mundebene (exponentiell, Hypex, Konus, Hyperbel/OS, Traktrix, Traktrix + gerade Wand): makeCurve, je Achse der ovalen Bauform; rein funktional
  horn-mesh.js             — 3D-Körper (Luftvolumen und Schale) als strukturierte Flächengitter
  ellipse-mesh.js          — Radialhorn mit elliptischem Querschnitt (crossShape "ellipse"): Ellipse in der Wellenfront, Luftkörper und Schale als Gitter in vier Vierteln (ellipsePoints, buildEllipseHornGeometry, buildEllipseShellGeometry, ellipseFlangeLayout)
  oval.js                  — ovale und rechteckige Bauform (zwei Profilkurven): ovalSolution, Eckradius (boxRadius), Wellenfrontfläche (ovalWavefront, crossSectionOval, ovalMouthArea), curvesOf; reine Rechnung, Lösung klonbar
  mouth-flange.js          — Mundflansch (rund, oval, rechteckig): Umriss, Lochbild, Senkungen, Flächen
  oval-mesh.js             — ovale und rechteckige Bauform: Luft, Schale und Flansch als Flächengitter in vier Vierteln um die Achse; Querschnitt aus sectionOf
  round-mesh.js            — rundes Horn (Rotationskörper): Luftvolumen, Schale, Flansch, Rippen als Flächengitter in vier Vierteln um die Achse; bodies.js wählt nach s.round zwischen horn-mesh.js und round-mesh.js (buildAir, buildShell, layoutFlange)
  mesh-buffers.js          — 3D-Netz als Float32-Puffer je Sektion (für den Worker)
  mesh.worker.js           — Web Worker: baut das 3D-Netz abseits des Haupt-Threads
  geometry.js              — Rechenkern der abgeleiteten Geometrie (Grenzen, Lösung, Verrundung, Übergang, Flansch, Schalen-Umrisse) mit Zwischenspeichern je Stufe
  geometry.worker.js       — Web Worker: führt den Rechenkern aus (useGeometry in hooks.js)
  volume.js                — Volumen aus den geschlossenen 3D-Netzen (Divergenzsatz): Luftvolumen, Wandmaterial (mit Flansch und Rippen), Außenkörper; computeVolumes
  volume.worker.js         — Web Worker: Volumen abseits des Haupt-Threads (useVolumes in hooks.js)
  vanes.js                 — Lamellen (senkrechte Platten entlang der Wellenfronten, ab dem Throat): Auflösung (resolveVanes: Wege, Beginn und Ende nach z / Kanalbreite), geschlossene ebene Körper je Lamelle aus dem Luftkanal (vaneBodies), Überlapp und Luftanteil für das Volumen
  vane-blockage.js         — Fläche, die Lamellen einer Wellenfront wegnehmen (vaneBlockage): Abzug für Querschnitt und Simulation, nur horn-math als Abhängigkeit
  wavefront/               — berechnete Wellenfronten (wählbar): grid.js (Gitter mit angeschnittenen Zellen), columns.js (Horn als
                             Luft/fest je Säule aus dem Luftkörper, frei stehend auch aus der Schale), laplace.js (Löser, energietreue Flächenkurve, Abschlussradius),
                             engine.js (Rechenkern), wavefront.worker.js (Web Worker, useWavefront in hooks.js)
  uncertainty.js           — Unsicherheitsband des Frequenzgangs (uncertaintyBand, uncertaintyGap); Daten: uncertainty-data.js (erzeugt)
  plate-body.js            — senkrechte Platte entlang eines Wegs als geschlossener Körper aus ebenen Flächen (plateBody, plateOutline), für STEP auch aus Regelflächen (ruledFaces, ruledCuts), Höhenabfrage gegen ein Netz (heightsAt, heightIndex), Zylinder mit Bohrung um eine beliebige Achse (cylinderBody), Rampenformen (rampShape), verrundete Querschnitte (Kehle, Kopf: profileBody, shapeRow, profileTop): gemeinsam für Lamellen, Wand- und Stützrippen
  wall-ribs.js             — Wandrippen auf Deckel und Boden (Radialhorn): Wege (resolveWallRibs: Längs-, Quer-, Abzweigrippen, Zylinder), Körper (wallRibBodies), Umrisse für Zeichnung/DXF/PDF (wallRibOutlines), Prüfung der Knoten (checkRibNodes)
  mantle-ribs.js          — Wandrippen der übrigen Bauformen (Oval, Rechteck, Rund, Radial-Ellipse) auf dem Mantel: Längsrippen unter Winkeln, Ringe (Wellenfront/eben), Zylinder an Kreuzungen (resolveMantleRibs, mantleRibBodies, mantleRibSpec, checkMantleLong, spreadMantleLong, rayIndex); Mantel je Bauform: ovalMantle (oval-mesh.js), roundMantle (round-mesh.js), ellipseMantle (ellipse-mesh.js)
  rib-corner.js           — Rippen auf der gerundeten Außenkante (runder Throat, Mundecken): Zeilen um den Mittelpunkt der Rundung, Enden, Rampen entlang der Fläche
  flank-ribs.js           — seitliche Wandrippen (Seitenwände, beide Seiten): Längsrippen hochkant auf einem Anteil der Wandhöhe, Querrippen mit Eckbogen am freien Ende, eigene Rampen und Zylinder an Kreuzungen (resolveFlankRibs, flankRibBodies, flankOutlines); Achsenstellen der Querrippen (crossAxes); den Ring der verbundenen Deckel-Querrippen baut wall-ribs.js (ringOf)
  flange-round.js          — Randverrundung der Throat-Flanschplatte: wirksamer Radius (flangeRounds), auch für den STEP-Bau aus den Formeln
  flange-ribs.js           — Stützrippen am Flansch: Schnitt mit dem Außenkörper, ein geschlossener Körper je Rippe, Überlapp für das Volumen
  edge-limit.js            — gerundete Längskanten des Radialhorns: Ausrundung der Kehle am Aufweitungsbeginn (kleinstes R mit
                             glatter Rundung, Füllhöhe ≤ FILL_MAX), größter Kantenradius; Bausteine innerSide, kehleArc für brep/kanten.js
  wall-advice.js           — Wandstärke-Empfehlung: Plattenmechanik (Kasten mit starren Ecken), Werkstoffe, Ampel; rein funktional
  theme.js                 — Farben (UI, COLOR), Schrift, SVG-Stile, Raumecken-Strichmuster, GLOBAL_CSS
  fonts.js                 — eingebettete Schrift DM Mono (@font-face aus assets/fonts/, OFL 1.1)
  i18n.js, locales/        — Sprachen der Oberfläche (de.js = Referenz, en.js), useT, translate
  utils.js                 — linspace, clamp, svgPath, niceTicks
  components/Updates.jsx   — Karte „Updates“ und Rückfrage vor dem Installieren (nur Desktop-App; Rust: check_update, install_update)
  hooks.js                 — useSize, useZoomPan, usePersistentState, usePersistentRecord, useThrottledValue, useGeometry, useSimulation, useVolumes (gemeinsam: useLatestWorker), useUndo
  settings.js              — gespeicherte Einstellungen (localStorage, je Wert geprüft gegen den Standard: checkSetting); Desktop-App zusätzlich als Datei (initSettings, siehe Architektur)
  project.js               — Projektdateien (*.radialhorn.json): DESIGN_DEFAULTS, buildProject, parseProject; neue Entwurfswerte mit Standard = bisheriges Verhalten in ADDED_LATER eintragen (fehlen in älteren Dateien still)
  history.js               — Verlauf für Rückgängig/Wiederherstellen (rein funktional, Schnappschüsse als JSON-String)
  components/
    ui.jsx                 — Card, Group, Slider, Toggle, SegmentedButtons, Button, Stat, Note, Warn, ZoomControls, FullscreenPanel, ArrowMarker
    Dim.jsx                — Bemaßungen Dim (waagerecht/senkrecht) und DimAligned (schräg); welche Maße es gibt und ihre Lagen: src/dim-layout.js
    Draufsicht.jsx, Seitenriss.jsx, Querschnitt.jsx — 2D-Ansichten und Diagramm
    ProfilAchse.jsx        — Profil einer Achse der ovalen Form (horizontal / vertikal), mit Hals-/Mundmaßen und -winkeln, Zoom/Verschieben wie Draufsicht und Seitenriss
    section-cut.js         — Schnittebenen der 3D-Ansicht (Ebenen, Ausdehnung, Schnittflächen über Stencil)
    Ansicht3D.jsx          — 3D-Ansicht (three.js, OrbitControls, Netz aus dem Worker, Zeichnen nur bei Bedarf)
    WallRibsCard.jsx       — Karte „Wandrippen“ (Längs-, Querrippen, Knoten mit Abzweigen und Zylindern)
    MantleRibsCard.jsx     — Karte „Wandrippen“ der übrigen Bauformen (Längsrippenliste, Ringe, Zylinder; teilt Ramps/Edges/MmSlider mit WallRibsCard)
    FlanschSchnitt.jsx     — Schnittfläche des Throat-Flanschs (Draufsicht, Seitenriss; Kontur: flangeSectionOutline)
    WandSchnitt.jsx        — Schnittfläche der Schale (Wandstärke) in Draufsicht und Seitenriss
    Frequenzgang.jsx       — SPL und elektrische Impedanz über log f (Simulation), Phase zuschaltbar
  brep/                    — STEP aus den Formeln („Formel statt Netz“, Review 2026-12; rund, oval, rechteckig, Radialhorn, Throat-Flansch, Lamellen, Wandrippen): rippenseiten.js (Seitenflächen gekippter Rippen), formen.js (Kurvenformeln:
                             Traktrix, Übergang, Mundkante nach rim.js; ohne OpenCascade), kern.js (createKit(oc): Kurven, Booleans,
                             fitForm, Versatz aus der Formel, STEP schreiben/zurücklesen, Mundflansch), rund.js (Schale und Luftvolumen
                             des runden Horns), flaeche.js (createSurfaces(kit): Anpassung von Flächen
                             an die Formel, Nähen, Strahlen), huelle.js (Hülle aus einem Querschnitt: Wand, Throat, Mundabschluss,
                             Mundflansch, Luftvolumen), quer.js (Querschnitte oval und rechteckig), radial.js (Radialhorn:
                             Draufsicht ∩ Höhenkörper, Schale und Luftvolumen), kanten.js (gerundete Längskanten des Radialhorns:
                             Kugelbahn und Streifen aus den Formeln – edgePlan –, Flächen, Nähen, Luft abziehen), morph.js (runder Throat des Radialhorns,
                             Luftvolumen: Rundung in den Zeilen – morphPlan, rowPoint –, Streifen, Nähen; genähte scharfe Schale nach Höhenlinien – shellPlan,
                             buildRadialSewnShell; äußere Rundung am runden Throat – morphTurn), kehle.js (Außenwand am runden Throat: Kehle am
                             Beginn des steigenden Deckels ausgerundet), schalennaht.js (wo die ungeteilte Wandfläche am Throat endet: abseits der Rippen), oberseiten.js (Oberseite an der Kreuzung gekippter Rippen als eine Fläche), flansch.js (Throat-Flansch, alle Bauformen), lamellen.js (Lamellen: Weg aus
                             den Wandformeln, Grundriss mit Knick und Spitzen), wandrippen.js (Wandrippen auf Deckel/Boden des
                             Radialhorns, senkrecht und gekippt; deckGeometry ohne OpenCascade, withWallRibs), zylinder.js (Zylinder der Wandrippen als Formel), wandrippen-rundung.js (Querrippen
                             auf der gerundeten Außenkante am runden Throat, ohne OpenCascade), enthalten.js (steckt ein Teil ganz im Körper, an Netzen), wandrippen-rampen.js (Rampen der
                             Deckelrippen: angepasste Flächen, deckRamps ohne OpenCascade, withDeckRamps), seitenrippen.js (Seitenrippen auf der
                             genähten Schale: Längsrippen als angepasste Flächen, Querrippen als exaktes Profil – flankGeometry, flankRibSolids,
                             flankRibsCovered), export.js (brepUncovered, buildBody, brepStep mit
                             Sicherung, buildStep/checkStep: Prüfung am zurückgelesenen STEP in frischer Instanz, brepStl: STL aus dem geprüften STEP vernetzt, brepInput für den Worker), pruefung.js (Strahlprüfung gegen die Formel: dicht in den Tests,
                             dünn im Export – formCheck)
  export/
    step-fuse.js           — Körper im STEP zu einem vereinen (OpenCascade-Wasm, reine Funktion fuseStepBodies(oc, step)); step-fuse.worker.js lädt das Wasm (nur beim Export) und vereint oder baut aus den Formeln (brep/: STEP oder STL-Dreiecke), step-fuse-client.js startet den Worker
    bspline.js             — kubische B-Spline-Interpolation für DXF-SPLINEs
    dxf.js                 — DXF-Writer (buildDXF) und Export – immer alle Kurven und Punkte (ALL_LAYERS), je Layer
    pdf.js                 — PDF-Datenblatt (buildDatasheet) und Export
    stl.js                 — STL-Export (binär) von Luftvolumen bzw. Schale
    csv.js                 — CSV-Export des Frequenzgangs
    download.js            — Speichern: „Speichern unter“-Dialog (showSaveFilePicker, Chromium/WebView2), sonst Download
  *.test.js                — Vitest, neben dem getesteten Modul
  mesh-check.js            — Netzprüfung (edgeCheck, bodiesOf, meshDefects): Tests und STL-/STEP-Export aus dem Netz
  test-helpers.js          — gemeinsame Hilfen der Tests (edgeCheck aus mesh-check.js, signedVolume, trianglesOf); kein Test
validation/                — Prüfcode und Referenzdaten außerhalb der App (README.md)
  hornresp/                — Abgleich mit Hornresp: faelle.js (Fälle, einzige Quelle), modell.js (Hornresp-Konventionen),
                             hornresp-<Fall>.csv (Referenzdaten mit Herkunftskopf), hornresp.test.js, referenz.js → referenz.md,
                             import.js (Export → Referenzdatei)
  wellenfront/               — Studie zu den Wellenfronten: 3D-Referenz (fdtd.js, vergleich3d.js, Fälle: faelle3d.js), unsicherheit.js
                             (erzeugt das Unsicherheitsband aus referenzen.json), etappen/ (Referenz bis 6 kHz in Etappen, README.md dort)
  prototyp/                — Prototyp „Formel statt Netz“ (STEP-Körper aus den Formeln in OpenCascade, nicht in der App): kern.mjs (OCC, Prüfungen,
                             Mundflansch), flaeche.mjs (exakte Tensorflächen, Interpolation, Strahlprüfung), huelle.mjs (Hülle aus einem
                             Querschnitt: Außenwand als Versatz, Mundabschlüsse), form-<Bauform>.mjs (rund, radial, oval, rechteck, rippen),
                             wand-traktrix.mjs, lauf.mjs (alt gegen neu); erzeugte STEP-Dateien in out/ (nicht im Repository)
```
