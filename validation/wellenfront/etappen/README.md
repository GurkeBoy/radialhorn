# Etappenrechnung: 3D-Referenz bis 6 kHz

Diese Anleitung ist so geschrieben, dass man (Mensch oder Assistent) ohne Vorwissen weiterarbeiten kann. Hintergrund zum Verfahren:
`CLAUDE.md`, Abschnitte „Berechnete Wellenfronten“ und „Unsicherheitsband“.

## „Lass uns an den Etappen weitermachen“ – Ablauf für den Assistenten

Der Nutzer arbeitet auf Deutsch, will kurze Antworten und kennt die Einzelheiten nicht auswendig. Der Reihe nach:

1. **Zweig und Stand holen:** `git status` (nichts Ungesichertes überschreiben), `git fetch`, `git switch feature/wellenfront-app`,
   `git pull`. Ist der Zweig in `master` gemergt, genügt `master`.
2. **Voraussetzungen prüfen:** `node --version` (24). Fehlt `node_modules`: `npm.cmd ci` (lädt Pakete – vorher kurz fragen). Dann
   `npm.cmd run etappen -- --probe` (≈ 1 min, muss „Probe in Ordnung“ melden). Sind PowerShell-Skripte gesperrt, `npm.cmd` statt `npm`
   verwenden und die Sperre **nicht** umgehen.
3. **Festgelegt:** Kriterien und 10° (Etappe 1) hat der Nutzer am 2026-12-05 bestätigt – nicht neu fragen, nicht ändern.
4. **Stand zeigen:** `npm.cmd run etappen -- --liste`, bei vorhandenen Ergebnissen `npm.cmd run etappen:auswerten`. Dem Nutzer in zwei,
   drei Sätzen sagen, was fertig ist und wie lange der Rest dauert; fragen, wie lange der Rechner heute laufen soll.
5. **Starten:** `npm.cmd run etappen` (mit `-- --stunden N`) in einem Terminal, das der Nutzer sieht und das weiterläuft, wenn der Chat
   endet – am sichersten gibt man dem Nutzer den Befehl für ein eigenes PowerShell-Fenster. Nicht mit einem Werkzeug mit Zeitgrenze
   starten, nicht auf das Ende warten.
6. **Sichern** (wenn Läufe fertig sind oder der Nutzer aufhört): nur `validation/wellenfront/etappen/ergebnisse/` committen und pushen –
   vorher fragen. Ohne Push kennt der andere Rechner die Läufe nicht.
7. **Ist alles gerechnet:** Etappe 3 (unten).

## Worum es geht

Die App zeigt um den Frequenzgang ein **Unsicherheitsband**: wie weit ihre 1D-Rechnung bei 30 Vergleichshörnern von einer 3D-Wellenrechnung
(`../fdtd.js`) lag. Die vorhandenen Referenzen (`../referenzen.json`) reichen nur von 100 Hz bis 3 kHz. Hier werden sie bis **6 kHz** neu
gerechnet. Das dauert zusammen grob 25 Stunden, deshalb in Etappen: je Lauf eine Datei in `ergebnisse/`.

## Einen Rechner einrichten

Nötig sind Git und Node.js 24; Rust und Tauri **nicht**. Freier Arbeitsspeicher: etwa 2 GB.

```powershell
git clone https://github.com/GurkeBoy/radialhorn.git
```

```powershell
cd radialhorn; git switch feature/wellenfront-app; npm.cmd ci
```

(Ist der Zweig inzwischen in `master` gemergt, entfällt `git switch`.) Kurzer Selbsttest, etwa eine Minute:

```powershell
npm.cmd run etappen -- --probe
```

## Rechnen

In einem **eigenen PowerShell-Fenster** (nicht in einem Werkzeug eines Assistenten, damit der Lauf unabhängig weiterläuft):

```powershell
git pull; npm.cmd run etappen
```

- Abbrechen jederzeit mit Strg+C. Verloren geht nur der gerade laufende Lauf (0,5–1,5 Stunden, frei stehende Hörner bis etwa 2 Stunden).
- `-- --liste` zeigt den Stand, `-- --stunden 6` beginnt nach 6 Stunden keinen neuen Lauf mehr.
- Der Rechner darf nicht in den Energiesparmodus gehen (Windows-Einstellung, ändert das Skript nicht).
- Auf zwei Rechnern gleichzeitig: `-- --teil 1/2` auf dem einen, `-- --teil 2/2` auf dem anderen.

Danach die neuen Ergebnisse sichern und auf den anderen Rechnern verfügbar machen (jeder Lauf ist eine eigene Datei, es gibt keine
Zusammenführungskonflikte):

```powershell
git add validation/wellenfront/etappen/ergebnisse
```

```powershell
git commit -m "Etappenrechnung: neue Läufe"
```

```powershell
git push
```

## Etappen

**Etappe 1 – Gegenprobe** (6 Läufe, ≈ 5 h): `standard` und `neu-oval` jeweils mit

- 6 mm Zellen, ebene Front am Hals
- 6 mm, gekrümmte Front (Kugelwelle, halber Austrittswinkel 10° – eine **Annahme**, kein Treiberdatum)
- 4,5 mm, ebene Front

**Kriterien, vor dem ersten Lauf festgelegt (2026-12-05), nicht nachträglich ändern:** je Horn, ungünstigster von drei Treibern, in jedem
Band (100–800, 800–3000, 3000–6000 Hz) Unterschied des Schalldrucks im Mittel ≤ 0,2 dB und überall ≤ 0,5 dB.

| Prüfung | bestanden | nicht bestanden |
|---|---|---|
| Gitter: 6 gegen 4,5 mm | Etappe 2 läuft mit 6 mm (startet von selbst) | **anhalten.** Mit dem Nutzer entscheiden: feineres Gitter (4,5 mm kostet ≈ 3-mal so viel, dann vorher gegen 3,5 mm prüfen) oder das Band nur bis zu der Frequenz verlängern, bis zu der die Kriterien halten |
| Hals: eben gegen 10° | die Wellenfront des Treibers spielt bis 6 kHz keine große Rolle | Etappe 2 läuft trotzdem (ebene Front), aber: oberhalb der betroffenen Frequenz hängt das Ergebnis vom Treiber ab. Dem Nutzer sagen und in App-Hinweis und `CLAUDE.md` festhalten |

**Etappe 2 – alle Hörner** (≈ 20 h): die 30 Hörner ohne Boden mit 6 mm. `standard` und `neu-oval` sind aus Etappe 1 schon fertig.

**Etappe 3 – Band verlängern** (noch nicht gebaut): wenn `npm run etappen:auswerten` 30 von 30 meldet und keinen unbrauchbaren Lauf.

1. Plausibilität: die neuen Läufe unter 3 kHz gegen `../referenzen.json` vergleichen (12 mm gegen 6 mm: unter 800 Hz ≤ ≈ 0,1 dB,
   darüber ≤ ≈ 0,2 dB). Größere Abweichungen erst klären.
2. `../referenzen.json` aus `ergebnisse/*--6mm.json` neu schreiben (Felder je Fall: `h_mm`, `steps`, `f`, `z`; alle Fälle mit
   denselben Frequenzen).
3. `../unsicherheit.js` liest dann bis 6 kHz: dort die Bänder der Konsolenausgabe um 3000–6000 Hz ergänzen,
   `node validation/wellenfront/unsicherheit.js --app` schreibt `src/uncertainty-data.js`.
4. In `src/uncertainty.test.js`, den Texten `sim.bandInfo` / `fr.bandTitle` (`src/locales/`) und `CLAUDE.md` die Grenze 3 kHz auf
   6 kHz ändern. Beachten: ab ≈ 3,4 kHz (2″-Hals) sind im Hals Querwellen möglich, das 1D-Modell wird dort ohnehin unsicher.
5. `npm run lint`, `npm test`, im Browser ansehen.

## Grenzen der Referenz

Schallharte, verlustfreie Wände; Kolben am Hals (kein Treiber-Innenleben, kein Phaseplug); Schalldruck aus der abgestrahlten
Leistung, nicht auf Achse. Kein Vergleich mit einer Messung. Unter 100 Hz unbrauchbar. Mit Boden (`boden-*`) nicht Teil der Rechnung.

## Dateien

| Datei | Inhalt |
|---|---|
| `plan.js` | die Läufe: Hörner, Zellgrößen, Anregung, Dauer, Zeitschätzung |
| `rechnen.js` | `npm run etappen` |
| `auswerten.js` | `npm run etappen:auswerten`; Kriterien (`LIMITS`) |
| `ergebnisse/<id>.json` | ein Lauf: Eingabe, Gitter, Dauer, Nachklingen, Commit, Frequenzen und Impedanz am Hals `[re, im]` |

Die Zeitschätzung stammt von einem i7-6500U (2 Kerne, 2015): `standard` mit 6 mm 27 Minuten. Neuere Rechner sind schneller. Ändert sich
die Geometrie oder das Wandmodell der App zwischen zwei Etappen (`src/geometry.js`, `src/wavefront/columns.js`), passen alte und neue
Läufe nicht mehr zusammen: dann die betroffenen Dateien löschen und neu rechnen.
