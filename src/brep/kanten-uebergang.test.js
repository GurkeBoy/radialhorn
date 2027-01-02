/**
 * Gerundete Längskanten mit Übergangsbogen, beide Anordnungen am Mund, Throat quer über eine Abschnittsgrenze:
 *   - S1a (Klothoide), S1b (Kreisbogen), S1c (Suchgrenze Throat z = 0), jeweils showRaumecke true und false
 *   - Jeder Fall läuft vollständig durch brepStep (Bau + interne Formelprüfung + STEP-Rücklesetest)
 *   - Unabhängige Rollkugel-Strahlprüfung am zurückgelesenen STEP-Körper (ohne edgePlan: direkt aus entrancePoints + envelope)
 *   - Gegenproben 1 (falscher Radius r + 0,05 mm) und 3 (Faltung glatt <= 0)
 */
import { describe, it, expect } from "vitest";
import initOC from "replicad-opencascadejs";
import { DESIGN_DEFAULTS } from "../project.js";
import { createGeometryEngine, exportDesign } from "../geometry.js";
import { entrancePoints } from "../horn-math.js";
import { innerSide } from "../edge-limit.js";
import { createKit } from "./kern.js";
import { createSurfaces } from "./flaeche.js";
import { brepUncovered, brepInput, brepStep } from "./export.js";
import { EPS_FORM } from "./formen.js";
import { sideProfile } from "./radial.js";
import { edgePlan, kehleOf } from "./kanten.js";
import { envelope, densLine } from "./pruefung.js";

const engine = createGeometryEngine();
const BASE = {
  ...DESIGN_DEFAULTS,
  hornShape: "radial", crossShape: "rect",
  showWandstaerke: true, wandstaerke: 15, edgeOn: true, edgeR: 8,
  openingAngle: 120, L: 450, Lt: 60, hMouth: 180,
};
const design = p => { const q = { ...BASE, ...p }; return brepInput(exportDesign(q, engine(q).values)); };

const slerp = (A, B, v) => {
  const w = Math.acos(Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])), sw = Math.sin(w);
  return sw < 1e-12 ? A : [0, 1, 2].map(i => (Math.sin((1 - v) * w) * A[i] + Math.sin(v * w) * B[i]) / sw);
};

/**
 * Unabhängige Rollkugel-Prüfung am zurückgelesenen STEP-Körper (verwendet NICHT edgePlan):
 *   - Innenwand aus entrancePoints + densLine (echte Wand ab z = 0)
 *   - Kugelmittelpunkt-Höhe hC(w) auf dem flachen Deckel = h0 + t − r, auf der steigenden Flanke = envelope(sideProfile, t − r)(w)
 *   - Schießt Strahlen von C + (rCheck + out)·N nach C; erwartet Treffer bei Abstand out.
 */
function independentBallCheck(kit, d, body, rCheck = d.edgeR) {
  const { s, wall: t, edgeR: r } = d, zF = s.zFocus, del = t - r, out = 5, hcap = d.hMouth / 2 + t;
  const prof = sideProfile(d), side = innerSide(s, prof, d.fillet);
  const kx = kehleOf(d);
  const wFlat = kx ? kx.wq : side.flatEnd;
  const wKehleEnd = kx ? zF + kx.m1 : side.flatEnd;

  // Unabhängige (t - r)-Hüllkurve des Seitenprofils für die steigende Flanke. Hinter zApex läuft das Profil als Gerade mit der Endsteigung weiter
  // (edge-limit.js, radial.js): ohne sie rundet die Hüllkurve um den Endpunkt (bis 0,98 mm zu tief, gemessen 2027-01-01). Schrittweite so, dass
  // die Kreise zwischen zwei Punkten höchstens 2·10⁻⁶ mm durchhängen (ds²/8δ; mit festen 16 000 Punkten waren es bei δ = 1 mm 7,5·10⁻⁵ mm)
  const zA = s.zApex, mA = (prof(zA) - prof(zA - 1e-4)) / 1e-4, z0P = -2 * t, span = zA + 2 * t - z0P;
  const Np = Math.ceil(span / Math.sqrt(8 * Math.max(del, 0.5) * 2e-6));
  const sidePts = Array.from({ length: Np + 1 }, (_, k) => {
    const z = z0P + span * k / Np;
    return [z <= zA ? prof(z) : prof(zA) + mA * (z - zA), z];
  });
  const envDel = del > 0 ? envelope(sidePts, del) : z => z <= zA ? prof(z) : prof(zA) + mA * (z - zA);

  // Echte Innenwand in der Draufsicht (nur z >= 0)
  const ent = entrancePoints(s, 4000, 4000);
  const wall = [...ent, ...densLine(ent.at(-1), [s.xMouth, s.zMouth])];

  const rays = [];
  const stepIdx = Math.max(1, Math.floor(wall.length / 40));
  for (let i = 1; i + 1 < wall.length; i += stepIdx) {
    const [xm, zm] = wall[i - 1], [x0, z0] = wall[i], [xp, zp] = wall[i + 1];
    const dx = xp - xm, dz = zp - zm, dl = Math.hypot(dx, dz);
    if (dl < 1e-12) continue;
    const nx = dz / dl, nz = -dx / dl;
    const cx = x0 + del * nx, cz = z0 + del * nz;
    if (cz < 1) continue;
    const rho = Math.hypot(cx, cz - zF);
    if (rho > s.arcR - r - 2) continue;
    const wC = zF + rho;
    // Übergangszone um Fokusnaht und Kehle-Bogen aussparen, da die Hüllkurve dort den Kehlebogen nicht kennt
    if (Math.abs(cz - zF) <= r + 1) continue;
    if (wC > wFlat - 1 && wC < wKehleEnd + 1) continue;
    if (cz < zF && cz + Math.abs(cx) + r * Math.SQRT2 > wFlat - 1) continue;

    let ch, Nt;
    if (wC <= wFlat - 1) {
      ch = side.h0 + del;
      Nt = [0, 1, 0];
    } else if (cz > zF + r + 1) {
      const dh = 0.05;
      ch = envDel(wC);
      const slope = (envDel(wC + dh) - envDel(wC - dh)) / (2 * dh);
      const inv = 1 / Math.hypot(1, slope);
      const ux = cx / rho, uz = (cz - zF) / rho;
      Nt = [-slope * inv * ux, inv, -slope * inv * uz];
    } else {
      continue;
    }

    const C = [cx, ch, cz], Ns = [nx, 0, nz];
    for (const v of [0.15, 0.5, 0.85]) {
      const N = slerp(Ns, Nt, v);
      if (C[1] + r * N[1] > hcap - 0.5) continue;
      const A = C.map((c, k) => c + (rCheck + out) * N[k]);
      if (A[2] < 0.5) continue;
      rays.push({ ray: [A, C], cz });
    }
  }

  const hits = createSurfaces(kit).rayHitsMany(body, rays.map(x => x.ray));
  let maxDev = 0, throatMaxDev = 0, throatRays = 0;
  for (let i = 0; i < rays.length; i++) {
    expect(hits[i].length, `Strahl #${i} (z=${rays[i].cz.toFixed(1)}) trifft Körper`).toBeGreaterThan(0);
    const dev = Math.abs(hits[i][0][0] - out);
    if (dev > maxDev) maxDev = dev;
    if (rays[i].cz <= r + 2) { throatRays++; if (dev > throatMaxDev) throatMaxDev = dev; }
  }
  return { count: rays.length, maxDev, throatRays, throatMaxDev };
}

const CASES = [
  ["S1a Klothoide (Raumecke an)", { clothoidOn: true, clothoidLength: 30, showRaumecke: true }],
  ["S1a Klothoide (Raumecke aus)", { clothoidOn: true, clothoidLength: 30, showRaumecke: false }],
  ["S1b Kreisbogen (Raumecke an)", { arcOn: true, arcRadius: 120, showRaumecke: true }],
  ["S1b Kreisbogen (Raumecke aus)", { arcOn: true, arcRadius: 120, showRaumecke: false }],
  ["S1c Throat-Suchgrenze (Raumecke an)", { openingAngle: 100, L: 400, Lt: 40, hMouth: 160, wandstaerke: 30, edgeR: 15, filletOn: true, filletR: 150, showRaumecke: true }],
  ["S1c Throat-Suchgrenze (Raumecke aus)", { openingAngle: 100, L: 400, Lt: 40, hMouth: 160, wandstaerke: 30, edgeR: 15, filletOn: true, filletR: 150, showRaumecke: false }],
];

describe("gerundete Kanten mit Übergangsbogen (brepStep + unabhängige Prüfung)", () => {
  it.each(CASES)("%s", async (_, p) => {
    const d = design(p);
    expect(brepUncovered(d)).toEqual([]);
    const res = await brepStep(() => initOC(), d, "stufe1.step");
    expect(res.volume).toBeGreaterThan(0);

    const kit = createKit(await initOC());
    const body = kit.fromCad(kit.readStep(res.step));
    const rep = kit.report(body);
    expect(rep.valid).toBe(true);
    expect(rep.solids).toBe(1);

    const chk = independentBallCheck(kit, d, body);
    expect(chk.count).toBeGreaterThanOrEqual(15);
    expect(chk.maxDev).toBeLessThanOrEqual(2 * EPS_FORM);
    if (chk.throatRays > 0) expect(chk.throatMaxDev).toBeLessThanOrEqual(2 * EPS_FORM);
  }, 1800000);

  it("Gegenprobe 1: falscher Rundungsradius r + 0,05 mm wird abgelehnt", async () => {
    const d = design({ clothoidOn: true, clothoidLength: 30, showRaumecke: false });
    const res = await brepStep(() => initOC(), d, "gp1.step");
    const kit = createKit(await initOC());
    const body = kit.fromCad(kit.readStep(res.step));
    const chk = independentBallCheck(kit, d, body, d.edgeR + 0.05);
    expect(chk.count).toBeGreaterThanOrEqual(15);
    expect(chk.maxDev).toBeGreaterThan(0.04);
  }, 1800000);

  it("Gegenprobe 3: faltender Kantenradius (glatt <= 0) wirft 'die Rundung faltet sich'", () => {
    const d = design({
      openingAngle: 148, L: 686, Lt: 55, hMouth: 265,
      wandstaerke: 24, edgeR: 22, curve: "hypex",
      showRaumecke: false, filletOn: true, filletR: 138,
    });
    expect(() => edgePlan(d)).toThrow(/die Rundung faltet sich/);
  });
});

const CASES_CAP_SIDE = [
  ["Mundende 2 (119°, Klothoide 88, r=2)", { openingAngle: 119, L: 514, Lt: 92, hMouth: 295, wandstaerke: 6, edgeR: 2, clothoidOn: true, clothoidLength: 88 }],
  ["Mundende 2 (86°, hypex, Kreisbogen 188, r=1)", { openingAngle: 86, L: 427, Lt: 55, hMouth: 234, curve: "hypex", showRaumecke: false, wandstaerke: 18, edgeR: 1, filletOn: true, filletR: 185, arcOn: true, arcRadius: 188 }],
  ["Mundende 2 (135°, Klothoide 73, r=1)", { openingAngle: 135, L: 645, Lt: 71, hMouth: 276, wandstaerke: 23, edgeR: 1, clothoidOn: true, clothoidLength: 73 }],
  ["Mundende 2 (112°, hypex, Kreisbogen 143, r=4)", { openingAngle: 112, L: 481, Lt: 70, hMouth: 279, curve: "hypex", showRaumecke: false, wandstaerke: 26, edgeR: 4, filletClothoidOn: true, filletClothoidLength: 49, arcOn: true, arcRadius: 143 }],
];

const CASES_THROAT_CROSS = [
  ["Throat quer (119°, hypex, Klothoide 95, r=9)", { openingAngle: 119, L: 666, Lt: 73, hMouth: 221, curve: "hypex", showRaumecke: false, wandstaerke: 25, edgeR: 9, clothoidOn: true, clothoidLength: 95 }],
  ["Throat quer (128°, hypex, Klothoide 58, r=14)", { openingAngle: 128, L: 362, Lt: 40, hMouth: 138, curve: "hypex", showRaumecke: false, wandstaerke: 15, edgeR: 14, filletOn: true, filletR: 122, clothoidOn: true, clothoidLength: 58 }],
  ["Throat quer (107°, conical, Klothoide 59, r=24)", { openingAngle: 107, L: 425, Lt: 48, hMouth: 129, curve: "conical", showRaumecke: false, wandstaerke: 27, edgeR: 24, clothoidOn: true, clothoidLength: 59 }],
];

describe("gerundete Kanten (Mundende Anordnung 2 & Throat quer über Stückgrenze)", () => {
  it.each(CASES_CAP_SIDE)("%s", async (_, p) => {
    const d = design(p);
    expect(brepUncovered(d)).toEqual([]);
    expect(edgePlan(d).capSide).toBe(true);
    const res = await brepStep(() => initOC(), d, "capside.step");
    expect(res.volume).toBeGreaterThan(0);

    const kit = createKit(await initOC());
    const body = kit.fromCad(kit.readStep(res.step));
    const rep = kit.report(body);
    expect(rep.valid).toBe(true);
    expect(rep.solids).toBe(1);

    const chk = independentBallCheck(kit, d, body);
    expect(chk.count).toBeGreaterThanOrEqual(15);
    expect(chk.maxDev).toBeLessThanOrEqual(2 * EPS_FORM);
  }, 1800000);

  it.each(CASES_THROAT_CROSS)("%s", async (_, p) => {
    const d = design(p);
    expect(brepUncovered(d)).toEqual([]);
    expect(edgePlan(d).throatCross).toBe(true);
    const res = await brepStep(() => initOC(), d, "throatcross.step");
    expect(res.volume).toBeGreaterThan(0);

    const kit = createKit(await initOC());
    const body = kit.fromCad(kit.readStep(res.step));
    const rep = kit.report(body);
    expect(rep.valid).toBe(true);
    expect(rep.solids).toBe(1);

    const chk = independentBallCheck(kit, d, body);
    expect(chk.count).toBeGreaterThanOrEqual(15);
    expect(chk.maxDev).toBeLessThanOrEqual(2 * EPS_FORM);
  }, 1800000);

  it("Gegenprobe Anordnung 2: falscher Radius r + 0,05 mm wird abgelehnt", async () => {
    const d = design({ openingAngle: 119, L: 514, Lt: 92, hMouth: 295, wandstaerke: 6, edgeR: 2, clothoidOn: true, clothoidLength: 88 });
    const res = await brepStep(() => initOC(), d, "gp-capside.step");
    const kit = createKit(await initOC());
    const body = kit.fromCad(kit.readStep(res.step));
    const chk = independentBallCheck(kit, d, body, d.edgeR + 0.05);
    expect(chk.count).toBeGreaterThanOrEqual(15);
    expect(chk.maxDev).toBeGreaterThan(0.04);
  }, 1800000);

  it("Gegenprobe Throat quer: falscher Radius r + 0,05 mm wird abgelehnt", async () => {
    const d = design({ openingAngle: 119, L: 666, Lt: 73, hMouth: 221, curve: "hypex", showRaumecke: false, wandstaerke: 25, edgeR: 9, clothoidOn: true, clothoidLength: 95 });
    const res = await brepStep(() => initOC(), d, "gp-throatcross.step");
    const kit = createKit(await initOC());
    const body = kit.fromCad(kit.readStep(res.step));
    const chk = independentBallCheck(kit, d, body, d.edgeR + 0.05);
    expect(chk.count).toBeGreaterThanOrEqual(15);
    expect(chk.maxDev).toBeGreaterThan(0.04);
  }, 1800000);
});
