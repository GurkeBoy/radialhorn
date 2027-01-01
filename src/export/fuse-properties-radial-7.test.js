/** Eigenschaftstest Vereinen (Stufe "occ"): zufälliger Rippen-Entwurf #7, radial, rund zehn Minuten; Regeln in fuse-properties-helfer.js. */
import { describe } from "vitest";
import { checkDesigns } from "./fuse-properties-helfer.js";

describe("Vereinen zufälliger Rippen-Entwürfe mit OpenCascade", () => checkDesigns([7], 3600000));
