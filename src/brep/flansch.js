/**
 * Throat-Flansch aus den Formeln (alle Bauformen; Konstruktion wie die App, koerper.md „Flansch am Throat“): runde Platte auf der Hornseite,
 * z ∈ [0, Dicke], Außenrand auf der Hornseite auf Wunsch mit Viertelkreis gerundet (Radius begrenzt wie die App: flangeRounds, hier gegen
 * den echten Kreis statt das 96-Eck des Netzes), Durchgangsbohrungen ohne Senkung (nur die, die nicht in der Schale landen: layout.centers),
 * Öffnung = Außenwand der Schale.
 *
 * Aufbau: die Schale läuft ungeteilt bis zum Throat (z = 0), die Platte umschließt sie außen. Ihre Öffnung liegt in der Wand (openingSteps),
 * nicht auf einer Wandfläche: Platte und Schale durchdringen sich, ohne gekrümmte Flächen zu teilen (export.md, Befund Radialhorn
 * 2026-12-12), und der Kanal bekommt an der Plattenvorderseite keine Naht. Bis 2026-12-25 war die Öffnung der Luftkanal und die Schale
 * begann bei z = Dicke: die Naht teilte Kanalwand und Lamellen, neben den Lamellenspitzen blieben Kanten ab 0,01 mm. Die Rückseite z = 0 wird
 * danach zu einer Fläche zusammengefasst (oneBack).
 * Bohrungen nur aus der Platte geschnitten (die Bohrer reichen über die Platte hinaus, die Schale darüber bleibt heil).
 * Rundes Horn: Schale und Platte schon im Meridian zu einem Umriss vereint, dann gedreht (siehe turned).
 */
import { flangeRounds } from "../flange-round.js";

/** Wirksamer Randradius der Platte: Begrenzung der App gegen den Kreis (nRim = ∞, cos(π/nRim) = 1). */
export const flangeRim = fl => flangeRounds(fl, Infinity).rim;

/** Ebenes Vieleck in der Höhe z durch die Punkte [x, h]. */
function flat(oc, pts, z) {
  const w = new oc.BRepBuilderAPI_MakeWire(), q = pts.map(([x, y]) => new oc.BRepBuilderAPI_MakeVertex(new oc.gp_Pnt(x, y, z)).Vertex());
  q.forEach((v, i) => w.Add(new oc.BRepBuilderAPI_MakeEdge(v, q[(i + 1) % q.length]).Edge()));
  return new oc.BRepBuilderAPI_MakeFace(w.Wire(), true).Face();
}

/**
 * Außenrand der Schale in der Höhe z als Punkte [ρ, φ], nach φ geordnet: je Richtung der äußerste Punkt des Schnitts (Eckpunkte und Punkte auf
 * den gekrümmten Kanten). Hinter der Mundecke des Radialhorns besteht der Schnitt nur noch aus Deckel und Boden; dazwischen schließt ihn die
 * Gerade von Ecke zu Ecke.
 */
function outerRim(kit, shell, z, B) {
  const { oc } = kit;
  const args = new oc.NCollection_List_TopoDS_Shape(), tools = new oc.NCollection_List_TopoDS_Shape(), op = new oc.BRepAlgoAPI_Common();
  args.Append(flat(oc, [[-B, -B], [B, -B], [B, B], [-B, B]], z)); tools.Append(shell);
  // die Schale wird danach vereint: der Schnitt darf ihre Toleranzen nicht heben (kern.js, missing)
  op.SetArguments(args); op.SetTools(tools); op.SetNonDestructive(true); op.Build(new oc.Message_ProgressRange());
  const faces = kit.parts(op.Shape(), "TopAbs_FACE");
  op.delete();
  if (!faces.length) throw new Error(`Throat-Flansch: keine Wand bei z ${z.toFixed(2)}`);
  const all = [], segs = [];
  for (const e of faces.flatMap(f => kit.parts(f, "TopAbs_EDGE"))) {
    const c = new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(e)), a = c.FirstParameter(), b = c.LastParameter(), n = c.GetType() === "GeomAbs_Line" ? 1 : 12;
    const on = Array.from({ length: n + 1 }, (_, i) => { const p = c.Value(a + (b - a) * i / n), r = [p.X(), p.Y()]; p.delete(); return r; });
    all.push(...on); on.slice(1).forEach((p, i) => segs.push([on[i], p]));
  }
  // liegt in der Richtung des Punkts q ein Stück Rand weiter außen?
  const covered = q => segs.some(([a, b]) => {
    const l = Math.hypot(...q), side = p => (q[0] * p[1] - q[1] * p[0]) / l, sa = side(a), sb = side(b);
    // Eckpunkt genau in der Richtung (Symmetrieebenen): zählt als getroffen, der Rundungsfehler von side darf ihn nicht verfehlen
    if (Math.min(sa, sb) > 1e-9 || Math.max(sa, sb) < -1e-9 || Math.abs(sa - sb) < 1e-8) return false;
    const k = sa / (sa - sb);
    return (q[0] * (a[0] + k * (b[0] - a[0])) + q[1] * (a[1] + k * (b[1] - a[1]))) / l > l + 1e-6;
  });
  const pts = all.filter(q => !covered(q)).map(([x, y]) => [Math.hypot(x, y), Math.atan2(y, x)]);
  pts.sort((a, b) => a[1] - b[1]);
  // gemeinsame Eckpunkte benachbarter Kanten nur einmal (auch über φ = ±π hinweg)
  return pts.filter(([r, f], i) => { const [r1, f1] = pts[(i + 1) % pts.length]; return Math.hypot(r * Math.cos(f) - r1 * Math.cos(f1), r * Math.sin(f) - r1 * Math.sin(f1)) > 1e-6; });
}

/** Abstand des Vielecks (Punkte [ρ, φ], nach φ geordnet, um die Achse) von der Achse in der Richtung φ. */
export function rhoAt(poly, phi) {
  let i = poly.findIndex(p => p[1] > phi);
  if (i < 0) i = 0;
  const [r0, f0] = poly[(i + poly.length - 1) % poly.length], [r1, f1] = poly[i];
  return r0 * r1 * Math.sin(f1 - f0) / (r0 * Math.sin(phi - f0) + r1 * Math.sin(f1 - phi));
}

/**
 * Öffnung für Teile, die das Horn von außen umschließen oder berühren (Platte, Stützrippen), zwischen den Höhen zA und zB in der Wand:
 * Stufen { z, poly }, jede ab z gerade bis über zB hinaus (openingTools). Von der Öffnung bleibt nach dem Vereinen
 * nichts übrig, sie muss nur überall zwischen Innen- und Außenwand liegen. Die Wand ist waagerecht mindestens so dick wie die Wandstärke t:
 * der Außenrand am Anfang der Stufe, radial um t/4 nach innen, liegt in der Wand, solange der Außenrand bis zum Ende der Stufe um weniger
 * als 3t/4 wächst. Nachgerechnet am Vieleck mit je t/8 Abstand; sonst wird die Stufe halbiert.
 * @param at  Richtungen φ, in denen Material liegt (Stützrippen); ohne: ringsum. Hinter der Mundecke des Radialhorns gibt es keine
 *   Seitenwand, ringsum läge die Öffnung dort nirgends in der Wand (Rippen der Länge 200 reichen so weit)
 */
function openingSteps(kit, shell, zA, zB, t, B, at) {
  const rims = new Map(), rim = z => { if (!rims.has(z)) rims.set(z, outerRim(kit, shell, Math.max(z, zB * 1e-3), B)); return rims.get(z); };
  const steps = (z0, z1) => {
    const lo = rim(z0), hi = rim(z1), poly = lo.map(([r, f]) => [r - t / 4, f]);
    const fits = (at ?? [...lo, ...poly, ...hi].map(p => p[1])).every(f => rhoAt(poly, f) <= rhoAt(lo, f) - t / 8 && rhoAt(poly, f) >= rhoAt(hi, f) - 7 * t / 8);
    if (fits) return [{ z: z0, poly }];
    if (z1 - z0 < (zB - zA) / 256) throw new Error("Throat-Flansch: Öffnung liegt nicht in der Wand");
    const m = (z0 + z1) / 2;
    return [...steps(z0, m), ...steps(m, z1)];
  };
  return steps(zA, zB);
}

/** Werkzeuge dazu, nacheinander abzuziehen: je Stufe ein Prisma, die erste ab 1 mm unter zA, alle bis 1 mm über zB. */
export function openingTools(kit, shell, zA, zB, t, B, at = null) {
  const { oc } = kit;
  return openingSteps(kit, shell, zA, zB, t, B, at).map(({ z, poly }) => {
    const z0 = z > zA ? z : zA - 1, face = flat(oc, poly.map(([r, f]) => [r * Math.cos(f), r * Math.sin(f)]), z0);
    return new oc.BRepPrimAPI_MakePrism(face, new oc.gp_Vec(0, 0, zB + 1 - z0), false, true).Shape();
  });
}

/**
 * Rückseite z = 0 als eine Fläche: Throat-Stirn der Schale und Platte liegen in derselben Ebene, das Vereinen lässt ihre Grenzen als Nähte
 * stehen. Nur die Kanten zwischen zwei Flächen dieser Ebene fallen weg, alle anderen sind gesperrt.
 */
function oneBack(kit, body) {
  const { oc, parts } = kit;
  const inPlane = f => parts(f, "TopAbs_VERTEX").every(v => Math.abs(oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)).Z()) < 1e-6) && new oc.BRepAdaptor_Surface(oc.TopoDS.Face(f), true).GetType() === "GeomAbs_Plane";
  const back = shape => parts(shape, "TopAbs_FACE").filter(inPlane);
  const edges = back(body).flatMap(f => parts(f, "TopAbs_EDGE"));
  const inner = edges.filter((e, i) => edges.some((o, j) => j !== i && o.IsSame(e)));
  const u = new oc.ShapeUpgrade_UnifySameDomain(body, false, true, false);
  for (const e of parts(body, "TopAbs_EDGE")) if (!inner.some(o => o.IsSame(e))) u.KeepShape(e);
  u.Build();
  const out = u.Shape(), n = back(out).length;
  if (n !== 1) throw new Error(`Throat-Flansch: Rückseite aus ${n} Flächen`);
  return out;
}

/**
 * @param shell  Schale ab z = 0 (App-Koordinaten)
 * @param t      Wandstärke der Schale
 * @param fl     aufgelöster Flansch (flangeLayout): diameter, thickness, holes.diameter, centers, round, loop
 * @param turned rundes Horn (rund.js): Querschnitt der Platte → Schale mit Platte, als ein Umriss gedreht. Der Rand der Platte auf der
 *   Schale ist so ein exakter Kreis. Der Schnitt der gedrehten Körper mit der Ebene gab dort eine angenäherte Kurve, 1,05·10⁻⁵ mm neben der
 *   Fläche bei eingetragener Toleranz 5·10⁻⁶ (gültig, aber nicht exakt gültig, 2026-12-23)
 */
export function withThroatFlange(kit, shell, t, fl, turned = null) {
  const { oc, segment, faceOfAny, revolve, cut, fuse } = kit;
  const R = fl.diameter / 2, th = fl.thickness, rr = flangeRim(fl), B = 10 * (R + th), rh = fl.holes.diameter / 2;
  // Profil in der Meridianebene (Abstand von der Achse, z), um die Achse gedreht
  const corner = rr > 0
    ? [segment([R, 0], [R, th - rr]), kit.arcEdge([R, th - rr], [R - rr + rr * Math.SQRT1_2, th - rr + rr * Math.SQRT1_2], [R - rr, th]), segment([R - rr, th], [0, th])]
    : [segment([R, 0], [R, th]), segment([R, th], [0, th])];
  const plate2d = faceOfAny([segment([0, 0], [R, 0]), ...corner, segment([0, th], [0, 0])]);
  // Bohrer bis über die Platte; am fertigen runden Horn enden sie in der Ebene der Vorderseite, darüber kann die Schale über die Bohrung ragen
  const drilled = (body, top) => fl.centers.reduce((b, [cx, cy]) =>
    cut(b, new oc.BRepPrimAPI_MakeCylinder(new oc.gp_Ax2(new oc.gp_Pnt(cx, cy, -1), new oc.gp_Dir(0, 0, 1)), rh, top + 1).Shape()), body);
  if (turned) return drilled(turned(plate2d), th);
  const plate = openingTools(kit, shell, 0, th, t, B).reduce(cut, drilled(revolve(plate2d), th + 1));
  return oneBack(kit, fuse(shell, plate));
}
