// Web Worker: berechnete Wellenfronten abseits des Haupt-Threads (useWavefront in hooks.js); dauert 1 bis 10 Sekunden.
import { createWavefrontEngine } from "./engine.js";

const run = createWavefrontEngine();

self.onmessage = ({ data: { input } }) => {
  try {
    self.postMessage({ output: run(input) });
  } catch (error) {
    self.postMessage({ error: String(error?.message ?? error) });
  }
};
