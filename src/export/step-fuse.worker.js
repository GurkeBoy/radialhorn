// Web Worker: Körper im STEP vereinen (step-fuse.js). OpenCascade (ca. 23 MB Wasm) wird erst hier geladen, nur beim Export.
// Das Wasm wird einmal übersetzt; step-fuse.js startet für jeden Abschnitt eine frische Instanz davon (eigener Speicher –
// der Speicher einer Instanz wächst beim Vereinen vieler Rippen, bis WebAssembly abbricht).
import initOC from "replicad-opencascadejs";
import wasmUrl from "replicad-opencascadejs/wasm?url";
import { fuseStepBodies } from "./step-fuse.js";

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

self.onmessage = async ({ data: { step, fileName } }) => {
  try {
    self.postMessage({ progress: { phase: "load", done: 0, total: 0 } });
    await wasmModule();
    self.postMessage({ result: await fuseStepBodies(openOC, step, fileName, progress => self.postMessage({ progress })) });
  } catch (error) {
    self.postMessage({ error: String(error?.message ?? error) });
  }
};
