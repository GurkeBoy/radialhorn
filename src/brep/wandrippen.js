/**
 * Wandrippen auf Deckel und Boden des Radialhorns aus den Formeln (STEP-Export „Formel statt Netz“, Stufe 1; erprobt in
 * validation/prototyp/out/rippen-formel.mjs). Das Netz (wall-ribs.js: wallRibBodies) bleibt für 3D-Ansicht, STL und Volumen.
 *
 * Grundriss je Rippenstück aus dem Weg als Formel (ribCurve über rib.range): Seiten = Weg ± Dicke/2, als B-Spline an die Formel angepasst
 * (fitForm, EPS_FORM), Enden gerade quer; Enden auf dem Rand des Deckels (rib.rim) um RIM_EXT über den Rand verlängert, der Umriss der
 * Draufsicht schneidet dort quer. Teilungen (Stamm mit Ästen) als ein konstruierter Umriss (forkFace), nicht vereint.
 * - Senkrecht: Rippen = Körper unter der um H gehobenen Außenfläche der Schale (morph.js, ribTop) ∩ Prisma über dem vereinten Grundriss; mit
 *   Rampen der Höhenkörper außen um H nach oben (von der halben Wandstärke darunter) über dem auf die Draufsicht außen beschnittenen Grundriss.
 * - Gekippt (senkrecht zur Wand, wallRibNormal): Schicht von −δ (δ = Wand/2, in der Wand) bis +H über der Außenfläche (Seitenriss-Versatz,
 *   radial.js: Höhenkörper) ∩ Werkzeug. Werkzeug je Schleife des Grundriss-Umrisses: jede Umrisskante (Fußlinie) auf die Bezugsfläche
 *   gehoben und entlang der Normalen an der Rippenmitte ausgezogen (rippenseiten.js); Löcher (Felder zwischen sich kreuzenden Rippen) abgezogen. Bezugsfläche = Außenfläche,
 *   im Seitenriss an jeder Knicklinie mit einem Kreisbogen gerundet (Radius TILT_TURN / Knickwinkel): Normale und Fuß sind dort glatt.
 *   Fußlinie einer Seite = Draufsicht von P ± Dicke/2 · B auf der Bezugsfläche (B quer zur Rippe in der Tangentialebene): die Breite
 *   ist in jeder Höhe die Dicke.
 * Zylinder (zylinder.js): Achse senkrecht oder entlang der Wandnormalen, Bohrung von oben; Bauhöhe: Rippen mit h ≤ cap geschnitten. Mit der Schale vereint,
 * die Luft danach abgezogen. Seitenrippen: seitenrippen.js (Längs- und Querrippen auf den Seitenwänden, rechts gebaut, links gespiegelt).
 * Nicht abgedeckt (wallRibsCovered): gerundete Längskanten und Ring über die Kante, Seitenrippen mit Verbinden, Zylindern, Rampen oder
 * Radien (flankRibsCovered), Mantelrippen, Rampen durch Zylinder und die übrigen Fälle in wandrippen-rampen.js, Kopf- und Kehlradien.
 * Koordinaten der App (x Breite, h Höhe, z Achse; OpenCascade X = x, Y = h, Z = z); Grundriss in der Ebene Y = 0 als (x, z).
 */
import { hasRounding, flareStart } from "../horn-math.js";
import { outerCrease } from "./kehle.js";
import { deckStart } from "./schalennaht.js";
import { ribCurve } from "../wall-ribs.js";
import { EPS_FORM } from "./formen.js";
import { filletClothoidForm, sideProfile } from "./radial.js";
import { createSurfaces, freeing } from "./flaeche.js";
import { flankRibsCovered, flankGeometry, flankRibSolids } from "./seitenrippen.js";
import { withDeckRamps } from "./wandrippen-rampen.js";
import { joinTops } from "./oberseiten.js";
import { sewRibs } from "./rippennetz.js";
import { bossShapes, ribsAtBosses } from "./zylinder.js";
import { capForm, cornerOf, onRule } from "./rippenseiten.js";
import { roundEnds, roundSides, SPLIT_MIN } from "./wandrippen-rundung.js";
import { step } from "./fortschritt.js";
import { shellPlan, roundingTouched } from "./morph.js";

/** Rippen-Enden auf dem Rand des Deckels: gerade in Richtung der Tangente so weit über den Rand hinaus [mm]; der Umriss schneidet dort. */
const RIM_EXT = 4;
/** Gekippt: Länge, auf der die Rippe an einer Knicklinie der Wand von der einen Normalen zur anderen dreht (wie das Netz, wall-ribs.js) [mm]. */
const TILT_TURN = 2;
const B = 10000;

/**
 * Deckt der Entwurf ab, was diese Stufe baut? Radialhorn mit Wand, Rippen auf Deckel/Boden, scharfkantig, ohne Rampen.
 */
export function wallRibsCovered(d) {
  const w = d.wallRibs, s = d.s;
  if (!w || w.mantle || !s || s.round || s.oval || s.ellipse || !(d.wall > 0)) return false;
  if (d.edgeR > 0) return false;   // Stufe 2: Ring über die gerundete Kante
  if (w.flank && !flankRibsCovered(d)) return false;   // Seitenrippen: seitenrippen.js
  // Rampen (wandrippen-rampen.js): senkrecht und gekippt; durch Zylinder hindurch nicht (die Lage auf der ganzen Rippe fehlt)
  const ramps = ["long", "cross"].filter(k => w.ramps[k].start > 0 || w.ramps[k].end > 0);
  if (ramps.length && ramps.some(k => w.ramps[k].through) && w.bosses.length) return false;
  if (["long", "cross"].some(k => w.edges[k].head > 0 || w.edges[k].root > 0)) return false;   // Stufe 3: Kopf, Kehle
  if (hasRounding(d.morph)) return roundThroatCovered(d);
  if (!w.ribs.some(r => r.sharp)) return true;
  try { const G = deckGeometry(d), e = ribsAtBosses(d, G); roundSides(e, G, roundEnds(e, G)); return true; } catch { return false; }   // Ringe an der scharfen Kante
}

/** Rippen, die die Rundung berühren: rib → bool. */
function onRounding(d, G, touched) {
  const N = 400, half = d.wallRibs.thickness / 2;
  return rib => { const c = G.curveOf(rib, false); return Array.from({ length: N + 1 }, (_, i) => c.P(c.a + (c.b - c.a) * i / N)).some(([x, z]) => touched(x, z, half)); };
}

/**
 * Wandrippen mit rundem Throat: freie Enden der Querrippen auf der Rundung der Außenkanten (wandrippen-rundung.js), übrige senkrechte Rippen
 * auch über ihr (deck.ribTop); alles, was die Lage aus der Formel der ungerundeten Außenfläche nimmt
 * (Rampen, Zylinder, Seitenrippen), nur neben der Rundung, wo beide gleich sind.
 */
function roundThroatCovered(d) {
  const w = d.wallRibs, half = w.thickness / 2;
  let sp, touched, G;
  try { sp = shellPlan(d); touched = roundingTouched(sp); G = deckGeometry(d); } catch { return false; }
  const ribOn = onRounding(d, G, touched);
  // freie Enden der Querrippen auf der Rundung aus deren Formel (wandrippen-rundung.js); was sie nicht abdeckt, wirft
  let ends, sides;
  try { const rounds = roundEnds(d, G); ends = new Set(rounds.map(X => X.rib)); sides = roundSides(d, G, rounds).skip; } catch { return false; }
  if ((w.normal || w.cap !== null || ["long", "cross"].some(k => w.ramps[k].start > 0 || w.ramps[k].end > 0)) && w.ribs.some(r => !ends.has(r) && ribOn(r))) return false;
  // Zylinder: wo ihr Mantel in der Fläche steckt (Achse gekippter Rippen wandert mit der Höhe), vom Fuß in der Wand bis zur höchsten Stelle der Fläche
  try { if (bossShapes(d, G).some(b => b && [b.low - d.wall / 2, b.high].some(a => touched(b.O[0] + a * b.A[0], b.O[2] + a * b.A[2], b.R)))) return false; } catch { return false; }
  if (!w.flank) return true;
  // Seitenwände: im Übergang endet die ebene Seite r unter dem Deckel; Längsrippen folgen dort der Rundung (L.back, seitenrippen.js)
  let F; try { F = flankGeometry(d); for (const L of F.long) for (let i = 0; i <= 50; i++) L.back(L.a + (L.b - L.a) * i / 50); } catch { return false; }
  const { tauL } = sp.mo;
  const past = tau => { const a = sp.offAt(tau), b = sp.offAt(tauL); return tau >= tauL && Math.hypot(a[0] - b[0], a[1] - b[1]) > half; };
  return F.cross.every(c => sides.has(c.id) || past(c.tau)) && F.bosses.every(b => { if (sides.has(b.cross)) return true; const a = sp.offAt(b.tau), e = sp.offAt(tauL); return b.tau >= tauL && Math.hypot(a[0] - e[0], a[1] - e[1]) > b.R; });
}

const unit = v => { const l = Math.hypot(v[0], v[1]); return [v[0] / l, v[1] / l]; };
const unit3 = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const bisect = (f, lo, hi, n = 100) => { const s = f(lo) < 0; for (let i = 0; i < n; i++) { const m = (lo + hi) / 2; (f(m) < 0) === s ? (lo = m) : (hi = m); } return (lo + hi) / 2; };

/** Parameter auf der Kurve, der dem Punkt X am nächsten liegt (dichte Suche, dann Halbieren auf (P − X)·D = 0). */
export function nearest(form, X, a = 0, b = 1) {
  let best = a, bd = Infinity;
  for (let i = 0; i <= 400; i++) { const u = a + (b - a) * i / 400, p = form.P(u), dd = Math.hypot(p[0] - X[0], p[1] - X[1]); if (dd < bd) { bd = dd; best = u; } }
  const g = u => { const p = form.P(u), D = form.D(u); return (p[0] - X[0]) * D[0] + (p[1] - X[1]) * D[1]; };
  const lo = Math.max(a, best - (b - a) / 400), hi = Math.min(b, best + (b - a) / 400);
  if ((g(lo) < 0) === (g(hi) < 0)) return best;
  return bisect(g, lo, hi);
}

/**
 * Geometrie der Rippen ohne OpenCascade (für Bau und Prüfung): Weg je Rippenstück, Seitenlinien, gekippt Außenfläche als Formel,
 * Bezugsfläche und Rahmen am Weg.
 * @param d  brepInput mit wallRibs
 */
export function deckGeometry(d) {
  const w = d.wallRibs, s = d.s, tilt = !!w.normal;
  const log = {};

  /** Weg des Rippenstücks; Parameter ist t der Formel selbst (am Knick einer Teilung muss t = 0 genau getroffen werden). ext: Randenden verlängert. */
  function curveOf(rib, ext = true, len = RIM_EXT) {
    const c0 = ribCurve(s, rib.form), [a0, b0] = rib.range, rim = ext ? rib.rim ?? [false, false] : [false, false];
    const Da = c0.D(a0), Db = c0.D(b0), Pa = c0.P(a0), Pb = c0.P(b0);
    const a = rim[0] ? a0 - len / Math.hypot(...Da) : a0, b = rim[1] ? b0 + len / Math.hypot(...Db) : b0;
    const c = {
      P: t => t < a0 ? [Pa[0] + (t - a0) * Da[0], Pa[1] + (t - a0) * Da[1]] : t > b0 ? [Pb[0] + (t - b0) * Db[0], Pb[1] + (t - b0) * Db[1]] : c0.P(t),
      D: t => t < a0 ? Da : t > b0 ? Db : c0.D(t),
      D2: t => t < a0 || t > b0 ? [0, 0] : c0.D2(t),
    };
    let L = 0, prev = c.P(a);
    for (let i = 1; i <= 400; i++) { const p = c.P(a + (b - a) * i / 400); L += Math.hypot(p[0] - prev[0], p[1] - prev[1]); prev = p; }
    return { L, a, b, ...c };
  }

  /** Senkrecht: Seitenlinie = Weg ± half · Normale im Grundriss, Ableitung exakt aus der Krümmung. */
  function offsetForm(sp, sg, half) {
    const nOf = u => { const D = unit(sp.D(u)); return [D[1], -D[0]]; };
    return {
      P: u => { const p = sp.P(u), n = nOf(u); return [p[0] + sg * half * n[0], p[1] + sg * half * n[1]]; },
      D: u => { const d1 = sp.D(u), d2 = sp.D2(u), l = Math.hypot(d1[0], d1[1]), k = (d1[0] * d2[1] - d1[1] * d2[0]) / l ** 3; return [d1[0] * (1 + sg * half * k), d1[1] * (1 + sg * half * k)]; },
    };
  }

  // Außenfläche als Formel (senkrecht nur für die Rampen gebraucht, darum erst auf Abruf: g.outer())
  function outerForm() {
    // ── Außenfläche als Formel. Seitenriss außen = Hüllkurve des Profils im Abstand t (radial.js: offsetSmooth): je glattem Stück des Profils
    // der Versatz – Punkt z* mit z* − t·sin α(z*) = w, Höhe hp(z*) + t·cos α, Steigung hp′(z*) –, außen das Maximum der Stücke. Stücke: Throat
    // (eben, h = rt) bis flareStart, ohne Verrundung mit Knick dort (Kehllinie w_c, die Normale springt), Aufweitung bis zum Mund, dahinter
    // gerade verlängert (wie radial.js). Deckel höchstens hMouth/2 + t. Höhenregel: w = zF + r, r = |(x, z − zF)| am und hinter dem Fokus,
    // (z − zF) + |x| davor. ──
    const hp0 = sideProfile(d), tW = d.wall, zFoc = s.zFocus, capH = d.hMouth / 2 + tW, rT = d.rt;
    const z0F = flareStart(s), z1F = s.zApex, kinked = !d.fillet;
    const dhp0 = z => (hp0(z + 1e-5) - hp0(z - 1e-5)) / 2e-5;
    const m1F = (hp0(z1F - 1e-5) - hp0(z1F - 3e-5)) / 2e-5, h1F = hp0(z1F);   // Steigung am Mund (einseitig)
    const hp = z => z > z1F ? h1F + m1F * (z - z1F) : hp0(z);
    // Ableitung: am Mund einseitig rückwärts (dahinter die Gerade), am Knick flareStart einseitig vorwärts (die zentrale Differenz griffe
    // über den Knick und gäbe die halbe Steigung)
    const dhp = z => {
      if (z > z1F) return m1F;
      if (kinked && z > z0F && z - z0F < 1e-4) { const e = 1e-5; return (-3 * hp0(z) + 4 * hp0(z + e) - hp0(z + 2 * e)) / (2 * e); }
      return dhp0(z);
    };
    /** Versatz des Stücks [za, zb] (ohne Knick darin) bei w: [h, Steigung] oder null. */
    function branchAt(wv, za, zb) {
      const f = z => { const m = dhp(z); return z - tW * m / Math.hypot(1, m) - wv; };
      if (!(f(za) <= 0 && f(zb) >= 0)) return null;
      const z = bisect(f, za, zb), m = dhp(z);
      return [hp(z) + tW / Math.hypot(1, m), m];
    }
    const flatW = rT + tW, riseAt = wv => branchAt(wv, kinked ? z0F + 1e-9 : -1e4, 1e5);
    const solveW = (f, lo, hi, what) => {
      if (!(f(lo) < 0 && f(hi) > 0)) throw new Error(`Wandrippen: ${what} nicht gefunden`);
      return bisect(f, lo, hi);
    };
    const hRise = wv => { const r = riseAt(wv); return r ? r[0] : -Infinity; };
    const wCrease = kinked ? solveW(wv => hRise(wv) - flatW, z0F - 2 * tW, z0F, "Kehllinie") : null;
    const wCap = hRise(1e4) > capH ? solveW(wv => hRise(wv) - capH, wCrease ?? 0, 1e4, "Begrenzungslinie") : null;
    // runder Throat: Kehle ausgerundet (kehle.js). die Fläche ist dort glatt und ungeteilt, wenn sie davor beginnt (deckStart); sonst
    // beginnt sie am Übergang
    const bend = outerCrease(d), edges = [wCrease, wCap].filter(v => v !== null), creases = bend ? [...(!tilt && deckStart(d) === undefined ? [bend.wq] : []), ...(wCap !== null ? [wCap] : [])] : edges;   // gekippt zählen die Rundungen der Bezugsfläche (fillets)
    const kinds = [...(kinked ? ["throat"] : []), "rise", ...(wCap !== null ? ["cap"] : [])];
    function outerW(wv) {
      if (bend && wv > bend.wq && wv < bend.wb) return bend.at(wv);
      const kind = kinds[edges.filter(c => wv > c).length];
      if (kind === "throat") return [flatW, 0];
      if (kind === "cap") return [capH, 0];
      const r = riseAt(wv);
      if (!r) throw new Error(`Wandrippen: Außenfläche ohne Profilpunkt zu w = ${wv}`);
      return r;
    }
    // runder Throat: Regel und Grenze der Schale (shellPlan)
    const { zTurn, wDeck: wOf } = hasRounding(d.morph) ? shellPlan(d) : { zTurn: zFoc, wDeck: (x, z) => zFoc + (z >= zFoc ? Math.hypot(x, z - zFoc) : (z - zFoc) + Math.abs(x)) };
    // Grenzen der Verrundung im Seitenriss (und der Knick der Krümmung in der Klothoide), auf die Außenfläche versetzt wie in morph.js: glatt, aber
    // die Krümmung springt – gekippte Rippen drehen sich dort plötzlich anders (turnsIn)
    const fc = d.fillet?.kind === "clothoid" ? filletClothoidForm(d) : null;
    const turns = d.fillet ? [d.fillet.zT1, ...(fc ? [fc.P(fc.uKnick)[1]] : []), d.fillet.zT2].map(z => { const m = dhp(z); return z - tW * m / Math.hypot(1, m); }) : [];
    return { turns, tW, zFoc, zTurn, capH, rT, z0F, z1F, kinked, hp, dhp, flatW, riseAt, solveW, wCrease, wCap, creases, bend, outerW, wOf, h: (x, z) => outerW(wOf(x, z))[0] };
  }
  let outerMemo = null;
  // EMBED: so tief (lotrecht) reichen die senkrechten Rippen in die Wand; gekippt entsprechend DELTA entlang der Normalen
  const g = { tilt, log, curveOf, EMBED: d.wall / 2, formOf: rib => ribCurve(s, rib.form), nearest, outer: () => (outerMemo ??= outerForm()) };
  if (!tilt) {
    g.sideOf = (sp, sg, half) => offsetForm(sp, sg, half);
    return g;
  }
  const { turns, tW, zFoc, zTurn, capH, rT, z0F, z1F, kinked, hp, dhp, flatW, riseAt, solveW, wCrease, wCap, bend, outerW, wOf } = g.outer();


  // ── Bezugsfläche: Kreisbogen je Knicklinie, tangential an beide Seiten, Radius R = TILT_TURN / Knickwinkel. Das Werkzeug reicht entlang
  // der Normalen von LAM_LO bis LAM_HI (1 mm über die Schicht −δ … +H hinaus); eine Rundung darf es nicht falten: Kehle (nach innen)
  // R > LAM_HI, Ecke (nach außen) R > −LAM_LO – sonst wird R auf diese Grenze + 1 mm angehoben (log: angehoben). ──
  const DELTA = tW / 2, LAM_LO = -(DELTA + 1), LAM_HI = w.height + 1;
  const riseHM = wv => { const r = riseAt(wv); if (!r) throw new Error(`Wandrippen: Bezugsfläche ohne Profilpunkt zu w = ${wv}`); return r; };
  const fillets = [];
  // ist die Kehle der Außenfläche selbst weit genug ausgerundet, ist sie dort die Bezugsfläche: ohne Krümmungssprung, keine Linie teilt die Rippen
  const soft = !!bend && bend.R >= LAM_HI + 1;
  if (!soft && wCrease !== null) {   // Kehle: Kreis über der Fläche, tangential an die Throat-Ebene h = flatW und an die Aufweitung
    const psi = Math.atan(riseHM(wCrease)[1]), R0 = TILT_TURN / psi, R = Math.max(R0, LAM_HI + 1);
    const f = w2 => { const [h, m] = riseHM(w2); return h + R / Math.hypot(1, m) - (flatW + R); };
    const w2 = solveW(f, wCrease, wCrease + 4 * R * psi + 1, "Rundung der Kehle"), [, m2] = riseHM(w2), cw = w2 - R * m2 / Math.hypot(1, m2);
    fillets.push({ kind: "kehle", R, psi, a: cw, b: w2, cw, ch: flatW + R, sign: -1, raised: R > R0 });
  }
  if (wCap !== null) {   // Ecke: Kreis unter der Fläche, tangential an die Aufweitung und an die Begrenzung h = capH
    const psi = Math.atan(riseHM(wCap)[1]), R0 = TILT_TURN / psi, R = Math.max(R0, -LAM_LO + 1);
    const f = w2 => { const [h, m] = riseHM(w2); return h - R / Math.hypot(1, m) - (capH - R); };
    const w2 = solveW(f, wCap - 4 * R * psi - 1, wCap, "Rundung der Ecke"), [, m2] = riseHM(w2), cw = w2 + R * m2 / Math.hypot(1, m2);
    fillets.push({ kind: "ecke", R, psi, a: w2, b: cw, cw, ch: capH - R, sign: 1, raised: R > R0 });
  }
  log.bezugRundungen = fillets.map(f => ({ art: f.kind, R: +f.R.toFixed(3), angehoben: f.raised }));
  /** [h, dh/dw] der Bezugsfläche. */
  function refW(wv) {
    for (const f of fillets) if (wv > f.a && wv < f.b) {
      const dx = wv - f.cw, r = Math.sqrt(Math.max(0, f.R * f.R - dx * dx));
      return [f.ch + f.sign * r, -f.sign * dx / r];
    }
    return outerW(wv);
  }
  /** Bezugsfläche über (x, z): [h, ∂h/∂x, ∂h/∂z]. */
  function refSurf(x, z) {
    const round = z >= zTurn, wv = wOf(x, z), rr = wv - zFoc, [h, m] = refW(wv);
    return round ? [h, rr > 0 ? m * x / rr : 0, rr > 0 ? m * (z - zFoc) / rr : m] : [h, m * Math.sign(x), m];
  }
  const normalAt = (x, z) => { const [h, hx, hz] = refSurf(x, z); return { h, N: unit3([-hx, 1, -hz]), hx, hz }; };
  /** Quer zur Rippe in der Tangentialebene (nach +n wie der Versatz im Grundriss). */
  const Bof = (x, z, dx, dz) => {
    const { N, hx, hz } = normalAt(x, z), l = Math.hypot(dx, dz), tx = dx / l, tz = dz / l;
    return unit3(cross3(N, [tx, hx * tx + hz * tz, tz]));
  };
  /**
   * Gekippt: Seitenlinie = Draufsicht von P + sg·half·B auf der Bezugsfläche; jenseits des Bereichs (Verlängerung über den Rand) mit dem
   * Rahmen am Bereichsende geschoben – dort knickt sie (fitSplit teilt). Ableitung aus D, D2 an derselben Stelle.
   */
  function sideOf(sp, sg, half, range) {
    const clamp = u => Math.min(range[1], Math.max(range[0], u));
    // Stellen in (a, b), an denen die Mitte eine der Höhenlinien ws kreuzt
    const crossed = (ws, a, b) => ws.flatMap(wb => {
      const f = u => { const [x, z] = sp.P(clamp(u)); return wOf(x, z) - wb; }, n = 400, out = [];
      for (let i = 0; i < n; i++) { const u0 = a + (b - a) * i / n, u1 = a + (b - a) * (i + 1) / n; if (f(u0) * f(u1) <= 0 && f(u0) !== 0) out.push(bisect(f, u0, u1)); }
      return out;
    });
    return {
      range,
      // Gerade der Seitenfläche (rippenseiten.js): aus dem Rahmen der Rippenmitte; hinter dem Bereich mit dem Rahmen an dessen Ende
      rule: u => { const c = clamp(u), f = frame(sp, c), q = c === u ? f.P : (([x, z]) => [x, refSurf(x, z)[0], z])(sp.P(u)); return { E: q.map((v, k) => v + sg * half * f.B[k]), N: f.N }; },
      // Stellen im Bereich (a, b), an denen die Drehung der Richtung springt: die Mitte kreuzt eine dieser Linien
      cuts: (a, b) => crossed(fillets.flatMap(f => [f.a, f.b]), a, b),
      // Grenze der Verrundung im Seitenriss zwischen a und b? Dort nicht teilen: die Schale hat auf dieser Linie selbst eine Kante, die Teilung lag am Fuß
      // der Seite 0,04 mm daneben (die Mitte kreuzt an anderer Stelle als die Seite) – das Vereinen verschluckte die Kante dazwischen (2026-12-25)
      turnsIn: (a, b) => crossed(turns, a, b).length > 0,
      P: u => { const c = clamp(u), p = sp.P(c), D = sp.D(c), Bv = Bof(p[0], p[1], D[0], D[1]), q = sp.P(u); return [q[0] + sg * half * Bv[0], q[1] + sg * half * Bv[2]]; },
      D: u => {
        const D = sp.D(u);
        if (u < range[0] || u > range[1]) return D;
        const p = sp.P(u), D2 = sp.D2(u), e = 1e-5, a = Bof(p[0] - e * D[0], p[1] - e * D[1], D[0] - e * D2[0], D[1] - e * D2[1]), b = Bof(p[0] + e * D[0], p[1] + e * D[1], D[0] + e * D2[0], D[1] + e * D2[1]);
        return [D[0] + sg * half * (b[0] - a[0]) / (2 * e), D[1] + sg * half * (b[2] - a[2]) / (2 * e)];
      },
    };
  }
  /** Rahmen am Weg auf der Bezugsfläche: Fußpunkt P, Normale N, quer B. */
  const frame = (c2, tt) => {
    const [x, z] = c2.P(tt), D = c2.D(tt), { h, N } = normalAt(x, z);
    return { P: [x, h, z], N, B: Bof(x, z, D[0], D[1]) };
  };
  /** Punkt (x, z) der Draufsicht entlang der Normalen um λ gehoben. */
  const lift = (x, z, lam) => { const { h, N } = normalAt(x, z); return [x + lam * N[0], h + lam * N[1], z + lam * N[2]]; };
  /**
   * Querlage vq im Rahmen f (Mitte der Rippe): wo die Gerade P + vq·B + μ·N die Höhe λ über der Bezugsfläche erreicht (Oberseite der Schicht λ = H,
   * Unterseite −δ, Fläche selbst 0). @returns {{ p: Punkt, mu, x, z: Fuß des Lots }}
   */
  const onLine = (f, vq, lam) => {
    let x = f.P[0] + vq * f.B[0], z = f.P[2] + vq * f.B[2], mu = lam, last = Infinity;
    const E = f.P.map((v, k) => v + vq * f.B[k]), h = 1e-4, at = m => E.map((v, k) => v + m * f.N[k]);
    if (vq === 0) return { p: at(lam), mu, x, z };
    for (let i = 0; i < 40; i++) {
      const L = lift(x, z, lam), F = at(mu).map((v, k) => v - L[k]), e = Math.hypot(...F);
      if (e < EPS_FORM / 100 && e >= last / 2 || e === 0) return { p: at(mu), mu, x, z };
      last = e;
      const cx = lift(x + h, z, lam).map((v, k) => (v - L[k]) / h), cz = lift(x, z + h, lam).map((v, k) => (v - L[k]) / h), n = f.N.map(v => -v);
      const det = (a, b, c) => a[0] * (b[1] * c[2] - b[2] * c[1]) - b[0] * (a[1] * c[2] - a[2] * c[1]) + c[0] * (a[1] * b[2] - a[2] * b[1]), D = det(cx, cz, n);
      x += det(F, cz, n) / D; z += det(cx, F, n) / D; mu += det(cx, cz, F) / D;
    }
    throw new Error("Wandrippen: Höhe über der Bezugsfläche an der Rippenseite nicht gefunden (nicht abgedeckt)");
  };
  Object.assign(g, { sideOf, frame, lift, onLine, refSurf, wOf, zFoc, zTurn, fillets, DELTA, LAM_LO, LAM_HI, capH, tW, rT, hp, dhp, kinked, z0F, z1F, wCap, bend });
  return g;
}

/**
 * Mundfläche ohne Nähte: Rand der Schale und Enden der Rippen liegen auf demselben Zylinder (Mundbogen), das Vereinen lässt ihre Grenzen als Kanten stehen. An
 * der Ecke eines Rippenendes trafen sich so vier Kanten statt drei, NX konnte sie nicht gemeinsam verrunden (Befund 2026-12-31). Zusammenhängende Teilflächen
 * werden durch eine Fläche ersetzt, die Randkanten bleiben dieselben, der Körper bleibt ohne Nähen geschlossen (wie joinTops, oberseiten.js).
 * ShapeUpgrade_UnifySameDomain ließ hier 28 bis 46 von 116 Nähten stehen.
 */
function oneMouth(kit, S, body, s) {
  const { oc, parts } = kit, edgesOf = f => parts(f, "TopAbs_EDGE").map(e => oc.TopoDS.Edge(e));
  const onMouth = f => freeing(tmp => {
    const a = tmp(new oc.BRepAdaptor_Surface(f, true));
    if (a.GetType() !== "GeomAbs_Cylinder") return false;
    const c = tmp(a.Cylinder()), axis = tmp(c.Axis()), p = tmp(axis.Location()), n = tmp(axis.Direction());
    return Math.abs(c.Radius() - s.arcR) < 1e-6 && Math.abs(Math.abs(n.Y()) - 1) < 1e-9 && Math.hypot(p.X(), p.Z() - s.zFocus) < 1e-6;
  });
  // ein geschlossener Hohlraum ist eine eigene Schale: eine gerade Querrippe am Throat-Flansch lehnt sich außen an ihn und schließt dahinter einen ein
  // (51 mm³ je Seite, 2027-01-01). Die Mundfläche liegt in der äußeren, die übrigen bleiben, wie sie sind
  const shells = parts(body, "TopAbs_SHELL"), outer = shells.filter(h => parts(h, "TopAbs_FACE").some(f => onMouth(oc.TopoDS.Face(f))));
  if (!outer.length) return body;
  if (outer.length > 1) throw new Error("Wandrippen: Mundfläche in mehreren Schalen");
  const faces = parts(outer[0], "TopAbs_FACE").map(f => oc.TopoDS.Face(f)), rest = faces.map((f, i) => i).filter(i => onMouth(faces[i])).map(i => ({ i, edges: edgesOf(faces[i]) }));
  const gone = new Set(), made = [];
  while (rest.length) {
    const group = [rest.shift()];
    for (let k = 0; k < group.length; k++) for (let j = rest.length - 1; j >= 0; j--) if (rest[j].edges.some(e => group[k].edges.some(o => o.IsSame(e)))) group.push(...rest.splice(j, 1));
    if (group.length < 2) continue;
    const all = group.flatMap(g => g.edges), rim = all.filter((e, i) => !all.some((o, j) => j !== i && o.IsSame(e)));
    let face = S.onMouth(s.zFocus, s.arcR, rim);
    // dieselben Kanten, derselbe Flächeninhalt: sonst fehlt eine Teilfläche oder der Rand ist verkehrt herum
    const own = edgesOf(face), twin = own.find(e => e.IsSame(rim[0])), area = kit.areaOf(face), before = group.reduce((a, g) => a + kit.areaOf(faces[g.i]), 0);
    if (own.length !== rim.length || !own.every(e => rim.some(r => r.IsSame(e))) || Math.abs(area / before - 1) > 1e-5) throw new Error(`Wandrippen: Mundfläche nicht als eine Fläche (${group.length} Teile, ${own.length} statt ${rim.length} Kanten, ${area.toFixed(3)} statt ${before.toFixed(3)} mm²)`);
    if (!twin.IsEqual(rim[0])) face = oc.TopoDS.Face(face.Reversed());
    group.forEach(g => gone.add(g.i));
    made.push(face);
  }
  if (!made.length) return body;
  const b = new oc.TopoDS_Builder(), shell = new oc.TopoDS_Shell();
  b.MakeShell(shell);
  for (const f of [...faces.filter((_, i) => !gone.has(i)), ...made]) b.Add(shell, f);
  const out = kit.volumeOf(new oc.BRepBuilderAPI_MakeSolid(shell).Solid()) < 0 ? oc.TopoDS.Shell(shell.Reversed()) : shell, solid = new oc.BRepBuilderAPI_MakeSolid(out);
  for (const h of shells) if (h !== outer[0]) solid.Add(oc.TopoDS.Shell(h));
  return solid.Solid();
}

/** Throat-Ebene z = 0 ohne Nähte: Stirn der Schale und Enden der Rippen. Nur Kanten zwischen zwei Flächen dieser Ebene fallen weg, alle anderen sind gesperrt. */
function oneThroat(kit, body) {
  const { oc, parts } = kit;
  const inPlane = f => new oc.BRepAdaptor_Surface(oc.TopoDS.Face(f), true).GetType() === "GeomAbs_Plane" && parts(f, "TopAbs_VERTEX").every(v => Math.abs(oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)).Z()) < 1e-6);
  const seams = shape => { const es = parts(shape, "TopAbs_FACE").filter(inPlane).flatMap(f => parts(f, "TopAbs_EDGE")); return es.filter((e, i) => es.some((o, j) => j !== i && o.IsSame(e))); };
  const inner = seams(body);
  if (!inner.length) return body;
  const u = new oc.ShapeUpgrade_UnifySameDomain(body, false, true, false);
  for (const e of parts(body, "TopAbs_EDGE")) if (!inner.some(o => o.IsSame(e))) u.KeepShape(e);
  u.Build();
  const out = u.Shape(), left = seams(out).length;
  if (left) throw new Error(`Wandrippen: ${left} von ${inner.length} Nähten in der Throat-Ebene bleiben`);
  return out;
}

/**
 * Wandrippen an die Schale bauen.
 * @param kit   createKit(oc)
 * @param d     brepInput(exportDesign(…)) mit wallRibs (wallRibsCovered)
 * @param body  Körper bis hierher (Schale, ggf. mit Throat-Flansch und Stützrippen)
 * @param deck  aus buildRadial: { plan (Draufsicht außen, ebene Fläche), outerHeight(), heightOf(Kanten, a0, a1), shell (Schale ohne Flansch) }
 * @param air   Luft (wird nach dem Vereinen abgezogen)
 * @returns {{ body, log }}
 */
export function withWallRibs(kit, d0, body, deck, air) {
  const { oc, segment, faceOfAny, fitForm, cut, common, fuse } = kit;
  const S = createSurfaces(kit), G = deckGeometry(d0), d = ribsAtBosses(d0, G), w = d.wallRibs, { curveOf, sideOf } = G, tilt = G.tilt;
  const log = { gekippt: tilt, rippen: w.ribs.length, zylinder: w.bosses.length, ...G.log };
  const memMB = () => +(oc.wasmMemory.buffer.byteLength / 1e6).toFixed(0);
  log.speicher = { beginn: memMB() };
  step("Wandrippen: Grundriss");
  const box = (x0, y0, z0, x1, y1, z1) => new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(x0, y0, z0), new oc.gp_Pnt(x1, y1, z1)).Shape();
  const trsf = set => { const tr = new oc.gp_Trsf(); set(tr); return tr; };
  const apply = (shape, tr) => new oc.BRepBuilderAPI_Transform(shape, tr, true, false).Shape();
  const moveY = (shape, dy) => apply(shape, trsf(tr => tr.SetTranslation(new oc.gp_Vec(0, dy, 0))));
  const mirrorY = shape => apply(shape, trsf(tr => tr.SetMirror(new oc.gp_Ax2(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(0, 1, 0)))));
  const prism = (face, v) => new oc.BRepPrimAPI_MakePrism(face, new oc.gp_Vec(...v), false, true).Shape();
  const upright = face => prism(moveY(face, -B), [0, 2 * B, 0]);
  const unify = (shape, concat = true) => { const u = new oc.ShapeUpgrade_UnifySameDomain(shape, true, true, concat); u.Build(); return u.Shape(); };
  // Grundfläche des Deckels: Draufsicht außen ab der Throat-Ebene (dahinter liegt noch Schale, aber kein Deckel)
  const planOuter = common(deck.plan, box(-B, -1, 0, B, 1, B));
  const half = w.thickness / 2, H = w.height;

  // ── Kanten des Grundrisses. Gekippt knickt eine Seitenlinie an den Enden des Bereichs (dahinter eingefrorener Rahmen): dort in glatte
  // Stücke teilen. srcForms: Formel und Parameterbereich je angepasster Kante – die Seitenflächen des Werkzeugs werden aus der Formel
  // gehoben, nicht aus der Näherung. ──
  const srcForms = [];
  const fitOne = (form, a, b, p0, p1) => {
    srcForms.push({ form, a, b });
    const f = fitForm(form, a, b, EPS_FORM, { p0, p1 });
    log.pfadAnpassung = Math.max(log.pfadAnpassung ?? 0, f.maxDev);
    return f.edge;
  };
  const fitSplit = (form, a, b, p0 = form.P(a), p1 = form.P(b)) => {
    const cuts = (form.range ?? []).filter(r => r > a + 1e-9 * (b - a) && r < b - 1e-9 * (b - a));
    const ts = [a, ...cuts, b], ps = [p0, ...cuts.map(form.P), p1];
    return ts.slice(0, -1).map((t, k) => fitOne(form, t, ts[k + 1], ps[k], ps[k + 1]));
  };
  const capFace = (r0, r1) => { srcForms.push({ form: capForm(r0, r1), a: 0, b: 1 }); };   // gerade Stirn quer zur Rippe
  const cap = (p, m, u) => { if (tilt) capFace(p.rule(u), m.rule(u)); };
  function footprint(rib) {
    const sp = curveOf(rib), fl = sideOf(sp, 1, half, rib.range), fr = sideOf(sp, -1, half, rib.range);
    const l0 = fl.P(sp.a), l1 = fl.P(sp.b), r0 = fr.P(sp.a), r1 = fr.P(sp.b);
    cap(fl, fr, sp.a); cap(fl, fr, sp.b);
    return faceOfAny([...fitSplit(fl, sp.a, sp.b, l0, l1), segment(l1, r1), ...fitSplit(fr, sp.a, sp.b, r0, r1), segment(r0, l0)]);
  }

  // ── Teilung: Stamm und seine Äste (rib.trunk), die 1 mm vor dem Stammende auf dessen Weg beginnen (wall-ribs.js: SPLIT_OVERLAP). Statt die
  // tangential überlappenden Grundrisse zu vereinen (fast deckungsgleiche Ränder: das Vereinen hinterließ Splitter), wird der Umriss
  // konstruiert: Stammseiten bis zum Teilungspunkt, außen die Seiten der äußeren Äste, dazwischen je Paar benachbarter Äste der Zwickel,
  // wo sich ihre Innenseiten schneiden. ──
  function forkFace(trunk, branches) {
    const ts = curveOf(trunk), TE = ts.P(ts.b), nT = (D => [D[1], -D[0]])(unit(ts.D(ts.b)));
    const tp = sideOf(ts, 1, half, trunk.range), tm = sideOf(ts, -1, half, trunk.range), tpE = tp.P(ts.b), tmE = tm.P(ts.b);
    // Äste, geordnet von der −n- zur +n-Seite des Stamms (Lage des Astendes); Formel des Asts: t < 0 auf dem Stamm, t = 0 Teilungspunkt
    const br = branches.map(rib => {
      const sp = curveOf(rib), e = sp.P(sp.b);
      log.astAnsatz = Math.max(log.astAnsatz ?? 0, Math.hypot(...sp.P(0).map((x, k) => x - TE[k])));
      return { rib, sp, u0: 0, p: sideOf(sp, 1, half, rib.range), m: sideOf(sp, -1, half, rib.range), c: (e[0] - TE[0]) * nT[0] + (e[1] - TE[1]) * nT[1] };
    }).sort((x, y) => x.c - y.c);
    // Schnitt der Kurven F (u ∈ [fa, fb]) und G (v ∈ [ga, gb]): Abstand von F(u) zu G entlang der Normalen von G, Vorzeichenwechsel
    const meet = (F, [fa, fb], Gc, [ga, gb], dir, what) => {
      const side = u => { const X = F.P(u), v = nearest(Gc, X, ga, gb), Y = Gc.P(v), D = unit(dir(v)); return [(X[0] - Y[0]) * D[1] - (X[1] - Y[1]) * D[0], v]; };
      const N = 400, U = i => fa + (fb - fa) * i / N;
      let prev = side(U(0))[0];
      for (let i = 1; i <= N; i++) {
        const cur = side(U(i))[0];
        if ((cur < 0) !== (prev < 0)) {
          const ua = bisect(u => side(u)[0], U(i - 1), U(i), 80), ub = side(ua)[1];
          log.schnittLuecke = Math.max(log.schnittLuecke ?? 0, Math.hypot(...F.P(ua).map((x, k) => x - Gc.P(ub)[k])));
          return { ua, ub, X: F.P(ua) };
        }
        prev = cur;
      }
      throw new Error(`Wandrippen: Teilung ${trunk.id}: ${what} schneiden sich nicht`);
    };
    const crotch = (A, Bb) => meet(A.p, [A.u0, A.sp.b], Bb.m, [Bb.u0, Bb.sp.b], Bb.sp.D, `Innenseiten von ${A.rib.id} und ${Bb.rib.id}`);
    // Stoß von Stammseite und Astseite: glatt (gleicher Punkt) oder Knick zu dieser Seite hin (Schnitt); ein Knick von der Seite weg
    // bräuchte einen Kreisbogen um den Teilungspunkt (nicht gebaut: wirft, der Export nimmt das Netz)
    const joint = (Sd, SE, A, Ad, what) => {
      if (Math.hypot(...Ad.P(A.u0).map((x, k) => x - SE[k])) < 1e-9) return { ut: ts.b, ub: A.u0, X: SE };
      const r = meet(Ad, [A.u0, A.u0 + 0.2 * (A.sp.b - A.u0)], Sd, [ts.b - 0.2 * (ts.b - ts.a), ts.b], ts.D, `${what} (Knick)`);
      if (!(r.ub < ts.b - 1e-9 * (ts.b - ts.a))) throw new Error(`Wandrippen: Teilung ${trunk.id}: ${what}: Knick von der Seite weg nicht gebaut`);
      return { ut: r.ub, ub: r.ua, X: r.X };
    };
    const edges = [], first = br[0], last = br.at(-1);
    const jm = joint(tm, tmE, first, first.m, `Stamm − / ${first.rib.id} −`), jp = joint(tp, tpE, last, last.p, `Stamm + / ${last.rib.id} +`);
    edges.push(...fitSplit(tm, ts.a, jm.ut, tm.P(ts.a), jm.X));
    edges.push(...fitSplit(first.m, jm.ub, first.sp.b, jm.X, first.m.P(first.sp.b)));
    for (let i = 0; i < br.length; i++) {
      const A = br[i];
      edges.push(segment(A.m.P(A.sp.b), A.p.P(A.sp.b)));   // Endkappe
      cap(A.p, A.m, A.sp.b);
      if (i + 1 < br.length) {
        const Bb = br[i + 1], cr = crotch(A, Bb);
        edges.push(...fitSplit(A.p, cr.ua, A.sp.b, cr.X, A.p.P(A.sp.b)));
        edges.push(...fitSplit(Bb.m, cr.ub, Bb.sp.b, cr.X, Bb.m.P(Bb.sp.b)));
      }
    }
    edges.push(...fitSplit(last.p, jp.ub, last.sp.b, jp.X, last.p.P(last.sp.b)));
    edges.push(...fitSplit(tp, ts.a, jp.ut, tp.P(ts.a), jp.X));
    edges.push(segment(tp.P(ts.a), tm.P(ts.a)));   // Anfangskappe
    cap(tp, tm, ts.a);
    return faceOfAny(edges);
  }

  // ── Grundriss aller Rippen: Teilungen, dann die übrigen Stücke, in 2D vereint ──
  const used = new Set(), forks = [];
  for (const tr of w.ribs.filter(r => !r.trunk)) {
    // Äste, die am Ende dieses Stammstücks ansetzen: Beginn auf dem Stamm (t < 0), Stammstück endet am Teilungspunkt
    const brs = w.ribs.filter(r => r.trunk === tr.id && r.range[0] < 0 && Math.abs(tr.range[1] - r.form.zs) <= 1e-9 * Math.max(1, Math.abs(r.form.zs)));
    if (!brs.length) continue;
    forks.push([tr, brs]); used.add(tr); brs.forEach(b => used.add(b));
  }
  log.teilungen = forks.map(([tr, brs]) => `${tr.id}:${brs.map(b => b.id).join("+")}`);
  let plan = null;
  const footOf = new Map();   // Grundriss je Rippenstück (Teilung: der gemeinsame Umriss) – für die Rampen (wandrippen-rampen.js)
  for (const [tr, brs] of forks) { const f = forkFace(tr, brs); [tr, ...brs].forEach(r => footOf.set(r, f)); plan = plan ? fuse(plan, f) : f; }
  for (const rib of w.ribs.filter(r => !used.has(r))) { const f = footprint(rib); footOf.set(rib, f); plan = plan ? fuse(plan, f) : f; }
  log.speicher.grundriss = memMB();
  step(`Wandrippen: Rippen (${tilt ? "gekippt" : "senkrecht"})`);

  let ribs = null, capped = false;   // capped: Bauhöhe schon in den Rippen
  const rounds = plan ? roundEnds(d, G) : [];   // Enden der Querrippen auf der gerundeten Außenkante
  if (!plan) { /* nur Seitenrippen */ } else if (!tilt) {
    // ── senkrecht: Schicht von G.EMBED unter der Außenfläche bis H darüber, über dem beschnittenen Grundriss. Unten in der Wand, nicht bis zur
    // Achse: sonst bildet sich beim Abziehen der Luft jeder Rippenumriss auf der Innenwand ab (bis 2026-12-23: 390 statt rund 100 Flächen,
    // Streifen von 0,2 mm – in CAD nicht zu verrunden) ──
    // Körper unter der Außenfläche + H (morph.js, ribTop), er begrenzt den Grundriss selbst
    const ramped = rounds.length > 0 || ["long", "cross"].some(k => w.ramps[k].start > 0 || w.ramps[k].end > 0);
    if (deck.ribTop && !ramped) ribs = cut(common(deck.ribTop(H), upright(unify(plan))), deck.ribTop(-G.EMBED));
    plan = unify(common(plan, planOuter));
    // steht neben den Enden auf der Rundung noch eine Rippe auf ihr (Längsrippe am Throat bei dünner Wand): Körper, der ihr folgt
    const ends = new Set(rounds.map(X => X.rib)), over = rounds.length > 0 && hasRounding(d.morph) && w.ribs.some(r => !ends.has(r) && onRounding(d, G, roundingTouched(shellPlan(d)))(r));
    const top = ribs ? null : over ? cut(deck.ribTop(H), deck.ribTop(-G.EMBED)) : cut(moveY(deck.outerHeight(), H), moveY(deck.outerHeight(), -G.EMBED));
    if (ramped) {   // Rampen: wandrippen-rampen.js
      const r = withDeckRamps(kit, S, d, G, { top, rounds, box, plan, planOuter, upright, rimEnds: rib => rib.rim ?? [false, false], rimExt: RIM_EXT, footOf: rib => footOf.get(rib), unify });
      ribs = r.ribs; capped = r.capped; Object.assign(log, r.log);
    } else ribs ??= common(top, upright(plan));
  } else if (rounds.length || ["long", "cross"].some(k => w.ramps[k].start > 0 || w.ramps[k].end > 0)) {
    const r = withDeckRamps(kit, S, d, G, { tilt: true, rounds, box, layer: tiltLayer(), tool: tiltTool, plan, planOuter, upright, rimEnds: rib => rib.rim ?? [false, false], rimExt: RIM_EXT, footOf: rib => footOf.get(rib), unify, capFace });
    ribs = r.ribs; capped = r.capped; Object.assign(log, r.log);
  } else {
    ribs = common(tiltLayer(), tiltTool());
  }
  log.speicher.rippen = memMB();
  step("Wandrippen: Zylinder, an die Schale vereinen");

  // ── Schicht von −δ bis +H entlang der Normalen der Außenfläche. Seitenriss: Versatz des Profils um t + H (oben) bzw. t − δ (unten), am
  // Knick flareStart (ohne Verrundung) die Gerade des Throats bis zum Schnitt mit dem Versatz der Aufweitung; oben an der Begrenzung
  // hMouth/2 + t (nach außen gewölbte Ecke C) der Kreisbogen vom Radius H um C, dann eben. Höhenkörper wie die Schale (radial.js). ──
  function layerChain(T, withCap) {
    const { hp, dhp, kinked, z0F, z1F, rT, tW, capH, wCap, bend } = G, Tb = T - tW, soft = !!bend && bend.R > Tb + 1, softFrom = soft ? Math.min(deckStart(d)?.w ?? bend.wq, bend.wq) : 0;
    const ang = z => { const m = dhp(z), l = Math.hypot(1, m); return [m / l, 1 / l]; };   // [sin α, cos α]
    const off = z => { const [sn, cs] = ang(z); return [hp(z) + T * cs, z - T * sn]; };
    const offD = z => { const e = 1e-4, a = off(z - e), b = off(z + e); return [(b[0] - a[0]) / (2 * e), (b[1] - a[1]) / (2 * e)]; };
    const zFront = -(Math.hypot(d.s.xMouth, d.s.zMouth) + d.s.arcR + d.hMouth + tW), zEnd = z1F + 2 * tW + 60;
    const edges = [];
    let zStart = zFront, a0 = [hp(zFront) + T, zFront];
    if (soft) {
      // Kehle der Außenfläche ausgerundet (kehle.js): ebenes Stück ab w0 (deckStart: abseits der Querrippen), Übergang und Aufweitung als ein Zug (fit unten)
      zStart = bend.zq; a0 = [rT + T, zFront];
      edges.push(segment(a0, [rT + T, softFrom]));
    } else if (kinked) {
      // Schnitt Throat-Gerade u = rT + T mit dem Versatz der Aufweitung (zur Versatzseite geknickt: Ecke)
      const lo = z0F + 1e-7, hi = z0F + 4 * T;
      if (!(off(lo)[0] < rT + T && off(hi)[0] > rT + T)) throw new Error(`Wandrippen: Schicht: Kehle bei T ${T} nicht gefunden`);
      zStart = bisect(z => off(z)[0] - (rT + T), lo, hi);
      a0 = [rT + T, zFront];
      edges.push(segment(a0, [rT + T, off(zStart)[1]]));
    }
    // Ende der Aufweitung: an der Ecke C (Profilpunkt der Begrenzungslinie) oder weit hinter dem Mund
    const zc = withCap && wCap !== null ? bisect(z => z - tW * ang(z)[0] - wCap, z0F + 1e-7, 1e5, 200) : null;
    const zR = zc ?? zEnd, Pk = kinked ? [rT + T, off(zStart)[1]] : off(zStart);
    // Zug über den Übergang: u bis ub nach w (der Versatz um Tb entlang der Normalen), dahinter der Profilpunkt z
    const ub = zStart, ua = ub - (soft ? bend.wb - softFrom : 0), chain = {
      P: u => { if (u >= ub) return off(u); const w = softFrom + u - ua, [h, m] = w > bend.wq ? bend.at(w) : [bend.P, 0], n = 1 / Math.hypot(1, m); return [h + Tb * n, w - Tb * m * n]; },
      D: u => u >= ub ? offD(u) : [softFrom + u - ua > bend.wq ? bend.at(softFrom + u - ua)[1] : 0, 1],
    };
    const fit = soft ? fitForm(chain, ua, zR, EPS_FORM, { knots: [ua + bend.wq - softFrom, ub] }) : fitForm({ P: off, D: offD }, zStart, zR, EPS_FORM, { p0: Pk });
    log.schichtAnpassung = Math.max(log.schichtAnpassung ?? 0, fit.maxDev);
    edges.push(fit.edge);
    let a1 = off(zR);
    if (zc !== null) {
      const C = [capH, wCap], Hl = T - tW, [sn, cs] = ang(zc), m = Math.atan2(-sn, cs) / 2;   // Mitte zwischen Normale der Aufweitung und senkrecht
      const top = [capH + Hl, wCap];
      edges.push(kit.arcEdge(a1, [C[0] + Hl * Math.cos(m), C[1] + Hl * Math.sin(m)], top));
      edges.push(segment(top, [capH + Hl, zEnd + 50]));
      a1 = [capH + Hl, zEnd + 50];
    }
    return { edges, a0, a1 };
  }
  function tiltLayer() {
    const topC = layerChain(G.tW + H, true), botC = layerChain(G.tW - G.DELTA, false);
    const topB = deck.heightOf(topC.edges, topC.a0, topC.a1);
    const botB = common(deck.heightOf(botC.edges, botC.a0, botC.a1), box(-B, -(G.capH - G.DELTA), -B, B, G.capH - G.DELTA, B));
    const layer = common(cut(common(topB, box(-B, 0, -B, B, B, B)), botB), upright(planOuter));
    log.speicher.schicht = memMB();
    return layer;
  }

  // ── Gekippt: Werkzeug aus den Umrisskanten des Grundrisses (Fußlinien), je Kante gehoben und entlang der Normalen der Bezugsfläche
  // ausgezogen; stoßen zwei Kanten zusammen, teilen ihre Flächen dieselbe Gerade (gleicher Fußpunkt) ──
  function tiltTool(pl = plan) {
    // nur der Umriss: Kanten, die genau eine Teilfläche des Grundrisses begrenzen (innere Kanten zwischen Teilflächen würden die Rippe
    // zerschneiden); ohne Verketten von B-Splines (verkettete Stücke verschiedener Anpassungen hätten an der Naht einen Knick)
    const pu = unify(pl, false), cnt = [];
    for (const fc of kit.parts(pu, "TopAbs_FACE")) {
      const own = [];
      for (const e of kit.parts(fc, "TopAbs_EDGE")) if (!own.some(o => o.IsSame(e))) own.push(e);
      for (const e of own) { const k = cnt.find(c => c.e.IsSame(e)); if (k) k.n++; else cnt.push({ e, n: 1 }); }
    }
    const edgesP = cnt.filter(c => c.n === 1).map(c => c.e);
    const adaptor = e => new oc.BRepAdaptor_Curve(oc.TopoDS.Edge(e));
    // zu geschlossenen Schleifen verketten: Endpunkte derselben Ecke des Umrisses (aus derselben Fläche, gleich bis auf Rundung)
    const ends = e => { const ac = adaptor(e), a = ac.Value(ac.FirstParameter()), b = ac.Value(ac.LastParameter()); return [[a.X(), a.Z()], [b.X(), b.Z()]]; };
    const same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
    const rest = edgesP.map(e => ({ e, ends: ends(e) })), loops = [];
    while (rest.length) {
      const loop = [rest.shift()];
      let tip = loop[0].ends[1];
      while (!same(tip, loop[0].ends[0])) {
        const i = rest.findIndex(r => same(r.ends[0], tip) || same(r.ends[1], tip));
        if (i < 0) throw new Error("Wandrippen: Umriss des Grundrisses nicht geschlossen");
        const r = rest.splice(i, 1)[0];
        tip = same(r.ends[0], tip) ? r.ends[1] : r.ends[0];
        loop.push(r);
      }
      loops.push(loop);
    }
    // Loch = Schleife in ungerader Tiefe: ein Punkt von ihr liegt in einer ungeraden Zahl anderer Schleifen (Punkt im Vieleck aus den Kanten,
    // je Kante 41 Punkte; die Schleifen schneiden sich nicht und liegen mindestens eine Rippendicke auseinander). Früher: Kasten in Kasten –
    // erklärte ein von einer Rampe abgetrenntes Rippenstück im Kasten des übrigen Netzes zum Loch; dann (2026-12-21) innere Ränder einer
    // Fläche – die Felder einer Teilung umschließen erst mehrere Teilflächen gemeinsam, keines wurde Loch, alle gefüllt (gemessen 2026-12-22)
    // Kanten in der Laufrichtung der Schleife (beim Verketten wird jede in der Richtung genommen, die an die Spitze passt)
    const polyOf = loop => {
      let tip = loop[0].ends[0];
      return loop.flatMap(r => {
        const ac = adaptor(r.e), f0 = ac.FirstParameter(), f1 = ac.LastParameter(), fwd = same(r.ends[0], tip);
        tip = fwd ? r.ends[1] : r.ends[0];
        return Array.from({ length: 41 }, (_, i) => { const p = ac.Value(fwd ? f0 + (f1 - f0) * i / 40 : f1 - (f1 - f0) * i / 40); return [p.X(), p.Z()]; });
      });
    };
    const polys = loops.map(polyOf);
    const inPoly = ([x, z], poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
    const isHole = polys.map((pi, i) => polys.filter((pj, j) => j !== i && inPoly(pi[0], pj)).length % 2 === 1);
    Object.assign(log, { fusslinien: edgesP.length, schleifen: loops.length, loecher: isHole.filter(Boolean).length });

    // Werkzeug je Schleife: jede Kante unten senkrecht von yLo bis zur Seitenfläche bei λ = LAM_LO, diese (rippenseiten.js) bis λ = LAM_HI, oben
    // senkrecht bis yHi (beides außerhalb der Schicht); ebene Deckel. Löcher ragen 5 mm weiter (keine gemeinsamen Ebenen beim Abziehen).
    // Abschnitte, wo die Rippenmitte in eine Rundung der Bezugsfläche ein- oder austritt (dort springt die Krümmung). An den Ecken teilen
    // benachbarte Flächen ihre Schnittkurve; alle Kanten einer Schleife in einer Anpassung, damit sie dort dasselbe Gitter haben.
    const toolOf = (loop, grow) => {
      const yLo = -50 - grow, yHi = G.capH + H + 50 + grow;
      let tip = loop[0].ends[0];
      const es = loop.map(({ e, ends: en }) => {
        const ac = adaptor(e), f0 = ac.FirstParameter(), f1 = ac.LastParameter(), fwd = same(en[0], tip);
        tip = fwd ? en[1] : en[0];
        const Qe = u => { const p = ac.Value(fwd ? f0 + (f1 - f0) * u : f1 - (f1 - f0) * u); return [p.X(), p.Z()]; };
        // Formel der Kante: Quelle, deren Kurve Anfang, Mitte und Ende trifft
        const A = Qe(0), M = Qe(0.5), Bp = Qe(1);
        const src = srcForms.map(sf => {
          const lo2 = Math.min(sf.a, sf.b), hi2 = Math.max(sf.a, sf.b), ua = nearest(sf.form, A, lo2, hi2), ub = nearest(sf.form, Bp, lo2, hi2), um = nearest(sf.form, M, lo2, hi2);
          const dev = Math.max(...[[A, ua], [Bp, ub], [M, um]].map(([X, uu]) => Math.hypot(...sf.form.P(uu).map((v, k) => v - X[k]))));
          return { form: sf.form, ua, ub, dev };
        }).sort((x, y) => x.dev - y.dev)[0];
        // die Kante ist die Anpassung einer Formel (≤ EPS_FORM) oder ein Stück davon nach dem Beschneiden: 10·EPS_FORM trennt das von
        // einer fremden Formel (die liegt mindestens eine Rippendicke entfernt)
        if (!(src?.dev <= 10 * EPS_FORM)) throw new Error(`Wandrippen: Umrisskante ohne Formel (Abstand ${src?.dev}, von x ${A[0].toFixed(2)}, z ${A[1].toFixed(2)} nach x ${Bp[0].toFixed(2)}, z ${Bp[1].toFixed(2)})`);
        log.kanteFormel = Math.max(log.kanteFormel ?? 0, src.dev);
        return src;
      });
      const lamAt = v => G.LAM_LO + (G.LAM_HI - G.LAM_LO) * v, n = es.length;
      const corners = es.map((A, i) => { const Bq = es[(i + 1) % n]; return cornerOf(A.form.rule, A.ub, Bq.form.rule, Bq.ua, [G.LAM_LO, G.LAM_HI], A.ub - A.ua, Bq.ub - Bq.ua); });
      log.schnittkurven = (log.schnittkurven ?? 0) + corners.filter(c => !c.straight).length;
      const shape = [], secs = es.flatMap((s, i) => {
        const c0 = corners[(i + n - 1) % n], c1 = corners[i], dir = Math.sign(s.ub - s.ua), VS = [0, 0.25, 0.5, 0.75, 1];
        // Anfang und Ende je Höhe: (u, λ) auf dieser Fläche und Punkt der Ecke; dazwischen feste Schnitte
        const from = v => { const { K, b } = c0.at(lamAt(v)); return { K, q: b }; }, to = v => { const { K, a } = c1.at(lamAt(v)); return { K, q: a }; };
        const inner = s.form.cuts(Math.min(s.ua, s.ub), Math.max(s.ua, s.ub)).sort((a, b) => dir * (a - b)).filter(u => Math.abs(u - s.ua) > 1e-9 * Math.abs(s.ub - s.ua) && Math.abs(u - s.ub) > 1e-9 * Math.abs(s.ub - s.ua));
        for (const u of inner) if (VS.some(v => dir * (u - from(v).q[0]) <= 0 || dir * (to(v).q[0] - u) <= 0)) throw new Error("Wandrippen: Kreuzung genau an einer Kehl- oder Begrenzungslinie (nicht abgedeckt)");
        const knots = [from, ...inner.map(u => v => ({ q: [u, lamAt(v)] })), to];
        const stops = [from(0).q[0], ...inner, to(0).q[0]];
        // über der Grenze der Verrundung im Seitenriss läuft die Seite glatt weiter, nur ihre Punkte rücken längs in anderem Abstand: dort zählt
        // der Abstand senkrecht zur Fläche (fitPatches, shapeOnly)
        shape.push(...stops.slice(1).map((u, m) => s.form.turnsIn(Math.min(stops[m], u), Math.max(stops[m], u))));
        return knots.slice(1).map((next, m) => (t, v) => {
          const a = knots[m](v), b = next(v), p = onRule(s.form.rule, a.q[0] + (b.q[0] - a.q[0]) * t, a.q[1] + (b.q[1] - a.q[1]) * t);
          // Enden auf die gemeinsame Kurve gezogen (Abweichung ≤ Anpassung des Grundrisses)
          const da = a.K ? onRule(s.form.rule, ...a.q).map((x, k) => a.K[k] - x) : [0, 0, 0], db = b.K ? onRule(s.form.rule, ...b.q).map((x, k) => b.K[k] - x) : [0, 0, 0];
          return p.map((x, k) => x + (1 - t) * da[k] + t * db[k]);
        });
      });
      const r = S.fitPatches([
        secs.map(F => (t, v) => { const p = F(t, 0); return [p[0], yLo + (p[1] - yLo) * v, p[2]]; }),
        secs,
        secs.map(F => (t, v) => { const p = F(t, 1); return [p[0], p[1] + (yHi - p[1]) * v, p[2]]; }),
      ], secs.map(() => [0, 0.25, 0.5, 0.75, 1]), [[0, 1], [0, 0.5, 1], [0, 1]], EPS_FORM, shape);
      log.kippAnpassung = Math.max(log.kippAnpassung ?? 0, r.maxDev);
      const edge = c => new oc.BRepBuilderAPI_MakeEdge(c).Edge();
      return S.solidOf([...r.surfaces.flat().map(S.faceOfSurface), S.capOf(r.surfaces[0].map(sf => edge(sf.VIso(0)))), S.capOf(r.surfaces[2].map(sf => edge(sf.VIso(1))))]);
    };
    let tool = null;
    loops.forEach((loop, i) => { if (!isHole[i]) { const t = toolOf(loop, 0); tool = tool ? fuse(tool, t) : t; } });
    for (const [i, loop] of loops.entries()) if (isHole[i]) tool = cut(tool, toolOf(loop, 5));
    log.speicher.werkzeug = memMB();
    return tool;
  }

  // Bauhöhe vor den Zylindern: ihre Oberseite liegt schon darunter (gekippt berührt ihr höchster Punkt die Ebene nur)
  if (ribs && w.cap !== null && !capped) ribs = common(ribs, box(-B, 0, -B, B, w.cap, B));

  // ── Zylinder (zylinder.js): von δ unter der Fläche (in der Wand) bis zur Oberseite, Bohrung von oben ──
  const bores = [], shapes = bossShapes(d, G);
  // wie das Netz: nur wo der ganze Mantel auf dem Deckel steht
  const onDeck = shapes.map(b => b && S.rayHitsMany(deck.shell, Array.from({ length: 8 }, (_, i) => 2 * Math.PI * i / 8)
    .map(q => [0, 2].map(k => b.O[k] + b.R * (Math.cos(q) * b.U[k] + Math.sin(q) * b.V[k]))).map(([x, z]) => [[x, 1, z], [x, B, z]])).every(hs => hs.length));
  const cylinder = (b, R, from, to) => new oc.BRepPrimAPI_MakeCylinder(new oc.gp_Ax2(new oc.gp_Pnt(...b.O.map((v, k) => v + from * b.A[k])), new oc.gp_Dir(...b.A)), R, to - from).Shape();
  shapes.forEach((b, i) => {
    if (!b || !onDeck[i]) { log.zylinderEntfallen = (log.zylinderEntfallen ?? 0) + 1; return; }
    const c = cylinder(b, b.R, b.low - d.wall / 2, b.top);
    ribs = ribs ? fuse(ribs, c) : c;
    if (b.r > 0) bores.push(cylinder(b, b.r, b.boreBottom, Math.max(b.top, H / b.A[1]) + 5));
  });
  const sides = w.side === "both" ? [1, -1] : w.side === "top" ? [1] : [-1];
  let deckRibs = ribs ? sides.map(sg => sg > 0 ? ribs : mirrorY(ribs)) : [];
  const rounded = w.flank ? roundSides(d, G, rounds) : null;
  // Seitenrippen: rechts gebaut, links an x = 0 gespiegelt; vor dem Abziehen der Luft (ihre Einbettung bleibt in der Wand)
  let flankBores = [], flankParts = [], holes = [], tops = [], flank = null, joints = [];
  if (w.flank) {
    step("Wandrippen: Seitenrippen");
    const fr = flankRibSolids(kit, d, rounded), mirrorX = shape => apply(shape, trsf(tr => tr.SetMirror(new oc.gp_Ax2(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(1, 0, 0)))));
    // Erst das Netz einer Seite für sich: Körper, die sich gegenseitig durchdringen, dürfen nicht gemeinsam Werkzeuge sein (kern.js, fuseMany)
    // (leer, wenn Deckelrippen oder Ringe alle Seitenrippen mitbauen)
    let nets = kit.fuseConnected(fr.solids).flatMap(n => [n, mirrorX(n)]);
    // Ob alle Rippen und Zylinder ganz im fertigen Körper stecken, prüft keepCheck (pruefung.js) – an den einzelnen Körpern: das vereinte Netz
    // kann eine entartete Fläche in der Wand haben, die im Horn verschwindet, aber Vernetzen und STEP nicht übersteht (gemessen 2026-12-24)
    flankParts = fr.solids.flatMap(so => [so, mirrorX(so)]);
    // Enden Längsrippen an den Seitenflächen der Querrippen, werden beide vernäht: dort liegen Kanten aufeinander
    if (rounded.joined.some(x => x.cut)) {
      step("Wandrippen: Längs- und Querrippen vernähen");
      const r = sewRibs(kit, deckRibs, nets);
      deckRibs = r.bodies; nets = r.rest; joints = r.corners.flat(); fr.log.vernaeht = r.corners.length;
    }
    for (const r of deckRibs) body = fuse(body, r);
    deckRibs = [];
    body = kit.fuseMany(body, nets);
    log.seitenrippen = fr.log;
    flankBores = fr.bores;
    holes = fr.holes;
    tops = fr.tops; flank = fr.G;
  }
  for (const r of deckRibs) body = fuse(body, r);
  body = cut(body, air);
  for (const sg of sides) for (const bo of bores) body = cut(body, sg > 0 ? bo : mirrorY(bo));
  for (const bo of flankBores) body = cut(cut(body, bo), apply(bo, trsf(tr => tr.SetMirror(new oc.gp_Ax2(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(1, 0, 0))))));
  body = oneMouth(kit, S, oneThroat(kit, body), d.s);
  if (tops.length) {   // zuletzt, am fertigen Körper: jedes weitere Vereinen könnte die Fläche wieder teilen
    step("Wandrippen: Oberseiten an Kreuzungen");
    const r = joinTops(kit, S, body, flank, tops);
    body = r.body; log.oberseiten = r.log;
  }
  // An den vernähten Stellen hat das Vereinen mit der Schale keine Ecke verschoben (kern.js, looseCorner)
  const loose = kit.looseCorner(body, joints, w.thickness);
  if (loose.tol > SPLIT_MIN / 2) throw new Error(`Wandrippen: Ecke beim Vereinen verschoben, Toleranz ${loose.tol.toFixed(3)} mm bei ${loose.at}`);
  log.speicher.ende = memMB();
  step("Wandrippen: fertig");
  return { body, ribParts: flankParts, holes, log };
}
