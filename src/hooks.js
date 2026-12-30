// React-Hooks: Größe, Zoom, gedrosselte Werte, Rechnen im Web Worker, gespeicherte Einstellungen, Rückgängig.
import { useState, useEffect, useRef } from "react";
import { readSetting, writeSetting } from "./settings.js";
import * as H from "./history.js";
import { createGeometryEngine, adoptGeometry } from "./geometry.js";
import { createLatestWorker } from "./latest-worker.js";

/** Größe eines DOM-Elements, laufend per ResizeObserver gemessen. */
export function useSize(ref) {
  const [size, setSize] = useState({ w: 540, h: 480 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect;
      setSize({ w: Math.round(width), h: Math.round(height) });
    });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

const ZOOM_MIN = 0.25, ZOOM_MAX = 20;
const VIEW_RESET = { k: 1, tx: 0, ty: 0 };

/**
 * Zoom (Mausrad, um den Cursor) und Verschieben (Klick + Ziehen) einer Ansicht.
 * Liefert die Bildschirm-Transformation p' = t + k·p, die auf die Basis-Abbildung
 * (Standard-Zoom, zentriert) angewendet wird, plus Reset und Pointer-Handler.
 *
 * @param minZoom    kleinste Zoomstufe; Diagramme nutzen 1 und springen bei 100 % in
 *                   die Ausgangslage zurück
 * @param unitsPerPx Umrechnung Bildschirm-px → eigene Koordinaten (per viewBox skaliertes SVG)
 */
export function useZoomPan(ref, { minZoom = ZOOM_MIN, unitsPerPx = () => 1 } = {}) {
  const [view, setView] = useState(VIEW_RESET);
  const drag = useRef(null);

  // Wheel-Listener nativ und nicht passiv, damit preventDefault das Seiten-Scrollen
  // verhindert (React registriert onWheel passiv). Ohne Dependency-Array, weil das
  // Element hinter ref zwischen Renders wechseln kann.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = e => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const u = unitsPerPx();
      const mx = (e.clientX - r.left) * u, my = (e.clientY - r.top) * u;
      const factor = Math.exp(-e.deltaY * 0.0015);
      setView(v => {
        const k = Math.min(ZOOM_MAX, Math.max(minZoom, v.k * factor));
        if (minZoom >= 1 && k <= 1) return VIEW_RESET;
        const f = k / v.k;
        return { k, tx: mx - (mx - v.tx) * f, ty: my - (my - v.ty) * f };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const onPointerDown = e => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerMove = e => {
    if (!drag.current) return;
    const u = unitsPerPx();
    const dx = (e.clientX - drag.current.x) * u, dy = (e.clientY - drag.current.y) * u;
    drag.current = { x: e.clientX, y: e.clientY };
    setView(v => ({ ...v, tx: v.tx + dx, ty: v.ty + dy }));
  };
  const onPointerUp = () => { drag.current = null; };

  return {
    view,
    reset: () => setView(VIEW_RESET),
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  };
}

/**
 * Wert, der einem schnell wechselnden Wert gedrosselt folgt: Ändert er sich, zieht der Rückgabewert
 * nach einer kurzen Pause (gap) auf den dann neuesten Stand nach; die nächste Runde beginnt erst
 * nach dem Neuzeichnen. So aktualisieren aufwendige Ansichten beim Ziehen eines Reglers laufend,
 * so schnell sie rechnen können, und zwischen den Runden bleibt Zeit für die Eingabe selbst.
 * gap kurz: Geometrie, 3D-Netz und Simulation rechnen in Workern, die selbst nur den neuesten
 * Auftrag übernehmen – 30 ms begrenzten das 3D-Modell beim Ziehen auf ≈ 24 statt ≈ 36 Bilder/s.
 */
export function useThrottledValue(value, gap = 8) {
  const [shown, setShown] = useState(value);
  const latest = useRef(value);
  useEffect(() => { latest.current = value; });
  useEffect(() => {
    if (shown === value) return;
    const timer = setTimeout(() => setShown(latest.current), gap);
    return () => clearTimeout(timer);
  }, [shown, value === shown, gap]);   // eslint-disable-line react-hooks/exhaustive-deps -- Takt hängt nur am Abschluss der Runde
  return shown;
}

/**
 * Eingabe laufend im Web Worker rechnen, immer nur die neueste (latest-worker.js). Der Worker lebt so lange wie die Komponente.
 * @param create    () ⇒ new Worker(new URL(…, import.meta.url)) – so an der Aufrufstelle, sonst bündelt Vite den Worker nicht
 * @param message   Eingabe ⇒ Nachricht an den Worker
 * @param onResult  Antwort des Workers (ohne Fehler) ⇒ void; wanted = die zuletzt gesendete Eingabe (null: keine mehr gewollt)
 * @param skip      Eingabe ⇒ true, wenn nichts zu senden ist
 * @param onError   (Meldung, Eingabe) ⇒ void, zusätzlich zur Ausgabe in der Konsole
 * @returns Meldung, wenn die letzte Rechnung gescheitert ist, sonst null. Das Ergebnis davor gehört dann zu einer älteren Eingabe
 */
function useLatestWorker(create, input, message, onResult, label, { skip = inp => !inp, onError = () => {} } = {}) {
  const ref = useRef(null), wanted = useRef(null);
  const [error, setError] = useState(null);
  const handle = useRef({ onResult, onError });
  useEffect(() => { handle.current = { onResult, onError }; });
  useEffect(() => {
    const latest = createLatestWorker({
      create, message,
      onResult: data => { setError(null); handle.current.onResult(data, wanted.current); },
      onError: (msg, job) => { console.error(label + ":", msg); setError(msg); handle.current.onError(msg, job); },
    });
    ref.current = latest;
    return () => { latest.close(); ref.current = null; };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- ein Worker je Komponente
  useEffect(() => {
    wanted.current = input;
    if (skip(input)) ref.current?.skip();
    else ref.current?.request(input);
  }, [input]);   // eslint-disable-line react-hooks/exhaustive-deps -- nur bei neuen Eingaben senden
  return error;
}

/**
 * Abgeleitete Geometrie zu den Reglerwerten params, gerechnet im Web Worker (geometry.worker.js).
 * Der erste Stand wird direkt gerechnet (kein leerer Start). Liefert das zuletzt fertige Ergebnis
 * { params, values, versions } – params sind die Werte, zu denen es gehört; unveränderte Teile
 * behalten ihr Objekt (adoptGeometry). Dazu error: Meldung, wenn die Rechnung zu neueren Werten gescheitert ist (der Stand bleibt der letzte fertige).
 */
export function useGeometry(params) {
  const [state, setState] = useState(() => createGeometryEngine()(params));
  const first = useRef(state.params);
  const error = useLatestWorker(() => new Worker(new URL("./geometry.worker.js", import.meta.url), { type: "module" }), params, prm => ({ params: prm }),
    data => setState(prev => adoptGeometry(prev, data)), "Geometrie",
    { skip: prm => prm === first.current });   // erster Stand ist schon gerechnet
  return { ...state, error };
}

/** Ergebnis oder Fehler, nie beides: nach einem Fehler gehört das alte Ergebnis zu einer älteren Eingabe. */
const settledResult = (output, error) => ({ output: error ? null : output, error });

/**
 * Frequenzgang zu input (createSimulationEngine), gerechnet im Web Worker (simulation.worker.js) –
 * beim Ziehen folgt die Kurve laufend. Liefert { output, error }: output = das zuletzt
 * fertige Ergebnis, null ohne Eingabe, bis das erste da ist und nach einem Fehler; error = dessen Meldung, sonst null.
 */
export function useSimulation(input) {
  const [output, setOutput] = useState(null);
  const error = useLatestWorker(() => new Worker(new URL("./simulation.worker.js", import.meta.url), { type: "module" }), input, inp => ({ input: inp }),
    (data, wanted) => setOutput(wanted ? data.output : null), "Simulation");   // ausgeschaltet, während noch gerechnet wurde: verwerfen
  return input ? settledResult(output, error) : settledResult(null, null);
}

/**
 * Berechnete Wellenfronten (wavefront/engine.js) zu input = { key, geometry, corners } oder null, im Web Worker. Gerechnet wird erst,
 * wenn die Eingabe settle ms ruht (eine Rechnung dauert Sekunden). Liefert nur das Ergebnis zu genau dieser Eingabe, sonst null;
 * scheitert sie, { key, error }.
 */
export function useWavefront(input, settle = 300) {
  const [settled, setSettled] = useState(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(input), input ? settle : 0);
    return () => clearTimeout(timer);
  }, [input, settle]);
  const [output, setOutput] = useState(null);
  useLatestWorker(() => new Worker(new URL("./wavefront/wavefront.worker.js", import.meta.url), { type: "module" }), settled, inp => ({ input: inp }),
    data => setOutput(data.output), "Wellenfronten", { onError: (msg, inp) => setOutput({ key: inp.key, error: msg }) });
  return input && output?.key === input.key ? output : null;
}

/** Volumen zu input (computeVolumes), gerechnet im Web Worker (volume.worker.js): { output, error } wie bei useSimulation. */
export function useVolumes(input) {
  const [output, setOutput] = useState(null);
  const error = useLatestWorker(() => new Worker(new URL("./volume.worker.js", import.meta.url), { type: "module" }), input, inp => ({ input: inp }),
    data => setOutput(data.output), "Volumen");
  return settledResult(output, error);
}

/** useState, dessen Wert gespeichert wird und beim nächsten Start wieder da ist (settings.js). */
export function usePersistentState(key, initial) {
  const [value, setValue] = useState(() => readSetting(key, initial));
  useEffect(() => writeSetting(key, value), [key, value]);
  return [value, setValue];
}

/**
 * Ein Satz gespeicherter Werte (jeder unter eigenem Schlüssel, wie usePersistentState) als ein Objekt.
 * @param defaults  Schlüssel → Standardwert
 * @param check     (Schlüssel, gelesener Wert) ⇒ geprüfter Wert
 * @returns {[values, set, assign]}  set[Schlüssel](Wert | alt ⇒ neu); assign(Teilobjekt) setzt mehrere auf einmal
 */
export function usePersistentRecord(defaults, check = (_, v) => v) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(Object.entries(defaults).map(([k, d]) => [k, check(k, readSetting(k, d))])));
  const written = useRef({});
  useEffect(() => {
    for (const [k, v] of Object.entries(values)) if (written.current[k] !== v) writeSetting(k, v);
    written.current = values;
  }, [values]);
  const [setters] = useState(() => {
    const set = Object.fromEntries(Object.keys(defaults).map(k => [k, v => setValues(prev => {
      const next = typeof v === "function" ? v(prev[k]) : v;
      return Object.is(next, prev[k]) ? prev : { ...prev, [k]: next };
    })]));
    return [set, patch => setValues(prev => ({ ...prev, ...patch }))];
  });
  return [values, ...setters];
}

/** Tastenfokus in einem Textfeld? Dort gehören Strg+Z/Y dem Feld selbst. */
const isTextEntry = el =>
  el?.isContentEditable || el?.tagName === "TEXTAREA" ||
  (el?.tagName === "INPUT" && !["range", "checkbox", "radio", "button", "file"].includes(el.type));

/**
 * Rückgängig/Wiederherstellen für einen Satz von Werten (history.js). Eine Änderung wird erst
 * festgehalten, wenn die Werte settle ms ruhig sind – ein Zug am Regler oder eine getippte Zahl
 * ist ein Schritt, nicht hundert. apply(werte) setzt einen früheren Stand. Tastenkürzel:
 * Strg+Z, Strg+Y und Strg+Umschalt+Z (Mac: ⌘), nicht in Textfeldern.
 */
export function useUndo(values, apply, settle = 500) {
  const current = JSON.stringify(values);
  const [history, setHistory] = useState(() => H.createHistory(current));
  useEffect(() => {
    if (current === history.present) return;
    const timer = setTimeout(() => setHistory(h => H.record(h, current)), settle);
    return () => clearTimeout(timer);
  }, [current, history.present, settle]);

  const step = fn => {
    const { history: next, target } = fn(history, current);
    if (target === null) return;
    setHistory(next);
    apply(JSON.parse(target));
  };
  const actions = { undo: () => step(H.undo), redo: () => step(H.redo) };
  const latest = useRef(actions);
  useEffect(() => { latest.current = actions; });
  useEffect(() => {
    const onKey = e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || isTextEntry(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) latest.current.undo();
      else if (key === "y" || (key === "z" && e.shiftKey)) latest.current.redo();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return { ...actions, canUndo: H.canUndo(history, current), canRedo: H.canRedo(history, current) };
}
