# Schwingungs- und Wandschall-Simulation

Rechnet aus der STEP-Datei eines Horns, wo und wie stark die Wände schwingen und wie laut sie im Vergleich zum Schall aus dem Horn sind. Läuft ohne Aufsicht. Unabhängig von der App; nur auf diesem Branch.

**Stand:** läuft auf einem einzigen Rechner (Windows 10, RTX 3090, 64 GB RAM). Programmpfade sind fest eingetragen, siehe unten.

## Bedienung

STEP-Datei (oder mehrere) auf `pipeline/simulieren.bat` ziehen, oder:

```
python pipeline/lauf.py horn.step [weitere.step ...]
```

Neben der STEP-Datei entsteht `<Name>_ergebnis/` mit `bericht.md`, `erkennung.png` (bitte prüfen), `frequenzgang.png`, `karte_gesamt.png`, `karte_resonanzen.png`, `wandschall.png`. Ein abgebrochener Lauf macht beim nächsten Start weiter (Zwischendaten in `laeufe/`, mehrere GB).

Zwei Läufe gegenüberstellen: `pipeline/vergleich.py LAUF_A NAME_A LAUF_B NAME_B ziel.png` (mit FreeCAD-Python).

## Einstellungen

Grundwerte in `pipeline/einstellungen.json`, je Horn überschreibbar durch `<Name>.json` neben der STEP-Datei:

```json
{ "trennfrequenz_hz": 2000, "f_max_hz": 8000, "material": "Multiplex" }
```

Material: `PLA`, `PETG`, `MDF`, `Multiplex` oder `"material_werte": [E_MPa, nu, dichte_kg_m3, daempfung]`.

## Was gerechnet wird

1. **Geometrie:** Kehle (beliebige Form) und Hornachse erkennen, mehrere Körper vereinen, Befestigung an den Flanschbohrungen oder an der ganzen Kehlfläche, Auflage an den tiefsten Punkten.
2. **Struktur:** Eigenschwingungen mit CalculiX (CPU), massive quadratische Tetraeder.
3. **Akustik:** Randelemente (bempp-cl). Wand und Luft sind in beide Richtungen gekoppelt (Zusatzmasse und Abstrahldämpfung). GPU, sonst automatisch CPU.
4. **Auswertung:** modale Überlagerung, Karten, Wandschall, Kontrollwerte (Energiebilanz, Reziprozität, Massennormierung, Interpolation).

## Voraussetzungen

| | verwendet | fester Pfad in |
|---|---|---|
| FreeCAD mit Gmsh 4.15.0 und CalculiX 2.22 | `D:\Programme\FreeCAD\bin` | `lauf.py`, `geometrie.py`, `testhorn.py`, `bem_horn.py` |
| Python 3.14 mit bempp-cl 0.4.2, cupy-cuda12x 14.2, pyopencl, meshio, numpy, scipy, numba | `bem-env/` neben `pipeline/` | `simulieren.bat` |
| OpenCL-Loader aus einer Conda-Umgebung | `D:\Programme\dev\horn-tower\downloads\pocl\...` | `bem_horn.py` |
| Patch an bempp (GPU-Matrizen ab 2 GiB) | einmal `skripte/patch_bempp.py` ausführen | `patch_bempp.py` |

`skripte/bem_horn.py` liefert Netzaufbereitung und GPU-Einrichtung; die Pipeline importiert es.

## Grenzen

- Die Kehle muss eben abschließen und parallel zu einer Koordinatenebene liegen.
- Wände gelten als massiv und richtungsunabhängig: kein Infill, keine Schichten.
- Materialwerte und Dämpfung sind Richtwerte, nicht gemessen.
- Nicht enthalten: Treiberimpedanz, Nachgiebigkeit von Verschraubung und Auflage, Körperschall von außen, Raum.

## Geprüft

- Plattenhorn mit rechteckiger Kehle (`testhorn.py`) und ein Radialhorn laufen ohne Eingriff durch.
- Energiebilanz meist 0,98–1,00; unterhalb der Horn-Grenzfrequenz vereinzelt bis 0,94 (wird im Bericht als Warnung genannt).
- GPU- und CPU-Weg stimmen am Testhorn auf etwa 1e-6 überein; der Wechsel auf die CPU bei einem GPU-Fehler ist getestet.
- Das Ziehen auf `simulieren.bat` ist nicht erprobt. Es gibt keinen Vergleich mit Messungen.
