// Alle Bauformen in einer Beschreibung: eine Folge von Querschnitten vom Hals zum Mund. Jeder Querschnitt ist eine Zeile in der
// Draufsicht (beim Radialhorn gewölbt, sonst gerade) mit dem Umriss eines Viertels darüber:
//   D        halbe Breite, entlang der Zeile gemessen
//   at(d)    Punkt [axial, seitlich] der Zeile im Abstand d von der Mitte
//   h(d)     Höhe dort
//   r        Eckradius (0: scharf, r = D = h: Kreis)  oder  ellipse: true
// Daraus entstehen das Gitter für laplace3d.js (sectionMesh) und die Beschreibung für die 3D-Referenz (hornFrom, fdtd.js).
// Nicht dabei: Lamellen, Raumecke. Nur für die Studie.
// **Offen:** beim Radialhorn mit elliptischem Querschnitt faltet sich das Außengitter (die Mundfläche neigt sich oben stark nach
// vorn) – sectionMesh liefert dann beim Lösen einen Fehler. Die ovale Form (ebener Mund) ist davon nicht betroffen.
import { airRows } from "../../src/horn-mesh.js";
import { heightPosition, wallArcLength, wallPoint, cornerRadius, makeProfile } from "../../src/horn-math.js";
import { curvesOf, boxRadius } from "../../src/oval.js";
import { blockMesh, solveLaplace3d, rimLevel, energyCurve3d, endRadius } from "./laplace3d.js";

const FINE = 121;   // Stützpunkte je Zeile

/** Punkt bei Anteil f der Länge eines Polygonzugs (Stützstellen s aufsteigend). */
function along(points, s, f) {
  const d = f * s.at(-1);
  let lo = 1, hi = points.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; s[mid] < d ? (lo = mid + 1) : (hi = mid); }
  const t = s[lo] > s[lo - 1] ? (d - s[lo - 1]) / (s[lo] - s[lo - 1]) : 0;
  return points[lo - 1].map((v, c) => v + t * (points[lo][c] - v));
}

const lengths = points => {
  const s = [0];
  for (let i = 1; i < points.length; i++) s.push(s[i - 1] + Math.hypot(...points[i].map((v, c) => v - points[i - 1][c])));
  return s;
};

/** Zeilen des Radialhorns (rechte Hälfte, [seitlich, axial]), nx Stück etwa gleichmäßig vom Hals zum Mund. */
function radialRows(s, rt, profile, fillet, nx) {
  const rows = airRows(s, rt, profile, fillet).map(row => {
    const plan = row.map(([x, , z]) => [x, z]), len = lengths(plan);
    return Array.from({ length: FINE }, (_, j) => along(plan, len, 0.5 + 0.5 * j / (FINE - 1)));
  });
  // Abstand zweier Zeilen = mittlere Verschiebung ihrer Punkte
  const pos = [0];
  for (let i = 1; i < rows.length; i++) pos.push(pos[i - 1] + rows[i].reduce((a, p, j) => a + Math.hypot(p[0] - rows[i - 1][j][0], p[1] - rows[i - 1][j][1]), 0) / FINE);
  const flat = rows.map(row => row.flat());
  return Array.from({ length: nx }, (_, i) => {
    const f = along(flat.map((row, r) => [pos[r], ...row]), pos, i / (nx - 1));
    return Array.from({ length: FINE }, (_, j) => [f[1 + 2 * j], f[2 + 2 * j]]);
  });
}

/**
 * Querschnitte eines Entwurfs. @param g  Werte aus createGeometryEngine, input  Entwurf  @returns {{ sections, s, profile, rt }}
 */
export function sectionsOf(g, input, nx = 120) {
  const s = g.s, rt = input.throatDiam / 2;
  if (s.oval) {
    const { h: ch, v: cv } = curvesOf(s);
    const sections = Array.from({ length: nx }, (_, i) => {
      const z = s.L * (i / (nx - 1)) ** 1.3, a = ch.r(z), b = cv.r(z);
      return { D: a, at: d => [z, d], h: () => b, ...(s.box ? { r: Math.min(boxRadius(s, z, a, b)[0], a, b) } : { ellipse: true }) };
    });
    return { sections, s, profile: null, rt };
  }
  const profile = makeProfile(s, rt, input.hMouth, input.curve, input.hypexT, g.fillet);
  const sections = radialRows(s, rt, profile, g.fillet, nx).map((row, i) => {
    const plan = row.map(([x, z]) => [z, x]), len = lengths(plan), D = len.at(-1);
    const at = d => along(plan, len, d / D);
    const h = d => { const [z, x] = at(d); return profile(heightPosition(s, x, z)); };
    if (s.ellipse) return { D, at, h, ellipse: true };
    const zWall = Math.min(s.zMouth, Math.max(0, plan.at(-1)[0]));
    // am Hals (erste Station) ist die Wandlänge null – der Eckradius ist dort der volle des Übergangs
    const r = g.morph ? Math.min(cornerRadius(i === 0 ? 0 : wallArcLength(s, zWall), g.morph), D, h(D)) : 0;
    return { D, at, h, r: r < 1e-6 ? 0 : r };
  });
  return { sections, s, profile, rt };
}

/** Rand eines Viertels in (d, y): side(t) von der Mitte der Seite zur Ecke, top(t) von der Deckelmitte zur Ecke. */
function outline({ D, h, r = 0, ellipse }) {
  if (ellipse) {
    return {
      side: t => { const a = t * Math.PI / 4, d = D * Math.cos(a); return [d, h(d) * Math.sin(a)]; },
      top: t => { const a = t * Math.PI / 4, d = D * Math.sin(a); return [d, h(d) * Math.cos(a)]; },
    };
  }
  const quarter = r * Math.PI / 4;
  const arc = psi => { const d = D - r + r * Math.cos(psi); return [d, h(d) - r + r * Math.sin(psi)]; };
  return {
    side: t => {
      const straight = h(D) - r, w = t * (straight + quarter);
      return w <= straight || !r ? [D, Math.min(w, straight)] : arc((w - straight) / r);
    },
    top: t => {
      const straight = D - r, w = t * (straight + quarter);
      return w <= straight || !r ? [Math.min(w, straight), h(Math.min(w, straight))] : arc(Math.PI / 2 - (w - straight) / r);
    },
  };
}

/** Querschnitt als Coons-Fläche: (u, v) ∈ [0, 1]² (u zur Seite, v nach oben) → [axial, seitlich, hoch]. */
function patch(section) {
  const { side, top } = outline(section), { D, at, h } = section;
  const to3 = ([d, y]) => [...at(d), y];
  const c10 = to3([D, 0]), c00 = to3([0, 0]), c01 = to3([0, h(0)]), c11 = to3(side(1));
  return (u, v) => {
    const b = to3([u * D, 0]), t = to3(top(u)), l = to3([0, v * h(0)]), r = to3(side(v));
    return b.map((_, k) => (1 - v) * b[k] + v * t[k] + (1 - u) * l[k] + u * r[k]
      - ((1 - u) * (1 - v) * c00[k] + u * (1 - v) * c10[k] + (1 - u) * v * c01[k] + u * v * c11[k]));
  };
}

/**
 * Gitter (ein Viertel) für laplace3d: im Horn die Querschnitte, außen von der Mundfläche zu einer Kugelfläche um die Achse in Höhe
 * der Mundecken; die Ränder der Mundfläche laufen dabei als Schallwand nach außen – ein flacher Kegel mit dem halben Winkel baffle [°]
 * (90° = eben; geht nur bei ebenem Mund, sonst ragt die Mundmitte vor die Ecken und das Gitter faltet sich).
 * @returns { mesh, mouth, far, solidAngle }  mouth: Station der Mundfläche; far, solidAngle: Außenrand für endRadius
 */
export function sectionMesh(sections, { nu = 25, nv = 13, outside = 8, nOut = 50, grading = 3, baffle = 86 } = {}) {
  const nx = sections.length;
  const points = sections.map(section => {
    const p = patch(section);
    return Array.from({ length: nu }, (_, j) => Array.from({ length: nv }, (_, k) => p(j / (nu - 1), k / (nv - 1))));
  });
  const mouthFace = points[nx - 1], corner = mouthFace[nu - 1][nv - 1], cz = corner[0];
  const size = Math.max(...mouthFace.flat().map(p => Math.max(p[1], p[2])));
  const R = outside * size;
  const mesh = blockMesh({
    ns: nx + nOut, nu, nv,
    node: (i, j, k) => {
      if (i < nx) return points[i][j][k];
      const inner = mouthFace[j][k], u = j / (nu - 1), v = k / (nv - 1), m = Math.max(u, v);
      const theta = m * baffle * Math.PI / 180, phi = m === 0 ? 0 : (u >= v ? v / u : 2 - u / v) * Math.PI / 4;
      const outer = [cz + R * Math.cos(theta), R * Math.sin(theta) * Math.cos(phi), R * Math.sin(theta) * Math.sin(phi)];
      const t = (i - nx + 1) / nOut, g = Math.expm1(grading * t) / Math.expm1(grading);
      return inner.map((p, d) => p + g * (outer[d] - p));
    },
  });
  return { mesh, mouth: nx - 1, far: R, solidAngle: 2 * Math.PI * (1 - Math.cos(baffle * Math.PI / 180)) };
}

/**
 * Flächenkurve und Abschlussradius [mm] für eine Querschnittsfolge, bezogen auf eine **ebene** Schallwand (wie die Referenz; der
 * Radius hängt merklich an ihr). Ebener Mund: direkt gerechnet. Gewölbter Mund: Kurve aus der Rechnung mit 86°, Radius aus 82°
 * und 86° linear auf 90° fortgesetzt (zwei Lösungen). @returns {{ x, S, radius }}
 */
export function solveShape(sections, options = {}) {
  const solve = baffle => {
    const { mesh, mouth, ...outer } = sectionMesh(sections, { ...options, baffle });
    const sol = solveLaplace3d(mesh), level = rimLevel(sol, mouth), { x, S } = energyCurve3d(sol, level);
    return { x, S, radius: endRadius(sol, level, S.at(-1), outer) };
  };
  const last = sections.at(-1);
  if (Math.abs(last.at(last.D)[0] - last.at(0)[0]) < 0.5) return solve(90);
  const near = solve(86), far = solve(82);
  return { ...near, radius: near.radius + (near.radius - far.radius) };
}

/** Lufthöhe über der Stelle (d entlang der Zeile) bei halber Breite D, Höhe h und Eckradius r bzw. Ellipse. */
function airHeight(d, D, h, r, ellipse) {
  if (d >= D) return 0;
  if (ellipse) return h * Math.sqrt(1 - (d / D) ** 2);
  return d <= D - r ? h : h - r + Math.sqrt(Math.max(0, r * r - (d - D + r) ** 2));
}

/**
 * Beschreibung für die 3D-Referenz (fdtd.js): top(x, z) in m und die Ausdehnung. Ovale und rechteckige Form exakt. Radialhorn:
 * Schallwand seitlich in der Ebene durch die Mundecken, über und unter dem Horn entlang des Mundbogens. Bei Eckradius und Ellipse
 * zählt der Abstand zur Wand im geraden Bereich entlang des Bogens um den Fokus, davor waagerecht (Näherung am Eingang).
 */
export function hornFrom(g, input) {
  const s = g.s, rt = input.throatDiam / 2;
  if (s.oval) {
    const { h: ch, v: cv } = curvesOf(s), L = s.L;
    const top = (xM, zM) => {
      const x = xM * 1000, z = zM * 1000;
      if (z >= L) return Infinity;
      const a = ch.r(z), b = cv.r(z);
      return airHeight(x, a, b, s.box ? Math.min(boxRadius(s, z, a, b)[0], a, b) : 0, !s.box) / 1000;
    };
    return { top, size: { x: ch.r(L) / 1000, y: cv.r(L) / 1000, z: L / 1000 } };
  }
  const profile = makeProfile(s, rt, input.hMouth, input.curve, input.hypexT, g.fillet);
  const samples = 2000;
  const table = Array.from({ length: samples + 1 }, (_, i) => ({ ...wallPoint(s, profile, s.zMouth * i / samples), z: s.zMouth * i / samples }));
  const wall = z => {
    const f = Math.max(0, Math.min(1, z / s.zMouth)) * samples, i = Math.min(samples - 1, Math.floor(f)), t = f - i;
    return { x: table[i].xWall + t * (table[i + 1].xWall - table[i].xWall), sWall: table[i].sWall + t * (table[i + 1].sWall - table[i].sWall) };
  };
  const xm = wall(s.zMouth).x;
  const front = x => x < xm ? s.zFocus + Math.sqrt(s.arcR ** 2 - x ** 2) : s.zMouth;
  const height = (x, z) => profile(heightPosition(s, x, z));
  const top = (xM, zM) => {
    const x = xM * 1000, z = zM * 1000;
    if (z >= front(x)) return Infinity;
    const w = wall(z);
    if (x >= w.x) return 0;
    const h = height(x, z);
    if (!s.ellipse && !g.morph) return h / 1000;
    // Lage in der Zeile: im Sektor Bogen um den Fokus, davor waagerecht
    let D = w.x, d = x, sWall = w.sWall;
    const rho = Math.hypot(x, z - s.zFocus), alpha = s.alpha2;
    if (z - s.zFocus > 0 && rho * Math.cos(alpha) + s.zFocus > s.zTrans) {
      D = rho * alpha;
      d = rho * Math.atan2(x, z - s.zFocus);
      sWall = wall(s.zFocus + rho * Math.cos(alpha)).sWall;
    }
    const r = s.ellipse ? 0 : Math.min(cornerRadius(sWall, g.morph), D, h);
    return airHeight(d, D, h, r, s.ellipse) / 1000;
  };
  return { top, size: { x: xm / 1000, y: height(0, s.zApex) / 1000, z: s.zApex / 1000 } };
}
