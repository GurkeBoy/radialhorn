# -*- coding: utf-8 -*-
# BOP-Prüfung: Rohmeldungen und die gemeldeten Kanten/Flächen mit Lage
import sys, Part
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
import os
d = os.getcwd().replace("\\", "/") + "/"   # im Ordner der STEP-Dateien starten
for n in sys.argv[-1].split(","):
    s = Part.Shape(); s.read(d + n)
    print("==", n, flush=True)
    try: s.check(True); print("ok")
    except Exception as e:
        lines = str(e).split("\n")
        for l in lines[:60]: print("  ", l[:200])
