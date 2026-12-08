"""Zwei Laeufe nebeneinander. Aufruf (FreeCAD-Python): python vergleich.py LAUF_A NAME_A LAUF_B NAME_B ziel.png"""
import sys
import numpy as np, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FixedLocator, FixedFormatter, NullFormatter

A, na, B, nb, ziel = sys.argv[1:6]
a, b = np.load(A + "/ergebnis.npz"), np.load(B + "/ergebnis.npz")
fa, fb = np.load(A + "/moden.npz")["f"], np.load(B + "/moden.npz")["f"]
INK, INK2, GRID, BLAU, ORANGE = "#0b0b0b", "#52514e", "#e4e3df", "#2a78d6", "#eb6834"
plt.rcParams.update({"font.size": 11, "axes.edgecolor": INK2, "text.color": INK, "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK2})
P = np.sqrt(2) * 2e-5 * 10 ** (float(a["pegel"]) / 20)
rel = lambda d: 20 * np.log10(np.abs(d["wand"][:, 0]) / P)

fig, axs = plt.subplots(3, 1, figsize=(12, 11), sharex=True, gridspec_kw={"height_ratios": [1.2, 1, 0.9]})
for d, n, farbe in ((a, na, BLAU), (b, nb, ORANGE)):
    axs[0].plot(d["fr"], d["vr"], color=farbe, lw=1.5, label=n)
    axs[1].plot(d["fb"], rel(d), "-o", ms=3, color=farbe, lw=1.5, label=n)
axs[0].set_yscale("log"); axs[0].set_ylabel("Schnelle, Flächen-RMS [mm/s]"); axs[0].set_title("Wie stark die Wand schwingt", loc="left")
axs[0].legend(frameon=False)
axs[1].set_ylabel("dB zum Sollpegel"); axs[1].set_title("Schall der Wände vorne (0 dB = so laut wie die Anlage)", loc="left")
fr = a["fr"]
unter = 20 * np.log10(np.interp(fr, b["fr"], b["vr"]) / a["vr"])
axs[2].axhline(0, color=INK2, lw=0.8)
axs[2].fill_between(fr, 0, unter, color="#9a9893", alpha=0.35, lw=0); axs[2].plot(fr, unter, color=INK, lw=1)
axs[2].set_ylabel("dB"); axs[2].set_title("Unterschied der Wandbewegung: über 0 = %s schwingt stärker" % nb, loc="left")
axs[2].set_xlabel("Frequenz [Hz]")
t = [250, 400, 630, 1000, 1600, 2500]
for ax in axs:
    ax.set_xscale("log"); ax.set_xlim(fr[0], fr[-1])
    ax.xaxis.set_major_locator(FixedLocator(t)); ax.xaxis.set_major_formatter(FixedFormatter([str(v) for v in t])); ax.xaxis.set_minor_formatter(NullFormatter())
    ax.grid(True, color=GRID, lw=0.8); ax.set_axisbelow(True)
    ax.axvline(float(a["xo"]), color=INK2, lw=1, ls=":")
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
fig.tight_layout(); fig.savefig(ziel, dpi=120)

for lo, hi in ((200, 399), (400, 1000), (1000, 2500)):
    ma, mb = (a["fr"] >= lo) & (a["fr"] <= hi), (b["fr"] >= lo) & (b["fr"] <= hi)
    va, vb = np.sqrt(np.mean(a["vr"][ma] ** 2)), np.sqrt(np.mean(b["vr"][mb] ** 2))
    wa = 10 * np.log10(np.mean(10 ** (rel(a)[(a["fb"] >= lo) & (a["fb"] <= hi)] / 10)))
    wb = 10 * np.log10(np.mean(10 ** (rel(b)[(b["fb"] >= lo) & (b["fb"] <= hi)] / 10)))
    print("%4d-%4d Hz: Wandschnelle %s %.2f, %s %.2f mm/s (%+.1f dB) | Wandschall %.1f / %.1f dB (%+.1f)"
          % (lo, hi, na, va, nb, vb, 20 * np.log10(vb / va), wa, wb, wb - wa))
print("Eigenfrequenzen 100-400 Hz  %s:" % na, np.round(fa[(fa > 100) & (fa < 400)]).astype(int).tolist())
print("Eigenfrequenzen 100-400 Hz  %s:" % nb, np.round(fb[(fb > 100) & (fb < 400)]).astype(int).tolist())
