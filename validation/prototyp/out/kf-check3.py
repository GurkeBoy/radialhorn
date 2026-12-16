# -*- coding: utf-8 -*-
import sys, Part
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
import os
# Dateien: DATEIEN (durch Kommas) oder letztes Argument; relativ zum aktuellen Ordner
d = os.getcwd().replace("\\", "/") + "/"
for n in (os.environ.get("DATEIEN") or sys.argv[-1]).split(","):
    s = Part.Shape(); s.read(d + n)
    print(n, "gültig", s.isValid(), "Vol %.1f" % s.Volume, flush=True)
    try: s.check(True); print("  BOP-Prüfung ok", flush=True)
    except Exception as e:
        m = str(e); print("  BOP:", len(m.split("\n")), "Meldungen;", ", ".join(sorted(set(x.split(":")[-1].strip() for x in m.split("\n") if "Error" in x))), flush=True)
