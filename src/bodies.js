/**
 * Welche Körperform? Radialhorn (Sektor mit Höhenprofil, horn-mesh.js) oder rundes Horn (Rotationskörper,
 * round-mesh.js): s.round entscheidet. Alle Aufrufer von außen gehen durch diese Funktionen.
 */
import { buildHornGeometry, buildShellGeometry, flangeLayout, DEFAULT_RES } from "./horn-mesh.js";
import { buildRoundHornGeometry, buildRoundShellGeometry, roundFlangeLayout } from "./round-mesh.js";
import { buildOvalHornGeometry, buildOvalShellGeometry, ovalFlangeLayout } from "./oval-mesh.js";
import { buildEllipseHornGeometry, buildEllipseShellGeometry, ellipseFlangeLayout } from "./ellipse-mesh.js";

/** Luftvolumen als geschlossener Körper; vanes (nur Radialhorn): Lamellen als Platten im Luftkanal, ohne Wand (Ansicht, Volumen). */
export const buildAir = (s, rt, profile, fillet, morph = null, res = DEFAULT_RES, vanes = null) =>
  s.ellipse ? buildEllipseHornGeometry(s, rt, profile, fillet, res) : s.oval ? buildOvalHornGeometry(s, rt, res) : s.round ? buildRoundHornGeometry(s, rt, res) : buildHornGeometry(s, rt, profile, fillet, morph, res, vanes);

/** Schale mit Wandstärke t, optional mit Flansch (aufgelöst oder als Vorgabe) und Lamellen (nur Radialhorn). */
export const buildShell = (s, rt, profile, fillet, t, flange = null, edgeR = 0, morph = null, res = DEFAULT_RES, vanes = null) =>
  s.ellipse ? buildEllipseShellGeometry(s, rt, profile, fillet, t, flange, res) : s.oval ? buildOvalShellGeometry(s, rt, t, flange, res) : s.round ? buildRoundShellGeometry(s, rt, t, flange, res) : buildShellGeometry(s, rt, profile, fillet, t, flange, edgeR, morph, res, vanes);

/** Flansch gegen den Außenkörper auflösen. */
export const layoutFlange = (s, rt, profile, fillet, t, flange, edgeR = 0, morph = null, res = DEFAULT_RES) =>
  s.ellipse ? ellipseFlangeLayout(s, rt, profile, fillet, t, flange, res) : s.oval ? ovalFlangeLayout(s, rt, t, flange, res) : s.round ? roundFlangeLayout(s, rt, t, flange, res) : flangeLayout(s, rt, profile, fillet, t, flange, edgeR, morph, res);
