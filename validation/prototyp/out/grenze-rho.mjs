// Krümmungsradius der Wand in der Draufsicht am Ende der Traktrix; kleine Radien bei Wand 26
import { DESIGN_DEFAULTS } from "../../../src/project.js";
import { createGeometryEngine } from "../../../src/geometry.js";
import { makeProfile, flareStart } from "../../../src/horn-math.js";
import { traktrixForm } from "../../../src/brep/formen.js";
import { kehleRounding } from "../../../src/edge-limit.js";
const q = { ...DESIGN_DEFAULTS, showRaumecke: false, showWandstaerke: true, edgeOn: true, wandstaerke: 26 };
const g = createGeometryEngine()(q).values, s = g.s, tf = traktrixForm(s);
for (const u of [0, 0.5, 0.9, 0.99, 1]) { const D = tf.D(u), D2 = tf.D2(u), l = Math.hypot(...D), n = [D[1] / l, -D[0] / l], k = (D2[0] * n[0] + D2[1] * n[1]) / (l * l);
  console.log("Traktrix u", u, "Krümmungsradius", (1 / k).toFixed(3), "mm, z", tf.P(u)[1].toFixed(2)); }
console.log("Aufweitungsbeginn Seitenriss z", flareStart(s).toFixed(2), "Fokus z", s.zFocus.toFixed(2));
const rt = q.throatDiam / 2, prof = makeProfile(s, rt, q.hMouth, q.curve, q.hypexT, null);
for (const r of [0.5, 1, 1.5, 2, 21, 22]) { const k = kehleRounding(s, rt, prof, 26, r); console.log("Wand 26 r", r, "→", JSON.stringify({ R: k.R, fill: k.fill, reason: k.reason })); }
