// Radialhorn-Konfigurator: Top-Bar, 3-Tab-Seitenleiste (Form | Körper | Akustik), Ansichten und Live-KPI-Leiste.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  hasThroatSection, throatAngle, CURVES, makeProfile, lengthOffset,
  mouthArea, verticalMouthAngle, frequencyEstimates, maxMouthRound,
} from "./horn-math.js";
import { ACCENTS, ACCENT_KEYS, AccentContext, COLOR, FONT, FONT_UI, KPIBAR_HEIGHT, SIDEBAR_WIDTH, TOPBAR_HEIGHT, ThemeContext, UI } from "./theme.js";
import {
  Button, Card, Group, Note, Slider, Splitter, Toggle, SegmentedButtons, Stat, Warn, FullscreenPanel, Toast,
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
import { BUILTIN_DRIVER_PRESETS, sameDriver } from "./driver-presets.js";
import { CUSTOM, MATERIAL_KEYS, materialOf, wallAdvice } from "./wall-advice.js";
import { clamp } from "./utils.js";

// Gängige Austrittsdurchmesser von Kompressionstreibern; 1,4" wird mit 35,5 mm angegeben (Herstellerangabe)
const THROAT_SIZES = [
  { label: '1"',               diameter: 25.4 },
  { labelKey: "throat.size14", diameter: 35.5 },
  { label: '2"',               diameter: 50.8 },
];
const THROAT_CUSTOM = "custom";
const THROAT_RANGE = { min: 10, max: 150 };
const SIM_FREQS = logFrequencies(20, 20000, 24);
const MOUTH_OPTIONS = ["auto", "4pi", "2pi", "pi", "pi/2"];
const MOUTH_LABELS = { "4pi": "4π", "2pi": "2π", "pi": "π", "pi/2": "π/2" };
const TABS = ["form", "body", "acoustics"];
const LAYOUTS = ["2x2", "2d3d", "acoustics"];
const isPlaceholder = d => Object.keys(PLACEHOLDER_DRIVER).every(k => d[k] === PLACEHOLDER_DRIVER[k]);

const formatHz = f => f >= 1000 ? (f / 1000).toFixed(2) + " k" : f.toFixed(0);

export default function App() {
  const [langSetting, setLang] = usePersistentState("sprache", detectLanguage());
  const lang = langSetting in LANGUAGES ? langSetting : "de";
  const t = useMemo(() => (key, params) => translate(lang, key, params), [lang]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  // Hell / Dunkel & Akzentfarbe (Braun Zeichenbrett)
  const [themeSetting, setTheme] = usePersistentState("theme", "light");
  const theme = themeSetting === "dark" ? "dark" : "light";
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const [accentSetting, setAccent] = usePersistentState("accent", "ral2002");
  const accent = ACCENT_KEYS.includes(accentSetting) ? accentSetting : "ral2002";
  useEffect(() => { document.documentElement.dataset.accent = accent; }, [accent]);

  // Aktiver Seitenleisten-Tab, Ansichts-Layout & ziehbare Trenner (Splitter)
  const [tabSetting, setTab] = usePersistentState("ui.tab", "form");
  const activeTab = TABS.includes(tabSetting) ? tabSetting : "form";
  const [layoutSetting, setLayout] = usePersistentState("ui.layout", "2x2");
  const layout = LAYOUTS.includes(layoutSetting) ? layoutSetting : "2x2";
  const [sidebarWidth, setSidebarWidth] = usePersistentState("ui.sidebarWidth", SIDEBAR_WIDTH);
  const [splitY, setSplitY] = usePersistentState("ui.splitY", 0.55);
  const [kpiPins, setKpiPins] = usePersistentState("ui.kpiPins", DEFAULT_KPI_PINS);
  const [userDriverPresets, setUserDriverPresets] = usePersistentState("driverPresets", []);
  const viewAreaRef = useRef(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [kpiOpen, setKpiOpen] = useState(false);
  const [fullView, setFullView] = useState(null);   // "plan" | "3d" | "side" | "fr" | null
  const [projectName, setProjectName] = useState(null);
  const changeLayout = next => { setFullView(null); setLayout(next); };
  const toggleFull = id => setFullView(cur => cur === id ? null : id);
  useEffect(() => {
    if (!fullView) return;
    const onEsc = e => { if (e.key === "Escape") setFullView(null); };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [fullView]);
  // A/B-Profile: kompletter Entwurf im inaktiven Slot + dessen letzter Frequenzgang als gestrichelte Referenzkurve
  const [abSlot, setAbSlot] = useState("A");
  const [abOther, setAbOther] = useState(null);

  // Entwurfswerte (project.js: DESIGN_DEFAULTS)
  const [designValues, set, applyDesign] = usePersistentRecord(D, (key, value) => checkDesignValue(key, value).value);
  const designJson = useMemo(() => JSON.stringify(designValues), [designValues]);
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(designValues));
  const isDirty = designJson !== savedJson;
  const {
    hornShape, boxCorner, throatDiam, throatCustom: throatCustomOn, morphOn, mouthRoundOn, mouthRoundR, openingAngle, L, Lt, roundAngle, roundL, roundLt, ovalL, ovalHFamily, ovalHMouth, ovalHAngle, ovalHLt, ovalHT, ovalVFamily, ovalVMouth, ovalVAngle, ovalVLt, ovalVT, ovalRimMode, ovalRimAngle, rimMode, rimAngle, crossShape, flareMode, flareZ, dw, dh, hMouth, curve, hypexT, showRaumecke, showWandstaerke, wandstaerke, filletOn, filletR, clothoidOn, clothoidLength, arcOn, arcRadius, filletClothoidOn, filletClothoidLength, edgeOn, edgeR, flangeOn, flangeT, holeCount, holeD, holeAngle, ribsOn, ribThickness, ribLength, ribTaperOn, ribEndRim, ribEndTip, ribHeadR, ribRootR, vanesOn, vaneCount, vaneThickness, vaneStartMode, vaneStart, vaneEndMode, vaneEnd, vaneTipStart, vaneTipEnd, vaneTipLength, vaneStagger, vaneStages, vaneStagesAuto, vaneStageMode, vaneStageChannel, vaneStageZ1, vaneStageZ2, vaneStageZ3, mouthFlangeOn, mouthFlangeT, mouthFlangeW, mouthFlangeR, mouthHoleMode, mouthHolesX, mouthHolesY, mouthHoles, mouthHoleAngle, mouthHoleD, mouthHoleEdge, mouthSinkOn, mouthSinkD, roundOn, roundR, wallMaterial, wallE, wallRho, wallLimit, stepFuse, abstrahlung: simMouth, areaMethod, mouthMount, simTemp, driver,
  } = designValues;
  const round = hornShape === "round";
  const boxShape = hornShape === "box";
  const oval = hornShape === "oval" || boxShape;
  const radial = hornShape === "radial";
  const throatCustom = throatCustomOn || !THROAT_SIZES.some(th => th.diameter === throatDiam);
  const selectThroat = v => {
    set.throatCustom(v === THROAT_CUSTOM);
    if (v !== THROAT_CUSTOM) set.throatDiam(v);
  };
  const ellipse = radial && crossShape === "ellipse";
  const box = radial && !ellipse;
  const rimSel = oval
    ? { mode: ovalRimMode, setMode: set.ovalRimMode, angle: ovalRimAngle, setAngle: set.ovalRimAngle }
    : { mode: rimMode, setMode: set.rimMode, angle: rimAngle, setAngle: set.rimAngle };

  const [pdfDimensions, setPdfDimensions] = usePersistentState("pdfBemassung", true);
  const [simOn,         setSimOn]         = usePersistentState("simOn", false);
  const mouth = simMouth === "auto" ? (radial && showRaumecke ? "pi" : "2pi") : simMouth;
  const [simPhase,      setSimPhase]      = usePersistentState("simPhase", false);
  const [simNoDelay,    setSimNoDelay]    = usePersistentState("simNoDelay", false);
  const [simBand,       setSimBand]       = usePersistentState("simBand", false);
  const setDriverValue = key => v => set.driver(d => ({ ...d, [key]: v }));
  const toggleRaumecke = on => {
    set.L(l => l + lengthOffset(dw, dh, !on) - lengthOffset(dw, dh, on));
    set.showRaumecke(on);
  };

  const history = useUndo(designValues, applyDesign);
  const [projectStatus, setProjectStatus] = useNotice(5000);
  const [notice, setNotice] = useNotice(6000);

  // Live → gedrosselter Geometrie-Worker
  const live = useMemo(() => ({
    ...designValues, openingAngle: round ? roundAngle : openingAngle, L: round ? roundL : L, Lt: round ? roundLt : Lt, simOn, mouth,
  }), [designValues, round, roundAngle, openingAngle, roundL, L, roundLt, Lt, simOn, mouth]);
  const p = useThrottledValue(live);
  const geoKey = JSON.stringify(GEOMETRY_KEYS.map(k => p[k]));
  const geoParams = useMemo(() => Object.fromEntries(GEOMETRY_KEYS.map(k => [k, p[k]])), [geoKey]);   // eslint-disable-line react-hooks/exhaustive-deps -- p über geoKey
  const geo = useGeometry(geoParams);
  const g = geo.params;
  const rt = g.throatDiam / 2;
  const {
    s, fillet, morph, flange, mouthFlange, vanes, wallRibs, shellOuter, shellCut, wall, edge,
    LtMin, LtMax, LtClamped, LtMinClothoid, LMaxRaumecke, Lmin, Lmax, LClamped, warnings,
  } = geo.values;

  const conflictText = n => n === 1 ? t("export.conflictOne") : t("export.conflictMany", { n });
  // Liefert das Ergebnis des Speicherns oder null, wenn es gescheitert ist
  const reportSave = async (run, conflictNote = null) => {
    try {
      const r = await run();
      const saved = r.status === "cancelled" ? { kind: "info", text: t("save.cancelled") }
        : r.status === "opened" ? { kind: "ok", text: t("save.printOpened") }
        : { kind: "ok", text: t(r.status === "downloaded" ? "save.downloaded" : r.html ? "save.savedHtml" : "save.saved", { name: r.name }) };
      const n = conflictNote && r.status !== "cancelled" ? flange?.invalidHoles ?? 0 : 0;
      if (r.brep?.used) saved.text = `${saved.text} · ${t("export.brepUsed")}`;
      if (r.brep?.why) saved.text = `${saved.text} · ${t("export.brepUncovered", { why: r.brep.why.map(k => t("export.brepWhy." + k)).join(", ") })}`;
      if (r.brep?.failed) { saved.kind = "warn"; saved.text = `${saved.text} · ${t("export.brepFailed", { msg: r.brep.failed })}`; }
      if (r.warning) { saved.kind = "warn"; saved.text = `${saved.text} · ${t("export.fuseFailed", { msg: r.warning })}`; }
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
      return r;
    } catch (err) {
      setNotice({ kind: "error", text: t("save.error", { msg: err?.message ?? String(err) }) });
      return null;
    }
  };
  const stepProgress = () => {
    const since = Date.now();
    return ({ phase, done, total }) => setNotice({ kind: "progress", since, progress: phase === "fuse" && total > 0 ? done / total : null,
      text: t("export.progress." + phase, { done, total }) });
  };
  // STL und STEP rechnen in einem eigenen Worker mit bis zu 4 GB und melden den Fortschritt an derselben Stelle: immer nur einer.
  // Die Sperre liegt im Ref (gilt sofort), der Zustand sperrt die Knöpfe.
  const [exporting, setExporting] = useState(false);
  const exportLock = useRef(false);
  const exportBody = async run => {
    if (exportLock.current) return;
    exportLock.current = true; setExporting(true);
    try { await reportSave(run, "3d"); } finally { exportLock.current = false; setExporting(false); }
  };
  // Gespeichert ist der Stand, der geschrieben wurde, und erst wenn er geschrieben ist (nicht bei Abbruch oder Fehler)
  const saveProject = async () => {
    setProjectStatus(null);
    const written = designJson;
    const r = await reportSave(() => downloadFile(buildProject(designValues, { appVersion: APP_VERSION }), projectFileName(designValues), "application/json"));
    if (r?.status !== "saved" && r?.status !== "downloaded") return;
    setProjectName(r.name);
    setSavedJson(written);
  };
  const openProject = async file => {
    try {
      const { design, invalid, missing, newer } = parseProject(await file.text());
      applyDesign(design);
      setProjectName(file.name);
      setSavedJson(JSON.stringify(design));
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
  // Strg+S / ⌘S speichert das Projekt direkt
  const saveRef = useRef(null);
  useEffect(() => { saveRef.current = saveProject; });
  useEffect(() => {
    const onKey = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveRef.current?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const profile = useMemo(() => s && makeProfile(s, rt, g.hMouth, g.curve, g.hypexT, fillet), [s, rt, g.hMouth, g.curve, g.hypexT, fillet]);
  const corners = Boolean(s && g.showRaumecke && !s.round && !s.oval);
  const wantWave = Boolean(s) && p.areaMethod === "computed" && !vanes?.ok;
  const mount = corners ? "corner" : p.mouthMount;
  const waveMouth = { corner: "pi", baffle: "2pi", free: "4pi" }[mount];
  const freeParts = mount === "free" ? [wall, g.dw, g.dh] : null;
  const waveKey = JSON.stringify([geo.versions.s, geo.versions.fillet, geo.versions.morph, rt, g.hMouth, g.curve, g.hypexT, mount, freeParts]);
  const waveInput = useMemo(() => wantWave ? {
    key: waveKey, mount,
    geometry: { s, rt, hMouth: g.hMouth, curve: g.curve, hypexT: g.hypexT, fillet, morph, ...(freeParts && { wall, driver: { dw: g.dw, dh: g.dh } }) },
  } : null, [waveKey, wantWave]);   // eslint-disable-line react-hooks/exhaustive-deps -- Geometrie über waveKey
  const wave = useWavefront(waveInput);
  const simWave = wave?.curve ?? null;
  const radiation = wantWave ? waveMouth : p.mouth;
  const bandGap = uncertaintyGap({ vanes: Boolean(vanes?.ok), mouth: radiation });

  const simGeoKey = JSON.stringify([geo.versions.s, geo.versions.fillet, geo.versions.morph, geo.versions.vanes, rt, g.hMouth, g.curve, g.hypexT]);
  const simInput = useMemo(() => s && p.simOn ? {
    geoKey: simGeoKey, geometry: { s, rt, hMouth: g.hMouth, curve: g.curve, hypexT: g.hypexT, fillet, morph, vanes },
    temp: p.simTemp, mouth: radiation, driver: p.driver, freqs: SIM_FREQS, wave: simWave,
  } : null, [simGeoKey, p.simOn, p.simTemp, radiation, p.driver, simWave]);   // eslint-disable-line react-hooks/exhaustive-deps -- Geometrie über simGeoKey
  const sim = useSimulation(simInput);
  const simResult = useMemo(() => sim && (simNoDelay
    ? { ...sim.result, phase: phaseWithoutDelay(sim.result.f, sim.result.phase, sim.delay) }
    : sim.result), [sim, simNoDelay]);

  // A/B-Umschaltung & Kopieren zwischen Slot A und B
  const otherSlot = abSlot === "A" ? "B" : "A";
  const switchAb = next => {
    if (next === abSlot) return;
    const currentSnap = { design: structuredClone(designValues), json: designJson, simResult };
    if (abOther) {
      applyDesign(structuredClone(abOther.design));
      setAbOther(currentSnap);
    } else {
      // Erster Wechsel auf B: aktuellen Stand als Startpunkt nach B übernehmen, A bleibt erhalten
      setAbOther(currentSnap);
    }
    setAbSlot(next);
  };
  const copyAb = () => {
    setAbOther({ design: structuredClone(designValues), json: designJson, simResult });
    setNotice({ kind: "info", text: t("ab.copied", { from: abSlot, to: otherSlot }) });
  };
  const abReference = abOther?.simResult && abOther.json !== designJson
    ? { label: otherSlot, result: abOther.simResult }
    : null;

  const volKey = JSON.stringify([geo.versions.s, geo.versions.fillet, geo.versions.morph, geo.versions.flange, geo.versions.vanes, geo.versions.wallRibs, rt, g.hMouth, g.curve, g.hypexT, wall, edge]);
  const volInput = useMemo(() => s ? {
    s, rt, hMouth: g.hMouth, curve: g.curve, hypexT: g.hypexT, fillet, morph, wall, flange, edgeR: edge, vanes, wallRibs,
  } : null, [volKey]);   // eslint-disable-line react-hooks/exhaustive-deps -- Geometrie über volKey
  const volumes = useVolumes(volInput);

  const airK = useMemo(() => { const air = airAt(p.simTemp); return air.rho * air.c ** 2; }, [p.simTemp]);
  const advice = useMemo(() => s && profile
    ? wallAdvice({ s, profile, morph, material: materialOf(wallMaterial, wallE, wallRho), K: airK, tMM: wall > 0 ? wall : null, nuMax: wallLimit })
    : null, [s, profile, morph, wallMaterial, wallE, wallRho, airK, wall, wallLimit]);

  const vaneLimits = s && radial ? vaneRanges(s, vaneCount, vaneThickness) : null;
  const vaneModeValue = (mode, r) => Math.round(vaneValue(s, vaneCount, vaneThickness, mode, r));
  const changeVaneStartMode = mode => { if (vanes) set.vaneStart(vaneModeValue(mode, vanes.zStart)); set.vaneStartMode(mode); };
  const changeVaneEndMode = mode => { if (vanes && mode !== "mouth") set.vaneEnd(mode === "channel" ? Math.round(vanes.channelEnd) : vaneModeValue(mode, vanes.zEnd)); set.vaneEndMode(mode); };
  const applyWallAdvice = () => { if (advice) { set.showWandstaerke(true); set.wandstaerke(advice.tRecommended); } };

  const flangeOverRaumecke = flange && g.showRaumecke && flange.diameter / 2 > g.dw / 2 + g.dh;
  const design = exportDesign(g, geo.values, profile);
  const shown = (key, computed) => live[key] !== g[key] ? live[key] : computed;

  // Warn-Indikatoren je Tab (kleiner Punkt neben dem Tab-Titel)
  const formWarn = Boolean(
    warnings.raumecke || warnings.ltMax || warnings.clothoid || warnings.arcNone ||
    warnings.flareShifted || warnings.rimLimited || (warnings.ovalProblems?.length > 0) ||
    fillet?.limited || morph?.limited || (mouthRoundOn && morph?.mouth && morph.mouth.R < mouthRoundR),
  );
  const bodyWarn = Boolean(
    flangeOverRaumecke || (flange?.invalidHoles > 0) || (mouthFlange?.conflicts?.length > 0) ||
    advice?.status === "thin" || (vanes && !vanes.ok) || (wallRibs?.missing > 0) ||
    (volumes?.wallRibs?.droppedBosses > 0) || (volumes?.wallRibs?.bossShort?.length > 0) || (volumes?.wallRibs?.droppedRings > 0),
  );
  const acousticsWarn = Boolean(wave?.error || (simOn && isPlaceholder(driver)));

  // Mundabschluss inkl. Mundflansch als gemeinsame Auswahl (nicht-radial)
  const rimChoiceValue = !radial && mouthFlangeOn ? "mouthFlange" : (!oval && rimSel.mode === "plane" ? "wall" : rimSel.mode);
  const setRimChoice = v => {
    if (v === "mouthFlange") { set.mouthFlangeOn(true); return; }
    if (!radial && mouthFlangeOn) set.mouthFlangeOn(false);
    rimSel.setMode(v);
  };
  const rimOptions = !radial ? [...(oval ? OVAL_RIM_MODES : ["wall", "angle"]), "mouthFlange"] : ["wall", "angle"];

  const outerWidth = oval ? (shellOuter?.h ? 2 * Math.max(...shellOuter.h.map(pt => pt[0])) : null) : shellOuter?.length ? 2 * Math.max(...shellOuter.map(pt => pt[0])) : null;
  const outerHeight = oval && shellOuter?.v ? 2 * Math.max(...shellOuter.v.map(pt => pt[0])) : null;
  const kpiEntries = useMemo(() => buildKpiEntries({
    s, rt, hMouth: g.hMouth, profile, roundThroat: morph?.r > 0, morph, vanes, volumes, wall, outerWidth, outerHeight, t,
  }), [s, rt, g.hMouth, profile, morph, vanes, volumes, wall, outerWidth, outerHeight, t]);
  const toggleKpiPin = id => setKpiPins(list => list.includes(id) ? list.filter(x => x !== id) : [...list, id]);

  return (
    <LanguageContext.Provider value={lang}>
    <ThemeContext.Provider value={theme}>
    <AccentContext.Provider value={accent}>
    <div style={{ background: UI.bg, height: "100vh", overflow: "hidden", color: UI.text, fontFamily: FONT_UI, display: "flex", flexDirection: "column" }}>

      {/* ==================== TOP-BAR (40 px) ==================== */}
      <TopBar
        t={t}
        projectName={projectName ?? projectFileName(designValues)}
        isDirty={isDirty}
        onOpen={openProject}
        onSave={saveProject}
        history={history}
        abSlot={abSlot}
        abHasOther={Boolean(abOther)}
        onSwitchAb={switchAb}
        onCopyAb={copyAb}
        layout={layout}
        onLayout={changeLayout}
        theme={theme}
        onTheme={() => setTheme(th => th === "dark" ? "light" : "dark")}
        accent={accent}
        onAccent={setAccent}
        lang={lang}
        onLang={setLang}
        exportOpen={exportOpen}
        onToggleExport={() => setExportOpen(o => !o)}
        hasExportWarn={Boolean(flange?.invalidHoles > 0)}
      />

      {/* Export-Popover (oben rechts unter dem Export-Knopf) */}
      {exportOpen && (
        <ExportPopover
          t={t}
          s={s}
          oval={oval}
          wall={wall}
          flange={flange}
          vanes={vanes}
          wallRibs={wallRibs}
          pdfDimensions={pdfDimensions}
          setPdfDimensions={setPdfDimensions}
          stepFuse={stepFuse}
          setStepFuse={set.stepFuse}
          conflictText={conflictText}
          exporting={exporting}
          onClose={() => setExportOpen(false)}
          onExportDxf={() => { setExportOpen(false); reportSave(() => exportDXF(design), "dxf"); }}
          onExportPdf={() => { setExportOpen(false); reportSave(() => exportPDF(design, { ...ALL_LAYERS, bemassung: pdfDimensions, accent: ACCENTS[accent].light }, lang), "pdf"); }}
          onExportStl={() => { setExportOpen(false); exportBody(() => exportSTL(design, { onProgress: stepProgress() })); }}
          onExportStep={() => { setExportOpen(false); exportBody(() => exportSTEP(design, { fuse: stepFuse, onProgress: stepProgress() })); }}
        />
      )}

      {/* ==================== ARBEITSBEREICH ==================== */}
      <div style={{ flex: 1, display: "flex", minHeight: 0, overflow: "hidden" }}>

        {/* SEITENLEISTE MIT 3 TABS */}
        <aside style={{ width: clamp(sidebarWidth, 320, 520), boxSizing: "border-box", flexShrink: 0, display: "flex", flexDirection: "column", minHeight: 0, background: UI.bg }}>
          {/* Tab-Leiste: Form | Körper | Akustik */}
          <nav aria-label={t("tabs.aria")} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", borderBottom: `1px solid ${UI.border}`, flexShrink: 0 }}>
            {[
              { id: "form", label: t("tabs.form"), warn: formWarn },
              { id: "body", label: t("tabs.body"), warn: bodyWarn },
              { id: "acoustics", label: t("tabs.acoustics"), warn: acousticsWarn },
            ].map(item => {
              const active = activeTab === item.id;
              return (
                <button key={item.id} type="button" onClick={() => setTab(item.id)} aria-current={active ? "page" : undefined} style={{
                  height: 34, background: "none", border: "none", borderBottom: `2px solid ${active ? UI.signal : "transparent"}`,
                  color: active ? UI.text : UI.muted, fontFamily: FONT_UI, fontSize: 11.5, fontWeight: active ? 600 : 500,
                  letterSpacing: "0.04em", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 5,
                }}>
                  <span>{item.label}</span>
                  {item.warn && <span aria-hidden style={{ width: 6, height: 6, borderRadius: "50%", background: UI.warn }} />}
                </button>
              );
            })}
          </nav>

          {/* Meldung zum letzten Projekt-Öffnen */}
          {projectStatus && (
            <div style={{ padding: "8px 14px 0", borderBottom: `1px solid ${UI.border}` }}>
              {projectStatus.kind === "ok" ? <Note>{projectStatus.text}</Note> : <Warn>{projectStatus.text}</Warn>}
            </div>
          )}

          {/* Tab-Inhalt */}
          <div style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>

            {/* ── TAB 1: FORM ─────────────────────────────────────────────── */}
            {activeTab === "form" && <>
              <Card title={t("card.shape")} id="bauform" info={t(boxShape ? "shape.boxHint" : oval ? "shape.ovalHint" : round ? "shape.roundHint" : "shape.radialHint")}>
                <SegmentedButtons options={["radial", "round", "oval", "box"]} labels={{ radial: t("shape.radial"), round: t("shape.round"), oval: t("shape.oval"), box: t("shape.box") }} value={hornShape} onChange={set.hornShape} />
              </Card>

              <Card title={t("card.throat")} id="throat">
                <SegmentedButtons
                  options={[...THROAT_SIZES.map(th => th.diameter), THROAT_CUSTOM]}
                  labels={{ ...Object.fromEntries(THROAT_SIZES.map(th => [th.diameter, th.labelKey ? t(th.labelKey) : th.label])), [THROAT_CUSTOM]: t("throat.custom") }}
                  value={throatCustom ? THROAT_CUSTOM : throatDiam} onChange={selectThroat} />
                {throatCustom && <Slider label={t("throat.diameter")} value={throatDiam} min={THROAT_RANGE.min} max={THROAT_RANGE.max} step={0.1} unit="mm" onChange={set.throatDiam} />}
              </Card>

              {!oval && <Card title={t("card.geometry")} id="geometrie" info={t(round ? "geometry.lengthFromThroat" : g.showRaumecke ? "geometry.lengthFromCorner" : "geometry.lengthFromFlange")}>
                <Slider label={t("geometry.openingAngle")} value={round ? roundAngle : openingAngle} defaultValue={round ? D.roundAngle : D.openingAngle} min={round ? 10 : 60} max={160} step={1} unit="°" onChange={round ? set.roundAngle : set.openingAngle} />
                <Slider label={t("geometry.length")} value={shown("L", LClamped)} defaultValue={round ? D.roundL : D.L} min={Lmin} max={Lmax} step={5} unit="mm" onChange={round ? set.roundL : set.L} />
                {warnings.raumecke && <Warn>{t("warn.cornerLimit", { mm: LMaxRaumecke.toFixed(0) })}</Warn>}
                <Slider label={t("geometry.tractrixLength")} value={shown("Lt", LtClamped)} defaultValue={round ? D.roundLt : D.Lt} min={LtMin} max={LtMax} step={1} unit="mm" onChange={round ? set.roundLt : set.Lt} />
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
                <Slider label={t("profile.mouthHeight")} value={hMouth} defaultValue={D.hMouth} min={Math.ceil(rt * 2)} max={600} step={1} unit="mm" onChange={set.hMouth} />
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
              </Card>}

              {/* Ecken & Übergang direkt beieinander (statt zwischen Throat & Profil getrennt) */}
              {box && <Card title={t("card.corners")} id="ecken">
                <Toggle label={t("throat.morph")} checked={morphOn} onChange={set.morphOn} info={t("throat.morphHint")} />
                {morphOn && morph?.r > 0 && !mouthRoundOn && <Slider label={t("throat.morphLength")} value={shown("morphLength", morph.length)} min={1} max={Math.max(1, Math.floor(morph.max))} step={1} unit="mm" onChange={set.morphLength} />}
                {morphOn && !mouthRoundOn && morph?.limited && <Warn>{t("warn.morphLimited", { mm: morph.length.toFixed(0) })}</Warn>}
                <Toggle label={t("profile.mouthRound")} checked={mouthRoundOn} onChange={set.mouthRoundOn} info={t("profile.mouthRoundHint")} />
                {mouthRoundOn && <Slider label={t("profile.mouthRoundRadius")} value={mouthRoundR} min={1} max={Math.max(1, Math.floor(maxMouthRound(hMouth / 2, s?.arcR)))} step={1} unit="mm" onChange={set.mouthRoundR} />}
                {mouthRoundOn && morph?.mouth && morph.mouth.R < mouthRoundR && <Warn>{t("warn.mouthRoundLimited", { mm: morph.mouth.R.toFixed(0) })}</Warn>}
              </Card>}

              {/* Treibermaße & Raumecke vereint */}
              {radial && <Card title={t("card.driverPlacement")} id="treiber">
                <Slider label={t("driver.width")} value={dw} defaultValue={D.dw} min={10} max={300} step={1} unit="mm" onChange={set.dw} />
                <Slider label={t("driver.depth")} value={dh} defaultValue={D.dh} min={10} max={250} step={1} unit="mm" onChange={set.dh} />
                <div style={{ marginTop: 4 }}>
                  <Toggle label={t("placement.corner")} checked={showRaumecke} onChange={toggleRaumecke} info={t("placement.cornerHint")} />
                </div>
              </Card>}
            </>}

            {/* ── TAB 2: KÖRPER ───────────────────────────────────────────── */}
            {activeTab === "body" && <>
              {/* 1. Wandstärke + Empfehlung direkt zusammen + Kanten + Mundabschluss/Mundflansch */}
              <Card title={t("construction.wall")} info={t("construction.wallHint")} toggle={{ checked: showWandstaerke, onChange: set.showWandstaerke }}>
                <Slider label={t("construction.wallThickness")} value={wandstaerke} defaultValue={D.wandstaerke} min={1} max={100} step={1} unit="mm" onChange={set.wandstaerke} />
                {s && (!oval || boxShape) && !ellipse && (
                  <WallAdviceInline advice={advice} wall={wall} t={t} onApply={applyWallAdvice}
                    material={wallMaterial} onMaterial={set.wallMaterial} customE={wallE} onCustomE={set.wallE}
                    customRho={wallRho} onCustomRho={set.wallRho} limit={wallLimit} onLimit={set.wallLimit} />
                )}
                {box && <Toggle label={t("construction.roundEdges")} checked={edgeOn} onChange={set.edgeOn} />}
                {box && edgeOn && <Slider label={t("construction.edgeRadius")} value={Math.min(edgeR ?? wandstaerke, wandstaerke)} min={1} max={wandstaerke} step={1} unit="mm" onChange={set.edgeR} />}
                <Group title={t("oval.rim.title")} info={t(!radial && mouthFlangeOn ? "construction.mouthFlangeInfo" : "oval.rim.hint." + (oval ? rimSel.mode : rimSel.mode === "angle" ? "angleMouth" : "wall"))}>
                  <SegmentedButtons
                    options={rimOptions}
                    labels={{ plane: t("oval.rim.plane"), wall: t("oval.rim.wall"), angle: t("oval.rim.angle"), mouthFlange: t("construction.mouthFlange") }}
                    value={rimChoiceValue}
                    onChange={setRimChoice} />
                  {!(mouthFlangeOn && !radial) && rimSel.mode === "angle" && (
                    <Slider label={t(oval ? "oval.rim.angleLabel" : "oval.rim.angleLabelMouth")} value={rimSel.angle} min={0} max={80} step={1} unit="°" onChange={rimSel.setAngle} />
                  )}
                  {!radial && mouthFlangeOn && <>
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
                  </>}
                </Group>
              </Card>

              {/* 2. Flansch am Throat – direkt mit seinen Reglern zusammen */}
              {showWandstaerke ? (
                <Card title={t("construction.flange")} toggle={{ checked: flangeOn, onChange: set.flangeOn }}>
                  {flange && <>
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
                      <Group title={t("flange.ribs")} info={t("flange.ribsHint", { n: holeCount })} toggle={{ checked: ribsOn, onChange: set.ribsOn }}>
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
                      </Group>
                    </>}
                    <Toggle label={t("flange.round")} checked={roundOn} onChange={set.roundOn} info={t("flange.roundHint")} />
                    {roundOn && <Slider label={t("flange.roundRadius")} value={roundR} min={0.5} max={10} step={0.5} unit="mm" onChange={set.roundR} />}
                  </>}
                </Card>
              ) : (
                <Card title={t("construction.flange")} id="flansch">
                  <Note>{t("volume.noWall")}</Note>
                </Card>
              )}

              {/* 3. Lamellen (eigenständig) */}
              {box && (
                <Card title={t("construction.vanes")} info={t("construction.vanesInfo")} toggle={{ checked: vanesOn, onChange: set.vanesOn }}>
                  {vaneLimits && <>
                    <Slider label={t("vanes.count")} value={vaneCount} min={1} max={8} step={1} unit="" onChange={set.vaneCount} />
                    <Slider label={t("vanes.thickness")} value={vaneThickness} min={0.5} max={10} step={0.5} unit="mm" onChange={set.vaneThickness} />
                    <SegmentedButtons options={VANE_START_MODES} labels={{ z: t("vanes.mode.z"), channel: t("vanes.mode.channel") }}
                      value={vaneStartMode} onChange={changeVaneStartMode} />
                    <MmRangeSlider label={t("vanes.start." + vaneStartMode)} value={vaneStart} range={vaneLimits[vaneStartMode]} onChange={set.vaneStart} />
                    <SegmentedButtons options={VANE_END_MODES} labels={{ mouth: t("vanes.mode.mouth"), z: t("vanes.mode.z"), channel: t("vanes.mode.channel") }}
                      value={vaneEndMode} onChange={changeVaneEndMode} />
                    {vaneEndMode !== "mouth" && <MmRangeSlider label={t("vanes.end." + vaneEndMode)} value={vaneEnd} onChange={set.vaneEnd}
                      range={vaneEndMode === "channel" && vanes?.endChannelRange ? vanes.endChannelRange : vaneLimits[vaneEndMode]} />}
                    <Toggle label={t("vanes.tipStart")} checked={vaneTipStart} onChange={set.vaneTipStart} info={t("vanes.tipInfo")} />
                    <Toggle label={t("vanes.tipEnd")} checked={vaneTipEnd} onChange={set.vaneTipEnd} />
                    {(vaneTipStart || vaneTipEnd) && <Slider label={t("vanes.tipLength")} value={vaneTipLength} min={2} max={40} step={1} unit="mm" onChange={set.vaneTipLength} />}
                    <Toggle label={t("vanes.stagger")} checked={vaneStagger} onChange={set.vaneStagger} info={vaneStartMode === "channel" ? <>{t("vanes.staggerInfo")}<br />{t("vanes.stageShared")}</> : t("vanes.staggerInfo")} />
                    {vaneStagger && (() => {
                      const shared = vaneStartMode === "channel", byChannel = shared || vaneStageMode === "channel";
                      return <>
                        {!shared && <SegmentedButtons options={VANE_STAGE_MODES} labels={{ z: t("vanes.mode.z"), channel: t("vanes.mode.channel") }} value={vaneStageMode} onChange={set.vaneStageMode} />}
                        {byChannel && <Toggle label={t("vanes.stagesAuto")} checked={vaneStagesAuto} onChange={set.vaneStagesAuto} info={t("vanes.stagesAutoInfo")} />}
                        {!(byChannel && vaneStagesAuto) && <Slider label={t("vanes.stages")} value={vaneStages} min={1} max={3} step={1} unit="" onChange={set.vaneStages} />}
                        {shared ? null : byChannel
                          ? <Slider label={t("vanes.stageChannel")} value={vaneStageChannel} min={5} max={120} step={1} unit="mm" onChange={set.vaneStageChannel} />
                          : [[vaneStageZ1, set.vaneStageZ1], [vaneStageZ2, set.vaneStageZ2], [vaneStageZ3, set.vaneStageZ3]].slice(0, vaneStages).map(([value, onChange], i) =>
                            <MmRangeSlider key={i} label={t("vanes.stageZ", { n: i + 1 })} value={value} range={vaneLimits.z} onChange={onChange} />)}
                      </>;
                    })()}
                    {vanes?.ok && vanes.stageStarts.length > 0 && <Note>{t("vanes.staggerSummary", { total: vanes.count, base: vanes.baseCount, zs: vanes.stageStarts.map(z => z.toFixed(0)).join(" / ") })}</Note>}
                    {vanes?.ok && vanes.staggerLimited && <Warn>{t("warn.vanesStaggerLimited")}</Warn>}
                    {vanes?.ok && <Note>{t("vanes.summary", {
                      sectors: vanes.count + 1, deg: (vanes.endAngle * 180 / Math.PI).toFixed(1), z0: vanes.atThroat ? "0" : vanes.zStart.toFixed(0), z1: vanes.zEnd.toFixed(0),
                      c0: vanes.channelStart.toFixed(0), c1: vanes.channelEnd.toFixed(0),
                    })}</Note>}
                    {vanes && !vanes.ok && <Warn>{t("warn.vanesNone")}</Warn>}
                    {vanes?.ok && (vanes.startLimited || vanes.endLimited) && <Warn>{t("warn.vanesLimited")}</Warn>}
                  </>}
                </Card>
              )}

              {/* 4. Wandrippen / Mantelrippen */}
              {box && s && <WallRibsCard v={designValues} set={set} ribs={wallRibs?.mantle ? null : wallRibs} wall={wall} zMouth={s.zApex} capAuto={g.hMouth / 2 + wall} capMin={rt + wall} stats={volumes?.wallRibs} t={t} />}
              {(s?.oval || s?.round || s?.ellipse) && <MantleRibsCard v={designValues} set={set} ribs={wallRibs?.mantle ? wallRibs : null} wall={wall} L={wallRibs?.mantle ? wallRibs.L : s.oval ? s.L : s.zApex} stats={volumes?.wallRibs} t={t} />}
            </>}

            {/* ── TAB 3: AKUSTIK ──────────────────────────────────────────── */}
            {activeTab === "acoustics" && <>
              <Card title={t("card.simulation")} info={t("sim.hint")} toggle={{ checked: simOn, onChange: setSimOn }}>
                {wantWave ? <Note>{t("sim.followsMount", { mouth: MOUTH_LABELS[waveMouth] })}</Note> : <Group title={t("sim.radiation")} first info={simMouth === "auto" || mouth !== "2pi"
                  ? [simMouth === "auto" && t(radial && showRaumecke ? "sim.autoCorner" : "sim.autoBaffle"), mouth !== "2pi" && t("sim.approximation")].filter(Boolean).join(" ")
                  : null}>
                  <SegmentedButtons options={MOUTH_OPTIONS} labels={{ ...MOUTH_LABELS, auto: t("sim.auto") }} value={simMouth} onChange={set.abstrahlung} />
                </Group>}
                <Slider label={t("sim.temperature")} value={simTemp} defaultValue={D.simTemp} min={-10} max={40} step={1} unit="°C" onChange={set.simTemp} />
                <Toggle label={t("sim.showPhase")} checked={simPhase} onChange={setSimPhase} />
                <Toggle label={t("sim.band")} checked={simBand} onChange={setSimBand} info={t("sim.bandInfo", { n: UNCERTAINTY_HORNS })} />
                {simBand && bandGap && <Note>{t("sim.bandNone." + bandGap)}</Note>}
                {simPhase && <Toggle label={t("sim.removeDelay")} checked={simNoDelay} onChange={setSimNoDelay}
                  info={sim && t("sim.delayHint", {
                    ms: (sim.delay * 1e3).toLocaleString(LANGUAGES[lang].locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                    mm: (sim.delayPath * 1e3).toLocaleString(LANGUAGES[lang].locale, { maximumFractionDigits: 1 }),
                  })} />}
                {sim && <Button onClick={() => reportSave(() => exportCSV(simResult))}>{t("sim.csv")}</Button>}
              </Card>

              {s && <Card title={t("card.crossSection")} id="querschnitt">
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
              </Card>}

              {simOn && <Card title={t("sim.driverData")} id="simulation.treiber" info={<>
                {driver.massIs === "Mms" && <>{t("sim.mmsNote")}<br /></>}
                {t("sim.chamberNote")}{driver.Vtc > 0 && driver.Atc === 0 ? t("sim.atcNote") : ""}
              </>}>
                <DriverPresets driver={driver} onSelect={set.driver} userPresets={userDriverPresets} onUserPresets={setUserDriverPresets} t={t} />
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
              </Card>}

              <UpdatesCard />
            </>}
          </div>
        </aside>

        {/* Ziehbarer Splitter: Seitenleiste ↔ Ansichten */}
        <Splitter axis="x" title={t("ui.splitterReset")}
          onDrag={dx => setSidebarWidth(w => clamp(w + dx, 320, 520))}
          onReset={() => setSidebarWidth(SIDEBAR_WIDTH)} />

        {/* RECHTER HAUPTBEREICH: ANSICHTEN + LIVE-KPI-LEISTE */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0, position: "relative" }}>
          <div ref={viewAreaRef} style={{ flex: 1, display: "flex", flexDirection: "column", padding: "8px 8px 8px 4px", gap: 0, overflow: "hidden", minWidth: 0, minHeight: 0 }}>
            {layout === "2d3d" ? (
              <div style={{ flex: 1, display: "flex", gap: 8, minHeight: 0 }}>
                <div style={{ flex: 5, display: "flex", flexDirection: "column", gap: 8, minHeight: 0, minWidth: 0 }}>
                  <ViewPanel flex={1} sidebarWidth={clamp(sidebarWidth, 320, 520)} full={fullView === "plan"} onToggleFull={() => toggleFull("plan")}>
                    {oval
                      ? <ProfilAchse s={s} axis="h" title={t("oval.horizontal")} color={COLOR.trak} shell={shellOuter?.h} flange={flange} mouthFlange={mouthFlange} />
                      : <Draufsicht s={s} rt={rt} dw={s?.round ? 0 : g.dw} dh={s?.round ? 0 : g.dh} L={LClamped}
                          showRaumecke={g.showRaumecke && !s?.round && !s?.oval} showWandstaerke={g.showWandstaerke} wandstaerke={g.wandstaerke} flange={flange} shellOuter={Array.isArray(shellOuter) ? shellOuter : null} vanes={vanes} wallRibs={wallRibs} mouthFlange={mouthFlange} />}
                  </ViewPanel>
                  {!round && <ViewPanel flex={1} sidebarWidth={clamp(sidebarWidth, 320, 520)} full={fullView === "side"} onToggleFull={() => toggleFull("side")}>
                    {radial
                      ? <Seitenriss s={s} rt={rt} dw={g.dw} dh={g.dh} L={LClamped} hMouth={g.hMouth} profile={profile} fillet={fillet} flange={flange} wall={wall} shellCut={shellCut} showRaumecke={g.showRaumecke} />
                      : <ProfilAchse s={s} axis="v" title={t("oval.vertical")} color={COLOR.horn} shell={shellOuter?.v} flange={flange} mouthFlange={mouthFlange} />}
                  </ViewPanel>}
                </div>
                <ViewPanel flex={7} sidebarWidth={clamp(sidebarWidth, 320, 520)} full={fullView === "3d"} onToggleFull={() => toggleFull("3d")}>
                  <Ansicht3D s={s} rt={rt} dw={s?.round || s?.oval ? 4 * rt : g.dw} dh={s?.round || s?.oval ? 2 * rt + 10 : g.dh} hMouth={s?.oval ? 2 * Math.max(s.xMouth, s.yMouth) : s?.round ? 2 * s.xMouth : g.hMouth} curve={g.curve} hypexT={g.hypexT} fillet={fillet} wall={wall} edgeR={edge} flange={flange} morph={morph} showRaumecke={g.showRaumecke && !s?.round && !s?.oval} vanes={vanes} wallRibs={wallRibs}
                    centroid={volumes?.shellCentroid} />
                </ViewPanel>
              </div>
            ) : layout === "acoustics" ? (
              <>
                <div style={{ flex: clamp(splitY, 0.25, 0.78), display: "flex", gap: 8, minHeight: 0 }}>
                  <ViewPanel flex={1} sidebarWidth={clamp(sidebarWidth, 320, 520)} full={fullView === "plan"} onToggleFull={() => toggleFull("plan")}>
                    {oval
                      ? <ProfilAchse s={s} axis="h" title={t("oval.horizontal")} color={COLOR.trak} shell={shellOuter?.h} flange={flange} mouthFlange={mouthFlange} />
                      : <Draufsicht s={s} rt={rt} dw={s?.round ? 0 : g.dw} dh={s?.round ? 0 : g.dh} L={LClamped}
                          showRaumecke={g.showRaumecke && !s?.round && !s?.oval} showWandstaerke={g.showWandstaerke} wandstaerke={g.wandstaerke} flange={flange} shellOuter={Array.isArray(shellOuter) ? shellOuter : null} vanes={vanes} wallRibs={wallRibs} mouthFlange={mouthFlange} />}
                  </ViewPanel>
                  {!round && <ViewPanel flex={1} sidebarWidth={clamp(sidebarWidth, 320, 520)} full={fullView === "side"} onToggleFull={() => toggleFull("side")}>
                    {radial
                      ? <Seitenriss s={s} rt={rt} dw={g.dw} dh={g.dh} L={LClamped} hMouth={g.hMouth} profile={profile} fillet={fillet} flange={flange} wall={wall} shellCut={shellCut} showRaumecke={g.showRaumecke} />
                      : <ProfilAchse s={s} axis="v" title={t("oval.vertical")} color={COLOR.horn} shell={shellOuter?.v} flange={flange} mouthFlange={mouthFlange} />}
                  </ViewPanel>}
                </div>
                <Splitter axis="y" title={t("ui.splitterReset")}
                  onDrag={dy => { const h = viewAreaRef.current?.clientHeight || 600; setSplitY(r => clamp(r + dy / h, 0.25, 0.78)); }}
                  onReset={() => setSplitY(0.55)} />
                <div style={{ flex: 1 - clamp(splitY, 0.25, 0.78), display: "flex", gap: 8, minHeight: 0 }}>
                  <ViewPanel flex={1} grid sidebarWidth={clamp(sidebarWidth, 320, 520)} full={fullView === "fr"} onToggleFull={() => toggleFull("fr")}>
                    {sim
                      ? <Frequenzgang result={simResult} fLimit={sim.fLimit} mouth={radiation} computed={sim.computed} pending={wantWave && !wave} showPhase={simPhase} placeholder={isPlaceholder(p.driver)} band={simBand && !bandGap} reference={abReference} />
                      : <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, color: UI.muted, fontSize: 12 }}>
                          <span>{t("sim.offHint")}</span>
                          <div style={{ width: 200 }}><Button primary onClick={() => setSimOn(true)}>{t("sim.enable")}</Button></div>
                        </div>}
                  </ViewPanel>
                </div>
              </>
            ) : (
              <>
                <div style={{ flex: (!round || sim) ? clamp(splitY, 0.25, 0.78) : 1, display: "flex", gap: 8, minHeight: 0 }}>
                  <ViewPanel flex={1} sidebarWidth={clamp(sidebarWidth, 320, 520)} full={fullView === "plan"} onToggleFull={() => toggleFull("plan")}>
                    {oval
                      ? <ProfilAchse s={s} axis="h" title={t("oval.horizontal")} color={COLOR.trak} shell={shellOuter?.h} flange={flange} mouthFlange={mouthFlange} />
                      : <Draufsicht s={s} rt={rt} dw={s?.round ? 0 : g.dw} dh={s?.round ? 0 : g.dh} L={LClamped}
                          showRaumecke={g.showRaumecke && !s?.round && !s?.oval} showWandstaerke={g.showWandstaerke} wandstaerke={g.wandstaerke} flange={flange} shellOuter={Array.isArray(shellOuter) ? shellOuter : null} vanes={vanes} wallRibs={wallRibs} mouthFlange={mouthFlange} />}
                  </ViewPanel>
                  <ViewPanel flex={1} sidebarWidth={clamp(sidebarWidth, 320, 520)} full={fullView === "3d"} onToggleFull={() => toggleFull("3d")}>
                    <Ansicht3D s={s} rt={rt} dw={s?.round || s?.oval ? 4 * rt : g.dw} dh={s?.round || s?.oval ? 2 * rt + 10 : g.dh} hMouth={s?.oval ? 2 * Math.max(s.xMouth, s.yMouth) : s?.round ? 2 * s.xMouth : g.hMouth} curve={g.curve} hypexT={g.hypexT} fillet={fillet} wall={wall} edgeR={edge} flange={flange} morph={morph} showRaumecke={g.showRaumecke && !s?.round && !s?.oval} vanes={vanes} wallRibs={wallRibs}
                      centroid={volumes?.shellCentroid} />
                  </ViewPanel>
                </div>
                {(!round || sim) && <>
                  <Splitter axis="y" title={t("ui.splitterReset")}
                    onDrag={dy => { const h = viewAreaRef.current?.clientHeight || 600; setSplitY(r => clamp(r + dy / h, 0.25, 0.78)); }}
                    onReset={() => setSplitY(0.55)} />
                  <div style={{ flex: 1 - clamp(splitY, 0.25, 0.78), display: "flex", gap: 8, minHeight: 0 }}>
                    {radial && <ViewPanel flex={1} sidebarWidth={clamp(sidebarWidth, 320, 520)} full={fullView === "side"} onToggleFull={() => toggleFull("side")}>
                      <Seitenriss s={s} rt={rt} dw={g.dw} dh={g.dh} L={LClamped} hMouth={g.hMouth} profile={profile} fillet={fillet} flange={flange} wall={wall} shellCut={shellCut} showRaumecke={g.showRaumecke} />
                    </ViewPanel>}
                    {oval && <ViewPanel flex={1} sidebarWidth={clamp(sidebarWidth, 320, 520)} full={fullView === "side"} onToggleFull={() => toggleFull("side")}>
                      <ProfilAchse s={s} axis="v" title={t("oval.vertical")} color={COLOR.horn} shell={shellOuter?.v} flange={flange} mouthFlange={mouthFlange} />
                    </ViewPanel>}
                    {sim && <ViewPanel flex={1} grid sidebarWidth={clamp(sidebarWidth, 320, 520)} full={fullView === "fr"} onToggleFull={() => toggleFull("fr")}>
                      <Frequenzgang result={simResult} fLimit={sim.fLimit} mouth={radiation} computed={sim.computed} pending={wantWave && !wave} showPhase={simPhase} placeholder={isPlaceholder(p.driver)} band={simBand && !bandGap} reference={abReference} />
                    </ViewPanel>}
                  </div>
                </>}
              </>
            )}
          </div>

          {/* Aufklappbare vollständige Kennwerte & Volumen (über der KPI-Leiste) */}
          {kpiOpen && s && (
            <div style={{
              position: "absolute", left: 8, right: 8, bottom: KPIBAR_HEIGHT + 6, zIndex: 80,
              background: UI.bg, border: `1px solid ${UI.borderControl}`, borderRadius: 4,
              boxShadow: "0 -6px 24px rgba(0,0,0,0.18)", padding: "12px 14px", maxHeight: "55vh", overflowY: "auto",
            }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
                  <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.12em", color: UI.label, textTransform: "uppercase" }}>
                    {t("card.keyFigures")} &amp; {t("card.volume")}
                  </span>
                  <span style={{ fontSize: 10.5, color: UI.muted }}>{t("kpi.pinHint")}</span>
                </div>
                <button type="button" onClick={() => setKpiOpen(false)} style={{
                  background: "none", border: "none", color: UI.muted, cursor: "pointer", fontSize: 13, padding: "0 4px",
                }}>✕</button>
              </div>
              <KeyFiguresDrawer entries={kpiEntries} pins={kpiPins} onTogglePin={toggleKpiPin} t={t} />
            </div>
          )}

          {/* ==================== LIVE-KPI-LEISTE (32 px) ==================== */}
          <KpiBar entries={kpiEntries} pins={kpiPins} wall={wall} advice={advice} open={kpiOpen} onToggle={() => setKpiOpen(o => !o)} t={t} />
        </div>
      </div>

      <Toast notice={notice} onClose={() => setNotice(null)} />
    </div>
    </AccentContext.Provider>
    </ThemeContext.Provider>
    </LanguageContext.Provider>
  );
}

/* ── TOP-BAR ─────────────────────────────────────────────────────────────── */

function TopBar({ t, projectName, isDirty, onOpen, onSave, history, abSlot, abHasOther, onSwitchAb, onCopyAb, layout, onLayout, theme, onTheme, accent, onAccent, lang, onLang, exportOpen, onToggleExport, hasExportWarn }) {
  const fileInput = useRef(null);
  const [resetArmed, setResetArmed] = useState(false);
  const [accentOpen, setAccentOpen] = useState(false);
  useEffect(() => {
    if (!resetArmed) return;
    const timer = setTimeout(() => setResetArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [resetArmed]);
  const handleReset = () => {
    if (!resetArmed) { setResetArmed(true); return; }
    clearSettings().finally(() => window.location.reload());
  };

  return (
    <header style={{
      height: TOPBAR_HEIGHT, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12,
      padding: "0 12px", background: UI.bg, borderBottom: `1px solid ${UI.border}`, userSelect: "none",
    }}>
      {/* Links: Marke + Dateiname */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7, flexShrink: 0 }}>
          <span aria-hidden style={{ width: 8, height: 8, borderRadius: "50%", background: UI.signal }} />
          <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: "0.14em", color: UI.text }}>RADIALHORN</span>
        </div>
        <span aria-hidden style={{ width: 1, height: 14, background: UI.borderControl, flexShrink: 0 }} />
        <span title={projectName} style={{ fontSize: 11, fontFamily: FONT, color: UI.label, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {projectName}
        </span>
        {isDirty && <span title={t("project.unsaved")} style={{ width: 6, height: 6, borderRadius: "50%", background: UI.signal, flexShrink: 0 }} />}
      </div>

      {/* Mitte: Datei / Verlauf / Reset + Layout-Presets */}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 2, padding: 2, borderRadius: 3, border: `1px solid ${UI.border}`, background: UI.input }}>
          <IconBtn title={t("project.open")} onClick={() => fileInput.current.click()}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 7v10a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-6l-2-2H5a2 2 0 0 0-2 2z" /></svg>
          </IconBtn>
          <IconBtn title={t("project.save")} onClick={onSave}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><polyline points="17 21 17 13 7 13 7 21" /><polyline points="7 3 7 8 15 8" /></svg>
          </IconBtn>
          <span aria-hidden style={{ width: 1, height: 12, background: UI.border, margin: "0 2px" }} />
          <IconBtn title={`${t("history.undo")} (${t("history.undoKey")})`} onClick={history.undo} disabled={!history.canUndo}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" /></svg>
          </IconBtn>
          <IconBtn title={`${t("history.redo")} (${t("history.redoKey")})`} onClick={history.redo} disabled={!history.canRedo}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M21 7v6h-6" /><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13" /></svg>
          </IconBtn>
          <span aria-hidden style={{ width: 1, height: 12, background: UI.border, margin: "0 2px" }} />
          <IconBtn title={resetArmed ? t("reset.confirm") : t("reset.button")} onClick={handleReset} active={resetArmed}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
          </IconBtn>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden aria-label={t("project.open")}
            onChange={e => { const file = e.target.files[0]; e.target.value = ""; if (file) onOpen(file); }} />
        </div>

        {/* A/B-Profile */}
        <div role="group" aria-label={t("ab.aria")} style={{ display: "flex", alignItems: "center", gap: 2, padding: 2, borderRadius: 3, border: `1px solid ${UI.border}`, background: UI.input }}>
          {["A", "B"].map(slot => {
            const active = abSlot === slot;
            return (
              <button key={slot} type="button" onClick={() => onSwitchAb(slot)} aria-pressed={active}
                title={t("ab.switchTitle", { slot })} style={{
                  height: 22, minWidth: 24, padding: "0 6px", borderRadius: 2, border: `1px solid ${active ? UI.activeBorder : "transparent"}`, cursor: "pointer",
                  background: active ? UI.activeBg : "transparent", color: active ? UI.activeText : UI.label,
                  fontFamily: FONT, fontSize: 11, fontWeight: active ? 600 : 400, opacity: !active && !abHasOther && slot === "B" ? 0.6 : 1,
                }}>{slot}</button>
            );
          })}
          <span aria-hidden style={{ width: 1, height: 12, background: UI.border, margin: "0 1px" }} />
          <button type="button" onClick={onCopyAb} title={t("ab.copyTitle", { from: abSlot, to: abSlot === "A" ? "B" : "A" })} style={{
            height: 22, padding: "0 6px", borderRadius: 2, border: "none", cursor: "pointer",
            background: "transparent", color: UI.label, fontFamily: FONT, fontSize: 10,
          }}>{abSlot}→{abSlot === "A" ? "B" : "A"}</button>
        </div>

        {/* Layout-Presets */}
        <div role="group" aria-label={t("layout.aria")} style={{ display: "flex", alignItems: "center", gap: 2, padding: 2, borderRadius: 3, border: `1px solid ${UI.border}`, background: UI.input }}>
          {[
            { id: "2x2", label: "2×2" },
            { id: "2d3d", label: "2D + 3D" },
            { id: "acoustics", label: t("tabs.acoustics") },
          ].map(l => {
            const active = layout === l.id;
            return (
              <button key={l.id} type="button" onClick={() => onLayout(l.id)} aria-pressed={active} style={{
                height: 22, padding: "0 8px", borderRadius: 2, border: `1px solid ${active ? UI.activeBorder : "transparent"}`, cursor: "pointer",
                background: active ? UI.activeBg : "transparent", color: active ? UI.activeText : UI.label,
                fontFamily: FONT_UI, fontSize: 10.5, fontWeight: active ? 500 : 400,
              }}>{l.label}</button>
            );
          })}
        </div>
      </div>

      {/* Rechts: Akzentfarbe, Hell/Dunkel, DE/EN, Export */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0, position: "relative" }}>
        <button type="button" onClick={() => setAccentOpen(o => !o)} title={t("accent.title")} aria-label={t("accent.title")} aria-expanded={accentOpen} style={{
          width: 26, height: 26, padding: 0, borderRadius: 3, border: `1px solid ${accentOpen ? UI.signal : UI.border}`,
          background: UI.input, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer",
        }}>
          <span aria-hidden style={{ width: 12, height: 12, borderRadius: "50%", background: UI.signal }} />
        </button>
        {accentOpen && (
          <>
            <div onClick={() => setAccentOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 940 }} />
            <div role="dialog" aria-label={t("accent.title")} style={{
              position: "absolute", top: 32, right: 120, zIndex: 950, padding: "8px 10px", borderRadius: 4,
              background: UI.bg, border: `1px solid ${UI.borderControl}`, boxShadow: "0 8px 24px rgba(0,0,0,0.22)",
              display: "flex", alignItems: "center", gap: 7,
            }}>
              {ACCENT_KEYS.map(key => {
                const hex = ACCENTS[key][theme];
                const active = accent === key;
                return (
                  <button key={key} type="button" title={t("accent." + key)} aria-label={t("accent." + key)} aria-pressed={active}
                    onClick={() => { onAccent(key); setAccentOpen(false); }} style={{
                      width: 20, height: 20, padding: 0, borderRadius: "50%", cursor: "pointer", background: hex,
                      border: active ? `2px solid ${UI.text}` : `1px solid ${UI.borderControl}`,
                      boxShadow: active ? `0 0 0 2px ${UI.bg} inset` : "none",
                    }} />
                );
              })}
            </div>
          </>
        )}

        <button type="button" onClick={onTheme} title={t("theme.toggle")} style={{
          height: 26, padding: "0 8px", borderRadius: 3, border: `1px solid ${UI.border}`, background: UI.input,
          color: UI.label, fontFamily: FONT_UI, fontSize: 11, display: "flex", alignItems: "center", gap: 5, cursor: "pointer",
        }}>
          {theme === "dark"
            ? <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>
            : <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="5" /><line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" /><line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" /><line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" /></svg>}
          <span>{t(theme === "dark" ? "theme.dark" : "theme.light")}</span>
        </button>

        <div role="group" aria-label={t("app.language")} style={{ display: "flex", borderRadius: 3, border: `1px solid ${UI.border}`, overflow: "hidden" }}>
          {Object.entries(LANGUAGES).map(([code, { name }]) => {
            const active = lang === code;
            return (
              <button key={code} type="button" onClick={() => onLang(code)} aria-pressed={active} title={name} style={{
                height: 24, padding: "0 6px", border: "none", fontSize: 10, fontFamily: FONT, fontWeight: active ? 500 : 400, cursor: "pointer",
                background: active ? UI.activeBg : UI.input, color: active ? UI.activeText : UI.label,
              }}>{code.toUpperCase()}</button>
            );
          })}
        </div>

        <button type="button" onClick={onToggleExport} aria-expanded={exportOpen} style={{
          height: 26, padding: "0 10px", borderRadius: 3, border: `1px solid ${UI.signal}`,
          background: UI.signal, color: UI.accentText, fontFamily: FONT_UI, fontSize: 11, fontWeight: 500,
          display: "flex", alignItems: "center", gap: 5, cursor: "pointer",
        }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
          <span>{t("card.export")}</span>
          {hasExportWarn && <span aria-hidden style={{ width: 6, height: 6, borderRadius: "50%", background: "#fff" }} />}
          <span aria-hidden style={{ fontSize: 9, opacity: 0.85 }}>▾</span>
        </button>
      </div>
    </header>
  );
}

function IconBtn({ title, onClick, disabled = false, active = false, children }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled} style={{
      width: 24, height: 22, padding: 0, borderRadius: 2, border: "none",
      display: "flex", alignItems: "center", justifyContent: "center",
      background: active ? UI.accent : "transparent",
      color: active ? UI.accentText : UI.label,
      opacity: disabled ? 0.35 : 1, cursor: disabled ? "default" : "pointer",
    }}>{children}</button>
  );
}

/* ── EXPORT-POPOVER ──────────────────────────────────────────────────────── */

function ExportPopover({ t, s, oval, wall, flange, vanes, wallRibs, pdfDimensions, setPdfDimensions, stepFuse, setStepFuse, conflictText, exporting, onClose, onExportDxf, onExportPdf, onExportStl, onExportStep }) {
  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 940 }} />
      <div role="dialog" aria-label={t("card.export")} style={{
        position: "fixed", top: TOPBAR_HEIGHT + 4, right: 12, width: 290, zIndex: 950,
        background: UI.bg, border: `1px solid ${UI.borderControl}`, borderRadius: 4,
        boxShadow: "0 10px 30px rgba(0,0,0,0.24)", padding: "12px 14px 8px",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.12em", color: UI.label, textTransform: "uppercase" }}>{t("card.export")}</span>
          <button type="button" onClick={onClose} style={{ background: "none", border: "none", color: UI.muted, cursor: "pointer", fontSize: 12 }}>✕</button>
        </div>
        <Note>{t(oval ? "oval.dxfHint" : "export.dxfHint")}</Note>
        <Toggle label={t("export.dimensions")} checked={pdfDimensions} onChange={setPdfDimensions} info={t("export.dimensionsHint")} />
        {flange?.invalidHoles > 0 && <Warn>{conflictText(flange.invalidHoles)}: {t("export.conflictCard")}</Warn>}
        {(flange?.ribs || (wall > 0 && vanes?.ok) || wallRibs) && (
          <Toggle label={t("export.stepFuse")} checked={stepFuse} onChange={setStepFuse} info={t("export.stepFuseInfo")} />
        )}
        <div style={{ marginTop: 6 }}>
          <Button primary disabled={!s} onClick={onExportDxf}>{t("export.dxf")}</Button>
          <Button disabled={!s} onClick={onExportPdf}>{t("export.pdf")}</Button>
          <Button disabled={!s || exporting} title={exporting ? t("export.busy") : undefined} onClick={onExportStl}>{wall > 0 ? t(flange ? "export.stlShellFlange" : "export.stlShell", { mm: wall }) : t("export.stlAir")}</Button>
          <Button disabled={!s || exporting} title={exporting ? t("export.busy") : undefined} onClick={onExportStep}>{wall > 0 ? t(flange ? "export.stepShellFlange" : "export.stepShell", { mm: wall }) : t("export.stepAir")}</Button>
        </div>
      </div>
    </>
  );
}

/* ── LIVE-KPI-LEISTE & KENNWERTE-DRAWER ──────────────────────────────────── */

const DEFAULT_KPI_PINS = ["dimensions", "acousticRange", "shellVol"];

function buildKpiEntries({ s, rt, hMouth, profile, roundThroat, morph, vanes, volumes, wall, outerWidth, outerHeight, t }) {
  if (!s) return [];
  const { fcLow, fcCut, fcHigh } = frequencyEstimates(s, rt, hMouth, roundThroat, morph);
  const litres = v => v === null || v === undefined ? "–" : (v / 1e6).toFixed(2) + " L";
  const wVal = outerWidth ?? 2 * s.xMouth;
  const hVal = s.round ? wVal : s.oval ? (outerHeight ?? 2 * s.yMouth) : (hMouth + 2 * wall);
  const lVal = s.oval ? s.L : s.round ? s.zMouth : s.zApex;
  const dimText = s.round
    ? `Ø ${wVal.toFixed(0)} × ${lVal.toFixed(0)} mm`
    : `${wVal.toFixed(0)} × ${hVal.toFixed(0)} × ${lVal.toFixed(0)} mm`;

  const list = [
    { id: "dimensions",    label: t("kpi.dimensions"),    value: dimText },
    { id: "acousticRange", label: t("kpi.acousticRange"), value: `${formatHz(fcLow)} – ${formatHz(fcHigh)} Hz` },
    { id: "shellVol",      label: t("volume.shell"),      value: litres(volumes?.shell) },
    ...(s.oval ? [
      { id: "mouthWidth",  label: t("key.mouthWidth"),  value: (2 * s.xMouth).toFixed(1) + " mm" },
      { id: "mouthHeight", label: t("key.mouthHeight"), value: (2 * s.yMouth).toFixed(1) + " mm" },
      ...(outerWidth ? [{ id: "outerWidth", label: t("key.outerWidth"), value: outerWidth.toFixed(1) + " mm" }] : []),
      ...(outerHeight ? [{ id: "outerHeight", label: t("key.outerHeight"), value: outerHeight.toFixed(1) + " mm" }] : []),
      { id: "length",      label: t("key.length"),      value: s.L.toFixed(1) + " mm" },
      { id: "ovalAngleH",  label: t("key.ovalAngleH"),  value: (2 * s.throatAngleH * 180 / Math.PI).toFixed(1) + "° / " + (2 * s.mouthAngleH * 180 / Math.PI).toFixed(1) + "°" },
      { id: "ovalAngleV",  label: t("key.ovalAngleV"),  value: (2 * s.throatAngleV * 180 / Math.PI).toFixed(1) + "° / " + (2 * s.mouthAngleV * 180 / Math.PI).toFixed(1) + "°" },
    ] : s.round ? [
      { id: "mouthDiam",   label: t("key.mouthDiameter"), value: (2 * s.xMouth).toFixed(1) + " mm" },
      ...(outerWidth ? [{ id: "outerDiam", label: t("key.outerDiameter"), value: outerWidth.toFixed(1) + " mm" }] : []),
      { id: "openAngle",   label: t("key.openingAngle"),  value: s.openingAngle + "°" },
      { id: "throatAngle", label: t("key.throatAngle"),   value: (2 * throatAngle(s) * 180 / Math.PI).toFixed(1) + "°" },
      { id: "length",      label: t("key.length"),        value: s.zMouth.toFixed(1) + " mm" },
    ] : [
      { id: "mouthWidth",  label: t("key.mouthWidth"),  value: (2 * s.xMouth).toFixed(1) + " mm" },
      ...(outerWidth ? [{ id: "outerWidth", label: t("key.outerWidth"), value: outerWidth.toFixed(1) + " mm" }] : []),
      { id: "mouthHeight", label: t("key.mouthHeight"), value: hMouth + " mm" },
      { id: "arcLength",   label: t("key.arcLength"),   value: s.arcLen.toFixed(1) + " mm" },
      { id: "vertAngle",   label: t("key.vertAngle"),   value: verticalMouthAngle(s, profile).toFixed(1) + "°" },
      { id: "horizAngle",  label: t("key.horizAngle"),  value: s.openingAngle + "°" },
      { id: "throatAngle", label: t("key.throatAngle"), value: (2 * throatAngle(s) * 180 / Math.PI).toFixed(1) + "°" },
      ...(vanes?.ok ? [{ id: "channelAngle", label: t("key.channelAngle"), value: (vanes.endAngle * 180 / Math.PI).toFixed(1) + "°" }] : []),
    ]),
    { id: "mouthArea", label: t("key.mouthArea"), value: (mouthArea(s, hMouth, morph) / 1e6).toFixed(4) + " m²" },
    { id: "fcLow",     label: t("key.fcLow"),     value: formatHz(fcLow) + " Hz" },
    { id: "fcCut",     label: t("key.fcCut"),     value: formatHz(fcCut) + " Hz" },
    { id: "fcHigh",    label: t("key.fcHigh"),    value: formatHz(fcHigh) + " Hz" },
    { id: "airVol",    label: t("volume.air"),    value: litres(volumes?.air) },
    { id: "outerVol",  label: t("volume.outer"),  value: litres(volumes?.outer) },
    ...(wall > 0 && volumes?.shellCentroid ? [{ id: "centroid", label: t("volume.centroidShell"), value: "z = " + volumes.shellCentroid[2].toFixed(1) + " mm" }] : []),
  ];
  return list;
}

function KpiBar({ entries, pins, wall, advice, open, onToggle, t }) {
  const byId = Object.fromEntries(entries.map(e => [e.id, e]));
  const pinned = pins.map(id => byId[id]).filter(Boolean);
  const shownItems = pinned.length > 0 ? pinned : entries.slice(0, 3);
  const wallColor = !wall ? UI.muted : { ok: UI.ok, tight: UI.warn, thin: UI.error }[advice?.status] ?? UI.ok;
  const wallText = !wall ? t("kpi.airOnly") : `${wall} mm${advice?.status ? " · " + t("kpi.wall." + advice.status) : ""}`;

  return (
    <footer style={{
      height: KPIBAR_HEIGHT, flexShrink: 0, borderTop: `1px solid ${UI.border}`, background: UI.bg,
      padding: "0 12px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12,
      fontSize: 11, overflowX: "auto", whiteSpace: "nowrap",
    }}>
      <button type="button" onClick={onToggle} title={t("kpi.toggleDetails")} style={{
        display: "flex", alignItems: "center", gap: 12, background: "none", border: "none", padding: 0, cursor: "pointer", color: UI.text,
      }}>
        {shownItems.map((item, idx) => (
          <span key={item.id} style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
            {idx > 0 && <KpiSep />}
            <KpiItem label={item.label} value={item.value} />
          </span>
        ))}
        <span style={{ fontSize: 10, color: UI.muted, marginLeft: 2 }}>{open ? "▾" : "▴"}</span>
      </button>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: FONT, fontSize: 11, color: UI.text }}>
        <span aria-hidden style={{ width: 7, height: 7, borderRadius: "50%", background: wallColor }} />
        <span>{wallText}</span>
      </div>
    </footer>
  );
}

function KpiItem({ label, value }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "baseline", gap: 5 }}>
      <span style={{ fontSize: 9.5, fontFamily: FONT_UI, color: UI.muted, textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</span>
      <span style={{ fontFamily: FONT, fontWeight: 500, fontSize: 11, color: UI.text }}>{value}</span>
    </span>
  );
}

function KpiSep() {
  return <span aria-hidden style={{ width: 1, height: 12, background: UI.borderControl }} />;
}

/* ── KOMPAKTE WANDSTÄRKE-EMPFEHLUNG (DIREKT BEI WANDSTÄRKE) ──────────────── */

const WallAdviceInline = memo(function WallAdviceInline({
  advice, wall, material, onMaterial, customE, onCustomE, customRho, onCustomRho, limit, onLimit, onApply, t,
}) {
  const [expanded, setExpanded] = useState(false);
  if (!advice) return null;
  const labels = Object.fromEntries(MATERIAL_KEYS.map(k => [k, t(`material.${k}`)]));
  const color = { ok: UI.ok, tight: UI.warn, thin: UI.error }[advice.status] ?? UI.muted;
  return (
    <div style={{ margin: "2px 0 8px", padding: "6px 8px", borderRadius: 3, border: `1px solid ${UI.border}`, background: UI.input }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <button type="button" onClick={() => setExpanded(e => !e)} style={{
          display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", padding: 0, cursor: "pointer",
          fontFamily: FONT_UI, fontSize: 11, color: UI.label, textAlign: "left",
        }}>
          <span aria-hidden style={{ width: 7, height: 7, borderRadius: "50%", background: color, flexShrink: 0 }} />
          <span>{t("wall.recommended")}: <strong style={{ fontFamily: FONT, color: UI.text }}>{advice.tRecommended.toFixed(1)} mm</strong></span>
          <span style={{ fontSize: 9, color: UI.muted }}>({labels[material]}) {expanded ? "▴" : "▾"}</span>
        </button>
        {wall < advice.tRecommended - 0.05 && (
          <button type="button" onClick={onApply} style={{
            height: 20, padding: "0 7px", borderRadius: 2, border: `1px solid ${UI.accent}`, background: UI.accentSoft,
            color: UI.accent, fontFamily: FONT_UI, fontSize: 10, fontWeight: 500, cursor: "pointer", flexShrink: 0,
          }}>{t("wall.applyShort")}</button>
        )}
      </div>
      {expanded && (
        <div style={{ marginTop: 8, paddingTop: 8, borderTop: `1px solid ${UI.border}` }}>
          <SegmentedButtons options={MATERIAL_KEYS} labels={labels} value={material} onChange={onMaterial} />
          {material === CUSTOM && <>
            <Slider label={t("wall.modulus")} value={customE} min={0.5} max={200} step={0.1} unit="GPa" onChange={onCustomE} />
            <Slider label={t("wall.density")} value={customRho} min={300} max={8000} step={10} unit="kg/m³" onChange={onCustomRho} />
          </>}
          <Slider label={t("wall.limit")} value={limit} min={1} max={20} step={0.5} unit="%" onChange={onLimit} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 6 }}>
            <Stat label={t("wall.compliance")} value={advice.compliance === null ? "–" : (advice.compliance * 100).toFixed(1) + " %"} />
            <Stat label={t("wall.mode")} value={Math.round(advice.fMode) + " Hz"} />
          </div>
          {advice.status && <Note style={{ color, marginBottom: 4 }}>● {t(`wall.status.${advice.status}`)}</Note>}
          <Button onClick={onApply}>{t("wall.apply")}</Button>
        </div>
      )}
    </div>
  );
});

/* ── HELFER ──────────────────────────────────────────────────────────────── */

function OvalAxisControls({ t, width = false, family, setFamily, mouth, setMouth, angle, setAngle, Lt, setLt, T, setT, rt, L }) {
  const inputs = PROFILE_INPUTS[family].flatMap(i => i.split("|").slice(0, 1));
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

function useNotice(ms) {
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    if (!notice || notice.kind === "error" || notice.kind === "warn" || notice.kind === "progress") return;
    const timer = setTimeout(() => setNotice(null), ms);
    return () => clearTimeout(timer);
  }, [notice, ms]);
  return [notice, setNotice];
}

function MmRangeSlider({ label, value, range: [lo, hi], onChange }) {
  const min = Math.floor(lo), max = Math.ceil(hi);
  return <Slider label={label} value={clamp(value, min, max)} min={min} max={max} step={1} unit="mm" onChange={onChange} />;
}

function ViewPanel({ flex, grid = false, sidebarWidth = SIDEBAR_WIDTH, full, onToggleFull, children }) {
  return (
    <div className={grid ? "rh-mm-grid" : undefined} style={{
      flex, background: grid ? undefined : UI.panel, borderRadius: 4, border: `1px solid ${UI.border}`,
      overflow: "hidden", minHeight: 0, minWidth: 0,
    }}>
      <FullscreenPanel grid={grid} sidebarWidth={sidebarWidth} full={full} onToggle={onToggleFull}>{children}</FullscreenPanel>
    </div>
  );
}

/** Treiber-Presets (typische Kompressionstreiber + eigene gespeicherte Presets). */
function DriverPresets({ driver, onSelect, userPresets, onUserPresets, t }) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const save = () => {
    const clean = name.trim();
    if (!clean) return;
    const next = [...userPresets.filter(p => p.name !== clean), { id: "u_" + Date.now(), name: clean, driver: { ...driver } }];
    onUserPresets(next);
    setName("");
    setSaving(false);
  };
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, marginBottom: 6 }}>
        {BUILTIN_DRIVER_PRESETS.map(pr => {
          const active = sameDriver(driver, pr.driver);
          return (
            <button key={pr.id} type="button" onClick={() => onSelect({ ...pr.driver })} aria-pressed={active} style={{
              height: 24, padding: "0 6px", borderRadius: 2, fontSize: 10.5, fontFamily: FONT_UI, cursor: "pointer",
              border: `1px solid ${active ? UI.activeBorder : UI.border}`,
              background: active ? UI.activeBg : UI.input,
              color: active ? UI.activeText : UI.label,
              overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
            }}>{t(pr.labelKey)}</button>
          );
        })}
      </div>
      {userPresets.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 6 }}>
          {userPresets.map(pr => {
            const active = sameDriver(driver, pr.driver);
            return (
              <div key={pr.id} style={{ display: "flex", gap: 4 }}>
                <button type="button" onClick={() => onSelect({ ...pr.driver })} aria-pressed={active} style={{
                  flex: 1, height: 24, padding: "0 8px", borderRadius: 2, fontSize: 10.5, fontFamily: FONT_UI, cursor: "pointer", textAlign: "left",
                  border: `1px solid ${active ? UI.activeBorder : UI.border}`,
                  background: active ? UI.activeBg : UI.input,
                  color: active ? UI.activeText : UI.text,
                  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                }}>{pr.name}</button>
                <button type="button" title={t("sim.preset.delete")} onClick={() => onUserPresets(list => list.filter(x => x.id !== pr.id))} style={{
                  width: 24, height: 24, borderRadius: 2, border: `1px solid ${UI.border}`, background: UI.input,
                  color: UI.muted, fontSize: 10, cursor: "pointer", padding: 0,
                }}>✕</button>
              </div>
            );
          })}
        </div>
      )}
      {saving ? (
        <div style={{ display: "flex", gap: 4 }}>
          <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder={t("sim.preset.namePlaceholder")}
            onKeyDown={e => { if (e.key === "Enter") save(); else if (e.key === "Escape") setSaving(false); }}
            style={{
              flex: 1, height: 24, padding: "0 7px", borderRadius: 2, border: `1px solid ${UI.borderControl}`,
              background: UI.input, color: UI.text, fontFamily: FONT_UI, fontSize: 11, boxSizing: "border-box",
            }} autoFocus />
          <button type="button" onClick={save} style={{
            height: 24, padding: "0 8px", borderRadius: 2, border: `1px solid ${UI.signal}`, background: UI.signal,
            color: UI.accentText, fontFamily: FONT_UI, fontSize: 10.5, cursor: "pointer",
          }}>{t("sim.preset.ok")}</button>
          <button type="button" onClick={() => setSaving(false)} style={{
            width: 24, height: 24, borderRadius: 2, border: `1px solid ${UI.border}`, background: UI.input,
            color: UI.muted, fontSize: 10, cursor: "pointer", padding: 0,
          }}>✕</button>
        </div>
      ) : (
        <button type="button" onClick={() => setSaving(true)} style={{
          width: "100%", height: 24, borderRadius: 2, border: `1px dashed ${UI.borderControl}`, background: "transparent",
          color: UI.muted, fontFamily: FONT_UI, fontSize: 10.5, cursor: "pointer",
        }}>{t("sim.preset.save")}</button>
      )}
    </div>
  );
}

const KeyFiguresDrawer = memo(function KeyFiguresDrawer({ entries, pins, onTogglePin, t }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(168px, 1fr))", gap: 6 }}>
      {entries.map(item => {
        const pinned = pins.includes(item.id);
        return (
          <button key={item.id} type="button" onClick={() => onTogglePin(item.id)} aria-pressed={pinned}
            title={t(pinned ? "kpi.unpin" : "kpi.pin")} style={{
              textAlign: "left", cursor: "pointer", borderRadius: 3, padding: "6px 9px",
              background: pinned ? UI.activeBg : UI.input,
              border: `1px solid ${pinned ? UI.activeBorder : UI.border}`,
              display: "flex", flexDirection: "column", gap: 2,
            }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, width: "100%" }}>
              <span style={{ fontSize: 9.5, color: pinned ? UI.activeText : UI.muted, letterSpacing: "0.06em", textTransform: "uppercase", fontFamily: FONT_UI }}>
                {item.label}
              </span>
              <span aria-hidden style={{ fontSize: 9, color: pinned ? UI.activeText : UI.muted, opacity: pinned ? 1 : 0.45 }}>
                {pinned ? "●" : "○"}
              </span>
            </div>
            <div style={{ fontSize: 12.5, fontWeight: 500, color: pinned ? UI.activeText : UI.text, fontFamily: FONT, fontVariantNumeric: "tabular-nums" }}>
              {item.value}
            </div>
          </button>
        );
      })}
    </div>
  );
});
