// Typische Richtwerte für gängige Kompressionstreiber-Klassen (Thiele-Small-Parameter in
// Anzeige-Einheiten wie PLACEHOLDER_DRIVER in simulation.js). Für exakte Simulationen eigene
// Mess- oder Datenblattwerte eintragen und als eigenes Preset speichern.

export const BUILTIN_DRIVER_PRESETS = [
  {
    id: "cd1_175",
    labelKey: "sim.preset.cd1",
    throat: 25.4,
    driver: { Re: 5.3, Le: 0.11, Bl: 10.5, mass: 1.5, massIs: "Mmd", Cms: 28, Rms: 1.1, Sd: 15.5, Vtc: 0.8, Atc: 15.5, Vrc: 0 },
  },
  {
    id: "cd14_3",
    labelKey: "sim.preset.cd14",
    throat: 35.5,
    driver: { Re: 5.8, Le: 0.14, Bl: 16.5, mass: 2.8, massIs: "Mmd", Cms: 26, Rms: 1.4, Sd: 44, Vtc: 2.2, Atc: 44, Vrc: 0 },
  },
  {
    id: "cd2_3",
    labelKey: "sim.preset.cd2",
    throat: 50.8,
    driver: { Re: 5.8, Le: 0.12, Bl: 18.0, mass: 3.2, massIs: "Mmd", Cms: 24, Rms: 1.6, Sd: 45, Vtc: 2.8, Atc: 45, Vrc: 0 },
  },
  {
    id: "cd2_4",
    labelKey: "sim.preset.cd2large",
    throat: 50.8,
    driver: { Re: 5.4, Le: 0.15, Bl: 22.0, mass: 4.5, massIs: "Mmd", Cms: 22, Rms: 1.8, Sd: 78, Vtc: 4.5, Atc: 78, Vrc: 0 },
  },
];

/** Prüft, ob zwei Treiber-Objekte in allen TSP-Feldern übereinstimmen. */
export function sameDriver(a, b) {
  if (!a || !b) return false;
  return Object.keys(a).every(k => a[k] === b[k]);
}
