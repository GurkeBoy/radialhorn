/**
 * Oberseite an einer Kreuzung als eine Fläche (STEP-Export „Formel statt Netz“): Wo eine gekippte, über die Kante verbundene Querrippe bündig in eine
 * Seitenlängsrippe läuft (wandrippen-rundung.js, levelEnds), liegen drei Teilflächen aus derselben Formel (L.topAt) knickfrei nebeneinander:
 * Längsrippe davor, Querrippe, Längsrippe dahinter. Verrundet man in CAD die senkrechte Ecke zwischen beiden Rippen, muss die Oberseite über die
 * Ecke hinaus verlängert werden; drei Flächen, jede für sich gerade verlängert, laufen dabei auseinander (1 mm neben der Ecke 0,003 bis 0,011 mm,
 * gemessen 2026-12-29) – das gab eine Stufe. Eine Fläche muss nicht verlängert werden: sie geht unter der Ecke durch.
 *
 * topRuns: welche Kreuzungen und Abschnitte zusammengehören (nur Formel). joinTops: am fertigen Körper die Teilflächen durch die eine ersetzen;
 * die Randkanten bleiben dieselben, der Körper bleibt ohne Nähen geschlossen.
 */
import { EPS_FORM } from "./formen.js";
import { freeing } from "./flaeche.js";
import { SPLIT_MIN } from "./wandrippen-rundung.js";

const bisect = (f, lo, hi, n = 100) => { const s = f(lo) < 0; for (let i = 0; i < n; i++) { const m = (lo + hi) / 2; (f(m) < 0) === s ? (lo = m) : (hi = m); } return (lo + hi) / 2; };

/** Teilfläche gehört zur Formel: beide sind an sie angepasst (≤ EPS_FORM), wie bei den Umrisskanten (wandrippen.js). */
const ON_FORM = 10 * EPS_FORM;
/** So weit reicht die Fläche quer über die Teilflächen hinaus [mm]; beschnitten wird sie an deren Rand. */
const BESIDE = 1;

/**
 * Zusammenhängende Oberseiten einer Längsrippe.
 * @param G       flankGeometry; L: die Längsrippe; plain: ihre Abschnitte [τ0, τ1] voller Höhe (ohne Rampe, Fächer einer Faltung)
 * @param joined  durchgehende Querrippen (roundSides)
 * @returns {{ runs: { L, secs: [τ0, τ1][], at: { id, tau, seeds, hub }[] }[], getrennt: string[] }}  seeds: Punkte [τ, dy] auf den Teilflächen, hub:
 *   davon auf der Querrippe; getrennt: angeglichene Kreuzungen ohne gemeinsame Oberseite, mit Grund
 */
export function topRuns(G, L, plain, joined) {
  const { t } = G, li = G.long.indexOf(L), spots = [], getrennt = [];
  // Teilungen, an denen die nächste glatt anschließt (sonst knickt die Formel dort)
  const smooth = plain.map((s, i) => i > 0 && plain[i - 1][1] === s[0] && [-t / 2, 0, t / 2].every(dy => kinkAt(tau => L.topAt(tau, G.Hs, dy), plain[i - 1], s) <= EPS_FORM));
  for (const { c, faces, level } of joined) {
    if (!level || G.bosses.some(b => b.cross === c.id && b.long === li)) continue;
    // Stelle der Außenseite an einer Seitenfläche der Querrippe (Fuß P, Richtung N im Grundriss)
    const at = ({ P, N }, dy) => {
      const off = tau => { const o = L.O(tau, dy); return (o[0] - P[0]) * N[1] - (o[1] - P[1]) * N[0]; };
      for (let e = 1e-3; e < 0.5; e *= 2) if (off(c.tau - e) * off(c.tau + e) <= 0) return bisect(off, c.tau - e, c.tau + e);
      return null;
    };
    const rows = [-0.4 * t, 0, 0.4 * t].map(dy => ({ dy, ends: faces.map(f => at(f, dy)).sort((a, b) => a - b) }));
    const no = why => getrennt.push(`Längsrippe ${L.f} an ${c.id}: ${why}`);
    if (rows.some(r => r.ends.includes(null))) { no("Seitenflächen der Querrippe nicht gefunden"); continue; }
    const lo = Math.min(...rows.map(r => r.ends[0])), hi = Math.max(...rows.map(r => r.ends[1]));
    // über einer Faltung ist die Außenseite nicht glatt, die Querrippe folgt ihr dort nicht (levelOnRounding)
    if (L.folds.some(k => k.b0 > lo && k.a1 < hi)) { no("Faltung unter der Querrippe"); continue; }
    // Abschnitte unter der Kreuzung; mit einer Teilung bis eine halbe Rippendicke daneben auch der dahinter, wenn er glatt anschließt
    const mm = 1 / Math.hypot(...[0, 1].map(k => (G.frame(c.tau + 1e-3).P[k] - G.frame(c.tau - 1e-3).P[k]) / 2e-3)), near = [lo - mm * t / 2, hi + mm * t / 2];
    let a = plain.findIndex(s => s[0] < lo && s[1] > lo), z = plain.findIndex(s => s[0] < hi && s[1] > hi);
    if (a < 0 || z < 0) { no("Längsrippe endet dort"); continue; }
    if (plain.some((_, i) => i > a && i <= z && !smooth[i])) { no("Knick an einer Teilung unter der Querrippe"); continue; }
    while (smooth[a] && plain[a][0] > near[0]) a--;
    while (smooth[z + 1] && plain[z][1] < near[1]) z++;
    const idx = plain.map((_, i) => i).filter(i => i >= a && i <= z);
    // die Oberseite der Querrippe kann längs geteilt sein (Knicklinie durch die Stirn, wandrippen-rampen.js cutLines): jedes Stück ist mindestens SPLIT_MIN
    // breit, so dicht liegen die Punkte über ihre Dicke (ein Streifen von 0,5 mm blieb sonst aus, der Rand war nicht geschlossen; 2027-01-01)
    const n = Math.ceil(t / SPLIT_MIN) + 1, hub = rows.flatMap(({ dy, ends: [a, b] }) => Array.from({ length: n }, (_, i) => [a + (b - a) * (i + 0.5) / n, dy]));
    const seeds = rows.flatMap(({ dy, ends: [a, b] }) => {
      const stops = [Math.max(plain[idx[0]][0], near[0]), ...idx.slice(1).map(i => plain[i][0]), a, b, Math.min(plain[idx.at(-1)][1], near[1])].sort((x, y) => x - y);
      return stops.slice(1).map((x, i) => [(stops[i] + x) / 2, dy]);
    });
    spots.push({ id: c.id, idx, tau: (lo + hi) / 2, seeds, hub });
  }
  // Kreuzungen, die einen Abschnitt teilen, haben eine gemeinsame Oberseite
  const runs = [];
  for (const s of spots.sort((a, b) => a.tau - b.tau)) {
    const last = runs.at(-1);
    if (last && last.to >= s.idx[0]) { last.at.push(s); last.to = Math.max(last.to, s.idx.at(-1)); } else runs.push({ from: s.idx[0], to: s.idx.at(-1), at: [s] });
  }
  return { runs: runs.map(({ from, to, at }) => ({ L, secs: plain.slice(from, to + 1), at })), getrennt };
}

const size = p => Math.hypot(...p);
/** Ableitung von P nach τ am Anfang (end 0) oder Ende (1) des Abschnitts [a, b], einseitig aus ihm heraus gerechnet (Ordnung 4). */
function slopeAt(P, [a, b], end) {
  const h = 1e-4 * (b - a) * (end ? -1 : 1), f = [0, 1, 2, 3, 4].map(i => P((end ? b : a) + i * h));
  return f[0].map((p, k) => (-25 * p + 48 * f[1][k] - 36 * f[2][k] + 16 * f[3][k] - 3 * f[4][k]) / (12 * h));
}
/** Richtungsunterschied [rad] am Stoß der Abschnitte s | next: so viele mm liegt eine glatte Fläche 1 mm daneben neben der Formel. */
function kinkAt(P, s, next) {
  const a = slopeAt(P, s, 1), b = slopeAt(P, next, 0), la = size(a), lb = size(b);
  return size(a.map((x, k) => x / la - b[k] / lb));
}

/**
 * Die Formel über alle Abschnitte als eine Fläche: an einer Teilung springt nur die Krümmung der Wand (und der Maßstab von τ), die Richtung nicht.
 * Beide Seiten bekommen dort dieselbe Ableitung, das Verhältnis der Längen gleicht den Maßstab aus (joinU).
 * @param span  Bereich quer (dy), mir: −1 linke Seite
 * @returns {{ surf, gitter }}
 */
export function runSurface(S, Hs, { L, secs }, [lo, hi], mir) {
  const P = (tau, v) => { const p = L.topAt(tau, Hs, lo + (hi - lo) * v); return [mir * p[0], p[1], p[2]]; };
  const slope = (s, end, v) => slopeAt(tau => P(tau, v), s, end).map(x => x * (s[1] - s[0])), Ls = [1];   // nach w
  secs.slice(1).forEach((s, i) => Ls.push(Ls[i] * size(slope(s, 0, 0.5)) / size(slope(secs[i], 1, 0.5))));
  // am Stoß i | i + 1: Ableitung je Länge, Mittel beider Seiten (sie unterscheiden sich höchstens um EPS_FORM, topRuns)
  const joint = (i, v) => { const a = slope(secs[i], 1, v), b = slope(secs[i + 1], 0, v); return a.map((x, k) => (x / Ls[i] + b[k] / Ls[i + 1]) / 2); };
  const Fs = secs.map((s, i) => Object.assign((w, v) => P(s[0] + (s[1] - s[0]) * w, v), secs.length === 1 ? {} : {
    du0: v => i ? joint(i - 1, v).map(x => x * Ls[i]) : slope(s, 0, v), du1: v => i < secs.length - 1 ? joint(i, v).map(x => x * Ls[i]) : slope(s, 1, v) }));
  const fit = S.fitPatches([Fs], secs.map(() => Array.from({ length: 9 }, (_, i) => i / 8)), [[0, 0.25, 0.5, 0.75, 1]], EPS_FORM / 10);
  const surf = S.joinU(fit.surfaces[0], Ls);
  for (const p of fit.surfaces[0]) if (p !== surf) p.delete();
  return { surf, gitter: fit.gitter };
}

/**
 * Teilflächen je Oberseite (runs aus topRuns, rechts gebaut, links gespiegelt) am Körper durch eine Fläche ersetzen.
 * @returns {{ body, log: { ersetzt: [Rippe, Querrippen, Seite, Teilflächen][], getrennt: string[] } }}  getrennt: bleibt wie es war, mit Grund
 */
export function joinTops(kit, S, body, G, runs) {
  const { oc, parts } = kit, log = { ersetzt: [], getrennt: [] };
  if (!runs.length) return { body, log };
  if (parts(body, "TopAbs_SHELL").length !== 1) return { body, log: { ...log, getrennt: ["Körper mit mehreren Schalen"] } };
  const edgesOf = f => parts(f, "TopAbs_EDGE").map(e => oc.TopoDS.Edge(e)), point = p => new oc.gp_Pnt(...p);
  const samples = (e, n) => freeing(tmp => { const c = tmp(new oc.BRepAdaptor_Curve(e)), a = c.FirstParameter(), b = c.LastParameter(); return Array.from({ length: n + 1 }, (_, i) => { const p = tmp(c.Value(a + (b - a) * i / n)); return [p.X(), p.Y(), p.Z()]; }); });
  const distance = (p, f) => freeing(tmp => tmp(new oc.BRepExtrema_DistShapeShape(tmp(tmp(new oc.BRepBuilderAPI_MakeVertex(tmp(point(p)))).Vertex()), f)).Value());
  const faces = parts(body, "TopAbs_FACE").map(f => oc.TopoDS.Face(f)), boxes = faces.map(f => { const b = new oc.Bnd_Box(); oc.BRepBndLib.Add(f, b, false); return b; });
  const faceAt = p => { const q = point(p), near = boxes.map((b, i) => i).filter(i => !boxes[i].IsOut(q)); q.delete(); return near.map(i => ({ i, d: distance(p, faces[i]) })).sort((a, b) => a.d - b.d)[0]; };
  /** Fläche surf, von den Kanten edges begrenzt; diese bekommen dabei ihre Kurve im Parameterraum von surf. null: Rand nicht ein geschlossener Zug. */
  const bounded = (surf, whole, edges) => freeing(tmp => {
    const list = tmp(new oc.NCollection_List_TopoDS_Shape()), wire = tmp(new oc.BRepBuilderAPI_MakeWire());
    for (const e of edges) list.Append(e);
    wire.Add(list);
    if (!wire.IsDone()) return null;
    const fix = tmp(new oc.ShapeFix_Wire(tmp(wire.Wire()), whole, 1e-7));
    fix.FixEdgeCurves();
    return tmp(new oc.BRepBuilderAPI_MakeFace(surf, tmp(fix.Wire()), true)).Face();
  });
  /** Kopien von Kanten, gemeinsame Ecken bleiben gemeinsam: an Ort und Stelle „bewegt“, mit Kopie (BRepBuilderAPI_Copy fehlt in diesem Bau). */
  const copies = edges => freeing(tmp => {
    const all = tmp(new oc.TopoDS_Compound()), b = tmp(new oc.TopoDS_Builder());
    b.MakeCompound(all);
    for (const e of edges) b.Add(all, e);
    return edgesOf(tmp(tmp(new oc.BRepBuilderAPI_Transform(all, tmp(new oc.gp_Trsf()), true, false)).Shape()));
  });
  const valid = face => freeing(tmp => tmp(new oc.BRepCheck_Analyzer(face, true, false)).IsValid());
  const gone = new Set(), made = [], found = [];
  for (const run of runs) for (const mir of [1, -1]) {
    const { L } = run, name = `Längsrippe ${L.f}${mir < 0 ? " links" : ""} an ${run.at.map(s => s.id).join(", ")}`, keep = why => log.getrennt.push(`${name}: ${why}`);
    const P = ([tau, dy]) => { const p = L.topAt(tau, G.Hs, dy); return [mir * p[0], p[1], p[2]]; };
    const find = seeds => seeds.map(s => faceAt(P(s))), hits = find(run.at.flatMap(s => s.seeds)), hubs = run.at.map(s => find(s.hub));
    const far = Math.max(...[...hits, ...hubs.flat()].map(h => h?.d ?? Infinity));
    if (far > ON_FORM) { keep(`Oberseite der Querrippe folgt der Längsrippe nicht (${far.toExponential(1)} mm)`); continue; }
    const idx = [...new Set([...hits, ...hubs.flat()].map(h => h.i))];
    found.push({ run, mir, idx, hubs, keep });
  }
  for (const { run, mir, idx, hubs, keep } of found) {
    const { L } = run;
    if (found.some(o => o.idx !== idx && o.idx.some(i => idx.includes(i)))) { keep("Oberseite der Querrippe reicht über mehrere Längsrippen"); continue; }
    const across = run.at.flatMap((s, k) => [...new Set(hubs[k].map(h => h.i))].flatMap(i => edgesOf(faces[i]).flatMap(e => samples(e, 4).map(p => p[1] - L.yc(s.tau)))));
    const { surf, gitter } = runSurface(S, G.Hs, run, [Math.min(-G.t / 2, ...across) - BESIDE, Math.max(G.t / 2, ...across) + BESIDE], mir);
    // Rand: Kanten, die nur eine der Teilflächen begrenzt
    const all = idx.flatMap(i => edgesOf(faces[i])), rim = all.filter((e, i) => !all.some((o, j) => j !== i && o.IsSame(e))), whole = S.faceOfSurface(surf);
    const [off, where] = rim.flatMap(e => samples(e, 8)).map(p => [distance(p, whole), p]).reduce((a, b) => b[0] > a[0] ? b : a);
    if (off > ON_FORM) { keep(`Rand liegt ${off.toExponential(1)} mm neben der Formel, bei ${where.map(x => x.toFixed(1)).join(", ")}`); continue; }
    // erst an Kopien der Randkanten: das Begrenzen ändert die Kanten (Kurven, Toleranzen), und sie gehören auch den Nachbarn – bleibt die Teilung, muss der Körper unberührt sein
    const trial = bounded(surf, whole, copies(rim));
    if (!trial) { keep("Rand ist nicht ein geschlossener Zug"); continue; }
    if (!valid(trial)) { keep("neue Fläche ungültig"); continue; }
    let face = bounded(surf, whole, rim);
    const own = edgesOf(face), twin = own.find(e => e.IsSame(rim[0]));
    // gleiche Kanten (kein Nähen nötig), gleicher Flächeninhalt: sonst fehlt eine Teilfläche oder der Rand ist verkehrt herum
    const area = kit.areaOf(face), before = idx.reduce((a, i) => a + kit.areaOf(faces[i]), 0), span = rim.reduce((a, e) => a + Math.hypot(...samples(e, 1).reduce((p, q) => p.map((x, k) => x - q[k]))), 0);
    if (own.length !== rim.length || !own.every(e => rim.some(r => r.IsSame(e))) || !valid(face) || Math.abs(area - before) > ON_FORM * span) { keep("neue Fläche ungültig"); continue; }
    if (!twin.IsEqual(rim[0])) face = oc.TopoDS.Face(face.Reversed());
    idx.forEach(i => gone.add(i));
    made.push(face);
    log.ersetzt.push([L.f, run.at.map(s => s.id).join("+"), mir, idx.length, gitter]);
  }
  if (!made.length) return { body, log };
  const b = new oc.TopoDS_Builder(), shell = new oc.TopoDS_Shell();
  b.MakeShell(shell);
  for (const f of [...faces.filter((_, i) => !gone.has(i)), ...made]) b.Add(shell, f);
  let solid = new oc.BRepBuilderAPI_MakeSolid(shell).Solid();
  if (kit.volumeOf(solid) < 0) solid = oc.TopoDS.Solid(solid.Reversed());
  return { body: solid, log };
}
