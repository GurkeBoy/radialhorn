/**
 * Meldung nach dem Speichern oder Exportieren (Toast), ohne React.
 * @param r  Ergebnis des Exports (downloadFile, dazu source aus body-source.js, warning, defects, html)
 * @param opts  { t, invalidHoles, conflict }: Zahl der Flanschbohrungen im Konflikt; conflict "3d" | "dxf" | "pdf": diese Ausgabe betrifft das,
 *              null: nicht
 * @returns { kind: "ok" | "info" | "warn", text }
 */
export function saveNotice(r, { t, invalidHoles = 0, conflict = null }) {
  if (r.status === "cancelled") return { kind: "info", text: t("save.cancelled") };
  const parts = [r.status === "opened" ? t("save.printOpened") : t(r.status === "downloaded" ? "save.downloaded" : r.html ? "save.savedHtml" : "save.saved", { name: r.name })];
  let warn = false;
  const add = (text, bad) => { parts.push(text); warn ||= bad; };
  const src = r.source;
  if (src?.kind === "formulas") add(t("export.brepUsed"), false);
  if (src?.kind === "uncovered") add(t("export.brepUncovered", { why: src.why.map(k => t("export.brepWhy." + k)).join(", ") }), false);
  if (src?.kind === "failed") add(t("export.brepFailed", { msg: src.msg }), true);
  if (r.warning) add(t("export.fuseFailed", { msg: r.warning }), true);
  if (r.defects) add(t("export.meshDefects", { list: r.defects.map(x => [
    x.open && t("export.meshOpen", { n: x.open }), x.flipped && t("export.meshFlipped", { n: x.flipped }), x.inverted && t("export.meshInverted"),
  ].filter(Boolean).join(", ")).join("; ") }), true);
  if (conflict && invalidHoles > 0) {
    const where = { "3d": t("export.conflict3d"), dxf: t("export.conflictDxf") }[conflict];
    add([conflictText(t, invalidHoles), where].filter(Boolean).join(", "), true);
  }
  return { kind: warn ? "warn" : "ok", text: parts.join(" · ") };
}

export const conflictText = (t, n) => n === 1 ? t("export.conflictOne") : t("export.conflictMany", { n });
