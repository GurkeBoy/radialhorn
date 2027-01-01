// Projektdateien (project.js): Rundlauf, ungültige und fehlende Werte, ältere und neuere Versionen; jeder Entwurfswert ist vollständig eingetragen
import { describe, it, expect } from "vitest";
import {
  ADDED_LATER, DESIGN_DEFAULTS, PROJECT_FORMAT, PROJECT_VERSION, ProjectError, buildProject, checkDesignValue, parseProject, projectFileName, migrateSettings,
} from "./project.js";
import { PLACEHOLDER_DRIVER } from "./simulation.js";
import { BUILTIN_DRIVER_PRESETS } from "./driver-presets.js";
import { GEOMETRY_KEYS, createGeometryEngine } from "./geometry.js";
import { DESIGN_BOUNDS, DEPENDENT_BOUNDS, boundsOf } from "./bounds.js";

const sample = {
  ...DESIGN_DEFAULTS,
  throatDiam: 35.5, openingAngle: 120, L: 612.5, Lt: 80, curve: "hypex", hypexT: 0.8, showWandstaerke: true,
  flangeOn: true, flangeD: 210, edgeR: null, abstrahlung: "pi", driver: { ...PLACEHOLDER_DRIVER, Re: 6.4, massIs: "Mms" },
};
const DATE = new Date("2026-10-08T12:00:00Z");
const fileWith = design => JSON.stringify({ format: PROJECT_FORMAT, version: PROJECT_VERSION, design });

describe("Projektdateien", () => {
  it("Rundlauf: speichern und öffnen ergibt denselben Entwurf, ohne Meldungen", () => {
    const text = buildProject(sample, { appVersion: "0.1.0", date: DATE });
    const head = JSON.parse(text);
    expect(head).toMatchObject({ format: PROJECT_FORMAT, version: PROJECT_VERSION, app: "0.1.0", saved: "2026-10-08T12:00:00.000Z" });
    const { design, invalid, missing, newer } = parseProject(text);
    expect(design).toEqual(sample);
    expect([invalid, missing, newer]).toEqual([[], [], false]);
  });

  it("speichert nur den Entwurf, keine persönlichen Einstellungen", () => {
    const keys = Object.keys(JSON.parse(buildProject({ ...sample, sprache: "en", simPhase: true, exportLayers: {} })).design);
    expect(keys.sort()).toEqual(Object.keys(DESIGN_DEFAULTS).sort());
  });

  it("ungültige Werte → Standard, einzeln gemeldet (auch Felder des Treibers und feste Auswahlen)", () => {
    const { design, invalid } = parseProject(fileWith({
      ...sample, L: "lang", curve: "parabel", abstrahlung: "3pi", flangeD: "x", showRaumecke: 1,
      driver: { ...sample.driver, Bl: "stark", massIs: "Mxx" },
    }));
    expect(invalid.sort()).toEqual(["L", "abstrahlung", "curve", "driver.Bl", "driver.massIs", "flangeD", "showRaumecke"].sort());
    expect(design.L).toBe(DESIGN_DEFAULTS.L);
    expect(design.curve).toBe(DESIGN_DEFAULTS.curve);
    expect(design.flangeD).toBe(null);
    expect(design.driver.Bl).toBe(PLACEHOLDER_DRIVER.Bl);
    expect(design.driver.massIs).toBe(PLACEHOLDER_DRIVER.massIs);
    expect(design.driver.Re).toBe(6.4);   // gültige Felder bleiben
  });

  it("Werkstoff der Wandstärke-Empfehlung: nur bekannte Vorgaben, sonst Standard mit Meldung", () => {
    const { design, invalid } = parseProject(fileWith({ ...sample, wallMaterial: "unobtainium" }));
    expect(invalid).toEqual(["wallMaterial"]);
    expect(design.wallMaterial).toBe(DESIGN_DEFAULTS.wallMaterial);
    expect(parseProject(fileWith({ ...sample, wallMaterial: "custom", wallE: 4.2 })).design).toMatchObject({ wallMaterial: "custom", wallE: 4.2 });
  });

  it("Treiber ist kein Objekt → ganzer Treiber Standard, eine Meldung", () => {
    const { design, invalid } = parseProject(fileWith({ ...sample, driver: 5 }));
    expect(invalid).toEqual(["driver"]);
    expect(design.driver).toEqual(PLACEHOLDER_DRIVER);
  });

  it("fehlende Werte → Standard, gemeldet; unbekannte Werte werden ignoriert", () => {
    const partial = { openingAngle: 100, unbekannt: 1 };
    const { design, missing, invalid } = parseProject(fileWith(partial));
    expect(design.openingAngle).toBe(100);
    expect(design).not.toHaveProperty("unbekannt");
    expect(missing.length).toBe(Object.keys(DESIGN_DEFAULTS).length - 1 - ADDED_LATER.size);   // ohne die später dazugekommenen
    expect(invalid).toEqual([]);
  });

  it("Datei von vor dem runden Throat: still ergänzt (Übergang aus), keine Meldung", () => {
    const old = { ...sample };
    delete old.morphOn;
    delete old.morphLength;
    const { design, missing, invalid } = parseProject(fileWith(old));
    expect([missing, invalid]).toEqual([[], []]);
    expect(design.morphOn).toBe(false);
    expect(design.morphLength).toBeNull();
  });

  it("Datei von vor den Stützrippen und Verrundungen: still ergänzt (beides aus), keine Meldung", () => {
    const old = { ...sample };
    delete old.ribsOn;
    delete old.ribThickness;
    delete old.ribLength;
    delete old.roundOn;
    delete old.roundR;
    const { design, missing, invalid } = parseProject(fileWith(old));
    expect([missing, invalid]).toEqual([[], []]);
    expect(design.ribsOn).toBe(false);
    expect(design.ribThickness).toBe(DESIGN_DEFAULTS.ribThickness);
    expect(design.ribLength).toBe(DESIGN_DEFAULTS.ribLength);
    expect(design.roundOn).toBe(false);
    expect(design.roundR).toBe(DESIGN_DEFAULTS.roundR);
  });

  it("alle später dazugekommenen Werte fehlen in älteren Dateien still (Standard, keine Meldung)", () => {
    const old = { ...sample };
    for (const key of ADDED_LATER) {
      expect(Object.keys(DESIGN_DEFAULTS), key).toContain(key);
      delete old[key];
    }
    const { design, missing, invalid } = parseProject(fileWith(old));
    expect([missing, invalid]).toEqual([[], []]);
    for (const key of ADDED_LATER) expect(design[key], key).toEqual(DESIGN_DEFAULTS[key]);
  });

  it("null nur bei automatischen Werten (Kantenradius, Flansch-Ø, Lochkreis), sonst ungültig", () => {
    const { design, invalid } = parseProject(fileWith({ ...sample, flangeD: null, holeCircle: null, wandstaerke: null, driver: null }));
    expect(design.flangeD).toBe(null);
    expect(design.holeCircle).toBe(null);
    expect(design.wandstaerke).toBe(DESIGN_DEFAULTS.wandstaerke);   // ein Regler mit null bräche
    expect(design.driver).toEqual(PLACEHOLDER_DRIVER);
    expect(invalid.sort()).toEqual(["driver", "wandstaerke"]);
  });

  it("neuere Formatversion wird erkannt", () => {
    expect(parseProject(JSON.stringify({ format: PROJECT_FORMAT, version: PROJECT_VERSION + 1, design: sample })).newer).toBe(true);
  });

  it("kein JSON bzw. keine Projektdatei → Fehler mit Code", () => {
    const code = text => { try { parseProject(text); return null; } catch (e) { return e instanceof ProjectError ? e.code : "anderer Fehler"; } };
    expect(code("{ kaputt")).toBe("json");
    expect(code(JSON.stringify({ design: sample }))).toBe("format");
    expect(code(JSON.stringify({ format: PROJECT_FORMAT }))).toBe("format");
    expect(code("null")).toBe("format");
  });

  it("Dateiname aus Winkel und Länge", () => {
    expect(projectFileName({ openingAngle: 140, L: 575.2898834303028 })).toBe("radialhorn_140deg_L575.3.radialhorn.json");
  });
});

describe("Gesamtlänge ab dem Flansch (Formatversion 3)", () => {
  const file = (version, design) => JSON.stringify({ format: PROJECT_FORMAT, version, design });
  const dh = DESIGN_DEFAULTS.dh;

  it("Version 1 ohne Raumecke: L um dw/2 (ab Treiberrückseite) und um dh (ab Flansch) kürzer, dasselbe Horn; mit Raumecke unverändert", () => {
    expect(parseProject(file(1, { ...DESIGN_DEFAULTS, showRaumecke: false, L: 600, dw: 182 })).design.L).toBe(600 - 91 - dh);
    expect(parseProject(file(1, { ...DESIGN_DEFAULTS, showRaumecke: true, L: 600 })).design.L).toBe(600);
    const noVersion = JSON.stringify({ format: PROJECT_FORMAT, design: { ...DESIGN_DEFAULTS, showRaumecke: false, L: 600, dw: 120 } });
    expect(parseProject(noVersion).design.L).toBe(600 - 60 - dh);
  });

  it("Version 2 ohne Raumecke: L um die Treibertiefe dh kürzer; mit Raumecke und beim runden Horn unverändert", () => {
    expect(parseProject(file(2, { ...DESIGN_DEFAULTS, showRaumecke: false, L: 509 })).design.L).toBe(509 - dh);
    expect(parseProject(file(2, { ...DESIGN_DEFAULTS, showRaumecke: true, L: 600 })).design.L).toBe(600);
    expect(parseProject(file(2, { ...DESIGN_DEFAULTS, showRaumecke: false, hornShape: "round", L: 300 })).design.L).toBe(300);
  });

  it("Version 3 bleibt, wie sie ist; neue Dateien sind Version 3", () => {
    const text = buildProject({ ...DESIGN_DEFAULTS, showRaumecke: false, L: 509 });
    expect(JSON.parse(text).version).toBe(3);
    expect(parseProject(text).design.L).toBe(509);
  });

  it("gespeicherte Einstellungen: einmalig umgerechnet", () => {
    const data = new Map();
    const st = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: k => data.delete(k),
      key: i => [...data.keys()][i] ?? null, get length() { return data.size; } };
    st.setItem("radialhorn.v1.L", "600");
    st.setItem("radialhorn.v1.showRaumecke", "false");
    migrateSettings(st);                                          // ohne Kennung (Stand 1): dw/2 und dh
    expect(st.getItem("radialhorn.v1.L")).toBe(String(600 - 91 - dh));
    migrateSettings(st);                                          // kein zweites Mal
    expect(st.getItem("radialhorn.v1.L")).toBe(String(600 - 91 - dh));
    const v2 = new Map([["radialhorn.v1.L", "509"], ["radialhorn.v1.showRaumecke", "false"], ["radialhorn.v1.schema", "2"]]);
    migrateSettings({ ...st, getItem: k => v2.get(k) ?? null, setItem: (k, v) => v2.set(k, String(v)) });   // Stand 2: nur dh
    expect(v2.get("radialhorn.v1.L")).toBe(String(509 - dh));
    expect(v2.get("radialhorn.v1.schema")).toBe("3");
    const fresh = new Map();
    const st2 = { ...st, getItem: k => fresh.get(k) ?? null, setItem: (k, v) => fresh.set(k, String(v)) };
    migrateSettings(st2);                                         // neue Installation: nur die Kennung
    expect([...fresh.keys()]).toEqual(["radialhorn.v1.schema"]);
  });
});

describe("Entwurfswerte", () => {
  // Entwurfswerte, die nicht zur Geometrie gehören (Bedienung bzw. Simulation)
  const NOT_GEOMETRY = ["abstrahlung", "areaMethod", "driver", "mouthMount", "roundAngle", "roundL", "roundLt", "simTemp", "stepFuse", "throatCustom", "wallE", "wallLimit", "wallMaterial", "wallRho"];

  it("Geometriewerte sind Entwurfswerte; die übrigen Entwurfswerte sind bewusst keine Geometrie", () => {
    const keys = Object.keys(DESIGN_DEFAULTS);
    for (const key of GEOMETRY_KEYS) expect(keys, key).toContain(key);
    // Wer einen neuen Entwurfswert einführt, entscheidet hier: Geometrie (GEOMETRY_KEYS in geometry.js) oder nicht
    expect(keys.filter(k => !GEOMETRY_KEYS.includes(k)).sort()).toEqual(NOT_GEOMETRY);
  });

  // Werte der ersten Fassung des Dateiformats. Die Liste ist abgeschlossen: jeder neue Wert kommt in ADDED_LATER, sonst meldet die App ihn bei älteren Dateien als fehlend
  const FIRST_VERSION = ["throatDiam", "throatCustom", "openingAngle", "L", "Lt", "dw", "dh", "hMouth", "curve", "hypexT", "showRaumecke", "showWandstaerke", "wandstaerke",
    "filletOn", "filletR", "clothoidOn", "clothoidLength", "edgeOn", "edgeR", "flangeOn", "flangeD", "flangeT", "holeCount", "holeCircle", "holeD", "holeAngle", "abstrahlung", "simTemp", "driver"];

  it("jeder später dazugekommene Entwurfswert steht in ADDED_LATER", () => {
    expect(Object.keys(DESIGN_DEFAULTS).filter(k => !ADDED_LATER.has(k)).sort()).toEqual([...FIRST_VERSION].sort());
  });

  it("jeder Entwurfswert aus Text ist eine feste Auswahl (CHOICES)", () => {
    const text = Object.keys(DESIGN_DEFAULTS).filter(k => typeof DESIGN_DEFAULTS[k] === "string");
    expect(text.filter(k => checkDesignValue(k, "gibt es nicht").invalid.length === 0)).toEqual([]);
  });

  it("gespeicherte Einstellungen werden wie Projektdateien geprüft: feste Auswahl, null, Treiberfelder", () => {
    expect(checkDesignValue("vaneStartMode", "width")).toEqual({ value: "z", invalid: ["vaneStartMode"] });
    expect(checkDesignValue("L", null)).toEqual({ value: DESIGN_DEFAULTS.L, invalid: ["L"] });
    expect(checkDesignValue("flangeD", null)).toEqual({ value: null, invalid: [] });
    expect(checkDesignValue("L", 640)).toEqual({ value: 640, invalid: [] });
    const driver = checkDesignValue("driver", { ...PLACEHOLDER_DRIVER, Re: "x", massIs: "kg" });
    expect(driver.value).toEqual(PLACEHOLDER_DRIVER);
    expect(driver.invalid.sort()).toEqual(["driver.Re", "driver.massIs"]);
  });
});

describe("Zahlenbereiche (bounds.js)", () => {
  it("jeder Zahlen- und Nullable-Schlüssel ist eingetragen (fest oder entwurfsabhängig) und alle Standards liegen darin", () => {
    const fixed = new Set(Object.keys(DESIGN_BOUNDS)), dep = new Set(Object.keys(DEPENDENT_BOUNDS));
    for (const k of fixed) expect(dep.has(k), `doppelt: ${k}`).toBe(false);
    const numKeys = Object.entries(DESIGN_DEFAULTS)
      .filter(([, v]) => typeof v === "number" || v === null).map(([k]) => k);
    const driverNumKeys = Object.entries(PLACEHOLDER_DRIVER)
      .filter(([, v]) => typeof v === "number").map(([k]) => `driver.${k}`);
    for (const k of [...numKeys, ...driverNumKeys]) {
      expect(fixed.has(k) || dep.has(k), `nicht eingetragen: ${k}`).toBe(true);
      const b = boundsOf(k);
      if (b !== null) expect(b[0]).toBeLessThanOrEqual(b[1]);
    }
    for (const [k, v] of Object.entries(DESIGN_DEFAULTS)) {
      expect(checkDesignValue(k, v), `Standard ungültig: ${k}`).toEqual({ value: v, invalid: [] });
    }
  });

  it("Werte außerhalb des Bereichs (z. B. openingAngle > 160°) → Standard, als invalid gemeldet", () => {
    const { design, invalid } = parseProject(fileWith({
      ...sample,
      openingAngle: 200, roundAngle: 170, ovalL: 5000, wandstaerke: -5, simTemp: 99,
      driver: { ...sample.driver, Re: 0, Bl: 100 },
    }));
    expect(invalid.sort()).toEqual(["driver.Bl", "driver.Re", "openingAngle", "ovalL", "roundAngle", "simTemp", "wandstaerke"]);
    expect(design.openingAngle).toBe(DESIGN_DEFAULTS.openingAngle);
    expect(design.roundAngle).toBe(DESIGN_DEFAULTS.roundAngle);
    expect(design.ovalL).toBe(DESIGN_DEFAULTS.ovalL);
    expect(design.wandstaerke).toBe(DESIGN_DEFAULTS.wandstaerke);
    expect(design.simTemp).toBe(DESIGN_DEFAULTS.simTemp);
    expect(design.driver.Re).toBe(PLACEHOLDER_DRIVER.Re);
    expect(design.driver.Bl).toBe(PLACEHOLDER_DRIVER.Bl);
  });

  it("Randwerte genau auf min/max sind gültig", () => {
    const { invalid } = parseProject(fileWith({
      ...sample,
      openingAngle: 60, roundAngle: 10, ovalL: 1200, simTemp: -10, wandstaerke: 100,
    }));
    expect(invalid).toEqual([]);
    expect(parseProject(fileWith({ ...sample, openingAngle: 160, roundAngle: 160, simTemp: 40 })).invalid).toEqual([]);
  });

  it("toggleRaumecke: ungeklemmtes L (1381 und −121 mm) überlebt Speichern und Laden und behält dasselbe zApex", () => {
    for (const [L, showRaumecke] of [[1381, true], [-121, false]]) {
      const saved = buildProject({ ...DESIGN_DEFAULTS, dw: 182, dh: 90, L, showRaumecke });
      const { design, invalid, missing } = parseProject(saved);
      expect([invalid, missing]).toEqual([[], []]);
      expect(design.L).toBe(L);
    }
    const eng = createGeometryEngine();
    for (const openingAngle of [60, 80, 100, 140]) {
      const off = eng({ ...DESIGN_DEFAULTS, openingAngle, dw: 182, dh: 90, L: 1200, showRaumecke: false }).values.s;
      const on = eng({ ...DESIGN_DEFAULTS, openingAngle, dw: 182, dh: 90, L: 1381, showRaumecke: true }).values.s;
      expect(on.zApex, `openingAngle=${openingAngle}`).toBeCloseTo(off.zApex, 6);
    }
    for (const L of [1e4, 1e6]) for (const showRaumecke of [false, true]) {
      expect(eng({ ...DESIGN_DEFAULTS, L, showRaumecke }).values.s, `L=${L}, raumecke=${showRaumecke}`).not.toBeNull();
    }
  });

  it("von der App selbst geschriebene Werte (Wandstärke-Empfehlung, BossShort, Treiber-Vorgaben, Lamellen-Modus) überleben das Laden", () => {
    const appWritten = {
      ...sample,
      wandstaerke: 0.5,         // applyWallAdvice: ROUND_TO = 0.5 mm
      wallRibCrossBossH: 135,   // BossShort: bossHeightFor > 100 mm
      wallRibFlankBossH: 135,
      vaneEnd: 2400,            // changeVaneEndMode (channelEnd bei großem Horn)
      wallRibNodes: [{ rib: "L1", s: 50, spokes: [{ angle: 90, length: 60 }], mirror: true, boss: true, bossD: 12, bossH: 135, boreD: 5.6, boreDepth: 8 }],
    };
    const r = parseProject(buildProject(appWritten));
    expect([r.invalid, r.missing]).toEqual([[], []]);
    expect(r.design).toEqual(appWritten);
    for (const preset of BUILTIN_DRIVER_PRESETS) {
      const p = parseProject(buildProject({ ...sample, driver: preset.driver }));
      expect(p.invalid, preset.name).toEqual([]);
    }
  });

  it("ältere Projektdatei (v1) mit L > L_MAX vor Umrechnung lädt gültig ohne Meldung", () => {
    const v1 = JSON.stringify({ format: PROJECT_FORMAT, version: 1, design: { ...DESIGN_DEFAULTS, showRaumecke: false, L: 1300, dw: 182, dh: 90 } });
    const { design, invalid, missing } = parseProject(v1);
    expect([invalid, missing]).toEqual([[], []]);
    expect(design.L).toBe(1300 - 91 - 90);
  });

  it("Listeneinträge (wallRibNodes, wallRibMantleLong) außerhalb des Bereichs werden als invalid gemeldet", () => {
    const nodes = checkDesignValue("wallRibNodes", [{ rib: "L1", s: 50, spokes: [{ angle: 400, length: 60 }], mirror: true, boss: true, bossD: 500, bossH: 15, boreD: 5, boreDepth: 8 }]);
    expect(nodes.invalid).toEqual(["wallRibNodes"]);
    expect(nodes.value[0].bossD).toBe(12);
    expect(nodes.value[0].spokes[0].angle).toBe(90);

    const mantle = checkDesignValue("wallRibMantleLong", [{ angle: 360, from: -10, to: 300, mirror: "both" }]);
    expect(mantle.invalid).toEqual(["wallRibMantleLong"]);
    expect(mantle.value[0].angle).toBe(90);
    expect(mantle.value[0].from).toBe(0);
  });
});
