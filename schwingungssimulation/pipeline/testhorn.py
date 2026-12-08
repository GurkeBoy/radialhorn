"""Erzeugt ein einfaches Plattenhorn mit rechteckiger Kehle (wie fuer einen AMT) zum Testen der Pipeline.
Absichtlich als vier einzelne Platten und mit Achse +x, damit Vereinen und Ausrichten mitgeprueft werden."""
import sys
sys.path.append(r"D:\Programme\FreeCAD\bin")
import FreeCAD, Part
V = FreeCAD.Vector
L, t = 180.0, 6.0
bk, hk = 30.0, 80.0          # Kehle innen: Breite (y) x Hoehe (z)
bm, hm = 200.0, 140.0        # Mund innen


def quader8(p0, p1):
    """Koerper aus je vier Eckpunkten an der Kehle (x=0) und am Mund (x=L)."""
    a = [V(0, *p) for p in p0]; b = [V(L, *p) for p in p1]
    seiten = [a, b] + [[a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]] for i in range(4)]
    fl = [Part.Face(Part.makePolygon(s + [s[0]])) for s in seiten]
    so = Part.Solid(Part.Shell(fl))
    if so.Volume < 0:
        so.reverse()
    return so


def innen(y, z):
    return y, z


oben = quader8([(-bk / 2 - t, hk / 2), (bk / 2 + t, hk / 2), (bk / 2 + t, hk / 2 + t), (-bk / 2 - t, hk / 2 + t)],
               [(-bm / 2 - t, hm / 2), (bm / 2 + t, hm / 2), (bm / 2 + t, hm / 2 + t), (-bm / 2 - t, hm / 2 + t)])
unten = oben.mirror(V(0, 0, 0), V(0, 0, 1))
rechts = quader8([(bk / 2, -hk / 2), (bk / 2 + t, -hk / 2), (bk / 2 + t, hk / 2), (bk / 2, hk / 2)],
                 [(bm / 2, -hm / 2), (bm / 2 + t, -hm / 2), (bm / 2 + t, hm / 2), (bm / 2, hm / 2)])
links = rechts.mirror(V(0, 0, 0), V(0, 1, 0))
Part.makeCompound([oben, unten, rechts, links]).exportStep(sys.argv[1])
print("geschrieben:", sys.argv[1], [round(s.Volume) for s in (oben, unten, rechts, links)])
