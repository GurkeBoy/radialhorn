// Meldung nach dem Speichern (save-notice.js) und Herkunft des Körpers (body-source.js): jede Art genau einmal, Warnung nur, wenn etwas zu prüfen ist
import { describe, expect, it } from "vitest";
import { fromFormulas } from "./body-source.js";
import { saveNotice } from "./save-notice.js";
import { translate } from "../i18n.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { DESIGN_DEFAULTS } from "../project.js";

const t = (key, vars) => translate("de", key, vars), notice = (r, opts = {}) => saveNotice({ status: "saved", name: "a.step", ...r }, { t, ...opts });

describe("saveNotice", () => {
  it("abgebrochen: nur das, auch bei Bohrungen im Konflikt", () =>
    expect(notice({ status: "cancelled" }, { invalidHoles: 2, conflict: "3d" })).toEqual({ kind: "info", text: t("save.cancelled") }));

  it.each([
    ["Formeln", { kind: "formulas" }, "ok", "aus den Formeln gebaut"],
    ["nicht abgedeckt", { kind: "uncovered", why: ["edges", "morph"] }, "ok", "gerundete Kanten, Rund → eckig"],
    ["gescheitert", { kind: "failed", msg: "Naht offen" }, "warn", "Naht offen"],
  ])("Herkunft %s", (_, source, kind, text) => {
    const n = notice({ source });
    expect(n.kind).toBe(kind);
    expect(n.text).toContain(text);
  });

  it("Bauform nur als Netz: kein Zusatz", () => expect(notice({ source: { kind: "mesh" } })).toEqual({ kind: "ok", text: t("save.saved", { name: "a.step" }) }));

  it("alle Warnungen bleiben nebeneinander stehen", () => {
    const n = notice({ source: { kind: "failed", msg: "M1" }, warning: "M2", defects: [{ open: 3, flipped: 0 }] }, { invalidHoles: 1, conflict: "3d" });
    expect(n.kind).toBe("warn");
    for (const part of ["M1", "M2", "3 offene Kanten", t("export.conflictOne"), t("export.conflict3d")]) expect(n.text).toContain(part);
  });

  it("Bohrungen im Konflikt nur, wo die Ausgabe sie betrifft", () => {
    expect(notice({}, { invalidHoles: 2 }).kind).toBe("ok");
    expect(notice({}, { invalidHoles: 2, conflict: "dxf" })).toMatchObject({ kind: "warn", text: expect.stringContaining(t("export.conflictDxf")) });
    expect(notice({}, { invalidHoles: 0, conflict: "dxf" }).kind).toBe("ok");
  });
});

describe("fromFormulas", () => {
  const designOf = p => { const d = { ...DESIGN_DEFAULTS, ...p }; return exportDesign(d, createGeometryEngine()(d).values); };
  const never = () => { throw new Error("darf nicht laufen"); };

  it("abgedeckt: Ergebnis von run", async () => expect(await fromFormulas(designOf({}), async () => "Körper")).toEqual({ source: { kind: "formulas" }, data: "Körper" }));
  it("run scheitert: Meldung, keine Daten", async () =>
    expect(await fromFormulas(designOf({}), async () => { throw new Error("Naht offen"); })).toEqual({ source: { kind: "failed", msg: "Naht offen" } }));
  it("Bauform nur als Netz: run läuft nicht", async () => expect(await fromFormulas(designOf({ crossShape: "ellipse" }), never)).toEqual({ source: { kind: "mesh" } }));
  it("Entwurf nicht abgedeckt: Gründe, run läuft nicht", async () =>
    expect(await fromFormulas(designOf({ morphOn: true, filletClothoidOn: true, filletClothoidLength: 80 }), never)).toEqual({ source: { kind: "uncovered", why: expect.arrayContaining(["morph"]) } }));
});
