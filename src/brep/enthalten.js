/**
 * Steckt ein Körper ganz in einem anderen? Ohne Boolean, an zwei geschlossenen Dreiecksnetzen. Fehlt ein Stück, verläuft dort die Oberfläche
 * des Ganzen durch das Innere des Teils. Liegt also kein Punkt der Oberfläche des Ganzen im Teil (tiefer als tol) und je zusammenhängendem
 * Teil ein innerer Punkt im Ganzen, dann ist das Teil ganz enthalten. Geprüft an jedem Dreieck des Ganzen: Ecken, Kantenmitten, Schwerpunkt.
 * Ersetzt den Kontrollschnitt „Teil minus Ganzes“ (100–150 s je Horn, die Hälfte der Prüfung; gemessen 2026-12-24).
 */

// schräg zur Höhenachse: senkrechte Wände erscheinen im Raster nicht als Strich
const SX = 0.013717, SZ = 0.008943, CELL = 4;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const flat = p => [p[0] - SX * p[1], p[2] - SZ * p[1]];

/** Quadrat des Abstands Punkt–Dreieck. */
function dist2(p, [a, b, c]) {
  const ab = sub(b, a), ac = sub(c, a), n = cross(ab, ac), nn = dot(n, n);
  const edge = (u, v) => { const d = sub(v, u), w = sub(p, u), s = Math.max(0, Math.min(1, dot(w, d) / (dot(d, d) || 1))), q = sub(w, d.map(x => x * s)); return dot(q, q); };
  if (nn > 0) {
    const w = sub(p, a), g = dot(cross(ab, w), n) / nn, h = dot(cross(w, ac), n) / nn;
    if (g >= 0 && h >= 0 && g + h <= 1) return dot(w, n) ** 2 / nn;
  }
  return Math.min(edge(a, b), edge(b, c), edge(c, a));
}

// Seite des Punkts zur Kante u–v im Raster; beide Nachbardreiecke rechnen dieselbe Zahl (feste Reihenfolge), ein Punkt auf der Kante zählt genau einmal
const side = (u, v, x, z) => {
  const swap = u[0] > v[0] || (u[0] === v[0] && u[1] > v[1]), [a, b] = swap ? [v, u] : [u, v];
  return ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0) !== swap;
};

/** Geschlossenes Netz zum Abfragen. @returns {{ inside(p), near(p, tol) }}  near nur für tol ≤ reach */
export function solidOfMesh(triangles, reach) {
  const columns = new Map(), cells = new Map(), F = triangles.map(t => t.map(flat));
  const put = (m, k, i) => { const l = m.get(k); if (l) l.push(i); else m.set(k, [i]); }, at = v => Math.floor(v / CELL);
  const key = (i, j, k) => (i + 2048) * 16777216 + (j + 2048) * 4096 + (k + 2048);
  triangles.forEach((t, n) => {
    const f = F[n], lo = [0, 1].map(k => at(Math.min(f[0][k], f[1][k], f[2][k]))), hi = [0, 1].map(k => at(Math.max(f[0][k], f[1][k], f[2][k])));
    for (let i = lo[0]; i <= hi[0]; i++) for (let k = lo[1]; k <= hi[1]; k++) put(columns, key(i, 0, k), n);
    const a = [0, 1, 2].map(k => at(Math.min(t[0][k], t[1][k], t[2][k]) - reach)), b = [0, 1, 2].map(k => at(Math.max(t[0][k], t[1][k], t[2][k]) + reach));
    const N = cross(sub(t[1], t[0]), sub(t[2], t[0])), l = Math.hypot(...N) || 1, half = CELL * Math.sqrt(3) / 2 + reach;
    for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) for (let k = a[2]; k <= b[2]; k++)
      if (Math.abs(dot(sub([(i + 0.5) * CELL, (j + 0.5) * CELL, (k + 0.5) * CELL], t[0]), N)) / l <= half) put(cells, key(i, j, k), n);
  });
  return {
    inside(p) {
      const [x, z] = flat(p);
      let odd = false;
      for (const n of columns.get(key(at(x), 0, at(z))) ?? []) {
        const [a, b, c] = F[n], s = side(a, b, x, z);
        if (s !== side(b, c, x, z) || s !== side(c, a, x, z)) continue;
        // Höhe der Dreiecksebene über (x, z)
        const D = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (D === 0) continue;
        const u = ((x - a[0]) * (c[1] - a[1]) - (z - a[1]) * (c[0] - a[0])) / D, v = ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])) / D, t = triangles[n];
        if (t[0][1] + u * (t[1][1] - t[0][1]) + v * (t[2][1] - t[0][1]) > p[1]) odd = !odd;
      }
      return odd;
    },
    near: (p, tol) => (cells.get(key(at(p[0]), at(p[1]), at(p[2]))) ?? []).some(n => dist2(p, triangles[n]) <= tol * tol),
  };
}

/**
 * Stellen, an denen vom Teil etwas fehlt (leer: ganz enthalten).
 * @param pieces  je zusammenhängendem Körper des Teils sein Netz (Dreiecke, geschlossen)
 * @param whole   Netz des Ganzen
 * @param tol     Tiefe [mm], ab der ein Punkt als innen gilt: mindestens die Abweichung beider Netze von ihren Flächen zusammen
 * @param confirm Punkt der Oberfläche des Ganzen, der nach den Netzen im Teil liegt: wirklich? (genaue Nachmessung an den Flächen; ein Netz kann
 *   örtlich weiter danebenliegen als vorgegeben)
 * @param skip    Punkt, an dem das Teil mit Absicht fehlt (Bohrung)
 * @returns {number[][]} Punkte
 */
export function missingSpots(pieces, whole, tol, confirm = () => true, skip = () => false) {
  const mid = (...p) => [0, 1, 2].map(k => p.reduce((a, q) => a + q[k], 0) / p.length), body = solidOfMesh(whole, tol), out = [];
  for (const piece of pieces) {
    const part = solidOfMesh(piece, tol);
    const deep = p => part.inside(p) && !part.near(p, tol), found = new Map();
    for (const [a, b, c] of whole) for (const p of [a, b, c, mid(a, b), mid(b, c), mid(c, a), mid(a, b, c)]) if (deep(p) && !skip(p)) found.set(p.join(), p);
    out.push(...[...found.values()].filter(confirm));
    // ein innerer Punkt: von der Mitte eines Dreiecks nach innen
    let start = null;
    for (const d of [20, 5, 3]) for (const t of piece) {
      if (start) break;
      const N = cross(sub(t[1], t[0]), sub(t[2], t[0])), l = Math.hypot(...N), m = mid(...t), p = m.map((v, k) => v - d * tol * N[k] / l);
      if (l > 0 && deep(p) && !skip(p)) start = p;
    }
    if (!start) throw new Error("Enthalten: kein innerer Punkt gefunden");
    if (!body.inside(start)) out.push(start);
  }
  return out;
}
