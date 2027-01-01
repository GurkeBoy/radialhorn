/**
 * Längs- und Querrippen zu einem Körper vernähen statt vereinen. Endet eine Seitenlängsrippe genau an der Seitenfläche einer Querrippe und ist außen gleich
 * hoch, liegt ihre Außenkante auf der der Querrippe, je für sich angenähert (1,5e-6 mm daneben gemessen). OpenCascade nahm solche Kanten beim Vereinen je
 * nach Entwurf für zwei, die sich in einem Punkt berühren, und verschmolz Ecken, die 4 mm auseinanderlagen (6 von 16 Entwürfen, 2027-01-01).
 * Hier wird nichts geschnitten: Die Seitenfläche der Querrippe bekommt den Ausschnitt aus den Kanten der Stirn, die Stirn fällt weg, der Rest wird genäht.
 */
import { EPS_FORM } from "./formen.js";
import { freeing } from "./flaeche.js";

const dist = (a, b) => Math.hypot(...a.map((x, k) => x - b[k]));

/**
 * @param rings  Querrippen [Körper], auch oben und unten getrennt (sie berühren sich dann in y = 0)
 * @param nets   Körper der Seitenrippen, die die Querrippen nur berühren
 * @returns {{ bodies, rest, corners }}  bodies: Querrippen, soweit möglich mit ihren Längsrippen; rest: Körper ohne passende Stirn (zu vereinen wie bisher);
 *   corners: Ecken der vernähten Stirnen
 */
export function sewRibs(kit, rings, nets) {
  const { oc, parts } = kit, edgesOf = f => parts(f, "TopAbs_EDGE").map(e => oc.TopoDS.Edge(e));
  const at = (c, u) => freeing(tmp => { const p = tmp(c.Value(u)); return [p.X(), p.Y(), p.Z()]; });
  const ends = e => freeing(tmp => { const c = tmp(new oc.BRepAdaptor_Curve(e)); return [c.FirstParameter(), c.LastParameter()].map(u => at(c, u)); });
  const cornersOf = f => { const out = []; for (const p of edgesOf(f).flatMap(ends)) if (!out.some(q => dist(p, q) < EPS_FORM)) out.push(p); return out; };
  const away = (p, s) => freeing(tmp => tmp(new oc.BRepExtrema_DistShapeShape(tmp(tmp(new oc.BRepBuilderAPI_MakeVertex(tmp(new oc.gp_Pnt(...p)))).Vertex()), s)).Value());
  const inBox = (b, p) => freeing(tmp => !b.IsOut(tmp(new oc.gp_Pnt(...p))));

  /** Parameter des Punkts p auf der Kurve c: Nullstelle von (C(u) − p) · C′(u), eingeschlossen zwischen den Nachbarn der nächsten von 200 Stellen. */
  const footOn = (c, p) => {
    const a = c.FirstParameter(), b = c.LastParameter(), n = 200, U = k => a + (b - a) * Math.min(n, Math.max(0, k)) / n, e = (b - a) * 1e-6;
    let near = 0, best = Infinity;
    for (let k = 0; k <= n; k++) { const q = dist(at(c, U(k)), p); if (q < best) { best = q; near = k; } }
    const slope = u => { const l = at(c, Math.max(a, u - e)), m = at(c, Math.min(b, u + e)), q = at(c, u); return m.reduce((s, x, k) => s + (x - l[k]) * (q[k] - p[k]), 0); };
    let lo = U(near - 1), hi = U(near + 1);
    for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2; if (slope(m) > 0) hi = m; else lo = m; }
    return (lo + hi) / 2;
  };

  /** Seitenfläche f ohne die Stirnen caps, deren Außenkanten alle auf derselben Kante von f liegen. */
  const notched = (f, caps) => freeing(tmp => {
    const S = edgesOf(f), found = caps.map(cap => {
      const E = edgesOf(cap), pairs = S.flatMap(s => E.map(e => ({ s, e, d: Math.max(...ends(e).map(p => away(p, s))) }))).filter(x => x.d < EPS_FORM);
      if (pairs.length !== 1) throw new Error(`Rippen vernähen: ${pairs.length} gemeinsame Außenkanten statt einer`);
      return { ...pairs[0], others: E.filter(x => x !== pairs[0].e) };
    });
    const { s } = found[0];
    if (found.some(x => x.s !== s)) throw new Error("Rippen vernähen: Außenkanten an verschiedenen Kanten der Seitenfläche");
    const ad = tmp(new oc.BRepAdaptor_Curve(s)), curve = oc.BRep_Tool.Curve(s, 0, 0).returnValue;
    // was von der Kante zwischen den Ausschnitten bleibt
    const u = [ad.FirstParameter(), ...found.map(x => ends(x.e).map(p => footOn(ad, p)).sort((x, y) => x - y)).sort((x, y) => x[0] - y[0]).flat(), ad.LastParameter()];
    const left = Array.from({ length: u.length / 2 }, (_, i) => tmp(new oc.BRepBuilderAPI_MakeEdge(curve, u[2 * i], u[2 * i + 1])).Edge());
    const list = tmp(new oc.NCollection_List_TopoDS_Shape()), wire = tmp(new oc.BRepBuilderAPI_MakeWire());
    for (const x of [...S.filter(x => x !== s), ...left, ...found.flatMap(x => x.others)]) list.Append(x);
    wire.Add(list);
    if (!wire.IsDone()) throw new Error("Rippen vernähen: Umriss der Seitenfläche nicht geschlossen");
    const surf = oc.BRep_Tool.Surface(oc.TopoDS.Face(f)), fix = tmp(new oc.ShapeFix_Wire(tmp(wire.Wire()), tmp(tmp(new oc.BRepBuilderAPI_MakeFace(surf, 1e-7)).Face()), 1e-7));
    fix.FixEdgeCurves();
    return tmp(new oc.BRepBuilderAPI_MakeFace(surf, tmp(fix.Wire()), true)).Face();
  });

  const sew = (faces, want) => {
    const sw = new oc.BRepBuilderAPI_Sewing(EPS_FORM, true, true, true, false);
    for (const f of faces) sw.Add(f);
    sw.Perform(new oc.Message_ProgressRange());
    const shells = parts(sw.SewedShape(), "TopAbs_SHELL"), open = sw.NbFreeEdges();
    if (shells.length !== 1 || open) throw new Error(`Rippen vernähen: ${shells.length} Schalen, ${open} offene Kanten`);
    let solid = new oc.BRepBuilderAPI_MakeSolid(oc.TopoDS.Shell(shells[0])).Solid();
    if (kit.volumeOf(solid) < 0) solid = oc.TopoDS.Solid(solid.Reversed());
    sw.delete();
    // nichts verloren, nichts doppelt: Rauminhalt der Teile, bis auf die Anpassung der Flächen
    const off = Math.abs(kit.volumeOf(solid) - want);
    if (off > EPS_FORM * kit.areaOf(solid)) throw new Error(`Rippen vernähen: Rauminhalt weicht um ${off.toFixed(3)} mm³ ab`);
    return solid;
  };

  const R = rings.flatMap(r => parts(r, "TopAbs_SOLID")).map(solid => ({ solid, faces: parts(solid, "TopAbs_FACE").map(f => { const box = new oc.Bnd_Box(); oc.BRepBndLib.Add(f, box, false); return { f, box, caps: [] }; }) }));
  const rest = [], links = [];
  for (const net of nets) {
    const faces = parts(net, "TopAbs_FACE"), hits = [];
    for (const f of faces) {
      const C = cornersOf(f);
      if (C.length !== 4) continue;
      for (const r of R) for (const g of r.faces) if (C.every(p => inBox(g.box, p)) && C.every(p => away(p, g.f) < EPS_FORM)) { g.caps.push(f); hits.push({ r, f }); }
    }
    if (hits.length) links.push({ net, hits, faces: faces.filter(f => !hits.some(h => h.f === f)) }); else rest.push(net);
  }
  // Gruppen: Querrippen, die über Längsrippen zusammenhängen
  let groups = R.map(r => ({ rings: [r], links: [] }));
  for (const l of links) {
    const mine = groups.filter(g => g.rings.some(r => l.hits.some(h => h.r === r)));
    groups = [...groups.filter(g => !mine.includes(g)), { rings: mine.flatMap(g => g.rings), links: [...mine.flatMap(g => g.links), l] }];
  }
  const bodies = groups.map(g => {
    if (!g.links.length) return g.rings[0].solid;
    let ringFaces = g.rings.flatMap(r => r.faces);
    // oben und unten in einer Gruppe: ihre gemeinsame Fläche in y = 0 liegt dann innen
    const mid = ringFaces.filter(x => edgesOf(x.f).flatMap(ends).every(p => Math.abs(p[1]) < EPS_FORM)), side = r => Math.sign(r.faces.flatMap(x => cornersOf(x.f)).reduce((a, p) => a + p[1], 0));
    if (new Set(g.rings.map(side)).size > 1) ringFaces = ringFaces.filter(x => !mid.includes(x));
    return sew([...ringFaces.map(x => x.caps.length ? notched(x.f, x.caps) : x.f), ...g.links.flatMap(l => l.faces)], [...g.rings.map(r => r.solid), ...g.links.map(l => l.net)].reduce((a, s) => a + kit.volumeOf(s), 0));
  });
  for (const r of R) for (const g of r.faces) g.box.delete();
  return { bodies, rest, corners: links.flatMap(l => l.hits.map(h => cornersOf(h.f))) };
}
