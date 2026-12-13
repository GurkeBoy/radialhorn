# -*- coding: utf-8 -*-
# Kanten, deren Parameterkurve auf einer Fläche von der 3D-Kurve abweicht: größter Abstand je Kante/Fläche gegen die Kantentoleranz
import sys, Part
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
NS = 400
import os
d = os.getcwd().replace("\\", "/") + "/"   # im Ordner der STEP-Dateien starten
for n in sys.argv[-1].split(","):
    s = Part.Shape(); s.read(d + n)
    print(n, flush=True); rows = []
    for fi, f in enumerate(s.Faces):
        for e in f.Edges:
            if e.isDegenerated() if hasattr(e, "isDegenerated") else e.Degenerated: continue
            try: c2 = f.curveOnSurface(e)
            except Exception: c2 = None
            if not c2: rows.append((float("inf"), fi, f, e)); continue
            pc, a, b = c2[0], c2[1], c2[2]
            dev = 0
            for k in range(NS + 1):
                u = a + (b - a) * k / NS
                uv = pc.value(u); p2 = f.Surface.value(uv.x, uv.y)
                p3 = e.Curve.value(e.FirstParameter + (e.LastParameter - e.FirstParameter) * k / NS) if abs((b - a) - (e.LastParameter - e.FirstParameter)) < 1e-9 * max(1, abs(b - a)) else e.valueAt(u)
                dev = max(dev, (p2 - p3).Length)
            if dev > e.Tolerance: rows.append((dev, fi, f, e))
    rows.sort(key=lambda r: -r[0])
    for dev, fi, f, e in rows[:14]:
        bb = e.BoundBox
        print("  Fläche %d %s | Kante %s Länge %.3f Tol %.1e | Abweichung %.2e | bei x %.2f..%.2f h %.2f..%.2f z %.2f..%.2f" % (fi, f.Surface.__class__.__name__, e.Curve.__class__.__name__, e.Length, e.Tolerance, dev, bb.XMin, bb.XMax, bb.YMin, bb.YMax, bb.ZMin, bb.ZMax), flush=True)
    print("  Kanten über Toleranz:", len(rows), flush=True)
