// Radialhorn-Konfigurator: Parameter in der Seitenleiste, Draufsicht und Seitenriss rechts.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  hasThroatSection, throatAngle, CURVES, makeProfile, lengthOffset,
  mouthArea, verticalMouthAngle, frequencyEstimates, maxMouthRound,
} from "./horn-math.js";
import { COLOR, FONT, SIDEBAR_WIDTH, UI } from "./theme.js";
import {
  Button, Card, Group, Note, Slider, Toggle, SegmentedButtons, Stat, Warn, FullscreenPanel, Toast,
} from "./components/ui.jsx";
import { Draufsicht } from "./components/Draufsicht.jsx";
import { Seitenriss } from "./components/Seitenriss.jsx";
import { Querschnitt } from "./components/Querschnitt.jsx";
import { ProfilAchse } from "./components/ProfilAchse.jsx";
import { PROFILE_FAMILIES, PROFILE_INPUTS } from "./profiles.js";
import { OVAL_RIM_MODES } from "./oval.js";
import { MOUTH_HOLE_MODES } from "./mouth-flange.js";
import { Ansicht3D } from "./components/Ansicht3D.jsx";
import { Frequenzgang } from "./components/Frequenzgang.jsx";
import { uncertaintyGap } from "./uncertainty.js";
import { UNCERTAINTY_HORNS } from "./uncertainty-data.js";
import { useGeometry, usePersistentRecord, usePersistentState, useSimulation, useThrottledValue, useUndo, useVolumes, useWavefront } from "./hooks.js";
import { GEOMETRY_KEYS, FLARE_MIN_SPAN, exportDesign } from "./geometry.js";
import { VANE_START_MODES, VANE_END_MODES, VANE_STAGE_MODES, vaneRanges, vaneValue } from "./vanes.js";
import { WallRibsCard } from "./components/WallRibsCard.jsx";
import { MantleRibsCard } from "./components/MantleRibsCard.jsx";
import { UpdatesCard } from "./components/Updates.jsx";
import { LANGUAGES, LanguageContext, detectLanguage, translate } from "./i18n.js";
import { clearSettings } from "./settings.js";
import { DESIGN_DEFAULTS as D, ProjectError, buildProject, checkDesignValue, parseProject, projectFileName } from "./project.js";
import { downloadFile } from "./export/download.js";
import { version as APP_VERSION } from "../package.json";
import { exportDXF, ALL_LAYERS } from "./export/dxf.js";
import { exportPDF } from "./export/pdf.js";
import { exportSTL } from "./export/stl.js";
import { exportSTEP } from "./export/step.js";
import { exportCSV } from "./export/csv.js";
import { airAt, logFrequencies, PLACEHOLDER_DRIVER, phaseWithoutDelay } from "./simulation.js";
import { CUSTOM, MATERIAL_KEYS, materialOf, wallAdvice } from "./wall-advice.js";
import { clamp } from "./utils.js";

// Gängige Austrittsdurchmesser von Kompressionstreibern; 1,4" wird mit 35,5 mm angegeben (Herstellerangabe)
const THROAT_SIZES = [
  { label: '1"',          diameter: 25.4 },
  { labelKey: "throat.size14", diameter: 35.5 },
  { label: '2"',          diameter: 50.8 },
];
const THROAT_CUSTOM = "custom";                   // Knopf „Eigene“: Durchmesser frei über den Regler
const THROAT_RANGE = { min: 10, max: 150 };       // [mm]
const SIM_FREQS = logFrequencies(20, 20000, 24);
const MOUTH_OPTIONS = ["auto", "4pi", "2pi", "pi", "pi/2"];
const MOUTH_LABELS = { "4pi": "4π", "2pi": "2π", "pi": "π", "pi/2": "π/2" };
const isPlaceholder = d => Object.keys(PLACEHOLDER_DRIVER).every(k => d[k] === PLACEHOLDER_DRIVER[k]);

const formatHz = f => f >= 1000 ? (f / 1000).toFixed(2) + " k" : f.toFixed(0);

export default function App() {
  const [langSetting, setLang] = usePersistentState("sprache", detectLanguage());
  const lang = langSetting in LANGUAGES ? langSetting : "de";
  const t = useMemo(() => (key, params) => translate(lang, key, params), [lang]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  // Entwurfswerte (project.js: DESIGN_DEFAULTS): je Wert gespeichert und geprüft; dieselben Werte gehen in Projektdatei und Verlauf
  const [designValues, set, applyDesign] = usePersistentRecord(D, (key, value) => checkDesignValue(key, value).value);
  const {
    hornShape, boxCorner, throatDiam, throatCustom: throatCustomOn, morphOn, mouthRoundOn, mouthRoundR, openingAngle, L, Lt, roundAngle, roundL, roundLt, ovalL, ovalHFamily, ovalHMouth, ovalHAngle, ovalHLt, ovalHT, ovalVFamily, ovalVMouth, ovalVAngle, ovalVLt, ovalVT, ovalRimMode, ovalRimAngle, rimMode, rimAngle, crossShape, flareMode, flareZ, dw, dh, hMouth, curve, hypexT, showRaumecke, showWandstaerke, wandstaerke, filletOn, filletR, clothoidOn, clothoidLength, arcOn, arcRadius, filletClothoidOn, filletClothoidLength, edgeOn, edgeR, flangeOn, flangeT, holeCount, holeD, holeAngle, ribsOn, ribThickness, ribLength, ribTaperOn, ribEndRim, ribEndTip, ribHeadR, ribRootR, vanesOn, vaneCount, vaneThickness, vaneStartMode, vaneStart, vaneEndMode, vaneEnd, vaneTipStart, vaneTipEnd, vaneTipLength, vaneStagger, vaneStages, vaneStagesAuto, vaneStageMode, vaneStageChannel, vaneStageZ1, vaneStageZ2, vaneStageZ3, mouthFlangeOn, mouthFlangeT, mouthFlangeW, mouthFlangeR, mouthHoleMode, mouthHolesX, mouthHolesY, mouthHoles, mouthHoleAngle, mouthHoleD, mouthHoleEdge, mouthSinkOn, mouthSinkD, roundOn, roundR, wallMaterial, wallE, wallRho, wallLimit, stepFuse, abstrahlung: simMouth, areaMethod, mouthMount, simTemp, driver,
  } = designValues;
  const round = hornShape === "round";                     // Bauform rund: Rotationskörper (kein Höhenprofil, keine Raumecke)
  const boxShape = hornShape === "box";                    // Bauform rechteckig: Rechteck mit gerundeten Ecken aus denselben zwei Profilen
  const oval = hornShape === "oval" || boxShape;           // Formen aus zwei Profilkurven (oval.js): oval und rechteckig
  const radial = hornShape === "radial";
  // Eigene Halsgröße: gewählt oder ein gespeicherter Durchmesser, den es als Knopf nicht (mehr) gibt (z. B. früher 3")
  const throatCustom = throatCustomOn || !THROAT_SIZES.some(th => th.diameter === throatDiam);
  const selectThroat = v => {
    set.throatCustom(v === THROAT_CUSTOM);
    if (v !== THROAT_CUSTOM) set.throatDiam(v);
  };
  // Rundes Horn: eigene Werte für Winkel, Länge und Traktrix-Länge (andere Bedeutung als beim Radialhorn: kein Winkelsektor in
  // der Raumecke, L ab dem Throat); beim Umschalten der Bauform bleiben beide Sätze erhalten
  const ellipse = radial && crossShape === "ellipse";   // Radialhorn mit elliptischem Querschnitt (in der Wellenfront)
  const box = radial && !ellipse;                        // Radialhorn mit Rechteckquerschnitt: Eckverrundungen, Kanten, Lamellen
  // Mundabschluss der Wand: die ovale Form hat eigene Werte (Standard: Mundebene), Radialhorn und rundes Horn teilen sich einen Satz (Standard: senkrecht zur Wand)
  const rimSel = oval ? { mode: ovalRimMode, setMode: set.ovalRimMode, angle: ovalRimAngle, setAngle: set.ovalRimAngle } : { mode: rimMode, setMode: set.rimMode, angle: rimAngle, setAngle: set.rimAngle };
  const [pdfDimensions,   setPdfDimensions]   = usePersistentState("pdfBemassung", true);
  const [simOn,           setSimOn]           = usePersistentState("simOn", false);
  // Abstrahlung: "auto" = π in der Raumecke (zwei Wände; Boden/Decke bei Ohrhöhe im Arbeitsbereich
  // zu weit weg), sonst 2π
  const mouth = simMouth === "auto" ? (radial && showRaumecke ? "pi" : "2pi") : simMouth;   // Raumecke hat nur das Radialhorn
  const [simPhase,        setSimPhase]        = usePersistentState("simPhase", false);
  const [simNoDelay,      setSimNoDelay]      = usePersistentState("simNoDelay", false);
  const [simBand,         setSimBand]         = usePersistentState("simBand", false);
  const setDriverValue = key => v => set.driver(d => ({ ...d, [key]: v }));
  // L beginnt mit Raumecke an der Hut-Spitze, ohne am Flansch (dh + dw/2 davor): beim
  // Umschalten wird L mit umgerechnet, das Horn bleibt dasselbe
  const toggleRaumecke = on => {
    set.L(l => l + lengthOffset(dw, dh, !on) - lengthOffset(dw, dh, on));
    set.showRaumecke(on);
  };

  // Rückgängig/Wiederherstellen über alle Entwurfswerte (wie die Projektdatei; Ansichten und
  // Anzeige-Schalter nicht). Öffnen einer Projektdatei ist ein Schritt.
  const history = useUndo(designValues, applyDesign);
  const [projectStatus, setProjectStatus] = useNotice(5000);   // Meldung zum Öffnen einer Projektdatei
  const [notice, setNotice] = useNotice(6000);                 // Rückmeldung nach jedem Speichern/Export (sonst merkt man nicht, ob es geklappt hat)
  // conflictNote: Export mit Flansch – Hinweis auf Bohrungen im Konflikt mit der Schale ("3d" | "dxf" | "pdf")
  const reportSave = async (run, conflictNote = null) => {
    try {
      const r = await run();
      const saved = r.status === "cancelled" ? { kind: "info", text: t("save.cancelled") }
        : r.status === "opened" ? { kind: "ok", text: t("save.printOpened") }
        : { kind: "ok", text: t(r.status === "downloaded" ? "save.downloaded" : r.html ? "save.savedHtml" : "save.saved", { name: r.name }) };
      const n = conflictNote && r.status !== "cancelled" ? flange?.invalidHoles ?? 0 : 0;
      // STEP, STL: Weg des Körpers (aus den Formeln, aus dem Netz mit Grund, Rückfall nach Fehlschlag)
      if (r.brep?.used) saved.text = `${saved.text} · ${t("export.brepUsed")}`;
      if (r.brep?.why) saved.text = `${saved.text} · ${t("export.brepUncovered", { why: r.brep.why.map(k => t("export.brepWhy." + k)).join(", ") })}`;
      if (r.brep?.failed) { saved.kind = "warn"; saved.text = `${saved.text} · ${t("export.brepFailed", { msg: r.brep.failed })}`; }
      if (r.warning) { saved.kind = "warn"; saved.text = `${saved.text} · ${t("export.fuseFailed", { msg: r.warning })}`; }
      // STL, STEP aus dem Netz: Netz fehlerhaft (meshDefects) – gespeichert, aber gewarnt
      if (r.defects && r.status !== "cancelled") {
        saved.kind = "warn";
        saved.text = `${saved.text} · ${t("export.meshDefects", { list: r.defects.map(x => [
          x.open && t("export.meshOpen", { n: x.open }), x.flipped && t("export.meshFlipped", { n: x.flipped }), x.inverted && t("export.meshInverted"),
        ].filter(Boolean).join(", ")).join("; ") })}`;
      }
      setNotice(n > 0 ? {
        kind: "warn",
        text: `${saved.text} · ${conflictText(n)}${conflictNote === "3d" ? ", " + t("export.conflict3d") : conflictNote === "dxf" ? ", " + t("export.conflictDxf") : ""}`,
      } : saved);
    } catch (err) {
      setNotice({ kind: "error", text: t("save.error", { msg: err?.message ?? String(err) }) });
    }
  };
  // Fortschritt des STEP-Exports (Aufbau, Vereinen im Worker); die Meldung zählt die vergangene Zeit selbst weiter (since),
  // das Vereinen meldet sich nur je Gruppe. Die Abschlussmeldung von reportSave ersetzt sie
  const stepProgress = () => {
    const since = Date.now();
    return ({ phase, done, total }) => setNotice({ kind: "progress", since, progress: phase === "fuse" && total > 0 ? done / total : null,
      text: t("export.progress." + phase, { done, total }) });
  };
  const conflictText = n => n === 1 ? t("export.conflictOne") : t("export.conflictMany", { n });
  const saveProject = () => {
    setProjectStatus(null);
    reportSave(() => downloadFile(buildProject(designValues, { appVersion: APP_VERSION }), projectFileName(designValues), "application/json"));
  };
  const openProject = async file => {
    try {
      const { design, invalid, missing, newer } = parseProject(await file.text());
      applyDesign(design);
      const replaced = [...invalid, ...missing];
      const notes = [
        newer && t("project.newer"),
        replaced.length > 0 && t(replaced.length === 1 ? "project.defaultsOne" : "project.defaults", { n: replaced.length, keys: replaced.join(", ") }),
      ].filter(Boolean);
      setProjectStatus(notes.length
        ? { kind: "warn", text: [t("project.opened", { name: file.name }), ...notes].join(" ") }
        : { kind: "ok", text: t("project.opened", { name: file.name }) });
    } catch (e) {
      setProjectStatus({ kind: "error", text: t(e instanceof ProjectError ? "project.error." + e.code : "project.error.read") });
    }
  };

  // Regler reagieren sofort; Rechnung und Ansichten folgen gedrosselt (useThrottledValue): beim
  // Ziehen laufend mit dem jeweils neuesten Wert, mit Pausen für die Eingabe dazwischen. Alles
  // Abgeleitete hängt deshalb an p, nicht am Live-Zustand; die Ansichten sind memo und rendern
  // nur, wenn sich p auswirkt.
  const live = useMemo(() => ({
    ...designValues, openingAngle: round ? roundAngle : openingAngle, L: round ? roundL : L, Lt: round ? roundLt : Lt, simOn, mouth,
  }), [designValues, round, roundAngle, openingAngle, roundL, L, roundLt, Lt, simOn, mouth]);
  const p = useThrottledValue(live);
  // Abgeleitete Geometrie im Web Worker (geometry.js, useGeometry): beim Ziehen rechnet der
  // Haupt-Thread nicht, er zeichnet nur. Jede Stufe rechnet dort nur neu, was der Regler betrifft;
  // unveränderte Teile behalten ihr Objekt (memo/useMemo dahinter bleiben wirksam). g = die
  // Reglerwerte, zu denen das Ergebnis gehört – Ansichten und Exporte nehmen sie statt p, damit
  // Werte und Geometrie immer zusammenpassen, auch während der Worker noch rechnet.
  const geoKey = JSON.stringify(GEOMETRY_KEYS.map(k => p[k]));
  const geoParams = useMemo(() => Object.fromEntries(GEOMETRY_KEYS.map(k => [k, p[k]])), [geoKey]);   // eslint-disable-line react-hooks/exhaustive-deps -- p über geoKey
  const geo = useGeometry(geoParams);
  const g = geo.params;
  const rt = g.throatDiam / 2;
  const {
    s, fillet, morph, flange, mouthFlange, vanes, wallRibs, shellOuter, shellCut, wall, edge,
    LtMin, LtMax, LtClamped, LtMinClothoid, LMaxRaumecke, Lmin, Lmax, LClamped, warnings,
  } = geo.values;
  // Profil als Funktion (nicht übertragbar): hier aus s und Verrundung, billig
  const profile = useMemo(() => s && makeProfile(s, rt, g.hMouth, g.curve, g.hypexT, fillet), [s, rt, g.hMouth, g.curve, g.hypexT, fillet]);
  // Berechnete Wellenfronten (wavefront/, wählbar): Flächenkurve aus einer 3D-Laplace-Rechnung statt der angenommenen Bögen. Bis das
  // Ergebnis zur aktuellen Geometrie da ist, gilt die angenommene Kurve. Mit Lamellen nicht möglich.
  const corners = Boolean(s && g.showRaumecke && !s.round && !s.oval);
  const wantWave = Boolean(s) && p.areaMethod === "computed" && !vanes?.ok;
  // Aufstellung der Rechnung: Raumecke (Karte „Aufstellung“), sonst am Mund Schallwand oder frei stehend. Der Raumwinkel folgt daraus.
  const mount = corners ? "corner" : p.mouthMount;
  const waveMouth = { corner: "pi", baffle: "2pi", free: "4pi" }[mount];
  // frei stehend zählen auch die Wand und der Treiber hinter dem Hals
  const freeParts = mount === "free" ? [wall, g.dw, g.dh] : null;
  const waveKey = JSON.stringify([geo.versions.s, geo.versions.fillet, geo.versions.morph, rt, g.hMouth, g.curve, g.hypexT, mount, freeParts]);
  const waveInput = useMemo(() => wantWave ? {
    key: waveKey, mount,
    geometry: { s, rt, hMouth: g.hMouth, curve: g.curve, hypexT: g.hypexT, fillet, morph, ...(freeParts && { wall, driver: { dw: g.dw, dh: g.dh } }) },
  } : null, [waveKey, wantWave]);   // eslint-disable-line react-hooks/exhaustive-deps -- Geometrie über waveKey
  const wave = useWavefront(waveInput);
  const simWave = wave?.curve ?? null;
  const radiation = wantWave ? waveMouth : p.mouth;   // Raumwinkel des Frequenzgangs
  const bandGap = uncertaintyGap({ vanes: Boolean(vanes?.ok), mouth: radiation });   // warum es kein Unsicherheitsband gibt
  // 1D-Simulation (Webster, Transfermatrizen) – nur bei eingeschaltetem Frequenzgang, im Web Worker
  // (useSimulation): beim Ziehen folgt die Kurve laufend, der Haupt-Thread zeichnet nur. S(x) hängt
  // nur an der Geometrie (geoKey aus den Versionen der Stufen): Treiber, Abstrahlung und Temperatur
  // rechnen dort nur die Kette neu.
  const simGeoKey = JSON.stringify([geo.versions.s, geo.versions.fillet, geo.versions.morph, geo.versions.vanes, rt, g.hMouth, g.curve, g.hypexT]);
  const simInput = useMemo(() => s && p.simOn ? {
    geoKey: simGeoKey, geometry: { s, rt, hMouth: g.hMouth, curve: g.curve, hypexT: g.hypexT, fillet, morph, vanes },
    temp: p.simTemp, mouth: radiation, driver: p.driver, freqs: SIM_FREQS, wave: simWave,
  } : null, [simGeoKey, p.simOn, p.simTemp, radiation, p.driver, simWave]);   // eslint-disable-line react-hooks/exhaustive-deps -- Geometrie über simGeoKey
  const sim = useSimulation(simInput);
  // Angezeigtes (und als CSV exportiertes) Ergebnis: Phase wahlweise ohne die Laufzeit durch Kammer und Horn
  const simResult = useMemo(() => sim && (simNoDelay
    ? { ...sim.result, phase: phaseWithoutDelay(sim.result.f, sim.result.phase, sim.delay) }
    : sim.result), [sim, simNoDelay]);

  // Volumen aus den geschlossenen 3D-Netzen, im Web Worker (useVolumes); hängt nur an der Geometrie
  const volKey = JSON.stringify([geo.versions.s, geo.versions.fillet, geo.versions.morph, geo.versions.flange, geo.versions.vanes, geo.versions.wallRibs, rt, g.hMouth, g.curve, g.hypexT, wall, edge]);
  const volInput = useMemo(() => s ? {
    s, rt, hMouth: g.hMouth, curve: g.curve, hypexT: g.hypexT, fillet, morph, wall, flange, edgeR: edge, vanes, wallRibs,
  } : null, [volKey]);   // eslint-disable-line react-hooks/exhaustive-deps -- Geometrie über volKey
  const volumes = useVolumes(volInput);
  // Wandstärke-Empfehlung: reine Rechnung (wall-advice.js, ≈ 3 ms), gilt für die Schale; Luftsteifigkeit bei der Simulationstemperatur
  const airK = useMemo(() => { const air = airAt(p.simTemp); return air.rho * air.c ** 2; }, [p.simTemp]);
  const advice = useMemo(() => s && profile
    ? wallAdvice({ s, profile, morph, material: materialOf(wallMaterial, wallE, wallRho), K: airK, tMM: wall > 0 ? wall : null, nuMax: wallLimit })
    : null, [s, profile, morph, wallMaterial, wallE, wallRho, airK, wall, wallLimit]);
  // Lamellen: Maße für die Regler. Beim Wechsel der Betriebsart bleibt die Lamelle dieselbe – der Wert wird umgerechnet.
  const vaneLimits = s && radial ? vaneRanges(s, vaneCount, vaneThickness) : null;
  const vaneModeValue = (mode, r) => Math.round(vaneValue(s, vaneCount, vaneThickness, mode, r));
  const changeVaneStartMode = mode => { if (vanes) set.vaneStart(vaneModeValue(mode, vanes.zStart)); set.vaneStartMode(mode); };
  const changeVaneEndMode = mode => { if (vanes && mode !== "mouth") set.vaneEnd(mode === "channel" ? Math.round(vanes.channelEnd) : vaneModeValue(mode, vanes.zEnd)); set.vaneEndMode(mode); };
  const applyWallAdvice = () => { if (advice) { set.showWandstaerke(true); set.wandstaerke(advice.tRecommended); } };

  const flangeOverRaumecke = flange && g.showRaumecke && flange.diameter / 2 > g.dw / 2 + g.dh;
  const design = exportDesign(g, geo.values, profile);
  // Während eines Zugs zeigt der Regler den Live-Wert, sonst den (ggf. begrenzten) gerechneten
  const shown = (key, computed) => live[key] !== g[key] ? live[key] : computed;

  return (
    <LanguageContext.Provider value={lang}>
    <div style={{ background: UI.bg, height: "100vh", overflow: "hidden", color: UI.text, fontFamily: FONT, display: "flex" }}>

      {/* Seitenleiste */}
      <div style={{ width: SIDEBAR_WIDTH, boxSizing: "border-box", flexShrink: 0, borderRight: `1px solid ${UI.border}`, overflowY: "auto", padding: "14px 12px 12px 14px" }}>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 14, padding: "0 2px" }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 500, color: UI.accent, letterSpacing: "0.1em" }}>RADIALHORN</div>
            <div style={{ fontSize: 10, color: UI.faint, letterSpacing: "0.12em", marginTop: 2 }}>{t("app.subtitle")}</div>
          </div>
          <LanguageSwitch value={lang} onChange={setLang} label={t("app.language")} />
        </div>
        <ProjectButtons onOpen={openProject} onSave={saveProject} status={projectStatus} history={history} t={t} />

        <Card title={t("card.shape")} id="bauform" info={t(boxShape ? "shape.boxHint" : oval ? "shape.ovalHint" : round ? "shape.roundHint" : "shape.radialHint")}>
          <SegmentedButtons options={["radial", "round", "oval", "box"]} labels={{ radial: t("shape.radial"), round: t("shape.round"), oval: t("shape.oval"), box: t("shape.box") }} value={hornShape} onChange={set.hornShape} />
        </Card>

        <Card title={t("card.throat")} id="throat">
          <SegmentedButtons
            options={[...THROAT_SIZES.map(th => th.diameter), THROAT_CUSTOM]}
            labels={{ ...Object.fromEntries(THROAT_SIZES.map(th => [th.diameter, th.labelKey ? t(th.labelKey) : th.label])), [THROAT_CUSTOM]: t("throat.custom") }}
            value={throatCustom ? THROAT_CUSTOM : throatDiam} onChange={selectThroat} />
          {throatCustom && <Slider label={t("throat.diameter")} value={throatDiam} min={THROAT_RANGE.min} max={THROAT_RANGE.max} step={0.1} unit="mm" onChange={set.throatDiam} />}
          {box && <Toggle label={t("throat.morph")} checked={morphOn} onChange={set.morphOn} info={t("throat.morphHint")} />}
          {box && morphOn && morph?.r > 0 && !mouthRoundOn && <Slider label={t("throat.morphLength")} value={shown("morphLength", morph.length)} min={1} max={Math.max(1, Math.floor(morph.max))} step={1} unit="mm" onChange={set.morphLength} />}
          {box && morphOn && !mouthRoundOn && morph?.limited && <Warn>{t("warn.morphLimited", { mm: morph.length.toFixed(0) })}</Warn>}
        </Card>

        {!oval && <Card title={t("card.geometry")} id="geometrie" info={t(round ? "geometry.lengthFromThroat" : g.showRaumecke ? "geometry.lengthFromCorner" : "geometry.lengthFromFlange")}>
          <Slider label={t("geometry.openingAngle")} value={round ? roundAngle : openingAngle} min={round ? 10 : 60} max={160} step={1} unit="°" onChange={round ? set.roundAngle : set.openingAngle} />
          <Slider label={t("geometry.length")} value={shown("L", LClamped)} min={Lmin} max={Lmax} step={5} unit="mm" onChange={round ? set.roundL : set.L} />
          {warnings.raumecke && <Warn>{t("warn.cornerLimit", { mm: LMaxRaumecke.toFixed(0) })}</Warn>}
          <Slider label={t("geometry.tractrixLength")} value={shown("Lt", LtClamped)} min={LtMin} max={LtMax} step={1} unit="mm" onChange={round ? set.roundLt : set.Lt} />
          {warnings.ltMax && <Warn>{t("warn.ltMax", { mm: LtMax.toFixed(0) })}</Warn>}
          {warnings.ltFollows && <Note>{t("note.ltFollows", { mm: LtClamped.toFixed(0) })}</Note>}
          <Group title={t("geometry.blend")}>
            <SegmentedButtons options={["off", "arc", "clothoid"]} labels={{ off: t("blend.off"), arc: t("blend.arc"), clothoid: t("blend.clothoid") }}
              value={clothoidOn ? "clothoid" : arcOn ? "arc" : "off"} onChange={v => { set.clothoidOn(v === "clothoid"); set.arcOn(v === "arc"); }} />
            {clothoidOn && <Slider label={t("geometry.clothoidLength")} value={clothoidLength} min={1} max={150} step={1} unit="mm" onChange={set.clothoidLength} />}
            {arcOn && <Slider label={t("geometry.arcRadius")} value={arcRadius} min={10} max={1000} step={1} unit="mm" onChange={set.arcRadius} />}
          </Group>
          {(clothoidOn || arcOn) && warnings.clothoid === "Lt" && <Warn>{t(clothoidOn ? "warn.clothoidLt" : "warn.arcLt", { mm: LtMinClothoid.toFixed(0) })}</Warn>}
          {(clothoidOn || arcOn) && warnings.clothoid === "tooLong" && <Warn>{t(clothoidOn ? "warn.clothoidTooLong" : "warn.arcTooLong")}</Warn>}
          {arcOn && !clothoidOn && warnings.arcNone && <Warn>{t("warn.arcNone")}</Warn>}
        </Card>}

        {oval && <Card title={t(boxShape ? "card.box" : "card.oval")} id="oval" info={<>{t("oval.lengthNote")}<br />{t(boxShape ? "box.later" : "oval.later")}</>}>
          <Slider label={t("geometry.length")} value={shown("L", LClamped)} min={Lmin} max={Lmax} step={5} unit="mm" onChange={set.ovalL} />
          {(warnings.ovalProblems ?? []).map(pr => <Warn key={pr.axis}>{t("oval.axisProblem", { axis: t(pr.axis === "h" ? "oval.horizontal" : "oval.vertical"), reason: t("oval.problem." + pr.reason, { mm: Math.ceil(pr.minLength ?? 0) }) })}</Warn>)}
          <Group title={t("oval.horizontal")} first>
            <OvalAxisControls t={t} width family={ovalHFamily} setFamily={set.ovalHFamily} mouth={ovalHMouth} setMouth={set.ovalHMouth} angle={ovalHAngle} setAngle={set.ovalHAngle}
              Lt={ovalHLt} setLt={set.ovalHLt} T={ovalHT} setT={set.ovalHT} rt={rt} L={ovalL} />
          </Group>
          <Group title={t("oval.vertical")}>
            <OvalAxisControls t={t} family={ovalVFamily} setFamily={set.ovalVFamily} mouth={ovalVMouth} setMouth={set.ovalVMouth} angle={ovalVAngle} setAngle={set.ovalVAngle}
              Lt={ovalVLt} setLt={set.ovalVLt} T={ovalVT} setT={set.ovalVT} rt={rt} L={ovalL} />
          </Group>
          {boxShape && <Group title={t("box.corners")} info={t("box.cornerHint")}>
            <Slider label={t("box.corner")} value={shown("boxCorner", s?.box?.r ?? boxCorner)} min={0} max={s?.box ? Math.floor(Math.min(s.xMouth, s.yMouth)) : 400} step={1} unit="mm" onChange={set.boxCorner} />
          </Group>}
        </Card>}

        {radial && <Card title={t("card.profile")} id="profil">
          <Group title={t("profile.crossShape")} first info={t(crossShape === "ellipse" ? "profile.cross.ellipseHint" : "profile.cross.rectHint")}>
            <SegmentedButtons options={["rect", "ellipse"]} labels={{ rect: t("profile.cross.rect"), ellipse: t("profile.cross.ellipse") }} value={crossShape} onChange={set.crossShape} />
          </Group>
          <Slider label={t("profile.mouthHeight")} value={hMouth} min={Math.ceil(rt * 2)} max={600} step={1} unit="mm" onChange={set.hMouth} />
          <Group title={t("profile.flareStart")} info={t("profile.flareHint")}>
            <SegmentedButtons options={["tractrix", "z"]} labels={{ tractrix: t("profile.flare.tractrix"), z: t("profile.flare.z") }} value={flareMode} onChange={set.flareMode} />
            {flareMode === "z" && s && <Slider label={t("profile.flareZ")} value={shown("flareZ", s.zFlare ?? flareZ)} min={Math.ceil(rt)} max={Math.max(Math.ceil(rt), Math.floor(s.zApex - FLARE_MIN_SPAN))} step={1} unit="mm" onChange={set.flareZ} />}
          </Group>
          <Group title={t("profile.flareCurve")}>
            <SegmentedButtons options={CURVES} labels={Object.fromEntries(CURVES.map(c => [c, t("profile." + c)]))} value={curve} onChange={set.curve} />
            {curve === "hypex" && <Slider label={t("profile.hypexT")} value={hypexT} min={0} max={2} step={0.05} unit="" onChange={set.hypexT} />}
          </Group>
          <Group title={t("profile.fillet")}>
            <SegmentedButtons options={["off", "arc", "clothoid"]} labels={{ off: t("blend.off"), arc: t("blend.arc"), clothoid: t("blend.clothoid") }}
              value={filletOn ? "arc" : filletClothoidOn ? "clothoid" : "off"} onChange={v => { set.filletOn(v === "arc"); set.filletClothoidOn(v === "clothoid"); }} />
            {filletOn && <Slider label={t("profile.filletRadius")} value={filletR} min={1} max={1000} step={1} unit="mm" onChange={set.filletR} />}
            {filletClothoidOn && <Slider label={t("profile.filletClothoidLength")} value={filletClothoidLength} min={1} max={600} step={1} unit="mm" onChange={set.filletClothoidLength} />}
          </Group>
          {(filletOn || filletClothoidOn) && s && !hasThroatSection(s) && <Warn>{t("warn.filletNeedsTractrix")}</Warn>}
          {warnings.rimLimited && <Warn>{t("warn.rimLimited", { deg: (s.rimLimited * 180 / Math.PI).toFixed(0) })}</Warn>}
          {warnings.flareShifted && <Warn>{t("warn.flareShifted", { mm: s.zFlare.toFixed(0) })}</Warn>}
          {fillet?.limited && <Warn>{fillet.kind === "clothoid" ? t("warn.filletClothoidLimited", { mm: fillet.length.toFixed(1) }) : t("warn.filletLimited", { mm: fillet.R.toFixed(1) })}</Warn>}
          {box && <Toggle label={t("profile.mouthRound")} checked={mouthRoundOn} onChange={set.mouthRoundOn} info={t("profile.mouthRoundHint")} />}
          {box && mouthRoundOn && <Slider label={t("profile.mouthRoundRadius")} value={mouthRoundR} min={1} max={Math.max(1, Math.floor(maxMouthRound(hMouth / 2, s?.arcR)))} step={1} unit="mm" onChange={set.mouthRoundR} />}
          {box && mouthRoundOn && morph?.mouth && morph.mouth.R < mouthRoundR && <Warn>{t("warn.mouthRoundLimited", { mm: morph.mouth.R.toFixed(0) })}</Warn>}
        </Card>}

        {radial && <Card title={t("card.driver")} id="treiber">
          <Slider label={t("driver.width")} value={dw} min={10} max={300} step={1} unit="mm" onChange={set.dw} />
          <Slider label={t("driver.depth")} value={dh} min={10} max={250} step={1} unit="mm" onChange={set.dh} />
        </Card>}

        {radial && <Card title={t("card.placement")} id="aufstellung">
          <Toggle label={t("placement.corner")} checked={showRaumecke} onChange={toggleRaumecke}
            info={t("placement.cornerHint")} />
        </Card>}

        <Card title={t("card.construction")} id="ausfuehrung">
          <Toggle label={t("construction.wall")} checked={showWandstaerke} onChange={set.showWandstaerke}
            info={t("construction.wallHint")} />
          {showWandstaerke && <>
            <Slider label={t("construction.wallThickness")} value={wandstaerke} min={1} max={100} step={1} unit="mm" onChange={set.wandstaerke} />
            {box && <Toggle label={t("construction.roundEdges")} checked={edgeOn} onChange={set.edgeOn} />}
            {box && edgeOn && <Slider label={t("construction.edgeRadius")} value={Math.min(edgeR ?? wandstaerke, wandstaerke)} min={1} max={wandstaerke} step={1} unit="mm" onChange={set.edgeR} />}
            {/* Mundflansch (ebene Mundkante) ersetzt den Mundabschluss */}
            {!radial && <Toggle label={t("construction.mouthFlange")} checked={mouthFlangeOn} onChange={set.mouthFlangeOn} info={t("construction.mouthFlangeInfo")} />}
            {!radial && mouthFlangeOn && <Group title={t("mouthFlange.title")}>
              <Slider label={t("mouthFlange.thickness")} value={mouthFlangeT} min={2} max={40} step={1} unit="mm" onChange={set.mouthFlangeT} />
              <Slider label={t("mouthFlange.width")} value={mouthFlangeW} min={3} max={100} step={1} unit="mm" onChange={set.mouthFlangeW} />
              <Slider label={t("mouthFlange.radius")} value={shown("mouthFlangeR", mouthFlange ? Math.round(mouthFlange.radius) : mouthFlangeR)} min={0} max={mouthFlange ? Math.floor(Math.min(mouthFlange.halfW, mouthFlange.halfH)) : 500} step={1} unit="mm" onChange={set.mouthFlangeR} />
              <Group title={t("mouthFlange.pattern")} info={t("mouthFlange." + mouthHoleMode + "Hint")}>
              <SegmentedButtons options={MOUTH_HOLE_MODES} labels={{ sides: t("mouthFlange.sides"), even: t("mouthFlange.even") }} value={mouthHoleMode} onChange={set.mouthHoleMode} />
              {mouthHoleMode === "sides" ? <>
                <Slider label={t("mouthFlange.holesX")} value={mouthHolesX} min={2} max={10} step={1} unit="" onChange={set.mouthHolesX} />
                <Slider label={t("mouthFlange.holesY")} value={mouthHolesY} min={2} max={10} step={1} unit="" onChange={set.mouthHolesY} />
              </> : <>
                <Slider label={t("mouthFlange.holes")} value={mouthHoles} min={0} max={24} step={1} unit="" onChange={set.mouthHoles} />
                <Slider label={t("mouthFlange.angle")} value={mouthHoleAngle} min={0} max={180} step={1} unit="°" onChange={set.mouthHoleAngle} />
              </>}
              <Slider label={t("mouthFlange.holeD")} value={mouthHoleD} min={2} max={12} step={0.1} unit="mm" onChange={set.mouthHoleD} />
              <Toggle label={t("mouthFlange.centred")} checked={mouthHoleEdge === null} onChange={on => set.mouthHoleEdge(on ? null : Math.round((mouthFlange?.edges[1] ?? mouthFlangeW / 2) * 2) / 2)} />
              {mouthHoleEdge !== null && <Slider label={t("mouthFlange.edge")} value={mouthHoleEdge} min={2} max={80} step={0.5} unit="mm" onChange={set.mouthHoleEdge} />}
              <Toggle label={t("mouthFlange.sink")} checked={mouthSinkOn} onChange={set.mouthSinkOn} info={t("mouthFlange.sinkHint")} />
              {mouthSinkOn && <Slider label={t("mouthFlange.sinkD")} value={mouthSinkD} min={3} max={25} step={0.5} unit="mm" onChange={set.mouthSinkD} />}
              </Group>
              {mouthFlange?.radiusLimited && <Note>{t("mouthFlange.radiusLimited", { mm: mouthFlange.radius.toFixed(0) })}</Note>}
              {mouthFlange?.sinkD > 0 && mouthFlange.sinkD < mouthSinkD - 1e-6 && <Warn>{t("warn.sinkLimited", { mm: mouthFlange.sinkD.toFixed(1) })}</Warn>}
              {mouthFlange?.conflicts.length > 0 && <Warn>{t("warn.mouthHoles", { n: mouthFlange.conflicts.length })}</Warn>}
              {mouthFlange && <Note>{t("mouthFlange.summary", {
                n: mouthFlange.holes.length, w: (2 * mouthFlange.halfW).toFixed(0), h: (2 * mouthFlange.halfH).toFixed(0),
                cw: Math.ceil(2 * Math.max(mouthFlange.backHalfW, (flange?.diameter ?? 0) / 2)), ch: Math.ceil(2 * Math.max(mouthFlange.backHalfH, (flange?.diameter ?? 0) / 2)),
              })}</Note>}
            </Group>}
            {(radial || !mouthFlangeOn) && <Group title={t("oval.rim.title")} info={t("oval.rim.hint." + (oval ? rimSel.mode : rimSel.mode === "angle" ? "angleMouth" : "wall"))}>
              <SegmentedButtons options={oval ? OVAL_RIM_MODES : ["wall", "angle"]} labels={{ plane: t("oval.rim.plane"), wall: t("oval.rim.wall"), angle: t("oval.rim.angle") }} value={!oval && rimSel.mode === "plane" ? "wall" : rimSel.mode} onChange={rimSel.setMode} />
              {rimSel.mode === "angle" && <Slider label={t(oval ? "oval.rim.angleLabel" : "oval.rim.angleLabelMouth")} value={rimSel.angle} min={0} max={80} step={1} unit="°" onChange={rimSel.setAngle} />}
            </Group>}
            <Toggle label={t("construction.flange")} checked={flangeOn} onChange={set.flangeOn} />
          </>}
          {/* Lamellen: auch ohne Wandstärke zu sehen (wie das Horn selbst); Export (STL, STEP) nur mit Wand */}
          {box && <Toggle label={t("construction.vanes")} checked={vanesOn} onChange={set.vanesOn} info={t("construction.vanesInfo")} />}
          {box && vanesOn && vaneLimits && <Group title={t("vanes.title")}>
            <Slider label={t("vanes.count")} value={vaneCount} min={1} max={8} step={1} unit="" onChange={set.vaneCount} />
            <Slider label={t("vanes.thickness")} value={vaneThickness} min={0.5} max={10} step={0.5} unit="mm" onChange={set.vaneThickness} />
            <SegmentedButtons options={VANE_START_MODES} labels={{ z: t("vanes.mode.z"), channel: t("vanes.mode.channel") }}
              value={vaneStartMode} onChange={changeVaneStartMode} />
            <MmRangeSlider label={t("vanes.start." + vaneStartMode)} value={vaneStart} range={vaneLimits[vaneStartMode]} onChange={set.vaneStart} />
            <SegmentedButtons options={VANE_END_MODES} labels={{ mouth: t("vanes.mode.mouth"), z: t("vanes.mode.z"), channel: t("vanes.mode.channel") }}
              value={vaneEndMode} onChange={changeVaneEndMode} />
            {/* Ende nach Kanalbreite: Bereich des Kanals zwischen den Lamellen, die dort laufen (mit Staffelung nach den Stufen) */}
            {vaneEndMode !== "mouth" && <MmRangeSlider label={t("vanes.end." + vaneEndMode)} value={vaneEnd} onChange={set.vaneEnd}
              range={vaneEndMode === "channel" && vanes?.endChannelRange ? vanes.endChannelRange : vaneLimits[vaneEndMode]} />}
            <Toggle label={t("vanes.tipStart")} checked={vaneTipStart} onChange={set.vaneTipStart} info={t("vanes.tipInfo")} />
            <Toggle label={t("vanes.tipEnd")} checked={vaneTipEnd} onChange={set.vaneTipEnd} />
            {(vaneTipStart || vaneTipEnd) && <Slider label={t("vanes.tipLength")} value={vaneTipLength} min={2} max={40} step={1} unit="mm" onChange={set.vaneTipLength} />}
            <Toggle label={t("vanes.stagger")} checked={vaneStagger} onChange={set.vaneStagger} info={vaneStartMode === "channel" ? <>{t("vanes.staggerInfo")}<br />{t("vanes.stageShared")}</> : t("vanes.staggerInfo")} />
            {vaneStagger && (() => {
              // Beginn nach Kanalbreite gilt auch für die Stufen (ein Wert für alle): eigene Betriebsart und Breite der Stufen entfallen
              const shared = vaneStartMode === "channel", byChannel = shared || vaneStageMode === "channel";
              return <>
              {!shared && <SegmentedButtons options={VANE_STAGE_MODES} labels={{ z: t("vanes.mode.z"), channel: t("vanes.mode.channel") }} value={vaneStageMode} onChange={set.vaneStageMode} />}
              {byChannel && <Toggle label={t("vanes.stagesAuto")} checked={vaneStagesAuto} onChange={set.vaneStagesAuto} info={t("vanes.stagesAutoInfo")} />}
              {!(byChannel && vaneStagesAuto) && <Slider label={t("vanes.stages")} value={vaneStages} min={1} max={3} step={1} unit="" onChange={set.vaneStages} />}
              {shared ? null : byChannel
                ? <Slider label={t("vanes.stageChannel")} value={vaneStageChannel} min={5} max={120} step={1} unit="mm" onChange={set.vaneStageChannel} />
                : [[vaneStageZ1, set.vaneStageZ1], [vaneStageZ2, set.vaneStageZ2], [vaneStageZ3, set.vaneStageZ3]].slice(0, vaneStages).map(([value, onChange], i) =>
                  <MmRangeSlider key={i} label={t("vanes.stageZ", { n: i + 1 })} value={value} range={vaneLimits.z} onChange={onChange} />)}
            </>; })()}
            {vanes?.ok && vanes.stageStarts.length > 0 && <Note>{t("vanes.staggerSummary", { total: vanes.count, base: vanes.baseCount, zs: vanes.stageStarts.map(z => z.toFixed(0)).join(" / ") })}</Note>}
            {vanes?.ok && vanes.staggerLimited && <Warn>{t("warn.vanesStaggerLimited")}</Warn>}
            {vanes?.ok && <Note>{t("vanes.summary", {
              sectors: vanes.count + 1, deg: (vanes.endAngle * 180 / Math.PI).toFixed(1), z0: vanes.atThroat ? "0" : vanes.zStart.toFixed(0), z1: vanes.zEnd.toFixed(0),
              c0: vanes.channelStart.toFixed(0), c1: vanes.channelEnd.toFixed(0),
            })}</Note>}
            {vanes && !vanes.ok && <Warn>{t("warn.vanesNone")}</Warn>}
            {vanes?.ok && (vanes.startLimited || vanes.endLimited) && <Warn>{t("warn.vanesLimited")}</Warn>}
          </Group>}
          {flange && <Group title={t("flange.title")}>
            <Slider label={t("flange.diameter")} value={shown("flangeD", Math.round(flange.diameter))} min={Math.ceil(flange.minDiameter)} max={400} step={1} unit="mm" onChange={set.flangeD} />
            {flange.limited && <Note>{t("flange.minDiameter", { mm: Math.ceil(flange.minDiameter) })}</Note>}
            {flangeOverRaumecke && <Warn>{t("warn.flangeOverCorner")}</Warn>}
            <Slider label={t("flange.thickness")} value={flangeT} min={2} max={40} step={1} unit="mm" onChange={set.flangeT} />
            <Slider label={t("flange.holes")} value={holeCount} min={0} max={12} step={1} unit="" onChange={set.holeCount} />
            {holeCount > 0 && <>
              <Slider label={t("flange.boltCircle")} value={shown("holeCircle", flange.holes.circle)} min={Math.ceil(flange.minDiameter / 2)} max={Math.floor(flange.diameter)} step={0.1} unit="mm" onChange={set.holeCircle} />
              <Slider label={t("flange.holeDiameter")} value={holeD} min={2} max={20} step={0.1} unit="mm" onChange={set.holeD} />
              <Slider label={t("flange.angle")} value={holeAngle} min={0} max={Math.round(360 / holeCount)} step={1} unit="°" onChange={set.holeAngle} />
              {flange.invalidHoles > 0 && <Warn>{flange.invalidHoles === 1 ? t("warn.holeConflictOne") : t("warn.holeConflictMany", { n: flange.invalidHoles })}</Warn>}
              <Toggle label={t("flange.ribs")} checked={ribsOn} onChange={set.ribsOn} info={t("flange.ribsHint", { n: holeCount })} />
              {ribsOn && <>
                <Slider label={t("flange.ribThickness")} value={ribThickness} min={1} max={20} step={0.5} unit="mm" onChange={set.ribThickness} />
                <Slider label={t("flange.ribLength")} value={ribLength} min={5} max={150} step={1} unit="mm" onChange={set.ribLength} />
                <Toggle label={t("flange.ribTaper")} checked={ribTaperOn} onChange={set.ribTaperOn} info={t("flange.ribTaperInfo")} />
                {ribTaperOn && <>
                  <Slider label={t("flange.ribEndRim")} value={Math.min(ribEndRim, ribThickness)} min={0.4} max={ribThickness} step={0.1} unit="mm" onChange={set.ribEndRim} />
                  <Slider label={t("flange.ribEndTip")} value={Math.min(ribEndTip, ribThickness)} min={0.4} max={ribThickness} step={0.1} unit="mm" onChange={set.ribEndTip} />
                </>}
                <Group title={t("flange.ribEdges")} info={t("flange.ribEdgesInfo")}>
                  <Slider label={t(ribHeadR >= ribThickness / 2 ? "wallRibs.headRFull" : "wallRibs.headR")} value={Math.min(ribHeadR, ribThickness / 2)} min={0} max={ribThickness / 2} step={0.25} unit="mm" onChange={set.ribHeadR} />
                  <Slider label={t("flange.ribRootR")} value={ribRootR} min={0} max={20} step={0.5} unit="mm" onChange={set.ribRootR} />
                </Group>
              </>}
            </>}
            <Toggle label={t("flange.round")} checked={roundOn} onChange={set.roundOn} info={t("flange.roundHint")} />
            {roundOn && <Slider label={t("flange.roundRadius")} value={roundR} min={0.5} max={10} step={0.5} unit="mm" onChange={set.roundR} />}
          </Group>}
        </Card>

        {box && s && <WallRibsCard v={designValues} set={set} ribs={wallRibs?.mantle ? null : wallRibs} wall={wall} zMouth={s.zApex} capAuto={g.hMouth / 2 + wall} capMin={rt + wall} stats={volumes?.wallRibs} t={t} />}
        {(s?.oval || s?.round || s?.ellipse) && <MantleRibsCard v={designValues} set={set} ribs={wallRibs?.mantle ? wallRibs : null} wall={wall} L={wallRibs?.mantle ? wallRibs.L : s.oval ? s.L : s.zApex} stats={volumes?.wallRibs} t={t} />}

        <Card title={t("card.simulation")} id="simulation">
          <Toggle label={t("sim.frequencyResponse")} checked={simOn} onChange={setSimOn}
            info={t("sim.hint")} />
          {simOn && <>
            {wantWave ? <Note>{t("sim.followsMount", { mouth: MOUTH_LABELS[waveMouth] })}</Note> : <Group title={t("sim.radiation")} info={simMouth === "auto" || mouth !== "2pi"
              ? [simMouth === "auto" && t(radial && showRaumecke ? "sim.autoCorner" : "sim.autoBaffle"), mouth !== "2pi" && t("sim.approximation")].filter(Boolean).join(" ")
              : null}>
              <SegmentedButtons options={MOUTH_OPTIONS} labels={{ ...MOUTH_LABELS, auto: t("sim.auto") }} value={simMouth} onChange={set.abstrahlung} />
            </Group>}
            <Slider label={t("sim.temperature")} value={simTemp} min={-10} max={40} step={1} unit="°C" onChange={set.simTemp} />
            <Toggle label={t("sim.showPhase")} checked={simPhase} onChange={setSimPhase} />
            <Toggle label={t("sim.band")} checked={simBand} onChange={setSimBand} info={t("sim.bandInfo", { n: UNCERTAINTY_HORNS })} />
            {simBand && bandGap && <Note>{t("sim.bandNone." + bandGap)}</Note>}
            {simPhase && <Toggle label={t("sim.removeDelay")} checked={simNoDelay} onChange={setSimNoDelay}
              info={sim && t("sim.delayHint", {
                ms: (sim.delay * 1e3).toLocaleString(LANGUAGES[lang].locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                mm: (sim.delayPath * 1e3).toLocaleString(LANGUAGES[lang].locale, { maximumFractionDigits: 1 }),
              })} />}
            <Group title={t("sim.driverData")} id="simulation.treiber" info={<>
              {driver.massIs === "Mms" && <>{t("sim.mmsNote")}<br /></>}
              {t("sim.chamberNote")}{driver.Vtc > 0 && driver.Atc === 0 ? t("sim.atcNote") : ""}
            </>}>
              {isPlaceholder(driver) && <Warn>{t("sim.placeholder")}</Warn>}
              <Slider label="Re"  value={driver.Re}  min={1}    max={16}   step={0.1}  unit="Ω"    onChange={setDriverValue("Re")} />
              <Slider label="Le"  value={driver.Le}  min={0}    max={1}    step={0.01} unit="mH"   onChange={setDriverValue("Le")} />
              <Slider label="Bl"  value={driver.Bl}  min={1}    max={40}   step={0.1}  unit="T·m"  onChange={setDriverValue("Bl")} />
              <SegmentedButtons options={["Mmd", "Mms"]} labels={{ Mmd: t("sim.massIsMmd"), Mms: t("sim.massIsMms") }} value={driver.massIs} onChange={setDriverValue("massIs")} />
              <Slider label={driver.massIs} value={driver.mass} min={0.1} max={50} step={0.1} unit="g" onChange={setDriverValue("mass")} />
              <Slider label="Cms" value={driver.Cms} min={1}    max={1000} step={1}    unit="µm/N" onChange={setDriverValue("Cms")} />
              <Slider label="Rms" value={driver.Rms} min={0.01} max={20}   step={0.01} unit="Ns/m" onChange={setDriverValue("Rms")} />
              <Slider label="Sd"  value={driver.Sd}  min={1}    max={500}  step={0.5}  unit="cm²"  onChange={setDriverValue("Sd")} />
              <Slider label={t("sim.vtc")} value={driver.Vtc} min={0} max={50}   step={0.1} unit="cm³" onChange={setDriverValue("Vtc")} />
              {driver.Vtc > 0 && <Slider label={t("sim.atc")} value={driver.Atc} min={0} max={200} step={0.5} unit="cm²" onChange={setDriverValue("Atc")} />}
              <Slider label={t("sim.vrc")} value={driver.Vrc} min={0} max={2000} step={1}   unit="cm³" onChange={setDriverValue("Vrc")} />
              {!isPlaceholder(driver) && <Button onClick={() => set.driver(PLACEHOLDER_DRIVER)}>{t("sim.resetDriver")}</Button>}
            </Group>
            {sim && <Button onClick={() => reportSave(() => exportCSV(simResult))}>{t("sim.csv")}</Button>}
          </>}
        </Card>

        {s && <>
          <KeyFigures s={s} rt={rt} hMouth={g.hMouth} profile={profile} roundThroat={morph?.r > 0} morph={morph} vanes={vanes} t={t} outerWidth={oval ? (shellOuter?.h ? 2 * Math.max(...shellOuter.h.map(p => p[0])) : null) : shellOuter?.length ? 2 * Math.max(...shellOuter.map(p => p[0])) : null}
            outerHeight={oval && shellOuter?.v ? 2 * Math.max(...shellOuter.v.map(p => p[0])) : null} />
          <Volumes volumes={volumes} wall={wall} t={t} />
          {(!oval || boxShape) && !ellipse && <WallAdvice advice={advice} wall={wall} t={t} onApply={applyWallAdvice}
            material={wallMaterial} onMaterial={set.wallMaterial} customE={wallE} onCustomE={set.wallE}
            customRho={wallRho} onCustomRho={set.wallRho} limit={wallLimit} onLimit={set.wallLimit} />}
          <Card title={t("card.crossSection")} id="querschnitt">
            <Group title={t("cs.method")} first info={t("cs.methodHint")}>
              <SegmentedButtons options={["assumed", "computed"]} labels={{ assumed: t("cs.assumed"), computed: t("cs.computed") }} value={areaMethod} onChange={set.areaMethod} />
            </Group>
            {areaMethod === "computed" && vanes?.ok && <Note>{t("cs.vanes")}</Note>}
            {wantWave && (corners ? <Note>{t("cs.cornerMount")}</Note> : <Group title={t("cs.atMouth")} info={t("cs.mountHint")}>
              <SegmentedButtons options={["baffle", "free"]} labels={{ baffle: t("cs.baffle"), free: t("cs.free") }} value={mouthMount} onChange={set.mouthMount} />
            </Group>)}
            {wantWave && !wave && <Note>{t("cs.pending")}</Note>}
            {wave?.error && <Warn>{t("cs.error", { msg: wave.error })}</Warn>}
            <Querschnitt s={s} profile={profile} morph={morph} vanes={vanes} wave={wave?.curve} />
          </Card>
          <Card title={t("card.export")} id="export" info={t(oval ? "oval.dxfHint" : "export.dxfHint")}>
            <Toggle label={t("export.dimensions")} checked={pdfDimensions} onChange={setPdfDimensions} info={t("export.dimensionsHint")} />
            {flange?.invalidHoles > 0 && <Warn>{conflictText(flange.invalidHoles)}: {t("export.conflictCard")}</Warn>}
            {(flange?.ribs || (wall > 0 && vanes?.ok) || wallRibs) && <Toggle label={t("export.stepFuse")} checked={stepFuse} onChange={set.stepFuse} info={t("export.stepFuseInfo")} />}
            <div style={{ marginTop: 4 }}>
              <Button primary onClick={() => reportSave(() => exportDXF(design), "dxf")}>{t("export.dxf")}</Button>
              <Button onClick={() => reportSave(() => exportPDF(design, { ...ALL_LAYERS, bemassung: pdfDimensions }, lang), "pdf")}>{t("export.pdf")}</Button>
              <Button onClick={() => reportSave(() => exportSTL(design, { onProgress: stepProgress() }), "3d")}>{wall > 0 ? t(flange ? "export.stlShellFlange" : "export.stlShell", { mm: wall }) : t("export.stlAir")}</Button>
              <Button onClick={() => reportSave(() => exportSTEP(design, { fuse: stepFuse, onProgress: stepProgress() }), "3d")}>{wall > 0 ? t(flange ? "export.stepShellFlange" : "export.stepShell", { mm: wall }) : t("export.stepAir")}</Button>
            </div>
          </Card>
        </>}
        <UpdatesCard />
      </div>

      {/* Ansichten: oben Draufsicht und 3D, unten Seitenriss über die volle Breite */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: 10, gap: 8, overflow: "hidden", minWidth: 0 }}>
        <div style={{ flex: 6, display: "flex", gap: 8, minHeight: 0 }}>
          <ViewPanel flex={1}>
            {oval ? <ProfilAchse s={s} axis="h" title={t("oval.horizontal")} color={COLOR.trak} shell={shellOuter?.h} flange={flange} mouthFlange={mouthFlange} /> : <Draufsicht s={s} rt={rt} dw={s?.round ? 0 : g.dw} dh={s?.round ? 0 : g.dh} L={LClamped}
              showRaumecke={g.showRaumecke && !s?.round && !s?.oval} showWandstaerke={g.showWandstaerke} wandstaerke={g.wandstaerke} flange={flange} shellOuter={Array.isArray(shellOuter) ? shellOuter : null} vanes={vanes} wallRibs={wallRibs} mouthFlange={mouthFlange} />}
          </ViewPanel>
          <ViewPanel flex={1}>
            <Ansicht3D s={s} rt={rt} dw={s?.round || s?.oval ? 4 * rt : g.dw} dh={s?.round || s?.oval ? 2 * rt + 10 : g.dh} hMouth={s?.oval ? 2 * Math.max(s.xMouth, s.yMouth) : s?.round ? 2 * s.xMouth : g.hMouth} curve={g.curve} hypexT={g.hypexT} fillet={fillet} wall={wall} edgeR={edge} flange={flange} morph={morph} showRaumecke={g.showRaumecke && !s?.round && !s?.oval} vanes={vanes} wallRibs={wallRibs}
              centroid={volumes?.shellCentroid} />
          </ViewPanel>
        </div>
        {(!round || sim) && <div style={{ flex: 5, display: "flex", gap: 8, minHeight: 0 }}>
          {radial && <ViewPanel flex={1}>
            <Seitenriss s={s} rt={rt} dw={g.dw} dh={g.dh} L={LClamped} hMouth={g.hMouth} profile={profile} fillet={fillet} flange={flange} wall={wall} shellCut={shellCut} showRaumecke={g.showRaumecke} />
          </ViewPanel>}
          {oval && <ViewPanel flex={1}>
            <ProfilAchse s={s} axis="v" title={t("oval.vertical")} color={COLOR.horn} shell={shellOuter?.v} flange={flange} mouthFlange={mouthFlange} />
          </ViewPanel>}
          {sim && <ViewPanel flex={1}>
            <Frequenzgang result={simResult} fLimit={sim.fLimit} mouth={radiation} computed={sim.computed} pending={wantWave && !wave} showPhase={simPhase} placeholder={isPlaceholder(p.driver)} band={simBand && !bandGap} />
          </ViewPanel>}
        </div>}
      </div>
      <Toast notice={notice} onClose={() => setNotice(null)} />
    </div>
    </LanguageContext.Provider>
  );
}

/** Eingaben einer Achse der ovalen Form: Familie und je nach Familie Mundmaß, Winkel, Traktrix-Länge, Hypex-T (profiles.js: PROFILE_INPUTS). */
function OvalAxisControls({ t, width = false, family, setFamily, mouth, setMouth, angle, setAngle, Lt, setLt, T, setT, rt, L }) {
  const inputs = PROFILE_INPUTS[family].flatMap(i => i.split("|").slice(0, 1));   // "mouth|angle": Mundmaß
  const labels = Object.fromEntries(PROFILE_FAMILIES.map(f => [f, t("oval.family." + f)]));
  return <>
    <SegmentedButtons options={PROFILE_FAMILIES.slice(0, 3)} labels={labels} value={family} onChange={setFamily} />
    <SegmentedButtons options={PROFILE_FAMILIES.slice(3)} labels={labels} value={family} onChange={setFamily} />
    {inputs.includes("mouth") && <Slider label={t(width ? "oval.mouthWidth" : "oval.mouthHeight")} value={mouth} min={Math.ceil(2 * rt) + 1} max={800} step={1} unit="mm" onChange={setMouth} />}
    {inputs.includes("angle") && <Slider label={t("oval.angle")} value={angle} min={2} max={170} step={1} unit="°" onChange={setAngle} />}
    {inputs.includes("Lt") && <Slider label={t("geometry.tractrixLength")} value={Math.min(Lt, L)} min={0} max={Math.max(1, Math.floor(L))} step={1} unit="mm" onChange={setLt} />}
    {inputs.includes("T") && <Slider label={t("profile.hypexT")} value={T} min={0} max={2} step={0.05} unit="" onChange={setT} />}
  </>;
}

/** Meldung { kind: "ok" | "info" | "warn" | "error", text }: Erfolg und Info verschwinden nach ms, Warnung und Fehler bleiben stehen. */
function useNotice(ms) {
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    if (!notice || notice.kind === "error" || notice.kind === "warn" || notice.kind === "progress") return;
    const timer = setTimeout(() => setNotice(null), ms);
    return () => clearTimeout(timer);
  }, [notice, ms]);
  return [notice, setNotice];
}

/** Regler in ganzen mm über einen gerechneten Bereich [lo, hi]; der gespeicherte Wert wird nur für die Anzeige begrenzt. */
function MmRangeSlider({ label, value, range: [lo, hi], onChange }) {
  const min = Math.floor(lo), max = Math.ceil(hi);
  return <Slider label={label} value={clamp(value, min, max)} min={min} max={max} step={1} unit="mm" onChange={onChange} />;
}

function ViewPanel({ flex, children }) {
  return (
    <div style={{ flex, background: UI.panel, borderRadius: 8, border: `1px solid ${UI.border}`, overflow: "hidden", minHeight: 0, minWidth: 0 }}>
      <FullscreenPanel>{children}</FullscreenPanel>
    </div>
  );
}

/** Kennwerte des Horns und grobe Grenzfrequenzen in einer Karte. */
const KeyFigures = memo(function KeyFigures({ s, rt, hMouth, profile, roundThroat, morph, vanes, t, outerWidth, outerHeight }) {
  const { fcLow, fcCut, fcHigh } = frequencyEstimates(s, rt, hMouth, roundThroat, morph);
  return (
    <Card title={t("card.keyFigures")} id="kennwerte">
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 12 }}>
        {s.oval ? <>
          <Stat label={t("key.mouthWidth")} value={(2 * s.xMouth).toFixed(1) + " mm"} />
          <Stat label={t("key.mouthHeight")} value={(2 * s.yMouth).toFixed(1) + " mm"} />
          {outerWidth && <Stat label={t("key.outerWidth")} value={outerWidth.toFixed(1) + " mm"} />}
          {outerHeight && <Stat label={t("key.outerHeight")} value={outerHeight.toFixed(1) + " mm"} />}
          <Stat label={t("key.mouthArea")} value={(mouthArea(s, hMouth, morph) / 1e6).toFixed(4) + " m²"} />
          <Stat label={t("key.length")} value={s.L.toFixed(1) + " mm"} />
          <Stat label={t("key.ovalAngleH")} value={(2 * s.throatAngleH * 180 / Math.PI).toFixed(1) + "° / " + (2 * s.mouthAngleH * 180 / Math.PI).toFixed(1) + "°"} />
          <Stat label={t("key.ovalAngleV")} value={(2 * s.throatAngleV * 180 / Math.PI).toFixed(1) + "° / " + (2 * s.mouthAngleV * 180 / Math.PI).toFixed(1) + "°"} />
        </> : s.round ? <>
          <Stat label={t("key.mouthDiameter")} value={(2 * s.xMouth).toFixed(1) + " mm"} />
          {outerWidth && <Stat label={t("key.outerDiameter")} value={outerWidth.toFixed(1) + " mm"} />}
          <Stat label={t("key.mouthArea")} value={(mouthArea(s, hMouth, morph) / 1e6).toFixed(4) + " m²"} />
          <Stat label={t("key.openingAngle")} value={s.openingAngle + "°"} />
          <Stat label={t("key.throatAngle")} value={(2 * throatAngle(s) * 180 / Math.PI).toFixed(1) + "°"} />
          <Stat label={t("key.length")} value={s.zMouth.toFixed(1) + " mm"} />
        </> : <>
          <Stat label={t("key.mouthWidth")} value={(2 * s.xMouth).toFixed(1) + " mm"} />
          {outerWidth && <Stat label={t("key.outerWidth")} value={outerWidth.toFixed(1) + " mm"} />}
          <Stat label={t("key.mouthHeight")} value={hMouth + " mm"} />
          <Stat label={t("key.mouthArea")} value={(mouthArea(s, hMouth, morph) / 1e6).toFixed(4) + " m²"} />
          <Stat label={t("key.arcLength")} value={s.arcLen.toFixed(1) + " mm"} />
          <Stat label={t("key.vertAngle")} value={verticalMouthAngle(s, profile).toFixed(1) + "°"} />
          <Stat label={t("key.horizAngle")} value={s.openingAngle + "°"} />
          <Stat label={t("key.throatAngle")} value={(2 * throatAngle(s) * 180 / Math.PI).toFixed(1) + "°"} />
          {vanes?.ok && <Stat label={t("key.channelAngle")} value={(vanes.endAngle * 180 / Math.PI).toFixed(1) + "°"} />}
        </>}
      </div>
      <Group title={t("key.frequencies")}>
        <FrequencyRow label={t("key.fcLow")}  value={fcLow} />
        <FrequencyRow label={t("key.fcCut")}  value={fcCut} />
        <FrequencyRow label={t("key.fcHigh")} value={fcHigh} />
      </Group>
    </Card>
  );
});

/** Volumen des Horns: Luftvolumen (Innenform), Wandmaterial der Schale und Außenkörper insgesamt. */
const Volumes = memo(function Volumes({ volumes, wall, t }) {
  const litres = v => v === null || v === undefined ? "–" : (v / 1e6).toFixed(2) + " L";
  return (
    <Card title={t("card.volume")} id="volumen" info={t("volume.hint")}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        <Stat label={t("volume.air")} value={litres(volumes?.air)} />
        <Stat label={t("volume.shell")} value={litres(volumes?.shell)} />
        <Stat label={t("volume.outer")} value={litres(volumes?.outer)} />
        {wall > 0 && volumes?.shellCentroid && <Stat label={t("volume.centroidShell")} value={"z = " + volumes.shellCentroid[2].toFixed(1) + " mm"} />}
      </div>
      {volumes?.shell == null && <Note>{t("volume.noWall")}</Note>}
    </Card>
  );
});

/**
 * Wandstärke-Empfehlung (wall-advice.js): wie dick die Schale mindestens sein soll, damit die Wand unter dem
 * Schalldruck nur wenig nachgibt, dazu die tiefste Wandmode zur Information. Ampel für die aktuelle Wandstärke.
 */
const WallAdvice = memo(function WallAdvice({
  advice, wall, material, onMaterial, customE, onCustomE, customRho, onCustomRho, limit, onLimit, onApply, t,
}) {
  const labels = Object.fromEntries(MATERIAL_KEYS.map(k => [k, t(`material.${k}`)]));
  const mm = v => v.toFixed(1);
  const color = { ok: UI.ok, tight: UI.warn, thin: UI.error }[advice?.status];
  return (
    <Card title={t("card.wallAdvice")} id="wandempfehlung"
      info={advice && <>
        {t(advice.round ? "wall.noteRound" : "wall.note", { z: Math.round(advice.zoneEnd), B: Math.round(advice.worst.B) })}
        {advice.steep && <><br />{t("wall.noteSteep")}</>}
      </>}>
      <SegmentedButtons options={MATERIAL_KEYS} labels={labels} value={material} onChange={onMaterial} />
      {material === CUSTOM && <>
        <Slider label={t("wall.modulus")} value={customE} min={0.5} max={200} step={0.1} unit="GPa" onChange={onCustomE} />
        <Slider label={t("wall.density")} value={customRho} min={300} max={8000} step={10} unit="kg/m³" onChange={onCustomRho} />
      </>}
      <Slider label={t("wall.limit")} value={limit} min={1} max={20} step={0.5} unit="%" onChange={onLimit} />
      {advice && <>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 8 }}>
          <Stat label={t("wall.recommended")} value={mm(advice.tRecommended) + " mm"} />
          <Stat label={t("wall.current")} value={wall > 0 ? mm(wall) + " mm" : "–"} />
          <Stat label={t("wall.compliance")} value={advice.compliance === null ? "–" : (advice.compliance * 100).toFixed(1) + " %"} />
          <Stat label={t("wall.mode")} value={Math.round(advice.fMode) + " Hz"} />
        </div>
        {advice.status
          ? <div role="status" style={{ display: "flex", gap: 6, alignItems: "baseline", fontSize: 11, color, fontFamily: FONT, marginBottom: 8 }}>
              <span aria-hidden>●</span><span>{t(`wall.status.${advice.status}`)}</span>
            </div>
          : <Note>{t("wall.wallOff")}</Note>}
        <Button onClick={onApply}>{t("wall.apply")}</Button>
      </>}
    </Card>
  );
});

function FrequencyRow({ label, value }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
      <span style={{ fontSize: 11, color: UI.label, fontFamily: FONT }}>{label}</span>
      <span style={{ fontSize: 12, fontWeight: 500, color: UI.text, fontFamily: FONT, fontVariantNumeric: "tabular-nums" }}>{formatHz(value)} Hz</span>
    </div>
  );
}

/** Gespeicherte Einstellungen löschen und mit den Standardwerten neu starten (zweiter Klick bestätigt). */
function ResetSettingsButton({ t }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  const reset = () => {
    if (!armed) { setArmed(true); return; }
    clearSettings().finally(() => window.location.reload());   // erst die Einstellungsdatei leeren
  };
  return <Button onClick={reset}>{armed ? t("reset.confirm") : t("reset.button")}</Button>;
}

/** Sprachwahl im Kopf der Seitenleiste: Kürzel der Sprachen als kleine Knopfleiste. */
function LanguageSwitch({ value, onChange, label }) {
  return (
    <div role="group" aria-label={label} style={{ display: "flex", gap: 2, marginTop: 2 }}>
      {Object.entries(LANGUAGES).map(([code, { name }]) => (
        <button key={code} type="button" onClick={() => onChange(code)} aria-pressed={value === code} title={name} style={{
          height: 20, padding: "0 6px", borderRadius: 3, fontSize: 9, letterSpacing: "0.08em", cursor: "pointer", fontFamily: FONT,
          border: `1px solid ${value === code ? UI.accent : UI.borderControl}`,
          background: value === code ? UI.accentSoft : "transparent",
          color: value === code ? UI.accent : UI.faint,
        }}>{code.toUpperCase()}</button>
      ))}
    </div>
  );
}

/**
 * Projekt öffnen und speichern, Rückgängig und Wiederherstellen, alle Einstellungen zurücksetzen
 * (Kopf der Seitenleiste), darunter die Meldung zum letzten Öffnen.
 */
function ProjectButtons({ onOpen, onSave, status, history, t }) {
  const input = useRef(null);
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: 6 }}>
        <Button onClick={() => input.current.click()}>{t("project.open")}</Button>
        <Button onClick={onSave}>{t("project.save")}</Button>
        <Button onClick={history.undo} disabled={!history.canUndo} title={t("history.undoKey")}>{t("history.undo")}</Button>
        <Button onClick={history.redo} disabled={!history.canRedo} title={t("history.redoKey")}>{t("history.redo")}</Button>
      </div>
      <ResetSettingsButton t={t} />
      <input ref={input} type="file" accept=".json,application/json" hidden aria-label={t("project.open")}
        onChange={e => { const file = e.target.files[0]; e.target.value = ""; if (file) onOpen(file); }} />
      {status?.kind === "ok" && <Note>{status.text}</Note>}
      {status && status.kind !== "ok" && <Warn>{status.text}</Warn>}
    </div>
  );
}
