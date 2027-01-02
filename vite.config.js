import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { configDefaults } from "vitest/config";

const host = process.env.TAURI_DEV_HOST;

// Tests, die OpenCascade (Wasm) zum Vereinen der Körper starten
export const OCC_TESTS = ["src/export/step-fuse.test.js", "src/export/fuse-properties*.test.js", "src/brep/rund.test.js", "src/brep/quer-*.test.js", "src/brep/radial.test.js", "src/brep/radial-draufsicht.test.js", "src/brep/kanten.test.js", "src/brep/kanten-uebergang.test.js", "src/brep/kanten-nicht-vorwaerts-occ.test.js", "src/brep/kanten-ohne-flach-occ.test.js", "src/brep/eingang-grenze-occ.test.js", "src/brep/vereinen.test.js", "src/brep/oberseiten.test.js", "src/brep/flansch.test.js", "src/brep/flansch-rechteck.test.js", "src/brep/flansch-rechteck-mund.test.js", "src/brep/lamellen.test.js", "src/brep/lamellen-varianten.test.js", "src/brep/stuetzrippen.test.js", "src/brep/stuetzrippen-rund-oval.test.js", "src/brep/stuetzrippen-rechteck.test.js", "src/brep/wandrippen-*.test.js", "src/brep/stl.test.js", "src/brep/morph.test.js", "src/brep/morph-schale*.test.js", "src/brep/schale-genaeht*.test.js", "src/brep/mundecken-*.test.js"];

// https://vite.dev/config/
export default defineConfig({
  test: {
    environment: "node",
    // Die 3D-Netz-Tests (Schale, Klothoide, Morph) sind rechenintensiv
    testTimeout: 60000,
    // Zwei Stufen: "schnell" (npm test, vor jedem Commit) und "occ" (npm run test:occ: Vereinen mit
    // OpenCascade, Minuten je Test – bei Änderungen an Export, Rippen oder Körpern). Beide: npm run test:alle.
    projects: [
      // validation/prototyp: Wegwerfskripte, dort können Kopien älterer Stände samt Tests liegen
      { extends: true, test: { name: "schnell", exclude: [...configDefaults.exclude, "validation/prototyp/**", ...OCC_TESTS], setupFiles: ["src/test-ohne-occ.js"] } },
      // occ: mit RH_FORTSCHRITT=<Datei> schreibt jede Etappe von Bau und Prüfung eine Zeile (brep/fortschritt-setup.js)
      { extends: true, test: { name: "occ", include: OCC_TESTS, setupFiles: ["src/brep/fortschritt-setup.js"] } },
    ],
  },
  plugins: [react()],
  // OpenCascade (Wasm, nur für das Vereinen der Rippen im STEP-Export): nicht vorbündeln, sonst lädt Vite die Seite beim ersten Export neu
  optimizeDeps: { exclude: ["replicad-opencascadejs"] },
  // Desktop-App: das Bundle wird lokal geladen, three.js macht es bewusst > 500 kB
  build: { chunkSizeWarningLimit: 1000 },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
});
