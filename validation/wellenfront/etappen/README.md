# Etappenrechnung: 3D-Referenz 20 Hz – 20 kHz

Diese Anleitung ist so geschrieben, dass man (Mensch oder Assistent) ohne Vorwissen weiterarbeiten kann. Hintergrund zum Verfahren:
`docs/architektur/akustik.md`, Abschnitte „Berechnete Wellenfronten“ und „Unsicherheitsband“.

## „Lass uns an den Etappen weitermachen“ – Ablauf für den Assistenten

Der Nutzer arbeitet auf Deutsch, will kurze Antworten und kennt die Einzelheiten nicht auswendig. Der Reihe nach:

1. **Zweig und Stand holen:** `git status` (nichts Ungesichertes überschreiben), `git fetch`, `git switch feature/wellenfront-app`,
   `git pull`. Ist der Zweig in `master` gemergt, genügt `master`.
2. **Voraussetzungen prüfen:** `node --version` (24). Fehlt `node_modules`: `npm.cmd ci` (lädt Pakete – vorher kurz fragen). Sind
   PowerShell-Skripte gesperrt, `npm.cmd` statt `npm` verwenden und die Sperre **nicht** umgehen.
3. **Hardware prüfen – auf jedem Gerät, auch wenn es bekannt scheint:** Abschnitt „Hardware prüfen“ unten durchgehen und danach die
   schnellste Kombination wählen. Nachsehen, nicht raten. Dann die passende Probe (`--probe` bzw. `--probe --gpu`, ≈ 1 min), sie muss
   „Probe in Ordnung“ melden. Dem Nutzer in einem Satz sagen, was gefunden wurde und womit gerechnet wird.
4. **Festgelegt:** Kriterien und 10° (Etappe 1) hat der Nutzer am 2026-12-05 bestätigt – nicht neu fragen, nicht ändern.
5. **Stand zeigen:** `npm.cmd run etappen -- --liste`, bei vorhandenen Ergebnissen `npm.cmd run etappen:auswerten`. Dem Nutzer in zwei,
   drei Sätzen sagen, was fertig ist und wie lange der Rest dauert (mit GPU: Minuten, nicht die Schätzung der Liste); bei reiner
   CPU-Rechnung fragen, wie lange der Rechner heute laufen soll.
6. **Starten:** den in Schritt 3 gewählten Befehl in einem Terminal, das der Nutzer sieht und das weiterläuft, wenn der Chat
   endet – am sichersten gibt man dem Nutzer den Befehl für ein eigenes PowerShell-Fenster. Nicht mit einem Werkzeug mit Zeitgrenze
   starten, nicht auf das Ende warten.
7. **Sichern** (wenn Läufe fertig sind oder der Nutzer aufhört): nur `validation/wellenfront/etappen/ergebnisse/` committen und pushen –
   vorher fragen. Ohne Push kennt der andere Rechner die Läufe nicht.
8. **Ist alles gerechnet:** Etappe 3 (unten). Stand am Ende der Datei: am 2026-12-07 abgeschlossen.

## Hardware prüfen

In PowerShell auf dem Gerät, das rechnen soll:

| Was | Befehl | Bedeutung |
|---|---|---|
| NVIDIA-Karte | `nvidia-smi --query-gpu=name,memory.total,memory.used --format=csv` | Fehlt der Befehl oder meldet er keine Karte: keine GPU-Rechnung (AMD- und Intel-Grafik zählen nicht) |
| Python mit cupy | `& $env:FDTD_PYTHON -c "import cupy; print(cupy.cuda.runtime.getDeviceCount())"` | Muss ≥ 1 ausgeben. `FDTD_PYTHON` = Pfad zu `python.exe` einer Umgebung mit `numpy` und `cupy-cuda12x`. Ist keine bekannt: erst nach einer vorhandenen suchen, sonst einrichten (unten) |
| Prozessor | `Get-CimInstance Win32_Processor \| Select-Object Name, NumberOfCores, NumberOfLogicalProcessors` | physische Kerne zählen |
| freier Speicher | `[math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB, 1)` | in GB |

**Wahl, die schnellste zuerst:**

| vorhanden | so rechnen |
|---|---|
| NVIDIA-Karte mit ≥ 2 GB freiem Grafikspeicher, cupy läuft, `--probe --gpu` meldet „GPU einsatzbereit“ | **`--gpu`, ein einziger Prozess, sonst nichts.** Gemessen auf einer RTX 3090: `standard` 17 s, frei stehend 36 s, alle 34 Läufe grob 20 min. Keine CPU-Prozesse dazu und keinen zweiten Rechner: die wären langsamer als die GPU allein für alles und hielten nur einzelne Läufe fest, auf die Etappe 2 dann wartet |
| nur CPU | mehrere Prozesse auf demselben Rechner, je eigenes PowerShell-Fenster mit `-- --teil k/N` (k = 1 … N). N = Zahl der physischen Kerne, höchstens freier Speicher / 2 GB, während Etappe 1 höchstens 6. Ein Prozess, der mit „Etappe 2 wartet“ endet, nach dem Ende der Gegenprobe neu starten (N dann wieder nach Kernen und Speicher) |
| mehrere Rechner, keiner mit GPU | `--teil` über alle Prozesse aller Rechner durchnummerieren (z. B. Rechner A `1/4` und `2/4`, Rechner B `3/4` und `4/4`); zwischendurch Ergebnisse pushen und auf den anderen pullen, sonst wartet Etappe 2 |

Ein Lauf auf der GPU ergibt dieselben Zahlen wie auf der CPU (die Probe mit `--gpu` prüft das; auf der RTX 3090 bitgleich). Läufe
beider Arten dürfen gemischt werden; womit gerechnet wurde, steht in der Ergebnisdatei (`rechner`).

**Python-Umgebung für die GPU einrichten** (lädt ≈ 2 GB – vorher fragen; auf ein Laufwerk mit genug Platz):

```powershell
python -m venv D:\fdtd-env; D:\fdtd-env\Scripts\pip.exe install numpy "cupy-cuda12x[ctk]"
```

Danach `$env:FDTD_PYTHON = "D:\fdtd-env\Scripts\python.exe"` (gilt nur für dieses Fenster).

## Worum es geht

Die App zeigt um den Frequenzgang ein **Unsicherheitsband**: wie weit ihre 1D-Rechnung bei Vergleichshörnern von einer 3D-Wellenrechnung
(`../fdtd.js`) lag. Die Referenzen (`../referenzen.json`) reichten anfangs nur von 100 Hz bis 3 kHz. Hier wurden sie in Etappen neu
gerechnet – erst bis 6 kHz, dann ab 20 Hz, dann bis 20 kHz und um neun Hochtonhörner erweitert (Stand am Ende). Je Lauf eine Datei in
`ergebnisse/`. Auf der CPU dauerte schon die erste Stufe gut einen Tag; bis 20 kHz geht es praktisch nur mit `--gpu`.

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

Mit GPU (siehe „Hardware prüfen“):

```powershell
git pull; $env:FDTD_PYTHON = "<Pfad zu python.exe mit cupy>"; npm.cmd run etappen -- --gpu
```

- Abbrechen jederzeit mit Strg+C. Verloren geht nur der gerade laufende Lauf (auf der CPU 0,5–1,5 Stunden, frei stehende Hörner bis
  etwa 2 Stunden; auf der GPU unter einer Minute).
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

**Etappe 1 – Gegenprobe** (10 Läufe): `standard` und `neu-oval` jeweils mit

- 6 mm Zellen, ebene Front am Hals
- 6 mm, gekrümmte Front (Kugelwelle, halber Austrittswinkel 10° – eine **Annahme**, kein Treiberdatum)
- 4,5 mm, ebene Front

und (seit 2026-12-07, für das Band ab 20 Hz) `ecke-lang` (Raumecke) und `frei-radial` (frei stehend) jeweils mit 6 mm und 1 m bzw. 4 m
Außenraum bis zur absorbierenden Schicht – gleiches Gitter am Horn, nur der Außenraum länger (bis ≈ 90 Mio Zellen, auf der GPU Minuten).

**Kriterien, vor dem ersten Lauf festgelegt (2026-12-05), nicht nachträglich ändern:** je Horn, ungünstigster von drei Treibern, in jedem
Band (100–800, 800–3000, 3000–6000 Hz) Unterschied des Schalldrucks im Mittel ≤ 0,2 dB und überall ≤ 0,5 dB.
**Erweiterung ab 20 Hz, vor dem ersten Lauf festgelegt (2026-12-07, vom Nutzer bestätigt):** zusätzlich das Band 20–100 Hz mit denselben
Grenzen, für alle drei Prüfungen (Gitter, Hals, Außenraum). Vorstudie (nicht Teil der Kriterien): `standard` mit 1, 2, 4 und 8 m Außenraum
unter 300 Hz ≤ 0,01 dB verschieden; Realteil am Hals bei 20 Hz 8,71 gegen ρω²/(2πc) = 8,80 (kleiner Strahler in der Schallwand). Das
frühere „unter 100 Hz unbrauchbar“ (`CLAUDE.md`, 3D-Referenz) kam von zu kurzen Läufen (40 ms).

| Prüfung | bestanden | nicht bestanden |
|---|---|---|
| Gitter: 6 gegen 4,5 mm | Etappe 2 läuft mit 6 mm (startet von selbst) | **anhalten.** Mit dem Nutzer entscheiden: feineres Gitter (4,5 mm kostet ≈ 3-mal so viel, dann vorher gegen 3,5 mm prüfen) oder das Band nur bis zu der Frequenz verlängern, bis zu der die Kriterien halten |
| Hals: eben gegen 10° | die Wellenfront des Treibers spielt bis 6 kHz keine große Rolle | Etappe 2 läuft trotzdem (ebene Front), aber: oberhalb der betroffenen Frequenz hängt das Ergebnis vom Treiber ab. Dem Nutzer sagen und in App-Hinweis und `CLAUDE.md` festhalten |
| Außenraum: 1 gegen 4 m | 1 m reicht, Etappe 2 läuft (startet von selbst) | **anhalten.** Mit dem Nutzer entscheiden: größerer Außenraum für alle Hörner oder das Band erst ab der Frequenz, ab der die Kriterien halten |
| Laufzeit: einfach gegen doppelt | die Laufzeit reicht, Etappe 2 läuft (startet von selbst) | **anhalten.** Mit dem Nutzer entscheiden: längere Laufzeiten für alle Hörner oder das Band erst ab der Frequenz, ab der die Kriterien halten |

**Laufzeiten verdoppelt, Prüfung der Laufzeit dazu (2026-12-07, vom Nutzer bestätigt, vor dem Neurechnen):** Der erste Durchgang ab 20 Hz
fiel bei `ecke-lang` in der Außenraum-Prüfung durch (20–100 Hz: 12 dB im Mittel, negative Leistung bei 21–23 Hz). Ursache war die
Laufzeit, nicht der Außenraum: Unter 70 Hz ist der Realteil am Hals nur ≈ 0,05 % des Imaginärteils, und ein Rest von 2·10⁻⁶ nach 100 ms
verfälscht ihn; mit 200 und 400 ms derselbe glatte Verlauf (bei 20 Hz 11,73 statt 6,4), mit 100 ms bei 100 Hz noch 1,7 % daneben. Deshalb
alle Laufzeiten ×2 (`plan.js`, `DURATION`) und zusätzlich `ecke-lang` und `frei-radial` mit doppelter Laufzeit; Grenzen unverändert.

**Raumecke: Tieflauf mit 8 m Außenraum (2026-12-07, vom Nutzer entschieden, vor dem Neurechnen):** Mit doppelter Laufzeit bestanden
Laufzeit (beide Hörner) und Außenraum frei stehend (0,00 dB), der Außenraum der **Raumecke** aber nicht (`ecke-lang`, 1 gegen 4 m,
20–100 Hz: 0,30 / 1,44 dB; ab 110 Hz ≤ 0,1). Studie an `ecke-lang` (200 ms, Puls bis 1,5 kHz, Außenraum 1–16 m): doppelt so dicke absorbierende
Schicht ändert wenig (0,13 dB), grobe Zellen weit draußen (40 statt 15 mm) nichts (0,03 dB); das Ergebnis konvergiert langsam mit dem
Außenraum (gegen 16 m bei 20–30 Hz: 1 m 0,70, 2 m 0,31, 4 m 0,21, 8 m 0,16 dB) – die Wände der Ecke sind unbegrenzt, das Feld dazwischen
reicht weit. 20–100 Hz nach den Kriterien: 4 gegen 8 m 0,06 / 0,17, 8 gegen 16 m 0,06 / 0,45 dB (bestanden).

Deshalb bekommen die **Eckhörner** (`CORNER_CASES` in `plan.js`) zusätzlich einen **Tieflauf**: 8 m Außenraum, außen bis 40 mm Zellen,
Puls bis 1,5 kHz, Frequenzen bis 300 Hz; unter 100 Hz gilt der Tieflauf, ab 100 Hz der normale Lauf. Schallwand und frei stehend bleiben bei
1 m. **Prüfung, vor dem Lauf festgelegt:** Tieflauf 8 gegen 16 m (außen bis 60 mm) bei `ecke-lang` und – unabhängig, weil die Einstellung an
`ecke-lang` gewählt wurde – `neu-ecke-weit`, Band 20–100 Hz, Grenzen wie oben. Nicht bestanden: anhalten, mit dem Nutzer entscheiden.

**Etappe 2 – alle Hörner** (≈ 20 h): die 30 Hörner ohne Boden mit 6 mm. `standard` und `neu-oval` sind aus Etappe 1 schon fertig.

**Etappe 3 – Band verlängern:** wenn `npm run etappen:auswerten` 30 von 30 meldet und keinen unbrauchbaren Lauf.

1. Plausibilität: die neuen Läufe unter 3 kHz gegen `../referenzen.json` vergleichen (12 mm gegen 6 mm: unter 800 Hz ≤ ≈ 0,1 dB,
   darüber ≤ ≈ 0,2 dB). Größere Abweichungen erst klären.
2. `../referenzen.json` aus `ergebnisse/*--6mm.json` neu schreiben: `npm run etappen:auswerten -- --referenzen`.
3. `../unsicherheit.js` liest dann bis 6 kHz: dort die Bänder der Konsolenausgabe um 3000–6000 Hz ergänzen,
   `node validation/wellenfront/unsicherheit.js --app` schreibt `src/uncertainty-data.js`.
4. In `src/uncertainty.test.js`, den Texten `sim.bandInfo` / `fr.bandTitle` (`src/locales/`) und `CLAUDE.md` die Grenze 3 kHz auf
   6 kHz ändern. Beachten: ab ≈ 3,4 kHz (2″-Hals) sind im Hals Querwellen möglich, das 1D-Modell wird dort ohnehin unsicher.
5. `npm run lint`, `npm test`, im Browser ansehen.

**Etappe 4 – Hochton bis 20 kHz** (2026-12-07, Plan und Kriterien vom Nutzer bestätigt, vor dem ersten Lauf): je Horn ein
**Hochtonlauf** (`HIGH` in `plan.js`): 1,8 mm Zellen (≈ 9,4 Zellen je Wellenlänge bei 20 kHz, wie 6 mm bei 6 kHz), Außenraum 0,15 m
(Abstand 0,03 m), 50 ms, Puls bis 26,7 kHz, Frequenzen ab 1 kHz auf dem fortgesetzten Raster bis 20,2 kHz. Ab **3 kHz** gilt der
Hochtonlauf, darunter der normale Lauf (Ecke unter 100 Hz der Tieflauf). Vorstudie (6 mm, oberhalb 1 kHz gegen 1 m / 200 ms):
0,15 m und 15–30 ms ≤ 0,04 / 0,15 dB bei Schallwand, Ecke und frei stehend; `standard` mit 1,8 mm: 14 Mio Zellen, 66 s, gegen 6 mm
1–3 kHz 0,04 / 0,12, 3–6 kHz 0,10 / 0,24 dB (so groß wie der Gitterfehler von 6 mm).

**Kriterien:** Bänder 3–6, 6–12, 12–20 kHz, Grenzen wie oben (Mittel ≤ 0,2 dB, überall ≤ 0,5 dB, ungünstigster von drei Treibern).

| Prüfung (Hochtonlauf) | Hörner | nicht bestanden |
|---|---|---|
| Gitter: 1,8 gegen 1,35 mm | `standard`, `neu-oval` | **anhalten**, mit dem Nutzer entscheiden: feiner oder das Band nur bis dorthin, wo die Kriterien halten |
| Hals: eben gegen 10° | `standard`, `neu-oval` | weiterrechnen; oberhalb der betroffenen Frequenz hängt das Ergebnis vom Treiber ab – dem Nutzer sagen, in App-Hinweis und `CLAUDE.md` festhalten |
| Außenraum: 0,15 gegen 0,3 m | `ecke-lang`, `frei-radial` | **anhalten** |
| Laufzeit: 50 gegen 100 ms | `ecke-lang`, `frei-radial` | **anhalten** |

Dazu bei jedem Horn der Übergang Hochtonlauf gegen normalen Lauf bei 1–3 kHz (Ausgabe von `npm run etappen:auswerten`).

**Etappe 5 – Hochtonhörner** (2026-12-07, Hörner und Prüfung vom Nutzer bestätigt, vor dem ersten Lauf): Die 30 Hörner bis dahin
spiegeln den Anwendungsfall, für den die App entstand (27 mit 2″-Hals, Mitteltonhörner mit 30–70 cm Mund) – für Hochtonhörner sagt das
Band oberhalb von 6 kHz damit wenig. Deshalb neun Hochtonhörner `hoch-*` (`../faelle3d.js`; 1″, 1,4″ und ¾″ Hals, Radial, rund, oval,
rechteckig, elliptisch, Schallwand und frei stehend, Treibergehäuse 110 × 60 mm), festgelegt **bevor** einer gerechnet wurde, danach
nicht geändert (Blindtest). Sie laufen wie alle Hörner (normaler Lauf, Hochtonlauf) und gehen ins Band ein; zusätzlich getrennt
ausgewertet: wie gut trifft die App Hochtonhörner, die sie vorher nicht gesehen hat.

**Prüfung, vor dem Lauf festgelegt:** `hoch-dreiviertel` (19 mm Hals: mit 1,8 mm nur gut 5 Zellen im Radius) Gitter 1,8 gegen 1,35 mm
im Hochtonlauf, Bänder und Grenzen wie in Etappe 4. Nicht bestanden: anhalten, mit dem Nutzer entscheiden.

**Laufzeit kleiner Hörner (2026-12-07, vom Nutzer entschieden, vor dem Nachrechnen):** Erster Durchgang: alle Prüfungen bestanden
(¾″-Gitter 0,07 / 0,1 dB), aber `hoch-ellipse-frei` wich bei 21 Hz mit angenommenen wie berechneten Fronten 4,9 dB ab – ein Fehler der
Referenz: Bei kleinem Hals ist der Realteil am Hals unter 30 Hz nur 0,01–0,04 % des Imaginärteils (große Luftmasse im engen Hals), der Rest
des Nachklingens nach 200 ms verfälscht ihn (20 / 21 / 22,5 Hz: 4,6 / 1,6 / 5,2 statt ρω²/(4πc) = 4,4 / 4,9 / 5,6; `frei-radial` trifft
4,45 / 5,04 / 5,63). Die Laufzeit-Prüfung hatte nur Hörner mit 2″-Hals erfasst. Deshalb:

- **Brauchbarkeitsregel:** ein Lauf gilt nur, wenn Nachklingen ≤ 5·10⁻⁴ × kleinster Anteil Re/|Z| (bekannter Fehlerfall `ecke-lang` mit
  100 ms: 4·10⁻³; Läufe mit bestandener Laufzeit-Prüfung ≤ 2,3·10⁻⁴). Gewählt nach Sicht der Daten, an diesen Fällen geeicht.
- Danach zu lang nachklingend: `hoch-ellipse-frei`, `hoch-rund-frei`, `hoch-dreiviertel`, `frei-hochton`, `hoch-oval`, `hoch-rechteck`,
  `hoch-radial` – deren normaler Lauf mit **800 ms**; die beiden Prüfläufe der Ecke mit 16 m (1,5·10⁻³) mit doppelter Laufzeit.
- **Prüfung, vor dem Lauf festgelegt:** Laufzeit 800 gegen 1600 ms bei `hoch-ellipse-frei`, alle Bänder, Grenzen wie oben. Nicht bestanden:
  anhalten.
- **Ergebnis und Entscheidung (2026-12-07, vom Nutzer):** 800 gegen 1600 ms 20–100 Hz 0,02 / 0,1 dB, und der 800-ms-Lauf trifft
  ρω²/(4πc) auf 1 % – verletzt die Regel aber knapp (Nachklingen 2,7·10⁻⁷, Grenze 1,7·10⁻⁷), damit formal nicht bestanden. Die Regel
  bleibt; `hoch-ellipse-frei` rechnet mit **1600 ms** (hält sie ein, 1,2·10⁻⁷), die Prüfung läuft mit 1600 gegen 3200 ms, Grenzen wie oben.

## Stand: abgeschlossen (2026-12-07, Band 20 Hz – 20 kHz, 39 Hörner)

Alle 34 Läufe auf einer RTX 3090 mit `--gpu`, zusammen ≈ 11 min Rechenzeit; kein Lauf unbrauchbar (Nachklingen höchstens 2·10⁻⁶).

- **Etappe 1:** bestanden. Gitter 6 gegen 4,5 mm: Mittel ≤ 0,07, Größtwert ≤ 0,2 dB; ebene gegen gekrümmte Front: ≤ 0,04 / 0,1 dB –
  die Wellenfront des Treibers spielt bis 6 kHz keine Rolle.
- **Etappe 3, Plausibilität:** `standard` und `frei-hochton` (früher schon 6 mm) weichen ≤ 0,01 dB ab, die 8-mm-Fälle ≤ 0,03 dB. Bei den
  12-mm-Fällen meist im Rahmen; größer bei `blind-1zoll` (über 800 Hz 0,32 dB im Mittel) und unter 800 Hz bei `frei-oval`, `traktrix`,
  `frei-rund`, `ecke-lang` (0,13–0,24). Geklärt durch zusätzliche 4,5-mm-Läufe dieser fünf (nicht gespeichert): 6 gegen 4,5 mm besteht
  bei allen die Kriterien (unter 800 Hz ≤ 0,05 dB), also waren die alten 12-mm-Werte zu grob. Knappster Fall `blind-1zoll`, 3–6 kHz
  0,18 / 0,42 dB.
- **Band in der App bis 6 kHz**, „berechnet“ 3–6 kHz im Mittel 0,14–0,16 dB, 9 von 10 ≤ 0,3 dB, größte 1,0 dB (`CLAUDE.md`,
  „Unsicherheitsband“).

**Erweiterung ab 20 Hz (2026-12-07):** 45 Läufe (Laufzeiten ×2, Eckhörner zusätzlich mit Tieflauf), zusammen ≈ 56 min auf der GPU; kein
Lauf unbrauchbar. Gegenprobe nach den vorab festgelegten Kriterien, 20–100 Hz: Gitter ≤ 0,02 / 0,1 dB, Hals 0,00, Außenraum frei stehend
0,00, Laufzeit ≤ 0,01, Tieflauf der Ecke 8 gegen 16 m `ecke-lang` 0,06 / 0,4 und `neu-ecke-weit` (unabhängig) 0,03 / 0,1 dB – alles
bestanden; der erste Durchgang (Ecke mit 1 m) war nicht bestanden, siehe oben. Übergang Tieflauf → normaler Lauf bei 100–300 Hz
≤ 0,06 / 0,2 dB bei allen sechs Eckhörnern. Gegen die Referenzen bis dahin (100 ms) ab 100 Hz höchstens 0,17 dB. Nicht mehr im Plan:
`ecke-lang--6mm-aussen4m.json` (1 gegen 4 m, nicht bestanden; bleibt als Beleg in `ergebnisse/`). **Band in der App ab 20 Hz**,
„berechnet“ 20–100 Hz im Mittel 0,12 dB, 9 von 10 ≤ 0,3 dB, größte 0,5 dB; „angenommen“ 0,50–0,55 dB, größte 5,4 dB.

**Etappen 4 und 5, Band bis 20 kHz (2026-12-07):** 103 Läufe, alle brauchbar nach der Regel aus Etappe 5. Gegenprobe Hochton, alles
bestanden: Gitter 1,8 gegen 1,35 mm ≤ 0,08 / 0,2 dB (auch ¾″: 0,07 / 0,1), Hals eben gegen 10° ≤ 0,03 / 0,1 dB – die Wellenfront des
Treibers spielt auch bis 20 kHz keine Rolle (erwartet war das Gegenteil), Außenraum 0,15 gegen 0,3 m und Laufzeit 50 gegen 100 ms 0,00 dB.
Laufzeit kleiner Hörner: `hoch-ellipse-frei` 1600 gegen 3200 ms 0,02 / 0,1 dB; die Ecken-Prüfläufe mit 16 m (doppelte Laufzeit) 0,03 / 0,1.
Übergang normaler Lauf → Hochtonlauf (1–3 kHz) ≤ 0,05 dB bei den großen Hörnern, bis 0,09 / 0,3 bei den flachen Hochtonhörnern (6 mm ist
bei 45–60 mm Mundhöhe grob; ab 3 kHz gilt der Hochtonlauf). Unterwegs gefunden und behoben: der Vergleich ordnete Frequenzen nach der Stelle
statt nach dem Wert (traf nur den Übergangsvergleich, nicht die Prüfungen).

- **Blindtest, 9 Hochtonhörner** („berechnet“, ungünstigster Treiber): bis 12 kHz im Mittel 0,04–0,22 dB je Band, 12–20 kHz 0,42–0,46,
  9 von 10 ≤ 1,0, größte 1,5–1,8 dB (`unsicherheit.js --nur hoch-`).
- **Band in der App bis 20 kHz, 39 Hörner:** „berechnet“ bis 12 kHz im Mittel 0,10–0,18 dB, 12–20 kHz 0,35–0,37 (9 von 10 ≤ 0,8, größte
  2,4 dB, `traktrix` bei 15 kHz).

## Grenzen der Referenz

Schallharte, verlustfreie Wände; Kolben am Hals (kein Treiber-Innenleben, kein Phaseplug); Schalldruck aus der abgestrahlten
Leistung, nicht auf Achse. Kein Vergleich mit einer Messung. Unter 20 Hz nicht gerechnet; die Raumecke unter 100 Hz nur mit dem Tieflauf (8 m Außenraum). Mit Boden (`boden-*`) nicht Teil der Rechnung.

## Dateien

| Datei | Inhalt |
|---|---|
| `plan.js` | die Läufe: Hörner, Zellgrößen, Anregung, Dauer, Zeitschätzung |
| `rechnen.js` | `npm run etappen` |
| `../fdtd_gpu.py` | Zeitschleife auf der GPU (`--gpu`), dieselben Formeln wie `../fdtd.js` |
| `auswerten.js` | `npm run etappen:auswerten`; Kriterien (`LIMITS`) |
| `ergebnisse/<id>.json` | ein Lauf: Eingabe, Gitter, Dauer, Nachklingen, Commit, Frequenzen und Impedanz am Hals `[re, im]` |

Die Zeitschätzung stammt von einem i7-6500U (2 Kerne, 2015): `standard` mit 6 mm 27 Minuten. Neuere Rechner sind schneller. Ändert sich
die Geometrie oder das Wandmodell der App zwischen zwei Etappen (`src/geometry.js`, `src/wavefront/columns.js`), passen alte und neue
Läufe nicht mehr zusammen: dann die betroffenen Dateien löschen und neu rechnen.
