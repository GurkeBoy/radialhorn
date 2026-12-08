/**
 * Welche Körperform? Radialhorn (Sektor mit Höhenprofil, horn-mesh.js) oder rundes Horn (Rotationskörper,
 * round-mesh.js): s.round entscheidet. Alle Aufrufer von außen gehen durch diese Funktionen.
 */
import { buildHornGeometry, buildShellGeometry, flangeLayout, DEFAULT_RES } from "./horn-mesh.js";
import { buildRoundHornGeometry, buildRoundShellGeometry, roundFlangeLayout, roundMouthFlangeLayout } from "./round-mesh.js";
import { buildOvalHornGeometry, buildOvalShellGeometry, ovalFlangeLayout, ovalMouthFlangeLayout } from "./oval-mesh.js";
import { buildEllipseHornGeometry, buildEllipseShellGeometry, ellipseFlangeLayout } from "./ellipse-mesh.js";

/** Luftvolumen als geschlossener Körper; vanes (nur Radialhorn): Lamellen als Platten im Luftkanal, ohne Wand (Ansicht, Volumen). */
export const buildAir = (s, rt, profile, fillet, morph = null, res = DEFAULT_RES, vanes = null) =>
  s.ellipse ? buildEllipseHornGeometry(s, rt, profile, fillet, res) : s.oval ? buildOvalHornGeometry(s, rt, res) : s.round ? buildRoundHornGeometry(s, rt, res) : buildHornGeometry(s, rt, profile, fillet, morph, res, vanes);

/** Schale mit Wandstärke t, optional mit Flansch (aufgelöst oder als Vorgabe), Lamellen und Wandrippen (beide nur Radialhorn). */
export const buildShell = (s, rt, profile, fillet, t, flange = null, edgeR = 0, morph = null, res = DEFAULT_RES, vanes = null, wallRibs = null) =>
  s.ellipse ? buildEllipseShellGeometry(s, rt, profile, fillet, t, flange, res, mantleOnly(wallRibs)) : s.oval ? buildOvalShellGeometry(s, rt, t, flange, res, mantleOnly(wallRibs)) : s.round ? buildRoundShellGeometry(s, rt, t, flange, res, mantleOnly(wallRibs)) : buildShellGeometry(s, rt, profile, fillet, t, flange, edgeR, morph, res, vanes, wallRibs?.mantle ? null : wallRibs);

// Beim Wechsel der Bauform können Form und Rippen kurz aus verschiedenen Ständen kommen.
const mantleOnly = wallRibs => wallRibs?.mantle ? wallRibs : null;

/** Mundflansch (s.mouthFlange; nur Formen mit ebener Mundkante: oval, rechteckig, rund) auflösen; zStart: Dicke des Throat-Flanschs. */
export const layoutMouthFlange = (s, rt, t, zStart = 0, res = DEFAULT_RES) =>
  !s.mouthFlange ? null : s.oval ? ovalMouthFlangeLayout(s, rt, t, zStart, res) : s.round ? roundMouthFlangeLayout(s, rt, t, zStart, res) : null;

/** Flansch gegen den Außenkörper auflösen. */
export const layoutFlange = (s, rt, profile, fillet, t, flange, edgeR = 0, morph = null, res = DEFAULT_RES) =>
  s.ellipse ? ellipseFlangeLayout(s, rt, profile, fillet, t, flange, res) : s.oval ? ovalFlangeLayout(s, rt, t, flange, res) : s.round ? roundFlangeLayout(s, rt, t, flange, res) : flangeLayout(s, rt, profile, fillet, t, flange, edgeR, morph, res);
