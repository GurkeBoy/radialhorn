/**
 * Web Worker, der immer nur den neuesten Auftrag rechnet (ohne React, benutzt von useLatestWorker und dem 3D-Netz): Es läuft höchstens einer;
 * Aufträge, die währenddessen kommen, ersetzen einander, nur der neueste wird danach gerechnet. Der Worker bleibt zwischen den Aufträgen
 * erhalten (Zwischenspeicher). Jeder gesendete Auftrag endet mit genau einem Ergebnis oder einem Fehler, danach geht es weiter:
 * - Antwort mit error: die Rechnung ist gescheitert, der Worker lebt.
 * - Ereignis error oder messageerror: der Worker startet nicht oder etwas wurde nicht abgefangen. Ob er noch antwortet, ist offen – er wird
 *   beendet, der nächste Auftrag bekommt einen neuen. Von selbst wird nichts wiederholt.
 * @param create    () ⇒ Worker
 * @param message   Auftrag ⇒ Nachricht an den Worker
 * @param onResult  (Antwort, Auftrag) ⇒ void
 * @param onError   (Meldung, Auftrag) ⇒ void
 */
export function createLatestWorker({ create, message, onResult, onError }) {
  let worker = null, running = null, pending = null, closed = false;   // running, pending: { job } oder null
  const drop = () => { worker?.terminate(); worker = null; };
  const finish = report => {
    const { job } = running, next = pending;
    running = pending = null;
    if (next) send(next.job);
    report(job);
  };
  const start = () => {
    const w = create();
    // Antworten eines schon beendeten Workers zählen nicht mehr
    w.onmessage = ({ data }) => { if (w === worker && running) finish(job => data.error ? onError(data.error, job) : onResult(data, job)); };
    const failed = event => {
      if (w !== worker) return;
      drop();
      if (running) finish(job => onError(event.message || "Worker nicht startbar", job));
    };
    w.onerror = failed;
    w.onmessageerror = failed;
    return w;
  };
  const send = job => { running = { job }; worker ??= start(); worker.postMessage(message(job)); };
  return {
    /** Auftrag rechnen, sobald der laufende fertig ist; ein noch wartender entfällt. */
    request(job) { if (closed) return; if (running) pending = { job }; else send(job); },
    /** Den wartenden Auftrag verwerfen; der laufende rechnet zu Ende. */
    skip() { pending = null; },
    close() { closed = true; running = pending = null; drop(); },
  };
}
