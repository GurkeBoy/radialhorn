"""Liest ein Gmsh-.inp (Abaqus-Format): Knoten, C3D10-Tetraeder, CPS6-Oberflaechendreiecke je STEP-Flaeche."""
import re
import numpy as np


def lesen(pfad):
    nodes, tets, surf = {}, {}, {}
    mode, cur = None, None
    for l in open(pfad, encoding="utf-8", errors="ignore"):
        if l.startswith("*"):
            u = l.upper()
            mode = None
            if u.startswith("*NODE"):
                mode = "N"
            elif u.startswith("*ELEMENT"):
                m = re.search(r"type=(\w+), ELSET=(\w+?)(\d+)", l, re.I)
                t, kind, num = m.group(1).upper(), m.group(2).lower(), int(m.group(3))
                mode = "V" if t == "C3D10" else ("S" if (t == "CPS6" and kind == "surface") else None)
                cur = num
            continue
        if mode is None or not l.strip():
            continue
        p = [x for x in l.split(",") if x.strip()]
        if mode == "N":
            nodes[int(p[0])] = (float(p[1]), float(p[2]), float(p[3]))
        elif mode == "V":
            tets[int(p[0])] = [int(x) for x in p[1:11]]
        else:
            surf.setdefault(cur, []).append([int(x) for x in p[1:7]])
    return nodes, tets, surf
