// Web Worker: Körper im STEP vereinen (step-fuse.js) oder den STEP aus den Formeln bauen (brep/export.js). OpenCascade (ca. 23 MB Wasm) wird erst hier geladen, nur beim Export.
// Das Wasm wird einmal übersetzt; step-fuse.js startet für jeden Abschnitt eine frische Instanz davon (eigener Speicher –
// der Speicher einer Instanz wächst beim Vereinen vieler Rippen, bis WebAssembly abbricht).
import initOC from "replicad-opencascadejs";
import wasmUrl from "replicad-opencascadejs/wasm?url";
import { fuseStepBodies } from "./step-fuse.js";
import { brepStep, brepStl } from "../brep/export.js";

let compiled = null;
const wasmModule = () => (compiled ??= fetch(wasmUrl).then(r => r.arrayBuffer()).then(bytes => WebAssembly.compile(bytes)));
const openOC = async () => {
  const module = await wasmModule();
  return initOC({
    locateFile: () => wasmUrl,
    instantiateWasm(imports, receive) {
      WebAssembly.instantiate(module, imports).then(instance => receive(instance, module));
      return {};
    },
  });
};

// job "fuse": Körper im STEP vereinen; job "brep": STEP aus den Formeln bauen; job "stl": STL-Dreiecke aus den Formeln (src/brep/export.js)
self.onmessage = async ({ data: { job = "fuse", step, design, fileName } }) => {
  try {
    self.postMessage({ progress: { phase: "load", done: 0, total: 0 } });
    await wasmModule();
    const progress = p => self.postMessage({ progress: p });
    if (job === "stl") {
      const result = await brepStl(openOC, design, progress);
      self.postMessage({ result }, [result.triangles.buffer]);
      return;
    }
    self.postMessage({ result: job === "brep" ? await brepStep(openOC, design, fileName, progress) : await fuseStepBodies(openOC, step, fileName, progress) });
  } catch (error) {
    self.postMessage({ error: String(error?.message ?? error) });
  }
};
