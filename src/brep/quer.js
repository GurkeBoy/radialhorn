/**
 * Querschnitte für huelle.js (STEP-Export „Formel statt Netz“; erprobt in validation/prototyp/form-oval.mjs, form-rechteck.mjs). Je
 * Bauform nur ihr Querschnitt als Stücke im ersten Viertel; Hülle, Throat, Mund, Mundflansch, Luftvolumen: huelle.js.
 *
 * - oval: Ellipse a(z)·cos ψ, b(z)·sin ψ aus den beiden Profilen (src/oval.js); ein Stück je Viertel, Innenwand als Tensorfläche – längs die
 *   Profile als Hermite-Splines über z, quer der rationale Viertelkreis (der Querschnitt ist exakt eine Ellipse, die Fläche so genau wie die
 *   Profile).
 * - rechteckig: Rechteck 2a × 2b mit gerundeten Ecken (boxRadius), drei Stücke je Viertel:
 *   Seite x = a: (a, v·(b − r), z) – Auszugsfläche über dem Profil a(z), ihr Versatz ist der 2D-Versatz des Profils;
 *   Ecke: Mittelpunkt (a − r, b − r), Radius r, rationaler Viertelkreis; Seite y = b: ((1 − v)·(a − r), b, z).
 *   Alle drei aus denselben Profil-Splines (a, b, r): gemeinsame Kanten sind dieselbe Kurve. Am Throat (a = b = r) haben die Seiten die
 *   Breite null; eine Seite, die überall die Breite null hat (Eckradius = kleinere Halbachse), entfällt.
 *
 * F: flaeche.js (createSurfaces) – nur für die Innenflächen (surface(fit)); alles andere ist reine Rechnung.
 */
import { curvesOf, boxRadius } from "../oval.js";
import { QUARTER, quarterCs as cs } from "./flaeche.js";
import { extendedCurve, profileBreaks } from "./huelle.js";

const unit = n => { const l = Math.hypot(...n); return n.map(c => c / l); };
const LINEAR = { x: [0, 1], w: [1, 1], degree: 1 };

/** Querschnitt oval. */
export function ovalSection(F, d) {
  const s = d.s, L = s.L, { h, v } = curvesOf(s);
  const [a, da] = extendedCurve(h, L), [b, db] = extendedCurve(v, L);
  const breaks = [...new Set([...profileBreaks(h, L), ...profileBreaks(v, L)])].sort((x, y) => x - y);
  return {
    L, breaks, fns: [[a, da], [b, db]],
    patches: [{
      name: "ellipse",
      P: (u, w) => { const [c, sn] = cs(w); return [a(u) * c, b(u) * sn, u]; },
      // Normale der Fläche (a·cos ψ, b·sin ψ, z): (b·cos ψ, a·sin ψ, −(a·b′·sin²ψ + b·a′·cos²ψ)), wie die App
      N: (u, w) => { const [c, sn] = cs(w), A = a(u), B = b(u); return unit([B * c, A * sn, -(A * db(u) * sn * sn + B * da(u) * c * c)]); },
      surface: fit => { const A = fit.poles(0), B = fit.poles(1), Z = fit.zPoles(); return F.tensorSurface(fit, { ...QUARTER, degree: 2 }, (i, j) => [A[i] * QUARTER.x[j], B[i] * QUARTER.y[j], Z[i]]); },
    }],
    // halber kleinster Krümmungsradius der Mundellipse (b²/a bzw. a²/b an den Achsenenden)
    innerReach: () => 0.5 * Math.min(b(L) ** 2 / a(L), a(L) ** 2 / b(L)),
    log: { knicke: breaks },
  };
}

/** Querschnitt rechteckig. */
export function boxSection(F, d) {
  const s = d.s, L = s.L, { h, v } = curvesOf(s);
  const [a, da] = extendedCurve(h, L), [b, db] = extendedCurve(v, L);
  // Eckradius aus boxRadius: Rampe vom Treiberkreis zum Radius am Mund, wo sie über der kleineren Halbachse läge, diese. Welcher Zweig gilt,
  // entscheidet boxRadius je z; an einem Wechsel ist r stetig, seine Steigung springt im Allgemeinen. Deshalb gilt auf jedem Abschnitt
  // zwischen zwei Wechseln der Zweig seines Inneren (auch an den Enden, sonst sähe ein Abschnitt an seinem Ende die Steigung des Nachbarn).
  const slope = (s.box.r - s.rt) / L;
  const branch = z => { const ramp = s.rt + slope * z; return ramp <= Math.min(a(z), b(z)) ? "ramp" : a(z) < b(z) ? "a" : "b"; };
  const of = (br, z) => br === "ramp" ? [s.rt + slope * z, slope] : br === "a" ? [a(z), da(z)] : [b(z), db(z)];
  const switches = [];
  const n = 4000;
  for (let k = 0; k < n; k++) {
    let z0 = L * k / n, z1 = L * (k + 1) / n;
    if (branch(z0) === branch(z1)) continue;
    const b0 = branch(z0);
    for (let it = 0; it < 200 && z1 - z0 > 1e-12 * L; it++) { const m = (z0 + z1) / 2; if (branch(m) === b0) z0 = m; else z1 = m; }
    // ein Wechsel genau an Throat oder Mund (Rampe = kleinere Halbachse dort, z. B. am Throat immer, am Mund beim größten Eckradius) ist ein
    // Ende, kein Knick im Inneren: die Halbierung findet ihn bis auf ihre Auflösung neben 0 bzw. L
    if (z0 > 1e-12 * L && L - z1 > 1e-12 * L) switches.push((z0 + z1) / 2);
  }
  const cutsR = [0, ...switches, L], branches = cutsR.slice(1).map((z, i) => branch((cutsR[i] + z) / 2));
  // Wechsel mitten im Horn mit Sprung der Steigung: Kante der Innenwand, ihr Versatz hätte eine Lücke – nicht abgedeckt
  switches.forEach((z, i) => {
    const l = of(branches[i], z)[1], rr = of(branches[i + 1], z)[1];
    if (Math.abs(l - rr) > 1e-12) throw new Error(`Eckradius knickt bei z ${z.toFixed(3)} (Steigung ${l.toFixed(4)} → ${rr.toFixed(4)}): Kante der Innenwand – nicht abgedeckt`);
  });
  // die Zweige hier sind die von boxRadius (src/oval.js): im Inneren jedes Abschnitts Wert und Steigung gleich, sonst Abbruch
  cutsR.slice(1).forEach((z1, i) => { for (let k = 1; k < 200; k++) {
    const z = cutsR[i] + (z1 - cutsR[i]) * k / 200, [r0, d0] = boxRadius(s, z, a(z), b(z), da(z), db(z)), [r1, d1] = of(branches[i], z);
    if (Math.abs(r0 - r1) > 1e-12 * L || Math.abs(d0 - d1) > 1e-12) throw new Error(`Eckradius weicht bei z ${z} von boxRadius ab`);
  } });
  const pieceAt = z => { let i = 0; while (i + 1 < branches.length && z > cutsR[i + 1]) i++; return i; };
  // hinter dem Mund mit der Tangente von innen verlängert wie a und b (seit 2026-12-11 auch boxRadius; bis dahin hielt die App r dort konstant)
  const [rL, drL] = of(branches.at(-1), L);
  const R = z => z <= L ? of(branches[pieceAt(z)], z) : [rL + drL * (z - L), drL];
  // ebenfalls gegen boxRadius, am Mund und so weit die Hülle die Innenwand verlängert (Mundabschluss unter Winkel: 2t + 2)
  for (let k = 0; k <= 100; k++) {
    const z = L + (2 * d.wall + 2) * k / 100, [r0, d0] = boxRadius(s, z, a(z), b(z), da(z), db(z)), [r1, d1] = R(z);
    if (Math.abs(r0 - r1) > 1e-12 * L || Math.abs(d0 - d1) > 1e-12) throw new Error(`Eckradius weicht bei z ${z} (am oder hinter dem Mund) von boxRadius ab: ${r0}/${d0} gegen ${r1}/${d1}`);
  }
  const breaks = [...new Set([...profileBreaks(h, L), ...profileBreaks(v, L)])].sort((x, y) => x - y);
  const r = z => R(z)[0], dr = z => R(z)[1];
  // Breite der Seiten: überall null → Seite entfällt; nur stellenweise null (außer am Throat) → nicht abgedeckt
  const widthZero = w => {
    const zs = Array.from({ length: 401 }, (_, i) => L * (i + 1) / 401), zero = zs.map(z => w(z) < 1e-9 * L);
    if (zero.every(x => x)) return true;
    if (zero.some(x => x)) throw new Error("Seite mit Breite null nur auf einem Teil der Länge – nicht abgedeckt");
    return false;
  };
  const sideX = !widthZero(z => b(z) - r(z)), sideY = !widthZero(z => a(z) - r(z));
  const patches = [];
  if (sideX) patches.push({
    name: "seite-x",
    P: (u, w) => [a(u), w * (b(u) - r(u)), u],
    N: u => unit([1, 0, -da(u)]),
    surface: fit => { const A = fit.poles(0), B = fit.poles(1), Rr = fit.poles(2), Z = fit.zPoles(); return F.tensorSurface(fit, LINEAR, (i, j) => [A[i], j * (B[i] - Rr[i]), Z[i]]); },
  });
  patches.push({
    name: "ecke",
    P: (u, w) => { const [c, sn] = cs(w), rr = r(u); return [a(u) - rr + rr * c, b(u) - rr + rr * sn, u]; },
    N: (u, w) => { const [c, sn] = cs(w); return unit([c, sn, -(c * da(u) + sn * db(u) + dr(u) * (1 - c - sn))]); },
    surface: fit => {
      const A = fit.poles(0), B = fit.poles(1), Rr = fit.poles(2), Z = fit.zPoles();
      return F.tensorSurface(fit, { ...QUARTER, degree: 2 }, (i, j) => [A[i] - Rr[i] + Rr[i] * QUARTER.x[j], B[i] - Rr[i] + Rr[i] * QUARTER.y[j], Z[i]]);
    },
  });
  if (sideY) patches.push({
    name: "seite-y",
    P: (u, w) => [(1 - w) * (a(u) - r(u)), b(u), u],
    N: u => unit([0, 1, -db(u)]),
    surface: fit => { const A = fit.poles(0), B = fit.poles(1), Rr = fit.poles(2), Z = fit.zPoles(); return F.tensorSurface(fit, LINEAR, (i, j) => [(1 - j) * (A[i] - Rr[i]), B[i], Z[i]]); },
  });
  return {
    L, breaks, patches,
    fns: [[a, da], [b, db], [r, dr]],
    // halber kleinster Krümmungsradius des Mundquerschnitts: der Eckradius (die Seiten sind gerade)
    innerReach: () => { if (!(r(L) > 0)) throw new Error("Abschluss unter einem Winkel mit Eckradius null am Mund – nicht abgedeckt"); return 0.5 * r(L); },
    log: { knicke: breaks, seiten: { x: sideX, y: sideY }, eckradiusMund: r(L) },
  };
}
