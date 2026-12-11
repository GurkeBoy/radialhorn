/**
 * Bauform radial (Prototyp „Formel statt Netz“, Review 2026-12): Radialhorn aus den Formeln, ohne Netz.
 *
 * Vereinbarte Konstruktion (docs/architektur/koerper.md) in exakten Bausteinen:
 * - Draufsicht: ebene Kontur (Traktrix, ggf. Klothoide, gerade Wand, Mundbogen um den Fokus), senkrecht ausgezogen.
 * - Höhenregel halbe Höhe = Profil(zFocus + focusRadius): vor dem Fokus (z ≥ zFocus) Abstand zum Fokus → Seitenprofil um die
 *   senkrechte Achse durch den Fokus gedreht; hinter dem Fokus (z − zFocus) + |x| → Seitenprofil entlang (±1, 0, −1) ausgezogen.
 * - Luft = Draufsicht ∩ Höhenkörper. Außenkörper = derselbe Aufbau aus den 2D-Versätzen (Kontur und Seitenprofil um t),
 *   Mund: Deckel/Boden höchstens hMouth/2 + t, Stirn auf dem Mundbogen, Seitenwände enden senkrecht zur Wand durch die Mundkante.
 * - Schale = Außenkörper − Luft, ab z = 0.
 * Koordinaten der App (X = x, Y = h, Z = z); 2D-Teile entstehen in der Ebene Y = 0 als (u, z) und werden gedreht.
 *
 * Bauform radial. Aufruf: node validation/prototyp/lauf.mjs radial
 */
import { performance } from "node:perf_hooks";
import { traktrixPoints, clothoidPoints, flareStart, makeProfile } from "../../src/horn-math.js";
import { oc, pnt, segment, polygon, cut, common, fuse, faceOfAny, arcSpline, offsetSmooth, envelope, along, hits, densLine,
  ZEIT, fitForm, EPS_FORM, angleForm, mouthCheck } from "./kern.mjs";
import { wallEdges, LS_APP, mouthEdgeOuter, outerParallelStart } from "./wand-traktrix.mjs";

const OUT = new URL("./out/", import.meta.url);
export const CASES = [
  { name: "radial", p: { showWandstaerke: true, showRaumecke: false } },
  // Fokus weit im Horn: der Bereich hinter dem Fokus (Extrusion) trägt
  { name: "radial-lange-traktrix", p: { openingAngle: 60, L: 380, Lt: 348, showWandstaerke: true, showRaumecke: false } },
  // Verrundung des Übergangs im Seitenprofil
  { name: "radial-verrundet", p: { showWandstaerke: true, showRaumecke: false, filletOn: true } },
  // Übergang Traktrix → Gerade in der Draufsicht an den Rändern, auch mit Faltung des Versatzes (Wand 60 > Krümmungsradius)
  // Klothoiden-Verrundung im Seitenriss: kurz (R min 55,7 mm, mit Wand 60 faltet sich der Versatz) und begrenzt (600 → 234,6 mm)
  { name: "radial-verrundung-klothoide-10-wand60", p: { showWandstaerke: true, showRaumecke: false, wandstaerke: 60, filletClothoidOn: true, filletClothoidLength: 10 } },
  { name: "radial-verrundung-klothoide-600", p: { showWandstaerke: true, showRaumecke: false, filletClothoidOn: true, filletClothoidLength: 600 } },
  { name: "radial-klothoide-150", p: { showWandstaerke: true, showRaumecke: false, clothoidOn: true, clothoidLength: 150 } },
  { name: "radial-klothoide-1-wand60", p: { showWandstaerke: true, showRaumecke: false, wandstaerke: 60, clothoidOn: true, clothoidLength: 1 } },
  // Mundabschluss der Seitenwände (rim.js); „Mundebene“ ist hier dasselbe wie senkrecht zur Wand (Bezug der Mundbogen um den Fokus)
  { name: "radial-mund-winkel-30", p: { showWandstaerke: true, showRaumecke: false, rimMode: "angle", rimAngle: 30 } },
  { name: "radial-mund-winkel-80-wand60", p: { showWandstaerke: true, showRaumecke: false, wandstaerke: 60, rimMode: "angle", rimAngle: 80 } },
  { name: "radial-bogen-30-wand60", p: { showWandstaerke: true, showRaumecke: false, wandstaerke: 60, arcOn: true, arcRadius: 30 } },
];

const B = 10000;
const unify = shape => { const u = new oc.ShapeUpgrade_UnifySameDomain(shape, true, true, true); u.Build(); return u.Shape(); };
const trsf = (set) => { const t = new oc.gp_Trsf(); set(t); return t; };
const apply = (shape, t) => new oc.BRepBuilderAPI_Transform(shape, t, true, false).Shape();
const mirrorX = shape => apply(shape, trsf(t => t.SetMirror(new oc.gp_Ax2(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(1, 0, 0)))));
/** (u, 0, z) → (0, u, z): 2D-Teil der Ebene Y = 0 in die senkrechte Ebene X = 0 (u wird die Höhe). */
const toSide = shape => apply(shape, trsf(t => t.SetRotation(new oc.gp_Ax1(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(0, 0, 1)), Math.PI / 2)));
const box = (x0, y0, z0, x1, y1, z1) => new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(x0, y0, z0), new oc.gp_Pnt(x1, y1, z1)).Shape();
const prism = (face, v) => new oc.BRepPrimAPI_MakePrism(face, new oc.gp_Vec(...v), false, true).Shape();
/** Ebene Fläche der Draufsicht senkrecht durchziehen (Y von −B bis B). */
const upright = face => prism(apply(face, trsf(t => t.SetTranslation(new oc.gp_Vec(0, -B, 0)))), [0, 2 * B, 0]);

export let step = "";
let stepT = 0;
export const setStep = name => { const now = performance.now(); if (step) ZEIT["Schritt " + step] = (ZEIT["Schritt " + step] ?? 0) + now - stepT; step = name; stepT = now; };

/**
 * Klothoiden-Verrundung im Seitenriss als Formel [h, z]. Die App (computeFilletClothoid) behält nur eine Tabelle mit 400 Punkten und
 * verbindet sie in der Höhenfunktion linear (Polygon bis 4·10⁻⁵ mm neben der Klothoide, gemessen) – den Tangentenwinkel θ baut dieser
 * Prototyp aus denselben Schritten nach: θ₂ = atan f′(z₂), κe = Krümmung von f an z₂ (Ableitungen wie dort mit Schritt
 * max(1e-3, 1e-4·(z₁ − z₀))), κa = 2θ₂/ℓ − κe/2, Krümmung 0 → κa → κe linear. Gemessen: der Nachbau trifft die App-Tabelle exakt.
 * Befund in src: die Verrundung sollte ihre Parameter (ℓ, κa, κe) mitgeben, statt dass Verbraucher sie nachbauen.
 */
function filletClothoidForm(d) {
  const { s, rt, fillet: F } = d, f = makeProfile(s, rt, d.hMouth, d.curve, d.hypexT), z0 = flareStart(s), z1 = s.zApex;
  const dd = Math.max(1e-3, (z1 - z0) * 1e-4), slope = z => (f(z + dd) - f(z - dd)) / (2 * dd);
  const curv = z => { const m = slope(z); return (f(z + dd) - 2 * f(z) + f(z - dd)) / dd ** 2 / (1 + m * m) ** 1.5; };
  const l = F.length, kE = curv(F.zT2), ka = 2 * Math.atan(slope(F.zT2)) / l - kE / 2, half = l / 2;
  const theta = u => u <= half ? ka * u * u / l : ka * l / 4 + ka * (u - half) + (kE - ka) * (u - half) ** 2 / l;
  const dtheta = u => u <= half ? 2 * ka * u / l : ka + 2 * (kE - ka) * (u - half) / l;
  // θ von der z-Achse zur Höhe: h += sin θ, z += cos θ – in der Reihenfolge [h, z] wie angleForm
  return angleForm([rt, F.zT1], l, theta, dtheta);
}

export function build(d) {
  const { s, rt, wall: t, profile: hp, hMouth, fillet } = d;
  const log = { versatz: [] };
  const zF = s.zFocus, arcR = s.arcR, M = [s.xMouth, s.zMouth];
  const fc = fillet?.kind === "clothoid" ? filletClothoidForm(d) : null;
  // Reichweite der Hilfskörper aus der Größe des Entwurfs (statt fester Zahlen): größer als jeder Punkt des Horns
  const size = Math.hypot(M[0], M[1]) + arcR + hMouth + t;
  if (4 * size > B) throw new Error(`Reichweite B = ${B} zu klein für Entwurfsgröße ${size.toFixed(0)}`);
  const E = size;
  // Mundbogen um den Fokus: nur dann ist die Höhe im Horn ≤ hMouth/2 und die Luft darf hinter dem Bogen auf Mundhöhe enden
  log.mundbogenUmFokusMm = Math.hypot(M[0], M[1] - zF) - arcR;

  setStep("Draufsicht");
  // ── Draufsicht: rechte Wand. Traktrix und Klothoide als B-Spline exakt durch die Formelpunkte mit Tangenten aus der Konstruktion
  // (Traktrix analytisch, an Übergängen gemeinsam, Ende = Richtung der geraden Wand), damit die Versätze ohne Lücke anschließen ──
  const { wall, forms, dir, nrm } = wallEdges(s, rt, log);
  const Mx = [M[0] + E * dir[0], M[1] + E * dir[1]];
  const ext = segment(M, Mx);
  const mir = e => oc.TopoDS.Edge(mirrorX(e));

  // Luft-Draufsicht (über den Mund verlängert, hinter den Throat): rechts, gespiegelt links
  // hinter dem Mund weit genug schließen: der Mundbogen reicht in der Mitte bis zFocus + arcR
  const zFar = Math.max(Mx[1], zF + arcR) + size;
  const planAir = faceOfAny([segment([-rt, -size], [rt, -size]), segment([rt, -size], [rt, 0]), ...wall, ext, segment(Mx, [Mx[0], zFar]),
    segment([Mx[0], zFar], [-Mx[0], zFar]), segment([-Mx[0], zFar], [-Mx[0], Mx[1]]), ...[...wall, ext].map(mir), segment([-rt, 0], [-rt, -size])]);
  // Draufsicht bis zum Mundbogen (Stirn der Schale)
  const apex = [0, zF + arcR];
  const arc = new oc.BRepBuilderAPI_MakeEdge(new oc.GC_MakeArcOfCircle(pnt(M[0], M[1]), pnt(apex[0], apex[1]), pnt(-M[0], M[1])).Value()).Edge();
  const planToArc = faceOfAny([segment([-rt, 0], [rt, 0]), ...wall, arc, ...wall.map(mir)]);
  // Wandbänder einseitig nach außen (ein zweiseitiges Band ragte mit seiner Innenhälfte zwischen Mundbogen und senkrechtem Wandende
  // als 0,3–0,6 mm breiter Keil vor), senkrecht zur Wand durch die Mundkante beendet; je Seite aus den (gespiegelten) Kanten gebaut,
  // nicht die Fläche gespiegelt (gespiegelte Flächen sind umgekehrt orientiert). Die Wand läuft vom Throat weg: rechts davon ist außen.
  const wallOut = offsetSmooth([...wall, ext], t, log.versatz, new Set(), [...forms, null]);
  const bandEdges = [...wall, ext, segment(Mx, wallOut.end), ...wallOut.edges, segment(wallOut.start, [rt, 0])];
  // Stirn der Seitenwand (rim.js): Strecke Mundkante M → Außenkante E, senkrecht zur Wand oder unter dem Winkel (die App begrenzt ihn hier
  // so, dass E auf der geraden Wand bleibt). Weg kommt nur das Stück jenseits der Strecke (Viereck zwischen Innen- und Außenparallele, über
  // den Mund hinaus); eine Halbebene durch M schnitte die Wand ein zweites Mal, wo sie sich vor der Geraden krümmt (P1, Lₜ 400).
  const Er = mouthEdgeOuter(s, M, wallOut.startOf(s.Ls > LS_APP ? wall.length - 1 : wall.length) ?? wallOut.startOf(wall.length), t);
  log.mundabschluss = { winkelGegenWandGrad: Math.atan2(-((Er[0] - M[0]) * dir[0] + (Er[1] - M[1]) * dir[1]), (Er[0] - M[0]) * nrm[0] + (Er[1] - M[1]) * nrm[1]) * 180 / Math.PI, aufS: Er.isS ?? false };
  const q = (P, u, v) => [P[0] + u * nrm[0] + v * dir[0], P[1] + u * nrm[1] + v * dir[1]];
  const beyond = [q(M, -t, 0), M, Er, q(Er, t, 0), q(Er, t, B), q(M, -t, B)];
  const bandR = cut(faceOfAny(bandEdges), polygon(beyond));
  const bandL = cut(faceOfAny(bandEdges.map(mir)), polygon(beyond.map(([x, z]) => [-x, z]).reverse()));
  // nicht in 2D vereinen (Teilflächen bleiben getrennt), sondern je Fläche hochziehen und in 3D vereinen
  const planOuter = unify(fuse(fuse(upright(planToArc), upright(bandR)), upright(bandL)));

  setStep("Seitenprofil");
  // ── Seitenprofil (u = halbe Höhe, z): flach bis zum Beginn der Aufweitung bzw. der Verrundung, dann B-Spline, verlängert ──
  // mit Verrundung: Kreisbogen exakt, B-Spline nur über die Aufweitungskurve ab dem Tangentenpunkt T2. Endtangenten vorgegeben, damit
  // Bogen → Aufweitung → Verlängerung exakt tangential anschließen (ein Fast-Knick ergab im Versatz entartete Mini-Bögen, an denen die
  // Booleans still scheiterten): am Bogenende senkrecht zum Radius, sonst die Ableitung des Profils (einseitig, zweite Ordnung)
  const z0 = fillet ? fillet.zT2 : flareStart(s), z1 = s.zApex;
  // Ableitungen der Aufweitung an der unverrundeten Kurve f (hp enthält die Verrundung, ein zentraler Schritt über z0 hinweg träfe sie):
  // zentral vierter Ordnung, wo der Schritt nicht über einen Knick von f reicht (Beginn der Aufweitung, Scheitel), sonst einseitig vierter
  // Ordnung. Schritt hq = 0,01 mm; Güte gemessen (Schritt hq gegen hq/2). Vorher einseitig zweiter Ordnung: an den Enden bis 6·10⁻⁶ rad
  // daneben, bei t = 60 bis 4·10⁻⁴ mm in der Außenwand.
  const fRaw = makeProfile(s, rt, hMouth, d.curve, d.hypexT), zK = flareStart(s), hq = 1e-2;
  const d4 = (z, h) => z - 2 * h < Math.max(zK, z0) || z + 2 * h > z1
    ? (side => side * (-25 * fRaw(z) + 48 * fRaw(z + side * h) - 36 * fRaw(z + 2 * side * h) + 16 * fRaw(z + 3 * side * h) - 3 * fRaw(z + 4 * side * h)) / (12 * h))(z + 2 * h > z1 ? -1 : 1)
    : (-fRaw(z + 2 * h) + 8 * fRaw(z + h) - 8 * fRaw(z - h) + fRaw(z - 2 * h)) / (12 * h);
  const dh = z => d4(z, hq);
  const h1 = hp(z1), slope = dh(z1), len = Math.hypot(1, slope);
  // Tangente am Beginn der Aufweitung: Ende der Verrundung (Kreis: senkrecht zum Radius; Klothoide: θ(ℓ)), ohne Verrundung die Ableitung
  const t0 = fc ? fc.D(1) : fillet ? [fillet.zT2 - fillet.zc, fillet.hc - fillet.hT2] : [dh(z0), 1];
  // Aufweitung als Formel u ∈ [0, 1] → [hp(z), z]. Ableitungen der Höhenfunktion numerisch: innen zentral vierter Ordnung (Schritt hq),
  // näher als 2·hq an den Enden einseitig zweiter Ordnung; an den Enden die Tangenten t0 und [slope, 1] wie oben.
  const Lz = z1 - z0, zOf = u => z0 + Lz * u;
  const ddh = z => { const zc = Math.min(z1 - hq, Math.max(z0 + hq, z)); return (fRaw(zc + hq) - 2 * fRaw(zc) + fRaw(zc - hq)) / hq ** 2; };
  const sideForm = {
    P: u => { const z = zOf(u); return [hp(z), z]; },
    D: u => u <= 0 ? [t0[0] / t0[1] * Lz, Lz] : u >= 1 ? [slope * Lz, Lz] : [dh(zOf(u)) * Lz, Lz],
    D2: u => [ddh(zOf(u)) * Lz * Lz, 0],
  };
  // gemessene Güte der Ableitung: Unterschied zwischen Schritt hq und hq/2 an 200 Stellen
  log.seitenprofilAbleitung = 0;
  for (let k = 0; k <= 200; k++) { const z = zOf(k / 200); log.seitenprofilAbleitung = Math.max(log.seitenprofilAbleitung, Math.abs(d4(z, hq / 2) - dh(z))); }
  const rise = fitForm(sideForm, 0, 1, EPS_FORM, { t0, t1: [slope, 1] });
  log.seitenprofil = rise.maxDev; log.seitenprofilStuetzpunkte = rise.stuetzpunkte;
  const zFlat = fillet ? fillet.zT1 : z0;
  const bendFit = fc ? fitForm(fc, 0, 1, EPS_FORM, { p0: [rt, fillet.zT1], p1: [hp(fillet.zT2), fillet.zT2] }) : null;
  if (bendFit) { log.verrundung = bendFit.maxDev; log.verrundungStuetzpunkte = bendFit.stuetzpunkte; }
  // gemessen: Knick zwischen Verrundungsende und Aufweitung (Tangente t0 gegen die Ableitung der Höhenfunktion knapp hinter z0)
  if (fillet) log.knickVerrundungAufweitung = Math.abs(Math.atan2(t0[0], t0[1]) - Math.atan(dh(z0)));
  const bend = fc ? [bendFit.edge] : fillet ? (() => { const zm = (fillet.zT1 + fillet.zT2) / 2, um = fillet.hc - Math.sqrt(fillet.R ** 2 - (zm - fillet.zc) ** 2);
    return [arcSpline(new oc.BRepBuilderAPI_MakeEdge(new oc.GC_MakeArcOfCircle(pnt(rt, fillet.zT1), pnt(um, zm), pnt(hp(fillet.zT2), fillet.zT2)).Value()).Edge())]; })() : [];
  const top = [segment([rt, -size], [rt, zFlat]), ...bend, rise.edge, segment([h1, z1], [h1 + E * slope / len, z1 + E / len])];
  const zEnd = z1 + E / len, uEnd = h1 + E * slope / len;
  const sideAir2d = faceOfAny([segment([-rt, -size], [rt, -size]), ...top, segment([uEnd, zEnd], [-uEnd, zEnd]), ...top.map(mir)]);
  const sideAir = toSide(sideAir2d);
  // Außenprofil: je Profilkante Punkt + t·Normale (BRepOffsetAPI_MakeOffset zerlegte die Kurve in bis zu 19 Stücke, jedes wurde eine
  // eigene, teils 0,3 mm schmale Deckelfläche). Knick nur ohne Verrundung, am Aufweitungsbeginn (Übergang 0: flach → Aufweitung).
  // Der Zug läuft in +z: rechts davon (u größer) ist außen.
  const outer2d = offsetSmooth(top, t, log.versatz, fillet ? new Set() : new Set([0]), top.map(e => e === rise.edge ? sideForm : bendFit && e === bendFit.edge ? fc : null));
  const [e0, e1] = [outer2d.start, outer2d.end];
  const sideOuter = [toSide(faceOfAny([segment([-e0[0], e0[1]], e0), ...outer2d.edges, segment(e1, [-e1[0], e1[1]]), ...outer2d.edges.map(mir)]))];

  setStep("Höhenkörper");
  // ── Höhenkörper: vor dem Fokus gedreht, dahinter schräg ausgezogen ──
  const Lx = 2 * size;
  const heightBody = sides => unify(sides.map(side => {
    const front = common(side, box(-B, -B, zF, B, B, B));
    // gedreht, dann auf z ≥ zFocus beschnitten: die volle Umdrehung reicht sonst auch hinter den Fokus, wo die Regel (z − zFocus) + |x| gilt
    let hb = common(new oc.BRepPrimAPI_MakeRevol(front, new oc.gp_Ax1(new oc.gp_Pnt(0, 0, zF), new oc.gp_Dir(0, 1, 0)), 2 * Math.PI, false).Shape(), box(-B, -B, zF, B, B, B));
    if (zF > 0) {   // hinter dem Fokus liegt nur dann ein Teil des Horns (z ≥ 0)
      const right = common(prism(side, [Lx, 0, -Lx]), box(0, -B, -B, B, B, zF));
      hb = fuse(fuse(hb, right), mirrorX(right));
    }
    return hb;
  }).reduce((x, y) => fuse(x, y)));
  setStep("Luft");
  // hinter dem Mundbogen steigt die Verlängerung des Seitenprofils weiter an; die Luft endet dort auf Mundhöhe, sonst schneidet sie den
  // Deckel über dem Stück Seitenwand an, das an den Ecken über den Mundbogen hinausreicht (Spitzen). Im Horn ist die Höhe ohnehin ≤ hMouth/2.
  const air = common(common(upright(planAir), heightBody([sideAir])), box(-B, -hMouth / 2, -B, B, hMouth / 2, B));
  setStep("Außenkörper");
  const outer = common(common(planOuter, heightBody(sideOuter)), box(-B, -(hMouth / 2 + t), 0, B, hMouth / 2 + t, B));
  setStep("Schale");
  const body = cut(outer, air);
  return { body, air, log };
}

// ── Prüfung gegen die Formel, unabhängig vom Aufbau oben ──
// Strahlen durch den Körper (Schnitt Strecke ∩ Körper). Innen muss die Wand auf dem Profil liegen, außen auf der Hüllkurve aller Kreise
// vom Radius t um das Innenprofil – das ist die Definition „Wandstärke t“ (im Seitenriss bzw. in der Draufsicht), nicht der Versatz-Code.
// Höhenregel (koerper.md): halbe Höhe = Profil(zFocus + r), r = Abstand zum Fokus (z ≥ zFocus) bzw. (z − zFocus) + |x| (z < zFocus).

export function formulaCheck(d, body) {
  const { s, rt, wall: t, hMouth } = d, zF = s.zFocus, N = 20000;
  // Bezug ist die Konstruktion, nicht die Höhenfunktion der App: in der Klothoiden-Verrundung ist diese ein Polygon (siehe filletClothoidForm),
  // dort gilt die Klothoide selbst (z(σ) steigt monoton, Umkehrung per Bisektion)
  const fc = d.fillet?.kind === "clothoid" ? filletClothoidForm(d) : null;
  const hp = z => { if (!fc || z <= d.fillet.zT1 || z >= d.fillet.zT2) return d.profile(z);
    let lo = 0, hi = 1; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; fc.P(m)[1] < z ? (lo = m) : (hi = m); } return fc.P((lo + hi) / 2)[0]; };
  // Seitenriss: Innenprofil dicht (vor dem Throat flach, hinter dem Scheitel Mundhöhe – dort schneidet der Mundbogen ab)
  const side = Array.from({ length: N + 1 }, (_, i) => { const z = -2 * t + (s.zApex + 2 * t) * i / N; return [hp(z), z]; });
  const hOut = envelope(side, t);
  // Draufsicht: Wand dicht (Traktrix, Klothoide, gerade Wand), davor Throat-Fortsetzung, dahinter die verlängerte gerade Wand
  const a = s.alpha2, M = [s.xMouth, s.zMouth];
  const wallPts = [...traktrixPoints(s, N), ...clothoidPoints(s, N).slice(1)];
  if (!wallPts.length) wallPts.push([rt, 0]);
  const T = wallPts.at(-1);
  if (s.Ls > LS_APP) wallPts.push(...densLine(T, M));
  wallPts.push(...densLine(M, [M[0] + 2 * t * Math.sin(a), M[1] + 2 * t * Math.cos(a)]));
  const plan = [[rt, -2 * t], ...wallPts], xIn = along(plan), xOut = envelope(plan, t);
  const r = { senkrecht: 0, waagerecht: 0, hInnen: 0, hAussen: 0, xInnen: 0, xAussen: 0, hInnenS: 0, hAussenS: 0, xInnenS: 0, xAussenS: 0 };
  // Abstand senkrecht zur Wand = Abstand entlang des Strahls / √(1 + Steigung²); dort gilt das Genauigkeitsziel. Höhe h = f(zF + r):
  // Steigung längs des Strahls = f′ · |∇r| mit |∇r| = 1 hinter dem Fokus, √2 davor (r = (z − zF) + |x|)
  const slope = (f, z) => (f(z + 0.05) - f(z - 0.05)) / 0.1, perp = (dev, m) => dev / Math.hypot(1, m);
  // senkrechte Strahlen über der Luft, innerhalb des Mundbogens und mit Abstand t vor ihm (dort endet der Deckel)
  for (let i = 1; i <= 12; i++) for (const f of [0, 0.45, 0.9]) {
    const z = s.zMouth * i / 13, x = f * xIn(z), rr = z >= zF ? Math.hypot(x, z - zF) : (z - zF) + Math.abs(x);
    if (z >= zF && rr > s.arcR - t) continue;
    const segs = hits(body, [x, -B, z], [x, B, z], 1).filter(([lo]) => lo > 0);
    if (segs.length !== 1) throw new Error(`Formelprüfung: senkrechter Strahl bei x ${x.toFixed(1)}, z ${z.toFixed(1)} trifft oben ${segs.length} Wandstücke`);
    const [lo, hi] = segs[0], expIn = hp(zF + rr), expOut = Math.min(hOut(zF + rr), hMouth / 2 + t);
    r.senkrecht++; r.hInnen = Math.max(r.hInnen, Math.abs(lo - expIn)); r.hAussen = Math.max(r.hAussen, Math.abs(hi - expOut));
    const g = z >= zF ? 1 : Math.SQRT2, capped = hOut(zF + rr) > hMouth / 2 + t;
    r.hInnenS = Math.max(r.hInnenS, perp(Math.abs(lo - expIn), slope(hp, zF + rr) * g));
    r.hAussenS = Math.max(r.hAussenS, perp(Math.abs(hi - expOut), capped ? 0 : slope(hOut, zF + rr) * g));
  }
  // waagerechte Strahlen in der Mittelebene, solange außen die Wand liegt: bis zur Außenkante E der Stirn (rim.js)
  const Tw = T, Er = mouthEdgeOuter(s, M, outerParallelStart(xOut, Tw, t, a), t);   // T: Beginn der geraden Wand (vor dem Anhängen der Geraden und der Verlängerung)
  for (let i = 0; i <= 12; i++) {
    const z = 0.5 + (Er[1] - 0.5 - 0.5) * i / 12;
    const segs = hits(body, [0, 0, z], [B, 0, z], 0);
    if (segs.length !== 1) throw new Error(`Formelprüfung: waagerechter Strahl bei z ${z.toFixed(1)} trifft ${segs.length} Wandstücke`);
    const [lo, hi] = segs[0];
    r.waagerecht++; r.xInnen = Math.max(r.xInnen, Math.abs(lo - xIn(z))); r.xAussen = Math.max(r.xAussen, Math.abs(hi - xOut(z)));
    r.xInnenS = Math.max(r.xInnenS, perp(Math.abs(lo - xIn(z)), slope(xIn, z))); r.xAussenS = Math.max(r.xAussenS, perp(Math.abs(hi - xOut(z)), slope(xOut, z)));
  }
  // Stirn der Seitenwände: Strahlen entlang der geraden Wand, beide Seiten, in mehreren Höhen innerhalb der Mundhöhe
  if (s.Ls > LS_APP) Object.assign(r, mouthCheck(body, M, Tw, Er, a, t, (q, [side, h]) => [side * q[0], h, q[1]],
    [1, -1].flatMap(side => [0, 0.25, -0.25, 0.45, -0.45].map(k => [side, k * hMouth]))));
  return r;
}

// ── Ausgaben für lauf.mjs ──

export const describe = (c, p, d) => `${c.name}: t ${d.wall} mm, zFocus ${d.s.zFocus.toFixed(1)}, Mund z ${d.s.zMouth.toFixed(1)}, Verrundung ${d.fillet ? (d.fillet.kind === "clothoid" ? `Klothoide ${d.fillet.length.toFixed(1)}${d.fillet.limited ? " (begrenzt)" : ""}` : `Kreis ${d.fillet.R?.toFixed(0)}`) : "–"}`;
export const done = () => setStep("");
export function details(d, { log }) {
  const out = [`Mundbogen um den Fokus: Abstand − arcR = ${log.mundbogenUmFokusMm.toExponential(1)} mm`];
  if (log.verrundung !== undefined) out.push(`Verrundung (Klothoide) Höchstfehler ${log.verrundung.toExponential(1)} mm, Stützpunkte ${log.verrundungStuetzpunkte}`);
  if (log.knickVerrundungAufweitung !== undefined) out.push(`Knick Verrundung/Aufweitung ${log.knickVerrundungAufweitung.toExponential(1)} rad`);
  if (log.uebergang !== undefined) out.push(`Übergang Höchstfehler ${log.uebergang.toExponential(1)} mm, Stützpunkte ${log.uebergangStuetzpunkte}, Knick Traktrix/Übergang ${log.knickTraktrixUebergang.toExponential(1)} rad, Lücke am Ende ${log.uebergangEndeLuecke.toExponential(1)} mm`);
  out.push(`Stützpunkte Traktrix ${log.traktrixStuetzpunkte}, Seitenprofil ${log.seitenprofilStuetzpunkte}, Versätze ${log.versatz.filter(v => v.stuetzpunkte).map(v => v.stuetzpunkte).join("/")}; Ableitung Seitenprofil (Schritt h gegen h/2) ${log.seitenprofilAbleitung.toExponential(1)}`);
  out.push(`Höchstfehler [mm] Traktrix ${log.traktrix?.toExponential(1)}, Seitenprofil ${log.seitenprofil.toExponential(1)}, Versätze ${log.versatz.filter(v => v.maxDevMm !== undefined).map(v => v.maxDevMm.toExponential(1)).join(", ")}, Ecken ${log.versatz.filter(v => v.ecke).map(v => `[${v.ecke}] Rest ${v.newtonRest.toExponential(0)}`).join(" ") || "–"}`);
  return out;
}
export function check(d, { body, log }) {
  const fc = formulaCheck(d, body);
  return [`Formelprüfung ${fc.senkrecht} senkrechte, ${fc.waagerecht} waagerechte Strahlen; größte Abweichung [mm] Höhe innen ${fc.hInnen.toExponential(1)}, außen ${fc.hAussen.toExponential(1)}, Breite innen ${fc.xInnen.toExponential(1)}, außen ${fc.xAussen.toExponential(1)} entlang der Strahlen; senkrecht zur Wand Höhe ${fc.hInnenS.toExponential(1)} / ${fc.hAussenS.toExponential(1)}, Breite ${fc.xInnenS.toExponential(1)} / ${fc.xAussenS.toExponential(1)}`,
    fc.mundStrahlen ? `Mund ${fc.mundStrahlen} Strahlen entlang der Seitenwände: ${fc.mund.toExponential(1)} mm entlang, ${fc.mundSenkrecht.toExponential(1)} mm senkrecht zur Stirn; Stirn ${JSON.stringify(log.mundabschluss)}` : "Mund nicht geprüft (keine gerade Wand)"];
}
export const slices = d => [0, 25, 50, 100, d.s.zFocus, 150, 200, 300, d.s.zMouth - 20, d.s.zMouth, d.s.zMouth + 30, d.s.zApex + 40];
