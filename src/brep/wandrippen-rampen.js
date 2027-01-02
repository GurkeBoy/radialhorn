/**
 * Rampen der Wandrippen auf Deckel und Boden aus den Formeln (senkrecht und gekippt).
 *
 * Regel wie das Netz (wall-ribs.js: taperFactors): Höhe H · rampShape(Form, s, Lr, H) im Abstand s vom freien Ende, Lauflänge entlang des
 * Wegs; beide Rampen einer Rippe anteilig gekürzt, wenn sie zusammen länger als die Rippe sind; nur an freien Enden. Die Oberkante folgt
 * wie die übrige Rippe der Fläche quer zur Rippe (senkrecht: Außenfläche + H · Anteil, lotrecht; gekippt: Bezugsfläche, entlang ihrer Normalen).
 *
 * Am Throat und am Mund beginnt eine Rampe über die ganze Dicke an der Kante (edgeStart), auch wenn die Rippe schräg auf sie läuft oder die Kante ein Bogen ist; bis zum Ende der Rampe geht
 * die Zeile in die Querlinie über. In der Rippenmitte gilt die Regel unverändert.
 *
 * Bau (withDeckRamps): je Rampe ein Streifen im Grundriss um den Weg (±(Dicke/2 + 1 mm)), vom freien Ende bis s = Lr bzw. bis in den
 * Zylinder, Ende quer (gekippt am Stoß entlang der Querrichtung B der Rippe); die übrigen Rippen entstehen ohne die Streifen. Die Rampe
 * selbst: vier an die Formel angepasste Flächen (fitPatches, RAMP_EPS; oben, zwei Seiten, unten), längs geteilt an Beginn und Ende der Rampe
 * und an den Knicklinien der Fläche, vernäht. Abschlüsse senkrecht eben, gekippt Regelflächen entlang der Normalen (genau der Querschnitt).
 * Bis in den Zylinder: Abschluss STRIP hinter dem Ende des Stücks. Stoß zur Oberseite: der letzte Abschnitt läuft stetig auf die Kanten der
 * Stirnfläche des übrigen Stücks, die selbst den Abschluss bildet. Beginnt die Rampe mit der Höhe 0, reicht sie EXT in die Wand über das
 * Ende hinaus (ihre Oberseite kreuzt die Wand dort, statt sie in einer Kante zu berühren); mit einer Stufe (Bogen kürzer als H) endet sie am
 * freien Ende. Ränder des Deckels: nach dem Vereinen auf die Draufsicht beschnitten.
 * Früher ThruSections durch Querschnitte: dessen Flächen durchdrangen sich am Anfang der Rampe selbst (FreeCAD, 2026-12-21).
 *
 * Enden auf der gerundeten Außenkante am runden Throat (ctx.rounds, wandrippen-rundung.js): derselbe Bau, die ersten Abschnitte laufen über
 * den Winkel der Rundung, dahinter der Deckel bis zum Stoß; nicht auf die Draufsicht beschnitten.
 *
 * Nicht abgedeckt (wirft, der Export nimmt das Netz): eine andere Rippe, ein Zylinder oder der Ring über die Kante im Streifen bzw. am Stoß;
 * Rampen, die sich treffen; Knicklinie, die Beginn oder Ende der Rampe kreuzt; Rampe schräg über die Achse vor dem Fokus; Stoß in einer
 * Rundung der Bezugsfläche (gekippt) bzw. auf einem Knick der Außenfläche; through mit Zylindern.
 */
import { bossShapes } from "./zylinder.js";
import { rampShape } from "../plate-body.js";
import { EPS_FORM } from "./formen.js";
import { deckSection, endFoot, SPLIT_MIN } from "./wandrippen-rundung.js";
import { step } from "./fortschritt.js";

/** Die Rampe reicht so weit in die Wand über ein Ende mit Höhe 0 hinaus [mm]. */
const EXT = 0.5;
/** Abweichung der Rampe von der Regel beim Bau höchstens [mm]: die halbe Prüfgrenze (die andere Hälfte bleibt der Prüfung, pruefung.js). */
const RAMP_EPS = EPS_FORM / 2;
/** So genau liegt die vorgegebene Stoßkante auf der Oberseite [mm]: 1/5 der Toleranz, unter der OpenCascade zwei Punkte gleichsetzt (1·10⁻⁷). */
const JOINT_EDGE = 2e-8;
/** Breite des Streifens jenseits der Rippe [mm]; so weit muss jede andere Rippe und jeder Zylinder entfernt bleiben. */
export const STRIP = 1;
/** So weit bleibt der Stoß eines Endes auf der Rundung von anderen Rippen mindestens weg [mm]. */
export const JOINT_GAP = 0.5;
/**
 * Rippe auf der Rundung über einer Grenze der Wand oder einem Knick des Deckels: ihr Rücken ist dort eine glatte Fläche, höchstens so weit neben
 * der Formel [mm]. Er muss dem Sprung der Krümmung darunter nicht folgen – die Unterseite steckt in der Wand, die Seiten stoßen an sie –, und die
 * Grenze läuft schräg über die Rippe: geteilt gäbe es Dreiecke mit Spitzen von Breite 0.
 */
export const ROUGH_EPS = 0.005;
const bisect = (f, lo, hi, n = 60) => { const s = f(lo) < 0; for (let i = 0; i < n; i++) { const m = (lo + hi) / 2; (f(m) < 0) === s ? (lo = m) : (hi = m); } return (lo + hi) / 2; };
const unit = v => { const l = Math.hypot(v[0], v[1]); return [v[0] / l, v[1] / l]; };

/** Gauß-Legendre mit 8 Punkten: [Stelle in −1 … 1, Gewicht]. */
const GL = [[-0.9602898564975363, 0.1012285362903763], [-0.7966664774136267, 0.2223810344533745], [-0.5255324099163290, 0.3137066458778873], [-0.1834346424956498, 0.3626837833783620], [0.1834346424956498, 0.3626837833783620], [0.5255324099163290, 0.3137066458778873], [0.7966664774136267, 0.2223810344533745], [0.9602898564975363, 0.1012285362903763]];

/**
 * Lauflänge entlang des Wegs: a(t) glatt (Gauß-Legendre je Teilstück, n Teilstücke, Rest bis t eigens), t(a) per Newton; jenseits der
 * Enden entlang der Verlängerung (curveOf). Bau und Prüfung nutzen dieselbe. Bis 2026-12-22 eine Tabelle mit 2000 Stützstellen, linear
 * dazwischen: ihre Knicke ließen keine glatte Fläche auf RAMP_EPS zu, und ihr Abstand zur glatten Lauflänge (≈ 10⁻⁵ mm bei s = 20) mal der
 * Steigung der Rampe lag als Stufe am Stoß (gemessen: 8,6·10⁻⁶ mm).
 */
export function arcMap(sp, n = 64) {
  const speed = t => { const D = sp.D(t); return Math.hypot(D[0], D[1]); }, h = (sp.b - sp.a) / n;
  const gauss = (lo, hi) => { let a = 0; for (const [x, wt] of GL) a += wt * (hi - lo) / 2 * speed(lo + (hi - lo) / 2 * (1 + x)); return a; };
  const cum = [0]; for (let k = 0; k < n; k++) cum.push(cum[k] + gauss(sp.a + k * h, sp.a + (k + 1) * h));
  const aOf = t => { const k = Math.max(0, Math.min(n - 1, Math.floor((t - sp.a) / h))); return cum[k] + gauss(sp.a + k * h, t); };
  const L = cum[n];
  const tOf = x => {
    let t = sp.a + (sp.b - sp.a) * x / L;
    for (let i = 0; i < 40; i++) { const e = aOf(t) - x; t -= e / speed(t); if (Math.abs(e) < 1e-12) break; }
    return t;
  };
  return { L, aOf, tOf };
}

/**
 * Linien im Grundriss, an denen die Fläche unter den Deckelrippen knickt oder geteilt ist: Höhenlinien w = Konstante und die Fokuslinie z = zF (dort springt
 * ∂w/∂z). Die Fokuslinie zählt nur, wo die Höhe überhaupt von w abhängt – vor der ersten Höhenlinie ist der Deckel eben.
 * @returns [{ f(x, z) (Nullstelle), live(x, z) }]
 */
export function knickLines(G) {
  const O = G.tilt ? null : G.outer(), wOf = G.tilt ? G.wOf : O.wOf, zT = (O ?? G).zTurn;
  const ws = G.tilt ? G.fillets.flatMap(f => [f.a, f.b]) : O.creases, flat = Math.min(...ws, (O ?? G).bend?.wq ?? Infinity);   // ohne Höhenlinien: überall eben
  return [...ws.map(k => ({ f: (x, z) => wOf(x, z) - k, live: () => true })), { f: (x, z) => z - zT, live: (x, z) => wOf(x, z) > flat }];
}

/**
 * Linien quer über eine verbundene Querrippe, an denen ihr Weg vom Bogen in die Gerade übergeht (ribCurve, th): dort springt ihre Krümmung. Eine Fläche
 * darüber brauchte endlos Stützstellen (gemessen 2027-01-01). Gekippt hängt die Rippe an ihrer Mittellinie, dort bleibt die Anpassung klein.
 * @returns wie knickLines; leer ohne geraden Teil und gekippt
 */
export function turnLines(G, rib) {
  const { th } = rib.form;
  if (!th || G.tilt) return [];
  const c = G.formOf(rib);
  return [-th, th].map(t => { const P = c.P(t), D = unit(c.D(t)); return { f: (x, z) => (x - P[0]) * D[0] + (z - P[1]) * D[1], live: x => x * t > 0 }; });
}

/**
 * Rampen je Deckelrippe (ohne OpenCascade, für Bau und Prüfung).
 * @returns [{ rib, sp, m, factor(a), ends: [{ side, Lr, shape, at(s) → t }] }] – nur Rippen mit einer Rampe
 */
export function deckRamps(d, G) {
  const w = d.wallRibs, H = w.height, out = [];
  for (const rib of w.ribs) {
    const r = w.ramps[rib.kind === "long" ? "long" : "cross"];   // Abzweige wie Querrippen (wall-ribs.js)
    let Ls = rib.free?.[0] ? r.start : 0, Le = rib.free?.[1] ? r.end : 0;
    if (!(Ls > 0 || Le > 0)) continue;
    const sp = G.curveOf(rib, false), m = arcMap(sp);
    if (Ls + Le > m.L) { const k = m.L / (Ls + Le); Ls *= k; Le *= k; }
    const factor = a => Math.max(0, Math.min(rampShape(r.shape, a, Ls, H), rampShape(r.shape, m.L - a, Le, H)));
    const ends = [[0, Ls], [1, Le]].filter(([, l]) => l > 1e-6).map(([side, Lr]) => ({ side, Lr, shape: r.shape, at: s => m.tOf(side ? m.L - s : s) }));
    out.push({ rib, sp, m, factor, Ls, Le, through: r.through, ends });
  }
  return out;
}

/** Abstand eines Fußpunkts [x, z] von der Mundkante des Deckels (Kreis um den Fokus), innen positiv. */
export const mouthEdge = s => ([x, z]) => s.arcR - Math.hypot(x, z - s.zFocus);

/**
 * Beginn einer Rampe an der Throat- oder Mundkante: Lage entlang des Wegs für die Stelle s der Regel bei der Querlage vq. Äußere Längsrippen laufen dort schräg auf die
 * Kante (Standardhorn 10°); quer zur Rippe begonnen stand die Rampe an einer Seite 0,26 mm hoch auf der Kante und kam an der anderen erst 0,34 mm dahinter
 * aus dem Deckel (Befund 2026-12-31). Der Versatz δ(vq) geht bis zum Ende der Rampe linear auf 0.
 * Am Mund ist die Kante ein Bogen: quer begonnen lag die Rampe bei ±2 mm zwar nur 0,004 mm dahinter, eine Ellipse ist dort aber schon 0,1 mm hoch und berührte
 * die Kante in einem einzigen Punkt; die Mundfläche hatte keinen gültigen Rand mehr (2027-01-01).
 * @param foot  (Lage entlang des Wegs, vq) → [x, z] des Fußes
 * @param s0    Stelle, an der die Rampe mit der Höhe 0 beginnt (rampLaw: start)
 * @param sA    Ende der Verlängerung über die Kante hinaus (< s0): bis dorthin geht der Versatz linear auf 0, der Abschluss ist eben und quer zur Rippe
 * @param edge  [x, z] → Abstand von der Kante, innen positiv (Vorgabe: Throat, z = 0; Mund: mouthEdge)
 * @returns null: die Rampe beginnt nicht an der Kante
 */
export function edgeStart(foot, Lr, half, s0, sA, edge = q => q[1]) {
  const inside = (s, vq) => edge(foot(s, vq));
  if (Math.abs(inside(0, 0)) > 1e-6) return null;
  const memo = new Map(), shift = vq => {
    if (vq === 0) return 0;
    const key = vq.toFixed(12);
    if (!memo.has(key)) {
      let lo = -Lr / 2, hi = Lr / 2;
      if (!(inside(lo, vq) < 0 && inside(hi, vq) > 0)) throw new Error("Wandrippen: Rampe zu kurz für ihren Winkel zur Kante (nicht abgedeckt)");
      for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (inside(m, vq) < 0) lo = m; else hi = m; }
      memo.set(key, (lo + hi) / 2);
    }
    return memo.get(key);
  };
  if (Math.max(Math.abs(shift(half)), Math.abs(shift(-half))) < 1e-9) return null;   // läuft gerade auf die Kante
  const rest = 1 - s0 / Lr, ext = s0 - sA;   // Anteil des Versatzes am Beginn, Länge der Verlängerung
  const at = (s, vq) => s >= Lr || s <= sA ? s : s + shift(vq) * (s >= s0 ? 1 - s / Lr : rest * (s - sA) / ext);
  at.inverse = (a, vq) => {   // Stelle der Regel zur Lage a entlang des Wegs
    if (a >= Lr || a <= sA) return a;
    const d = shift(vq), s = (a - d) / (1 - d / Lr), k = d * rest / ext;
    return s >= s0 ? s : (a + k * sA) / (1 + k);
  };
  return at;
}

/**
 * Regel einer Rampe über einem Parameter p: at(p) → { s, g }, start = s am Beginn der Rampe (Höhe 0) (s Abstand vom freien Ende, g = Höhe/H über der Fläche, unter 0 in der
 * Verlängerung über das Ende hinaus), init(n) die Parameter der ersten Querschnitte (n Schritte über die Rampe, die Verlängerung anteilig).
 * Linear: p = s. Ellipse und Bogen: p = Winkel ihrer Ellipse bzw. ihres Kreises (am Ende senkrecht, gleichmäßig im Winkel dicht am Ende).
 */
export function rampLaw(shape, Lr, H) {
  const grid = (lo, hi, n) => Array.from({ length: n + 1 }, (_, i) => lo + (hi - lo) * i / n);
  if (shape === "linear" || !(H > 0)) {
    return { start: 0, at: p => ({ s: p, g: p / Lr }), init: n => [...grid(-EXT, 0, Math.max(2, Math.ceil(n * EXT / Lr))).slice(0, -1), ...grid(0, Lr, n)] };
  }
  // Kreis bzw. Ellipse um (Lr, cH) mit den Halbachsen Lr (entlang) und rH (Höhe): s = Lr (1 − cos φ), g·H = cH + rH sin φ
  const [rH, cH] = shape === "ellipse" ? [H, 0] : [Lr, H - Lr];
  const phi0 = cH >= 0 ? 0 : Math.asin(-cH / rH), top = Math.PI / 2;   // Bogen mit Radius > H: Beginn, wo er die Fläche erreicht
  const P = phi => ({ s: Lr * (1 - Math.cos(phi)), g: phi >= top ? 1 : (cH + rH * Math.sin(phi)) / H }), s0 = P(phi0).s;
  let dphi = 0;   // Beginn mit Höhe 0: über das Ende hinaus gespiegelt (Punktspiegelung am Beginn), bis EXT dahinter
  if (cH <= 0) for (let lo = 0, hi = top - phi0, i = 0; i < 60; i++) { dphi = (lo + hi) / 2; if (P(phi0 + dphi).s - s0 < EXT) lo = dphi; else hi = dphi; }
  return {
    start: s0,   // Bogen mit Radius > H: erreicht die Fläche erst bei s0 > 0
    at: phi => { if (phi >= phi0) return P(phi); const q = P(2 * phi0 - phi); return { s: 2 * s0 - q.s, g: -q.g }; },
    init: n => [...(dphi > 0 ? grid(phi0 - dphi, phi0, Math.max(2, Math.ceil(n * dphi / (top - phi0)))).slice(0, -1) : []), ...grid(phi0, top, n)],
  };
}

/** Oberseite in der Ebene der Bauhöhe ohne Nähte: nur Kanten zwischen zwei Flächen dieser Ebene fallen weg, alle anderen sind gesperrt. */
function oneTop(kit, body, cap) {
  const { oc, parts } = kit;
  const inPlane = f => parts(f, "TopAbs_VERTEX").every(v => Math.abs(oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)).Y() - cap) < 1e-6) && new oc.BRepAdaptor_Surface(oc.TopoDS.Face(f), true).GetType() === "GeomAbs_Plane";
  const seams = shape => { const es = parts(shape, "TopAbs_FACE").filter(inPlane).flatMap(f => parts(f, "TopAbs_EDGE")); return es.filter((e, i) => es.some((o, j) => j !== i && o.IsSame(e))); };
  const inner = seams(body);
  if (!inner.length) return body;
  const u = new oc.ShapeUpgrade_UnifySameDomain(body, false, true, false);
  for (const e of parts(body, "TopAbs_EDGE")) if (!inner.some(o => o.IsSame(e))) u.KeepShape(e);
  u.Build();
  const out = u.Shape(), left = seams(out).length;
  if (left) throw new Error(`Wandrippen: Oberseite an der Bauhöhe mit ${left} Nähten`);
  return out;
}

/**
 * Rippen mit Rampen bauen (senkrecht; gekippt mit ctx.tilt, layer, tool statt top).
 * @param ctx  { top: Schicht außen − EMBED bis + H, plan: vereinter Grundriss, planOuter, upright(face), rimEnds(rib) → [bool, bool] }
 * @returns {{ ribs, log }}
 */
export function withDeckRamps(kit, S, d, G, ctx) {
  const { oc, segment, faceOfAny, cut, common, parts } = kit;
  const w = d.wallRibs, H = w.height, half = w.thickness / 2, wq = half + STRIP, B = 10000;
  const rounds = (ctx.rounds ?? []).map(X => ({ rib: X.rib, sp: X.sp, m: X.m, Ls: 0, Le: 0, ends: [{ side: X.side, Lr: X.joint, shape: "linear", round: X, at: s => X.m.tOf(X.side ? X.m.L - s : s) }] }));
  const roundAt = (rib, side) => rounds.some(X => X.rib === rib && X.ends[0].side === side);
  const all = [...deckRamps(d, G).map(x => ({ ...x, ends: x.ends.filter(E => !roundAt(x.rib, E.side)) })).filter(x => x.ends.length), ...rounds], log = { rampen: [] }, tilt = !!ctx.tilt;
  if (all.some(x => x.through) && w.bosses.length) throw new Error("Wandrippen: Rampe durch Zylinder (nicht abgedeckt)");
  const P3 = ([x, h, z]) => new oc.gp_Pnt(x, h, z);
  const xyzOf = v => { const p = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)); return [p.X(), p.Y(), p.Z()]; };
  const ends = [];
  const shapes = bossShapes(d, G), insideBoss = q => shapes.some(b => b && Math.hypot(q[0] - b.O[0], q[1] - b.O[2]) < b.R);
  for (const R of all) {
    if (R.Ls > 0 && R.Le > 0 && R.Ls + R.Le > R.m.L - 2 * STRIP) throw new Error(`Wandrippen: Rampen von ${R.rib.id} treffen sich (nicht abgedeckt)`);
    for (const E of R.ends) {
      const rim = ctx.rimEnds(R.rib)[E.side], sFar = rim ? -(ctx.rimExt + 2) : -EXT - STRIP;
      const at = s => { const t = E.at(s), p = R.sp.P(t), D = unit(R.sp.D(t)); return { t, p, n: [D[1], -D[0]], D }; };
      // Rampe bis ans andere Ende des Stücks (gekürzt): das Ende liegt ganz in einem Zylinder (Stück endet dort, kein Stoß zur Oberseite);
      // sonst Stoß bei s = Lr, mindestens 2·STRIP vor dem Ende des Stücks
      const full = E.Lr >= R.m.L - 1e-9, sEnd = full ? R.m.L : E.Lr;
      if (full) {
        const f = at(R.m.L), corners = [1, -1].map(sg => [f.p[0] + sg * half * f.n[0], f.p[1] + sg * half * f.n[1]]);
        if (R.rib.free?.[1 - E.side] || !corners.every(insideBoss)) throw new Error(`Wandrippen: Rampe von ${R.rib.id} bis ans Ende, das nicht in einem Zylinder liegt (nicht abgedeckt)`);
      } else if (R.m.L - E.Lr < 2 * STRIP) throw new Error(`Wandrippen: Rampe von ${R.rib.id} endet knapp vor dem Ende des Stücks (nicht abgedeckt)`);
      // andere Rippenstücke nahe dem Streifen: ihr Grundriss bleibt (wird nach dem Ausschneiden wieder eingesetzt); am Stoß darf keines liegen
      const path = []; for (let s = sFar; s <= sEnd + STRIP; s += 0.5) path.push({ s, p: at(s).p });
      const others = new Set();
      for (const o of w.ribs) {
        if (o === R.rib) continue;
        const so = G.curveOf(o);
        for (let i = 0; i <= 600; i++) {
          const q = so.P(so.a + (so.b - so.a) * i / 600);
          for (const { s, p } of path) {
            if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= wq + half + 0.5) continue;
            // Enden auf der Rundung suchen ihren Stoß selbst (wandrippen-rundung.js: jointOf), Maß dort: Abstand der Stirn
            if (!full && !E.round && Math.abs(s - E.Lr) <= STRIP + half + 0.5) throw new Error(`Wandrippen: ${o.id} am Stoß der Rampe von ${R.rib.id} (nicht abgedeckt)`);
            others.add(o);
          }
        }
      }
      // Streifen: Seiten ±wq als Streckenzug, Enden gerade quer (beim Stoß genau die Ebene des letzten Querschnitts; bis ans Ende: in den Zylinder)
      const ss = [], sTo = full ? R.m.L + STRIP : E.Lr; for (let s = sFar; s < sTo; s += 1) ss.push(s); ss.push(sTo);
      // gekippt am Stoß: Ende entlang der Querrichtung B der Rippe (im Grundriss, dort nicht quer zum Weg) – die Stirnfläche des übrigen Stücks,
      // entlang der Normalen über dieser Geraden, ist dann genau der Querschnitt der Rampe bei s = Lr
      const endDir = (() => { const f = at(sTo); if (!tilt || full) return f.n; const B = G.frame(R.sp, f.t).B, k = B[0] * f.n[0] + B[2] * f.n[1]; return [B[0] / k, B[2] / k]; })();
      const skew = (() => { const f = at(sTo); return endDir[0] * f.D[0] + endDir[1] * f.D[1]; })();   // Versatz der Ecke längs je mm Querlage
      const side = sg => ss.filter(s => s === sTo || s < sTo + Math.min(0, sg * wq * skew) - 0.5).map(s => { const f = at(s), q = s === sTo ? endDir : f.n; return [f.p[0] + sg * wq * q[0], f.p[1] + sg * wq * q[1]]; });
      const pts = [...side(1), ...side(-1).reverse()];
      if (tilt && !full) {   // Stirn des übrigen Stücks: eben, aufgespannt von B und N der Rippenmitte
        const f = G.frame(R.sp, E.at(sTo)), rule = q => ({ E: f.P.map((v, k) => v + q * f.B[k]), N: f.N });
        ctx.capFace(rule(wq), rule(-wq));
      }
      const law = rampLaw(E.shape, E.Lr, H);
      ends.push({ R, E, rim, round: E.round ?? null, at, law, full, others: [...new Set([...others].map(ctx.footOf))], strip: faceOfAny(pts.map((p, i) => segment(p, pts[(i + 1) % pts.length]))),
      });
    }
  }
  const time = { streifen: 0, flaecheStrahlen: 0, loft: 0, loftFlaeche: 0, vereinen: 0, kontrolle: 0 }, clock = (k, f) => { const t0 = Date.now(); const r = f(); time[k] += (Date.now() - t0) / 1000; return r; };
  let plan = ctx.plan;
  step(`Rampen: ${ends.length} Streifen ausschneiden`);
  const ribs0 = clock("streifen", () => {
    for (const X of ends) {
      plan = cut(plan, X.strip);
      // senkrecht ist der Grundriss auf die Draufsicht beschnitten, gekippt nicht (dort beschneidet die Schicht); gekippt ohne Verketten der
      // Kanten (das Werkzeug ordnet jeder Kante ihre Formel zu: eine verkettete Kante aus Seite und Verlängerung über den Rand hat keine)
      if (X.others.length) { const o = common(X.others.reduce((a, b) => kit.fuse(a, b)), X.strip); plan = tilt ? ctx.unify(kit.fuse(plan, o), false) : ctx.unify(kit.fuse(plan, common(o, ctx.planOuter))); }
    }
    return tilt ? common(ctx.layer, ctx.tool(plan)) : cutAtJoints(ctx.top, ctx.upright(plan));
  });

  /**
   * Senkrecht: Körper über dem Grundriss (tool), unter der Oberseite top. Die Oberkante der Stirnflächen ist vorgegeben: OpenCascade nähert Schnittkurven
   * nur an (gemessen 2026-12-30: 1,7 bis 4,2·10⁻⁵ mm neben der Fläche, sieben von acht Lagen z 98 bis 120 fielen auf das Netz zurück), eine Kante,
   * die schon auf beiden Flächen liegt, übernimmt es.
   */
  function cutAtJoints(top, tool) {
    const edges = jointEdges(top);
    if (!edges.length) return common(top, tool);
    const args = new oc.NCollection_List_TopoDS_Shape(), tools = new oc.NCollection_List_TopoDS_Shape(), op = new oc.BRepAlgoAPI_Splitter();
    args.Append(tool); for (const e of [...edges, top]) tools.Append(e);
    op.SetArguments(args); op.SetTools(tools); op.Build(new oc.Message_ProgressRange());
    if (!op.IsDone()) throw new Error("Wandrippen: Schnitt an den Stoßkanten der Rampen gescheitert");
    // was außerhalb von top liegt, reicht bis ans Ende des Werkzeugs (±B)
    const inside = parts(op.Shape(), "TopAbs_SOLID").filter(s => parts(s, "TopAbs_VERTEX").every(v => Math.abs(xyzOf(v)[1]) < B / 2));
    op.delete();
    if (!inside.length) throw new Error("Wandrippen: Schnitt an den Stoßkanten der Rampen ohne Ergebnis");
    return kit.fuseMany(inside[0], inside.slice(1));
  }

  /** Oberkanten der Stirnflächen (senkrecht): Außenfläche + H über der Querlinie am Stoß, in der Schnittebene lotrecht auf die angepasste Fläche geschoben. */
  function jointEdges(top) {
    const O = G.outer(), out = [], corners = parts(plan, "TopAbs_VERTEX").map(xyzOf);
    // je Fläche ein Lotfußrechner für alle Punkte: jeder neue baut sein Suchgitter neu auf, 2 bis 3 GB für zwei Kanten (gemessen 2026-12-30)
    const feet = parts(top, "TopAbs_FACE").map(f => {
      const face = oc.TopoDS.Face(f), range = new oc.BRepAdaptor_Surface(face), pr = new oc.GeomAPI_ProjectPointOnSurf();
      pr.Init(oc.BRep_Tool.Surface(face), range.FirstUParameter(), range.LastUParameter(), range.FirstVParameter(), range.LastVParameter(), oc.Extrema_ExtAlgo.Extrema_ExtAlgo_Grad);
      range.delete();
      return pr;
    });
    // Abstand zur Fläche und lotrechter Weg dorthin (Tangentialebene)
    const toSurface = (pr, q) => {
      const p = P3(q); pr.Perform(p);
      const n = pr.NbPoints() ? pr.NearestPoint() : null;
      const v = n && [n.X() - q[0], n.Y() - q[1], n.Z() - q[2]], d = v ? Math.hypot(...v) : Infinity;
      n?.delete(); p.delete();
      return { d, dy: v && d > 0 ? d * d / v[1] : 0 };
    };
    for (const X of ends.filter(X => !X.full)) {
      // von Ecke zu Ecke des Grundrisses: seine Seiten sind angepasst, die Kante soll genau auf den senkrechten Kanten des Werkzeugs enden. Ragte sie
      // darüber hinaus, scheiterte der Schnitt an einem von vier gleichen Enden (Ring, 2026-12-30)
      const f = X.at(X.E.Lr), [A, Z] = [1, -1].map(sg => corners.find(q => Math.hypot(q[0] - f.p[0] - sg * half * f.n[0], q[2] - f.p[1] - sg * half * f.n[1]) < 10 * EPS_FORM));
      if (!A || !Z) continue;
      const form = v => { const x = A[0] + (Z[0] - A[0]) * v, z = A[2] + (Z[2] - A[2]) * v; return [x, O.h(x, z) + H, z]; };
      // eine Fläche über die ganze Dicke; läuft eine Grenze zwischen Flächen hindurch, bleibt es beim gewöhnlichen Schnitt (jointOf: split)
      const pr = feet.find(s => [0, 0.25, 0.5, 0.75, 1].every(v => toSurface(s, form(v)).d < EPS_FORM));
      if (!pr) continue;
      const at = v => { const q = form(v); for (let i = 0; i < 8; i++) { const { d, dy } = toSurface(pr, q); if (d < 1e-10) break; q[1] += dy; } return q; };
      out.push(edgeThrough(at, X.R.rib.id));
    }
    feet.forEach(pr => pr.delete());
    return out;
  }

  /** Kante durch die Punkte point(v), v = 0 … 1, dazwischen auf JOINT_EDGE genau. */
  function edgeThrough(point, id) {
    const memo = new Map(), at = v => { if (!memo.has(v)) memo.set(v, point(v)); return memo.get(v); };
    let vs = Array.from({ length: 9 }, (_, i) => i / 8);
    for (let it = 0; it < 10; it++) {
      const c = S.interpAt(vs.map(at), vs), off = vs.slice(1).map((v, i) => { const m = (v + vs[i]) / 2, p = c.Value(m), q = at(m), d = Math.hypot(p.X() - q[0], p.Y() - q[1], p.Z() - q[2]); p.delete(); return d; });
      if (Math.max(...off) <= JOINT_EDGE) return new oc.BRepBuilderAPI_MakeEdge(c).Edge();
      c.delete();
      vs = vs.flatMap((v, i) => i && off[i - 1] > JOINT_EDGE ? [(vs[i - 1] + v) / 2, v] : [v]);
    }
    throw new Error(`Wandrippen: Rampe von ${id}: Stoßkante nicht auf ${JOINT_EDGE} mm getroffen`);
  }

  // Bauhöhe von Rippen mit Enden auf der Rundung (wandrippen-rundung.js, capSections): das Netz samt den übrigen Rampen wird vor diesen
  // Enden geschnitten, sie selbst haben die Ebene in ihrer Oberseite
  const cap = rounds.length && rounds.every(X => X.ends[0].round.capped) ? w.cap : null;   // sonst schneidet wandrippen.js
  /** Punkt der Oberseite: Querlage vq im Rahmen f, λ über der Bezugsfläche, höchstens bis zur Ebene der Bauhöhe (diese entlang N). */
  const topPoint = (f, vq, lam, limit = cap) => {
    const t = G.onLine(f, vq, lam);
    if (limit === null || t.p[1] <= limit || f.N[1] < 1e-9) return t.p;
    return t.p.map((v, k) => v + (limit - t.p[1]) / f.N[1] * f.N[k]);
  };

  // ── Stirnfläche des übrigen Stücks bei s = Lr, vier Kanten (unten, zwei Seiten, oben): senkrecht eben in der Querebene, gekippt die
  // Ebene aus Querrichtung B und Normale N der Rippenmitte. Koordinaten eines Punkts: längs (Abstand von dieser Ebene), quer (Querlage),
  // lam (Höhe über dem Fuß). Erkannt an ihren Ecken: gekippt ist sie angepasst (≤ EPS_FORM), 10·EPS_FORM trennt sie von
  // jeder anderen Fläche (deren Ecken liegen mindestens 1 mm entfernt) ──
  const endsOfEdge = e => parts(e, "TopAbs_VERTEX").map(xyzOf);
  const findFaces = (net, list) => {
    const faces = parts(net, "TopAbs_FACE").map(f => oc.TopoDS.Face(f));
    for (const X of list.filter(X => !X.full)) {
      const f = X.at(X.E.Lr), B = tilt ? G.frame(X.R.sp, f.t).B : [f.n[0], 0, f.n[1]], bb = B[0] * B[0] + B[2] * B[2], bl = Math.sqrt(bb);
      const T = tilt ? (F => { const n = F.N, b = F.B; return { P: F.P, N: n, L: [b[1] * n[2] - b[2] * n[1], b[2] * n[0] - b[0] * n[2], b[0] * n[1] - b[1] * n[0]] }; })(G.frame(X.R.sp, f.t)) : null, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const coord = q => { if (tilt) { const v = q.map((c, k) => c - T.P[k]); return { q, quer: dot(v, B), laengs: dot(v, T.L), lam: dot(v, T.N) }; } const dx = q[0] - f.p[0], dz = q[2] - f.p[1]; return { q, quer: (dx * B[0] + dz * B[2]) / bb, laengs: (dx * B[2] - dz * B[0]) / bl, lam: q[1] }; };
      const near = q => Math.hypot(q[0] - f.p[0], q[2] - f.p[1]) <= half + Math.max(H, tilt ? -G.LAM_LO : 0) + 1;   // Lot höchstens so weit seitlich
      const on = q => near(q) && (c => Math.abs(c.laengs) < (tilt ? 10 * EPS_FORM : 1e-6) && Math.abs(c.quer) < half + 1e-3)(coord(q));
      const hit = faces.filter(F => parts(F, "TopAbs_VERTEX").map(xyzOf).every(on));
      if (hit.length !== 1) throw new Error(`Wandrippen: Stirnfläche der Rampe von ${X.R.rib.id}: ${hit.length} Flächen`);
      const edges = parts(hit[0], "TopAbs_EDGE").map(e => oc.TopoDS.Edge(e));
      // Seiten: beide Ecken auf derselben Querlage; die anderen Kanten laufen über die Dicke, die unteren sind der Boden. An einem Stoß auf der
      // Rundung dürfen Knicklinien hindurchlaufen (jointOf: split): Ober- und Unterkante dort geteilt, Stücke ab SPLIT_MIN
      const info = edges.map(e => { const v = endsOfEdge(e).map(coord); return { e, v, side: Math.abs(v[0].quer - v[1].quer) < 0.1 ? Math.sign(v[0].quer) : 0, lam: (v[0].lam + v[1].lam) / 2 }; });
      const sideP = info.find(i => i.side > 0), sideM = info.find(i => i.side < 0), rest = info.filter(i => !i.side).sort((a, b) => a.lam - b.lam), n = rest.length / 2;
      if (!(n === 1 || X.round && n > 1 && Number.isInteger(n)) || info.length !== rest.length + 2) throw new Error(`Wandrippen: Stirnfläche der Rampe von ${X.R.rib.id}: ${edges.length} Kanten (Knick der Außenfläche, nicht abgedeckt)`);
      // Stücke von der Seite + zur Seite −, je mit ihren Enden und deren Querlage
      const row = list => list.map(({ e, v }) => { const [a, b] = v[0].quer > v[1].quer ? v : [v[1], v[0]]; return { e, a, b }; }).sort((x, y) => y.a.quer - x.a.quer), low = row(rest.slice(0, n)), top = row(rest.slice(n));
      if (!sideP || !sideM) throw new Error(`Wandrippen: Stirnfläche der Rampe von ${X.R.rib.id} nicht erkannt`);
      const hi = i => (i.v[0].lam > i.v[1].lam ? i.v[0] : i.v[1]).q, lo = i => (i.v[0].lam > i.v[1].lam ? i.v[1] : i.v[0]).q;
      X.face = { face: hit[0], fP: lo(sideP), fM: lo(sideM), tP: hi(sideP), tM: hi(sideM), top, bottom: low, sideP: sideP.e, sideM: sideM.e };
    }
  };

  // ── Rampe aus angepassten Flächen (oben, Seite −, unten, Seite +) der Formel, vernäht. ThruSections (bis 2026-12-21) baute Flächen, die
  // sich am Anfang der Rampe selbst durchdrangen (FreeCAD: BOPAlgo SelfIntersect an Boden × Seite, gekippt wie senkrecht; die ungleich
  // dichten Querschnitte schwangen über). Oberseite: gekippt entlang der Normalen der Bezugsfläche um λ gehoben, senkrecht lotrecht über
  // der Außenfläche (beides Formeln, keine Strahlen). Abschnitte längs: Verlängerung über das freie Ende (Oberseite linear in die Wand),
  // Rampe im Parameter ihrer Kurve, dann bis in den Zylinder (STRIP hinter dem Stückende, volle Höhe) bzw. bis kurz vor den Stoß. ──
  const O = tilt ? null : G.outer();
  const zTurn = (O ?? G).zTurn;
  const up = (x, z, lam) => [x, O.h(x, z) + lam, z];
  function formRamp(X) {
    const sp = X.R.sp, round = X.round;
    // Fuß quer bei vq: gekippt in der Tangentialebene (wie die Seiten, wandrippen.js: sideOf), senkrecht im Grundriss (Normale wie X.at)
    const footAt = (s, vq) => {
      const t = X.E.at(s);
      if (tilt) { const q = G.onLine(G.frame(sp, t), vq, 0); return [q.x, q.z]; }
      const p = sp.P(t), D = unit(sp.D(t)); return [p[0] + vq * D[1], p[1] - vq * D[0]];
    };
    const law = X.law, Lr = X.E.Lr, full = X.full;
    const sRim = tilt ? -(half + 1) : -(ctx.rimExt + 2);   // Ende der Verlängerung über den Rand des Deckels
    const start = !round && X.rim && X.R.rib.kind === "long" ? edgeStart(footAt, Lr, half, law.start, sRim, X.E.side ? mouthEdge(d.s) : undefined) : null;
    const along0 = start ?? (s => s), tAt = (sv, vq) => X.E.at(along0(sv, vq)), foot = (sv, vq) => footAt(along0(sv, vq), vq);
    let sA = X.rim ? sRim : -EXT;
    const lamA = tilt ? G.LAM_LO / 2 : -G.EMBED / 2;
    const pOf = sv => X.E.shape === "linear" || !(H > 0) ? sv : Math.acos(Math.max(-1, Math.min(1, 1 - sv / Lr)));
    // Beginn mit einer Stufe (Bogen mit Radius < H: Höhe H − Lr am freien Ende): ohne Verlängerung, die Stirn bei s = 0 ist der Deckel (eben
    // bzw. gekippt die Regelfläche entlang der Normalen, wie das freie Ende ohne Rampe); am Rand in derselben Höhe über den Rand hinaus
    // (dort beschnitten)
    const s0 = law.start, g0 = law.at(pOf(s0)).g, stepStart = g0 > 1e-12;
    if (stepStart && !X.rim) sA = s0;
    const capped = cap === null ? null : round?.capped ?? null, lean = capped ? (capped.seam ? capped : null) : round?.lean ?? null;
    const secs = lean?.secs ?? capped?.secs ?? round?.secs, seam = lean?.seam ?? round?.s1;   // Naht zur Rundung: am Deckelrand (Winkel v = 1), an der Bauhöhe (capSections) oder am Ende der Rampe (rampSeam)
    if (round) sA = Math.min(...[-half, 0, half].map(seam));   // davor die Abschnitte über v
    const sEnd = full ? X.R.m.L + STRIP : Lr;
    const from = vq => round ? seam(vq) : sA;
    // vor dem Beginn s0 der Rampe (Bogen mit Radius > H: s0 > 0) linear von 0 in die Wand bis lamA bei sA; mit Stufe am Rand: gleiche Höhe
    const wA = sv => (s0 - sv) / (s0 - sA);
    const lamOf = (sv, vq) => round ? (lean || sv >= round.s1(vq) + round.rest ? H : round.lam(sv - round.s1(vq))) : sv < s0 ? (stepStart ? H * g0 : lamA * wA(sv)) : sv <= Lr ? H * law.at(pOf(sv)).g : H;
    // Höhenregel w(x, z): vor dem Fokus knickt sie bei x = 0 (längs der Achse) – eine Rampe darüber ist nicht abgedeckt; die Fokuslinie
    // z = zF (dort springt ∂w/∂z von 1 auf 0) ist eine Knicklinie wie die übrigen
    // – außer die Rippe liegt dort selbst auf der Achse: dann knickt die Fläche genau in ihrer Mitte (Grat längs), Ober- und Unterseite werden
    // dort geteilt (hinter dem Fokus ist die Regel an x = 0 glatt, die Teilung dort ohne Wirkung)
    const sides = new Set();
    let onAxis = true;
    for (let i = 0; i <= 200; i++) {
      const sv = sA + (sEnd - sA) * i / 200;
      for (const vq of [half, -half]) { const [x, z] = foot(sv, vq); if (z < zTurn) sides.add(x >= 0); }
      const [x0, z0] = foot(sv, 0); if (z0 < zTurn && Math.abs(x0) > 1e-9) onAxis = false;
    }
    const ridge = sides.size > 1;
    if (ridge && !onAxis) throw new Error(`Wandrippen: Rampe von ${X.R.rib.id} schräg über die Achse vor dem Fokus (nicht abgedeckt)`);
    // Knicklinien: wo der Fuß quer bei vq eine Knicklinie der Fläche kreuzt (gekippt: Enden einer Rundung der Bezugsfläche, senkrecht:
    // Kehl- und Begrenzungslinie der Außenfläche; beide: die Fokuslinie), knickt die Oberseite; jede Fläche wird dort geteilt – die Grenze
    // s = c(vq) hängt von der Querlage ab (die Linie läuft schräg über die Rippe). Gesucht als Nullstellen von w − w_Knick und z − zF.
    const lines = knickLines(G), splits = [...lines, ...turnLines(G, X.R.rib)];
    const crossMemo = new Map();
    // gekippt knickt die Richtung der Rippe, wo ihre Mitte die Linie kreuzt: dort über die ganze Dicke geteilt (die Oberseite selbst ist glatt)
    // – mit schrägem Beginn liegt diese Stelle des Wegs je Querlage bei einer anderen Stelle der Regel
    const crossings = vq0 => tilt && start ? crossed(0).map(a => start.inverse(a, vq0)) : crossed(vq0);
    const crossed = vq0 => {
      const vq = tilt ? 0 : vq0;
      const key = vq.toFixed(12);
      if (round?.roughDeck) return [];   // schräg abgeschnittene Ecke: nicht geteilt (ROUGH_EPS)
      if (crossMemo.has(key)) return crossMemo.get(key);
      const N = 400, out = [], val = (sv, f) => { const [x, z] = foot(sv, vq); return f(x, z); };
      for (const { f, live } of splits) {
        const sF = from(vq);
        let prev = val(sF, f);
        for (let i = 1; i <= N; i++) {
          const s1 = sF + (sEnd - sF) * i / N, cur = val(s1, f), s0 = sF + (sEnd - sF) * (i - 1) / N;
          if (prev * cur < 0) {
            let lo = s0, hi = s1, flo = prev;
            for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2, fm = val(m, f); if (fm * flo > 0) { lo = m; flo = fm; } else hi = m; }
            if (live(...foot((lo + hi) / 2, vq))) out.push((lo + hi) / 2);
          }
          prev = cur;
        }
      }
      crossMemo.set(key, out);
      return out;
    };
    // Grenzen längs: fest s0 (Beginn der Rampe) und Lr (Ende der Rampe, nur bis in den Zylinder), dazu die Knicklinien; je Querlage dieselbe
    // Zahl in derselben Ordnung
    // null: auf der Rundung je Querlage – Ende der Rampe dahinter (nicht, wenn es über der Bauhöhe liegt), Kreuzung mit ihr
    const onRound = round ? [...(round.rest > 0.05 && !capped?.flat && !lean ? [vq => round.s1(vq) + round.rest] : []), ...(capped?.deck ? [capped.deck] : [])] : [];
    const fixed = round ? onRound.map(() => null) : [...(sA < s0 ? [s0] : []), ...(full ? [Lr] : [])];
    const fixedAt = vq => round ? onRound.map(f => f(vq)) : fixed;
    const knotsAt = vq => [from(vq), ...[...fixedAt(vq), ...crossings(vq)].sort((a, b) => a - b), sEnd];
    const kE = knotsAt(-half), kM = knotsAt(0), kP = knotsAt(half);
    if (kE.length !== kP.length || kE.length !== kM.length) throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Knicklinie läuft nicht ganz über die Rippe (nicht abgedeckt)`);
    const fixedIdx = fixedAt(0).map(f => kM.indexOf(f));
    for (const [ks, q] of [[kE, -half], [kP, half]]) if (fixedAt(q).some((f, j) => ks.indexOf(f) !== fixedIdx[j]) || ks.some((v, i) => i && v - ks[i - 1] < 0.05))
      throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Knicklinie kreuzt Beginn oder Ende der Rampe bzw. eine andere (nicht abgedeckt)`);
    const nR = round ? secs.length : 0, nSec = kM.length - 1 + nR;   // die ersten nR Abschnitte: über den Winkel der Rundung
    log.rampenKnicke = (log.rampenKnicke ?? 0) + kM.length - 2 - fixed.length;
    const memoized = f => { const memo = new Map(); return (m, end, vq) => { const key = `${m}|${end}|${vq.toFixed(12)}`; if (!memo.has(key)) memo.set(key, f(m, end, vq)); return memo.get(key); }; };
    // Abschnitt m: s von Grenze m bis m + 1 der Querlage; in der Rampe linear im Parameter der Kurve, sonst in s
    const sLin = (m, w, vq) => {
      const ks = knotsAt(vq), lo = ks[m - nR], hi = ks[m - nR + 1];
      if (!round && lo >= s0 && hi <= Lr && X.E.shape !== "linear" && H > 0) { const pl = pOf(lo), ph = pOf(hi), pv = pl + (ph - pl) * w; return law.at(pv).s; }
      return lo + (hi - lo) * w;
    };
    // Schräger Beginn (edgeStart): blieben die Zeilen über die ganze Rampe schräg, liefen sie schräg über die Linien, an denen nur die Krümmung springt
    // (Übergänge im Weg der Rippe, Grenzen der Verrundung); das Gitter verfeinerte dort längs und quer zugleich (Ellipse über 200 mm: über 40 statt 1 min,
    // 2027-01-01). Die Zeilen gehen deshalb von jeder Grenze des Abschnitts bis zur nächsten solchen Linie in die Querlinie über; die Form ändert das nicht.
    const leaps = !start ? [] : [...(O?.turns ?? []).map(k => (x, z) => O.wOf(x, z) - k), ...["zA", "zJ"].map(k => X.R.rib.form[k]).filter(Number.isFinite).map(k => (x, z, t) => t - k)]
      .map(f => a => f(...footAt(a, 0), X.E.at(a))).filter(f => f(s0) * f(Lr) < 0).map(f => bisect(f, s0, Lr));
    const shiftAt = memoized((m, end, vq) => start(sLin(m, end, vq), vq) - sLin(m, end, 0));
    const fades = Array.from({ length: nSec }, (_, m) => {
      if (!start || sLin(m, 0, 0) < s0 - 1e-9) return null;
      const a = sLin(m, 0, 0), b = sLin(m, 1, 0), most = end => 4 * Math.max(...[-half, half].map(vq => Math.abs(shiftAt(m, end, vq))));   // so lang mindestens, sonst überholen sich die Zeilen
      return { a, b, lo: Math.min(b - a, ...leaps.map(c => c - a).filter(l => l > most(0))), hi: Math.min(b - a, ...leaps.map(c => b - c).filter(l => l > most(1))) };
    });
    const fade = u => u < 1 ? (1 - u) ** 3 : 0;
    const sOf = (m, w, vq) => {
      const X1 = fades[m];
      if (!X1 || vq === 0 || w === 0 || w === 1) return sLin(m, w, vq);
      const a = sLin(m, w, 0);
      return start.inverse(a + shiftAt(m, 0, vq) * fade((a - X1.a) / X1.lo) + shiftAt(m, 1, vq) * fade((X1.b - a) / X1.hi), vq);
    };
    const lerp = (a, b, v) => a.map((c, k) => c + (b[k] - c) * v);
    // Stoß zur Oberseite: die Rampe endet auf den Kanten der Stirnfläche des übrigen Stücks. Dessen Oberseite ist selbst angepasst (≤ EPS_FORM),
    // ihre Kante liegt so weit neben der Formel; der letzte Abschnitt nimmt diesen Abstand stetig auf (0 an seinem Beginn, ganz am Stoß),
    // ebenso die Unterseite in der Wand; gekippt steigt sie dabei je Querschnitt entlang der eigenen Normalen auf die Unterseite der Schicht
    // (entlang der Normalen am Stoß verdrehte es die Seiten: 7·10⁻⁵ mm, gemessen 2026-12-22). Kein Übergangsstreifen: seine Breite folgte aus der Krümmung (0,004 mm bei einem Bogen von 5 mm,
    // gemessen 2026-12-22) – Flächen schmaler als die Toleranz üblicher CAD-Programme
    const F = X.face;
    // Punkt einer Querkante bei der Querlage vq: Anteil entlang ihrer Sehne von a nach b (die Kante läuft darüber monoton)
    const alongChord = (e, A, B, a, b) => {
      const c = new oc.BRepAdaptor_Curve(e), f0 = c.FirstParameter(), f1 = c.LastParameter(), ch = B.map((v, k) => v - A[k]), l2 = ch.reduce((a, v) => a + v * v, 0);
      const P = t => { const p = c.Value(t); return [p.X(), p.Y(), p.Z()]; }, part = p => p.reduce((a, v, k) => a + (v - A[k]) * ch[k], 0) / l2;
      const up1 = part(P(f1)) > part(P(f0));
      return vq => {
        const want = (a - vq) / (a - b);
        if (want <= 0) return A;
        if (want >= 1) return B;
        let lo2 = f0, hi2 = f1;
        for (let i = 0; i < 60; i++) { const t = (lo2 + hi2) / 2; if ((part(P(t)) < want) === up1) lo2 = t; else hi2 = t; }
        return P((lo2 + hi2) / 2);
      };
    };
    // die Kante bzw. an Knicklinien ihre Stücke, geteilt bei cuts
    const chords = (row, A, B) => { const parts = row.map((p, i) => { const a = i ? p.a.quer : half, b = i < row.length - 1 ? p.b.quer : -half; return { b, at: alongChord(p.e, i ? p.a.q : A, i < row.length - 1 ? p.b.q : B, a, b) }; }), f = vq => (parts.find(p => vq >= p.b) ?? parts.at(-1)).at(vq); f.cuts = parts.slice(0, -1).map(p => p.b); return f; };
    const topEdge = full ? null : chords(F.top, F.tP, F.tM), lowEdge = full ? null : chords(F.bottom, F.fP, F.fM);
    const gapMemo = new Map();
    const gap = (name, edge, form, vq) => {
      const key = name + vq.toFixed(12);
      if (!gapMemo.has(key)) { const p = form(vq), q = edge(vq); gapMemo.set(key, q.map((v, k) => v - p[k])); }
      return gapMemo.get(key);
    };
    const toEdge = (p, m, w, name, edge, form, vq) => { if (full || m !== nSec - 1) return p; const g = gap(name, edge, form, vq); return p.map((v, k) => v + w * g[k]); };
    const along = (f, lam) => f.P.map((x, k) => x + lam * f.N[k]);
    // Unterseite hinter der Rundung: von deren Tiefe bis auf die des übrigen Stücks am Stoß
    const deep = round ? round.depth : tilt ? -G.LAM_LO : G.EMBED, bed = tilt ? G.DELTA : G.EMBED;
    const lowOn = (sv, vq, wt) => { const lam = -deep + wt * (deep - bed); if (tilt) return G.onLine(G.frame(sp, tAt(sv, vq)), vq, lam).p; const [x, z] = foot(sv, vq); return [x, O.h(x, z) + lam, z]; };
    const topOn = (sv, vq, lam) => { if (tilt) return topPoint(G.frame(sp, tAt(sv, vq)), vq, lam, round ? cap : null); const [x, z] = foot(sv, vq), p = up(x, z, lam); return round && cap !== null ? [x, Math.min(p[1], cap), z] : p; };
    // Naht an der Bauhöhe bzw. am Ende der Rampe statt am Deckelrand (leaningSeam, deckSection): schräg, daher Punkte im Anteil f der Höhe (0 unten, 1 oben)
    const leaning = lean ? deckSection(G, round) : null;
    const seamPoint = (m, w, f, vq) => {
      if (m === nR - 1) return lean.point(w, f, vq);
      const ks = knotsAt(vq), lo = m === nR ? lean.start(f, vq) : ks[m - nR], p = leaning.point(lo + (ks[m - nR + 1] - lo) * w, f, vq);
      if (m !== nSec - 1) return p;
      const gT = gap("o", topEdge, q => leaning.point(Lr, 1, q), vq), gL = gap("u", lowEdge, q => leaning.point(Lr, 0, q), vq);
      return p.map((v, k) => v + w * (gL[k] + (gT[k] - gL[k]) * f));
    };
    const bySeam = m => !!leaning && m >= nR - 1;
    // Senkrechte Rippe: Abschnitte an der Seitenwand und auf der Rundung, die ohne Knick aneinander schließen, bekommen gemeinsame Flächen (nahtlos.runs:
    // [erster, letzter]). Ihre Teilungen (Rand der Rundung, Beginn des Eckbogens) gehören nicht zur Form; je nach Horn blieb neben der Kante einer Längsrippe
    // ein Streifen (0,024 mm, gemessen 2026-12-28). Am Rand der Rundung läuft sie dahinter oben und unten verschieden schnell (r + h zu r − Tiefe): der
    // Abschnitt an der Wand kommt mit demselben Verhältnis an (bend), so passen die Ableitungen (joinU). Gekippt: levelOnRounding
    const topRaw = (m, w, vq) => { const f = endFoot(round, secs[m], w, vq); return along(f, f.h); };
    const lowRaw = (m, w, vq) => { const f = endFoot(round, secs[m], w, vq); return along(f, f.raise ? f.raise(-round.depth) : -round.depth); };
    const nahtlos = tilt || !round ? null : (() => {
      const C4 = [-25, 48, -36, 16, -3], e = 5e-3, size = v => Math.hypot(...v), n = Math.min(nR, leaning ? nR - 1 : nR);
      const slope = (f, end) => { const g = end ? -1 : 1, Q = C4.map((_, i) => f(end + g * i * e)); return [0, 1, 2].map(j => C4.reduce((t, c, i) => t + c * Q[i][j], 0) * g / (12 * e)); };
      // je Abschnitt Ableitungen nach w an Anfang und Ende, oben und unten: an den Seiten und in der Mitte gemessen, dazwischen quadratisch. Der Fuß auf der
      // Rundung rauscht um 1·10⁻⁹ mm, seine Ableitung je Querlage um 10⁻⁵: damit verfeinerte die Anpassung endlos (2026-12-29)
      const measure = vq => Array.from({ length: n }, (_, m) => [topRaw, lowRaw].map(f => [0, 1].map(end => slope(w => f(m, w, vq), end))));
      const [E, M, P] = [-half, 0, half].map(measure), memo = new Map(), at = vq => {
        const key = vq.toFixed(12), x = vq / half, c = [x * (x - 1) / 2, 1 - x * x, x * (x + 1) / 2];
        if (!memo.has(key)) memo.set(key, M.map((R, m) => R.map((r, k) => r.map((q, end) => q.map((v, j) => c[0] * E[m][k][end][j] + c[1] * v + c[2] * P[m][k][end][j])))));
        return memo.get(key);
      }, between = [-half / 2, half / 2].map(vq => [measure(vq), at(vq)]);
      const even = m => between.every(([a, b]) => [0, 1].every(k => [0, 1].every(end => size(a[m][k][end].map((v, j) => v - b[m][k][end][j])) < 1e-3 * size(b[m][k][end]))));
      const rim = m => !!secs[m].wall && !secs[m + 1].wall, qs = [-half, 0, half];
      // Verhältnis der Ableitungen am Stoß m | m + 1, eines für die ganze Dicke; null: dort gehört die Teilung zur Form – Knick (Rampe, stumpfes Ende) oder
      // Ende des Bands an einer Längsrippe (flush): dessen Oberseite gehört zu ihrer und wird mit ihr eine Fläche (oberseiten.js)
      const ratios = Array.from({ length: n - 1 }, (_, m) => {
        if (!secs[m].flush !== !secs[m + 1].flush) return null;
        const [T, t] = [at(0)[m][0][1], at(0)[m + 1][0][0]], r = size(T) / size(t);
        if (!(r > 0.01 && r < 100) || !even(m) || !even(m + 1)) return null;
        const fits = qs.every(vq => { const A = at(vq)[m], B = at(vq)[m + 1]; return [0, 1].every(k => {
          const a = A[k][1], b = B[k][0].map(x => r * x), c = rim(m) ? size(b) / size(a) : 1;   // am Rand der Rundung zählt nur die Richtung, bend gleicht aus
          return b[1] * a[1] + b[0] * a[0] + b[2] * a[2] > 0 && c < 4 && size(a.map((x, j) => x * c - b[j])) < 1e-5 * size(b);
        }); });
        return fits ? r : null;
      });
      const runs = []; let from = 0;
      for (let m = 0; m < n; m++) if (m === n - 1 || ratios[m] === null) { if (m > from) runs.push([from, m]); from = m + 1; }
      if (!runs.length) return null;
      // Lauf w im Abschnitt vor dem Rand der Rundung, k: 0 oben, 1 unten
      const run = (m, w, vq, k) => { if (m >= n - 1 || !rim(m) || ratios[m] === null) return w; const c = ratios[m] * size(at(vq)[m + 1][k][0]) / size(at(vq)[m][k][1]) - 1; return w + c * w * w * (w - 1); };
      const slopeAt = (m, end, vq, k) => end && m < n - 1 && ratios[m] !== null ? at(vq)[m + 1][k][0].map(x => ratios[m] * x) : at(vq)[m][k][end];
      // Längen für joinU: Ableitung durch Länge am Stoß gleich
      const lens = ([a, b]) => { const L = [1]; for (let m = b - 1; m >= a; m--) L.unshift(L[0] * ratios[m]); return L; };
      return { runs, run, slopeAt, lens };
    })();
    const topAt = (m, w, vq) => { if (bySeam(m)) return seamPoint(m, w, 1, vq); if (m < nR) return topRaw(m, nahtlos ? nahtlos.run(m, w, vq, 0) : w, vq); const sv = sOf(m, w, vq); return toEdge(topOn(sv, vq, lamOf(sv, vq)), m, w, "o", topEdge, q => topOn(Lr, q, H), vq); };
    const lowAt = (m, w, vq) => { if (bySeam(m)) return seamPoint(m, w, 0, vq); if (nahtlos && m < nR) return lowRaw(m, nahtlos.run(m, w, vq, 1), vq); if (m < nR) return lowRaw(m, w, vq); return toEdge(lowOn(sOf(m, w, vq), vq, !full && m === nSec - 1 ? w : 0), m, w, "u", lowEdge, q => lowOn(Lr, q, 1), vq); };
    const ms = Array.from({ length: nSec }, (_, m) => m);
    // Seiten: gerade von unten nach oben (gekippt entlang der Normalen, senkrecht lotrecht – beides linear in λ bzw. h)
    // Knicklinien durch die Stirn (jointOf: split): Ober- und Unterseite entlang der Linie geteilt, auf der Rundung bei der Querlage am Deckelrand.
    // Die Linie ist ein Knick (Standardhorn 5°): eine Fläche darüber träfe die geteilte Kante der Stirn nicht. Verlässt sie die Rippe vor dem Rand
    // (die verbundene Querrippe läuft über der Wand gerade, die Linie als Kreis um den Fokus), bleibt die Teilung SPLIT_MIN vor der Seite; der
    // schräg abgeschnittene Zwickel daneben ist wie bei jeder schrägen Linie im Endstück eine glatte Fläche (roughDeck, ROUGH_EPS)
    const cutLines = (edge, name) => edge?.cuts.map(q1 => {
      const reach = half - SPLIT_MIN, quer = ({ f }, m, w) => {
        const g = q => f(...foot(sOf(m, w, q), q)), a = g(-half), b = g(half);
        if (a * b > 0) return Math.abs(b) < Math.abs(a) ? half : -half;
        let lo = -half, hi = half; for (let i = 0; i < 60; i++) { const q = (lo + hi) / 2; g(q) * a > 0 ? (lo = q) : (hi = q); } return (lo + hi) / 2;
      };
      const line = lines.reduce((a, l) => Math.abs(quer(l, nSec - 1, 1) - q1) < Math.abs(quer(a, nSec - 1, 1) - q1) ? l : a), at = (m, w) => Math.min(reach, Math.max(-reach, quer(line, m, w)));
      const q0 = quer(line, nSec - 1, 1), off = q1 - q0, memo = new Map();   // am Stoß genau die Ecke der Stirn
      if (Math.abs(off) > 1e-3) throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Knicklinie ${Math.abs(off).toExponential(1)} mm neben der Ecke der Stirn (${name})`);
      const start = at(nR, 0);
      return (m, w) => { if (m < nR) return start; const key = m + w; if (!memo.has(key)) memo.set(key, at(m, w) + (m === nSec - 1 ? w * off : 0)); return memo.get(key); };
    }) ?? [];
    const side = q => () => q, spans = (edge, name) => { const l = [side(half), ...(ridge ? [side(0)] : cutLines(edge, name)), side(-half)]; return l.slice(1).map((b, i) => [l[i], b]); };
    const spanT = spans(topEdge, "oben"), spanB = spans(lowEdge, "unten").map(([a, b]) => [b, a]).reverse();
    if (ridge && (topEdge?.cuts.length || lowEdge?.cuts.length)) throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Knicklinie am Stoß auf der Achse (nicht abgedeckt)`);
    // quer von a nach b (Querlage), oben bzw. unten
    const across = at => ([a, b]) => ms.map(m => (w, v) => { const qa = a(m, w); return at(m, w, qa + (b(m, w) - qa) * v); });
    const tops = spanT.map(across(topAt)), lows = spanB.map(across(lowAt));
    const Fs = [
      ...tops,                                                                          // oben, +half → −half
      ms.map(m => (w, v) => bySeam(m) ? seamPoint(m, w, 1 - v, -half) : lerp(topAt(m, w, -half), lowAt(m, w, -half), v)),           // Seite −, oben → unten
      ...lows,                                                                          // unten, −half → +half
      ms.map(m => (w, v) => bySeam(m) ? seamPoint(m, w, v, half) : lerp(lowAt(m, w, half), topAt(m, w, half), v)),             // Seite +, unten → oben
    ];
    // Ableitungen an den Enden der verbundenen Abschnitte, für alle vier Seiten: gemeinsame Ränder sind sonst nicht dieselbe Kurve
    if (nahtlos) for (const [a, b] of nahtlos.runs) for (let m = a; m <= b; m++) for (const [name, end] of [["du0", 0], ["du1", 1]]) {
      const D = (vq, k) => nahtlos.slopeAt(m, end, vq, k), quer = ([p, q], k) => v => { const x = p(0, 0); return D(x + (q(0, 0) - x) * v, k); };
      spanT.forEach((sp1, i) => { Fs[i][m][name] = quer(sp1, 0); }); spanB.forEach((sp1, i) => { Fs[tops.length + 1 + i][m][name] = quer(sp1, 1); });
      Fs[tops.length][m][name] = v => lerp(D(-half, 0), D(-half, 1), v); Fs[Fs.length - 1][m][name] = v => lerp(D(half, 1), D(half, 0), v);
    }
    // Quergitter so fein, dass der Rand am Stoß die Kante auf 1/5 der Nähtoleranz trifft (solidOf: 1·10⁻⁷ mm)
    const EDGE = JOINT_EDGE;
    let rand = 0;
    const gridFor = (vs, edge, a, b) => {
      if (full) return vs;
      const at = v => edge(a + (b - a) * v);
      for (let it = 0; it < 12; it++) {
        const c = S.interpAt(vs.map(at), vs), d = vs.slice(1).map((v, i) => Math.max(...[0.25, 0.5, 0.75].map(k => { const vm = vs[i] + (v - vs[i]) * k, p = c.Value(vm), q = at(vm); return Math.hypot(p.X() - q[0], p.Y() - q[1], p.Z() - q[2]); })));
        c.delete();
        if (Math.max(...d) <= EDGE) { rand = Math.max(rand, ...d); return vs; }
        vs = vs.flatMap((v, i) => i && d[i - 1] > EDGE ? [(vs[i - 1] + v) / 2, v] : [v]);
      }
      throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Kante am Stoß nicht auf ${EDGE} mm getroffen`);
    };
    const vT = tops.length > 1 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1], vB = lows.length > 1 ? [0, 1] : [0, 0.5, 1], atEnd = s => s.map(q => q(nSec - 1, 1));
    const vTe = spanT.map(s => gridFor(vT, topEdge, ...atEnd(s))), vBe = spanB.map(s => gridFor(vB, lowEdge, ...atEnd(s)));
    // Seiten gerade in der Höhe; an der schrägen Naht gebogen, mit einer Stützstelle genau am Fuß
    const vSide = vq => { if (!leaning) return [0, 1]; const f0 = lean.footAt(vq); return [0, f0 / 2, f0, ...[0.2, 0.4, 0.6, 0.8].map(k => f0 + (1 - f0) * k), 1]; };
    // auf der Längsrippe (flush) genau: ihre Oberseiten werden eine Fläche (oberseiten.js), deren Rand liegt sonst bis ROUGH_EPS daneben
    const rough = m => !!round && (m < nR ? round.rough && !secs[m].flush : round.roughDeck);
    const r = clock("loft", () => S.fitPatches(Fs, ms.map(() => [0, 0.25, 0.5, 0.75, 1]), [...vTe, vSide(-half).map(v => 1 - v).reverse(), ...vBe, vSide(half)], ms.map(m => rough(m) ? ROUGH_EPS : RAMP_EPS), ms.map(rough)));
    if (round?.meet?.cut) round.sides = { minus: r.surfaces[tops.length], plus: r.surfaces.at(-1) };   // die Seitenlängsrippen enden an ihnen (seitenrippen.js)
    const iB = tops.length + 1;   // erste Unterseite (nach den Oberseiten und Seite −)
    const edgeOf = c => new oc.BRepBuilderAPI_MakeEdge(c).Edge();
    // Oberseite an der Bauhöhe: alle Abschnitte dort zusammen eine echte Ebene, begrenzt von ihren Rändern
    const mFlat = !capped?.flat ? nSec : capped.seam ? nR : capped.deck ? nR + kM.indexOf(capped.deck(0)) : nR - secs.filter(sc => sc.flat || sc.plane).length;
    if (mFlat < nSec && tops.length > 1) throw new Error(`Wandrippen: Bauhöhe an ${X.R.rib.id} auf der Achse (nicht abgedeckt)`);
    const flatTop = r.surfaces[0].slice(mFlat);
    const joinRuns = row => { const out = [...row]; for (const X1 of [...(nahtlos?.runs ?? [])].reverse()) if (X1[1] < row.length) out.splice(X1[0], X1[1] - X1[0] + 1, S.joinU(row.slice(X1[0], X1[1] + 1), nahtlos.lens(X1))); return out; };
    const rowOf = (row, k) => joinRuns(k ? row : row.slice(0, mFlat));
    const faces = [...r.surfaces.flatMap(rowOf).map(S.faceOfSurface),
      ...(flatTop.length ? [S.capOf([edgeOf(flatTop[0].UIso(0)), ...flatTop.map(f => edgeOf(f.VIso(1))), edgeOf(flatTop.at(-1).UIso(1)), ...flatTop.map(f => edgeOf(f.VIso(0)))])] : [])];
    // Abschluss quer bei u: senkrecht eben; gekippt die Regelfläche zwischen Unter- und Oberkante – entlang der Normalen gerade, also genau
    // der Querschnitt der Formel (je Stück der Oberseite eines; die Unterseite läuft in Gegenrichtung)
    const capsAt = (m, u) => tilt || round
      ? tops.map((_, k) => S.ruledFace(edgeOf(r.surfaces[iB + lows.length - 1 - k][m].UIso(u).Reversed()), edgeOf(r.surfaces[k][m].UIso(u))))
      : [S.capOf(r.surfaces.map(row => edgeOf(row[m].UIso(u))))];
    let stoss = "im Zylinder", rest;
    if (full) rest = capsAt(nSec - 1, 1);
    else {
      // Abschluss: die Stirnfläche des übrigen Stücks selbst. Ihre Kanten gegen die Formel: oben die Höhe (gekippt entlang der Normalen),
      // gekippt auch die Seiten über der Wand (λ > 0, halbe Dicke) – mehr als EPS_FORM heißt, dass Formel und übriges Stück hier nicht
      // dasselbe sind (z. B. an einer Rundung der Bezugsfläche)
      rest = [F.face];
      const fE = tilt ? G.frame(sp, tAt(Lr, 0)) : null, inF = (q, a) => q.reduce((s, v, k) => s + (v - fE.P[k]) * a[k], 0);   // Rahmen am Stoß
      const topDev = q => {
        if (!tilt) return Math.abs(q[1] - Math.min(up(q[0], q[2], H)[1], round && cap !== null ? cap : Infinity));
        const vq = Math.max(-half, Math.min(half, inF(q, fE.B))); return Math.abs(inF(q.map((v, k) => v - topOn(Lr, vq, H)[k] + fE.P[k]), fE.N));
      };
      const sideDev = q => inF(q, fE.N) > 0 ? Math.abs(Math.abs(inF(q, fE.B)) - half) : 0;
      const alongEdge = (e, dev) => { const c = new oc.BRepAdaptor_Curve(e); let m = 0; for (let i = 0; i <= 20; i++) { const p = c.Value(c.FirstParameter() + (c.LastParameter() - c.FirstParameter()) * i / 20); m = Math.max(m, dev([p.X(), p.Y(), p.Z()])); } return m; };
      const edgeDev = Math.max(...F.top.map(p => alongEdge(p.e, topDev)), ...(tilt ? [alongEdge(F.sideP, sideDev), alongEdge(F.sideM, sideDev)] : []));
      if (!(edgeDev <= EPS_FORM)) throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Kante der Stirnfläche ${edgeDev.toExponential(2)} mm neben der Formel (über ${EPS_FORM})`);
      stoss = { kante: edgeDev, rand };
    }
    const loft = S.solidOf([...faces, ...capsAt(0, 0), ...rest]);
    globalThis.__radialhornLoft?.(X.R.rib.id, loft, kit);   // Untersuchung (Skripte); im Export ohne Wirkung
    log.rampen.push({ rippe: X.R.rib.id, ende: X.E.side ? "Ende" : "Beginn", form: X.round ? "Rundung" : X.E.shape, laenge: +X.E.Lr.toFixed(3), abweichung: r.maxDev, gitter: r.gitter, nahtlos: nahtlos?.runs ?? [], stoss });
    return loft;
  }
  const build = list => list.map(X => { step(`Rampen: ${X.R.rib.id} aus Flächen`); return formRamp(X); });
  const onDeck = ends.filter(X => !X.round), onCorner = ends.filter(X => X.round);
  findFaces(ribs0, cap === null ? ends : onDeck);
  const lofts = build(onDeck);
  step("Rampen: vereinen");
  let ribs = clock("vereinen", () => kit.fuseMany(ribs0, lofts));
  // Ränder einmal für alle nach dem Vereinen beschneiden (einzeln lieferte der Schnitt für eine von drei gespiegelten Rampen still einen
  // leeren Körper, gemessen 2026-12-21); das übrige Netz liegt schon in der Draufsicht und darf dabei nicht kleiner werden – direkt am
  // Körper geprüft, nicht über Volumen (kern.js, volumeAndError). Fehlt eine Rampe, meldet es die Formelprüfung (wallRibCheck)
  if (ends.some(X => X.rim && !X.round)) {
    ribs = clock("vereinen", () => common(ribs, ctx.upright(ctx.planOuter)));
    const lost = clock("kontrolle", () => kit.missing(ribs0, ribs).length);
    if (lost) throw new Error(`Wandrippen: beim Beschneiden der Rampen am Rand fehlen ${lost} Stücke des übrigen Netzes`);
  }
  if (cap !== null) {
    ribs = clock("vereinen", () => common(ribs, ctx.box(-B, 0, -B, B, cap, B)));
    findFaces(ribs, onCorner);
  }
  const onEdge = build(onCorner);   // stehen seitlich über: nach dem Beschneiden
  if (onEdge.length) {
    const before = ribs;
    ribs = clock("vereinen", () => kit.fuseMany(before, onEdge));
    // BRepAlgoAPI_Fuse meldet einen verlorenen Körper nicht (gemessen 2026-12-23: gültig, ein Körper, das übrige Netz fehlte)
    const lost = clock("kontrolle", () => [before, ...onEdge].map(p => kit.missing(p, ribs).length));
    if (lost.some(n => n > 0)) throw new Error(`Wandrippen: beim Vereinen mit den Enden auf der Rundung gehen Stücke verloren (${lost.join(", ")})`);
    if (cap !== null) ribs = oneTop(kit, ribs, cap);
  }
  log.rampenZeit = Object.fromEntries(Object.entries(time).map(([k, v]) => [k, +v.toFixed(1)]));
  return { ribs, log, capped: cap !== null };
}
