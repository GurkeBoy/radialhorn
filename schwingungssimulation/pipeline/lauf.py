"""Unbeaufsichtigte Schwingungs- und Wandschall-Rechnung fuer ein Horn aus einer STEP-Datei.
Aufruf (bem-env): python lauf.py horn.step [weitere.step ...]
Einstellungen: einstellungen.json (neben diesem Skript), ueberschrieben durch <name>.json neben der STEP-Datei.
Abgebrochene Laeufe werden beim naechsten Start fortgesetzt (Arbeitsordner haengt an Dateiinhalt + Einstellungen).
"""
import os, sys, json, time, hashlib, shutil, subprocess, mmap, re, ctypes, traceback
HIER = os.path.dirname(os.path.abspath(__file__))
WURZEL = os.path.dirname(HIER)
sys.path.insert(0, HIER)
sys.path.insert(0, os.path.join(WURZEL, "skripte"))
FREECAD = r"D:\Programme\FreeCAD\bin"
PY_FC, GMSH, CCX = FREECAD + r"\python.exe", FREECAD + r"\gmsh.exe", FREECAD + r"\ccx.exe"

import numpy as np
from scipy.sparse import coo_matrix
from scipy.spatial import cKDTree
from netz_lesen import lesen

rho_l, c = 1.2, 343.0
MATERIAL = {   # E [MPa], Querkontraktion, Dichte [kg/m3], modale Daempfung - RICHTWERTE, nicht gemessen
    "PLA": (3500, 0.36, 1240, 0.02),
    "PETG": (2100, 0.38, 1270, 0.025),
    "MDF": (3000, 0.25, 750, 0.02),
    "Multiplex": (7000, 0.30, 700, 0.02),      # in Wahrheit richtungsabhaengig, hier gemittelt
}
LOG = None


class Abbruch(Exception):
    pass


def log(*a):
    z = time.strftime("%H:%M:%S ") + " ".join(str(x) for x in a)
    print(z, flush=True)
    if LOG:
        open(LOG, "a", encoding="utf-8").write(z + "\n")


def starte(befehl, ordner, protokoll, env=None):
    with open(os.path.join(ordner, protokoll), "w", encoding="utf-8", errors="replace") as fh:
        r = subprocess.run(befehl, cwd=ordner, stdout=fh, stderr=subprocess.STDOUT, env=env)
    text = open(os.path.join(ordner, protokoll), encoding="utf-8", errors="replace").read()
    for z in text.splitlines():
        if z.startswith("ABBRUCH:"):
            raise Abbruch(z[9:])
    if r.returncode != 0:
        raise Abbruch("%s ist fehlgeschlagen, siehe %s" % (os.path.basename(befehl[0]), os.path.join(ordner, protokoll)))
    return text


def speichere(datei, **werte):
    """np.savez, das auch bei Absturz oder Stromausfall keine halbe Datei unter dem Zielnamen hinterlaesst."""
    with open(datei + ".tmp", "wb") as fh:
        np.savez(fh, **werte)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(datei + ".tmp", datei)


# ---------------------------------------------------------------- 1 Geometrie
def schritt_geometrie(step, W, cfg):
    if not os.path.exists(W + "/geometrie.json"):
        json.dump(cfg, open(W + "/einstellungen.json", "w", encoding="utf-8"), indent=1)
        text = starte([PY_FC, HIER + "/geometrie.py", step, W, W + "/einstellungen.json"], W, "geometrie.log")
        for z in text.splitlines():
            if z.startswith(("Kehle", "Befestigung", "Groesse", "Hinweis")) or "vereint" in z:
                log(" ", z)
    return json.load(open(W + "/geometrie.json", encoding="utf-8"))


# ---------------------------------------------------------------- 2 Netz und Eigenmoden
def fem_netz(W):
    nodes, tets, surf = lesen(W + "/horn.inp")
    ids = np.array(sorted({n for t in tets.values() for n in t}))
    row = -np.ones(ids.max() + 1, int); row[ids] = np.arange(len(ids))
    X = np.array([nodes[n] for n in ids])
    T = row[np.array(list(tets.values()))]
    flaechen = {tag: row[np.array(v)] for tag, v in surf.items()}
    S = np.vstack(list(flaechen.values()))
    vierte = {}
    for t in T[:, :4]:
        for k in range(4):
            vierte[tuple(sorted(np.delete(t, k)))] = t[k]
    innen = np.array([vierte[tuple(sorted(s[:3]))] for s in S])
    nv = np.cross(X[S[:, 1]] - X[S[:, 0]], X[S[:, 2]] - X[S[:, 0]])
    dreh = np.einsum("ij,ij->i", nv, X[innen] - X[S[:, 0]]) > 0
    S[dreh] = S[dreh][:, [0, 2, 1, 5, 4, 3]]
    nv[dreh] *= -1
    A = 0.5 * np.linalg.norm(nv, axis=1)
    nv /= (2 * A)[:, None]
    return dict(ids=ids, X=X, T=T, S=S, nv=nv, A=A, flaechen=flaechen)


def schritt_moden(W, cfg, geo):
    E_mod, nu, dichte, _ = cfg["_material"]
    if not os.path.exists(W + "/netz.ok"):
        h = cfg.get("fem_netz_mm") or min(14.0, max(3.0, max(geo["groesse_mm"]) / 55))
        log("  Strukturnetz mit %.1f mm" % h)
        starte([GMSH, "horn.stp", "-3", "-order", "2", "-clmax", "%.2f" % h, "-clmin", "%.2f" % min(2.5, h / 4),
                "-setnumber", "Mesh.SecondOrderLinear", "1", "-setnumber", "Mesh.SaveGroupsOfElements", "1001",
                "-setnumber", "Mesh.SaveAll", "1", "-nt", "8", "-o", "horn.inp", "-format", "inp"], W, "gmsh.log")
        open(W + "/netz.ok", "w").close()
    N = fem_netz(W)
    X, ids = N["X"], N["ids"]
    fest = np.unique(np.concatenate([N["flaechen"][t].ravel() for t in geo["fest"]]))
    auflage = np.array([], int)
    if cfg["auflage"] == "unten":
        o = np.unique(N["S"])
        auflage = np.setdiff1d(o[X[o, 2] < X[o, 2].min() + 1.0], fest)
    N["fest"], N["auflage"] = fest, auflage
    log("  %d Knoten, %d Tetraeder; fest %d Knoten, Auflage %d Knoten" % (len(X), len(N["T"]), len(fest), len(auflage)))
    if not os.path.exists(W + "/moden.npz"):
        anzahl = int(cfg["moden"])
        satz = lambda name, idx: ["*NSET, NSET=" + name] + [", ".join(str(v) for v in ids[idx[i:i + 12]]) for i in range(0, len(idx), 12)]
        z = ["*NODE, NSET=NALL"] + ["%d, %.9g, %.9g, %.9g" % ((i,) + tuple(p)) for i, p in zip(ids, X)]
        z.append("*ELEMENT, TYPE=C3D10, ELSET=EALL")
        z += ["%d, %s" % (e + 1, ", ".join(str(v) for v in ids[t])) for e, t in enumerate(N["T"])]
        z += satz("FEST", fest) + (satz("AUFLAGE", auflage) if len(auflage) else [])
        z += ["*MATERIAL, NAME=M", "*ELASTIC", "%g, %g" % (E_mod, nu), "*DENSITY", "%.6E" % (dichte * 1e-12),
              "*SOLID SECTION, ELSET=EALL, MATERIAL=M", "*BOUNDARY", "FEST, 1, 3"] + (["AUFLAGE, 3, 3"] if len(auflage) else [])
        z += ["*STEP", "*FREQUENCY", str(anzahl), "*NODE FILE", "U", "*END STEP", ""]
        open(W + "/modal.inp", "w").write("\n".join(z))
        log("  CalculiX: %d Eigenschwingungen (grosse Hoerner: ca. 40 min)" % anzahl)
        env = dict(os.environ, OMP_NUM_THREADS="8", CCX_NPROC_EQUATION_SOLVER="8")
        starte([CCX, "-i", "modal"], W, "ccx.log", env)
        fm, an = [], False
        for l in open(W + "/modal.dat"):
            if "E I G E N V A L U E   O U T P U T" in l:
                an = True; continue
            if an:
                p = l.split()
                if len(p) == 5 and p[0].isdigit():
                    fm.append(float(p[3]))
                elif "P A R T I C I P A T I O N" in l:
                    break
        if not fm:
            raise Abbruch("CalculiX hat keine Eigenfrequenzen geliefert, siehe ccx.log")
        fm = np.array(fm)
        row = -np.ones(ids.max() + 1, int); row[ids] = np.arange(len(ids))
        fh = open(W + "/modal.frd", "rb"); buf = mmap.mmap(fh.fileno(), 0, access=mmap.ACCESS_READ)
        Phi = np.zeros((len(X), 3, len(fm)), np.float32); pos = 0
        for m in range(len(fm)):
            a = buf.find(b" -4  DISP", pos); a = buf.find(b"\n -1", a) + 1
            e = buf.find(b"\n -3", a) + 1
            lang = buf.find(b"\n", a) - a + 1
            rec = np.frombuffer(buf[a:e], dtype=[("k", "S3"), ("n", "S10"), ("v", "S12", 3), ("nl", "S%d" % (lang - 49))])
            kn = rec["n"].astype(int); gut = kn <= ids.max()
            Phi[row[kn[gut]], :, m] = rec["v"][gut].astype(np.float32)
            pos = e
        buf.close(); fh.close()
        speichere(W + "/moden.npz", f=fm, Phi=Phi)
        os.remove(W + "/modal.frd")          # mehrere GB, steckt jetzt in moden.npz
    d = np.load(W + "/moden.npz")
    f_modes, Phi = d["f"], d["Phi"]
    # Kontrolle: Massennormierung phi^T M phi = 1
    a1, b1, a2, b2 = 0.0714285714285714, 0.785714285714286, 0.399403576166799, 0.100596423833201
    qp = [(0.25,) * 4] + [tuple(b1 if i == k else a1 for i in range(4)) for k in range(4)]
    qp += [tuple(a2 if i in p else b2 for i in range(4)) for p in [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)]]
    qw = [-0.0131555555555556] + [0.00762222222222222] * 4 + [0.0248888888888889] * 6
    T = N["T"]
    Vol = np.abs(np.einsum("ij,ij->i", X[T[:, 1]] - X[T[:, 0]], np.cross(X[T[:, 2]] - X[T[:, 0]], X[T[:, 3]] - X[T[:, 0]]))) / 6
    werte = []
    for m in (0, len(f_modes) // 2, len(f_modes) - 1):
        U = Phi[:, :, m][T].astype(float); summe = 0.0
        for L, w in zip(qp, qw):
            Nf = np.array([L[i] * (2 * L[i] - 1) for i in range(4)] + [4 * L[i] * L[j] for i, j in [(0, 1), (1, 2), (0, 2), (0, 3), (1, 3), (2, 3)]])
            u = np.einsum("k,ekj->ej", Nf, U)
            summe += w * 6 * np.sum(Vol * np.sum(u * u, axis=1))
        werte.append(summe * dichte * 1e-12)
    N["masse_kg"] = Vol.sum() * dichte * 1e-9
    N["normierung"] = werte
    log("  %d Moden, %.0f .. %.0f Hz, Masse %.2f kg, Normierung %s" % (len(f_modes), f_modes[0], f_modes[-1], N["masse_kg"], ["%.3f" % w for w in werte]))
    if max(abs(w - 1) for w in werte) > 0.02:
        raise Abbruch("Massennormierung der Schwingformen stimmt nicht (%s)" % werte)
    if f_modes[0] < 1.0:
        raise Abbruch("Starrkoerperbewegung: das Horn ist nicht ausreichend gelagert.")
    return N, f_modes, Phi


# ---------------------------------------------------------------- 3 Akustik
def frequenzliste(cfg, f_modes):
    xo = cfg["trennfrequenz_hz"]
    lo = cfg.get("f_min_hz") or 0.5 * xo
    hi = cfg.get("f_max_hz") or max(2500.0, 4 * xo)
    grenze = f_modes[-1] / 1.1
    if hi > grenze:
        log("  Hinweis: obere Frequenz von %.0f auf %.0f Hz begrenzt (hoechste Mode %.0f Hz; mehr Moden einstellen)" % (hi, grenze, f_modes[-1]))
        hi = grenze
    f, liste = lo, []
    while f < hi * 0.999:
        liste.append(f)
        f *= 2 ** (1 / 12 if f < 2.5 * xo else 1 / 6)
    liste.append(hi)
    return sorted({int(round(v)) for v in liste})


def quadratur(N):
    """6-Punkt-Quadratur je Oberflaechendreieck: Punkte, Normalen, Gewichte und Lastmatrix (Pa -> N)."""
    X, S, nv, A = N["X"], N["S"], N["nv"], N["A"]
    g1, g2, w1, w2 = 0.445948490915965, 0.091576213509771, 0.223381589678011, 0.109951743655322
    tq = [tuple(b if k == i else g for i in range(3)) for (b, g) in [(1 - 2 * g1, g1), (1 - 2 * g2, g2)] for k in range(3)]
    tw = [w1] * 3 + [w2] * 3
    nq = len(S) * 6
    QP, QN = np.empty((nq, 3)), np.empty((nq, 3))
    zi, sp_, wert = [], [], []
    for k, (L, w) in enumerate(zip(tq, tw)):
        L = np.array(L)
        Nf = np.r_[L * (2 * L - 1), 4 * L[0] * L[1], 4 * L[1] * L[2], 4 * L[2] * L[0]]
        QP[k::6] = np.einsum("i,sij->sj", L, X[S[:, :3]]); QN[k::6] = nv
        sp = np.arange(len(S)) * 6 + k
        for a in range(6):
            for dd in range(3):
                zi.append(S[:, a] * 3 + dd); sp_.append(sp); wert.append(-w * A * Nf[a] * nv[:, dd] * 1e-6)
    Lm = coo_matrix((np.concatenate(wert), (np.concatenate(zi), np.concatenate(sp_))), shape=(3 * len(X), nq)).tocsr()
    return QP, QN, Lm


class Akustik:
    def __init__(self, W, cfg, geo, N, f_modes, Phi):
        import rechenwerk
        # bem_horn liest die GPU-Umgebung beim Import, deshalb vorher setzen
        if cfg["rechenwerk"] != "cpu":
            os.environ.update(BEM_GPU="2", BEM_PREC="single")
        try:
            import bem_horn as B
            self.cp, self.csr, self.info = rechenwerk.waehle(cfg["rechenwerk"])
        except ImportError:
            raise
        except Exception as e:
            raise Abbruch("GPU verlangt, aber nicht nutzbar: %s" % e)
        self.B = B
        self._geraet()
        self.max_punkte = cfg.get("max_bem_punkte") or self.info["max_punkte"]
        log("  Rechenwerk: %s, Akustiknetze bis %d Punkte" % (self.info["text"], self.max_punkte))
        self.W, self.cfg, self.geo, self.N, self.f_modes, self.Phi = W, cfg, geo, N, f_modes, Phi
        self.QP, self.QN, self.Lm = quadratur(N)
        self.netze = {}
        self.hmax = cfg.get("bem_netz_mm") or min(20.0, max(4.0, max(geo["groesse_mm"]) / 40))
        th = np.radians(np.arange(0, 181, 3.0)); ph = np.radians(np.arange(0, 360, 3.0))
        TH, PH = np.meshgrid(th, ph, indexing="ij")
        sph = np.vstack([(np.sin(TH) * np.sin(PH)).ravel(), (np.sin(TH) * np.cos(PH)).ravel(), np.cos(TH).ravel()])
        self.wk = np.sin(TH).ravel() * np.radians(3.0) ** 2
        ang = np.radians(np.arange(0, 360, 5.0))
        self.dirs = np.hstack([np.vstack([np.sin(ang), np.cos(ang), 0 * ang]), np.vstack([0 * ang, np.cos(ang), np.sin(ang)]), sph])

    def _geraet(self):
        """bempp auf GPU (OpenCL, einfach genau) oder CPU (numba, doppelt genau) einstellen."""
        b = self.B.bem
        g = self.info["gpu"]
        b.DEFAULT_DEVICE_INTERFACE = "opencl" if g else "numba"
        b.DEFAULT_PRECISION = "single" if g else "double"
        if g:
            b.BOUNDARY_OPERATOR_DEVICE_TYPE = b.POTENTIAL_OPERATOR_DEVICE_TYPE = "gpu"

    def auf_cpu(self, grund):
        import rechenwerk
        self.cp, self.csr, self.info = rechenwerk.cpu(grund)
        self._geraet()
        self.netze = {}
        self.max_punkte = self.cfg.get("max_bem_punkte") or self.info["max_punkte"]
        log("  WECHSEL auf die CPU: %s (deutlich langsamer, Netze bis %d Punkte)" % (grund, self.max_punkte))

    def h_fuer(self, f):
        return round(min(c / f * 1000 / 6, self.hmax), 2)

    def netz(self, h, skala):
        """BEM-Netz + Zuordnung zur Struktur; None, wenn das Netz undicht ist."""
        key = (h, skala)
        if key in self.netze:
            return self.netze[key]
        import meshio
        B, geo, N = self.B, self.geo, self.N
        hh = h * skala
        msh = "%s/bem_%d.msh" % (self.W, round(hh * 100))
        starte([GMSH, "horn_bem.stp", "-2", "-clmax", "%.2f" % hh, "-clmin", "%.2f" % min(6.0, hh / 2), "-order", "1", "-format", "msh2",
                "-setnumber", "Mesh.MeshSizeFromCurvature", "0", "-setnumber", "Mesh.MeshSizeExtendFromBoundary", "0", "-o", msh], self.W, "gmsh_bem.log")
        m = meshio.read(msh); os.remove(msh)
        tri = np.vstack([cb.data for cb in m.cells if cb.type == "triangle"])
        P, tri, _ = B.collapse(m.points, tri, np.zeros(len(tri), int), min(1.0, hh / 8))
        if B.open_edges(tri):
            log("  BEM-Netz %.2f mm ist undicht, versuche andere Feinheit" % hh)
            self.netze[key] = None
            return None
        tri = B.orient(tri, P)
        used = np.unique(tri); neu = -np.ones(len(P), int); neu[used] = np.arange(len(used))
        grid = B.bem.Grid((P[used] / 1000.0).T.astype(float), neu[tri].T.astype(np.uint32))
        V = np.asarray(grid.vertices).T; E = np.asarray(grid.elements).T
        t3 = V[E]; area = np.asarray(grid.volumes)
        nb = np.cross(t3[:, 1] - t3[:, 0], t3[:, 2] - t3[:, 0]); nb /= np.linalg.norm(nb, axis=1)[:, None]
        mitte = t3.mean(1) * 1000
        kx, kz = geo["kehle_x"], geo["kehle_z"]
        kolben = (np.abs(mitte[:, 1] - geo["kolben_y"]) < 0.2) & (nb[:, 1] > 0.9) & (mitte[:, 0] > kx[0] - 3) & (mitte[:, 0] < kx[1] + 3) \
            & (mitte[:, 2] > kz[0] - 3) & (mitte[:, 2] < kz[1] + 3)
        flaeche = area[kolben].sum() * 1e6
        if not 0.6 * geo["kehle_flaeche"] < flaeche < 1.8 * geo["kehle_flaeche"]:
            raise Abbruch("Kolbenflaeche im Akustiknetz (%.0f mm2) passt nicht zur Kehle (%.0f mm2)" % (flaeche, geo["kehle_flaeche"]))
        # Wandbewegung je BEM-Element: 4 Messpunkte -> naechster Strukturpunkt gleicher Orientierung
        X, S, nv = N["X"], N["S"], N["nv"]
        bary = np.array([[1 / 3, 1 / 3, 1 / 3], [2 / 3, 1 / 6, 1 / 6], [1 / 6, 2 / 3, 1 / 6], [1 / 6, 1 / 6, 2 / 3]])
        mess = np.einsum("kj,eji->eki", bary, t3) * 1000.0
        fb = np.array([[1, 0, 0], [0, 1, 0], [0, 0, 1], [.5, .5, 0], [0, .5, .5], [.5, 0, .5], [1 / 3, 1 / 3, 1 / 3]])
        fp = np.einsum("kj,sji->ski", fb, X[S[:, :3]]).reshape(-1, 3)
        fn = np.repeat(nv, 7, axis=0)
        Nf = np.array([[L[0] * (2 * L[0] - 1), L[1] * (2 * L[1] - 1), L[2] * (2 * L[2] - 1), 4 * L[0] * L[1], 4 * L[1] * L[2], 4 * L[2] * L[0]] for L in fb])
        dist, j = cKDTree(fp).query(mess.reshape(-1, 3), k=min(60, len(fp)), workers=-1)
        nbm = np.repeat(nb, 4, axis=0)
        dist = np.where((np.einsum("mj,mkj->mk", nbm, fn[j]) > 0.4) & (dist < 12.0), dist, np.inf)
        best = np.argmin(dist, 1); z = np.arange(len(best))
        gut = np.isfinite(dist[z, best]) & ~np.repeat(kolben, 4)
        idx = j[z, best]; knoten = S[idx // 7]; gew = Nf[idx % 7]
        M = len(self.f_modes)
        Fn = np.zeros((len(E), M), np.float32)
        for s in range(0, M, 25):
            u = np.einsum("mn,mnjk->mjk", gew, self.Phi[:, :, s:s + 25][knoten])
            Fn[:, s:s + 25] = np.where(gut[:, None], np.einsum("mjk,mj->mk", u, nbm), 0).reshape(len(E), 4, -1).mean(1)
        ohne = (area[:, None] * ~gut.reshape(-1, 4)).sum() / 4 / area.sum()
        # Druck vom BEM-Netz auf die Quadraturpunkte der Struktur
        QP, QN = self.QP, self.QN
        tm = t3 * 1000
        _, kand = cKDTree(tm.mean(1)).query(QP, k=min(40, len(tm)), workers=-1)
        best_d = np.full(len(QP), np.inf); kn = np.zeros((len(QP), 3), int); bb = np.zeros((len(QP), 3))
        for s in range(0, len(QP), 20000):
            sl = slice(s, s + 20000); k = kand[sl]
            a, b, cc = tm[k, 0], tm[k, 1], tm[k, 2]
            ab, ac, ap = b - a, cc - a, QP[sl][:, None, :] - a
            d00, d01, d11 = (ab * ab).sum(-1), (ab * ac).sum(-1), (ac * ac).sum(-1)
            d20, d21 = (ap * ab).sum(-1), (ap * ac).sum(-1)
            det = d00 * d11 - d01 * d01 + 1e-30
            v = (d11 * d20 - d01 * d21) / det; w = (d00 * d21 - d01 * d20) / det
            br = np.clip(np.stack([1 - v - w, v, w], -1), 0, None); br /= br.sum(-1, keepdims=True)
            q = br[..., :1] * a + br[..., 1:2] * b + br[..., 2:] * cc
            dd = np.linalg.norm(QP[sl][:, None, :] - q, axis=-1)
            dd = np.where(np.einsum("qj,qkj->qk", QN[sl], nb[k]) > 0.4, dd, np.inf)
            jj = np.argmin(dd, 1); i = np.arange(len(jj))
            best_d[sl] = dd[i, jj]; kn[sl] = E[k[i, jj]]; bb[sl] = br[i, jj]
        sp = B.bem.function_space(grid, "P", 1); dp = B.bem.function_space(grid, "DP", 0)
        res = dict(grid=grid, sp=sp, dp=dp, E=E, area=area, kolben=kolben, Fn=Fn, kn=kn, bb=bb, ok=best_d < 6.0, ohne=ohne,
                   Ic=B.sparse.identity(sp, sp, sp).weak_form().A.tocoo())
        log("  BEM-Netz %.2f mm: %d Punkte, ohne Wandbewegung %.1f %% der Flaeche" % (hh, sp.global_dof_count, 100 * ohne))
        self.netze = {key: res}             # nur das aktuelle Netz im Speicher halten
        return res

    def rechne(self, f):
        datei = "%s/freq_%05d.npz" % (self.W, f)
        if os.path.exists(datei):
            return
        h = self.h_fuer(f)
        schaetz = self.geo["oberflaeche_mm2"] / (0.866 * h * h)
        if schaetz > self.max_punkte:
            log("  f=%d Hz uebersprungen: Netz braeuchte ca. %d Punkte (Grenze %d)" % (f, schaetz, self.max_punkte))
            return
        beste = None
        for skala in (1.0, 1.05, 0.95, 1.11):
            nz = self.netz(h, skala)
            if nz is None:
                continue
            try:
                erg = self.loese(f, nz)
                if not (np.isfinite(erg["q"]).all() and np.isfinite(erg["eb_horn"])):
                    raise FloatingPointError("Ergebnis enthaelt NaN/inf")
            except Exception as e:
                if not self.info["gpu"] or self.cfg["rechenwerk"] == "gpu":
                    raise
                self.auf_cpu("%s: %s" % (type(e).__name__, str(e)[:150]))
                return self.rechne(f)
            if beste is None or abs(erg["eb_horn"] - 1) < abs(beste["eb_horn"] - 1):
                beste = erg
            if 0.95 < erg["eb_horn"] < 1.05:
                break
            log("  f=%d: Energiebilanz %.2f ausserhalb 0,95..1,05 - wiederhole mit anderem Netz" % (f, erg["eb_horn"]))
        if beste is None:
            log("  f=%d Hz uebersprungen: kein dichtes Netz gefunden" % f)
            return
        speichere(datei, **beste)

    def loese(self, f, nz):
        B, cp, t0 = self.B, self.cp, time.time()
        sp, dp, E, area, kolben = nz["sp"], nz["dp"], nz["E"], nz["area"], nz["kolben"]
        M = len(self.f_modes)
        om = 2 * np.pi * f; kw = om / c
        A = np.asarray(B.bem.as_matrix(B.helmholtz.double_layer(sp, sp, sp, kw).weak_form()))
        A[nz["Ic"].row, nz["Ic"].col] -= 0.5 * nz["Ic"].data
        Sm = cp.asarray(np.asarray(B.bem.as_matrix(B.helmholtz.single_layer(dp, sp, sp, kw).weak_form())), dtype=cp.complex64)
        g_k = np.where(kolben, 1j * om * rho_l, 0).astype(np.complex64)
        skal = float(rho_l * om ** 2 * 1e-3)
        Fg = cp.asarray(nz["Fn"])
        rhs = cp.empty((sp.global_dof_count, M + 1), cp.complex64)
        rhs[:, 0] = Sm @ cp.asarray(g_k)
        for s in range(0, M, 100):
            rhs[:, 1 + s:1 + s + 100] = Sm @ (Fg[:, s:s + 100] * skal).astype(cp.complex64)
        del Sm
        Ag = cp.asarray(A).astype(cp.complex128)
        x = cp.linalg.solve(Ag, rhs.astype(cp.complex128))
        del Ag, A, rhs; cp.get_default_memory_pool().free_all_blocks()
        Eg = cp.asarray(E)
        pbar = (x[Eg[:, 0]] + x[Eg[:, 1]] + x[Eg[:, 2]]) / 3
        Fa = (Fg * cp.asarray(area.astype(np.float32))[:, None]).astype(cp.float64).T
        Z = -(Fa @ pbar[:, 1:].real) - 1j * (Fa @ pbar[:, 1:].imag)
        Qk = -(Fa @ pbar[:, 0].real) - 1j * (Fa @ pbar[:, 0].imag)
        unsym = float(cp.linalg.norm(Z - Z.T) / cp.linalg.norm(Z))
        del pbar, Fa
        ffd = B.ff.double_layer(sp, self.dirs, kw); ffs = B.ff.single_layer(dp, self.dirs, kw)
        fern = lambda p, g: (ffd * B.bem.GridFunction(sp, coefficients=p) - ffs * B.bem.GridFunction(dp, coefficients=g)).ravel()
        pk = cp.asnumpy(x[:, 0])
        horn1 = fern(pk, g_k.astype(complex))               # Kolbenschnelle 1 m/s
        P_in = 0.5 * np.real(np.sum(pk[E][kolben].mean(1) * area[kolben]))
        eb_horn = np.sum(np.abs(horn1[144:]) ** 2 * self.wk) / (2 * rho_l * c) / P_in
        F_achse = abs(horn1[0])
        xw = (f / self.cfg["trennfrequenz_hz"]) ** 4
        v = self.P_achse() * xw / (1 + xw) / F_achse
        wr = cp.asarray(2 * np.pi * self.f_modes)
        D = wr ** 2 - om ** 2 - 2j * self.cfg["_material"][3] * wr * om
        q = cp.linalg.solve(cp.diag(D) - Z, Qk * v)
        pw = cp.asnumpy(x[:, 1:] @ q); gw = cp.asnumpy(Fg.astype(cp.complex128) @ q) * skal
        wand = fern(pw, gw)
        P_w = 0.5 * np.real(np.sum(pw[E].mean(1) * np.conj(gw / (1j * om * rho_l)) * area))
        P_wf = np.sum(np.abs(wand[144:]) ** 2 * self.wk) / (2 * rho_l * c)
        horn = horn1 * v
        P_hf = np.sum(np.abs(horn[144:]) ** 2 * self.wk) / (2 * rho_l * c)
        p_quad = np.where(nz["ok"], np.sum(pk[nz["kn"]] * nz["bb"], axis=1), 0).astype(np.complex64)
        erg = dict(f=f, q=cp.asnumpy(q), Zw=(cp.asnumpy(Z) / om ** 2).astype(np.complex64), p=p_quad, F_achse=F_achse,
                   horn=horn[:144], wand=wand[:144], eb_horn=eb_horn, eb_wand=P_wf / P_w, unsym=unsym, leistung=P_wf / P_hf,
                   ohne_zuordnung=nz["ohne"])
        del x, Z; cp.get_default_memory_pool().free_all_blocks()
        log("  f=%5d Hz: Energiebilanz %.3f / %.3f, Reziprozitaet %.1f %%, Wand/Horn %6.1f dB  (%.0f s)"
            % (f, eb_horn, erg["eb_wand"], 100 * unsym, 10 * np.log10(erg["leistung"]), time.time() - t0))
        return erg

    def P_achse(self):
        return np.sqrt(2) * 2e-5 * 10 ** (self.cfg["pegel_db_1m"] / 20)


# ---------------------------------------------------------------- 4 Auswertung
def schritt_auswerten(W, cfg, geo, N, f_modes, Phi, ak):
    cp = ak.cp
    dateien = sorted(n for n in os.listdir(W) if re.match(r"freq_\d+\.npz$", n))
    if len(dateien) < 3:
        raise Abbruch("Zu wenige gerechnete Frequenzen fuer eine Auswertung (%d)" % len(dateien))
    R = [dict(np.load(W + "/" + n)) for n in dateien]
    fb = np.array([float(r["f"]) for r in R])
    X, S, nv, A = N["X"], N["S"], N["nv"], N["A"]
    d_q = np.linalg.norm(ak.QP - np.array([0.0, geo["kolben_y"], 0.0]), axis=1) / 1000.0
    amp = np.array([r["p"] * np.exp(-2j * np.pi * f / c * d_q).astype(np.complex64) for r, f in zip(R, fb)])
    lnF = np.log([float(r["F_achse"]) for r in R])
    Zw = np.array([r["Zw"] for r in R])
    Pm = cp.asarray(Phi.reshape(3 * len(X), len(f_modes)))
    wr = cp.asarray(2 * np.pi * f_modes)
    zeta = cfg["_material"][3]

    def antwort(f, mk):
        """Gekoppelte modale Antwort bei beliebiger Frequenz aus den Stuetzstellen mk."""
        x, am, lf, zz = fb[mk], amp[mk], lnF[mk], Zw[mk]
        i = int(np.clip(np.searchsorted(x, f) - 1, 0, len(x) - 2))
        t = (f - x[i]) / (x[i + 1] - x[i])
        om = 2 * np.pi * f
        p = ((1 - t) * am[i] + t * am[i + 1]) * np.exp(1j * om / c * d_q).astype(np.complex64)
        xw = (f / cfg["trennfrequenz_hz"]) ** 4
        v = ak.P_achse() * xw / (1 + xw) / np.exp((1 - t) * lf[i] + t * lf[i + 1])
        F = ak.Lm @ p * v
        Q = Pm.T @ cp.asarray(F.real.astype(np.float32)) + 1j * (Pm.T @ cp.asarray(F.imag.astype(np.float32)))
        Z = cp.asarray((1 - t) * zz[i] + t * zz[i + 1], dtype=cp.complex128) * om ** 2
        D = wr ** 2 - om ** 2 - 2j * zeta * wr * om
        return cp.linalg.solve(cp.diag(D) - Z, Q.astype(cp.complex128))

    u_von = lambda q: Pm @ q.real.astype(cp.float32) + 1j * (Pm @ q.imag.astype(cp.float32))
    alle = np.ones(len(fb), bool)
    # Kontrolle der Interpolation: gerechnete Stuetzstellen weglassen und vorhersagen
    holdout = []
    for i in sorted({len(fb) // 5, len(fb) // 2, 4 * len(fb) // 5}):
        if 0 < i < len(fb) - 1:
            mk = alle.copy(); mk[i] = False
            a = float(cp.linalg.norm(u_von(antwort(fb[i], mk)))); b = float(cp.linalg.norm(u_von(cp.asarray(R[i]["q"]))))
            holdout.append((fb[i], 20 * np.log10(a / b)))
    log("  Interpolationskontrolle:", ", ".join("%.0f Hz %+.1f dB" % h for h in holdout))

    fr = [fb[0]]
    while fr[-1] * 1.004 < fb[-1]:
        fr.append(fr[-1] * 1.004)
    fr = np.array(fr)
    gcsr = ak.csr
    zz = np.repeat(np.arange(len(S) * 3), 3)
    sp2 = (S[:, 3:].ravel()[:, None] * 3 + np.arange(3)).ravel()
    Nn = gcsr(coo_matrix((np.repeat(nv, 3, axis=0).ravel(), (zz, sp2)), shape=(len(S) * 3, 3 * len(X))).tocsr().astype(np.float32))
    wA = cp.asarray(np.repeat(A / 3, 3).astype(np.float32))
    rms = np.zeros(len(fr)); umax = np.zeros(len(fr)); karte = cp.zeros(len(S) * 3, cp.float32)
    knoten_o = cp.asarray(np.unique(S))
    for k, f in enumerate(fr):
        u = u_von(antwort(f, alle))
        un2 = cp.abs(Nn @ u.real.astype(cp.float32)) ** 2 + cp.abs(Nn @ u.imag.astype(cp.float32)) ** 2
        rms[k] = float(cp.sqrt(wA @ un2 / wA.sum()))
        umax[k] = float(cp.sqrt((cp.abs(u.reshape(-1, 3)) ** 2).sum(1)[knoten_o].max()))
        karte += un2 * np.float32((2 * np.pi * f) ** 2)
    karte = np.sqrt(cp.asnumpy(karte) / len(fr)).reshape(len(S), 3).mean(1)
    vr = rms * 2 * np.pi * fr
    cand = [i for i in range(1, len(fr) - 1) if vr[i] >= vr[i - 1] and vr[i] > vr[i + 1]]
    cand.sort(key=lambda i: -vr[i])
    sp_ = []
    for i in cand:
        if all(abs(np.log2(fr[i] / fr[j])) > 0.2 for j in sp_):
            sp_.append(i)
        if len(sp_) == 4:
            break
    sp_.sort()
    formen = []
    for i in sp_:
        u = cp.asnumpy(u_von(antwort(fr[i], alle))).reshape(len(X), 3)
        formen.append(np.sqrt((np.abs(u) ** 2).sum(1))[S[:, :3]].mean(1) * 1000)
    wand = np.array([r["wand"] for r in R]); horn = np.array([r["horn"] for r in R])
    np.savez(W + "/ergebnis.npz", fr=fr, rms=rms, umax=umax, vr=vr, karte=karte, spitzen=fr[sp_], formen=np.array(formen),
             tri=X[S[:, :3]], fest=X[N["fest"]], auflage=X[N["auflage"]], fb=fb, horn=horn, wand=wand,
             xo=cfg["trennfrequenz_hz"], pegel=cfg["pegel_db_1m"], kehle_x=geo["kehle_x"], kehle_z=geo["kehle_z"], kolben_y=geo["kolben_y"])
    return R, fb, fr, vr, umax, [(fr[i], umax[i] * 1000, vr[i]) for i in sp_], holdout, horn, wand


def bericht(W, step, cfg, geo, N, f_modes, soll, aus, dauer):
    R, fb, fr, vr, umax, spitzen, holdout, horn, wand = aus
    E_mod, nu, dichte, zeta = cfg["_material"]
    Pa = np.sqrt(2) * 2e-5 * 10 ** (cfg["pegel_db_1m"] / 20)
    rel = 20 * np.log10(np.abs(wand[:, 0]) / Pa)
    aender = 20 * np.log10(np.abs(horn[:, 0] + wand[:, 0]) / np.abs(horn[:, 0]))
    warn = []
    eb = np.array([float(r["eb_horn"]) for r in R])
    if np.any((eb < 0.95) | (eb > 1.05)):
        warn.append("Energiebilanz ausserhalb 0,95..1,05 bei " + ", ".join("%.0f Hz (%.2f)" % (f, e) for f, e in zip(fb, eb) if not 0.95 <= e <= 1.05))
    fehlt = sorted(set(soll) - {int(f) for f in fb})
    if fehlt:
        warn.append("Nicht gerechnet: " + ", ".join(str(f) for f in fehlt) + " Hz")
    if holdout and max(abs(h[1]) for h in holdout) > 1.5:
        warn.append("Interpolation zwischen den Stuetzstellen ungenau (bis %.1f dB)" % max(abs(h[1]) for h in holdout))
    ohne = max(float(r["ohne_zuordnung"]) for r in R)
    if ohne > 0.03:
        warn.append("%.0f %% der Akustikflaeche ohne zugeordnete Wandbewegung" % (100 * ohne))
    z = ["# Schwingungsrechnung: %s" % os.path.basename(step), "",
         "## Warnungen", ""] + (["- " + w for w in warn] if warn else ["keine"]) + ["",
         "## Erkannt (bitte in erkennung.png pruefen)", "",
         "- Kehle %s, %.1f x %.1f mm, Hornachse %s, oben %s" % (geo["kehle_form"], geo["kehle_x"][1] - geo["kehle_x"][0], geo["kehle_z"][1] - geo["kehle_z"][0], geo["achse"], geo["oben"]),
         "- Groesse %.0f x %.0f x %.0f mm, Masse %.2f kg" % (*geo["groesse_mm"], N["masse_kg"]),
         "- %s; Auflage unten: %s" % (geo["befestigung"], "%d Knoten" % len(N["auflage"]) if len(N["auflage"]) else "keine"), "",
         "## Annahmen", "",
         "- Material %s: E = %g MPa, Dichte %g kg/m3, Daempfung %.1f %% (Richtwerte, massiv, richtungsunabhaengig)" % (cfg["material"], E_mod, dichte, 100 * zeta),
         "- %g dB in 1 m auf Achse, Trennfrequenz %g Hz (LR 24 dB/Okt.)" % (cfg["pegel_db_1m"], cfg["trennfrequenz_hz"]), "",
         "## Ergebnis", "", "| Resonanz | Wandschnelle (Flaechenmittel) | groesste Auslenkung |", "|---|---|---|"]
    z += ["| %.0f Hz | %.1f mm/s | %.1f um |" % (f, v, u) for f, u, v in spitzen]
    z += ["", "Wandschall vorne, bezogen auf den Sollpegel, und Aenderung des Hornpegels durch die Waende:", "",
          "| Bereich | Wandschall hoechstens | Pegelaenderung hoechstens |", "|---|---|---|"]
    xo = cfg["trennfrequenz_hz"]
    for name, m in (("unter der Trennfrequenz", fb < xo), ("ab der Trennfrequenz", fb >= xo)):
        if m.any():
            i = np.where(m)[0][np.argmax(rel[m])]
            z.append("| %s | %.0f dB (bei %.0f Hz) | %+.1f dB |" % (name, rel[i], fb[i], aender[m][np.argmax(np.abs(aender[m]))]))
    z += ["", "## Kontrollen", "",
          "- Massennormierung der Moden: " + ", ".join("%.3f" % w for w in N["normierung"]),
          "- Energiebilanz Akustik: %.3f .. %.3f (Horn), %.3f .. %.3f (Wand)" % (eb.min(), eb.max(), min(float(r["eb_wand"]) for r in R), max(float(r["eb_wand"]) for r in R)),
          "- Reziprozitaet der Kopplung: Abweichung hoechstens %.1f %%" % (100 * max(float(r["unsym"]) for r in R)),
          "- Interpolation: " + ", ".join("%.0f Hz %+.1f dB" % h for h in holdout),
          "- %d Moden bis %.0f Hz, %d Akustik-Stuetzstellen, Rechenzeit %.0f min" % (len(f_modes), f_modes[-1], len(fb), dauer / 60),
          "- Akustik gerechnet auf: " + cfg.get("_rechenwerk", "?"), "",
          "## Nicht enthalten", "",
          "Infill/Schichtaufbau, Treiberimpedanz, Nachgiebigkeit der Verschraubung und Auflage, Koerperschall von aussen, Raum.", ""]
    open(W + "/bericht.md", "w", encoding="utf-8").write("\n".join(z))
    return warn


def einstellungen(step):
    cfg = json.load(open(HIER + "/einstellungen.json", encoding="utf-8"))
    eigen = os.path.splitext(step)[0] + ".json"
    if os.path.exists(eigen):
        zusatz = json.load(open(eigen, encoding="utf-8"))
        unbekannt = set(zusatz) - set(cfg)
        if unbekannt:
            raise Abbruch("Unbekannte Einstellung in %s: %s" % (eigen, ", ".join(unbekannt)))
        cfg.update(zusatz)
    if cfg["material"] not in MATERIAL and not cfg.get("material_werte"):
        raise Abbruch("Material %s unbekannt (bekannt: %s, oder \"material_werte\": [E, nu, dichte, daempfung])" % (cfg["material"], ", ".join(MATERIAL)))
    cfg["_material"] = cfg.get("material_werte") or list(MATERIAL[cfg["material"]])
    return cfg


def ein_horn(step):
    global LOG
    t0 = time.time()
    step = os.path.abspath(step)
    if not os.path.exists(step) or os.path.getsize(step) == 0:
        raise Abbruch("Datei fehlt oder ist leer (Export noch nicht fertig?): " + step)
    cfg = einstellungen(step)
    h = hashlib.sha1(open(step, "rb").read())
    h.update(json.dumps({k: v for k, v in cfg.items() if k not in ("herunterfahren", "rechenwerk")}, sort_keys=True).encode())
    name = os.path.splitext(os.path.basename(step))[0]
    W = os.path.join(WURZEL, "laeufe", "%s_%s" % (re.sub(r"[^A-Za-z0-9_-]+", "_", name), h.hexdigest()[:8])).replace("\\", "/")
    os.makedirs(W, exist_ok=True)
    LOG = W + "/lauf.log"
    log("=== %s -> %s" % (step, W))
    ziel = os.path.splitext(step)[0] + "_ergebnis"
    log("[1/4] Geometrie")
    geo = schritt_geometrie(step, W, cfg)
    log("[2/4] Struktur")
    N, f_modes, Phi = schritt_moden(W, cfg, geo)
    log("[3/4] Akustik")
    soll = frequenzliste(cfg, f_modes)
    ak = Akustik(W, cfg, geo, N, f_modes, Phi)
    log("  %d Frequenzen, %d .. %d Hz" % (len(soll), soll[0], soll[-1]))
    for f in soll:
        ak.rechne(f)
    log("[4/4] Auswertung")
    aus = schritt_auswerten(W, cfg, geo, N, f_modes, Phi, ak)
    cfg["_rechenwerk"] = ak.info["text"]
    warn = bericht(W, step, cfg, geo, N, f_modes, soll, aus, time.time() - t0)
    starte([PY_FC, HIER + "/bilder.py", W], W, "bilder.log")
    os.makedirs(ziel, exist_ok=True)
    for n in ("bericht.md", "erkennung.png", "frequenzgang.png", "karte_gesamt.png", "karte_resonanzen.png", "wandschall.png"):
        shutil.copy(W + "/" + n, ziel + "/" + n)
    log("FERTIG: %s  (%d Warnungen, %.0f min)" % (ziel, len(warn), (time.time() - t0) / 60))
    return cfg


def main():
    global LOG
    if len(sys.argv) < 2:
        print("Aufruf: STEP-Datei(en) auf simulieren.bat ziehen")
        return 1
    ctypes.windll.kernel32.SetThreadExecutionState(0x80000001)      # kein Ruhezustand waehrend des Laufs
    fehler, aus = 0, False
    for step in sys.argv[1:]:
        try:
            aus = ein_horn(step).get("herunterfahren", False)
        except Abbruch as e:
            log("ABGEBROCHEN:", e); fehler += 1
        except Exception:
            log("FEHLER:\n" + traceback.format_exc()); fehler += 1
        LOG = None
    if aus:
        os.system('shutdown /s /t 300 /c "Simulation fertig - Abbrechen mit shutdown /a"')
    return fehler


if __name__ == "__main__":
    sys.exit(main())
