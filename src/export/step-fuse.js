/**
 * Stützrippen und Horn im STEP zu einem Körper vereinen (boolesche Vereinigung mit OpenCascade).
 *
 * hornStep schreibt das Horn und jede Rippe als eigenen geschlossenen Körper; die Rippen stecken ein Stück in Platte
 * und Wand. Hier werden die Körper eingelesen, zum größten (dem Horn) vereinigt, gleiche Flächen zusammengefasst und
 * wieder als STEP geschrieben. Der CAD-Kern ist OpenCascade als WebAssembly (replicad-opencascadejs, LGPL-2.1); das
 * Laden übernimmt der Aufrufer (Worker im Browser, direkt in Node), damit dieses Modul keinen Wasm-Import braucht.
 */

// Rippen je OpenCascade-Instanz. Rippe für Rippe ist am robustesten (jede Rippe allein ließ sich immer vereinen; viele
// Regelflächen-Rippen auf einmal ergaben je nach Toleranz 0, 1 oder 4 Körper), aber der Speicher von OpenCascade in
// WebAssembly wächst dabei trotz Freigabe weiter und lief nach ≈ 60 Rippen über. Deshalb nach je CHUNK Rippen eine frische
// Instanz, das Zwischenergebnis wird verlustfrei im Binärformat (BinTools) übergeben. Entwurf mit 86 Körpern: 358 s.
const CHUNK = 20;

/** Rauminhalt [mm³] einer Form (mit Genauigkeitsvorgabe: ohne rechnet OpenCascade große Spline-Flächen ungenau). */
function volumeOf(oc, shape) {
  const props = new oc.GProp_GProps();
  oc.BRepGProp.VolumeProperties(shape, props, 1e-7, false, false);
  const v = props.Mass();
  props.delete();
  return v;
}

/** Alle Teilformen eines Typs (z. B. Körper) einer Form. */
function partsOf(oc, shape, type) {
  const parts = [];
  const explorer = new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum[type], oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
  for (; explorer.More(); explorer.Next()) parts.push(explorer.Current());
  explorer.delete();
  return parts;
}

// Toleranz der Vereinigung [mm]: Kehlen setzen fast tangential auf, ihre Füße liegen nur Zehntel unter der Fläche – exakt
// geschnitten entstanden dort je nach Lage ungültige Körper oder abgetrennte Stücke
const FUZZY = 1e-3;

// Weitere Toleranzen, wenn die Vereinigung mit FUZZY mehr als einen Körper ergibt (Ergebnis hängt bei deckungsgleichen
// Flächen von Toleranz und Reihenfolge ab)
const RETRY_FUZZY = [0, 1e-2];

/** Zwei Formen vereinen (mit Toleranz fuzzy); null, wenn OpenCascade scheitert. */
function fuseTwo(oc, shape, tool, fuzzy = FUZZY) {
  const args = new oc.NCollection_List_TopoDS_Shape(), tools = new oc.NCollection_List_TopoDS_Shape();
  args.Append(shape);
  tools.Append(tool);
  const op = new oc.BRepAlgoAPI_Fuse();
  try {
    op.SetArguments(args);
    op.SetTools(tools);
    if (fuzzy > 0) op.SetFuzzyValue(fuzzy);
    op.Build(new oc.Message_ProgressRange());
    return op.IsDone() && !op.HasErrors() ? op.Shape() : null;
  } finally {
    op.delete();
    args.delete();
    tools.delete();
  }
}

/** Form → Binärdaten (BinTools, verlustfrei) und zurück, zur Übergabe zwischen OpenCascade-Instanzen. */
/**
 * Rippe an die Form anfügen: das Ergebnis muss genau ein Körper sein (eine Rippe, die das Horn berührt, kann keinen
 * zweiten erzeugen – sonst ist die Vereinigung zerfallen). Erst mit FUZZY, dann mit RETRY_FUZZY; null, wenn keine passt.
 */
function fuseChecked(oc, shape, tool) {
  for (const fuzzy of [FUZZY, ...RETRY_FUZZY]) {
    const next = fuseTwo(oc, shape, tool, fuzzy);
    if (next && partsOf(oc, next, "TopAbs_SOLID").length === 1) return next;
    next?.delete();
  }
  return null;
}

function saveShape(oc, shape) {
  oc.BinTools.Write(shape, "/shape.bin", new oc.Message_ProgressRange());
  const bytes = oc.FS.readFile("/shape.bin");
  oc.FS.unlink("/shape.bin");
  return bytes;
}

function loadShape(oc, bytes) {
  oc.FS.writeFile("/shape.bin", bytes);
  const shape = new oc.TopoDS_Shape();
  const ok = oc.BinTools.Read(shape, "/shape.bin", new oc.Message_ProgressRange());
  oc.FS.unlink("/shape.bin");
  if (!ok) throw new Error("Zwischenstand nicht lesbar");
  return shape;
}

/**
 * Vereint alle Körper eines STEP-Texts zum größten (dem Horn): Rippe für Rippe, je CHUNK Rippen in einer frischen
 * OpenCascade-Instanz.
 *
 * @param openOC    async () => initialisiertes OpenCascade, bei jedem Aufruf eine frische Instanz (im Worker: dasselbe
 *                  übersetzte Wasm neu gestartet; in Tests darf es dieselbe sein)
 * @param stepText  STEP-Datei als Text (hornStep)
 * @param fileName  Dateiname für den STEP-Kopf (OpenCascade schreibt sonst den Namen der internen Datei)
 * @param onProgress  optional ({ phase: "read" | "fuse" | "unify" | "write", done, total }) – total = Zahl der zu vereinenden Körper
 * @param options.chunk  Rippen je Instanz (Standard CHUNK)
 * @returns {Promise<{ step: string, bodies: number, volume: number }>}
 *   bodies: Zahl der Körper vorher (< 2: nichts zu vereinen, step ist dann stepText); volume: Rauminhalt nachher [mm³]
 * @throws wenn die Vereinigung fehlschlägt oder nicht genau einen Körper ergibt
 */
export async function fuseStepBodies(openOC, stepText, fileName = "horn.step", onProgress = () => {}, { chunk = CHUNK } = {}) {
  onProgress({ phase: "read", done: 0, total: 0 });
  let oc = await openOC();
  const bodies = [], volumes = [];
  oc.FS.writeFile("/in.step", stepText);
  const reader = new oc.STEPControl_Reader();
  try {
    if (reader.ReadFile("/in.step") !== oc.IFSelect_ReturnStatus.IFSelect_RetDone) throw new Error("STEP-Datei nicht lesbar");
    reader.TransferRoots(new oc.Message_ProgressRange());
    for (const s of partsOf(oc, reader.OneShape(), "TopAbs_SOLID")) {
      volumes.push(volumeOf(oc, s));
      bodies.push(saveShape(oc, s));
    }
  } finally {
    reader.delete();
    try { oc.FS.unlink("/in.step"); } catch { /* nicht angelegt */ }
  }
  if (bodies.length < 2) return { step: stepText, bodies: bodies.length, volume: volumes[0] ?? 0 };

  const base = volumes.indexOf(Math.max(...volumes));
  // Warteschlange [Nummer im STEP (1 = erster Körper), Daten]; eine Rippe, die nicht passt, kommt einmal ans Ende – nach den
  // übrigen Rippen kann sie sich anders verhalten (die Vereinigung hängt von der Reihenfolge ab)
  const queue = bodies.map((bytes, i) => ({ number: i + 1, bytes, deferred: false })).filter((_, i) => i !== base);
  const total = queue.length;
  let fused = bodies[base], done = 0;
  onProgress({ phase: "fuse", done, total });
  while (queue.length > 0) {
    oc = await openOC();
    let shape = loadShape(oc, fused);
    for (let n = 0; n < chunk && queue.length > 0; n++) {
      const item = queue.shift(), tool = loadShape(oc, item.bytes);
      const next = fuseChecked(oc, shape, tool);
      tool.delete();
      if (!next) {
        if (item.deferred) throw new Error(`Vereinigung mit Körper ${item.number} der STEP-Datei ergibt mehr als einen Körper`);
        queue.push({ ...item, deferred: true });
        continue;
      }
      shape.delete();
      shape = next;
      onProgress({ phase: "fuse", done: ++done, total });
    }
    fused = saveShape(oc, shape);
    shape.delete();
  }

  oc = await openOC();
  onProgress({ phase: "unify", done, total });
  const unify = new oc.ShapeUpgrade_UnifySameDomain(loadShape(oc, fused), true, true, true);
  unify.Build();
  const result = unify.Shape();
  unify.delete();
  const out = partsOf(oc, result, "TopAbs_SOLID");
  if (out.length !== 1) throw new Error(`Vereinigung ergibt ${out.length} Körper statt einem`);
  const volume = volumeOf(oc, result);
  // die Rippen stecken zum Teil im Horn: das Ergebnis ist größer als das Horn, aber kleiner als die Summe
  if (!(volume > volumes[base] * (1 - 1e-6) && volume < volumes.reduce((x, y) => x + y, 0))) {
    throw new Error(`Vereinigung ergibt ein unplausibles Volumen (${Math.round(volume)} mm³)`);
  }

  onProgress({ phase: "write", done, total });
  try {
    const writer = new oc.STEPControl_Writer();
    const status = writer.Transfer(result, oc.STEPControl_StepModelType.STEPControl_AsIs, true, new oc.Message_ProgressRange());
    if (status !== oc.IFSelect_ReturnStatus.IFSelect_RetDone || writer.Write("/out.step") !== oc.IFSelect_ReturnStatus.IFSelect_RetDone) {
      throw new Error("STEP nicht schreibbar");
    }
    const text = new TextDecoder().decode(oc.FS.readFile("/out.step"));
    // Kopf: Dateiname wie beim ungeteilten Export (erste Zeichenkette in FILE_NAME)
    const step = text.replace(/FILE_NAME\('[^']*'/, `FILE_NAME('${fileName.replace(/'/g, "''")}'`);
    return { step, bodies: bodies.length, volume };
  } finally {
    try { oc.FS.unlink("/out.step"); } catch { /* nicht angelegt */ }
  }
}
