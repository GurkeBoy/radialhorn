# -*- coding: utf-8 -*-
import sys, Part, FreeCAD
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
import os
d = os.getcwd().replace("\\", "/") + "/"   # im Ordner der STEP-Dateien starten
s = Part.Shape(); s.read(d + "km-standard.step")
zone = FreeCAD.BoundBox(0, 0, 20, 200, 200, 140)   # erstes Viertel um die Kehle
F = [(i, f) for i, f in enumerate(s.Faces) if f.BoundBox.intersect(zone)]
print("Flächen in der Zone", len(F))
for i, f in F: print("  ", i, f.Surface.__class__.__name__, "Box x %.2f..%.2f h %.2f..%.2f z %.2f..%.2f" % (f.BoundBox.XMin, f.BoundBox.XMax, f.BoundBox.YMin, f.BoundBox.YMax, f.BoundBox.ZMin, f.BoundBox.ZMax), "Fläche %.4f" % f.Area)
for a in range(len(F)):
    for b in range(a + 1, len(F)):
        (i, fi), (j, fj) = F[a], F[b]
        if not fi.BoundBox.intersect(fj.BoundBox): continue
        shared = [e for e in fi.Edges if any(e.isSame(x) for x in fj.Edges)]
        sv = [v for v in fi.Vertexes if any(v.isSame(x) for x in fj.Vertexes)]
        sec = fi.section(fj)
        extra = [e for e in sec.Edges if not any(e.distToShape(x)[0] < 1e-6 for x in shared)]
        if extra:
            print("Flächen %d/%d: %d fremde Schnittkanten, Länge %.3e, bei %s; gemeinsame Kanten %d, Ecken %d" % (i, j, len(extra), sum(e.Length for e in extra), extra[0].Vertexes[0].Point, len(shared), len(sv)))
        elif not shared and not sv and sec.Vertexes:
            print("Flächen %d/%d: berühren sich in %d Punkten ohne gemeinsame Ecke, bei %s" % (i, j, len(sec.Vertexes), sec.Vertexes[0].Point))
print("fertig")
