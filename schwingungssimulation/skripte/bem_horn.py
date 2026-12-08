"""Freifeld-BEM des Radialhorns. Aufruf: python bem_horn.py f1 [f2 ...]   (Ergebnisse in bem/)"""
import os
if os.environ.get("BEM_GPU") == "2":   # Conda-OpenCL-Loader findet den Intel-CPU-Treiber (der System-Loader nicht)
    _p = r"D:/Programme/dev/horn-tower/downloads/pocl/root/envs/pocl/Library/bin".replace(chr(47), chr(92))
    os.environ["PATH"] = _p + ";" + os.environ["PATH"]; os.add_dll_directory(_p)
import os, sys, subprocess, time, json, numpy as np, meshio, bempp_cl.api as bem
from bempp_cl.api.operators.boundary import helmholtz, sparse
from bempp_cl.api.operators.far_field import helmholtz as ff

GMSH = r"D:\Programme\FreeCAD\bin\gmsh.exe"
STEP = os.environ.get("BEM_STEP", r"D:\Programme\dev\horn-tower\arbeit\horn_bem.stp")
OUT = os.environ.get("BEM_OUT", r"D:\Programme\dev\horn-tower\arbeit\bem")
PISTON = int(os.environ.get("BEM_PISTON", 100))   # Flaeche y = 5 mm, Normale +Y (ins Horn); neues Horn: 300
rho, c = 1.2, 343.0
bem.enable_console_logging("error")
import os
if os.environ.get("BEM_GPU"):
    bem.DEFAULT_DEVICE_INTERFACE = "opencl"; bem.BOUNDARY_OPERATOR_DEVICE_TYPE = "gpu"; bem.POTENTIAL_OPERATOR_DEVICE_TYPE = "gpu"
    bem.DEFAULT_PRECISION = os.environ.get("BEM_PREC", "single")
    if os.environ["BEM_GPU"] != "2":
      import bempp_cl.core.opencl_kernels as _ok          # Nahfeld-Assembler fragt sonst einen (nicht vorhandenen) CPU-Treiber ab
      _dc, _dd = _ok.default_context, _ok.default_device
      _ok.default_context = lambda device_type="gpu": _dc("gpu")
      _ok.default_device = lambda device_type="gpu": _dd("gpu")

def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)

def orient(tri, P):
    """Dreiecke einheitlich nach aussen orientieren (Gmsh garantiert das nicht)."""
    from collections import defaultdict, deque
    E = lambda t: ((t[0], t[1]), (t[1], t[2]), (t[2], t[0]))
    emap = defaultdict(list)
    for i, t in enumerate(tri):
        for u, v in E(t): emap[frozenset((u, v))].append(i)
    bad = sum(1 for l in emap.values() if len(l) != 2)
    flip = np.zeros(len(tri), bool); seen = np.zeros(len(tri), bool); q = deque([0]); seen[0] = True
    while q:
        i = q.popleft(); ti = tri[i][::-1] if flip[i] else tri[i]
        for u, v in E(ti):
            for j in emap[frozenset((u, v))]:
                if j != i and not seen[j]:
                    flip[j] = (u, v) in E(tri[j]); seen[j] = True; q.append(j)
    out = tri.copy(); out[flip] = out[flip][:, ::-1]
    vol = np.einsum("ij,ij->i", P[out[:, 0]], np.cross(P[out[:, 1]], P[out[:, 2]])).sum() / 6
    if vol < 0: out = out[:, ::-1]
    log("  Orientierung: %d nicht-mannigfaltige Kanten, %d gedreht, Volumen %.0f mm3, nicht erreicht: %d" % (bad, flip.sum(), abs(vol), (~seen).sum()))
    return out

def open_edges(tri):
    """Anzahl Kanten, die nicht von genau zwei Dreiecken geteilt werden."""
    e = np.sort(np.vstack([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), axis=1)
    _, cnt = np.unique(e, axis=0, return_counts=True)
    return int((cnt != 2).sum())

def weld(P, tri, tol, tags):
    """Knoten im Abstand < tol verschmelzen, entartete/doppelte Dreiecke streichen (Splitter machen Single-Precision-GPU-Rechnung NaN)."""
    from scipy.spatial import cKDTree
    n = len(P); par = np.arange(n)
    def find(i):
        while par[i] != i:
            par[i] = par[par[i]]; i = par[i]
        return i
    for a, b in cKDTree(P).query_pairs(tol):
        ra, rb = find(a), find(b)
        if ra != rb: par[max(ra, rb)] = min(ra, rb)
    root = np.array([find(i) for i in range(n)])
    t = root[tri]
    keep = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])
    t, tg = t[keep], tags[keep]
    key = np.sort(t, axis=1)
    _, first = np.unique(key, axis=0, return_index=True)
    first = np.sort(first)
    log("  Splitter-Bereinigung: %d Knoten verschweisst, %d Dreiecke gestrichen" % (n - len(np.unique(root)), len(tri) - len(first)))
    return t[first], tg[first]

def make_mesh(f):
    lam = c / f * 1000.0
    h = min(max(lam / 6.0, 8.0), float(os.environ.get("BEM_HMAX", 40.0))) * float(os.environ.get("BEM_HSCALE", 1.0))
    msh = "%s\horn_%d.msh" % (OUT, f)
    subprocess.run([GMSH, STEP, "-2", "-clmax", "%.1f" % h, "-clmin", "6", "-order", "1", "-format", "msh2",
                    "-setnumber", "Mesh.MeshSizeFromCurvature", "0", "-setnumber", "Mesh.MeshSizeExtendFromBoundary", "0", "-o", msh], check=True, capture_output=True)
    m = meshio.read(msh)
    tri = [i for i, cb in enumerate(m.cells) if cb.type == "triangle"]
    elems = np.vstack([m.cells[i].data for i in tri])
    tags = np.concatenate([m.cell_data["gmsh:geometrical"][i] for i in tri])
    pts = m.points
    if os.environ.get("BEM_LMIN", "1.0") != "0":
        pts, elems, tags = collapse(pts, elems, tags, float(os.environ.get("BEM_LMIN", "1.0")))
    if open_edges(elems) != 0:     # undichtes Netz liefert still falsche Ergebnisse
        raise RuntimeError("Netz nicht geschlossen (%d Kanten) bei h=%.2f mm - mit anderem BEM_HSCALE neu rechnen" % (open_edges(elems), h))
    elems = orient(elems, pts)
    used = np.unique(elems)
    remap = -np.ones(len(pts), dtype=int); remap[used] = np.arange(len(used))
    verts = pts[used] / 1000.0            # mm -> m
    return h, bem.Grid(verts.T.astype(float), remap[elems].T.astype(np.uint32), domain_indices=tags.astype(np.int32))

def collapse(P, tri, tags, lmin):
    """Kanten kuerzer als lmin zusammenziehen, solange das Netz geschlossen (Link-Bedingung) bleibt und kein Dreieck umklappt."""
    from collections import defaultdict
    P = np.array(P, dtype=float); tri = [list(map(int, t)) for t in tri]
    alive = [True] * len(tri); vt = defaultdict(set)
    for i, t in enumerate(tri):
        for v in t: vt[v].add(i)
    nbrs = lambda v: {u for i in vt[v] for u in tri[i] if u != v}
    nc = 0
    for sweep in range(30):
        edges = set()
        for i, t in enumerate(tri):
            if alive[i]:
                for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
                    if np.linalg.norm(P[a] - P[b]) < lmin: edges.add((min(a, b), max(a, b)))
        changed = 0
        for a, b in sorted(edges, key=lambda e: np.linalg.norm(P[e[0]] - P[e[1]])):
            if not vt[a] or not vt[b]: continue
            if np.linalg.norm(P[a] - P[b]) >= lmin: continue
            shared = list(vt[a] & vt[b])
            if len(shared) != 2: continue
            opp = set()
            for i in shared: opp |= set(tri[i]) - {a, b}
            if (nbrs(a) & nbrs(b)) != opp: continue
            newp = 0.5 * (P[a] + P[b]); ok = True
            for i in (vt[a] | vt[b]) - set(shared):
                t = tri[i]
                q = [newp if v in (a, b) else P[v] for v in t]; q0 = [P[v] for v in t]
                nn = np.cross(q[1] - q[0], q[2] - q[0]); no = np.cross(q0[1] - q0[0], q0[2] - q0[0])
                if np.linalg.norm(nn) == 0 or np.dot(nn, no) <= 0: ok = False; break
            if not ok: continue
            for i in shared:
                alive[i] = False
                for v in tri[i]: vt[v].discard(i)
            for i in list(vt[b]):
                tri[i] = [a if v == b else v for v in tri[i]]; vt[a].add(i)
            vt[b] = set(); P[a] = newp; changed += 1
        nc += changed
        if not changed: break
    keep = np.array(alive)
    log("  Kantenkollaps: %d Kanten (< %.2f mm) zusammengezogen, %d Dreiecke gestrichen" % (nc, lmin, (~keep).sum()))
    return P, np.array(tri)[keep], tags[keep]

def solve(f):
    k = 2 * np.pi * f / c
    t0 = time.time()
    h, grid = make_mesh(f)
    sp = bem.function_space(grid, "P", 1)
    if os.environ.get("BEM_GPU"):
        big = sp.global_dof_count ** 2 * 8 > float(os.environ.get("BEM_DMAX", 16e9))   # NVIDIA-OpenCL: Speicherbloecke > 2 GiB scheitern
        bem.DEFAULT_DEVICE_INTERFACE = "numba" if big else "opencl"
        bem.DEFAULT_PRECISION = "double" if big else os.environ.get("BEM_PREC", "single")
        log("  Rechenweg: %s (%d P1-DOF, Matrix %.2f GB in %s)" % ("CPU numba" if big else "GPU OpenCL", sp.global_dof_count, sp.global_dof_count ** 2 * 8 / 2**30, bem.DEFAULT_PRECISION))
    pis = np.where(grid.domain_indices == PISTON)[0]
    dp = bem.function_space(grid, "DP", 0, support_elements=pis)   # nur Kolbenelemente tragen Neumann-Daten
    log("f=%d Hz h=%.1f mm: %d Elemente, %d P1-DOF" % (f, h, grid.number_of_elements, sp.global_dof_count))
    gc = np.full(len(pis), 1j * 2 * np.pi * f * rho * 1.0, dtype=complex)                          # dp/dn = i w rho v_n
    g = bem.GridFunction(dp, coefficients=gc)
    import scipy.linalg as sl
    MODE = __import__("os").environ.get("BEM_MODE", "plain")
    Mat = lambda op: bem.as_matrix(op.weak_form())
    t1 = time.time()
    D = Mat(helmholtz.double_layer(sp, sp, sp, k)); D = np.asarray(D)
    S = np.asarray(Mat(helmholtz.single_layer(dp, sp, sp, k)))
    Ic = sparse.identity(sp, sp, sp).weak_form().A.tocoo()
    gv = gc.copy()
    A = D; A[Ic.row, Ic.col] -= 0.5 * Ic.data              # A = D - 1/2 I
    rhs = (S @ gv).ravel()
    if MODE == "bm":
        N = np.asarray(Mat(helmholtz.hypersingular(sp, sp, sp, k))); Kp = np.asarray(Mat(helmholtz.adjoint_double_layer(dp, sp, sp, k)))
        Id = sparse.identity(dp, sp, sp).weak_form().A
        al = 1j / k
        A = A + al * N; rhs = rhs - al * (np.asarray(Kp @ gv).ravel() + 0.5 * (Id @ gv))
    del S
    log("  Matrizen fertig %.0fs" % (time.time() - t1))
    rhs = np.asarray(rhs).ravel()
    mode_solve = os.environ.get("BEM_SOLVE", "cpu")
    if mode_solve in ("gpu", "both"):
        import cupy as cp
        t2 = time.time()
        Ag = cp.asarray(A).astype(cp.complex128)       # Matrix liegt (bei GPU-Assemblierung) in complex64; Loesung in double
        xg = cp.asnumpy(cp.linalg.solve(Ag, cp.asarray(rhs.astype(complex))))
        del Ag; cp.get_default_memory_pool().free_all_blocks()
        log("  GPU-Loesung (double) %.0fs" % (time.time() - t2))
    if mode_solve == "gpu":
        x = xg
    else:
        t2 = time.time()
        x = sl.solve(A, rhs, overwrite_a=False, check_finite=False)
        log("  CPU-Loesung %.0fs" % (time.time() - t2))
        if mode_solve == "both":
            log("  Vergleich GPU/CPU: rel. Abweichung %.2e" % (np.linalg.norm(xg - x) / np.linalg.norm(x)))
    # Residuum der verwendeten Gleichung und der Zwischenbedingung als Plausibilitaet
    log("  Residuum rel %.1e" % (np.linalg.norm(A @ x - rhs) / np.linalg.norm(rhs)))
    p = bem.GridFunction(sp, coefficients=x); info = 0
    log("  geloest, Info", info, "Zeit %.0fs" % (time.time() - t0))
    # Fernfeld: Richtungen
    ang = np.radians(np.arange(0, 360, 2.0))
    hor = np.vstack([np.sin(ang), np.cos(ang), 0 * ang])     # xy-Ebene, 0 Grad = +Y (Mundrichtung)
    ver = np.vstack([0 * ang, np.cos(ang), np.sin(ang)])     # yz-Ebene, 0 Grad = +Y, Winkel zur z-Achse
    th = np.radians(np.arange(0, 181, 3.0)); ph = np.radians(np.arange(0, 360, 3.0))
    TH, PH = np.meshgrid(th, ph, indexing="ij")
    sph = np.vstack([(np.sin(TH) * np.sin(PH)).ravel(), (np.sin(TH) * np.cos(PH)).ravel(), np.cos(TH).ravel()])
    def far(dirs):
        v = ff.double_layer(sp, dirs, k) * p - ff.single_layer(dp, dirs, k) * g
        return v.ravel()
    ph_h, ph_v, ph_s = far(hor), far(ver), far(sph)
    w = np.sin(TH).ravel()
    I_all = np.sum(np.abs(ph_s) ** 2 * w) * np.radians(3.0) ** 2
    ax = far(np.array([[0.0], [1.0], [0.0]]))[0]
    DI = 10 * np.log10(4 * np.pi * abs(ax) ** 2 / I_all)
    # Energiebilanz: eingespeiste Leistung am Kolben vs. Fernfeld-Integral (Faktor 4pi je nach bempp-Normierung offen)
    el = grid.elements; area = grid.volumes
    sel = grid.domain_indices == PISTON
    pel = p.coefficients[el[:, sel]].mean(axis=0) if False else np.asarray(p.coefficients)[np.asarray(el)[:, sel]].mean(axis=0)
    Pin = 0.5 * np.real(np.sum(pel * area[sel] * 1.0))
    Pout = np.sum(np.abs(ph_s) ** 2 * w) * np.radians(3.0) ** 2 / (2 * rho * c)
    log("  Energiebilanz: Pin %.3e W, Pout(roh) %.3e W, Verhaeltnis %.4g (4pi^2 = %.4g)" % (Pin, Pout, Pout / Pin, (4 * np.pi) ** 2))
    np.savez(OUT + "/ff_%d_%s.npz" % (f, MODE), ang=np.degrees(ang), hor=ph_h, ver=ph_v, DI=DI, h=h, n=grid.number_of_elements, Pin=Pin, Pout=Pout)
    log("  DI = %.1f dB, Gesamtzeit %.0fs" % (DI, time.time() - t0))
    pm = np.mean(np.asarray(p.coefficients)[np.asarray(el)[:, sel]])      # mittlerer Druck am Kolben (komplex)
    np.savez(OUT + "/wand_%d.npz" % f, verts=np.asarray(grid.vertices), elems=np.asarray(el), tags=np.asarray(grid.domain_indices),
             x=np.asarray(p.coefficients) / pm, pm=pm, f=f)

if __name__ == "__main__":
    for f in sys.argv[1:]:
        if os.path.exists(OUT + ("/wand_%d.npz" % int(f) if os.environ.get("BEM_WAND") else "/ff_%d_%s.npz" % (int(f), os.environ.get("BEM_MODE", "plain")))):
            log("f=%s vorhanden, uebersprungen" % f); continue
        solve(int(f))
