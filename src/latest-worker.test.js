/** Nur der neueste Auftrag, und jeder Auftrag endet (latest-worker.js), mit einem nachgebauten Worker. */
import { describe, it, expect } from "vitest";
import { createLatestWorker } from "./latest-worker.js";

const setup = () => {
  const workers = [], log = [];
  const w = createLatestWorker({
    create: () => { const x = { got: [], ended: false, postMessage: m => x.got.push(m), terminate: () => { x.ended = true; } }; workers.push(x); return x; },
    message: job => ({ input: job }),
    onResult: (data, job) => log.push(["ok", data.output, job]),
    onError: (msg, job) => log.push(["fehler", msg, job]),
  });
  return { w, workers, log };
};

describe("createLatestWorker", () => {
  it("rechnet nacheinander und nur den neuesten wartenden Auftrag", () => {
    const { w, workers, log } = setup();
    for (const job of [1, 2, 3]) w.request(job);
    expect(workers[0].got).toEqual([{ input: 1 }]);
    workers[0].onmessage({ data: { output: "eins" } });
    expect(workers[0].got).toEqual([{ input: 1 }, { input: 3 }]);
    workers[0].onmessage({ data: { output: "drei" } });
    expect(log).toEqual([["ok", "eins", 1], ["ok", "drei", 3]]);
    expect(workers).toHaveLength(1);
  });

  it("nach einem gemeldeten Fehler rechnet derselbe Worker weiter", () => {
    const { w, workers, log } = setup();
    w.request(1); w.request(2);
    workers[0].onmessage({ data: { error: "Rechnung" } });
    workers[0].onmessage({ data: { output: "zwei" } });
    expect(log).toEqual([["fehler", "Rechnung", 1], ["ok", "zwei", 2]]);
    expect(workers).toHaveLength(1);
  });

  for (const event of ["onerror", "onmessageerror"]) it(`${event}: Fehler gemeldet, wartender Auftrag im neuen Worker`, () => {
    const { w, workers, log } = setup();
    w.request(1); w.request(2);
    workers[0][event]({ message: "abgestürzt" });
    expect(log).toEqual([["fehler", "abgestürzt", 1]]);
    expect(workers[0].ended).toBe(true);
    expect(workers[1].got).toEqual([{ input: 2 }]);
    workers[0].onmessage({ data: { output: "zu spät" } });
    workers[1].onmessage({ data: { output: "zwei" } });
    expect(log.slice(1)).toEqual([["ok", "zwei", 2]]);
  });

  it("startet der Worker nie, endet jeder Auftrag mit einem Fehler, ohne Schleife", () => {
    const { w, workers, log } = setup();
    w.request(1);
    workers[0].onerror({});
    expect(workers).toHaveLength(1);
    w.request(2);
    workers[1].onerror({});
    expect(log.map(x => [x[0], x[2]])).toEqual([["fehler", 1], ["fehler", 2]]);
    expect(workers).toHaveLength(2);
  });

  it("skip verwirft nur den wartenden, close beendet alles", () => {
    const { w, workers, log } = setup();
    w.request(1); w.request(2); w.skip();
    workers[0].onmessage({ data: { output: "eins" } });
    expect(workers[0].got).toHaveLength(1);
    w.request(3); w.close();
    workers[0].onmessage({ data: { output: "drei" } });
    w.request(4);
    expect(log).toEqual([["ok", "eins", 1]]);
    expect(workers[0].ended).toBe(true);
    expect(workers).toHaveLength(1);
  });
});
