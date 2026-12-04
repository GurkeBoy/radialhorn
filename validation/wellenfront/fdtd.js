// 3D-Referenz: lineare Akustik im Zeitbereich (versetztes Gitter, finite Volumen) auf einem rechtwinkligen Gitter, ohne jede Annahme
// über Wellenfronten oder Mundabstrahlung. Nur für die Studie, nicht Teil der App. SI-Einheiten, e^{+jωt}.
//   Wände   schallhart; angeschnittene Zellen zählen mit ihrem Luftanteil (Volumen und Flächen), keine Treppenstufen
//   Hals    ebener Kolben bei z = 0 (überall gleiche Schnelle) mit einem kurzen Puls
//   Außen   Gitter nach außen gestreckt, am Rand absorbierende Schicht (PML, aufgeteilte Druckanteile)
// Gerechnet wird ein Viertel (x ≥ 0 seitlich, y ≥ 0 hoch, z Hornachse). Die Geometrie ist je Säule (x, z) beschrieben:
// top(x, z) = Höhe der Luft über der Mittelebene (0: fest, Infinity: offen). Ein Lauf liefert alle Frequenzen.

/**
 * Gitterkanten einer Achse: bis core in gleichen Schritten h, dann wachsend (×grow, höchstens hMax) um far weiter, dann pml Zellen.
 * @returns {{ edges: number[], inner: number }}  inner: Beginn der absorbierenden Schicht
 */
export function axisEdges({ core, h, far, hMax, grow = 1.12, pml = 20 }) {
  const edges = [0];
  const n = Math.ceil(core / h - 1e-9);
  for (let i = 1; i <= n; i++) edges.push(i * h);
  const start = edges.at(-1);
  let step = h;
  while (edges.at(-1) < start + far - 1e-9) {
    step = Math.min(step * grow, hMax);
    edges.push(edges.at(-1) + step);
  }
  const inner = edges.at(-1);
  for (let i = 0; i < pml; i++) edges.push(edges.at(-1) + step);
  return { edges, inner };
}

const SUB = 6;   // Stützstellen je Richtung für die Luftanteile angeschnittener Zellen

/** Höhen top an den Stützstellen (x, z) einer Säulenfläche; xs, zs sind die Stützstellen. */
const heights = (top, xs, zs) => xs.flatMap(x => zs.map(z => top(x, z)));
const middle = (a, b) => Array.from({ length: SUB }, (_, i) => a + (b - a) * (i + 0.5) / SUB);
/** Mittlerer Luftanteil des Höhenbereichs [y0, y1] über die Stützstellen. */
const fill = (tops, y0, y1) => tops.reduce((sum, t) => sum + (t >= y1 ? 1 : t <= y0 ? 0 : (t - y0) / (y1 - y0)), 0) / tops.length;

/**
 * @param top   (x, z) ⇒ Lufthöhe [m]
 * @param axes  { x, y, z } je { edges, inner }
 * @param c, rho Luft
 * @returns Gitter mit offenen Flächen (je Zelle die linke, untere, hintere) und Volumen
 */
export function buildGrid({ top, axes, c }, cfl = 0.8) {
  const ex = axes.x.edges, ey = axes.y.edges, ez = axes.z.edges;
  const nx = ex.length - 1, ny = ey.length - 1, nz = ez.length - 1, n = nx * ny * nz;
  const Ax = new Float32Array(n), Ay = new Float32Array(n), Az = new Float32Array(n), V = new Float64Array(n);
  const diff = e => Array.from({ length: e.length - 1 }, (_, i) => e[i + 1] - e[i]);
  const dx = diff(ex), dy = diff(ey), dz = diff(ez);
  const hMin = Math.min(...dx, ...dy, ...dz);
  const dt = cfl / (c * Math.sqrt(1 / dx.reduce((a, b) => Math.min(a, b)) ** 2 + 1 / dy.reduce((a, b) => Math.min(a, b)) ** 2 + 1 / dz.reduce((a, b) => Math.min(a, b)) ** 2));

  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      const xs = middle(ex[i], ex[i + 1]), zs = middle(ez[k], ez[k + 1]);
      const body = heights(top, xs, zs);
      const left = i > 0 ? heights(top, [ex[i]], zs) : null;
      const back = heights(top, xs, [k > 0 ? ez[k] : 1e-9]);       // am Hals knapp vor der Ebene z = 0
      for (let j = 0; j < ny; j++) {
        const m = (i * ny + j) * nz + k, y0 = ey[j], y1 = ey[j + 1];
        V[m] = fill(body, y0, y1) * dx[i] * dy[j] * dz[k];
        if (left) Ax[m] = fill(left, y0, y1) * dy[j] * dz[k];
        Az[m] = fill(back, y0, y1) * dx[i] * dy[j];
        if (j > 0) Ay[m] = body.reduce((a, t) => a + (t > y0 ? 1 : 0), 0) / body.length * dx[i] * dz[k];
      }
    }
  }

  // Flächen ohne Luft dahinter sind zu
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    const m = (i * ny + j) * nz + k;
    if (i > 0 && !(V[m] > 0 && V[m - ny * nz] > 0)) Ax[m] = 0;
    if (j > 0 && !(V[m] > 0 && V[m - nz] > 0)) Ay[m] = 0;
    if (k > 0 && !(V[m] > 0 && V[m - 1] > 0)) Az[m] = 0;
    if (k === 0 && !(V[m] > 0)) Az[m] = 0;
  }

  // Stabilität: sehr kleine Zellreste bekommen so viel Volumen, wie der Zeitschritt braucht (Gershgorin-Schranke)
  const invV = new Float32Array(n);
  let raised = 0;
  const sx = nx * ny > 0 ? ny * nz : 0;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    const m = (i * ny + j) * nz + k;
    if (!(V[m] > 0)) continue;
    let sum = 0;
    if (i > 0) sum += Ax[m] / ((dx[i - 1] + dx[i]) / 2);
    if (i < nx - 1) sum += Ax[m + sx] / ((dx[i] + dx[i + 1]) / 2);
    if (j > 0) sum += Ay[m] / ((dy[j - 1] + dy[j]) / 2);
    if (j < ny - 1) sum += Ay[m + nz] / ((dy[j] + dy[j + 1]) / 2);
    if (k > 0) sum += Az[m] / ((dz[k - 1] + dz[k]) / 2);
    if (k < nz - 1) sum += Az[m + 1] / ((dz[k] + dz[k + 1]) / 2);
    const needed = sum * (c * dt) ** 2 / (2 * 0.95);
    if (needed > V[m]) raised += needed - V[m];
    invV[m] = 1 / Math.max(V[m], needed);
  }
  const total = V.reduce((a, b) => a + b, 0);
  return { nx, ny, nz, dx, dy, dz, Ax, Ay, Az, V, invV, dt, hMin, axes, raisedShare: raised / total };
}

/** Dämpfungsfaktoren je Zelle bzw. Fläche einer Achse: neu = a·alt + b·dt·Änderung. */
function damping({ edges, inner }, dt, c, faces) {
  const n = edges.length - 1, width = edges.at(-1) - inner;
  const sigmaMax = width > 0 ? -2 * c * Math.log(1e-4) / width : 0;
  const a = new Float64Array(n), b = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const pos = faces ? edges[i] : (edges[i] + edges[i + 1]) / 2;
    const sigma = pos > inner && width > 0 ? sigmaMax * ((pos - inner) / width) ** 2 : 0;
    a[i] = (1 - sigma * dt / 2) / (1 + sigma * dt / 2);
    b[i] = 1 / (1 + sigma * dt / 2);
  }
  return { a, b };
}

/** Schnellen auf den inneren Flächen (zu = 0 bleibt 0). */
function updateVelocities({ nx, ny, nz, Ax, Ay, Az, p, ux, uy, uz, uxa, uxb, uya, uyb, uza, uzb }) {
  const sx = ny * nz, sy = nz;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const row = (i * ny + j) * nz;
      if (i > 0) {
        const a = uxa[i], b = uxb[i];
        for (let m = row; m < row + nz; m++) if (Ax[m] > 0) ux[m] = a * ux[m] - b * (p[m] - p[m - sx]);
      }
      if (j > 0) {
        const a = uya[j], b = uyb[j];
        for (let m = row; m < row + nz; m++) if (Ay[m] > 0) uy[m] = a * uy[m] - b * (p[m] - p[m - sy]);
      }
      for (let k = 1; k < nz; k++) {
        const m = row + k;
        if (Az[m] > 0) uz[m] = uza[k] * uz[m] - uzb[k] * (p[m] - p[m - 1]);
      }
    }
  }
}

/** Drücke, nach Richtungen aufgeteilt (für die absorbierende Schicht). */
function updatePressures({ nx, ny, nz, Ax, Ay, Az, invV, px, py, pz, p, ux, uy, uz, pxa, pxb, pya, pyb, pza, pzb }) {
  const sx = ny * nz, sy = nz;
  for (let i = 0; i < nx - 1; i++) {                  // die äußersten Zellen bleiben auf null (Ende der absorbierenden Schicht)
    const ax = pxa[i], bx = pxb[i];
    for (let j = 0; j < ny - 1; j++) {
      const row = (i * ny + j) * nz, ay = pya[j], by = pyb[j];
      for (let k = 0; k < nz - 1; k++) {
        const m = row + k, iv = invV[m];
        if (iv === 0) continue;
        const a = px[m] = ax * px[m] - bx * iv * (Ax[m + sx] * ux[m + sx] - Ax[m] * ux[m]);
        const b = py[m] = ay * py[m] - by * iv * (Ay[m + sy] * uy[m + sy] - Ay[m] * uy[m]);
        const d = pz[m] = pza[k] * pz[m] - pzb[k] * iv * (Az[m + 1] * uz[m + 1] - Az[m] * uz[m]);
        p[m] = a + b + d;
      }
    }
  }
}

/**
 * Puls durchlaufen lassen und Druck und Volumenfluss am Hals mitschreiben.
 * @param grid      aus buildGrid
 * @param duration  Rechenzeit [s]
 * @param fMax      höchste Frequenz, die der Puls anregen soll [Hz]
 * @returns {{ dt, p: Float64Array, q: Float64Array, area, dz0 }}  q: Volumenfluss des ganzen Horns zur halben Zeit davor
 */
export function simulatePulse(grid, { c, rho, duration, fMax, progress }) {
  const { nx, ny, nz, dx, dy, dz, Ax, Ay, Az, invV, dt, axes } = grid;
  const n = nx * ny * nz;
  const px = new Float64Array(n), py = new Float64Array(n), pz = new Float64Array(n), p = new Float64Array(n);
  const ux = new Float64Array(n), uy = new Float64Array(n), uz = new Float64Array(n);
  const pxA = damping(axes.x, dt, c, false), pyA = damping(axes.y, dt, c, false), pzA = damping(axes.z, dt, c, false);
  const uxA = damping(axes.x, dt, c, true), uyA = damping(axes.y, dt, c, true), uzA = damping(axes.z, dt, c, true);
  const gap = d => d.map((v, i) => i ? (d[i - 1] + v) / 2 : v);
  const gx = gap(dx), gy = gap(dy), gz = gap(dz);
  const K = rho * c * c;

  // Hals: offene Flächen in der Ebene z = 0
  const throat = [];
  let area = 0;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const m = (i * ny + j) * nz;
    if (Az[m] > 0) { throat.push(m); area += Az[m]; }
  }

  // Ableitung eines Gaußpulses, Schwerpunkt bei fMax/3
  const f0 = fMax / 3, tau = 1 / (Math.PI * f0 * Math.SQRT2), t0 = 5 * tau;
  const velocity = t => -(t - t0) / tau * Math.exp(-(((t - t0) / tau) ** 2) / 2);

  // Alles, was die beiden Schritte brauchen: Vorfaktoren je Achse, damit die inneren Schleifen nur noch Felder lesen
  const state = {
    nx, ny, nz, Ax, Ay, Az, invV, px, py, pz, p, ux, uy, uz,
    uxa: uxA.a, uya: uyA.a, uza: uzA.a, pxa: pxA.a, pya: pyA.a, pza: pzA.a,
    uxb: uxA.b.map((v, i) => v * dt / (rho * gx[i])), uyb: uyA.b.map((v, j) => v * dt / (rho * gy[j])), uzb: uzA.b.map((v, k) => v * dt / (rho * gz[k])),
    pxb: pxA.b.map(v => v * dt * K), pyb: pyA.b.map(v => v * dt * K), pzb: pzA.b.map(v => v * dt * K),
  };

  const steps = Math.ceil(duration / dt), pRec = new Float64Array(steps), qRec = new Float64Array(steps);
  for (let step = 0; step < steps; step++) {
    updateVelocities(state);
    const v = velocity((step + 0.5) * dt);
    for (const m of throat) uz[m] = v;

    updatePressures(state);

    let sum = 0;
    for (const m of throat) sum += Az[m] * p[m];
    pRec[step] = sum / area;
    qRec[step] = 4 * area * v;
    if (!Number.isFinite(sum)) throw new Error(`Rechnung instabil bei Schritt ${step}`);
    if (progress && step % 500 === 0) progress(step, steps);
  }
  return { dt, p: pRec, q: qRec, area: 4 * area, dz0: dz[0] };
}

/**
 * Akustische Impedanz am Hals [Pa·s/m³] aus den Zeitverläufen. Der Druck wird eine halbe Zelle vor dem Hals gemessen; die Luftmasse
 * dazwischen wird dazugezählt.
 */
export function impedanceFrom({ dt, p, q, area, dz0 }, freqs, rho) {
  return freqs.map(f => {
    const w = 2 * Math.PI * f;
    let pr = 0, pi = 0, qr = 0, qi = 0;
    for (let n = 0; n < p.length; n++) {
      const tp = w * (n + 1) * dt, tq = w * (n + 0.5) * dt;
      pr += p[n] * Math.cos(tp); pi -= p[n] * Math.sin(tp);
      qr += q[n] * Math.cos(tq); qi -= q[n] * Math.sin(tq);
    }
    const d = qr * qr + qi * qi;
    return { re: (pr * qr + pi * qi) / d, im: (pi * qr - pr * qi) / d + w * rho * dz0 / 2 / area };
  });
}
