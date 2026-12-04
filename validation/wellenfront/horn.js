// Ein Horn aus dem Entwurf wie in der App: Geometrie rechnen, dann die Säulenbeschreibung (src/wavefront/columns.js). Für die Studie.
import { createGeometryEngine } from "../../src/geometry.js";
import { hornColumns } from "../../src/wavefront/columns.js";

/**
 * @param input  Entwurf (wie DESIGN_DEFAULTS)
 * @returns hornColumns, dazu s und g (Rechenwerte der App, mm)
 */
export function hornOf(input, engine = createGeometryEngine()) {
  const g = engine(input).values, s = g.s;
  const horn = hornColumns(
    { s, rt: input.throatDiam / 2, hMouth: input.hMouth, curve: input.curve, hypexT: input.hypexT, fillet: g.fillet, morph: g.morph },
    Boolean(input.showRaumecke && !s.round && !s.oval),
  );
  return { ...horn, s, g };
}
