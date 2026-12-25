/**
 * Rampen der Wandrippen auf Deckel und Boden aus den Formeln (senkrecht und gekippt).
 *
 * Regel wie das Netz (wall-ribs.js: taperFactors): Höhe H · rampShape(Form, s, Lr, H) im Abstand s vom freien Ende, Lauflänge entlang des
 * Wegs; beide Rampen einer Rippe anteilig gekürzt, wenn sie zusammen länger als die Rippe sind; nur an freien Enden. Die Oberkante folgt
 * wie die übrige Rippe der Fläche quer zur Rippe (senkrecht: Außenfläche + H · Anteil, lotrecht; gekippt: Bezugsfläche, entlang ihrer Normalen).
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
import { endFoot } from "./wandrippen-rundung.js";
import { step } from "./fortschritt.js";

/** Die Rampe reicht so weit in die Wand über ein Ende mit Höhe 0 hinaus [mm]. */
const EXT = 0.5;
/** Abweichung der Rampe von der Regel beim Bau höchstens [mm]: die halbe Prüfgrenze (die andere Hälfte bleibt der Prüfung, pruefung.js). */
const RAMP_EPS = EPS_FORM / 2;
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
 * Linien im Grundriss, an denen die Fläche unter den Deckelrippen knickt: Höhenlinien w = Konstante und die Fokuslinie z = zF (dort springt
 * ∂w/∂z). Die Fokuslinie zählt nur, wo die Höhe überhaupt von w abhängt – vor der ersten Höhenlinie ist der Deckel eben.
 * @returns [{ f(x, z) (Nullstelle), live(x, z) }]
 */
export function knickLines(G) {
  const O = G.tilt ? null : G.outer(), wOf = G.tilt ? G.wOf : O.wOf, zF = G.tilt ? G.zFoc : O.zFoc;
  const ws = G.tilt ? G.fillets.flatMap(f => [f.a, f.b]) : O.creases, flat = Math.min(...ws);   // ohne Höhenlinien: überall eben
  return [...ws.map(k => ({ f: (x, z) => wOf(x, z) - k, live: () => true })), { f: (x, z) => z - zF, live: (x, z) => wOf(x, z) > flat }];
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
  const ends = [];
  const shapes = bossShapes(d, G), insideBoss = q => shapes.some(b => b && Math.hypot(q[0] - b.O[0], q[1] - b.O[2]) < b.R);
  for (const R of all) {
    if (R.Ls > 0 && R.Le > 0 && R.Ls + R.Le > R.m.L - 2 * STRIP) throw new Error(`Wandrippen: Rampen von ${R.rib.id} treffen sich (nicht abgedeckt)`);
    if (ctx.ringed(R.rib)) throw new Error(`Wandrippen: Rampe an ${R.rib.id} mit Ring über die Kante (nicht abgedeckt)`);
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
            if (ctx.ringed(o)) throw new Error(`Wandrippen: ${o.id} mit Ring in der Rampe von ${R.rib.id} (nicht abgedeckt)`);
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
    return tilt ? common(ctx.layer, ctx.tool(plan)) : common(ctx.top, ctx.upright(plan));
  });

  // Bauhöhe gekippter Rippen mit Enden auf der Rundung (wandrippen-rundung.js, capSections): das Netz samt den übrigen Rampen wird vor diesen
  // Enden geschnitten, sie selbst haben die Ebene in ihrer Oberseite
  const cap = tilt && rounds.length ? w.cap : null;
  const topLam = (x, z) => { if (cap === null) return H; const y = G.lift(x, z, 0)[1], n = G.lift(x, z, 1)[1] - y; return n > 1e-9 ? Math.min(H, (cap - y) / n) : H; };

  // ── Stirnfläche des übrigen Stücks bei s = Lr, vier Kanten (unten, zwei Seiten, oben): senkrecht eben in der Querebene, gekippt die
  // Regelfläche entlang der Normalen über der Querrichtung B. Koordinaten eines Punkts: längs (Abstand von der Querlinie im Grundriss),
  // quer (Querlage), lam (Höhe über dem Fuß). Erkannt an ihren Ecken: gekippt ist sie angepasst (≤ EPS_FORM), 10·EPS_FORM trennt sie von
  // jeder anderen Fläche (deren Ecken liegen mindestens 1 mm entfernt) ──
  const xyzOf = v => { const p = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)); return [p.X(), p.Y(), p.Z()]; };
  const endsOfEdge = e => parts(e, "TopAbs_VERTEX").map(xyzOf);
  // Fuß (x, z) und Höhe λ zu einem Punkt: senkrecht der Grundriss selbst, gekippt das Lot auf die Bezugsfläche
  const dropOf = q => {
    if (!tilt) return { x: q[0], z: q[2], lam: q[1] };
    // bis der Schritt nicht mehr kleiner wird: die Neigung der Bezugsfläche (Profilpunkt per Nullstelle) rauscht um ≈ 2·10⁻⁹, das Lot also um
    // λ mal so viel (gemessen 2026-12-22: 3·10⁻⁸ mm bei λ = 15); verlangt ist 1/100 der Formelgrenze
    let x = q[0], z = q[2], lam = 0, last = Infinity;
    for (let i = 0; i < 5000; i++) {
      const P = G.lift(x, z, 0), P1 = G.lift(x, z, 1), N = P1.map((v, k) => v - P[k]), dv = q.map((v, k) => v - P[k]);
      lam = dv[0] * N[0] + dv[1] * N[1] + dv[2] * N[2];
      const ex = dv[0] - lam * N[0], ez = dv[2] - lam * N[2];
      x += ex; z += ez;
      const e = Math.hypot(ex, ez);
      if (e < EPS_FORM / 100 && e >= last / 2) return { x, z, lam };
      if (e === 0) return { x, z, lam };
      last = e;
    }
    return { x: NaN, z: NaN, lam: NaN };   // kein eindeutiges Lot: der Punkt liegt nicht in der Schicht (jeder Vergleich damit schlägt fehl)
  };
  const findFaces = (net, list) => {
    const faces = parts(net, "TopAbs_FACE").map(f => oc.TopoDS.Face(f));
    for (const X of list.filter(X => !X.full)) {
      const f = X.at(X.E.Lr), B = tilt ? G.frame(X.R.sp, f.t).B : [f.n[0], 0, f.n[1]], bb = B[0] * B[0] + B[2] * B[2], bl = Math.sqrt(bb);
      const coord = q => { const { x, z, lam } = dropOf(q), dx = x - f.p[0], dz = z - f.p[1]; return { q, quer: (dx * B[0] + dz * B[2]) / bb, laengs: (dx * B[2] - dz * B[0]) / bl, lam }; };
      const near = q => Math.hypot(q[0] - f.p[0], q[2] - f.p[1]) <= half + Math.max(H, tilt ? -G.LAM_LO : 0) + 1;   // Lot höchstens so weit seitlich
      const on = q => near(q) && (c => Math.abs(c.laengs) < (tilt ? 10 * EPS_FORM : 1e-6) && Math.abs(c.quer) < half + 1e-3)(coord(q));
      const hit = faces.filter(F => parts(F, "TopAbs_VERTEX").map(xyzOf).every(on));
      if (hit.length !== 1) throw new Error(`Wandrippen: Stirnfläche der Rampe von ${X.R.rib.id}: ${hit.length} Flächen`);
      const edges = parts(hit[0], "TopAbs_EDGE").map(e => oc.TopoDS.Edge(e));
      if (edges.length !== 4) throw new Error(`Wandrippen: Stirnfläche der Rampe von ${X.R.rib.id}: ${edges.length} Kanten (Knick der Außenfläche, nicht abgedeckt)`);
      // Seiten: beide Ecken auf derselben Querlage (die anderen zwei Kanten laufen über die ganze Dicke); von diesen ist die untere der Boden
      const info = edges.map(e => { const v = endsOfEdge(e).map(coord); return { e, v, side: Math.abs(v[0].quer - v[1].quer) < half ? Math.sign(v[0].quer) : 0, lam: (v[0].lam + v[1].lam) / 2 }; });
      const sideP = info.find(i => i.side > 0), sideM = info.find(i => i.side < 0), [bottom, topE] = info.filter(i => !i.side).sort((a, b) => a.lam - b.lam);
      if (!bottom || !sideP || !sideM || !topE) throw new Error(`Wandrippen: Stirnfläche der Rampe von ${X.R.rib.id} nicht erkannt`);
      const hi = i => (i.v[0].lam > i.v[1].lam ? i.v[0] : i.v[1]).q, lo = i => (i.v[0].lam > i.v[1].lam ? i.v[1] : i.v[0]).q;
      X.face = { face: hit[0], fP: lo(sideP), fM: lo(sideM), tP: hi(sideP), tM: hi(sideM), top: topE.e, bottom: bottom.e, sideP: sideP.e, sideM: sideM.e };
    }
  };

  // ── Rampe aus angepassten Flächen (oben, Seite −, unten, Seite +) der Formel, vernäht. ThruSections (bis 2026-12-21) baute Flächen, die
  // sich am Anfang der Rampe selbst durchdrangen (FreeCAD: BOPAlgo SelfIntersect an Boden × Seite, gekippt wie senkrecht; die ungleich
  // dichten Querschnitte schwangen über). Oberseite: gekippt entlang der Normalen der Bezugsfläche um λ gehoben, senkrecht lotrecht über
  // der Außenfläche (beides Formeln, keine Strahlen). Abschnitte längs: Verlängerung über das freie Ende (Oberseite linear in die Wand),
  // Rampe im Parameter ihrer Kurve, dann bis in den Zylinder (STRIP hinter dem Stückende, volle Höhe) bzw. bis kurz vor den Stoß. ──
  const O = tilt ? null : G.outer();
  const zFoc = tilt ? G.zFoc : O.zFoc;
  const up = (x, z, lam) => tilt ? G.lift(x, z, lam) : [x, O.h(x, z) + lam, z];
  const low = (x, z, wt = 0) => tilt ? G.lift(x, z, G.LAM_LO + wt * (-G.DELTA - G.LAM_LO)) : [x, O.h(x, z) - G.EMBED, z];   // wt 0 … 1: von der Tiefe der Rampe bis zur Unterseite der Schicht
  function formRamp(X) {
    const sp = X.R.sp, tAt = X.E.at, round = X.round;
    // Fuß quer bei vq: gekippt in der Tangentialebene (wie die Seiten, wandrippen.js: sideOf), senkrecht im Grundriss (Normale wie X.at)
    const foot = (sv, vq) => {
      const t = tAt(sv);
      if (tilt) { const f = G.frame(sp, t); return [f.P[0] + vq * f.B[0], f.P[2] + vq * f.B[2]]; }
      const p = sp.P(t), D = unit(sp.D(t)); return [p[0] + vq * D[1], p[1] - vq * D[0]];
    };
    const law = X.law, Lr = X.E.Lr, full = X.full;
    let sA = X.rim ? (tilt ? -(half + 1) : -(ctx.rimExt + 2)) : -EXT;
    const lamA = tilt ? G.LAM_LO / 2 : -G.EMBED / 2;
    const pOf = sv => X.E.shape === "linear" || !(H > 0) ? sv : Math.acos(Math.max(-1, Math.min(1, 1 - sv / Lr)));
    // Beginn mit einer Stufe (Bogen mit Radius < H: Höhe H − Lr am freien Ende): ohne Verlängerung, die Stirn bei s = 0 ist der Deckel (eben
    // bzw. gekippt die Regelfläche entlang der Normalen, wie das freie Ende ohne Rampe); am Rand in derselben Höhe über den Rand hinaus
    // (dort beschnitten)
    const s0 = law.start, g0 = law.at(pOf(s0)).g, stepStart = g0 > 1e-12;
    if (stepStart && !X.rim) sA = s0;
    if (round) sA = Math.min(...[-half, 0, half].map(round.s1));   // Rand der Rundung (Winkel v = 1); davor der Abschnitt über v
    const sEnd = full ? X.R.m.L + STRIP : Lr;
    const from = vq => round ? round.s1(vq) : sA;
    // vor dem Beginn s0 der Rampe (Bogen mit Radius > H: s0 > 0) linear von 0 in die Wand bis lamA bei sA; mit Stufe am Rand: gleiche Höhe
    const wA = sv => (s0 - sv) / (s0 - sA);
    const capped = round?.capped ?? null, secs = capped?.secs ?? round?.secs;
    const lamOf = (sv, vq) => round ? (sv >= round.s1(vq) + round.rest ? H : round.lam(sv - round.s1(vq))) : sv < s0 ? (stepStart ? H * g0 : lamA * wA(sv)) : sv <= Lr ? H * law.at(pOf(sv)).g : H;
    // Höhenregel w(x, z): vor dem Fokus knickt sie bei x = 0 (längs der Achse) – eine Rampe darüber ist nicht abgedeckt; die Fokuslinie
    // z = zF (dort springt ∂w/∂z von 1 auf 0) ist eine Knicklinie wie die übrigen
    // – außer die Rippe liegt dort selbst auf der Achse: dann knickt die Fläche genau in ihrer Mitte (Grat längs), Ober- und Unterseite werden
    // dort geteilt (hinter dem Fokus ist die Regel an x = 0 glatt, die Teilung dort ohne Wirkung)
    const sides = new Set();
    let onAxis = true;
    for (let i = 0; i <= 200; i++) {
      const sv = sA + (sEnd - sA) * i / 200;
      for (const vq of [half, -half]) { const [x, z] = foot(sv, vq); if (z < zFoc) sides.add(x >= 0); }
      const [x0, z0] = foot(sv, 0); if (z0 < zFoc && Math.abs(x0) > 1e-9) onAxis = false;
    }
    const ridge = sides.size > 1;
    if (ridge && !onAxis) throw new Error(`Wandrippen: Rampe von ${X.R.rib.id} schräg über die Achse vor dem Fokus (nicht abgedeckt)`);
    // Knicklinien: wo der Fuß quer bei vq eine Knicklinie der Fläche kreuzt (gekippt: Enden einer Rundung der Bezugsfläche, senkrecht:
    // Kehl- und Begrenzungslinie der Außenfläche; beide: die Fokuslinie), knickt die Oberseite; jede Fläche wird dort geteilt – die Grenze
    // s = c(vq) hängt von der Querlage ab (die Linie läuft schräg über die Rippe). Gesucht als Nullstellen von w − w_Knick und z − zF.
    const lines = knickLines(G);
    const crossMemo = new Map();
    const crossings = vq => {
      const key = vq.toFixed(12);
      if (round?.roughDeck) return [];   // schräg abgeschnittene Ecke: nicht geteilt (ROUGH_EPS)
      if (crossMemo.has(key)) return crossMemo.get(key);
      const N = 400, out = [], val = (sv, f) => { const [x, z] = foot(sv, vq); return f(x, z); };
      for (const { f, live } of lines) {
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
    const onRound = round ? [...(round.rest > 0.05 && !capped?.flat ? [vq => round.s1(vq) + round.rest] : []), ...(capped?.deck ? [capped.deck] : [])] : [];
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
    // Abschnitt m: s von Grenze m bis m + 1 der Querlage; in der Rampe linear im Parameter der Kurve, sonst in s
    const sOf = (m, w, vq) => {
      const ks = knotsAt(vq), lo = ks[m - nR], hi = ks[m - nR + 1];
      if (!round && lo >= s0 && hi <= Lr && X.E.shape !== "linear" && H > 0) { const pl = pOf(lo), ph = pOf(hi), pv = pl + (ph - pl) * w; return law.at(pv).s; }
      return lo + (hi - lo) * w;
    };
    const lerp = (a, b, v) => a.map((c, k) => c + (b[k] - c) * v);
    // Stoß zur Oberseite: die Rampe endet auf den Kanten der Stirnfläche des übrigen Stücks. Dessen Oberseite ist selbst angepasst (≤ EPS_FORM),
    // ihre Kante liegt so weit neben der Formel; der letzte Abschnitt nimmt diesen Abstand stetig auf (0 an seinem Beginn, ganz am Stoß),
    // ebenso die Unterseite in der Wand; gekippt steigt sie dabei je Querschnitt entlang der eigenen Normalen auf die Unterseite der Schicht
    // (entlang der Normalen am Stoß verdrehte es die Seiten: 7·10⁻⁵ mm, gemessen 2026-12-22). Kein Übergangsstreifen: seine Breite folgte aus der Krümmung (0,004 mm bei einem Bogen von 5 mm,
    // gemessen 2026-12-22) – Flächen schmaler als die Toleranz üblicher CAD-Programme
    const F = X.face;
    // Punkt einer Querkante bei der Querlage vq: Anteil entlang ihrer Sehne von +half nach −half (die Kante läuft darüber monoton)
    const alongChord = (e, A, B) => {
      const c = new oc.BRepAdaptor_Curve(e), f0 = c.FirstParameter(), f1 = c.LastParameter(), ch = B.map((v, k) => v - A[k]), l2 = ch.reduce((a, v) => a + v * v, 0);
      const P = t => { const p = c.Value(t); return [p.X(), p.Y(), p.Z()]; }, part = p => p.reduce((a, v, k) => a + (v - A[k]) * ch[k], 0) / l2;
      const up1 = part(P(f1)) > part(P(f0));
      return vq => {
        const want = (half - vq) / (2 * half);
        if (want <= 0) return A;
        if (want >= 1) return B;
        let lo2 = f0, hi2 = f1;
        for (let i = 0; i < 60; i++) { const t = (lo2 + hi2) / 2; if ((part(P(t)) < want) === up1) lo2 = t; else hi2 = t; }
        return P((lo2 + hi2) / 2);
      };
    };
    const topEdge = full ? null : alongChord(F.top, F.tP, F.tM), lowEdge = full ? null : alongChord(F.bottom, F.fP, F.fM);
    const gapMemo = new Map();
    const gap = (name, edge, form, vq) => {
      const key = name + vq.toFixed(12);
      if (!gapMemo.has(key)) { const [x, z] = foot(Lr, vq), p = form(x, z), q = edge(vq); gapMemo.set(key, q.map((v, k) => v - p[k])); }
      return gapMemo.get(key);
    };
    const toEdge = (p, m, w, name, edge, form, vq) => { if (full || m !== nSec - 1) return p; const g = gap(name, edge, form, vq); return p.map((v, k) => v + w * g[k]); };
    const along = (f, lam) => f.P.map((x, k) => x + lam * f.N[k]);
    // Unterseite hinter der Rundung: von deren Tiefe bis auf die des übrigen Stücks am Stoß
    const lowF0 = !round ? low : tilt ? (x, z, wt) => G.lift(x, z, -round.depth + wt * (round.depth - G.DELTA)) : (x, z, wt) => [x, O.h(x, z) - round.depth + wt * (round.depth - G.EMBED), z];
    const topAt = (m, w, vq) => { if (m < nR) { const f = endFoot(round, secs[m], w, vq); return along(f, f.h); } const sv = sOf(m, w, vq), [x, z] = foot(sv, vq); return toEdge(up(x, z, Math.min(lamOf(sv, vq), round ? topLam(x, z) : Infinity)), m, w, "o", topEdge, (a, b) => up(a, b, round ? topLam(a, b) : H), vq); };
    const lowAt = (m, w, vq) => { if (m < nR) return along(endFoot(round, secs[m], w, vq), -round.depth); const [x, z] = foot(sOf(m, w, vq), vq); return toEdge(lowF0(x, z, !full && m === nSec - 1 ? w : 0), m, w, "u", lowEdge, (a, b) => low(a, b, 1), vq); };
    const ms = Array.from({ length: nSec }, (_, m) => m);
    // Seiten: gerade von unten nach oben (gekippt entlang der Normalen, senkrecht lotrecht – beides linear in λ bzw. h)
    // quer von a nach b (Querlage), oben bzw. unten
    const topF = (a, b) => ms.map(m => (w, v) => topAt(m, w, a + (b - a) * v)), lowF = (a, b) => ms.map(m => (w, v) => lowAt(m, w, a + (b - a) * v));
    const tops = ridge ? [topF(half, 0), topF(0, -half)] : [topF(half, -half)], lows = ridge ? [lowF(-half, 0), lowF(0, half)] : [lowF(-half, half)];
    const Fs = [
      ...tops,                                                                          // oben, +half → −half
      ms.map(m => (w, v) => lerp(topAt(m, w, -half), lowAt(m, w, -half), v)),           // Seite −, oben → unten
      ...lows,                                                                          // unten, −half → +half
      ms.map(m => (w, v) => lerp(lowAt(m, w, half), topAt(m, w, half), v)),             // Seite +, unten → oben
    ];
    // Quergitter so fein, dass der Rand am Stoß die Kante auf 1/5 der Nähtoleranz trifft (solidOf: 1·10⁻⁷ mm)
    const EDGE = 2e-8;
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
    const vT = ridge ? [[0, 0.5, 1], [0, 0.5, 1]] : [[0, 0.25, 0.5, 0.75, 1]], vB = ridge ? [[0, 1], [0, 1]] : [[0, 0.5, 1]];
    const spanT = ridge ? [[half, 0], [0, -half]] : [[half, -half]], spanB = ridge ? [[-half, 0], [0, half]] : [[-half, half]];
    const vTe = vT.map((vs, k) => gridFor(vs, topEdge, ...spanT[k])), vBe = vB.map((vs, k) => gridFor(vs, lowEdge, ...spanB[k]));
    const rough = m => !!round && (m < nR ? round.rough : round.roughDeck);
    const r = clock("loft", () => S.fitPatches(Fs, ms.map(() => [0, 0.25, 0.5, 0.75, 1]), [...vTe, [0, 1], ...vBe, [0, 1]], ms.map(m => rough(m) ? ROUGH_EPS : RAMP_EPS), ms.map(rough)));
    const iB = tops.length + 1;   // erste Unterseite (nach den Oberseiten und Seite −)
    const edgeOf = c => new oc.BRepBuilderAPI_MakeEdge(c).Edge();
    // Oberseite an der Bauhöhe: alle Abschnitte dort zusammen eine echte Ebene, begrenzt von ihren Rändern
    const mFlat = !capped?.flat ? nSec : capped.deck ? nR + kM.indexOf(capped.deck(0)) : nR - 1;
    if (mFlat < nSec && tops.length > 1) throw new Error(`Wandrippen: Bauhöhe an ${X.R.rib.id} auf der Achse (nicht abgedeckt)`);
    const flatTop = r.surfaces[0].slice(mFlat);
    const faces = [...r.surfaces.flatMap((row, k) => k ? row : row.slice(0, mFlat)).map(S.faceOfSurface),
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
      const locate = q => {
        const { x, z, lam } = dropOf(q);
        let sv = Lr, vq = 0;
        for (let it = 0; it < 30; it++) {
          const f0 = foot(sv, vq), e = 1e-6, fs = foot(sv + e, vq), fv = foot(sv, vq + e);
          const a11 = (fs[0] - f0[0]) / e, a21 = (fs[1] - f0[1]) / e, a12 = (fv[0] - f0[0]) / e, a22 = (fv[1] - f0[1]) / e, det = a11 * a22 - a12 * a21, dx = x - f0[0], dz = z - f0[1];
          sv += (a22 * dx - a12 * dz) / det; vq += (-a21 * dx + a11 * dz) / det;
        }
        return { x, z, lam, vq };
      };
      const topDev = q => { const { x, z, lam } = locate(q); return Math.abs(tilt ? lam - (round ? topLam(x, z) : H) : q[1] - up(x, z, H)[1]); };
      const sideDev = q => { const { lam, vq } = locate(q); return lam > 0 ? Math.abs(Math.abs(vq) - half) : 0; };
      const alongEdge = (e, dev) => { const c = new oc.BRepAdaptor_Curve(e); let m = 0; for (let i = 0; i <= 20; i++) { const p = c.Value(c.FirstParameter() + (c.LastParameter() - c.FirstParameter()) * i / 20); m = Math.max(m, dev([p.X(), p.Y(), p.Z()])); } return m; };
      const edgeDev = Math.max(alongEdge(F.top, topDev), ...(tilt ? [alongEdge(F.sideP, sideDev), alongEdge(F.sideM, sideDev)] : []));
      if (!(edgeDev <= EPS_FORM)) throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Kante der Stirnfläche ${edgeDev.toExponential(2)} mm neben der Formel (über ${EPS_FORM})`);
      stoss = { kante: edgeDev, rand };
    }
    const loft = S.solidOf([...faces, ...capsAt(0, 0), ...rest]);
    globalThis.__radialhornLoft?.(X.R.rib.id, loft, kit);   // Untersuchung (Skripte); im Export ohne Wirkung
    log.rampen.push({ rippe: X.R.rib.id, ende: X.E.side ? "Ende" : "Beginn", form: X.round ? "Rundung" : X.E.shape, laenge: +X.E.Lr.toFixed(3), abweichung: r.maxDev, gitter: r.gitter, stoss });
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
