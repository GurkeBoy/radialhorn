/**
 * Bausteine des STEP-Exports aus den Formeln („Formel statt Netz“, Review 2026-12; erprobt in validation/prototyp/): OpenCascade-Kurven
 * und -Flächen, Booleans, Anpassung einer Formelkurve (fitForm), Versatz aus der Formel (offsetSmooth/offsetStrip), Auswertung, STEP
 * schreiben und zurücklesen, Mundflansch. Nichts hier weiß, welche Bauform gebaut wird.
 *
 * OpenCascade (replicad-opencascadejs) ist Parameter: createKit(oc) liefert die Bausteine für eine Instanz – kein globaler Zustand.
 * Enum-Werte sind in diesem Build Zeichenketten.
 */
import { EPS_FORM } from "./formen.js";
import { freeing } from "./flaeche.js";

/**
 * Prüft den geschriebenen STEP-Text, nicht den Körper in OpenCascade: CONICAL_SURFACE hat in STEP (wie in Parasolid/NX) nur einen Ast,
 * Radius r = R + v·sin α ≥ 0 mit v = (P − O)·Achse / cos α. OpenCascade rechnet mit negativem r weiter (Punkt gegenüber), der Körper wirkt
 * dort geschlossen, NX baut die Fläche nicht. Geprüft an allen Eckpunkten der Kanten jeder Kegelfläche. Ergebnis: Befunde (leer = gut).
 */
export function stepConeCheck(text) {
  const ent = new Map();
  for (const m of text.replace(/\r?\n\s*/g, "").matchAll(/#(\d+)\s*=\s*([A-Z_0-9]+)\s*\(([^;]*)\);/g)) ent.set(m[1], [m[2], m[3]]);
  const refs = id => [...(ent.get(id)?.[1] ?? "").matchAll(/#(\d+)/g)].map(m => m[1]);
  const nums = id => (ent.get(id)[1].match(/\(([^()]*)\)\s*$/)?.[1] ?? "").split(",").map(Number);
  const TOPO = ["FACE_BOUND", "FACE_OUTER_BOUND", "EDGE_LOOP", "ORIENTED_EDGE", "EDGE_CURVE"];
  const vertsUnder = (id, seen = new Set(), out = []) => {
    if (seen.has(id)) return out;
    seen.add(id);
    const [typ] = ent.get(id) ?? [];
    if (typ === "VERTEX_POINT") out.push(nums(refs(id)[0]));
    else if (TOPO.includes(typ)) for (const r of refs(id)) if ([...TOPO, "VERTEX_POINT"].includes(ent.get(r)?.[0])) vertsUnder(r, seen, out);
    return out;
  };
  const bad = [];
  for (const [id, [typ]] of ent) {
    if (typ !== "ADVANCED_FACE") continue;
    const r = refs(id), surf = r[r.length - 1];
    if (ent.get(surf)?.[0] !== "CONICAL_SURFACE") continue;
    const [, cargs] = ent.get(surf), [R, a] = cargs.split(",").slice(-2).map(Number), [pl] = refs(surf), [o, ax] = refs(pl);
    const O = nums(o), Z = nums(ax), zl = Math.hypot(...Z);
    for (const p of r.slice(0, -1).flatMap(b => vertsUnder(b))) {
      const v = ((p[0] - O[0]) * Z[0] + (p[1] - O[1]) * Z[1] + (p[2] - O[2]) * Z[2]) / zl / Math.cos(a), rad = R + v * Math.sin(a);
      if (rad < 0) { bad.push(`#${id} an [${p.map(x => x.toFixed(1))}] r = ${rad.toFixed(1)}`); break; }
    }
  }
  return bad;
}

export function createKit(oc) {
  const P = new oc.Message_ProgressRange();
  const pnt = (x, z, y = 0) => new oc.gp_Pnt(x, y, z);     // Meridian: x radial, z Hornachse (Ebene y = 0)

  // ── Kurven, Flächen, Booleans ──
  const segment = ([x1, z1], [x2, z2]) => new oc.BRepBuilderAPI_MakeEdge(pnt(x1, z1), pnt(x2, z2)).Edge();
  function wireOf(edges) {
    const w = new oc.BRepBuilderAPI_MakeWire();
    for (const e of edges) w.Add(e);
    if (!w.IsDone()) throw new Error("Draht nicht geschlossen/verbunden");
    return w.Wire();
  }
  const faceOf = edges => new oc.BRepBuilderAPI_MakeFace(wireOf(edges), true).Face();
  const polygon = pts => faceOf(pts.map((p, i) => segment(p, pts[(i + 1) % pts.length])));
  /** Fläche aus Kanten in beliebiger Reihenfolge und Richtung (ein geschlossener Umriss). */
  const faceOfAny = edges => {
    const list = new oc.NCollection_List_TopoDS_Shape();
    for (const e of edges) list.Append(e);
    const w = new oc.BRepBuilderAPI_MakeWire();
    w.Add(list);
    if (!w.IsDone()) throw new Error("Umriss nicht geschlossen");
    return new oc.BRepBuilderAPI_MakeFace(w.Wire(), true).Face();
  };
  // Boolean-Objekt nach dem Ergebnis freigeben (es hält die Datenstruktur des Schnitts); das Ergebnis ist eine eigene Kopie des Griffs
  // (TopoDS_Shape) und bleibt gültig. Den Speicherverlust je Einzelstrahl der Prüfungen behebt das nicht (gemessen 2026-12-13, ≈ 20 MB je
  // Strahl auch so) – dafür bündeln die Prüfungen ihre Strahlen (pruefung.js shoot).
  const run = op => { const s = op.Shape(); op.delete(); return s; };
  const cut = (a, b) => run(new oc.BRepAlgoAPI_Cut(a, b, P));
  const common = (a, b) => run(new oc.BRepAlgoAPI_Common(a, b, P));
  const fuse = (a, b) => run(new oc.BRepAlgoAPI_Fuse(a, b, P));
  /** Körper a mit vielen Werkzeugen in EINER Operation vereinen (statt nacheinander). Die Werkzeuge dürfen sich nicht
   *  gegenseitig durchdringen: mit Längsrippe, Querrippen und Zylindern der Seite zugleich blieben von 51 776 mm³ still 7037 übrig, Ergebnis
   *  gültig (gemessen 2026-12-24) – erst untereinander vereinen, danach mit missing prüfen. Je Einzelvereinigung
   *  wuchs der wasm-Speicher um die Datenstruktur des ganzen Horns (Ring mit drei Seitenlängsrippen und Zylindern: 42 Schritte, bis an die
   *  Grenze von 4,3 GB, gemessen 2026-12-20). */
  const fuseMany = (a, tools) => {
    if (!tools.length) return a;
    const args = new oc.NCollection_List_TopoDS_Shape(), tl = new oc.NCollection_List_TopoDS_Shape();
    args.Append(a);
    for (const t of tools) tl.Append(t);
    const op = new oc.BRepAlgoAPI_Fuse();
    op.SetArguments(args); op.SetTools(tl); op.Build(new oc.Message_ProgressRange());
    if (!op.IsDone()) { op.delete(); throw new Error("Vereinen mehrerer Körper gescheitert"); }
    return run(op);
  };

  function parts(shape, type) {
    const out = [], ex = new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum[type], oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
    for (; ex.More(); ex.Next()) out.push(ex.Current());
    return out;
  }
  /**
   * Eingeschlossene Hohlräume füllen: Ein Körper hat eine äußere Schale, jede weitere umschließt einen Raum ohne Verbindung nach außen (ihr Rauminhalt
   * zählt negativ). Ohne sie ist der Raum Material, außen ändert sich nichts.
   * @returns {{ body, volume }}  volume: gefüllter Rauminhalt [mm³], 0: nichts zu füllen (body unverändert)
   */
  function fillCavities(body) {
    const shells = parts(body, "TopAbs_SHELL").map(h => oc.TopoDS.Shell(h));
    if (shells.length < 2) return { body, volume: 0 };
    const solids = shells.map(h => new oc.BRepBuilderAPI_MakeSolid(h).Solid()), V = solids.map(volumeOf), outer = V.flatMap((v, i) => v > 0 ? [i] : []);
    if (outer.length !== 1) throw new Error(`Körper mit ${outer.length} äußeren Schalen`);
    return { body: solids[outer[0]], volume: V.reduce((a, v) => a + Math.max(0, -v), 0) };
  }
  /**
   * Ecke mit der größten Toleranz, höchstens reach von einer der Stellen near entfernt (ohne: überall): { tol, at }. Liegen zwei Kanten fast aufeinander, hält das Vereinen sie je nach Entwurf für zwei, die sich in einem Punkt
   * berühren. Die Ecken bekommen dann die halbe Kantenlänge als Toleranz oder werden zu einer, und der Körper gilt trotzdem als gültig (2027-01-01: 2 mm
   * am Ende einer Seitenlängsrippe, Volumen dabei je nach Weg richtig oder 1200 mm³ daneben).
   */
  function looseCorner(shape, near = null, reach = 0) {
    let worst = { tol: 0, at: "" };
    for (const v of parts(shape, "TopAbs_VERTEX")) {
      const w = oc.TopoDS.Vertex(v), tol = oc.BRep_Tool.Tolerance(w);
      if (!(tol > worst.tol)) continue;
      const q = oc.BRep_Tool.Pnt(w), p = [q.X(), q.Y(), q.Z()];
      q.delete();
      if (!near || near.some(n => Math.hypot(...p.map((c, k) => c - n[k])) <= reach)) worst = { tol, at: p.map(c => c.toFixed(1)).join(", ") };
    }
    return worst;
  }
  /**
   * Was von a in b fehlt: die Reststücke von a − b (leer = nichts verloren). Für Kontrollen: der Schnitt lässt a und b unverändert. Ohne
   * SetNonDestructive hebt ein Boolean die Toleranzen seiner Eingaben – ein Prüfschnitt setzte sie an vereinten Rampen von 1,7·10⁻⁴ auf
   * 36 mm und zerstörte den Körper, den er prüfen sollte (gemessen 2026-12-22, docs/entscheidungen.md). Für Körper, die danach weiter
   * verwendet werden. Auch dieser Schnitt kann irren, bisher nur zur sicheren Seite: am Horn mit Klothoide 150 und Stützrippen gab er
   * a ungeschnitten zurück (alles „fehlt“), wo der gewöhnliche richtig lag – die Prüfungen am fertigen Körper (pruefung.js) nehmen cut.
   */
  function missing(a, b) {
    const args = new oc.NCollection_List_TopoDS_Shape(), tools = new oc.NCollection_List_TopoDS_Shape(), op = new oc.BRepAlgoAPI_Cut();
    args.Append(a); tools.Append(b);
    op.SetArguments(args); op.SetTools(tools); op.SetNonDestructive(true); op.Build(new oc.Message_ProgressRange());
    if (!op.IsDone()) { op.delete(); throw new Error("Kontrollschnitt gescheitert"); }
    return parts(run(op), "TopAbs_SOLID");
  }
  /**
   * Körper untereinander vereinen: je zusammenhängender Gruppe ein Körper. Getrennte Gruppen bleiben getrennt – als ein Verbund (Compound)
   * weiter vereint, fehlten danach Stücke (gemessen 2026-12-24, drei Seitenlängsrippen mit Querrippen). Verlorenes wirft.
   * control false: ohne Kontrollschnitt, wenn die Formelprüfung danach jedes Stück am fertigen Körper nachmisst (Mantelrippen). Bei deckungsgleichen
   * Flächen liefert der Kontrollschnitt selbst Falsches: „fehlend“ 188 710 mm³ von einem Ring mit 88 406 mm³ (gemessen 2027-01-02).
   */
  function fuseConnected(solids, control = true) {
    let groups = [];
    for (const so of solids) {
      let cur = { shape: so, members: [so] };
      const rest = [];
      for (const g of groups) {
        const f = parts(fuse(cur.shape, g.shape), "TopAbs_SOLID");
        if (f.length === 1) cur = { shape: f[0], members: [...cur.members, ...g.members] }; else rest.push(g);
      }
      groups = [...rest, cur];
    }
    if (control) for (const g of groups) if (g.members.length > 1) {
      const lost = g.members.map(m => missing(m, g.shape).length);
      if (lost.some(n => n > 0)) throw new Error(`Vereinen: Stücke gehen verloren (${lost.join(", ")})`);
    }
    return groups.map(g => g.shape);
  }
  /**
   * Gerade Kanten aus den eigenen Eckpunkten neu: eine Kante aus einem Boolean erbt die Gerade des Werkzeugs samt Ursprung (bei den
   * Halbebenen ±B weit weg, jenseits der Achse). MakeRevol setzt den Kegel an diesen Ursprung – liegt er hinter der Kegelspitze, liegt die
   * Fläche auf dem zweiten Ast (in STEP/NX ungültig). Gleiche Eckpunkte, gleiche Geometrie, nur der Ursprung der Geraden wandert an die Kante.
   */
  function ownLines(shape) {
    const faces = parts(shape, "TopAbs_FACE");
    if (faces.length !== 1 || parts(faces[0], "TopAbs_WIRE").length !== 1) throw new Error(`Drehen: erwartet eine Fläche mit einem Umriss, nicht ${faces.length} Flächen`);
    const edges = parts(faces[0], "TopAbs_EDGE").map(es => {
      const e = oc.TopoDS.Edge(es);
      if (new oc.BRepAdaptor_Curve(e).GetType() !== "GeomAbs_Line") return e;
      const [v1, v2] = parts(e, "TopAbs_VERTEX").map(v => oc.TopoDS.Vertex(v));
      return new oc.BRepBuilderAPI_MakeEdge(v1, v2).Edge();
    });
    return faceOfAny(edges);
  }
  /** Fläche in der Ebene y = 0 um die Achse parallel zu z durch (x, y) drehen (volle Umdrehung). */
  const revolve = (shape, x = 0, y = 0) =>
    new oc.BRepPrimAPI_MakeRevol(ownLines(shape), new oc.gp_Ax1(new oc.gp_Pnt(x, y, 0), new oc.gp_Dir(0, 0, 1)), 2 * Math.PI, false).Shape();

  /**
   * Kreisbogen durch drei Punkte [x, z] als exakte rationale B-Spline (Grad 2), nicht als Kreis: eine Drehfläche über einem Kreis schreibt
   * STEP mit dem vollen Kreis als Erzeugender; schneidet die Drehachse ihn, ist die Fläche zurückgelesen ungültig (Prototyp: Bedingung 3;
   * gemessen 2026-12-11 an der Mundkappe des kurzen Luftkörpers: zurückgelesen 0,38 statt 1,78 Mio. mm³).
   */
  /**
   * Mundbogen um die Fokusachse in der Höhe h, vom Winkel a bis b (von der Hornachse nach +x). Achse genau +Y, nicht aus drei Punkten gerechnet: Rand der Schale und
   * Rippenenden liegen so auf demselben Zylinder.
   */
  const mouthArc = (zF, R, h, a, b) => new oc.BRepBuilderAPI_MakeEdge(new oc.gp_Circ(new oc.gp_Ax2(new oc.gp_Pnt(0, h, zF), new oc.gp_Dir(0, 1, 0), new oc.gp_Dir(0, 0, 1)), R), a, b).Edge();
  const arcEdge = (a, m, b) => new oc.BRepBuilderAPI_MakeEdge(oc.GeomConvert.CurveToBSplineCurve(
    new oc.GC_MakeArcOfCircle(pnt(...a), pnt(...m), pnt(...b)).Value(), "Convert_TgtThetaOver2")).Edge();

  // ── Auswertung, STEP ──
  /**
   * Volumen mit Genauigkeitsvorgabe 1e-7 (ohne rechnet OpenCascade große Spline-Flächen auf ≈ 0,15 % ungenau, siehe export.md) und der
   * Fehlerschätzung, die OpenCascade dazu liefert (relativ). Beides ist KEINE Schranke: an Rippen lag das Volumen bis 1 % daneben bei
   * geschätzten 3·10⁻⁷ (gemessen 2026-12-22, docs/entscheidungen.md). Nur zum Vergleich gleicher Körper und für grobe Größen; ob etwas
   * fehlt, direkt am Körper prüfen (missing).
   */
  function volumeAndError(shape) {
    const props = new oc.GProp_GProps();
    const error = oc.BRepGProp.VolumeProperties(shape, props, 1e-7, false, false);
    return { volume: props.Mass(), error };
  }
  const volumeOf = shape => volumeAndError(shape).volume;
  /**
   * Derselbe Körper vor und nach STEP: gleich gemessen, der Messfehler steckt in beiden Werten.
   * Schwelle: Quadratur-Fehlerschätzungen (a.volumeError + b.volumeError) plus Rundung beim Schreiben/Lesen der STEP-Datei:
   * OpenCascade schreibt Koordinaten über Interface_FloatWriter mit 13 geltenden Ziffern (halber ULP = 5·10⁻¹³ relativ),
   * verschiebt Flächen also um höchstens 5·10⁻¹³ · R_max (R_max = größte Koordinate der Hüllbox), was das Volumen um höchstens
   * 5·10⁻¹³ · R_max · Oberfläche ändert; dazu 2·Number.EPSILON für die Gleitkomma-Rundung des Quotienten b.volume / a.volume.
   * Dazu der Rand der Flächen (rimSlack, beider Körper): beim Lesen berechnet OpenCascade die Randkurven auf den Flächen neu.
   */
  const STEP_COORD_EPS = 5e-13;
  const sameVolume = (a, b) => Math.abs(b.volume / a.volume - 1) <= a.volumeError + b.volumeError + (a.stepRound ?? 0) + (a.rimSlack ?? 0) + (b.rimSlack ?? 0);
  function areaOf(shape) {
    const props = new oc.GProp_GProps();
    oc.BRepGProp.SurfaceProperties(shape, props, 1e-7, false);
    return props.Mass();
  }
  function lengthOf(shape) {
    const props = new oc.GProp_GProps();
    oc.BRepGProp.LinearProperties(shape, props, false, false);
    return props.Mass();
  }
  /**
   * Splitter: schmalste Fläche (mittlere Breite 2 · Fläche / Umfang) und kürzeste Kante [mm] mit Ort (Schwerpunkt, x, h, z). Schmaler als ein
   * üblicher Verrundungsradius heißt: in CAD an dieser Stelle nicht zu verrunden.
   */
  function slivers(shape) {
    const place = f => { const p = new oc.GProp_GProps(); f(p); const c = p.CentreOfMass(); return [c.X(), c.Y(), c.Z()].map(v => v.toFixed(1)).join(", "); };
    const r = { breite: Infinity, breiteOrt: "", kante: Infinity, kanteOrt: "" };
    for (const f of parts(shape, "TopAbs_FACE")) {
      const b = 2 * areaOf(f) / lengthOf(f);
      if (b < r.breite) Object.assign(r, { breite: b, breiteOrt: place(p => oc.BRepGProp.SurfaceProperties(f, p, 1e-7, false)) });
    }
    for (const e of parts(shape, "TopAbs_EDGE")) {
      if (oc.BRep_Tool.Degenerated(oc.TopoDS.Edge(e))) continue;
      const l = lengthOf(e);
      if (l < r.kante) Object.assign(r, { kante: l, kanteOrt: place(p => oc.BRepGProp.LinearProperties(e, p, false, false)) });
    }
    return r;
  }
  /**
   * Wie genau das Volumen durch die Ränder der Flächen festliegt [mm³]: Das Volumenintegral begrenzt jede Fläche mit der Randkurve auf ihr, und die weicht von
   * der Raumkurve der Kante ab. Gemessen je Fläche und Kante (33 Stellen) als größter Abstand δ; der Streifen δ · Länge zählt mit dem Hebel zum Bezugspunkt
   * des Integrals (in der Hüllbox, also höchstens deren Diagonale) / 3. Messung 2027-01-02: Unterschied vor und nach STEP 5e-4 mm³ bei sonst gleichen Flächen.
   */
  function rimSlackOf(shape, diagonal) {
    let strip = 0;
    for (const f of parts(shape, "TopAbs_FACE")) freeing(tmp => {
      const face = tmp(oc.TopoDS.Face(f)), p = tmp(new oc.gp_Pnt()), q = tmp(new oc.gp_Pnt());
      for (const e of parts(face, "TopAbs_EDGE")) {
        const edge = tmp(oc.TopoDS.Edge(e));
        if (oc.BRep_Tool.Degenerated(edge)) continue;
        const c = tmp(new oc.BRepAdaptor_Curve(edge)), on = tmp(new oc.BRepAdaptor_Curve(edge, face)), u0 = c.FirstParameter(), u1 = c.LastParameter();
        let gap = 0, length = 0, last = null;
        for (let i = 0; i <= 32; i++) {
          const u = u0 + (u1 - u0) * i / 32;
          c.D0(u, p); on.D0(u, q);
          gap = Math.max(gap, p.Distance(q));
          const P = [p.X(), p.Y(), p.Z()];
          if (last) length += Math.hypot(P[0] - last[0], P[1] - last[1], P[2] - last[2]);
          last = P;
        }
        strip += gap * length;
      }
    });
    return strip * diagonal / 3;
  }
  function report(shape) {
    const types = {};
    for (const f of parts(shape, "TopAbs_FACE")) {
      const t = new oc.BRepAdaptor_Surface(oc.TopoDS.Face(f), true).GetType().replace("GeomAbs_", "");
      types[t] = (types[t] ?? 0) + 1;
    }
    const { volume, error } = volumeAndError(shape);
    const bb = new oc.Bnd_Box(); oc.BRepBndLib.Add(shape, bb, false);
    const mn = bb.CornerMin(), mx = bb.CornerMax();
    const maxCoord = Math.max(Math.abs(mn.X()), Math.abs(mn.Y()), Math.abs(mn.Z()), Math.abs(mx.X()), Math.abs(mx.Y()), Math.abs(mx.Z()));
    const diagonal = Math.hypot(mx.X() - mn.X(), mx.Y() - mn.Y(), mx.Z() - mn.Z());
    mn.delete(); mx.delete(); bb.delete();
    const stepRound = Math.abs(volume) > 0 ? STEP_COORD_EPS * maxCoord * areaOf(shape) / Math.abs(volume) + 2 * Number.EPSILON : 0;
    return { valid: new oc.BRepCheck_Analyzer(shape, true, false).IsValid(), solids: parts(shape, "TopAbs_SOLID").length, volume, volumeError: error, stepRound, rimSlack: rimSlackOf(shape, diagonal) / Math.abs(volume), faces: types };
  }
  /** STEP (AP214, mm) als Text; Kegelflächen auf dem zweiten Ast sind ein Fehler (stepConeCheck). */
  function stepText(shape, fileName) {
    const w = new oc.STEPControl_Writer();
    w.Transfer(shape, oc.STEPControl_StepModelType.STEPControl_AsIs, true, P);
    w.Write("/brep.step");
    let text = new TextDecoder().decode(oc.FS.readFile("/brep.step"));
    oc.FS.unlink("/brep.step");
    text = text.replace(/FILE_NAME\('[^']*'/, `FILE_NAME('${fileName}'`);
    const bad = stepConeCheck(text);
    if (bad.length) throw new Error(`STEP: Kegelfläche auf dem zweiten Ast (Radius im eigenen System negativ): ${bad.join("; ")}`);
    return text;
  }
  function readStep(text) {
    oc.FS.writeFile("/lesen.step", text);
    const r = new oc.STEPControl_Reader();
    r.ReadFile("/lesen.step");
    r.TransferRoots(P);
    oc.FS.unlink("/lesen.step");
    return r.OneShape();
  }
  /** App-Koordinaten [x, h, z] → CAD [−x, z, h] wie toCad im Export: 90° um X, dann 180° um Z. */
  function toCad(shape) {
    const rot = (axis, ang) => { const t = new oc.gp_Trsf(); t.SetRotation(new oc.gp_Ax1(new oc.gp_Pnt(0, 0, 0), axis), ang); return t; };
    const a = new oc.BRepBuilderAPI_Transform(shape, rot(new oc.gp_Dir(1, 0, 0), Math.PI / 2), true, false).Shape();
    return new oc.BRepBuilderAPI_Transform(a, rot(new oc.gp_Dir(0, 0, 1), Math.PI), true, false).Shape();
  }
  /**
   * Dreiecke des Körpers (BRepMesh, Abstand zur Fläche ≤ lin mm, Winkel ≤ ang), außen gegen den Uhrzeigersinn, in den Koordinaten der Form.
   * Läuft eine Kante des Körpers auf einen Punkt zusammen (Fläche endet in einer Spitze), legt BRepMesh dort Dreiecke mit zwei gleichen
   * Ecken an: ohne Fläche, aber mit doppelten Kanten im Netz – sie gehören nicht zur Form und fallen weg (flat zählt sie).
   * @returns {{ triangles: number[][][], flat: number }}
   */
  function meshTriangles(shape, lin, ang) {
    new oc.BRepMesh_IncrementalMesh(shape, lin, false, ang, false);
    const triangles = [], byFace = [];   // byFace: dieselben Dreiecke je Fläche
    let flat = 0;
    const same = (u, v) => u[0] === v[0] && u[1] === v[1] && u[2] === v[2];
    for (const f of parts(shape, "TopAbs_FACE")) {
      const face = oc.TopoDS.Face(f), loc = new oc.TopLoc_Location();
      const tr = oc.BRep_Tool.Triangulation(face, loc, 0);
      if (!tr || tr.IsNull?.()) throw new Error("Vernetzen: Fläche ohne Netz");
      const T = loc.Transformation(), rev = String(face.Orientation()).includes("REVERSED"), pts = [], own = [];
      byFace.push(own);
      // An einer Ecke der Fläche setzt der Vernetzer manchmal einen zweiten Punkt dicht daneben (5·10⁻⁶ mm, Ende einer Schnittkurve; gemessen 2026-12-29),
      // aber nicht in jeder Fläche, die sie teilt: das Netz hätte dort ein Loch, der Körper nicht. Näher als die Baugenauigkeit ist es die Ecke selbst
      const corners = parts(f, "TopAbs_VERTEX").map(v => { const q = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)); return [q.X(), q.Y(), q.Z()]; });
      for (let i = 1; i <= tr.NbNodes(); i++) {
        const q = tr.Node(i).Transformed(T), p = [q.X(), q.Y(), q.Z()];
        pts[i] = corners.find(c => Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]) <= EPS_FORM) ?? p;
      }
      for (let i = 1; i <= tr.NbTriangles(); i++) {
        const t = tr.Triangle(i), a = pts[t.Value(1)], b = pts[t.Value(2)], c = pts[t.Value(3)];
        if (same(a, b) || same(b, c) || same(c, a)) { flat++; continue; }
        own.push(rev ? [a, c, b] : [a, b, c]);
      }
      for (const t of own) triangles.push(t);
    }
    return { triangles, byFace, flat };
  }
  /** Genauer Abstand eines Punkts zur Oberfläche eines Körpers (auch von innen): p → mm. */
  function distToFaces(shape) {
    const builder = new oc.TopoDS_Builder(), comp = new oc.TopoDS_Compound();
    builder.MakeCompound(comp);
    for (const f of parts(shape, "TopAbs_FACE")) builder.Add(comp, f);
    return p => {
      const op = new oc.BRepExtrema_DistShapeShape(new oc.BRepBuilderAPI_MakeVertex(new oc.gp_Pnt(...p)).Vertex(), comp);
      if (!op.IsDone()) throw new Error("Abstand zur Oberfläche gescheitert");
      const v = op.Value();
      op.delete();
      return v;
    };
  }
  /** Umkehrung von toCad: CAD → App-Koordinaten (Prüfung am zurückgelesenen STEP). */
  function fromCad(shape) {
    const rot = (axis, ang) => { const t = new oc.gp_Trsf(); t.SetRotation(new oc.gp_Ax1(new oc.gp_Pnt(0, 0, 0), axis), ang); return t; };
    const a = new oc.BRepBuilderAPI_Transform(shape, rot(new oc.gp_Dir(0, 0, 1), -Math.PI), true, false).Shape();
    return new oc.BRepBuilderAPI_Transform(a, rot(new oc.gp_Dir(1, 0, 0), -Math.PI / 2), true, false).Shape();
  }

  // ── Formelkurven ──
  /** B-Spline exakt durch die Punkte [x, z] mit der Tangente an jedem Punkt (Hermite). */
  function hermite(points, tangents) {
    const plain = new oc.NCollection_Array1_gp_Pnt(1, points.length);
    points.forEach(([u, z], i) => plain.SetValue(i + 1, pnt(u, z)));
    const ip = new oc.GeomAPI_Interpolate(new oc.NCollection_HArray1_gp_Pnt(plain), false, 1e-9);
    const tv = new oc.NCollection_Array1_gp_Vec(1, points.length), fl = new oc.NCollection_Array1_bool(1, points.length);
    tangents.forEach(([a, b], i) => { tv.SetValue(i + 1, new oc.gp_Vec(a, 0, b)); fl.SetValue(i + 1, true); });
    ip.Load(tv, new oc.NCollection_HArray1_bool(fl), true);
    ip.Perform();
    if (!ip.IsDone()) throw new Error("Interpolation gescheitert");
    return ip.Curve();
  }
  /** Abstand eines Punkts [x, z] zur Kurve: nächster von 2000 Stützpunkten, dann Newton auf (C(v) − Q)·C′(v) = 0 (exakter Fußpunkt). */
  function distTo(curve) {
    const v0 = curve.FirstParameter(), v1 = curve.LastParameter(), NS = 2000;
    const vs = Array.from({ length: NS + 1 }, (_, i) => v0 + (v1 - v0) * i / NS), cs = vs.map(v => { const q = curve.Value(v); return [q.X(), q.Z()]; });
    const p = new oc.gp_Pnt(), d1 = new oc.gp_Vec(), d2 = new oc.gp_Vec();
    return ([x, z]) => {
      let k = 0, best = Infinity;
      for (let i = 0; i <= NS; i++) { const dd = (cs[i][0] - x) ** 2 + (cs[i][1] - z) ** 2; if (dd < best) { best = dd; k = i; } }
      let v = vs[k];
      for (let it = 0; it < 30; it++) {
        curve.D2(v, p, d1, d2);
        const ex = p.X() - x, ez = p.Z() - z, g = ex * d1.X() + ez * d1.Z(), h = d1.X() ** 2 + d1.Z() ** 2 + ex * d2.X() + ez * d2.Z();
        const nv = Math.max(v0, Math.min(v1, v - g / h));
        if (Math.abs(nv - v) < 1e-15 * (v1 - v0)) { v = nv; break; }
        v = nv;
      }
      const q = curve.Value(v);
      return Math.min(Math.hypot(q.X() - x, q.Z() - z), Math.sqrt(best));
    };
  }
  /**
   * B-Spline zu einer Formel-Kurve auf [a, b], so wenige Stützpunkte wie nötig: Hermite-Interpolation durch P(u) mit der Tangente D(u),
   * Start mit 4 Abschnitten; jeder Abschnitt, in dem ein Prüfpunkt (8 je Abschnitt und 4000 gleichmäßig) weiter als eps von der Kurve
   * liegt, wird halbiert, bis keiner mehr darüber liegt. ends: { p0, p1, t0, t1 } ersetzen Endpunkte bzw. Endtangenten.
   * Ergebnis: Kante, größte Abweichung der Prüfpunkte (gemessen, ≤ eps), Zahl der Stützpunkte.
   */
  function fitForm(form, a, b, eps = EPS_FORM, ends = {}) {
    const dirAt = u => { const d = form.D(u), l = Math.hypot(d[0], d[1]); return [d[0] / l, d[1] / l]; };
    const dense = Array.from({ length: 4001 }, (_, j) => a + (b - a) * j / 4000);
    let knots = [...[0, 0.25, 0.5, 0.75, 1].map(f => a + (b - a) * f), ...(ends.knots ?? [])].sort((p, q) => p - q);
    knots = knots.filter((u, k) => k === 0 || u - knots[k - 1] > 1e-9 * (b - a));
    for (let it = 0; it < 30; it++) {
      const n = knots.length - 1;
      const pts = knots.map((u, k) => k === 0 && ends.p0 ? ends.p0 : k === n && ends.p1 ? ends.p1 : form.P(u));
      const tans = knots.map((u, k) => k === 0 && ends.t0 ? ends.t0 : k === n && ends.t1 ? ends.t1 : dirAt(u));
      const curve = hermite(pts, tans), dist = distTo(curve);
      const dev = new Array(n).fill(0);
      for (let k = 0; k < n; k++) for (let j = 1; j <= 8; j++) dev[k] = Math.max(dev[k], dist(form.P(knots[k] + (knots[k + 1] - knots[k]) * j / 9)));
      let k = 0;
      for (const u of dense) { while (k < n - 1 && u > knots[k + 1]) k++; dev[k] = Math.max(dev[k], dist(form.P(u))); }
      if (dev.every(x => x <= eps)) return { edge: new oc.BRepBuilderAPI_MakeEdge(curve).Edge(), maxDev: Math.max(...dev), stuetzpunkte: knots.length };
      const next = [knots[0]];
      for (let i = 0; i < n; i++) { if (dev[i] > eps) next.push((knots[i] + knots[i + 1]) / 2); next.push(knots[i + 1]); }
      knots = next;
    }
    throw new Error(`Formel-Kurve: Genauigkeit ${eps} mm nach 30 Halbierungen nicht erreicht`);
  }

  // ── Versatz aus der Formel ──
  /**
   * Versatz eines Kantenzugs um dist nach rechts der Laufrichtung (Normale (dz, −du)): Punkt + dist·Normale. Gekrümmte Kanten mit Formel
   * (forms[i]) werden aus der Formel versetzt, nicht aus ihrer B-Spline-Näherung; Geraden und Bögen (exakt) über ihre Kante. Geraden
   * bleiben exakt, alles andere wird mit fitForm auf EPS_FORM angenähert. Wo sich der Versatz selbst schneidet, bleibt die Hüllkurve
   * (alle Punkte im Abstand dist) mit einer Ecke am Schnittpunkt. Das geschieht, wo die Konstruktion es vorgibt:
   *  - an Knicken zur Versatzseite (kinks: Indizes i der Übergänge Kante i → i + 1, aus der Konstruktion übergeben),
   *  - wo dist · Krümmung zur Versatzseite > 1 ist (Krümmungsradius kleiner als der Abstand: der Versatz faltet sich zur Schleife).
   * Der Schnittpunkt wird aus dichten Punkten eingegrenzt und mit Newton auf den exakten Versatzkurven bestimmt.
   * Ergebnis: Kanten, die beiden Enden des Versatzes und startOf(e) (Beginn des ersten behaltenen Stücks der Kante e, null wenn verschluckt).
   */
  function offsetSmooth(edges, dist, log, kinks = new Set(), forms = []) {
    const isLine = edges.map(e => new oc.BRepAdaptor_Curve(e).GetType() === "GeomAbs_Line");
    const ev = edges.map((e, i) => {
      if (forms[i]) return { ...forms[i], u0: 0, u1: 1 };
      const ad = new oc.BRepAdaptor_Curve(e), p = new oc.gp_Pnt(), v1 = new oc.gp_Vec(), v2 = new oc.gp_Vec();
      return {
        u0: ad.FirstParameter(), u1: ad.LastParameter(),
        P: u => { const q = ad.Value(u); return [q.X(), q.Z()]; },
        D: u => { ad.D1(u, p, v1); return [v1.X(), v1.Z()]; },
        D2: u => { ad.D2(u, p, v1, v2); return [v2.X(), v2.Z()]; },
      };
    });
    const at = (i, u) => {
      const P0 = ev[i].P(u), d = ev[i].D(u), l = Math.hypot(d[0], d[1]);
      return { p: [P0[0] + dist * d[1] / l, P0[1] - dist * d[0] / l], tan: [d[0] / l, d[1] / l] };
    };
    const folds = (i, u) => {
      const d1 = ev[i].D(u), d2 = ev[i].D2(u), l = Math.hypot(d1[0], d1[1]);
      return dist * -(d1[0] * d2[1] - d1[1] * d2[0]) / l ** 3 > 1;
    };
    // dichter Zug der Versatzpunkte mit Herkunft (Kante, Parameter) und Faltmarke
    const pts = [];
    ev.forEach((e, i) => {
      const n = isLine[i] ? 1 : 20000;
      for (let k = 0; k <= n; k++) { const u = e.u0 + (e.u1 - e.u0) * k / n; pts.push({ e: i, u, p: at(i, u).p, fold: !isLine[i] && folds(i, u) }); }
      if (kinks.has(i)) pts.at(-1).kink = true;
    });
    // Faltbereiche: zusammenhängende Faltpunkte bzw. die Stelle eines Knicks
    const runs = [];
    for (let k = 0; k < pts.length; k++) {
      if (pts[k].kink) runs.push([k, k + 1]);
      else if (pts[k].fold && !pts[k - 1]?.fold) { let m = k; while (pts[m + 1]?.fold) m++; runs.push([k, m]); }
    }
    const segX = (a, b, c, d) => {   // Schnitt der Strecken ab und cd: Anteile [s, t] oder null
      const r = [b[0] - a[0], b[1] - a[1]], q = [d[0] - c[0], d[1] - c[1]], den = r[0] * q[1] - r[1] * q[0];
      if (den === 0) return null;
      const w = [c[0] - a[0], c[1] - a[1]], s = (w[0] * q[1] - w[1] * q[0]) / den, t = (w[0] * r[1] - w[1] * r[0]) / den;
      return s >= 0 && s <= 1 && t >= 0 && t <= 1 ? [s, t] : null;
    };
    // Segment k = pts[k] → pts[k + 1], nur innerhalb einer Kante; Blöcke zu 64 Segmenten mit umschließendem Rechteck
    const BS = 64, segOk = k => pts[k].e === pts[k + 1].e;
    const boxOf = (k0, k1) => {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let k = k0; k <= k1; k++) { const [x, z] = pts[k].p; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      return [x0, z0, x1, z1];
    };
    const overlap = (A, Bx) => A[0] <= Bx[2] && Bx[0] <= A[2] && A[1] <= Bx[3] && Bx[1] <= A[3];
    // Selbstschnitt um einen Faltbereich [a, b]: Schnitt eines Segments vor a mit einem Segment nach b; unter allen der, der der Falte am
    // nächsten liegt ((a − i) + (j − b) kleinst) – er schließt die Schleife. Gesucht in wachsenden Fenstern, Blockpaare nur bei Überlappung.
    const selfX = (a, b) => {
      for (let w = BS; ; w *= 2) {
        const iLo = Math.max(0, a - w), jHi = Math.min(pts.length - 2, b + w);
        let best = null;
        for (let bi = a - 1; bi >= iLo; bi -= BS) {
          const i0 = Math.max(iLo, bi - BS + 1), boxI = boxOf(i0, bi + 1);
          for (let bj = b; bj <= jHi; bj += BS) {
            const j1 = Math.min(jHi, bj + BS - 1);
            if (best && (a - bi) + (bj - b) > best.cost) continue;
            if (!overlap(boxI, boxOf(bj, j1 + 1))) continue;
            for (let i = bi; i >= i0; i--) for (let j = bj; j <= j1; j++) {
              if (!segOk(i) || !segOk(j)) continue;
              const cost = (a - i) + (j - b);
              if (best && cost >= best.cost) continue;
              const x = segX(pts[i].p, pts[i + 1].p, pts[j].p, pts[j + 1].p);
              if (x) best = { i, j, cost, u: pts[i].u + x[0] * (pts[i + 1].u - pts[i].u), v: pts[j].u + x[1] * (pts[j + 1].u - pts[j].u) };
            }
          }
        }
        if (best) return best;
        if (iLo === 0 && jHi === pts.length - 2) return null;
      }
    };
    // Behaltene Stücke: anfangs je Kante eines; jede Ecke schneidet das Stück mit (eA, u) dort ab, verwirft alles dazwischen und lässt das
    // Stück mit (eB, v) dort beginnen – auch wenn beide auf derselben Kante liegen (Falte innerhalb einer Kurve)
    let pieces = ev.map((e, i) => ({ e: i, u0: e.u0, u1: e.u1, p0: null, p1: null }));
    const posOf = (e, u) => pieces.findIndex(q => q.e === e && q.u0 <= u && u <= q.u1);
    for (const [a, b] of runs) {
      const found = selfX(a, b);
      if (!found) throw new Error(`Versatz ${dist}: Selbstschnitt um Punkt ${a} nicht gefunden`);
      // Newton auf den exakten Versatzkurven: at(eA, u) = at(eB, v)
      const eA = pts[found.i].e, eB = pts[found.j].e;
      let { u, v } = found, res = Infinity;
      for (let it = 0; it < 50; it++) {
        const A = at(eA, u).p, Bq = at(eB, v).p, F = [A[0] - Bq[0], A[1] - Bq[1]];
        res = Math.hypot(...F);
        if (res < 1e-12) break;
        const hu = 1e-7 * Math.abs(ev[eA].u1 - ev[eA].u0), hv = 1e-7 * Math.abs(ev[eB].u1 - ev[eB].u0);
        const Au = at(eA, u + hu).p, Bv = at(eB, v + hv).p;
        const J = [[(Au[0] - A[0]) / hu, -(Bv[0] - Bq[0]) / hv], [(Au[1] - A[1]) / hu, -(Bv[1] - Bq[1]) / hv]];
        const det = J[0][0] * J[1][1] - J[0][1] * J[1][0];
        u -= (F[0] * J[1][1] - F[1] * J[0][1]) / det;
        v -= (J[0][0] * F[1] - J[1][0] * F[0]) / det;
      }
      if (!(res < 1e-9)) throw new Error(`Versatz ${dist}: Newton am Selbstschnitt nicht konvergiert (Rest ${res})`);
      const C = at(eA, u).p, ia = posOf(eA, u), ib = posOf(eB, v);
      if (ia < 0 || ib < 0 || ib < ia || (eA === eB && !(u < v))) throw new Error(`Versatz ${dist}: Ecke liegt nicht in behaltenen Stücken (${eA}:${u}, ${eB}:${v})`);
      const head = { ...pieces[ia], u1: u, p1: C }, rest = { ...pieces[ib], u0: v, p0: C };
      pieces = [...pieces.slice(0, ia), head, rest, ...pieces.slice(ib + 1)];
      log.push({ abstand: dist, ecke: C.map(x => Number(x.toFixed(4))), newtonRest: res, kanten: [eA, eB] });
    }
    const out = [];
    for (const q of pieces) {
      const p0 = q.p0 ?? at(q.e, q.u0).p, p1 = q.p1 ?? at(q.e, q.u1).p;
      if (isLine[q.e]) { out.push(segment(p0, p1)); continue; }
      // Versatz als Formel: Lage at(e, u); Richtung = Richtung der Grundkurve (im behaltenen Teil ist 1 − dist·Krümmung > 0)
      const f = fitForm({ P: u => at(q.e, u).p, D: ev[q.e].D }, q.u0, q.u1, EPS_FORM, { p0, p1 });
      log.push({ abstand: dist, maxDevMm: f.maxDev, stuetzpunkte: f.stuetzpunkte });
      out.push(f.edge);
    }
    const first = pieces[0], last = pieces.at(-1);
    const startOf = e => { const q = pieces.find(x => x.e === e); return q ? (q.p0 ?? at(q.e, q.u0).p) : null; };
    // formel: die behaltenen Stücke als Grundkurve (Formel bzw. Gerade/Bogen) mit Bereich – Richtung und Lauflänge ohne den Fehler der Näherung
    const formel = pieces.map(q => ({ u0: q.u0, u1: q.u1, P: ev[q.e].P, D: ev[q.e].D, D2: ev[q.e].D2 }));
    return { edges: out, formel, start: first.p0 ?? at(first.e, first.u0).p, end: last.p1 ?? at(last.e, last.u1).p, startOf };
  }
  /** Erster bzw. letzter Punkt [x, z] eines Kantenzugs. */
  const endsOf = edges => {
    const a = new oc.BRepAdaptor_Curve(edges[0]), b = new oc.BRepAdaptor_Curve(edges.at(-1));
    const p = a.Value(a.FirstParameter()), q = b.Value(b.LastParameter());
    return [[p.X(), p.Z()], [q.X(), q.Z()]];
  };
  /**
   * Streifen zwischen den Versätzen d0 < d1 eines Kantenzugs (rechts der Laufrichtung, d0 = 0: der Zug selbst), an den Enden gerade
   * geschlossen. info.outer: der äußere Versatz (offsetSmooth).
   */
  function offsetStrip(edges, d0, d1, log, kinks, forms = [], info = {}) {
    const [s0, e0] = endsOf(edges);
    const inner = d0 === 0 ? { edges, start: s0, end: e0 } : offsetSmooth(edges, d0, log, kinks, forms);
    const outer = offsetSmooth(edges, d1, log, kinks, forms);
    info.outer = outer;
    return faceOfAny([...inner.edges, segment(inner.end, outer.end), ...outer.edges, segment(outer.start, inner.start)]);
  }

  // ── Mundflansch (jede Bauform mit ebener Mundkante) ──
  /** Mundflansch-Platte z0 … z1 mit dem Umriss aus mf (Rechteck mit Eckradius), ohne Öffnung und Bohrungen. */
  function mouthPlate(mf) {
    const { halfW: A, halfH: H, radius: R, z0, z1 } = mf;
    const q = (x, y) => new oc.gp_Pnt(x, y, z0);
    const arc = (cx, cy, from) => new oc.BRepBuilderAPI_MakeEdge(new oc.GC_MakeArcOfCircle(
      q(cx + R * Math.cos(from), cy + R * Math.sin(from)), q(cx + R * Math.cos(from + Math.PI / 4), cy + R * Math.sin(from + Math.PI / 4)),
      q(cx + R * Math.cos(from + Math.PI / 2), cy + R * Math.sin(from + Math.PI / 2))).Value()).Edge();
    const line = (x1, y1, x2, y2) => new oc.BRepBuilderAPI_MakeEdge(q(x1, y1), q(x2, y2)).Edge();
    const outline = R > 0
      ? [line(A, -(H - R), A, H - R), arc(A - R, H - R, 0), line(A - R, H, -(A - R), H), arc(-(A - R), H - R, Math.PI / 2),
        line(-A, H - R, -A, -(H - R)), arc(-(A - R), -(H - R), Math.PI), line(-(A - R), -H, A - R, -H), arc(A - R, -(H - R), 3 * Math.PI / 2)]
      : [line(A, -H, A, H), line(A, H, -A, H), line(-A, H, -A, -H), line(-A, -H, A, -H)];
    return new oc.BRepPrimAPI_MakePrism(faceOf(outline), new oc.gp_Vec(0, 0, z1 - z0), false, true).Shape();
  }
  /** Bohrungen des Mundflanschs mit 90°-Senkung vorn: Querschnitt in der Ebene durch die Bohrachse, um die Bohrachse gedreht. */
  function mouthHoles(body, mf) {
    const { z0, z1 } = mf;
    for (const [hx, hy] of mf.holes) {
      const r = mf.holeD / 2, rs = mf.sinkD > 0 ? mf.sinkD / 2 : r, ds = mf.sinkD > 0 ? mf.sinkDepth : 0;
      const sec = polygon([[0, z0 - 1], [r, z0 - 1], [r, z1 - ds], [rs, z1], [rs, z1 + 1], [0, z1 + 1]].map(([u, z]) => [hx + u, z]));
      const tr = new oc.gp_Trsf();
      tr.SetTranslation(new oc.gp_Vec(0, hy, 0));    // polygon liegt in y = 0
      body = cut(body, revolve(new oc.BRepBuilderAPI_Transform(sec, tr, true, false).Shape(), hx, hy));
    }
    return body;
  }
  /**
   * Mundflansch des runden Horns: die Wand reicht bis zur Mundebene in die Platte hinein (Durchdringung statt Berührung), aber nicht über
   * ihren Umriss hinaus; Platte vereinen, Öffnung mit air (Luft über den Mund hinaus verlängert) schneiden, Bohrungen. B: „unendlich“.
   */
  function withMouthFlange(body, mf, air, B) {
    const { z0, z1 } = mf, plate = mouthPlate(mf);
    const plateZone = new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(-B, -B, z0), new oc.gp_Pnt(B, B, z1 + 1)).Shape();
    body = cut(body, cut(plateZone, plate));
    body = fuse(body, plate);
    body = cut(body, air);
    return mouthHoles(body, mf);
  }

  return {
    oc, P, pnt, segment, arcEdge, mouthArc, wireOf, faceOf, polygon, faceOfAny, cut, common, fuse, fuseMany, fuseConnected, fillCavities, looseCorner, missing, parts, revolve,
    volumeOf, sameVolume, areaOf, slivers, report, meshTriangles, distToFaces, stepText, readStep, toCad, fromCad, hermite, distTo, fitForm, offsetSmooth, endsOf, offsetStrip,
    mouthPlate, mouthHoles, withMouthFlange,
  };
}
