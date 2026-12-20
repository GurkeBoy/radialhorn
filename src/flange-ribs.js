// Stützrippen am Flansch: dreieckige Rippen auf der Hornseite der Platte, mittig zwischen den
// Bohrungen (so viele wie Bohrungen), vom Flanschrand zur Außenwand der Schale.
//
// Jede Rippe liegt in einer Ebene durch die Hornachse (Winkel φ) und ist dort ein Vieleck in
// (ρ, z): unten die Plattenfläche, außen der Flanschrand (nie darüber hinaus), oben die Schräge
// durch die Spitze auf der Außenwand (Höhe Plattendicke + Länge), innen die Außenwand der Schale – gemessen an ihrem Schnitt mit dem 3D-Außenkörper
// (Strahl vom Ursprung unter φ in jeder Schnittebene z), also mit allen Verrundungen, der
// Klothoide und dem runden Throat. Zum Strang extrudiert um die Rippendicke w. Das Vieleck
// reicht ein Stück in Wand (e) und Platte (d) hinein, damit der Slicer die Teile verschmilzt;
// dieser Überlapp wird im Volumen herausgerechnet (overlap).
//
// Koordinaten wie horn-mesh.js: [x, h, z], Ursprung auf der Hornachse in der Throat-Ebene.
//
// Mit verrundeten Kanten (Kopf an der Schräge, Kehlen zu Platte und Wand) entsteht die Rippe stattdessen als Profilkörper
// (plate-body.js) entlang der Schräge: je Station ein Querschnitt senkrecht zur Schräge, oben die Kopfrundung, unten die
// Kehle dort, wo die Normale auf Platte oder Wand trifft (roundedRib).
import { ruledCuts, gridArea, commonParams, plateBody, simplifyPlate, profileTop, ROOT_DIP } from "./plate-body.js";


export const RIB_SAMPLES = 24;          // Schnittebenen entlang der Rippe
const RIB_START = 0.05;                 // erste Schnittebene über der Plattenfläche [mm]
export const RIB_TOP_MARGIN = 3;               // so viel muss zwischen Wand und Flanschrand bleiben [mm]
const RIB_EMBED_WALL = 4;               // Eintauchtiefe in die Wand, höchstens [mm]
export const RIB_EMBED_PLATE = 1;              // Eintauchtiefe in die Platte, höchstens [mm]

/** Dreiecke eines Gitters [i][j] → [x, h, z]; Orientierung egal (nur zum Schneiden). */
function gridTriangles(grid) {
  const tris = [];
  for (let i = 0; i < grid.length - 1; i++) {
    for (let j = 0; j < grid[i].length - 1; j++) {
      const a = grid[i][j], b = grid[i][j + 1], c = grid[i + 1][j + 1], d = grid[i + 1][j];
      tris.push([a, b, c], [a, c, d]);
    }
  }
  return tris;
}

/** Alle Dreiecke der Flächen des Außenkörpers (Gitter oder fertige Dreiecke). */
export const surfaceTriangles = surfaces => surfaces.flatMap(f => f.grid ? gridTriangles(f.grid) : f.triangles ?? []);

/** Strecken [[x, h], [x, h]] des Schnitts der Dreiecke mit der Ebene z. */
export function sliceSegments(tris, z) {
  const segs = [];
  for (const tri of tris) {
    const d = tri.map(p => p[2] - z);
    if (!(Math.min(...d) < 0 && Math.max(...d) >= 0)) continue;
    const pts = [];
    for (let k = 0; k < 3; k++) {
      const a = tri[k], b = tri[(k + 1) % 3], da = d[k], db = d[(k + 1) % 3];
      if ((da < 0) === (db < 0)) continue;
      const f = da / (da - db);
      pts.push([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])]);
    }
    if (pts.length === 2) segs.push(pts);
  }
  return segs;
}

/**
 * Weitester Schnittpunkt des Strahls (Richtung (c, s)) mit den Strecken, sonst null. Der Strahl
 * beginnt im Ursprung, mit side ≠ 0 um side seitlich versetzt (senkrecht zur Richtung); der
 * Rückgabewert ist der Abstand ρ entlang der Richtung.
 */
export function rayReach(segs, c, s, side = 0) {
  let best = null;
  const ox = -s * side, oy = c * side;
  for (const [a0, b0] of segs) {
    const a = [a0[0] - ox, a0[1] - oy], b = [b0[0] - ox, b0[1] - oy];
    const ex = b[0] - a[0], eh = b[1] - a[1];
    const den = c * eh - s * ex;                    // d × e
    if (Math.abs(den) < 1e-12) continue;
    const t = (a[0] * eh - a[1] * ex) / den;        // (a × e) / (d × e)
    const u = (a[0] * s - a[1] * c) / den;          // (a × d) / (d × e)
    // etwas Spielraum an den Enden: ein Strahl genau durch einen Eckpunkt des Schnitts trifft sonst beide Nachbarstrecken
    // knapp daneben (u = −1e-16 bzw. 1 + 1e-16) und gar nichts – die Rippe endete dort zu früh
    if (u >= -1e-9 && u <= 1 + 1e-9 && t > 0 && (best === null || t > best)) best = t;
  }
  return best;
}

const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Dreieck so drehen, dass seine Normale in Richtung dir zeigt; entartete (Fläche 0) entfallen. */
function oriented(a, b, c, dir) {
  const n = cross3([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
  if (Math.hypot(...n) < 1e-12) return [];
  return [n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2] >= 0 ? [a, b, c] : [a, c, b]];
}

/**
 * Geschlossener Strang aus dem Vieleck poly [[ρ, z], …] (gegen den Uhrzeigersinn, einfach, vom Punkt
 * poly[1] aus sternförmig): Seitenflächen bei ±w/2 als Fächer um poly[1], Mantel je Kante.
 * w ist eine Zahl oder eine affine Funktion von (ρ, z) – dann bleiben die Seitenflächen eben (affines
 * Bild der Rippenebene) und jede Mantelfläche ein symmetrisches Trapez, also ebenfalls eben.
 * Alle Ecken des Vielecks bleiben Ecken der Dreiecke (keine T-Stöße). Null, wenn der Fächer
 * nicht aufgeht (Vieleck nicht sternförmig).
 * @param chain  [from, to]: Vieleckpunkte der Innenkante an der Wand – für STEP eine Regelfläche statt vieler Rechtecke
 * @returns {{ faces: number[][][][], ruled } | null}  faces: ebene Flächen, je eine Liste von Dreiecken; ruled: dieselbe
 *   Rippe aus ebenen Seiten, Regelflächen (Gitter mit Vorzeichen, wie plate-body.js) und ebenen Vierecken
 */
function extrude(poly, phi, w, chain = null) {
  const u = [Math.cos(phi), Math.sin(phi)], v = [-Math.sin(phi), Math.cos(phi)];
  const half = typeof w === "function" ? p => w(p) / 2 : () => w / 2;
  const at = (p, sign) => { const [rho, z] = p, side = sign * half(p); return [rho * u[0] + side * v[0], rho * u[1] + side * v[1], z]; };
  const n = poly.length, hub = 1;
  // Fächer (hub, k, k+1) für k = 2 … n−2, dazu (hub, n−1, 0)
  const fan = [];
  for (let k = 2; k < n - 1; k++) fan.push([hub, k, k + 1]);
  fan.push([hub, n - 1, 0]);
  const area = ([a, b, c]) => (poly[b][0] - poly[a][0]) * (poly[c][1] - poly[a][1]) - (poly[b][1] - poly[a][1]) * (poly[c][0] - poly[a][0]);
  if (!fan.every(f => area(f) > 1e-9)) return null;

  // ebene Flächen: die beiden Seiten (Fächer) und je Kante des Vielecks ein Rechteck
  const faces = [[], []];
  for (const [a, b, c] of fan) {
    faces[0].push(...oriented(at(poly[a], 1), at(poly[b], 1), at(poly[c], 1), [v[0], v[1], 0]));
    faces[1].push(...oriented(at(poly[a], -1), at(poly[b], -1), at(poly[c], -1), [-v[0], -v[1], 0]));
  }
  const outward = (p, q) => [(q[1] - p[1]) * u[0], (q[1] - p[1]) * u[1], -(q[0] - p[0])];   // nach außen: (dz, −dρ) in (ρ, z)
  for (let i = 0; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n], dir = outward(p, q);
    const a = at(p, 1), b = at(q, 1), c = at(q, -1), d = at(p, -1);
    faces.push([...oriented(a, b, c, dir), ...oriented(a, c, d, dir)]);
  }

  // Für STEP: Seiten eben, die Innenkante entlang der Wand (chain: Vieleckpunkte from … to) als Regelfläche in Abschnitten
  // (ruledCuts), die übrigen Kanten je ein ebenes Viereck (Gitter 2 × 2)
  const sign = (grid, dir) => { const g = gridArea(grid); return Math.sign(g[0] * dir[0] + g[1] * dir[1] + g[2] * dir[2]); };
  const strip = pts => {
    const grid = [pts.map(p => at(p, 1)), pts.map(p => at(p, -1))];
    const dir = pts.slice(1).reduce((s, q, k) => s.map((x, j) => x + outward(pts[k], q)[j]), [0, 0, 0]);
    return { grid, sign: sign(grid, dir), along: commonParams(grid) };
  };
  const ruled = [{ triangles: faces[0] }, { triangles: faces[1] }];
  const [from, to] = chain ?? [n, n];
  for (let i = 0; i < n; i++) if (i < from || i >= to) ruled.push(strip([poly[i], poly[(i + 1) % n]]));
  if (chain) {
    const cuts = ruledCuts([poly.slice(from, to + 1).map(p => at(p, 1)), poly.slice(from, to + 1).map(p => at(p, -1))]);
    for (let c = 0; c + 1 < cuts.length; c++) ruled.push(strip(poly.slice(from + cuts[c], from + cuts[c + 1] + 1)));
  }
  return { faces, ruled };
}

/**
 * Affine Dicke über der Rippenebene durch drei Punkte: wR in R, wE in E, wT in T.
 * @returns {{ a: number, b: number, c: number }}  Dicke = a·ρ + b·z + c
 */
export function taperOf(R, E, T, wR, wE, wT) {
  // a·ρ + b·z + c durch die drei Punkte (Cramer)
  const det = (R[0] - T[0]) * (E[1] - T[1]) - (E[0] - T[0]) * (R[1] - T[1]);
  const a = ((wR - wT) * (E[1] - T[1]) - (wE - wT) * (R[1] - T[1])) / det;
  const b = ((R[0] - T[0]) * (wE - wT) - (E[0] - T[0]) * (wR - wT)) / det;
  return { a, b, c: wT - a * T[0] - b * T[1] };
}

/**
 * Dicke einer Stützrippe im Punkt p = [ρ, z] ihrer Ebene (shape aus flangeRibs().shapes).
 * @param full  volle Dicke (ohne Verjüngung)
 */
export function ribWidth(shape, [rho, z], full) {
  const t = shape?.taper;
  return t ? t.a * rho + t.b * z + t.c : full;
}

const ROUND_STATION_GAP = 0.05;   // Stationen entlang der Schräge: näher beieinander fallen zusammen [mm]
const ROUND_MIN_DEPTH = 0.2;      // Stationen an der Spitze (in der Wand) entfallen, wo die Rippe dünner ist als das [mm]
const ROUND_SLANT_MAX = 4;        // Kehle schräg zum Querschnitt: Höhe höchstens das 4-Fache des Radius
const ROUND_STEP = 0.5;           // Stationen entlang der Schräge höchstens so weit auseinander [mm]
const ROUND_FOOT_GAP = 0.05;      // Kehlenfuß mindestens so weit über der Unterkante [mm]

/**
 * Stützrippe mit verrundeten Kanten als Profilkörper entlang der Schräge E → T (Flanschrand → über die Spitze hinaus in die Wand).
 *
 * Rippenebene in (ρ, z); u: Richtung der Schräge, m: ihre Normale nach außen. Station s: Punkt H = E + s·u; der Querschnitt
 * (Profil aus plate-body.js, Höhe h = −Tiefe entlang m, oben die Schräge h = 0) reicht bis zur Unterkante der Rippe (Boden in
 * der Platte bzw. eingebettete Innenkante, erster Treffer der Geraden H − d·m). Die Kehle sitzt, wo diese Gerade die Platten-
 * bzw. Wandfläche trifft (je Seite die Wand im Abstand der Kehlenfüße); ihre Höhe entlang m ist r / cos(Winkel zur Fläche)
 * – der Schnitt einer Kreiskehle längs der Kante. Wird die Rippe zur Spitze bzw. zum Rand niedriger, wird die Kehle flacher,
 * die Kopfrundung bleibt (sie taucht in Platte und Wand ein).
 *
 * Abbildung in die Welt (toWorld): Quer o um die Verjüngung skaliert (|o| ≤ halbe Dicke), Kehlen außen daneben unverändert
 * breit. Die Seitenflächen bleiben eben.
 * @returns {{ faces, ruled, overlap } | null}  overlap: Rauminhalt in Platte und Wand [mm³]
 */
function roundedRib({ phi, E, T, deep, zb, th, levels, walls, w, taper, rK, rW }) {
  const c = Math.cos(phi), sn = Math.sin(phi), hw = w / 2, K = levels.length - 1;
  const L = Math.hypot(T[0] - E[0], T[1] - E[1]);
  if (!(L > 1)) return null;
  const u = [(T[0] - E[0]) / L, (T[1] - E[1]) / L];
  let m = [u[1], -u[0]];
  if (m[0] * (deep[0][0] - E[0]) + m[1] * (deep[0][1] - E[1]) > 0) m = [-m[0], -m[1]];
  const H = s => [E[0] + s * u[0], E[1] + s * u[1]];
  const at = (s, h) => [E[0] + s * u[0] + h * m[0], E[1] + s * u[1] + h * m[1]];

  // erster Treffer der Geraden P − d·m (d > 0) auf dem Linienzug; f = 1 / cos(Winkel zwischen m und Flächennormale)
  const hit = (P, line) => {
    let best = null;
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], e = [line[i + 1][0] - a[0], line[i + 1][1] - a[1]], g = [a[0] - P[0], a[1] - P[1]];
      const det = m[0] * e[1] - m[1] * e[0];                   // det[−m, −e]
      if (Math.abs(det) < 1e-12) continue;
      const d = (g[1] * e[0] - g[0] * e[1]) / det, t = (m[1] * g[0] - m[0] * g[1]) / det;
      if (t < -1e-9 || t > 1 + 1e-9 || !(d > 1e-9) || (best && d >= best.d)) continue;
      const cos = Math.abs(m[0] * -e[1] + m[1] * e[0]) / Math.hypot(...e);
      best = { d, f: 1 / Math.max(cos, 1 / ROUND_SLANT_MAX) };
    }
    return best;
  };
  const far = E[0] + 50;
  const bottomLine = [[far, zb], [deep[0][0], zb], ...deep, T];   // T: Ende der Schräge in der Wand, über dem letzten Punkt
  const surfaceLine = reach => {
    const top = [reach[K] + 10 * (reach[K] - reach[K - 1]), levels[K] + 10 * (levels[K] - levels[K - 1])];
    return [[far, th], [reach[0], th], ...reach.map((r, k) => [r, levels[k]]), top];
  };
  const reachAt = (reach, z) => {
    if (z <= levels[0]) return reach[0];
    for (let k = 1; k <= K; k++) if (z <= levels[k]) return reach[k - 1] + (reach[k] - reach[k - 1]) * (z - levels[k - 1]) / (levels[k] - levels[k - 1]);
    return reach[K];
  };
  const lines = walls.map(({ reach }) => surfaceLine(reach)), last = walls.length - 1;
  // Tiefe der Fläche (Platte/Wand) unter H; 0, wenn H schon in der Wand liegt (Spitze)
  const surface = (P, reach, line) => {
    if (P[0] < reachAt(reach, P[1])) return { d: 0, f: hit(P, line)?.f ?? 1 };
    return hit(P, line) ?? { d: 0, f: 1 };
  };

  const proj = p => (p[0] - E[0]) * u[0] + (p[1] - E[1]) * u[1];
  // Stationen: alle Knicke der Linienzüge (Projektion auf u) und gleichmäßig dazwischen (Kehle und Kopf ändern sich nicht
  // linear: flacher werden, Wechsel Platte ↔ Wand); simplifyPlate dünnt danach aus
  const even = Array.from({ length: Math.ceil(L / ROUND_STEP) + 1 }, (_, k) => Math.min(L, k * ROUND_STEP));
  const raw = [...even, L, ...[bottomLine, lines[0], lines[last]].flat().map(proj)].filter(s => s >= 0 && s <= L).sort((a, b) => a - b);
  const stations = raw.filter((s, i) => i === 0 || s - raw[i - 1] > ROUND_STATION_GAP);

  const path = [], rows = [], info = [];
  for (const s of stations) {
    const P = H(s), b = hit(P, bottomLine);
    if (!b || b.d < ROUND_MIN_DEPTH) continue;
    const depth = walls.map(({ reach }, j) => surface(P, reach, lines[j]));
    const side = i => {
      const sf = depth[i ? last : 0], vFull = rW * sf.f, avail = sf.d;
      const v = avail >= vFull + rK ? vFull : vFull * Math.max(0, avail) / (vFull + rK);
      // Fuß unter der Fläche und unter Kehle + Kopf, aber über der Unterkante (sonst entartet die Stirnfläche)
      return { a: rW, v, base: Math.max(Math.min(-(sf.d + ROOT_DIP * sf.f), -(v + rK)), -b.d + ROUND_FOOT_GAP) };
    };
    const row = { top: 0, bottom: -b.d };
    if (rW > 0) row.root = [side(0), side(1)];
    if (rK > 0) row.head = [{ a: rK, b: rK }, { a: rK, b: rK }];
    path.push([s, 0]); rows.push(row);
    info.push({ s, depth: depth.map(q => q.d) });
  }
  if (rows.length < 2) return null;

  // lokal [s, h, −o] (plateBody: Weg entlang x, Normale −z) → Welt
  const scale = P => taper ? ribWidth({ taper }, P, w) / w : 1;
  const toWorld = ([x, h, zz]) => {
    const o = -zz, P = at(x, h), k = scale(P), ao = Math.abs(o);
    const q = ao <= hw ? o * k : Math.sign(o) * (ao - hw + hw * k);
    return [P[0] * c - q * sn, P[0] * sn + q * c, P[1]];
  };
  // Orientierung: Spatprodukt der Bilder der lokalen Achsen (s → u, h → m, z → −V)
  const ex = [u[0] * c, u[0] * sn, u[1]], ey = [m[0] * c, m[0] * sn, m[1]], ez = [sn, -c, 0];
  const flip = ex[0] * (ey[1] * ez[2] - ey[2] * ez[1]) - ex[1] * (ey[0] * ez[2] - ey[2] * ez[0]) + ex[2] * (ey[0] * ez[1] - ey[1] * ez[0]) < 0;

  const thin = simplifyPlate(path, rows);
  const body = plateBody(thin.path, thin.path.map(() => w), thin.rows, { map: toWorld, flip });
  const faces = body.faces.map(f => f.map(tri => { const q = tri.map(toWorld); return flip ? [q[0], q[2], q[1]] : q; }));

  // Überlapp: je Station der Querschnitt unter der Fläche (Tiefe der Fläche quer linear zwischen den gemessenen Abständen),
  // quer numerisch über profileTop; der Kern um die Verjüngung skaliert
  const N = 48, span = hw + rW;
  const surfaceAt = (depth, o) => {
    if (o <= walls[0].o) return depth[0];
    for (let j = 1; j <= last; j++) if (o <= walls[j].o) return depth[j - 1] + (depth[j] - depth[j - 1]) * (o - walls[j - 1].o) / (walls[j].o - walls[j - 1].o);
    return depth[last];
  };
  const area = (row, { s, depth }) => {
    const k = scale(at(s, (row.bottom - surfaceAt(depth, 0)) / 2));
    let A = 0;
    for (let j = 0; j < N; j++) {
      const o = -span + (j + 0.5) * 2 * span / N, top = profileTop(row, hw, o);
      if (top === null) continue;
      A += Math.max(0, Math.min(top, -surfaceAt(depth, o)) - row.bottom) * (Math.abs(o) <= hw ? k : 1);
    }
    return A * 2 * span / N;
  };
  let overlap = 0;
  for (let i = 0; i + 1 < rows.length; i++) overlap += (info[i + 1].s - info[i].s) * (area(rows[i], info[i]) + area(rows[i + 1], info[i + 1])) / 2;
  return { faces, ruled: body.ruled, overlap };
}

/**
 * Rippen zu einem aufgelösten Flansch.
 * @param surfaces  Flächen des Außenkörpers der Schale (surfacesOf), ab z = Plattendicke
 * @param layout    flangeLayout-Ergebnis mit ribs { thickness, length, end? } – end: { rim, tip } Endbreiten [mm]
 *                  (null = gleich dick): die Rippe ist an der Ecke Wand ↔ Platte voll dick und läuft zum
 *                  Flanschrand (rim) und zur Spitze am Horn, Richtung Mund (tip), linear auf diese Breiten zu (ribWidth)
 * @param nRim      Ecken des Flanschrands (res.flange)
 * @param wall      Wandstärke der Schale [mm]
 * @param rimRound  Verrundung des Flanschrands auf der Hornseite [mm]: die Rippen enden davor
 * @returns {{ surfaces: object[], shapes: { phi, poly }[], overlap: number, count: number, length: number }}
 *   surfaces: je Rippe ein geschlossener Körper (section "flansch"); overlap: Volumen [mm³], das
 *   die Rippen in Platte und Wand hinein überlappen; length: kürzeste wirksame Länge entlang des
 *   Horns [mm] (0 ohne Rippen); count: erzeugte Rippen; shapes: Winkel φ [rad] und Vieleck [[ρ, z], …]
 *   je Rippe (für die Zeichnung), dazu taper = { a, b, c } (Dicke a·ρ + b·z + c) oder null und tip = [ρ, z]: Spitze auf der Außenwand
 */
export function flangeRibs(surfaces, layout, nRim, wall, rimRound = 0) {
  const { ribs, holes, thickness: th } = layout;
  const none = { surfaces: [], shapes: [], overlap: 0, count: 0, length: 0 };
  const w = ribs?.thickness, count = holes?.count;
  if (!(w > 0) || !(ribs.length > RIB_START) || !(count > 0)) return none;
  const endOf = v => v == null ? w : Math.max(0, Math.min(w, v));
  const wRim = endOf(ribs.end?.rim), wTip = endOf(ribs.end?.tip), tapered = Math.min(wRim, wTip) < w - 1e-9;

  // verrundete Kanten: Kopfradius höchstens die halbe Dicke, Kehle zu Platte und Wand
  const rK = Math.min(Math.max(0, ribs.edges?.head ?? 0), w / 2), rW = Math.max(0, ribs.edges?.root ?? 0), round = rK > 0 || rW > 0;

  const rim = (layout.diameter / 2 - rimRound) * Math.cos(Math.PI / nRim);   // Flanschrand (vor der Verrundung): einbeschriebener Kreis
  const rEnd = Math.sqrt(Math.max(0, rim ** 2 - (w / 2 + rW) ** 2)) - 0.05;   // auch die Kehlen bleiben im Rand
  const dPlate = Math.min(RIB_EMBED_PLATE, th / 2);
  const tris = surfaceTriangles(surfaces);
  const levels = Array.from({ length: RIB_SAMPLES + 1 }, (_, k) => th + RIB_START + (ribs.length - RIB_START) * k / RIB_SAMPLES);
  const slices = levels.map(z => sliceSegments(tris, z));

  const out = [], shapes = [];
  let overlap = 0, shortest = Infinity;
  for (let i = 0; i < count; i++) {
    const phi = (holes.angle + 360 * (i + 0.5) / count) * Math.PI / 180;
    const c = Math.cos(phi), s = Math.sin(phi);
    const reach = [];
    for (const segs of slices) {
      const rho = rayReach(segs, c, s);
      if (rho === null || rho > rEnd - RIB_TOP_MARGIN) break;
      reach.push(rho);
    }
    const K = reach.length - 1;
    if (K < 2) { shortest = 0; continue; }
    // Seitlich weicht die Wand zurück (gerundete Ecke): die Einbettung muss auch an den Seiten der Rippe
    // bis in die Wand reichen. Wand in 5 Abständen quer zur Rippe messen (side = −hw … hw).
    const hw = w / 2, sides = [-1, -0.5, 0, 0.5, 1].map(f => f * hw);
    const wallAt = sides.map(side => reach.map((rho, k) => rayReach(slices[k], c, s, side) ?? rho));   // [Seite][Stufe]
    // Kehlen: Wand auch an ihren Füßen (±(w/2 + rW)) – die Einbettung reicht bis hinter die Fläche dort
    const feet = rW > 0 ? [-1, 1].map(f => reach.map((rho, k) => rayReach(slices[k], c, s, f * (hw + rW)) ?? rho)) : null;
    const e0 = Math.min(RIB_EMBED_WALL, 0.4 * wall);
    const embed = reach.map((rho, k) => Math.min(e0 + Math.max(0, rho - Math.min(wallAt[0][k], wallAt[4][k])), 0.95 * wall));
    const embedDeep = feet ? reach.map((rho, k) => Math.max(embed[k], Math.min(e0 + Math.max(0, rho - Math.min(feet[0][k], feet[1][k])), 0.95 * wall))) : embed;
    const inner = reach.map((rho, k) => [rho - embed[k], k === 0 ? th : levels[k]]);   // von der Platte nach oben
    const zb = th - dPlate;
    // Schräge vom Rand E durch die Spitze auf der Außenwand W (Höhe Plattendicke + wirksame Länge), über W hinaus bis über die
    // eingebettete Innenkante (Tin, in der Wand: darüber läuft die Wand nach außen). Bis 2026-12 zielte die Schräge auf inner[K]
    // und traf die Außenwand 4–6 mm unter der eingestellten Länge (entscheidungen.md); so wie hier baut auch der STEP (stuetzrippen.js)
    const E = [rEnd, th], W = [reach[K], levels[K]];
    // Über der obersten Stufe folgt die Innenkante weiter der Außenwand in der Tiefe embed[K], bis die Schräge sie trifft (Tin). Bis
    // 2026-12-18 ging sie dort senkrecht (ρ fest) bis zur Schräge – öffnet sich die Wand (Radialhorn, Seitenwand) und ist die Schräge fast
    // achsparallel (Flanschrand nahe der Wand), lag dieses Stück weit oben im Luftkanal (Länge 150: bis z 187). Weicht die Wand nicht
    // nach außen, trifft die Schräge die Tiefe embed[K] schon bei ρ = inner[K]: wie bisher.
    const slopeAt = z => E[0] + (W[0] - E[0]) * (z - E[1]) / (W[1] - E[1]);
    const zFix = E[1] + (W[1] - E[1]) * (E[0] - inner[K][0]) / (E[0] - W[0]);
    const deepAt = z => { const rho = rayReach(sliceSegments(tris, z), c, s); return rho === null ? null : rho - embed[K]; };
    const gap = z => { const r = deepAt(z); return r === null ? -1 : slopeAt(z) - Math.max(r, inner[K][0]); };
    let zT = zFix;
    if (gap(zFix) < 0) { let lo = W[1], hi = zFix; for (let it = 0; it < 50; it++) { const m = (lo + hi) / 2; gap(m) > 0 ? (lo = m) : (hi = m); } zT = lo; }
    const Tin = [slopeAt(zT), zT];
    const above = Array.from({ length: 3 }, (_, j) => W[1] + (zT - W[1]) * (j + 1) / 4).map(z => [Math.max(deepAt(z) ?? inner[K][0], inner[K][0]), z]).filter(p => p[0] < slopeAt(p[1]));
    // gegen den Uhrzeigersinn: Ende unten, Ende oben (= Plattenfläche), Schräge bis Tin, Innenkante nach unten, Boden
    const poly = [[rEnd, zb], E, Tin, ...above.slice().reverse(), ...inner.slice().reverse(), [inner[0][0], zb]];
    // Verjüngung: Dicke affin in (ρ, z) – voll an der Ecke Wand ↔ Platte (R), eigene Endbreiten am
    // Flanschrand (E) und an der Spitze auf der Wand (W); dazwischen linear
    const taper = tapered ? taperOf([reach[0], th], E, W, w, wRim, wTip) : null;
    if (round) {
      // Schräge wie ohne Verrundung (E → Tin); die Unterkante reicht auch hinter die Wand an den Kehlenfüßen (deep)
      const deep = reach.map((rho, k) => [rho - embedDeep[k], k === 0 ? th : levels[k]]);
      const walls = [...(feet ? [{ o: -(hw + rW), reach: feet[0] }] : []), ...sides.map((o, j) => ({ o, reach: wallAt[j] })), ...(feet ? [{ o: hw + rW, reach: feet[1] }] : [])];
      const body = roundedRib({ phi, E, T: Tin, deep, zb, th, levels: levels.slice(0, K + 1), walls, w, taper, rK, rW });
      if (!body) { shortest = 0; continue; }
      shapes.push({ phi, poly, taper, tip: W });
      out.push({ name: `flangeRib${i}`, section: "flansch", oriented: true, rib: true, triangles: body.faces.flat(), faces: body.faces, ruled: body.ruled });
      overlap += body.overlap;
      shortest = Math.min(shortest, levels[K] - th);
      continue;
    }
    const width = taper ? p => ribWidth({ taper }, p, w) : w;
    const body = extrude(poly, phi, width, [3, 3 + K]), solid = body?.faces;
    if (!solid) { shortest = 0; continue; }
    shapes.push({ phi, poly, taper, tip: W });
    out.push({ name: `flangeRib${i}`, section: "flansch", oriented: true, rib: true, triangles: solid.flat(), faces: solid, ruled: body.ruled });
    // Überlapp mit Platte und Wand: Platte unter der Plattenfläche, Wand über Stufen und Breite (Trapez)
    const widthAt = (k, j) => Math.max(0, wallAt[j][k] - inner[k][0]);
    const scale = k => taper ? ribWidth({ taper }, [reach[k], levels[k]], w) / w : 1;   // schmalere Rippe: Anteil der vollen Breite
    const across = k => scale(k) * hw / 2 * (widthAt(k, 0) / 2 + widthAt(k, 1) + widthAt(k, 2) + widthAt(k, 3) + widthAt(k, 4) / 2);
    let wallOverlap = 0;
    for (let k = 0; k < K; k++) wallOverlap += (inner[k + 1][1] - inner[k][1]) * (across(k) + across(k + 1)) / 2;
    // Stück über der obersten Stufe, ganz in der Wand (Schräge außerhalb der Innenkante, beide in der Wand): inner[K], W, Tin, above
    const cap = [inner[K], W, Tin, ...above.slice().reverse()];
    const capArea = Math.abs(cap.reduce((a, p, j) => { const q = cap[(j + 1) % cap.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
    wallOverlap += (ribWidth({ taper }, W, w) + ribWidth({ taper }, Tin, w)) / 2 * capArea;
    const plateWidth = taper ? (ribWidth({ taper }, [inner[0][0], th], w) + ribWidth({ taper }, [rEnd, th], w)) / 2 : w;   // Dicke linear in ρ
    overlap += wallOverlap + plateWidth * (rEnd - inner[0][0]) * dPlate;
    shortest = Math.min(shortest, levels[K] - th);
  }
  return { surfaces: out, shapes, overlap, count: out.length, length: out.length ? shortest : 0 };
}
