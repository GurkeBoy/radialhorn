/**
 * Rampen der Wandrippen auf Deckel und Boden aus den Formeln (senkrecht und gekippt).
 *
 * Regel wie das Netz (wall-ribs.js: taperFactors): Höhe H · rampShape(Form, s, Lr, H) im Abstand s vom freien Ende, Lauflänge entlang des
 * Wegs; beide Rampen einer Rippe anteilig gekürzt, wenn sie zusammen länger als die Rippe sind; nur an freien Enden. Die Oberkante folgt
 * wie die übrige Rippe der Fläche quer zur Rippe (senkrecht: Außenfläche + H · Anteil, lotrecht; gekippt: Bezugsfläche, entlang ihrer Normalen).
 *
 * Bau (withDeckRamps): je Rampe ein Streifen im Grundriss um den Weg (±(Dicke/2 + 1 mm)), vom freien Ende bis s = Lr bzw. bis in den
 * Zylinder, Ende gerade quer; die übrigen Rippen entstehen ohne die Streifen. Die Rampe selbst: vier an die Formel angepasste Flächen
 * (fitPatches, RAMP_EPS; oben, zwei Seiten, unten), längs geteilt an Beginn und Ende der Rampe und an den Knicklinien der Fläche, vernäht.
 * Bis in den Zylinder: Abschluss STRIP hinter dem Ende des Stücks. Stoß zur Oberseite (nur senkrecht): die Flächen enden δ davor, ein
 * Übergangsstreifen (Regelfläche oben, ebene Vierecke) schließt an die Kanten der Stirnfläche des übrigen Stücks an – beide Ränder exakt;
 * seine Abweichung von der Formel wird gemessen. Beginnt die Rampe mit der Höhe 0, reicht sie EXT in die Wand über das Ende hinaus (ihre
 * Oberseite kreuzt die Wand dort, statt sie in einer Kante zu berühren). Ränder des Deckels: nach dem Vereinen auf die Draufsicht beschnitten.
 * Früher ThruSections durch Querschnitte: dessen Flächen durchdrangen sich am Anfang der Rampe selbst (FreeCAD, 2026-12-21).
 *
 * Nicht abgedeckt (wirft, der Export nimmt das Netz): eine andere Rippe, ein Zylinder oder der Ring über die Kante im Streifen bzw. am Stoß;
 * Rampen, die sich treffen; Knicklinie, die Beginn oder Ende der Rampe kreuzt; Rampe über die Achse vor dem Fokus oder die Fokuslinie;
 * gekippt mit Stoß zur Oberseite; through mit Zylindern.
 */
import { rampShape } from "../plate-body.js";
import { EPS_FORM } from "./formen.js";
import { step } from "./fortschritt.js";

/** Die Rampe reicht so weit in die Wand über ein Ende mit Höhe 0 hinaus [mm]. */
const EXT = 0.5;
/** Abweichung der Rampe von der Regel beim Bau höchstens [mm]: die halbe Prüfgrenze (die andere Hälfte bleibt der Prüfung, pruefung.js). */
const RAMP_EPS = EPS_FORM / 2;
/** Breite des Streifens jenseits der Rippe [mm]; so weit muss jede andere Rippe und jeder Zylinder entfernt bleiben. */
const STRIP = 1;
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

/**
 * Rippen mit Rampen bauen (senkrecht).
 * @param ctx  { top: Höhenkörper außen + H ab h = 0, plan: vereinter Grundriss, planOuter, upright(face), rimEnds(rib) → [bool, bool] }
 * @returns {{ ribs, log }}
 */
export function withDeckRamps(kit, S, d, G, ctx) {
  const { oc, segment, faceOfAny, cut, common, parts } = kit;
  const w = d.wallRibs, H = w.height, half = w.thickness / 2, wq = half + STRIP, B = 10000;
  const all = deckRamps(d, G), log = { rampen: [] }, tilt = !!ctx.tilt;
  if (all.some(x => x.through) && w.bosses.length) throw new Error("Wandrippen: Rampe durch Zylinder (nicht abgedeckt)");
  const P3 = ([x, h, z]) => new oc.gp_Pnt(x, h, z);
  const ends = [];
  const insideBoss = q => w.bosses.some(b => Math.hypot(q[0] - b.center[0], q[1] - b.center[1]) < b.d / 2);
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
      } else if (tilt) throw new Error(`Wandrippen: Rampe der gekippten Rippe ${R.rib.id} mit Stoß zur Oberseite (nicht abgedeckt)`);
      else if (R.m.L - E.Lr < 2 * STRIP) throw new Error(`Wandrippen: Rampe von ${R.rib.id} endet knapp vor dem Ende des Stücks (nicht abgedeckt)`);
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
            if (!full && Math.abs(s - E.Lr) <= STRIP + half + 0.5) throw new Error(`Wandrippen: ${o.id} am Stoß der Rampe von ${R.rib.id} (nicht abgedeckt)`);
            if (ctx.ringed(o)) throw new Error(`Wandrippen: ${o.id} mit Ring in der Rampe von ${R.rib.id} (nicht abgedeckt)`);
            others.add(o);
          }
        }
      }
      // Streifen: Seiten ±wq als Streckenzug, Enden gerade quer (beim Stoß genau die Ebene des letzten Querschnitts; bis ans Ende: in den Zylinder)
      const ss = [], sTo = full ? R.m.L + STRIP : E.Lr; for (let s = sFar; s < sTo; s += 1) ss.push(s); ss.push(sTo);
      const side = sg => ss.map(s => { const f = at(s); return [f.p[0] + sg * wq * f.n[0], f.p[1] + sg * wq * f.n[1]]; });
      const pts = [...side(1), ...side(-1).reverse()];
      const law = rampLaw(E.shape, E.Lr, H);
      ends.push({ R, E, rim, at, law, full, others: [...new Set([...others].map(ctx.footOf))], strip: faceOfAny(pts.map((p, i) => segment(p, pts[(i + 1) % pts.length]))),
      });
    }
  }
  const time = { streifen: 0, flaecheStrahlen: 0, loft: 0, loftFlaeche: 0, vereinen: 0 }, clock = (k, f) => { const t0 = Date.now(); const r = f(); time[k] += (Date.now() - t0) / 1000; return r; };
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

  // ── Stirnfläche des übrigen Stücks bei s = Lr: ebene Fläche in der Querebene, vier Kanten (unten, zwei Seiten, oben) ──
  const xyzOf = v => { const p = oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)); return [p.X(), p.Y(), p.Z()]; };
  const endsOfEdge = e => parts(e, "TopAbs_VERTEX").map(xyzOf);
  const faces = parts(ribs0, "TopAbs_FACE").map(f => oc.TopoDS.Face(f));
  for (const X of ends.filter(X => !X.full)) {
    const f = X.at(X.E.Lr), N = [f.D[0], 0, f.D[1]], Pm = [f.p[0], 0, f.p[1]], nn = [f.n[0], 0, f.n[1]];
    const on = q => Math.abs((q[0] - Pm[0]) * N[0] + (q[2] - Pm[2]) * N[2]) < 1e-6 && Math.abs((q[0] - Pm[0]) * nn[0] + (q[2] - Pm[2]) * nn[2]) < half + 1e-3;
    const hit = faces.filter(F => new oc.BRepAdaptor_Surface(F, true).GetType() === "GeomAbs_Plane" && parts(F, "TopAbs_VERTEX").map(xyzOf).every(on));
    if (hit.length !== 1) throw new Error(`Wandrippen: Stirnfläche der Rampe von ${X.R.rib.id}: ${hit.length} Flächen`);
    const edges = parts(hit[0], "TopAbs_EDGE").map(e => oc.TopoDS.Edge(e));
    if (edges.length !== 4) throw new Error(`Wandrippen: Stirnfläche der Rampe von ${X.R.rib.id}: ${edges.length} Kanten (Knick der Außenfläche, nicht abgedeckt)`);
    const lat = q => (q[0] - Pm[0]) * nn[0] + (q[2] - Pm[2]) * nn[2];
    const info = edges.map(e => { const v = endsOfEdge(e); return { e, v, low: v.every(q => Math.abs(q[1]) < 1e-6), vert: Math.abs(lat(v[0]) - lat(v[1])) < 1e-6, side: Math.sign(lat(v[0])) }; });
    const bottom = info.find(i => i.low), sideP = info.find(i => !i.low && i.vert && i.side > 0), sideM = info.find(i => !i.low && i.vert && i.side < 0), topE = info.find(i => !i.low && !i.vert);
    if (!bottom || !sideP || !sideM || !topE) throw new Error(`Wandrippen: Stirnfläche der Rampe von ${X.R.rib.id} nicht erkannt`);
    const hi = e => e.v[0][1] > e.v[1][1] ? e.v[0] : e.v[1], lo = e => e.v[0][1] > e.v[1][1] ? e.v[1] : e.v[0];
    X.face = { fP: lo(sideP), fM: lo(sideM), tP: hi(sideP), tM: hi(sideM), top: topE.e, lat };
  }

  // ── Rampe aus angepassten Flächen (oben, Seite −, unten, Seite +) der Formel, vernäht. ThruSections (bis 2026-12-21) baute Flächen, die
  // sich am Anfang der Rampe selbst durchdrangen (FreeCAD: BOPAlgo SelfIntersect an Boden × Seite, gekippt wie senkrecht; die ungleich
  // dichten Querschnitte schwangen über). Oberseite: gekippt entlang der Normalen der Bezugsfläche um λ gehoben, senkrecht lotrecht über
  // der Außenfläche (beides Formeln, keine Strahlen). Abschnitte längs: Verlängerung über das freie Ende (Oberseite linear in die Wand),
  // Rampe im Parameter ihrer Kurve, dann bis in den Zylinder (STRIP hinter dem Stückende, volle Höhe) bzw. bis kurz vor den Stoß. ──
  const O = tilt ? null : G.outer();
  const wOfF = tilt ? G.wOf : O.wOf, zFoc = tilt ? G.zFoc : O.zFoc;
  const bounds = tilt ? G.fillets.flatMap(f => [f.a, f.b]) : O.creases;
  const up = (x, z, lam) => tilt ? G.lift(x, z, lam) : [x, O.h(x, z) + lam, z];
  const low = (x, z) => tilt ? G.lift(x, z, G.LAM_LO) : [x, 0, z];
  function formRamp(X) {
    const sp = X.R.sp, tAt = X.E.at;
    // Fuß quer bei vq: gekippt in der Tangentialebene (wie die Seiten, wandrippen.js: sideOf), senkrecht im Grundriss (Normale wie X.at)
    const foot = (sv, vq) => {
      const t = tAt(sv);
      if (tilt) { const f = G.frame(sp, t); return [f.P[0] + vq * f.B[0], f.P[2] + vq * f.B[2]]; }
      const p = sp.P(t), D = unit(sp.D(t)); return [p[0] + vq * D[1], p[1] - vq * D[0]];
    };
    const law = X.law, Lr = X.E.Lr, full = X.full;
    let sA = X.rim ? (tilt ? -(half + 1) : -(ctx.rimExt + 2)) : -EXT;
    const lamA = tilt ? G.LAM_LO / 2 : -O.tW / 2;
    // Ebene quer zum Weg (gekippt durch Normale und Querrichtung; senkrecht liegen die Querschnitte schon in der lotrechten Querebene)
    const plane = sv => {
      if (!tilt) return p => p;
      const fr = G.frame(sp, tAt(sv)), T = [fr.N[1] * fr.B[2] - fr.N[2] * fr.B[1], fr.N[2] * fr.B[0] - fr.N[0] * fr.B[2], fr.N[0] * fr.B[1] - fr.N[1] * fr.B[0]];
      const l = Math.hypot(...T), n = T.map(v => v / l), c = G.lift(fr.P[0], fr.P[2], 0);
      return p => { const e = (p[0] - c[0]) * n[0] + (p[1] - c[1]) * n[1] + (p[2] - c[2]) * n[2]; return p.map((v, k) => v - e * n[k]); };
    };
    const blend = (p, f, wt) => { const q = f(p); return p.map((v, k) => v + wt * (q[k] - v)); };
    const pOf = sv => X.E.shape === "linear" || !(H > 0) ? sv : Math.acos(Math.max(-1, Math.min(1, 1 - sv / Lr)));
    // Beginn mit einer Stufe (Bogen mit Radius < H: Höhe H − Lr am freien Ende): ohne Verlängerung, die Stirn bei s = 0 ist der Deckel;
    // am Rand in derselben Höhe über den Rand hinaus (dort beschnitten). Gekippt ohne Rand nicht abgedeckt: der Querschnitt bei s = 0 liegt
    // gekippt nicht in einer Ebene (die Normale dreht quer zur Rippe), ihn eben zu machen verschöbe die sichtbare Stirn
    const s0 = law.start, g0 = law.at(pOf(s0)).g, stepStart = g0 > 1e-12;
    if (stepStart && !X.rim) {
      if (tilt) throw new Error(`Wandrippen: Rampe der gekippten Rippe ${X.R.rib.id} beginnt mit einer Stufe (nicht abgedeckt)`);
      sA = s0;
    }
    // Stoß zur Oberseite (nur senkrecht): die angepassten Flächen enden δ vor dem Stoß, ein Übergangsstreifen aus Regelfläche und ebenen
    // Vierecken schließt an die Kanten der Stirnfläche des übrigen Stücks an (beide Ränder exakt, keine Toleranz). δ aus der Formel: die
    // Sehne der Oberseite über δ bleibt unter RAMP_EPS/4 (Krümmung der Außenfläche längs, gemessen am Weg)
    let delta = 0;
    if (!full) {
      const topF = (sv, vq) => { const [x, z] = foot(sv, vq); return up(x, z, H * law.at(pOf(Math.min(sv, Lr))).g); };
      const chord = dd => Math.max(...[half, 0, -half].map(vq => { const a = topF(Lr - dd, vq), b = topF(Lr, vq), m = topF(Lr - dd / 2, vq); return Math.hypot(...m.map((c, k) => c - (a[k] + b[k]) / 2)); }));
      delta = 1;
      while (chord(delta) > RAMP_EPS / 4) { delta /= 2; if (delta < 1e-3) throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Übergang am Stoß zu stark gekrümmt (nicht abgedeckt)`); }
    }
    const sEnd = full ? X.R.m.L + STRIP : Lr - delta;
    const flatA = plane(sA), flatB = plane(sEnd);
    // vor dem Beginn s0 der Rampe (Bogen mit Radius > H: s0 > 0) linear von 0 in die Wand bis lamA bei sA; mit Stufe am Rand: gleiche Höhe
    const wA = sv => (s0 - sv) / (s0 - sA);
    const rule = sv => sv < s0 ? { lam: stepStart ? H * g0 : lamA * wA(sv), flat: p => blend(p, flatA, wA(sv)) }
      : sv <= Lr ? { lam: H * law.at(pOf(sv)).g, flat: p => p }
      : { lam: H, flat: p => blend(p, flatB, Math.min(1, (sv - Lr) / (sEnd - Lr))) };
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
    const lines = [...bounds.map(wb => (x, z) => wOfF(x, z) - wb), (x, z) => z - zFoc];
    const crossMemo = new Map();
    const crossings = vq => {
      const key = vq.toFixed(12);
      if (crossMemo.has(key)) return crossMemo.get(key);
      const N = 400, out = [], val = (sv, f) => { const [x, z] = foot(sv, vq); return f(x, z); };
      for (const f of lines) {
        let prev = val(sA, f);
        for (let i = 1; i <= N; i++) {
          const s1 = sA + (sEnd - sA) * i / N, cur = val(s1, f), s0 = sA + (sEnd - sA) * (i - 1) / N;
          if (prev * cur < 0) {
            let lo = s0, hi = s1, flo = prev;
            for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2, fm = val(m, f); if (fm * flo > 0) { lo = m; flo = fm; } else hi = m; }
            out.push((lo + hi) / 2);
          }
          prev = cur;
        }
      }
      crossMemo.set(key, out);
      return out;
    };
    // Grenzen längs: fest s0 (Beginn der Rampe) und Lr (Ende der Rampe, nur bis in den Zylinder), dazu die Knicklinien; je Querlage dieselbe
    // Zahl in derselben Ordnung
    const fixed = [...(sA < s0 ? [s0] : []), ...(full ? [Lr] : [])];
    const knotsAt = vq => [sA, ...[...fixed, ...crossings(vq)].sort((a, b) => a - b), sEnd];
    const kE = knotsAt(-half), kM = knotsAt(0), kP = knotsAt(half);
    if (kE.length !== kP.length || kE.length !== kM.length) throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Knicklinie läuft nicht ganz über die Rippe (nicht abgedeckt)`);
    const fixedIdx = fixed.map(f => kM.indexOf(f));
    for (const ks of [kE, kP]) if (fixed.some((f, j) => ks.indexOf(f) !== fixedIdx[j]) || ks.some((v, i) => i && v - ks[i - 1] < 0.05))
      throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Knicklinie kreuzt Beginn oder Ende der Rampe bzw. eine andere (nicht abgedeckt)`);
    const nSec = kM.length - 1;
    log.rampenKnicke = (log.rampenKnicke ?? 0) + kM.length - 2 - fixed.length;
    // Abschnitt m: s von Grenze m bis m + 1 der Querlage; in der Rampe linear im Parameter der Kurve, sonst in s
    const sOf = (m, w, vq) => {
      const ks = knotsAt(vq), lo = ks[m], hi = ks[m + 1];
      if (lo >= s0 && hi <= Lr && X.E.shape !== "linear" && H > 0) { const pl = pOf(lo), ph = pOf(hi), pv = pl + (ph - pl) * w; return law.at(pv).s; }
      return lo + (hi - lo) * w;
    };
    const topAt = (m, w, vq) => { const sv = sOf(m, w, vq), { lam, flat } = rule(sv), [x, z] = foot(sv, vq); return flat(up(x, z, lam)); };
    const lowAt = (m, w, vq) => { const sv = sOf(m, w, vq), { flat } = rule(sv), [x, z] = foot(sv, vq); return flat(low(x, z)); };
    const lerp = (a, b, v) => a.map((c, k) => c + (b[k] - c) * v);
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
    const vT = ridge ? [[0, 0.5, 1], [0, 0.5, 1]] : [[0, 0.25, 0.5, 0.75, 1]], vB = ridge ? [[0, 1], [0, 1]] : [[0, 0.5, 1]];
    const r = clock("loft", () => S.fitPatches(Fs, ms.map(() => [0, 0.25, 0.5, 0.75, 1]), [...vT, [0, 1], ...vB, [0, 1]], RAMP_EPS));
    const iT = tops.length - 1, iB = tops.length + 1;   // letzte Oberseite (endet bei −half), erste Unterseite (beginnt bei −half)
    const faces = r.surfaces.flat().map(S.faceOfSurface);
    const edgeOf = c => new oc.BRepBuilderAPI_MakeEdge(c).Edge();
    const capAt = (m, u) => S.capOf(r.surfaces.map(row => edgeOf(row[m].UIso(u))));
    const P3 = ([x, h, z]) => new oc.gp_Pnt(x, h, z), seg = (a, b) => new oc.BRepBuilderAPI_MakeEdge(P3(a), P3(b)).Edge();
    const val = (S0, u, v) => { const p = S0.Value(u, v); return [p.X(), p.Y(), p.Z()]; };
    let stoss = "im Zylinder", rest = [capAt(nSec - 1, 1)];
    if (!full) {
      // Übergangsstreifen: oben Regelfläche zwischen dem Rand der Oberseite bei sEnd und der oberen Kante der Stirnfläche, seitlich und unten
      // ebene Vierecke (zwei lotrechte Kanten), am Stoß die Stirnfläche selbst aus ihren Kanten
      const T0 = r.surfaces[0][nSec - 1], T1 = r.surfaces[iT][nSec - 1], B0 = r.surfaces[iB][nSec - 1], B1 = r.surfaces[iB + lows.length - 1][nSec - 1];
      const aP = val(T0, 1, 0), aM = val(T1, 1, 1), bM = val(B0, 1, 0), bP = val(B1, 1, 1), F = X.face;
      const ts = new oc.BRepOffsetAPI_ThruSections(false, true, 1e-9);
      const tw = new oc.BRepBuilderAPI_MakeWire();
      for (let k = 0; k <= iT; k++) tw.Add(edgeOf(r.surfaces[k][nSec - 1].UIso(1)));
      ts.AddWire(tw.Wire());
      ts.AddWire(new oc.BRepBuilderAPI_MakeWire(F.top).Wire());
      ts.CheckCompatibility(true);
      ts.Build(new oc.Message_ProgressRange());
      // Grat auf der Achse: die Kante oben am Ende besteht aus zwei Stücken, ThruSections teilt die Regelfläche entsprechend
      const ruled = parts(ts.Shape(), "TopAbs_FACE");
      if (ruled.length !== tops.length) throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Übergang am Stoß ${ruled.length} Flächen`);
      const bottomEdges = lows.map((_, k) => edgeOf(r.surfaces[iB + k][nSec - 1].UIso(1)));
      rest = [...ruled.map(f => oc.TopoDS.Face(f)),
        S.capOf([seg(bP, aP), seg(aP, F.tP), seg(F.tP, F.fP), seg(F.fP, bP)]),
        S.capOf([seg(bM, aM), seg(aM, F.tM), seg(F.tM, F.fM), seg(F.fM, bM)]),
        S.capOf([...bottomEdges, seg(bM, F.fM), seg(F.fM, F.fP), seg(F.fP, bP)]),
        S.capOf([seg(F.fP, F.fM), seg(F.fM, F.tM), F.top, seg(F.tP, F.fP)])];
      // Abweichung der Regelfläche von der Formel (Raster; Fuß per Newton auf (x, z), Höhe der Regel an der Stelle). Ihr einer Rand ist die
      // Kante der Stirnfläche, die dem übrigen Stück gehört (dessen Oberseite hält EPS_FORM, die Prüfung misst sie): die Fläche dazwischen
      // darf so weit abweichen wie der weitere ihrer beiden Ränder, dazu die Sehne über δ (RAMP_EPS/4, siehe oben)
      const devAt = (x, z, y) => {
        let sv = Lr - delta / 2, vq = 0;
        for (let it = 0; it < 30; it++) {
          const f0 = foot(sv, vq), e = 1e-6, fs = foot(sv + e, vq), fv = foot(sv, vq + e);
          const a11 = (fs[0] - f0[0]) / e, a21 = (fs[1] - f0[1]) / e, a12 = (fv[0] - f0[0]) / e, a22 = (fv[1] - f0[1]) / e, det = a11 * a22 - a12 * a21, dx = x - f0[0], dz = z - f0[1];
          sv += (a22 * dx - a12 * dz) / det; vq += (-a21 * dx + a11 * dz) / det;
        }
        return Math.abs(y - up(x, z, H * law.at(pOf(Math.min(sv, Lr))).g)[1]);
      };
      const ce = new oc.BRepAdaptor_Curve(F.top);
      let edgeDev = 0;
      for (let i = 0; i <= 20; i++) { const p = ce.Value(ce.FirstParameter() + (ce.LastParameter() - ce.FirstParameter()) * i / 20); edgeDev = Math.max(edgeDev, devAt(p.X(), p.Z(), p.Y())); }
      let worst = 0;
      for (const rf of ruled) for (let i = 0, ad = new oc.BRepAdaptor_Surface(oc.TopoDS.Face(rf), true); i <= 8; i++) for (let j = 0; j <= 8; j++) {
        const u = ad.FirstUParameter() + (ad.LastUParameter() - ad.FirstUParameter()) * i / 8, v = ad.FirstVParameter() + (ad.LastVParameter() - ad.FirstVParameter()) * j / 8;
        const p = ad.Value(u, v);
        worst = Math.max(worst, devAt(p.X(), p.Z(), p.Y()));
      }
      const limit = Math.max(RAMP_EPS, edgeDev) + RAMP_EPS / 4;
      if (!(edgeDev <= EPS_FORM)) throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Kante der Stirnfläche ${edgeDev.toExponential(2)} mm neben der Formel (über ${EPS_FORM})`);
      if (!(worst <= limit)) throw new Error(`Wandrippen: Rampe von ${X.R.rib.id}: Übergang am Stoß ${worst.toExponential(2)} mm neben der Formel (über ${limit.toExponential(2)}, Kante ${edgeDev.toExponential(2)})`);
      stoss = { delta, abweichung: worst, kante: edgeDev };
    }
    const loft = S.solidOf([...faces, capAt(0, 0), ...rest]);
    globalThis.__radialhornLoft?.(X.R.rib.id, loft, kit);   // Untersuchung (Skripte); im Export ohne Wirkung
    log.rampen.push({ rippe: X.R.rib.id, ende: X.E.side ? "Ende" : "Beginn", form: X.E.shape, laenge: +X.E.Lr.toFixed(3), abweichung: r.maxDev, gitter: r.gitter, stoss });
    return loft;
  }
  const lofts = [];
  for (const X of ends) { step(`Rampen: ${X.R.rib.id} aus Flächen`); lofts.push(formRamp(X)); }
  step("Rampen: vereinen");
  let ribs = clock("vereinen", () => kit.fuseMany(ribs0, lofts));
  // Ränder einmal für alle nach dem Vereinen beschneiden (einzeln lieferte der Schnitt für eine von drei gespiegelten Rampen still einen
  // leeren Körper, gemessen 2026-12-21); das übrige Netz liegt schon in der Draufsicht und darf dabei nicht kleiner werden
  if (ends.some(X => X.rim)) {
    const va = kit.volumeOf(ribs);
    ribs = clock("vereinen", () => common(ribs, ctx.upright(ctx.planOuter)));
    const vb = kit.volumeOf(ribs);
    log.randBeschnitt = { vorher: +va.toFixed(1), nachher: +vb.toFixed(1) };
    if (!(vb >= kit.volumeOf(ribs0) - 1e-3 && vb <= va + 1e-3)) throw new Error(`Wandrippen: Beschnitt der Rampen am Rand misslungen (${vb.toFixed(1)} mm³, vorher ${va.toFixed(1)})`);
  }
  // Volumen vor und nach dem Vereinen: die Lofts berühren das übrige Netz nur (am Stoß, im Zylinder), die Summe muss bleiben
  const vol = x => kit.volumeOf(x), v0 = vol(ribs0), vl = lofts.reduce((a, l) => a + vol(l), 0), v1 = vol(ribs);
  log.rampenVolumen = { ohne: +v0.toFixed(1), lofts: +vl.toFixed(1), zusammen: +v1.toFixed(1) };
  log.rampenZeit = Object.fromEntries(Object.entries(time).map(([k, v]) => [k, +v.toFixed(1)]));
  return { ribs, log };
}
