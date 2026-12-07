// Die Hörner der 3D-Vergleiche (vergleich3d.js, unsicherheit.js), je Eintrag die Abweichung vom Standardentwurf.
export const CASES = {
  standard: {},                                              // 140°, L 500, Lt 60, Mundhöhe 200
  schmal: { openingAngle: 70, L: 500, Lt: 80 },
  traktrix: { Lt: 250 },
  hoch: { openingAngle: 100, L: 350, Lt: 40, hMouth: 350 },
  // Blindtest: erst nach der Wahl des Verfahrens festgelegt und vor dem ersten Lauf nicht gerechnet
  "blind-kurz": { openingAngle: 120, L: 300, Lt: 50, hMouth: 150 },
  "blind-gross": { openingAngle: 90, L: 800, Lt: 120, hMouth: 300 },
  "blind-flach": { openingAngle: 160, L: 500, Lt: 100, hMouth: 120 },
  "blind-1zoll": { throatDiam: 25.4, openingAngle: 100, L: 450, Lt: 80, hMouth: 250, curve: "linear" },
  // übrige Bauformen
  oval: { hornShape: "oval" },
  rechteck: { hornShape: "box" },
  ellipse: { crossShape: "ellipse" },
  "ellipse-schmal": { crossShape: "ellipse", openingAngle: 70, L: 500, Lt: 80 },
  "ellipse-flach": { crossShape: "ellipse", openingAngle: 160, L: 500, Lt: 100, hMouth: 120 },
  throat: { morphOn: true, Lt: 120 },
  ecken: { mouthRoundOn: true, mouthRoundR: 40, morphOn: true },
  // Raumecke (vor dem ersten Lauf festgelegt): Spalt zur Wand, Mundkante an der Wand, enger Winkel
  ecke: { showRaumecke: true },
  "ecke-lang": { showRaumecke: true, L: 1200 },
  "ecke-120": { showRaumecke: true, openingAngle: 120, L: 400, hMouth: 280 },
  // Blindtest Mundabschluss mit Raumwinkel: nach der Wahl der Formel festgelegt, vor dem ersten Lauf nicht gerechnet
  "neu-radial": { throatDiam: 35.5, openingAngle: 110, L: 650, Lt: 90, hMouth: 160 },
  "neu-rund": { hornShape: "round", roundAngle: 90, openingAngle: 90, L: 250, Lt: 50 },
  "neu-oval": { hornShape: "oval", ovalL: 450, ovalHMouth: 500, ovalVMouth: 120 },
  "neu-ecke-weit": { showRaumecke: true, openingAngle: 160, L: 600, Lt: 80, hMouth: 150 },
  "neu-ecke-schmal": { showRaumecke: true, openingAngle: 100, L: 900, Lt: 150, hMouth: 250 },
  "neu-ecke-ellipse": { showRaumecke: true, crossShape: "ellipse", L: 450 },
  // Frei stehend: Kriterien und Hörner vor dem ersten Lauf festgelegt (unter 800 Hz je Horn näher als die App mit 4π, in keinem Band
  // mehr als 0,1 dB schlechter, Mittel je Band höchstens 0,6 dB)
  "frei-radial": { mount: "free" },
  "frei-rund": { mount: "free", hornShape: "round", openingAngle: 90, L: 250, Lt: 50 },
  "frei-hochton": { mount: "free", hornShape: "round", throatDiam: 25.4, openingAngle: 70, L: 150, Lt: 30 },
  "frei-oval": { mount: "free", hornShape: "oval" },
  "frei-flansch": { mount: "free", hornShape: "box", showWandstaerke: true, wandstaerke: 12, mouthFlangeOn: true },
  "frei-ellipse": { mount: "free", crossShape: "ellipse", L: 450 },
  // Etappe 5, Hochtonhörner (etappen/README.md): vor dem ersten Lauf festgelegt (2026-12-07, vom Nutzer bestätigt), danach nicht geändert.
  // Maße für einen 1″-Kompressionstreiber ab etwa 1–2 kHz, Treibergehäuse 110 × 60 mm
  "hoch-radial": { dw: 110, dh: 60, throatDiam: 25.4, openingAngle: 90, L: 150, Lt: 25, hMouth: 60 },
  "hoch-radial-weit": { dw: 110, dh: 60, throatDiam: 25.4, openingAngle: 120, L: 120, Lt: 20, hMouth: 45, curve: "hypex" },
  "hoch-1komma4": { dw: 110, dh: 60, throatDiam: 35.5, openingAngle: 100, L: 250, Lt: 40, hMouth: 90, curve: "linear" },
  "hoch-rund": { dw: 110, dh: 60, hornShape: "round", throatDiam: 25.4, roundAngle: 90, openingAngle: 90, L: 120, Lt: 25 },
  "hoch-rund-frei": { dw: 110, dh: 60, mount: "free", hornShape: "round", throatDiam: 25.4, roundAngle: 60, openingAngle: 60, L: 200, Lt: 40 },
  "hoch-oval": { dw: 110, dh: 60, hornShape: "oval", throatDiam: 25.4, ovalL: 150, ovalHMouth: 180, ovalVMouth: 70 },
  "hoch-rechteck": { dw: 110, dh: 60, hornShape: "box", throatDiam: 25.4, ovalL: 160, ovalHMouth: 150, ovalVMouth: 60 },
  "hoch-ellipse-frei": { dw: 110, dh: 60, mount: "free", crossShape: "ellipse", throatDiam: 25.4, openingAngle: 100, L: 180, Lt: 30, hMouth: 70 },
  "hoch-dreiviertel": { dw: 110, dh: 60, hornShape: "round", throatDiam: 19, roundAngle: 80, openingAngle: 80, L: 100, Lt: 20 },
  // Boden (floor: Höhe der Hornachse darüber, mm). Kriterien, Verfahren und Hörner vor dem ersten Lauf festgelegt. Kriterien wie
  // frei stehend, gegen die App mit halbiertem Raumwinkel: unter 800 Hz je Horn näher, in keinem Band mehr als 0,1 dB schlechter,
  // Mittel je Band höchstens 0,6 dB. boden-*: damit wird zwischen den beiden Verfahren gewählt; test-boden-*: erst danach gerechnet.
  // Gewählt nach den vier boden-Fällen und vor den Testläufen: das Spiegelbild (ohne Boden gerechnet). Es erfüllt die Kriterien in
  // dreien; bei boden-nah verfehlt es sie knapp (0,65 dB bei 100–200 Hz, 800–2000 Hz 0,11 dB schlechter als die App).
  "boden-nah": { floor: 120 },
  "boden-fern": { floor: 900 },
  "boden-frei": { mount: "free", floor: 300 },
  "boden-ecke": { showRaumecke: true, floor: 300 },
  "test-boden-rund": { mount: "free", hornShape: "round", openingAngle: 90, L: 220, Lt: 40, floor: 250 },
  "test-boden-oval": { hornShape: "oval", ovalL: 400, ovalHMouth: 450, ovalVMouth: 180, floor: 130 },
  "test-boden-rechteck": { mount: "free", hornShape: "box", floor: 1100 },
  "test-boden-ecke": { showRaumecke: true, openingAngle: 120, L: 700, Lt: 90, hMouth: 220, floor: 140 },
  "test-boden-ellipse": { crossShape: "ellipse", openingAngle: 110, L: 550, floor: 500 },
};
