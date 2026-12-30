// Stufe "schnell" (vite.config.js): OpenCascade darf hier nicht starten, es kostet Minuten und Gigabyte. Tests, die es brauchen, gehören in OCC_TESTS.
import { vi } from "vitest";

vi.mock("replicad-opencascadejs", () => ({ default: () => { throw new Error("OpenCascade in der Stufe schnell: Testdatei in OCC_TESTS (vite.config.js) eintragen"); } }));
