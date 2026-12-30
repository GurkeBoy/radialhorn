// Farben, Schrift und wiederkehrende SVG-Stile der Oberfläche
// (Braun / Technisches Zeichenbrett + RAL 2002, umschaltbar Light & Dark über CSS-Variablen).
import { createContext, useContext } from "react";

export const FONT = "'DM Mono', monospace";
export const FONT_UI = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, 'IBM Plex Sans', Roboto, sans-serif";

/** Außenbreite der Seitenleiste mit den Eingaben [px] inkl. Rahmen; das Vollbild einer Ansicht lässt sie frei. */
export const SIDEBAR_WIDTH = 380;
export const TOPBAR_HEIGHT = 40;
export const KPIBAR_HEIGHT = 32;

export const ThemeContext = createContext("light");
export const useTheme = () => useContext(ThemeContext);

export const ACCENT_KEYS = ["ral2002", "petrol", "pine", "cobalt", "brass"];
export const ACCENTS = {
  ral2002: { light: "#c83e2b", dark: "#b83b2c", lightRgb: "200, 62, 43",  darkRgb: "184, 59, 44" },
  petrol:  { light: "#1a6b73", dark: "#2b858e", lightRgb: "26, 107, 115", darkRgb: "43, 133, 142" },
  pine:    { light: "#26664a", dark: "#33805e", lightRgb: "38, 102, 74",  darkRgb: "51, 128, 94" },
  cobalt:  { light: "#27578a", dark: "#3b72ad", lightRgb: "39, 87, 138",  darkRgb: "59, 114, 173" },
  brass:   { light: "#9c6c1e", dark: "#b88635", lightRgb: "156, 108, 30", darkRgb: "184, 134, 53" },
};

export const AccentContext = createContext("ral2002");
export const useAccent = () => useContext(AccentContext);

/** Rohe Hex-Farben für WebGL / three.js (versteht keine CSS-Variablen). */
export const THEME_HEX = {
  light: {
    sceneBg: "#eae8e1",
    hornMaterial: "#d2cfc7",
    flangeMaterial: "#c83e2b",
    edge: "#59564f",
    gridCenter: "#9e9a90",
    gridLine: "#c4c0b6",
    driver: "#a39f97",
    corner: "#b54538",
    cut: "#b37a24",
    konflikt: "#dc2626",
    sections: {
      traktrix: "#b54538",
      klothoide: "#386fa4",
      linear: "#2d7a55",
      rim: "#b37a24",
      flansch: "#6f5ea8",
      lamellen: "#9b4d96",
      wandrippen: "#4a788c",
    },
    axes: { X: "#c83e2b", Y: "#2d7a55", Z: "#386fa4" },
  },
  dark: {
    sceneBg: "#171615",
    hornMaterial: "#99968f",
    flangeMaterial: "#b83b2c",
    edge: "#262522",
    gridCenter: "#47443e",
    gridLine: "#2b2926",
    driver: "#5e5b54",
    corner: "#de6f57",
    cut: "#cfa55b",
    konflikt: "#ef4444",
    sections: {
      traktrix: "#d47c8e",
      klothoide: "#7ba4cc",
      linear: "#69b58b",
      rim: "#cfa55b",
      flansch: "#9d92c9",
      lamellen: "#ba7fc3",
      wandrippen: "#7ea8ba",
    },
    axes: { X: "#e0605a", Y: "#6fbf6a", Z: "#5b8fe0" },
  },
};

/** Licht und Marker der 3D-Szene (gleich in hell und dunkel). */
export const SCENE = { sky: "#ffffff", ground: "#3b3935", sun: "#ffffff", rim: "#fff5eb", focus: "#ff3b5c" };

/** Schlagschatten: y-Versatz und Unschärfe [px], Deckkraft. */
export const shadow = (y, blur, alpha) => `0 ${y}px ${blur}px rgba(0,0,0,${alpha})`;

/** Oberfläche: Hintergründe, Rahmen, Text, Akzent (CSS Custom Properties, Light & Dark). */
export const UI = {
  bg:               "var(--rh-chrome)",
  panel:            "var(--rh-canvas)",
  card:             "var(--rh-chrome)",
  input:            "var(--rh-surface)",
  button:           "var(--rh-surface)",
  hover:            "var(--rh-hover)",
  border:           "var(--rh-border)",
  borderCard:       "var(--rh-border)",
  borderStat:       "var(--rh-border)",
  borderControl:    "var(--rh-border-strong)",
  text:             "var(--rh-text)",
  label:            "var(--rh-label)",
  value:            "var(--rh-text)",
  muted:            "var(--rh-muted)",
  subtle:           "var(--rh-border)",
  faint:            "var(--rh-muted)",
  accent:           "var(--rh-accent)",
  accentText:       "#ffffff",
  knobOff:          "#ffffff",
  accentSoft:       "var(--rh-accent-soft)",
  signal:           "var(--rh-signal)",
  activeBg:         "var(--rh-active-bg)",
  activeBorder:     "var(--rh-active-border)",
  activeText:       "var(--rh-active-text)",
  knob:             "var(--rh-knob)",
  overlay:          "var(--rh-overlay)",
  error:            "var(--rh-error)",
  errorSoft:        "var(--rh-error-soft)",
  ok:               "var(--rh-ok)",
  warn:             "var(--rh-warn)",
  track:            "var(--rh-track)",
  thumbBg:          "var(--rh-thumb-bg)",
  thumbBorder:      "var(--rh-thumb-border)",
  scrollThumb:      "var(--rh-scroll)",
  scrollThumbHover: "var(--rh-scroll-hover)",
};

/** Zeichnungen: jede Geometrie hat ihre Farbe, Bemaßungen übernehmen sie (Light & Dark über CSS-Variablen). */
export const COLOR = {
  trak:         "var(--rh-c-trak)",
  klo:          "var(--rh-c-klo)",
  horn:         "var(--rh-c-horn)",
  arc:          "var(--rh-c-arc)",
  raum:         "var(--rh-c-raum)",
  trans:        "var(--rh-c-trans)",
  wand:         "var(--rh-c-wand)",
  flansch:      "var(--rh-c-flansch)",
  lamelle:      "var(--rh-c-lamelle)",
  wandrippe:    "var(--rh-c-wandrippe)",
  konflikt:     "var(--rh-c-konflikt)",
  dim:          "var(--rh-c-dim)",
  dimL:         "var(--rh-c-dimL)",
  text:         "var(--rh-c-text)",
  tick:         "var(--rh-c-tick)",
  achseX:       "var(--rh-c-achseX)",
  achseY:       "var(--rh-c-achseY)",
  achseZ:       "var(--rh-c-achseZ)",
  axis:         "var(--rh-c-axis)",
  driv:         "var(--rh-c-driv)",
  drivFill:     "var(--rh-c-drivFill)",
  drivPlan:     "var(--rh-c-drivPlan)",
  drivPlanFill: "var(--rh-c-drivPlanFill)",
  fillTrak:     "var(--rh-c-fillTrak)",
  fillHorn:     "var(--rh-c-fillHorn)",
  fillFlansch:  "var(--rh-c-fillFlansch)",
  fillWand:     "var(--rh-c-fillWand)",
  spl:          "var(--rh-c-spl)",
  imp:          "var(--rh-c-imp)",
  phase:        "var(--rh-c-phase)",
  splMost:      "var(--rh-c-splMost)",
  splWorst:     "var(--rh-c-splWorst)",
  fill1D:       "var(--rh-c-fill1D)",
};

/** Globale Regeln (main.jsx): Light & Dark Tokens, Millimeter-Raster, Custom-Slider, Scrollbars. */
export const GLOBAL_CSS = `
  :root {
    --rh-canvas: #f6f5f1;
    --rh-chrome: #ebe9e3;
    --rh-surface: #f6f5f1;
    --rh-hover: #e2dfd7;
    --rh-border: #d4d1c9;
    --rh-border-strong: #bdb9ae;
    --rh-text: #1c1c1c;
    --rh-label: #57544d;
    --rh-muted: #7d7970;
    --rh-accent: #c83e2b;
    --rh-accent-soft: rgba(200, 62, 43, 0.11);
    --rh-signal: #c83e2b;
    --rh-active-bg: #c83e2b;
    --rh-active-border: #c83e2b;
    --rh-active-text: #ffffff;
    --rh-knob: #ffffff;
    --rh-overlay: rgba(235, 233, 227, 0.92);
    --rh-error: #b91c1c;
    --rh-error-soft: rgba(185, 28, 28, 0.08);
    --rh-ok: #267347;
    --rh-warn: #b36b12;
    --rh-track: #cfccc3;
    --rh-thumb-bg: #f6f5f1;
    --rh-thumb-border: #6e6a62;
    --rh-scroll: #c5c1b7;
    --rh-scroll-hover: #a8a398;
    --rh-grid-sm: rgba(28, 28, 28, 0.038);
    --rh-grid-lg: rgba(28, 28, 28, 0.082);

    --rh-c-trak: #b54538;
    --rh-c-klo: #386fa4;
    --rh-c-horn: #2a7852;
    --rh-c-arc: #1c1c1c;
    --rh-c-raum: #b8662e;
    --rh-c-trans: #c83e2b;
    --rh-c-wand: #a8721e;
    --rh-c-flansch: #65559e;
    --rh-c-lamelle: #964491;
    --rh-c-wandrippe: #3f6f85;
    --rh-c-konflikt: #dc2626;
    --rh-c-dim: #66635c;
    --rh-c-dimL: #45423c;
    --rh-c-text: #59564f;
    --rh-c-tick: #78746b;
    --rh-c-achseX: #c83e2b;
    --rh-c-achseY: #2a7852;
    --rh-c-achseZ: #386fa4;
    --rh-c-axis: #b8b4aa;
    --rh-c-driv: #59564f;
    --rh-c-drivFill: rgba(235, 233, 227, 0.65);
    --rh-c-drivPlan: #59564f;
    --rh-c-drivPlanFill: rgba(235, 233, 227, 0.7);
    --rh-c-fillTrak: rgba(181, 69, 56, 0.09);
    --rh-c-fillHorn: rgba(42, 120, 82, 0.08);
    --rh-c-fillFlansch: rgba(101, 85, 158, 0.14);
    --rh-c-fillWand: rgba(168, 114, 30, 0.12);
    --rh-c-spl: #1c1c1c;
    --rh-c-imp: #c83e2b;
    --rh-c-phase: #386fa4;
    --rh-c-splMost: rgba(200, 62, 43, 0.18);
    --rh-c-splWorst: rgba(200, 62, 43, 0.09);
    --rh-c-fill1D: rgba(185, 28, 28, 0.06);
  }

  :root[data-theme="dark"] {
    --rh-canvas: #141413;
    --rh-chrome: #1a1917;
    --rh-surface: #201f1d;
    --rh-hover: #282623;
    --rh-border: #2c2a27;
    --rh-border-strong: #3d3a35;
    --rh-text: #eceae4;
    --rh-label: #a6a299;
    --rh-muted: #78746c;
    --rh-accent: #d6cbb8;
    --rh-accent-soft: rgba(214, 203, 184, 0.14);
    --rh-signal: #b83b2c;
    --rh-active-bg: rgba(214, 203, 184, 0.14);
    --rh-active-border: rgba(214, 203, 184, 0.48);
    --rh-active-text: #e8dfd0;
    --rh-knob: #1a1917;
    --rh-overlay: rgba(26, 25, 23, 0.90);
    --rh-error: #f87171;
    --rh-error-soft: rgba(248, 113, 113, 0.09);
    --rh-ok: #5bb87d;
    --rh-warn: #e0a44a;
    --rh-track: #34322e;
    --rh-thumb-bg: #d9d6ce;
    --rh-thumb-border: #5c5952;
    --rh-scroll: #33312d;
    --rh-scroll-hover: #47443e;
    --rh-grid-sm: rgba(236, 234, 228, 0.032);
    --rh-grid-lg: rgba(236, 234, 228, 0.068);

    --rh-c-trak: #d47c8e;
    --rh-c-klo: #7ba4cc;
    --rh-c-horn: #69b58b;
    --rh-c-arc: #e6e3da;
    --rh-c-raum: #d4966a;
    --rh-c-trans: #e06c64;
    --rh-c-wand: #cfa55b;
    --rh-c-flansch: #a59ad1;
    --rh-c-lamelle: #ba7fc3;
    --rh-c-wandrippe: #7ea8ba;
    --rh-c-konflikt: #ef4444;
    --rh-c-dim: #8f8b83;
    --rh-c-dimL: #b5b1a8;
    --rh-c-text: #9c9890;
    --rh-c-tick: #78746c;
    --rh-c-achseX: #e0605a;
    --rh-c-achseY: #6fbf6a;
    --rh-c-achseZ: #5b8fe0;
    --rh-c-axis: #3e3c37;
    --rh-c-driv: #9d9991;
    --rh-c-drivFill: rgba(26, 25, 23, 0.65);
    --rh-c-drivPlan: #75726b;
    --rh-c-drivPlanFill: rgba(26, 25, 23, 0.7);
    --rh-c-fillTrak: rgba(212, 124, 142, 0.10);
    --rh-c-fillHorn: rgba(105, 181, 139, 0.10);
    --rh-c-fillFlansch: rgba(165, 154, 209, 0.16);
    --rh-c-fillWand: rgba(207, 165, 91, 0.12);
    --rh-c-spl: #e6e3da;
    --rh-c-imp: #d63b2f;
    --rh-c-phase: #7ba4cc;
    --rh-c-splMost: rgba(214, 59, 47, 0.24);
    --rh-c-splWorst: rgba(214, 59, 47, 0.12);
    --rh-c-fill1D: rgba(248, 113, 113, 0.06);
  }
${ACCENT_KEYS.filter(k => k !== "ral2002").map(k => {
  const a = ACCENTS[k];
  return `
  :root[data-accent="${k}"] {
    --rh-accent: ${a.light};
    --rh-accent-soft: rgba(${a.lightRgb}, 0.11);
    --rh-signal: ${a.light};
    --rh-active-bg: ${a.light};
    --rh-active-border: ${a.light};
    --rh-c-imp: ${a.light};
    --rh-c-splMost: rgba(${a.lightRgb}, 0.18);
    --rh-c-splWorst: rgba(${a.lightRgb}, 0.09);
  }
  :root[data-theme="dark"][data-accent="${k}"] {
    --rh-accent: #d6cbb8;
    --rh-accent-soft: rgba(214, 203, 184, 0.14);
    --rh-signal: ${a.dark};
    --rh-active-bg: rgba(214, 203, 184, 0.14);
    --rh-active-border: rgba(214, 203, 184, 0.48);
    --rh-c-imp: ${a.dark};
    --rh-c-splMost: rgba(${a.darkRgb}, 0.24);
    --rh-c-splWorst: rgba(${a.darkRgb}, 0.12);
  }`;
}).join("")}

  html, body { margin: 0; background: var(--rh-chrome); color: var(--rh-text); }
  * { scrollbar-width: thin; scrollbar-color: var(--rh-scroll) transparent; }
  ::-webkit-scrollbar { width: 7px; height: 7px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: var(--rh-scroll); border-radius: 3px; }
  ::-webkit-scrollbar-thumb:hover { background: var(--rh-scroll-hover); }
  input[type=number] { -moz-appearance: textfield; appearance: textfield; }
  input[type=number]::-webkit-inner-spin-button, input[type=number]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
  button:focus-visible, input:focus-visible { outline: 1.5px solid var(--rh-accent); outline-offset: 1px; }

  .rh-mm-grid {
    background-color: var(--rh-canvas);
    background-image:
      linear-gradient(to right, var(--rh-grid-lg) 1px, transparent 1px),
      linear-gradient(to bottom, var(--rh-grid-lg) 1px, transparent 1px),
      linear-gradient(to right, var(--rh-grid-sm) 1px, transparent 1px),
      linear-gradient(to bottom, var(--rh-grid-sm) 1px, transparent 1px);
    background-size: 50px 50px, 50px 50px, 10px 10px, 10px 10px;
  }

  .rh-range {
    -webkit-appearance: none;
    appearance: none;
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    background: transparent;
    cursor: pointer;
    z-index: 2;
  }
  .rh-range::-webkit-slider-runnable-track {
    height: 2px;
    background: transparent;
  }
  .rh-range::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 6px;
    height: 14px;
    border-radius: 1px;
    background: var(--rh-thumb-bg);
    border: 1px solid var(--rh-thumb-border);
    margin-top: -6px;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22);
    transition: border-color 0.12s ease, transform 0.1s ease;
  }
  .rh-range:hover::-webkit-slider-thumb {
    border-color: var(--rh-accent);
    transform: scaleY(1.08);
  }
  .rh-range::-moz-range-track {
    height: 2px;
    background: transparent;
  }
  .rh-range::-moz-range-thumb {
    width: 6px;
    height: 14px;
    border-radius: 1px;
    background: var(--rh-thumb-bg);
    border: 1px solid var(--rh-thumb-border);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22);
  }
  .rh-range:hover::-moz-range-thumb {
    border-color: var(--rh-accent);
  }
`;

/** Radius der Punkt-Markierungen [px]. */
export const DOT = 2.5;

/** Wiederkehrende SVG-Attribute. */
export const S = {
  trakWall: { fill: "none", stroke: COLOR.trak, strokeWidth: "1.4", strokeLinejoin: "round" },
  kloWall:  { fill: "none", stroke: COLOR.klo,  strokeWidth: "1.4", strokeLinejoin: "round" },
  hornWall: { fill: "none", stroke: COLOR.horn, strokeWidth: "1.4", strokeLinejoin: "round" },
  dimRef:   { strokeWidth: "0.35", strokeDasharray: "3 3" },
  label:    { fontSize: "9", fontFamily: FONT },
};

/** Strichpunkt der Raumecke: Strich 75 + Lücke 10 + Punkt 5 + Lücke 10 = 100 mm pro Zyklus,
 *  gibt beim Ablesen ein Maßgefühl (1 Strich + Punkt = 10 cm). */
export const RAUM_DASH_MM = [75, 10, 5, 10];
export const raumDash = scale => RAUM_DASH_MM.map(mm => mm * scale).join(" ");
/** Versatz, der die Mitte eines Strichs auf den Linienanfang legt (Muster symmetrisch zur Achse). */
export const raumDashCenter = scale => RAUM_DASH_MM[0] / 2 * scale;
