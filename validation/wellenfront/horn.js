// Ein Horn aus dem Entwurf wie in der App: Geometrie rechnen, dann die Säulenbeschreibung (src/wavefront/columns.js). Für die Studie.
import { createGeometryEngine } from "../../src/geometry.js";
import { hornColumns } from "../../src/wavefront/columns.js";

/**
 * @param input  Entwurf (wie DESIGN_DEFAULTS); input.mount überschreibt die Aufstellung ("baffle" | "corner" | "free", columns.js),
 *   sonst Raumecke bzw. Schallwand wie eingestellt; input.floor: Höhe der Hornachse über dem Boden [mm]
 * @returns hornColumns, dazu s und g (Rechenwerte der App, mm)
 */
export function hornOf(input, engine = createGeometryEngine()) {
  const g = engine(input).values, s = g.s;
  const horn = hornColumns(
    { s, rt: input.throatDiam / 2, hMouth: input.hMouth, curve: input.curve, hypexT: input.hypexT, fillet: g.fillet, morph: g.morph,
      wall: g.wall, driver: { dw: input.dw, dh: input.dh }, floor: input.floor },
    input.mount ?? (input.showRaumecke && !s.round && !s.oval ? "corner" : "baffle"),
  );
  return { ...horn, s, g };
}
