// OpenCascade im Web Worker (step-fuse.worker.js): Körper im STEP vereinen oder den STEP aus den Formeln bauen. Der Worker wird nur für
// einen Export gestartet.

function runWorker(message, onProgress) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./step-fuse.worker.js", import.meta.url), { type: "module" });
    const done = fn => value => { worker.terminate(); fn(value); };
    worker.onmessage = ({ data }) => {
      if (data.progress) return onProgress(data.progress);
      if (data.error) done(reject)(new Error(data.error));
      else done(resolve)(data.result);
    };
    worker.onerror = event => done(reject)(new Error(event.message || "Worker nicht startbar"));
    worker.postMessage(message);
  });
}

/**
 * @param step      STEP-Text (hornStep)
 * @param fileName  Dateiname für den STEP-Kopf
 * @param onProgress  optional ({ phase: "load" | "read" | "fuse" | "unify" | "write", done, total })
 * @returns {Promise<{ step: string, bodies: number, volume: number }>}
 */
export const fuseStepInWorker = (step, fileName, onProgress = () => {}) => runWorker({ job: "fuse", step, fileName }, onProgress);

/**
 * @param design    brepInput(exportDesign(…)) (brep/export.js)
 * @param fileName  Dateiname für den STEP-Kopf
 * @param onProgress  optional ({ phase: "load" | "brep" | "check", done, total })
 * @returns {Promise<{ step: string, volume: number, faces: object }>}
 */
export const brepStepInWorker = (design, fileName, onProgress = () => {}) => runWorker({ job: "brep", design, fileName }, onProgress);
