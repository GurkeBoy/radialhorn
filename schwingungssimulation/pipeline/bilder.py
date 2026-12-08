"""Bilder zu einem Lauf. Aufruf (FreeCAD-Python): python bilder.py ARBEITSORDNER"""
import sys
import numpy as np, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection
from matplotlib.colors import LinearSegmentedColormap, Normalize
from matplotlib.ticker import FixedLocator, FixedFormatter, NullFormatter
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

W = sys.argv[1]
d = np.load(W + "/ergebnis.npz")
tri = d["tri"]; fr = d["fr"]; fb = d["fb"]
INK, INK2, GRID = "#0b0b0b", "#52514e", "#e4e3df"
BLAU, ORANGE, GRUEN = "#2a78d6", "#eb6834", "#1baf7a"
RAMPE = LinearSegmentedColormap.from_list("blau", ["#eef4fd", "#b7d3f6", "#6da7ec", "#2a78d6", "#1c5cab", "#0d366b"])
plt.rcParams.update({"font.size": 11, "axes.edgecolor": INK2, "text.color": INK, "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK2})
nv = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]); nv /= np.linalg.norm(nv, axis=1)[:, None] + 1e-30
lo, hi = tri.reshape(-1, 3).min(0), tri.reshape(-1, 3).max(0)

# ---------- was wurde erkannt ----------
licht = np.array([0.4, -0.5, 0.75]); licht /= np.linalg.norm(licht)
fig = plt.figure(figsize=(14, 6.5))
for i, (titel, el, az) in enumerate((("von schräg vorne", 25, 60), ("von der Kehle her", 12, -80))):
    ax = fig.add_subplot(1, 2, i + 1, projection="3d")
    sh = 0.35 + 0.65 * np.abs(nv @ licht)
    ax.add_collection3d(Poly3DCollection(tri, facecolors=np.c_[sh * .78, sh * .8, sh * .86, np.full(len(sh), 0.45)], edgecolors="none"))
    for pts, farbe, name in ((d["fest"], ORANGE, "fest verschraubt"), (d["auflage"], GRUEN, "liegt auf (nur Höhe)")):
        if len(pts):
            ax.scatter(*pts.T, s=6, color=farbe, label=name, depthshade=False)
    kx, kz, y = d["kehle_x"], d["kehle_z"], float(d["kolben_y"])
    ax.plot([kx[0], kx[1], kx[1], kx[0], kx[0]], [y] * 5, [kz[0], kz[0], kz[1], kz[1], kz[0]], color=BLAU, lw=2, label="Kehle (Rahmen)")
    ax.set_xlim(lo[0], hi[0]); ax.set_ylim(lo[1], hi[1]); ax.set_zlim(lo[2], hi[2]); ax.set_box_aspect(hi - lo)
    ax.view_init(el, az); ax.set_axis_off(); ax.set_title(titel)
    if i == 0:
        ax.legend(frameon=False, loc="upper left")
fig.suptitle("Bitte prüfen: Kehle, Verschraubung und Auflage")
fig.tight_layout(); fig.savefig(W + "/erkennung.png", dpi=110)


def fachse(ax, a, b):
    t = [t for t in (100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000) if a <= t <= b * 1.01]
    ax.set_xscale("log"); ax.set_xlim(a, b)
    ax.xaxis.set_major_locator(FixedLocator(t)); ax.xaxis.set_major_formatter(FixedFormatter([str(v) for v in t])); ax.xaxis.set_minor_formatter(NullFormatter())
    ax.grid(True, color=GRID, lw=0.8); ax.set_axisbelow(True)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)


# ---------- Wandbewegung ueber Frequenz ----------
fig, axs = plt.subplots(2, 1, figsize=(12, 8), sharex=True)
axs[0].plot(fr, d["vr"], color=BLAU, lw=1.6); axs[0].set_yscale("log"); axs[0].set_ylabel("Schnelle, Flächen-RMS [mm/s]")
axs[0].set_title("Wie stark die Wand schwingt (%.0f dB in 1 m, Trennfrequenz %.0f Hz)" % (d["pegel"], d["xo"]), loc="left")
for f in d["spitzen"]:
    i = np.argmin(abs(fr - f))
    axs[0].plot(fr[i], d["vr"][i], "o", ms=7, color=BLAU, mec="white", mew=1.5)
    axs[0].annotate("%.0f Hz" % f, (fr[i], d["vr"][i]), xytext=(0, 8), textcoords="offset points", ha="center", color=INK)
axs[1].plot(fr, d["umax"] * 1000, color=BLAU, lw=1.4); axs[1].set_yscale("log"); axs[1].set_ylabel("größte Auslenkung [µm]")
axs[1].set_title("Stelle mit der größten Bewegung", loc="left"); axs[1].set_xlabel("Frequenz [Hz]")
for a in axs:
    fachse(a, fr[0], fr[-1])
fig.tight_layout(); fig.savefig(W + "/frequenzgang.png", dpi=120)

# ---------- Karten: vier Ansichten ----------
# (Titel, Achse waagerecht, spiegeln, Achse senkrecht, Blickrichtung als Normale)
ANS = [("von oben", 0, False, 1, (0, 0, 1)), ("von unten", 0, True, 1, (0, 0, -1)),
       ("von rechts (+x)", 1, False, 2, (1, 0, 0)), ("von links (-x)", 1, True, 2, (-1, 0, 0))]


def ansicht(ax, werte, norm, a):
    titel, h, spiegel, v, n = a
    n = np.array(n, float)
    sel = nv @ n > 0.35
    tiefe = tri[sel].mean(1) @ n
    o = np.argsort(tiefe)
    pc = PolyCollection(tri[sel][o][:, :, [h, v]], array=werte[sel][o], cmap=RAMPE, norm=norm, edgecolors="face", linewidths=0.2)
    ax.add_collection(pc)
    rand = 0.02 * (hi - lo).max()
    ax.set_xlim((hi[h] + rand, lo[h] - rand) if spiegel else (lo[h] - rand, hi[h] + rand)); ax.set_ylim(lo[v] - rand, hi[v] + rand)
    ax.set_aspect("equal"); ax.set_axis_off(); ax.set_title(titel)
    return pc


def vier(werte, norm, titel, einheit, datei):
    fig, axs = plt.subplots(2, 2, figsize=(14, 10), layout="constrained")
    for ax, a in zip(axs.ravel(), ANS):
        pc = ansicht(ax, werte, norm, a)
    fig.colorbar(pc, ax=axs, shrink=0.7, extend="max", label=einheit)
    fig.suptitle(titel)
    fig.savefig(W + "/" + datei, dpi=105); plt.close(fig)


k = d["karte"]
vier(k, Normalize(0, np.percentile(k, 99)), "Wo das Horn insgesamt am stärksten schwingt (%.0f-%.0f Hz)" % (fr[0], fr[-1]),
     "Schnelle senkrecht zur Wand, RMS über alle Frequenzen [mm/s]", "karte_gesamt.png")

n = len(d["spitzen"])
fig, axs = plt.subplots(max(n, 1), 4, figsize=(18, 4 * max(n, 1)), layout="constrained", squeeze=False)
for i, (f, form) in enumerate(zip(d["spitzen"], d["formen"])):
    norm = Normalize(0, np.percentile(form, 99.5))
    for j, a in enumerate(ANS):
        pc = ansicht(axs[i, j], form, norm, a)
        axs[i, j].set_title("%.0f Hz - %s" % (f, a[0]))
    fig.colorbar(pc, ax=axs[i, :], shrink=0.8, extend="max", label="Auslenkung [µm]")
fig.suptitle("Schwingformen an den stärksten Resonanzen (jede Zeile mit eigener Farbskala)")
fig.savefig(W + "/karte_resonanzen.png", dpi=90)

# ---------- Wandschall ----------
H, Wa = d["horn"], d["wand"]
spl = lambda p: 20 * np.log10(np.abs(p) / np.sqrt(2) / 2e-5 + 1e-12)
richt = [("vorne (auf Achse)", 0), ("seitlich 90°", 18), ("hinten", 36), ("oben", 72 + 18)]
fig, axs = plt.subplots(4, 2, figsize=(14, 12), sharex=True)
for z, (name, i) in enumerate(richt):
    a, b = axs[z]
    a.plot(fb, spl(H[:, i]), "-o", ms=3, lw=1.6, color=BLAU, label="Schall aus dem Horn")
    a.plot(fb, spl(Wa[:, i]), "-o", ms=3, lw=1.6, color=ORANGE, label="Schall der Wände")
    a.set_title("%s: Pegel in 1 m [dB]" % name, loc="left"); a.set_ylim(float(d["pegel"]) - 70, float(d["pegel"]) + 5)
    ae = 20 * np.log10(np.abs(H[:, i] + Wa[:, i]) / np.abs(H[:, i]))
    b.axhspan(-1, 1, color="#eeede9", zorder=0); b.axhline(0, color=INK2, lw=0.8)
    b.vlines(fb, 0, ae, color=BLAU, lw=3); b.plot(fb, ae, "o", ms=3, color=BLAU)
    gr = max(12.0, 1.1 * np.abs(ae).max())
    b.set_title("%s: Änderung durch die Wände [dB]" % name, loc="left"); b.set_ylim(-gr, gr)
axs[0, 0].legend(frameon=False, loc="lower right")
for ax in axs.ravel():
    fachse(ax, fb[0] * 0.97, fb[-1] * 1.03)
for ax in axs[-1]:
    ax.set_xlabel("Frequenz [Hz]")
fig.suptitle("Hört man die Wände? (grau: ±1 dB; unter %.0f Hz spielt in der Anlage vor allem der tiefere Weg)" % d["xo"])
fig.tight_layout(); fig.savefig(W + "/wandschall.png", dpi=100)
print("ok")
