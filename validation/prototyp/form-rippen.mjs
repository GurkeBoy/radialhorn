/**
 * Rippen auf der Schale des runden Horns (form-rund.mjs), ohne Toleranz vereint (Prototyp „Formel statt Netz“, Review 2026-12).
 *
 * Ring („wave“: senkrecht zur Wand an der Wandstelle z): Rechteck im Meridianschnitt, Fuß bis zur halben Wandstärke in der Wand
 * (Durchdringung statt Berührung), gedreht zum eigenen Körper.
 * Längsrippe (Winkel φ, Wandstellen from…to): auf dem Rotationskörper steht die Meridianebene überall senkrecht zur Wand, die Rippe
 * ist also eine ebene Platte: Streifen im Abstand t/2 … t + h vom Innenprofil, Enden senkrecht zur Wand, ± Dicke/2 ausgezogen,
 * um φ gedreht. Alle Rippen in einem Vereinen mit Historie; Kehle mit BRepFilletAPI_MakeFillet an den Kanten, an denen laut Historie eine
 * Rippenfläche auf eine Hornfläche trifft (Kanten Rippe ↔ Rippe an Kreuzungen bleiben offen: Entscheidung des Nutzers).
 *
 * Aufruf: node validation/prototyp/lauf.mjs rippen
 */
import { traktrixPoints, clothoidPoints } from "../../src/horn-math.js";
import { oc, P, polygon, cut, common, fuse, edgeGaps, revolve, parts, volumeOf, report, offsetStrip } from "./kern.mjs";
import { build as buildRund } from "./form-rund.mjs";

const RIBS = { wallRibsOn: true, wallRibMantleLong: [{ angle: 45, from: 30, to: 380, mirror: "none" }], wallRibCrossOn: true,
  wallRibCrossCount: 1, wallRibCrossFrom: 200, wallRibCrossTo: 200 };
export const CASES = [
  { name: "rippen-laengs", p: { hornShape: "round", showWandstaerke: true, ...RIBS, wallRibCrossOn: false, wallRibLongRootR: 3, wallRibHeight: 15, wallRibThickness: 4 } },
  { name: "rippen-ring", p: { hornShape: "round", showWandstaerke: true, ...RIBS, wallRibMantleLong: [], wallRibLongRootR: 3, wallRibHeight: 15, wallRibThickness: 4 } },
  { name: "rippen-kreuz", p: { hornShape: "round", showWandstaerke: true, ...RIBS, wallRibLongRootR: 3, wallRibHeight: 15, wallRibThickness: 4 } },
  // dünne Wand, Rippe dicker als die Wand (vgl. KNOWN "mantelrippe-offen")
  // Rippen über einem gefalteten Versatz (Wand 60, Klothoide 1: Rippenband t/2 … t + h liegt über dem kleinsten Krümmungsradius)
  { name: "rippen-kreuz-faltung", p: { hornShape: "round", showWandstaerke: true, wandstaerke: 60, clothoidOn: true, clothoidLength: 1, ...RIBS, wallRibLongRootR: 3, wallRibHeight: 15, wallRibThickness: 4 } },
  { name: "rippen-duenn", p: { hornShape: "round", showWandstaerke: true, wandstaerke: 2, ...RIBS, wallRibLongRootR: 2, wallRibHeight: 10, wallRibThickness: 6 } },
];

// ── Innenprofil als dichter Polygonzug: Punkt, Tangente, Normale an der Wandstelle z, Abstand zum Profil ──

function profileOf(s, rt) {
  const pts = [...traktrixPoints(s, 4000), ...clothoidPoints(s, 4000).slice(1)];
  if (!pts.length) pts.push([rt, 0]);
  pts.push([s.xMouth, s.zMouth]);
  const at = z => {
    const i = Math.max(0, pts.findIndex(p => p[1] >= z) - 1), [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
    const f = (z - z1) / (z2 - z1 || 1), len = Math.hypot(x2 - x1, z2 - z1);
    const tau = [(x2 - x1) / len, (z2 - z1) / len];
    return { W: [x1 + f * (x2 - x1), z], tau, n: [tau[1], -tau[0]] };   // Normale nach außen (weg von der Achse)
  };
  const dist = ([x, z]) => {
    let best = Infinity;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az;
      const f = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - ax - f * dx, z - az - f * dz));
    }
    return best;
  };
  return { at, dist };
}

// ── Ring: Rechteck senkrecht zur Wand im Meridianschnitt, gedreht ──

function ringRib(prof, ring, t, b, h) {
  const { W, tau, n } = prof.at(ring.z);
  const q = (a, d) => [W[0] + a * tau[0] + d * n[0], W[1] + a * tau[1] + d * n[1]];
  return revolve(polygon([q(-b / 2, t / 2), q(b / 2, t / 2), q(b / 2, t + h), q(-b / 2, t + h)]));
}

// ── Längsrippe: ebene Platte in der Meridianebene, um φ gedreht ──

function longRib(geo, prof, rib, t, b, h) {
  const { profileWire, profileForms, B } = geo;
  // Streifen im Abstand t/2 … t + h vom Innenprofil (Versatz aus der Konstruktion)
  let strip = offsetStrip(profileWire, t / 2, t + h, [], new Set(), profileForms);
  // Enden senkrecht zur Wand: Halbebenen hinter der Normalen bei from und vor der Normalen bei to
  for (const [z, sign] of [[rib.from, 1], [rib.to, -1]]) {
    const { W, tau, n } = prof.at(z);
    const p = (u, v) => [W[0] + u * n[0] + sign * v * tau[0], W[1] + u * n[1] + sign * v * tau[1]];
    strip = common(strip, polygon([p(-B, 0), p(B, 0), p(B, B), p(-B, B)]));
  }
  const faces = parts(strip, "TopAbs_FACE");
  if (faces.length !== 1) throw new Error(`Rippe ${rib.id}: Streifen hat ${faces.length} Flächen`);
  const tr = new oc.gp_Trsf(); tr.SetTranslation(new oc.gp_Vec(0, -b / 2, 0));
  const moved = new oc.BRepBuilderAPI_Transform(faces[0], tr, true, false).Shape();
  const plate = new oc.BRepPrimAPI_MakePrism(moved, new oc.gp_Vec(0, b, 0), false, true).Shape();
  const rot = new oc.gp_Trsf(); rot.SetRotation(new oc.gp_Ax1(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(0, 0, 1)), rib.phi);
  return new oc.BRepBuilderAPI_Transform(plate, rot, true, false).Shape();
}

const listOf = shapes => { const l = new oc.NCollection_List_TopoDS_Shape(); for (const x of shapes) l.Append(x); return l; };
const itemsOf = list => { const c = new oc.NCollection_List_TopoDS_Shape(list), out = []; while (!c.IsEmpty()) { out.push(c.First()); c.RemoveFirst(); } return out; };
/** Flächen des Ergebnisses, die laut Historie der Operation aus den Flächen der Eingangskörper stammen. */
function imagesOf(op, shapes) {
  const out = [];
  for (const sh of shapes) for (const f of parts(sh, "TopAbs_FACE")) {
    if (op.IsDeleted(f)) continue;
    const mod = itemsOf(op.Modified(f));
    out.push(...(mod.length ? mod : [f]));
  }
  return out;
}
/** Kanten, an denen eine Fläche aus Gruppe A und eine aus Gruppe B zusammenstoßen (Topologie, kein Abstandsvergleich). */
function edgesBetween(body, groupA, groupB) {
  const has = (g, f) => g.some(x => x.IsSame(f)), rec = [];
  for (const f of parts(body, "TopAbs_FACE")) for (const e of parts(f, "TopAbs_EDGE")) {
    let r = rec.find(x => x.e.IsSame(e));
    if (!r) rec.push(r = { e, faces: [] });
    if (!r.faces.some(x => x.IsSame(f))) r.faces.push(f);
  }
  return rec.filter(({ faces: [f1, f2] }) => f2 && ((has(groupA, f1) && has(groupB, f2)) || (has(groupA, f2) && has(groupB, f1)))).map(r => r.e);
}

function buildRibs(d, built) {
  const { s, rt, wall: t, wallRibs: w } = d;
  const { geo } = built, prof = profileOf(s, rt), log = {};
  const b = w.thickness, h = w.height;
  const horn = revolve(geo.shell2d);
  const rings = w.rings.map(ring => ringRib(prof, ring, t, b, h)), longs = w.long.map(rib => longRib(geo, prof, rib, t, b, h));
  const tools = [...rings, ...longs];
  // ein Vereinen mit Historie: welche Fläche des Ergebnisses von welcher Rippe bzw. vom Horn stammt, sagt die Operation selbst
  const op = new oc.BRepAlgoAPI_Fuse();
  op.SetArguments(listOf([horn]));
  op.SetTools(listOf(tools));
  op.Build(P);
  if (!op.IsDone()) throw new Error("Vereinen gescheitert");
  let body = op.Shape();
  log.vereint = report(body).solids;
  // enthalten, ohne verkleinerte Probe: Einschluss–Ausschluss mit echten Durchdringungen (Rippen tauchen t/2 ein)
  const toolsAll = tools.reduce((a, x) => fuse(a, x));
  log.einschlussAusschlussMm3 = volumeOf(body) - (volumeOf(horn) + volumeOf(toolsAll) - volumeOf(common(horn, toolsAll)));
  if (process.env.DIAG) {
    const ok = x => new oc.BRepCheck_Analyzer(x, true, false).IsValid();
    const a = volumeOf(body) - volumeOf(horn), b = volumeOf(cut(toolsAll, horn)), c = volumeOf(toolsAll) - volumeOf(common(horn, toolsAll));
    console.log(`DIAG Rippe außerhalb: Vereint − Horn ${a.toFixed(2)}, Rippe − Horn ${b.toFixed(2)}, Rippe − (Rippe ∩ Horn) ${c.toFixed(2)} mm³; gültig: Horn ${ok(horn)}, Rippe ${ok(toolsAll)}, Vereint ${ok(body)}`);
  }
  const hornFaces = imagesOf(op, [horn]);
  log.kantenVorKehle = edgeGaps(body);
  const groups = [["L", longs, w.edges.long.root], ["Q", rings, w.edges.ring.root]].filter(([, g, r]) => g.length && r > 0);
  if (groups.length) {
    const fil = new oc.BRepFilletAPI_MakeFillet(body, "ChFi3d_Rational");
    for (const [k, g, r] of groups) {
      const edges = edgesBetween(body, hornFaces, imagesOf(op, g));
      log[k] = edges.length;
      for (const e of edges) fil.Add(r, oc.TopoDS.Edge(e));
    }
    fil.Build(P);
    log.verrundet = fil.IsDone();
    if (!fil.IsDone()) throw new Error(`Kehlen nicht verrundbar (${JSON.stringify(log)})`);
    log.kehlenMm3 = volumeOf(fil.Shape()) - volumeOf(body);
    body = fil.Shape();
    log.kantenNachKehle = edgeGaps(body);
  }
  return { body, log };
}

// ── Ausgaben für lauf.mjs ──

export function describe(c, p, d) {
  const w = d.wallRibs;
  return `${c.name}: t ${d.wall} mm, Rippen ${w.long.map(r => r.id).join(", ") || "–"} / Ringe ${w.rings.map(r => r.id).join(", ") || "–"}, Dicke ${w.thickness}, Höhe ${w.height}, Kehle ${w.edges.long.root}/${w.edges.ring.root}`;
}
export function build(d) {
  const built = buildRund(d), r = buildRibs(d, built);
  return { body: r.body, log: r.log, schaleMm3: report(built.body).volume };
}
export const details = (d, { log, schaleMm3 }) => [`Schale allein ${schaleMm3.toFixed(1)} mm³`,
  JSON.stringify(log, (k, v) => typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(3)) : v)];
