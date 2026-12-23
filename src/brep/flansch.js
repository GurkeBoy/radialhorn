/**
 * Throat-Flansch aus den Formeln (alle Bauformen; Konstruktion wie die App, koerper.md „Flansch am Throat“): runde Platte auf der Hornseite,
 * z ∈ [0, Dicke], Außenrand auf der Hornseite auf Wunsch mit Viertelkreis gerundet (Radius begrenzt wie die App: flangeRounds, hier gegen
 * den echten Kreis statt das 96-Eck des Netzes), Durchgangsbohrungen ohne Senkung (nur die, die nicht in der Schale landen: layout.centers),
 * Öffnung = Luftkanal. Die Schale beginnt bei z = Dicke.
 *
 * Aufbau ohne gemeinsame gekrümmte Flächen (export.md, Befund Radialhorn 2026-12-12): Platte als gedrehtes Profil (exakter Kreis, Rundung als
 * Torus), Bohrungen und Öffnung nur aus der Platte geschnitten (die Bohrer reichen über die Platte hinaus, die Schale darüber bleibt heil),
 * Schale bei z = Dicke abgeschnitten, dann vereint – Schale und Platte berühren sich nur in der Ebene z = Dicke (wie der Mundflansch oval
 * und rechteckig, huelle.js).
 */
import { flangeRounds } from "../flange-round.js";

/** Wirksamer Randradius der Platte: Begrenzung der App gegen den Kreis (nRim = ∞, cos(π/nRim) = 1). */
export const flangeRim = fl => flangeRounds(fl, Infinity).rim;

/**
 * @param shell  Schale ab z = 0 (App-Koordinaten)
 * @param air    Luftkörper, der die Platte ganz durchsetzt (z ∈ [0, Dicke])
 * @param fl     aufgelöster Flansch (flangeLayout): diameter, thickness, holes.diameter, centers, round, loop
 * @param turned rundes Horn (rund.js): { above(z), air2d } – Schale ab z und Luftquerschnitt im Meridian. Platte und Schale werden dann schon
 *   als Querschnitt begrenzt und gedreht: die Ränder bei z = Dicke sind exakte Kreise. Der Schnitt der gedrehten Körper mit der Ebene gab dort
 *   eine angenäherte Kurve, 1,05·10⁻⁵ mm neben der Fläche bei eingetragener Toleranz 5·10⁻⁶ (gültig, aber nicht exakt gültig, 2026-12-23)
 */
export function withThroatFlange(kit, shell, air, fl, turned = null) {
  const { oc, segment, faceOfAny, revolve, cut, fuse } = kit;
  const R = fl.diameter / 2, th = fl.thickness, rr = flangeRim(fl), B = 10 * (R + th);
  // Profil in der Meridianebene (Abstand von der Achse, z), um die Achse gedreht
  const corner = rr > 0
    ? [segment([R, 0], [R, th - rr]), kit.arcEdge([R, th - rr], [R - rr + rr * Math.SQRT1_2, th - rr + rr * Math.SQRT1_2], [R - rr, th]), segment([R - rr, th], [0, th])]
    : [segment([R, 0], [R, th]), segment([R, th], [0, th])];
  const plate2d = faceOfAny([segment([0, 0], [R, 0]), ...corner, segment([0, th], [0, 0])]);
  let plate = revolve(turned ? cut(plate2d, turned.air2d) : plate2d);
  const rh = fl.holes.diameter / 2;
  for (const [cx, cy] of fl.centers) {
    const drill = new oc.BRepPrimAPI_MakeCylinder(new oc.gp_Ax2(new oc.gp_Pnt(cx, cy, -1), new oc.gp_Dir(0, 0, 1)), rh, th + 2).Shape();
    plate = cut(plate, drill);
  }
  if (turned) return fuse(turned.above(th), plate);
  plate = cut(plate, air);
  const above = cut(shell, new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(-B, -B, -B), new oc.gp_Pnt(B, B, th)).Shape());
  return fuse(above, plate);
}
