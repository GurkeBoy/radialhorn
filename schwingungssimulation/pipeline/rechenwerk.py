"""Waehlt selbst zwischen GPU (CUDA + OpenCL) und CPU und leitet daraus die groesste Netzgroesse ab.
modus: "auto" | "gpu" | "cpu".  Liefert (xp, csr_matrix, info); xp verhaelt sich wie cupy bzw. numpy."""
import ctypes
import numpy as np
import scipy.sparse


class _NumpyAlsCupy:
    """numpy mit den wenigen cupy-Zusaetzen, die die Rechnung benutzt."""
    def __getattr__(self, name):
        return getattr(np, name)

    @staticmethod
    def asnumpy(a):
        return np.asarray(a)

    @staticmethod
    def get_default_memory_pool():
        class P:
            def free_all_blocks(self):
                pass
        return P()


def ram_bytes():
    class M(ctypes.Structure):
        _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong)] + [(n, ctypes.c_ulonglong) for n in
                    ("total", "frei", "tp", "ap", "tv", "av", "ae")]
    m = M(); m.dwLength = ctypes.sizeof(M)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
    return m.total


def cpu(grund):
    # Zeit statt Speicher begrenzt auf der CPU: 9000 Punkte sind noch ueber Nacht rechenbar
    punkte = int(min(9000, (0.4 * ram_bytes() / 48) ** 0.5))
    info = dict(gpu=False, text="CPU (%s)" % grund, max_punkte=punkte)
    return _NumpyAlsCupy(), scipy.sparse.csr_matrix, info


def gpu():
    """Wirft eine Ausnahme mit Begruendung, wenn die GPU nicht vollstaendig nutzbar ist."""
    import cupy as cp
    from cupyx.scipy.sparse import csr_matrix
    if cp.cuda.runtime.getDeviceCount() < 1:
        raise RuntimeError("keine CUDA-Karte")
    import pyopencl as cl
    if not any(p.get_devices(device_type=cl.device_type.GPU) for p in cl.get_platforms()):
        raise RuntimeError("kein OpenCL-Treiber fuer die GPU")
    # Probe: loesen muss richtig sein (faengt kaputte Treiber/CUDA-Bibliotheken ab)
    a = cp.eye(64, dtype=cp.complex128) * 2
    if abs(complex(cp.linalg.solve(a, cp.ones(64, cp.complex128))[0]) - 0.5) > 1e-9:
        raise RuntimeError("Probeloesung falsch")
    frei, gesamt = cp.cuda.runtime.memGetInfo()
    punkte = int((0.75 * frei / 32) ** 0.5)         # Spitzenbedarf beim Loesen ca. 32 N^2 Byte
    name = cp.cuda.runtime.getDeviceProperties(0)["name"].decode()
    info = dict(gpu=True, text="GPU %s (%.0f von %.0f GB frei)" % (name, frei / 2 ** 30, gesamt / 2 ** 30), max_punkte=min(punkte, 30000))
    return cp, csr_matrix, info


def waehle(modus="auto"):
    if modus == "cpu":
        return cpu("so eingestellt")
    try:
        return gpu()
    except Exception as e:
        if modus == "gpu":
            raise
        return cpu("GPU nicht nutzbar: %s" % e)
