// Farben, Schrift und wiederkehrende SVG-Stile der Oberfläche (Dark Mode, neutrales Grau).

export const FONT = "'DM Mono', monospace";

/** Außenbreite der Seitenleiste mit den Eingaben [px] inkl. Rahmen; das Vollbild einer Ansicht lässt sie frei. */
export const SIDEBAR_WIDTH = 397;

/** Oberfläche: Hintergründe, Rahmen, Text, Akzent. */
export const UI = {
  bg:            "#121212",
  panel:         "#161616",
  card:          "#1a1a1a",
  input:         "#1c1c1c",
  button:        "#1e1e1e",
  border:        "#262626",
  borderCard:    "#292929",
  borderStat:    "#2e2e2e",
  borderControl: "#303030",
  // Textstufen; Kontrast auf UI.card (#1a1a1a): text 14:1, label 6,6:1, faint 4,7:1, muted 4,3:1
  text:          "#e4e4e4",
  label:         "#9e9e9e",
  value:         "#9a9a9a",
  muted:         "#808080",
  subtle:        "#404040",
  faint:         "#858585",
  accent:        "#d6cbb8",
  accentSoft:    "rgba(214,203,184,0.15)",
  overlay:       "rgba(20,20,20,0.85)",
  error:         "#fca5a5",
  errorSoft:     "rgba(252,165,165,0.07)",
  ok:            "#8fd3a8",
  warn:          "#e6c07b",
  scrollThumb:   "#2e2e2e",
  scrollThumbHover: "#3c3c3c",
};

/** Globale Regeln (main.jsx): dunkle, schmale Scrollbars; Zahlenfelder ohne Browser-Pfeile (eigene ▲▼, ui.jsx). */
export const GLOBAL_CSS = `
  * { scrollbar-width: thin; scrollbar-color: ${UI.scrollThumb} transparent; }
  ::-webkit-scrollbar { width: 8px; height: 8px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: ${UI.scrollThumb}; border-radius: 4px; }
  ::-webkit-scrollbar-thumb:hover { background: ${UI.scrollThumbHover}; }
  input[type=number] { -moz-appearance: textfield; appearance: textfield; }
  input[type=number]::-webkit-inner-spin-button, input[type=number]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
  button:focus-visible, input:focus-visible { outline: 1px solid ${UI.accent}; outline-offset: 1px; }
`;

/** Zeichnungen: jede Geometrie hat ihre Farbe, Bemaßungen übernehmen sie. */
export const COLOR = {
  trak:         "#c995b2",               // Traktrix
  klo:          "#83a6cc",               // Klothoide (krümmungsstetiger Übergang)
  horn:         "#6bb48e",               // gerade Wand / Aufweitung
  arc:          "#bab2a4",               // Mundbogen, Fokus
  raum:         "#cba37b",               // Raumecke
  trans:        "#cf9595",               // Übergangspunkte, Verrundung
  wand:         "#c9af60",               // Wandstärke
  flansch:      "#ada3cf",               // Throat-Flansch
  lamelle:      "#ba7fc3",               // Lamellen (Fuchsia: weder Grün der Wand noch Rosa der Traktrix)
  wandrippe:    "#8fb3c4",               // Wandrippen und Zylinder (gedecktes Blaugrau: hebt sich von Wand, Flansch und Lamellen ab)
  konflikt:     "#ef4444",               // Flanschbohrung im Konflikt mit der Schale
  dim:          "#7c7c9d",               // allgemeine Bemaßung
  dimL:         "#8e8eb8",               // Gesamtlänge L
  text:         "#838383",               // Beschriftungen, Titel
  tick:         "#696969",               // Achsenwerte im Diagramm
  achseX:       "#e0605a",               // Koordinatenkreuz der 3D-Ansicht (X rot, Y grün, Z blau wie im CAD)
  achseY:       "#6fbf6a",
  achseZ:       "#5b8fe0",
  axis:         "#4e4e4e",               // Mittelachsen, Diagrammachsen
  driv:         "#9e9eab",               // Treiber (Seitenriss)
  drivFill:     "rgba(26,26,26,0.55)",
  drivPlan:     "#4f4f75",               // Treiber (Draufsicht)
  drivPlanFill: "rgba(26,26,26,0.6)",
  fillTrak:     "rgba(201,149,178,0.10)",
  fillHorn:     "rgba(107,180,142,0.10)",
  fillFlansch:  "rgba(173,163,207,0.16)",
  fillWand:     "rgba(201,175,96,0.12)",
  spl:          "#7fb4ce",               // Frequenzgang: Schalldruckpegel
  imp:          "#9ea6d0",               // Frequenzgang: elektrische Impedanz
  phase:        "#79a2b6",               // Frequenzgang: Phase des Schalldrucks
  splMost:      "rgba(127,180,206,0.26)", // Frequenzgang: Unsicherheitsband, 9 von 10 (liegt über splWorst)
  splWorst:     "rgba(127,180,206,0.14)", // Frequenzgang: Unsicherheitsband, größte beobachtete Abweichung
  fill1D:       "rgba(252,165,165,0.06)", // Frequenzgang: Bereich, in dem das 1D-Modell unsicher ist
};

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
