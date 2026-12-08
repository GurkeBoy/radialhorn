"""STEP einlesen, Kehle und Hornachse erkennen, ausrichten (Achse +y, oben +z), Kolbenzapfen setzen.
Aufruf (FreeCAD-Python): python geometrie.py eingabe.step ausgabeordner einstellungen.json
Erzeugt horn.stp (ausgerichtet), horn_bem.stp (Kehle verschlossen), geometrie.json.
Kehlform beliebig (rund, eckig, ...): massgeblich ist die ebene Stirnflaeche am Kehlende mit Oeffnung.
"""
import sys, json
sys.path.append(r"D:\Programme\FreeCAD\bin")
import FreeCAD, Part
V = FreeCAD.Vector

ein, aus, cfg = sys.argv[1], sys.argv[2], json.load(open(sys.argv[3], encoding="utf-8"))
ACHSEN = {"+x": V(1, 0, 0), "-x": V(-1, 0, 0), "+y": V(0, 1, 0), "-y": V(0, -1, 0), "+z": V(0, 0, 1), "-z": V(0, 0, -1)}


def abbruch(text):
    print("ABBRUCH:", text)
    sys.exit(2)


roh = Part.read(ein)
solids = roh.Solids
if not solids:
    abbruch("Die STEP-Datei enthaelt keinen Volumenkoerper (nur Flaechen?).")
shp = solids[0]
if len(solids) > 1:                       # z.B. einzeln konstruierte Platten: als starr verklebt vereinen
    shp = solids[0].fuse(solids[1:]).removeSplitter()
    if len(shp.Solids) != 1:
        abbruch("%d Koerper, die sich nicht zu einem vereinen lassen - beruehren sich alle Platten?" % len(solids))
    shp = shp.Solids[0]
    print("%d Koerper vereint (starr verklebt angenommen)" % len(solids))


def stirnflaechen(s):
    """Ebene Flaechen an einem Ende der Huellbox, die eine Oeffnung enthalten."""
    bb = s.BoundBox
    out = []
    for name, v in ACHSEN.items():        # v = Richtung vom Kehlende ins Horn
        ende = min(vx.Point.dot(v) for vx in s.Vertexes)
        ende = min(ende, min((V(x, y, z).dot(v)) for x in (bb.XMin, bb.XMax) for y in (bb.YMin, bb.YMax) for z in (bb.ZMin, bb.ZMax)))
        for f in s.Faces:
            if type(f.Surface).__name__ != "Plane" or len(f.Wires) < 2:
                continue
            if abs(abs(f.Surface.Axis.dot(v)) - 1) > 1e-4 or abs(f.CenterOfMass.dot(v) - ende) > 0.05:
                continue
            innen = [w for w in f.Wires if not w.isSame(f.OuterWire)]
            w = max(innen, key=lambda w: Part.Face(w).Area)
            out.append((Part.Face(w).Area, name, f, w))
    return out


kand = stirnflaechen(shp)
if cfg.get("achse", "auto") != "auto":
    kand = [k for k in kand if k[1] == cfg["achse"]]
if not kand:
    abbruch("Keine ebene Kehl-Stirnflaeche mit Oeffnung am Ende der Geometrie gefunden. Die Kehle muss eben abschliessen "
            "und parallel zu einer Koordinatenebene liegen; ggf. \"achse\" in den Einstellungen setzen.")
flaeche, achse, stirn, kehle = min(kand, key=lambda k: k[0])      # kleinste Oeffnung = Kehle (der Mund ist groesser)
print("Kehle erkannt: Achse %s, Oeffnung %.0f mm2" % (achse, flaeche))

# ausrichten: Hornachse -> +y, oben -> +z, Kehlmitte -> (0, 0, 0)
a = ACHSEN[achse]
oben_name = cfg.get("oben", "auto")
if oben_name == "auto":
    oben_name = "+z" if abs(a.z) < 0.5 else "+y"
o = ACHSEN[oben_name]
if abs(a.dot(o)) > 0.5:
    abbruch("\"oben\" darf nicht parallel zur Hornachse sein.")
r = a.cross(o)                            # neue x-Richtung
m = kehle.BoundBox.Center
mat = FreeCAD.Matrix(r.x, r.y, r.z, -r.dot(m), a.x, a.y, a.z, -a.dot(m), o.x, o.y, o.z, -o.dot(m), 0, 0, 0, 1)
shp = shp.transformGeometry(mat) if False else shp.copy()
shp.transformShape(mat, True)
shp.exportStep(aus + "/horn.stp")

# ab hier auf der neu eingelesenen Datei arbeiten, damit die Flaechennummern zu Gmsh passen
s = Part.read(aus + "/horn.stp").Solids[0]
bb = s.BoundBox
stirn = [k for k in stirnflaechen(s) if k[1] == "+y"]
if not stirn:
    abbruch("Kehlflaeche nach dem Ausrichten nicht wiedergefunden.")
_, _, stirn, kehle = min(stirn, key=lambda k: k[0])
y0 = stirn.CenterOfMass.y
kb = kehle.BoundBox
rund = all(type(e.Curve).__name__ == "Circle" for e in kehle.Edges)
form = "rund" if rund else ("rechteckig" if len(kehle.Edges) == 4 and all(type(e.Curve).__name__ == "Line" for e in kehle.Edges) else "frei")
print("Kehle: %s, %.1f x %.1f mm" % (form, kb.XLength, kb.ZLength))

# Befestigung: Loecher in der Stirnflaeche, sonst die ganze Stirnflaeche
loch_kanten = [e for w in stirn.Wires if not w.isSame(stirn.OuterWire) and not w.isSame(kehle)
               and all(type(e.Curve).__name__ == "Circle" and e.Curve.Radius < 8 for e in w.Edges) for e in w.Edges]
fest = [i for i, f in enumerate(s.Faces, 1) if type(f.Surface).__name__ == "Cylinder" and f.Surface.Radius < 8
        and any(e.isSame(g) for e in f.Edges for g in loch_kanten)]
befestigung = cfg.get("befestigung", "auto")
if befestigung == "stirnflaeche" or (befestigung == "auto" and not fest):
    fest = [i for i, f in enumerate(s.Faces, 1) if f.isSame(stirn)]
    art = "ganze Kehl-Stirnflaeche fest"
else:
    if not fest:
        abbruch("Befestigung \"loecher\" verlangt, aber keine Bohrungen in der Stirnflaeche gefunden.")
    art = "%d Bohrungsflaechen fest" % len(fest)
print("Befestigung:", art)

# Kolbenzapfen: Kehlquerschnitt, etwas in die Wand hinein vergroessert
volumen, oberfl = s.Volume, s.Area
wand = 2 * volumen / oberfl
versatz = min(2.0, 0.3 * wand)
tiefe = float(cfg.get("kolbentiefe_mm", max(1.0, min(5.0, 0.1 * min(kb.XLength, kb.ZLength)))))
try:
    ring = kehle.makeOffset2D(versatz, 0, False, False, True)
    deckel = Part.Face(ring)
except Exception as ex:
    print("Hinweis: Vergroessern der Kehlkontur fehlgeschlagen (%s), nehme sie unveraendert." % ex)
    deckel = Part.Face(kehle)
if deckel.normalAt(0, 0).y < 0:
    deckel.reverse()
deckel.translate(V(0, y0 - deckel.CenterOfMass.y, 0))
zu = s.fuse(deckel.extrude(V(0, tiefe, 0))).removeSplitter()
if len(zu.Solids) != 1 or not zu.isValid():
    abbruch("Verschliessen der Kehle ergab keinen gueltigen Koerper.")
zu.exportStep(aus + "/horn_bem.stp")
json.dump(dict(achse=achse, oben=oben_name, kehle_form=form, kehle_x=[kb.XMin, kb.XMax], kehle_z=[kb.ZMin, kb.ZMax], y_kehle=y0,
               kolben_y=y0 + tiefe, kehle_flaeche=Part.Face(kehle).Area, fest=fest, befestigung=art, wand_mm=wand, volumen_mm3=volumen,
               oberflaeche_mm2=zu.Area, groesse_mm=[bb.XLength, bb.YLength, bb.ZLength]), open(aus + "/geometrie.json", "w", encoding="utf-8"), indent=1)
print("Groesse %.0f x %.0f x %.0f mm, mittlere Wanddicke ca. %.1f mm" % (bb.XLength, bb.YLength, bb.ZLength, wand))
