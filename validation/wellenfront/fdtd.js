// 3D-Referenz: lineare Akustik im Zeitbereich (versetztes Gitter, finite Volumen) auf einem rechtwinkligen Gitter, ohne jede Annahme
// über Wellenfronten oder Mundabstrahlung. Nur für die Studie, nicht Teil der App. SI-Einheiten, e^{+jωt}.
//   Wände   schallhart; angeschnittene Zellen zählen mit ihrem Luftanteil (Volumen und Flächen), keine Treppenstufen
//   Hals    Kolben bei z = 0 (überall gleiche Schnelle) mit einem kurzen Puls; wahlweise zeitversetzt je Halszelle (gekrümmte Front)
//   Außen   Gitter nach außen gestreckt, am Rand absorbierende Schicht (PML, aufgeteilte Druckanteile)
// Gerechnet wird ein Viertel (x ≥ 0 seitlich, y ≥ 0 hoch, z Hornachse), mit Boden eine Hälfte. Die Geometrie ist je Säule (x, z) beschrieben:
// top(x, z) = Höhe der Luft über der Mittelebene (0: fest, Infinity: offen). Ein Lauf liefert alle Frequenzen.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { cutCellGrid } from "../../src/wavefront/grid.js";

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

/**
 * Gitter der Zeitbereichsrechnung: cutCellGrid (src/wavefront/grid.js), dazu Zeitschritt und Stabilisierung.
 * @param top, outer  (x, z) ⇒ Höhe [m] (src/wavefront/grid.js)
 * @param axes  { x, y, z } je { edges, inner }; z darf hinter dem Hals beginnen (bothSides)
 * @param c, rho Luft
 */
export function buildGrid({ top, outer, axes, c }, cfl = 0.8) {
  const grid = cutCellGrid({ top, outer, axes });
  const { nx, ny, nz, dx, dy, dz, Ax, Ay, Az, V } = grid, n = nx * ny * nz;
  const hMin = Math.min(...dx, ...dy, ...dz);
  const dt = cfl / (c * Math.sqrt(1 / dx.reduce((a, b) => Math.min(a, b)) ** 2 + 1 / dy.reduce((a, b) => Math.min(a, b)) ** 2 + 1 / dz.reduce((a, b) => Math.min(a, b)) ** 2));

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
  return { ...grid, invV, dt, hMin, raisedShare: raised / total };
}

/** Dämpfungsfaktoren je Zelle bzw. Fläche einer Achse: neu = a·alt + b·dt·Änderung. */
function damping({ edges, inner, innerLow }, dt, c, faces) {
  const n = edges.length - 1, width = edges.at(-1) - inner;
  const widthLow = innerLow === undefined ? 0 : innerLow - edges[0];
  const sigmaMax = width > 0 ? -2 * c * Math.log(1e-4) / width : 0;
  const sigmaLow = widthLow > 0 ? -2 * c * Math.log(1e-4) / widthLow : 0;
  const a = new Float64Array(n), b = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const pos = faces ? edges[i] : (edges[i] + edges[i + 1]) / 2;
    const sigma = pos > inner && width > 0 ? sigmaMax * ((pos - inner) / width) ** 2
      : widthLow > 0 && pos < innerLow ? sigmaLow * ((innerLow - pos) / widthLow) ** 2 : 0;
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

/** Was CPU- und GPU-Lauf gemeinsam brauchen: Felder, Vorfaktoren, Halszellen, Anregung, Mitschrift am Hals. */
function setup(grid, { c, rho, duration, fMax, delay }) {
  const { nx, ny, nz, dx, dy, dz, Ax, Ay, Az, invV, dt, axes, k0 } = grid;
  const pxA = damping(axes.x, dt, c, false), pyA = damping(axes.y, dt, c, false), pzA = damping(axes.z, dt, c, false);
  const uxA = damping(axes.x, dt, c, true), uyA = damping(axes.y, dt, c, true), uzA = damping(axes.z, dt, c, true);
  const gap = d => d.map((v, i) => i ? (d[i - 1] + v) / 2 : v);
  const gx = gap(dx), gy = gap(dy), gz = gap(dz);
  const K = rho * c * c;

  // Hals: offene Flächen in der Ebene z = 0
  const throat = [], delays = [];
  let area = 0;
  const middle = (edges, i) => (edges[i] + edges[i + 1]) / 2;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const m = (i * ny + j) * nz + k0;
    if (grid.throat[i * ny + j] > 0) {
      throat.push(m);
      area += grid.throat[i * ny + j];
      delays.push(delay ? delay(middle(axes.x.edges, i), middle(axes.y.edges, j)) : 0);
    }
  }

  // Ableitung eines Gaußpulses, Schwerpunkt bei fMax/3
  const f0 = fMax / 3, tau = 1 / (Math.PI * f0 * Math.SQRT2), t0 = 5 * tau;
  const velocity = t => -(t - t0) / tau * Math.exp(-(((t - t0) / tau) ** 2) / 2);

  // Alles, was die beiden Schritte brauchen: Vorfaktoren je Achse, damit die inneren Schleifen nur noch Felder lesen (die Felder selbst
  // legt der jeweilige Lauf an)
  const state = {
    nx, ny, nz, Ax, Ay, Az, invV,
    uxa: uxA.a, uya: uyA.a, uza: uzA.a, pxa: pxA.a, pya: pyA.a, pza: pzA.a,
    uxb: uxA.b.map((v, i) => v * dt / (rho * gx[i])), uyb: uyA.b.map((v, j) => v * dt / (rho * gy[j])), uzb: uzA.b.map((v, k) => v * dt / (rho * gz[k])),
    pxb: pxA.b.map(v => v * dt * K), pyb: pyA.b.map(v => v * dt * K), pzb: pzA.b.map(v => v * dt * K),
  };

  // Druck jeder Halszelle (pAt(n)) um ihre Verzögerung zurückschieben (zwischen zwei Zeitschritten linear verteilt)
  const record = (pRec, step, pAt) => {
    let sum = 0;
    for (let n = 0; n < throat.length; n++) {
      const value = Az[throat[n]] * pAt(n) / area, shift = delays[n] / dt;
      const whole = Math.floor(shift), part = shift - whole, at = step - whole;
      sum += value;
      if (at >= 0) pRec[at] += (1 - part) * value;
      if (part > 0 && at >= 1) pRec[at - 1] += part * value;
    }
    if (!Number.isFinite(sum)) throw new Error(`Rechnung instabil bei Schritt ${step}`);
  };

  const steps = Math.ceil(duration / dt);
  const result = (pRec, qRec) => ({ dt, p: pRec, q: qRec, area: grid.parts * area, dz0: dz[k0] });
  return { state, throat, delays, velocity, steps, area, record, result };
}

/**
 * Puls durchlaufen lassen und Druck und Volumenfluss am Hals mitschreiben.
 * @param grid      aus buildGrid
 * @param duration  Rechenzeit [s]
 * @param fMax      höchste Frequenz, die der Puls anregen soll [Hz]
 * @param delay     (x, y) ⇒ Verzögerung der Halszelle mit diesem Mittelpunkt [s, ≥ 0]; ohne: ebene Front. p ist dann das um die
 *   Verzögerungen zurückgeschobene Flächenmittel, so dass p·q* die abgegebene Leistung bleibt
 * @returns {{ dt, p: Float64Array, q: Float64Array, area, dz0 }}  q: Volumenfluss des ganzen Horns zur halben Zeit davor
 */
export function simulatePulse(grid, { c, rho, duration, fMax, delay, progress }) {
  const { state, throat, delays, velocity, steps, area, record, result } = setup(grid, { c, rho, duration, fMax, delay });
  const { dt } = grid, n = grid.nx * grid.ny * grid.nz;
  for (const name of ["px", "py", "pz", "p", "ux", "uy", "uz"]) state[name] = new Float64Array(n);
  const { uz, p } = state;
  const pRec = new Float64Array(steps), qRec = new Float64Array(steps);
  for (let step = 0; step < steps; step++) {
    updateVelocities(state);
    const t = (step + 0.5) * dt, v = velocity(t);
    for (let n = 0; n < throat.length; n++) uz[throat[n]] = delays[n] ? velocity(t - delays[n]) : v;

    updatePressures(state);

    record(pRec, step, n => p[throat[n]]);
    qRec[step] = grid.parts * area * v;
    if (progress && step % 500 === 0) progress(step, steps);
  }
  return result(pRec, qRec);
}

/**
 * Wie simulatePulse, die Zeitschleife aber auf einer NVIDIA-Karte (fdtd_gpu.py, Python mit numpy und cupy). Gleiche Rechnung in
 * doppelter Genauigkeit und gleicher Reihenfolge der Rechenschritte; Anregung und Mitschrift am Hals bleiben hier. Python: Umgebungs-
 * variable FDTD_PYTHON, sonst "python".
 */
export async function simulatePulseGpu(grid, { c, rho, duration, fMax, delay, progress }) {
  const { state, throat, delays, velocity, steps, area, record, result } = setup(grid, { c, rho, duration, fMax, delay });
  const { dt } = grid, nT = throat.length;
  // Schnelle jeder Halszelle je Zeitschritt, mit denselben Zahlen wie auf der CPU
  const drive = new Float64Array(steps * nT), qRec = new Float64Array(steps);
  for (let step = 0; step < steps; step++) {
    const t = (step + 0.5) * dt, v = velocity(t);
    for (let n = 0; n < nT; n++) drive[step * nT + n] = delays[n] ? velocity(t - delays[n]) : v;
    qRec[step] = grid.parts * area * v;
  }
  const { nx, ny, nz, Ax, Ay, Az, invV } = state;
  const pThroat = await runGpu({ nx, ny, nz, steps, nT }, [
    Ax, Ay, Az, invV, state.uxa, state.uxb, state.pxa, state.pxb, state.uya, state.uyb, state.pya, state.pyb,
    state.uza, state.uzb, state.pza, state.pzb, Int32Array.from(throat), drive,
  ], progress);
  const pRec = new Float64Array(steps);
  for (let step = 0; step < steps; step++) record(pRec, step, n => pThroat[step * nT + n]);
  return result(pRec, qRec);
}

/** fdtd_gpu.py starten: Kopfzeile und Felder über stdin, Fortschritt über stderr, Druck an den Halszellen über stdout. */
function runGpu(head, arrays, progress) {
  const python = process.env.FDTD_PYTHON || "python";
  const script = fileURLToPath(new URL("./fdtd_gpu.py", import.meta.url));
  return new Promise((resolve, reject) => {
    const child = spawn(python, ["-I", script], { stdio: ["pipe", "pipe", "pipe"] });
    const out = [], messages = [];
    let rest = "";
    child.stdout.on("data", chunk => out.push(chunk));
    child.stderr.on("data", chunk => {
      const lines = (rest + chunk).split(/\r?\n/);
      rest = lines.pop();
      for (const text of lines) {
        const step = /^schritt (\d+) (\d+)$/.exec(text);
        if (step) progress?.(Number(step[1]), Number(step[2]));
        else messages.push(text);
      }
    });
    child.on("error", error => reject(new Error(`GPU-Rechnung: ${python} lässt sich nicht starten (FDTD_PYTHON setzen): ${error.message}`)));
    child.on("close", code => {
      if (code !== 0) return reject(new Error(`GPU-Rechnung abgebrochen (Code ${code}):\n${[...messages, rest].join("\n")}`));
      const bytes = Buffer.concat(out);
      if (bytes.length !== head.steps * head.nT * 8) return reject(new Error(`GPU-Rechnung: ${bytes.length} Byte statt ${head.steps * head.nT * 8}`));
      resolve(new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)));
    });
    child.stdin.on("error", () => {});   // stirbt Python vorher, meldet "close" den Grund
    child.stdin.write(JSON.stringify(head) + "\n");
    for (const a of arrays) child.stdin.write(Buffer.from(a.buffer, a.byteOffset, a.byteLength));
    child.stdin.end();
  });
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
