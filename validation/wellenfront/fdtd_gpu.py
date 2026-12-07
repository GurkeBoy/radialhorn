# Zeitschleife der 3D-Referenz (fdtd.js, simulatePulseGpu) auf einer NVIDIA-Karte. Nur für die Studie, nicht Teil der App.
# Dieselben Formeln wie updateVelocities / updatePressures in fdtd.js, in doppelter Genauigkeit, gleiche Reihenfolge der Rechenschritte
# und ohne zusammengezogene Multiplikation-Addition (--fmad=false), damit das Ergebnis dem CPU-Lauf bis auf Rundung gleicht.
#   stdin:  Kopfzeile (JSON: nx, ny, nz, steps, nT), dann die Felder in der Reihenfolge von simulatePulseGpu
#   stderr: "schritt <i> <steps>" alle 500 Schritte, sonst Meldungen
#   stdout: Druck an den Halszellen, steps × nT float64 (nach einer Instabilität NaN)
# Braucht numpy und cupy (z. B. cupy-cuda12x).
import json
import sys

import cupy as cp
import numpy as np

KERNELS = r"""
extern "C" __global__ void velocities(const int nx, const int ny, const int nz,
    const float* Ax, const float* Ay, const float* Az, const double* p, double* ux, double* uy, double* uz,
    const double* uxa, const double* uxb, const double* uya, const double* uyb, const double* uza, const double* uzb) {
  const long long n = (long long)nx * ny * nz;
  const long long m = (long long)blockIdx.x * blockDim.x + threadIdx.x;
  if (m >= n) return;
  const int k = (int)(m % nz), j = (int)((m / nz) % ny), i = (int)(m / ((long long)ny * nz));
  const long long sx = (long long)ny * nz, sy = nz;
  if (i > 0 && Ax[m] > 0) ux[m] = uxa[i] * ux[m] - uxb[i] * (p[m] - p[m - sx]);
  if (j > 0 && Ay[m] > 0) uy[m] = uya[j] * uy[m] - uyb[j] * (p[m] - p[m - sy]);
  if (k > 0 && Az[m] > 0) uz[m] = uza[k] * uz[m] - uzb[k] * (p[m] - p[m - 1]);
}

extern "C" __global__ void pressures(const int nx, const int ny, const int nz,
    const float* Ax, const float* Ay, const float* Az, const float* invV,
    double* px, double* py, double* pz, double* p, const double* ux, const double* uy, const double* uz,
    const double* pxa, const double* pxb, const double* pya, const double* pyb, const double* pza, const double* pzb) {
  const long long n = (long long)nx * ny * nz;
  const long long m = (long long)blockIdx.x * blockDim.x + threadIdx.x;
  if (m >= n) return;
  const int k = (int)(m % nz), j = (int)((m / nz) % ny), i = (int)(m / ((long long)ny * nz));
  if (i >= nx - 1 || j >= ny - 1 || k >= nz - 1) return;   // die äußersten Zellen bleiben auf null
  const float ivf = invV[m];
  if (ivf == 0) return;
  const double iv = ivf;
  const long long sx = (long long)ny * nz, sy = nz;
  const double a = px[m] = pxa[i] * px[m] - pxb[i] * iv * ((double)Ax[m + sx] * ux[m + sx] - (double)Ax[m] * ux[m]);
  const double b = py[m] = pya[j] * py[m] - pyb[j] * iv * ((double)Ay[m + sy] * uy[m + sy] - (double)Ay[m] * uy[m]);
  const double d = pz[m] = pza[k] * pz[m] - pzb[k] * iv * ((double)Az[m + 1] * uz[m + 1] - (double)Az[m] * uz[m]);
  p[m] = a + b + d;
}

extern "C" __global__ void drive(const int nT, const long long offset, const int* throat, const double* values, double* uz) {
  const int t = blockIdx.x * blockDim.x + threadIdx.x;
  if (t < nT) uz[throat[t]] = values[offset + t];
}

extern "C" __global__ void record(const int nT, const long long offset, const int* throat, const double* p, double* out) {
  const int t = blockIdx.x * blockDim.x + threadIdx.x;
  if (t < nT) out[offset + t] = p[throat[t]];
}
"""


def read(stream, dtype, count):
    size = np.dtype(dtype).itemsize * count
    data = bytearray()
    while len(data) < size:
        chunk = stream.read(size - len(data))
        if not chunk:
            raise EOFError(f"Eingabe zu kurz: {len(data)} von {size} Byte")
        data += chunk
    return cp.asarray(np.frombuffer(bytes(data), dtype=dtype))


def main():
    stream = sys.stdin.buffer
    head = json.loads(stream.readline())
    nx, ny, nz, steps, nT = (head[k] for k in ("nx", "ny", "nz", "steps", "nT"))
    n = nx * ny * nz

    Ax, Ay, Az, invV = (read(stream, np.float32, n) for _ in range(4))
    uxa, uxb, pxa, pxb = (read(stream, np.float64, nx) for _ in range(4))
    uya, uyb, pya, pyb = (read(stream, np.float64, ny) for _ in range(4))
    uza, uzb, pza, pzb = (read(stream, np.float64, nz) for _ in range(4))
    throat = read(stream, np.int32, nT)
    values = read(stream, np.float64, steps * nT)

    px, py, pz, p, ux, uy, uz = (cp.zeros(n, dtype=cp.float64) for _ in range(7))
    out = cp.full(steps * nT, cp.nan, dtype=cp.float64)

    module = cp.RawModule(code=KERNELS, options=("--fmad=false",))
    velocities, pressures = module.get_function("velocities"), module.get_function("pressures")
    set_drive, set_record = module.get_function("drive"), module.get_function("record")
    block = 256
    cells, small = ((n + block - 1) // block,), ((nT + block - 1) // block,)
    dims = (np.int32(nx), np.int32(ny), np.int32(nz))

    for step in range(steps):
        offset = np.int64(step * nT)
        velocities(cells, (block,), (*dims, Ax, Ay, Az, p, ux, uy, uz, uxa, uxb, uya, uyb, uza, uzb))
        set_drive(small, (block,), (np.int32(nT), offset, throat, values, uz))
        pressures(cells, (block,), (*dims, Ax, Ay, Az, invV, px, py, pz, p, ux, uy, uz, pxa, pxb, pya, pyb, pza, pzb))
        set_record(small, (block,), (np.int32(nT), offset, throat, p, out))
        if step % 500 == 0:
            # wartet auf die Karte; eine Instabilität beendet den Lauf (der Rest bleibt NaN, fdtd.js meldet den Schritt)
            if not bool(cp.isfinite(out[(step - min(step, 499)) * nT:(step + 1) * nT]).all()):
                break
            print(f"schritt {step} {steps}", file=sys.stderr, flush=True)

    sys.stdout.buffer.write(out.get().tobytes())
    sys.stdout.buffer.flush()


if __name__ == "__main__":
    main()
