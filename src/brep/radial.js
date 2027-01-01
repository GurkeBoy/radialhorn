/**
 * Radialhorn aus den Formeln (STEP-Export „Formel statt Netz“; erprobt in validation/prototyp/form-radial.mjs, in NX geprüft).
 *
 * Vereinbarte Konstruktion (docs/architektur/koerper.md) in exakten Bausteinen:
 * - Draufsicht: ebene Kontur (Traktrix, ggf. Klothoide/Bogen, gerade Wand, Mundbogen um den Fokus), senkrecht ausgezogen.
 * - Höhenregel halbe Höhe = Profil(zFocus + r): vor dem Fokus (z ≥ zFocus) r = Abstand zum Fokus → Seitenprofil um die senkrechte Achse
 *   durch den Fokus gedreht; hinter dem Fokus r = (z − zFocus) + |x| → Seitenprofil entlang (±1, 0, −1) ausgezogen.
 * - Luft = Draufsicht ∩ Höhenkörper. Außenkörper = derselbe Aufbau aus den 2D-Versätzen (Kontur und Seitenprofil um t), Mund: Deckel/Boden
 *   höchstens hMouth/2 + t, Stirn auf dem Mundbogen, Seitenwände enden nach rim.js durch die Mundkante.
 * - Schale = Außenkörper − Luft, ab z = 0. Ohne Wand das Luftvolumen: Luft ∩ Draufsicht bis zum Mundbogen (ab z = 0).
 * Koordinaten der App (x Breite, h Höhe, z Achse; OpenCascade X = x, Y = h, Z = z); 2D-Teile entstehen in der Ebene Y = 0 als (u, z).
 *
 * - Lamellen (lamellen.js, nur mit Wand – das Luftvolumen der App hat keine): Grundriss senkrecht durchgezogen und aus der Luft genommen,
 *   Schale = Außenkörper − (Luft − Lamellen). So füllt jede Lamelle den Kanal von Boden bis Deckel und ist mit der Wand ein Stück; am Throat
 *   und am Mund reicht der Grundriss über die Schale hinaus, die ihn dort quer abschneidet.
 * Throat-Flansch: flansch.js. Gerundete Längskanten: kanten.js (Außenkörper von dort, die Luft von hier). Nicht abgedeckt (brepUncovered in
 * export.js): Morph, Radial-Ellipse. Wandrippen: wandrippen.js (mit deck von hier).
 */
import { flareStart, makeProfile } from "../horn-math.js";
import { outerCrease } from "./kehle.js";
import { EPS_FORM, angleForm, LS_APP, mouthEdgeOuter } from "./formen.js";
import { wallEdges } from "./rund.js";
import { vanePlanFaces } from "./lamellen.js";

/**
 * Seitenprofil des Entwurfs (halbe Höhe über z) wie exportDesign – im Worker neu gebaut, die Funktion selbst ist nicht übertragbar. In einer
 * Klothoiden-Verrundung die Formel statt der linear verbundenen Tabelle der App (bis 4·10⁻⁵ mm daneben, mit Knicken): u zu z mit Newton (die
 * Klothoide steigt flach an, z wächst streng), das Ende genau auf der Aufweitung.
 */
export function sideProfile(d) {
  const F = d.fillet, hp = makeProfile(d.s, d.rt, d.hMouth, d.curve, d.hypexT, F);
  if (F?.kind !== "clothoid") return hp;
  const fc = filletClothoidForm(d), [hE, zE] = fc.P(1), dh = F.hT2 - hE, dz = F.zT2 - zE;
  return z => {
    if (!(z > F.zT1 && z < F.zT2)) return hp(z);
    let u = (z - F.zT1) / (F.zT2 - F.zT1);
    for (let i = 0; i < 20; i++) {
      const st = (fc.P(u)[1] + u * dz - z) / (fc.D(u)[1] + dz);
      u = Math.min(1, Math.max(0, u - st));
      if (Math.abs(st) < 1e-14) break;
    }
    return fc.P(u)[0] + u * dh;
  };
}

/**
 * Klothoiden-Verrundung im Seitenriss als Formel [h, z]. Die App (computeFilletClothoid) behält nur eine Tabelle mit 400 Punkten und
 * verbindet sie in der Höhenfunktion linear (Polygon bis 4·10⁻⁵ mm neben der Klothoide, gemessen im Prototyp) – den Tangentenwinkel θ baut
 * diese Funktion aus denselben Schritten nach: θ₂ = atan f′(z₂), κe = Krümmung von f an z₂ (Ableitungen wie dort mit Schritt
 * max(1e-3, 1e-4·(z₁ − z₀))), κa = 2θ₂/ℓ − κe/2, Krümmung 0 → κa → κe linear. Gemessen: der Nachbau trifft die App-Tabelle exakt.
 * Befund (Review 2026-12): die Verrundung sollte ihre Parameter (ℓ, κa, κe) mitgeben, statt dass Verbraucher sie nachbauen.
 */
export function filletClothoidForm(d) {
  const { s, rt, fillet: F } = d, f = makeProfile(s, rt, d.hMouth, d.curve, d.hypexT), z0 = flareStart(s), z1 = s.zApex;
  const dd = Math.max(1e-3, (z1 - z0) * 1e-4), slope = z => (f(z + dd) - f(z - dd)) / (2 * dd);
  const curv = z => { const m = slope(z); return (f(z + dd) - 2 * f(z) + f(z - dd)) / dd ** 2 / (1 + m * m) ** 1.5; };
  const l = F.length, kE = curv(F.zT2), ka = 2 * Math.atan(slope(F.zT2)) / l - kE / 2, half = l / 2;
  const theta = u => u <= half ? ka * u * u / l : ka * l / 4 + ka * (u - half) + (kE - ka) * (u - half) ** 2 / l;
  const dtheta = u => u <= half ? 2 * ka * u / l : ka + 2 * (kE - ka) * (u - half) / l;
  // θ von der z-Achse zur Höhe: h += sin θ, z += cos θ – in der Reihenfolge [h, z] wie angleForm
  // kappaMax: größte Krümmung (kleinster Radius); uKnick, thetaKnick: Mitte, dort springt die Ableitung der Krümmung
  return { ...angleForm([rt, F.zT1], l, theta, dtheta), kappaMax: Math.max(ka, kE), uKnick: 0.5, thetaKnick: theta(half) };
}

/**
 * Körper des Radialhorns in App-Koordinaten: mit Wand (d.wall > 0) die Schale, sonst das Luftvolumen.
 * @param d     brepInput(exportDesign(…)): s, rt, wall, hMouth, curve, hypexT, fillet
 * @param opts  { airOnly }: nur die Luft (für die gerundeten Kanten, kanten.js: der Außenkörper kommt von dort); { deckOnly }: nur deck,
 *   ohne Luft und Körper (für die Wandrippen auf der genähten Schale, morph.js)
 * @returns {{ body, log, air, deck? }}  deck mit Wand: Bausteine für die Wandrippen (wandrippen.js)
 */
export function buildRadial(kit, d, opts = {}) {
  const { oc, segment, polygon, cut, common, fuse, faceOfAny, offsetSmooth, fitForm } = kit;
  const { s, rt, hMouth, fillet } = d, t = d.wall > 0 ? d.wall : 0, hp = sideProfile(d);
  const log = { versatz: [] };
  const zF = s.zFocus, arcR = s.arcR, M = [s.xMouth, s.zMouth];
  const fc = fillet?.kind === "clothoid" ? filletClothoidForm(d) : null;
  // Reichweite der Hilfskörper aus der Größe des Entwurfs: größer als jeder Punkt des Horns; B für „unendlich“ große Körper
  const size = Math.hypot(M[0], M[1]) + arcR + hMouth + t, B = 10000;
  if (4 * size > B) throw new Error(`Reichweite B = ${B} zu klein für Entwurfsgröße ${size.toFixed(0)}`);
  const E = size;
  // Mundbogen um den Fokus: nur dann ist die Höhe im Horn ≤ hMouth/2 und die Luft darf hinter dem Bogen auf Mundhöhe enden
  log.mundbogenUmFokusMm = Math.hypot(M[0], M[1] - zF) - arcR;

  const unify = shape => { const u = new oc.ShapeUpgrade_UnifySameDomain(shape, true, true, true); u.Build(); return u.Shape(); };
  const trsf = set => { const tr = new oc.gp_Trsf(); set(tr); return tr; };
  const apply = (shape, tr) => new oc.BRepBuilderAPI_Transform(shape, tr, true, false).Shape();
  const mirrorX = shape => apply(shape, trsf(tr => tr.SetMirror(new oc.gp_Ax2(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(1, 0, 0)))));
  /** (u, 0, z) → (0, u, z): 2D-Teil der Ebene Y = 0 in die senkrechte Ebene X = 0 (u wird die Höhe). */
  const toSide = shape => apply(shape, trsf(tr => tr.SetRotation(new oc.gp_Ax1(new oc.gp_Pnt(0, 0, 0), new oc.gp_Dir(0, 0, 1)), Math.PI / 2)));
  const box = (x0, y0, z0, x1, y1, z1) => new oc.BRepPrimAPI_MakeBox(new oc.gp_Pnt(x0, y0, z0), new oc.gp_Pnt(x1, y1, z1)).Shape();
  const prism = (face, v) => new oc.BRepPrimAPI_MakePrism(face, new oc.gp_Vec(...v), false, true).Shape();
  /** Ebene Fläche der Draufsicht senkrecht durchziehen (Y von −B bis B). */
  const upright = face => prism(apply(face, trsf(tr => tr.SetTranslation(new oc.gp_Vec(0, -B, 0)))), [0, 2 * B, 0]);

  // ── Draufsicht: rechte Wand. Traktrix und Übergang als B-Spline an der Formel mit Tangenten aus der Konstruktion, damit die Versätze
  // ohne Lücke anschließen (rund.js: wallEdges) ──
  const { wall, forms, dir, nrm } = wallEdges(kit, s, rt, log);
  const Mx = [M[0] + E * dir[0], M[1] + E * dir[1]];
  const ext = segment(M, Mx);
  const mir = e => oc.TopoDS.Edge(mirrorX(e));

  // Luft-Draufsicht (über den Mund verlängert, hinter den Throat): rechts, gespiegelt links; hinter dem Mund weit genug schließen: der
  // Mundbogen reicht in der Mitte bis zFocus + arcR
  const zFar = Math.max(Mx[1], zF + arcR) + size;
  const planAir = faceOfAny([segment([-rt, -size], [rt, -size]), segment([rt, -size], [rt, 0]), ...wall, ext, segment(Mx, [Mx[0], zFar]),
    segment([Mx[0], zFar], [-Mx[0], zFar]), segment([-Mx[0], zFar], [-Mx[0], Mx[1]]), ...[...wall, ext].map(mir), segment([-rt, 0], [-rt, -size])]);
  // Draufsicht bis zum Mundbogen (Stirn der Schale; Mundfläche des Luftvolumens)
  const arc = kit.mouthArc(zF, arcR, 0, -Math.atan2(M[0], M[1] - zF), Math.atan2(M[0], M[1] - zF));
  const planToArc = faceOfAny([segment([-rt, 0], [rt, 0]), ...wall, arc, ...wall.map(mir)]);

  // ── Seitenprofil (u = halbe Höhe, z): flach bis zum Beginn der Aufweitung bzw. der Verrundung, dann B-Spline, verlängert. Mit
  // Verrundung: Kreisbogen exakt, B-Spline nur über die Aufweitungskurve ab dem Tangentenpunkt T2. Endtangenten vorgegeben, damit
  // Bogen → Aufweitung → Verlängerung exakt tangential anschließen (ein Fast-Knick ergab im Versatz entartete Mini-Bögen, an denen die
  // Booleans still scheiterten): am Bogenende senkrecht zum Radius, sonst die Ableitung des Profils ──
  const z0 = fillet ? fillet.zT2 : flareStart(s), z1 = s.zApex;
  // Ableitungen der Aufweitung an der unverrundeten Kurve f (hp enthält die Verrundung, ein zentraler Schritt über z0 hinweg träfe sie):
  // zentral vierter Ordnung, wo der Schritt nicht über einen Knick von f reicht (Beginn der Aufweitung, Scheitel), sonst einseitig vierter
  // Ordnung. Schritt hq = 0,01 mm; Güte gemessen (Schritt hq gegen hq/2, log.seitenprofilAbleitung).
  const fRaw = makeProfile(s, rt, hMouth, d.curve, d.hypexT), zK = flareStart(s), hq = 1e-2;
  const d4 = (z, h) => z - 2 * h < Math.max(zK, z0) || z + 2 * h > z1
    ? (side => side * (-25 * fRaw(z) + 48 * fRaw(z + side * h) - 36 * fRaw(z + 2 * side * h) + 16 * fRaw(z + 3 * side * h) - 3 * fRaw(z + 4 * side * h)) / (12 * h))(z + 2 * h > z1 ? -1 : 1)
    : (-fRaw(z + 2 * h) + 8 * fRaw(z + h) - 8 * fRaw(z - h) + fRaw(z - 2 * h)) / (12 * h);
  const dh = z => d4(z, hq);
  const h1 = hp(z1), slope = dh(z1), len = Math.hypot(1, slope);
  // Tangente am Beginn der Aufweitung: Ende der Verrundung (Kreis: senkrecht zum Radius; Klothoide: θ(ℓ)), ohne Verrundung die Ableitung
  const t0 = fc ? fc.D(1) : fillet ? [fillet.zT2 - fillet.zc, fillet.hc - fillet.hT2] : [dh(z0), 1];
  const Lz = z1 - z0, zOf = u => z0 + Lz * u;
  const ddh = z => { const zc = Math.min(z1 - hq, Math.max(z0 + hq, z)); return (fRaw(zc + hq) - 2 * fRaw(zc) + fRaw(zc - hq)) / hq ** 2; };
  const sideForm = {
    P: u => { const z = zOf(u); return [hp(z), z]; },
    D: u => u <= 0 ? [t0[0] / t0[1] * Lz, Lz] : u >= 1 ? [slope * Lz, Lz] : [dh(zOf(u)) * Lz, Lz],
    D2: u => [ddh(zOf(u)) * Lz * Lz, 0],
  };
  log.seitenprofilAbleitung = 0;
  for (let k = 0; k <= 200; k++) { const z = zOf(k / 200); log.seitenprofilAbleitung = Math.max(log.seitenprofilAbleitung, Math.abs(d4(z, hq / 2) - dh(z))); }
  const rise = fitForm(sideForm, 0, 1, EPS_FORM, { t0, t1: [slope, 1] });
  log.seitenprofil = rise.maxDev;
  const zFlat = fillet ? fillet.zT1 : z0;
  const bendFit = fc ? fitForm(fc, 0, 1, EPS_FORM, { p0: [rt, fillet.zT1], p1: [hp(fillet.zT2), fillet.zT2] }) : null;
  if (bendFit) log.verrundung = bendFit.maxDev;
  const bend = fc ? [bendFit.edge] : fillet ? (() => {
    const zm = (fillet.zT1 + fillet.zT2) / 2, um = fillet.hc - Math.sqrt(fillet.R ** 2 - (zm - fillet.zc) ** 2);
    return [kit.arcEdge([rt, fillet.zT1], [um, zm], [hp(fillet.zT2), fillet.zT2])];
  })() : [];
  const top = [segment([rt, -size], [rt, zFlat]), ...bend, rise.edge, segment([h1, z1], [h1 + E * slope / len, z1 + E / len])];
  const zEnd = z1 + E / len, uEnd = h1 + E * slope / len;
  const sideAir = toSide(faceOfAny([segment([-rt, -size], [rt, -size]), ...top, segment([uEnd, zEnd], [-uEnd, zEnd]), ...top.map(mir)]));

  // ── Höhenkörper: vor dem Fokus gedreht, dahinter schräg ausgezogen ──
  const Lx = 2 * size;
  // runder Throat: Grenze der beiden Regeln nach shellPlan (zTurn)
  const zTurn = opts.zTurn ?? zF;
  // Steigt der Deckel schon hinter dem Fokus (zTurn < zF), ist er hinter zTurn über dem ganzen Grundriss eben (Höhe hFlat): dort ein Quader, seitlich
  // xTurn breit, bevor der gedrehte Teil steigt. Der schräge Auszug lief an der Grenze tangential aus der gedrehten Fläche heraus, das Vereinen lieferte
  // damit still einen ungültigen Körper (2026-12-31, Mundecken R 40, Wand 25/140° und 26/147°).
  const heightBody = (sides, hFlat) => unify(sides.map(side => {
    const front = common(side, box(-B, -B, zF, B, B, B));
    // gedreht, dann auf z ≥ zTurn beschnitten: die volle Umdrehung reicht sonst auch dahinter, wo die Regel (z − zFocus) + |x| gilt
    let hb = common(new oc.BRepPrimAPI_MakeRevol(front, new oc.gp_Ax1(new oc.gp_Pnt(0, 0, zF), new oc.gp_Dir(0, 1, 0)), 2 * Math.PI, false).Shape(), box(-B, -B, zTurn, B, B, B));
    if (opts.xTurn) hb = fuse(hb, box(-opts.xTurn, -hFlat, -Lx, opts.xTurn, hFlat, zTurn));
    else if (zF > 0) {   // hinter dem Fokus liegt nur dann ein Teil des Horns (z ≥ 0)
      const right = common(prism(side, [Lx, 0, -Lx]), box(0, -B, -B, B, B, zTurn));
      hb = fuse(fuse(hb, right), mirrorX(right));
    }
    return hb;
  }).reduce((x, y) => fuse(x, y)));
  // hinter dem Mundbogen steigt die Verlängerung des Seitenprofils weiter an; die Luft endet dort auf Mundhöhe, sonst schneidet sie den
  // Deckel über dem Stück Seitenwand an, das an den Ecken über den Mundbogen hinausreicht. Im Horn ist die Höhe ohnehin ≤ hMouth/2.
  const air = opts.deckOnly ? null : common(common(upright(planAir), heightBody([sideAir])), box(-B, -hMouth / 2, -B, B, hMouth / 2, B));
  if (!(t > 0)) return { body: common(air, upright(planToArc)), log };
  // Lamellen: aus der Luft genommen (auch für die Öffnung des Throat-Flanschs, durch die sie laufen)
  const channel = !air ? null : d.vanes?.ok ? vanePlanFaces(kit, d, log).reduce((a, face) => cut(a, upright(face)), air) : air;
  if (opts.airOnly) return { log, air: () => channel };

  // ── Außenkörper. Wandbänder einseitig nach außen (ein zweiseitiges Band ragte mit seiner Innenhälfte zwischen Mundbogen und Wandende als
  // 0,3–0,6 mm breiter Keil vor), je Seite aus den (gespiegelten) Kanten gebaut, nicht die Fläche gespiegelt (gespiegelte Flächen sind
  // umgekehrt orientiert). Die Wand läuft vom Throat weg: rechts davon ist außen. ──
  const wallOut = offsetSmooth([...wall, ext], t, log.versatz, new Set(), [...forms, null]);
  // Stirn der Seitenwand (rim.js): Strecke Mundkante M → Außenkante E, senkrecht zur Wand oder unter dem Winkel. Weg kommt nur das Stück
  // jenseits der Strecke (Viereck zwischen Innen- und Außenparallele, über den Mund hinaus); eine Halbebene durch M schnitte die Wand ein
  // zweites Mal, wo sie sich vor der Geraden krümmt (P1, Lₜ 400).
  const Er = mouthEdgeOuter(s, M, wallOut.startOf(s.Ls > LS_APP ? wall.length - 1 : wall.length) ?? wallOut.startOf(wall.length), t);
  const q = (P, u, v) => [P[0] + u * nrm[0] + v * dir[0], P[1] + u * nrm[1] + v * dir[1]], mx = ([x, z]) => [-x, z];
  const beyond = [q(M, -t, 0), M, Er, q(Er, t, 0), q(Er, t, B), q(M, -t, B)];
  // Draufsicht außen als eine ebene Fläche, ohne Vereinen: alles innerhalb der Außenparallele, weg kommt das Stück jenseits der Stirn (nur
  // außerhalb der Draufsicht bis zum Mundbogen) und zwischen den verlängerten Wänden jenseits des Mundbogens. Die Werkzeuge schneiden die
  // Ränder nur quer. Früher: Draufsicht bis zum Mundbogen und die Wandbänder je hochgezogen und in 3D vereint – die Prismen teilen die
  // Wandfläche, und das Vereinen lieferte bei Klothoide 150 still das Volumen 0 (gemessen 2026-12-12; ein Viertel der Schale fehlte, der
  // Körper war trotzdem gültig).
  const [S0, S1] = [wallOut.start, wallOut.end];
  // geschlossen wie planAir hinter dem Scheitel des Mundbogens: bei weiter Öffnung endet die Verlängerung der Wand davor (bis 2026-12-31 fehlte dort das
  // Stück des Deckels um die Achse, ab etwa 146°: Rippen endeten bis 25 mm vor dem Mund)
  const S2 = [S1[0], zFar], insideOuter = faceOfAny([...wallOut.edges, segment(S1, S2), segment(S2, mx(S2)), segment(mx(S2), mx(S1)), ...wallOut.edges.map(mir), segment(mx(S0), [-S0[0], -size]),
    segment([-S0[0], -size], [S0[0], -size]), segment([S0[0], -size], S0)]);
  const far = (P, side) => [P[0] + side * B * dir[0], P[1] + B * dir[1]];
  const pastArc = faceOfAny([arc, segment(mx(M), far(mx(M), -1)), segment(far(mx(M), -1), far(M, 1)), segment(far(M, 1), M)]);
  const pastRim = [polygon(beyond), polygon(beyond.map(mx).reverse())].map(f => cut(f, planToArc));
  const planFace = [...pastRim, pastArc].reduce((f, tool) => cut(f, tool), insideOuter);
  log.draufsichtFlaechen = kit.parts(planFace, "TopAbs_FACE").length;
  if (log.draufsichtFlaechen !== 1) throw new Error(`Draufsicht außen: ${log.draufsichtFlaechen} Flächen statt einer`);
  const planOuter = upright(planFace);
  // Außenprofil im Seitenriss: je Profilkante Punkt + t·Normale; Knick nur ohne Verrundung am Aufweitungsbeginn (Übergang 0: flach →
  // Aufweitung). Der Zug läuft in +z: rechts davon (u größer) ist außen.
  let outer2d = offsetSmooth(top, t, log.versatz, fillet ? new Set() : new Set([0]), top.map(e => e === rise.edge ? sideForm : bendFit && e === bendFit.edge ? fc : null));
  // runder Throat: Kehle außen ausgerundet (kehle.js) – ebenes Stück, Übergang, Versatz der Aufweitung dahinter, gerade verlängert
  const kx = outerCrease(d);
  if (kx) {
    const Lb = z1 - kx.zq;
    const off = z => { const q = kx.side.par(z); return [q.h + t * q.n, z - t * q.m * q.n]; }, n1 = 1 / len, end = [h1 + t * n1, z1 - t * slope * n1];
    // ein Zug: ebenes Stück ab w0 (deckStart, schalennaht.js), Übergang, Aufweitung – die Fläche darüber ist dort nicht geteilt; u nach Länge in z
    const w0 = Math.min(opts.deckStart?.w ?? kx.wq, kx.wq), ua = kx.wq - w0, ub = ua + kx.wb - kx.wq, uc = ub + Lb;
    const form = {
      P: u => u <= ua ? [kx.P, w0 + u] : u < ub ? [kx.at(w0 + u)[0], w0 + u] : u >= uc ? end : off(kx.zq + u - ub),
      D: u => { if (u <= ua) return [0, 1]; if (u < ub) return [kx.at(w0 + u)[1], 1]; const m = kx.side.par(kx.zq + u - ub).m; return [m, 1]; },
    };
    const fit = fitForm(form, 0, uc, EPS_FORM, { p0: [kx.P, w0], p1: end, t0: [0, 1], t1: [slope, 1], knots: [ua, ub].filter(u => u > 0) });
    const e0 = [kx.P, -size], e1 = [end[0] + E * slope / len, end[1] + E / len];
    outer2d = { start: e0, end: e1, edges: [segment(e0, [kx.P, w0]), fit.edge, segment(end, e1)] };
  }
  const [e0, e1] = [outer2d.start, outer2d.end];
  const sideOuter = [toSide(faceOfAny([segment([-e0[0], e0[1]], e0), ...outer2d.edges, segment(e1, [-e1[0], e1[1]]), ...outer2d.edges.map(mir)]))];
  // deck: für die Wandrippen (wandrippen.js) – Draufsicht außen, Höhenkörper außen und Höhenkörper zu einem Zug im Seitenriss (u, z) von a0
  // nach a1 (rechte Hälfte, gespiegelt geschlossen)
  const deck = {
    plan: planFace, outerHeight: () => heightBody(sideOuter, e0[0]),
    heightOf: (edges, a0, a1) => heightBody([toSide(faceOfAny([segment([-a0[0], a0[1]], a0), ...edges, segment(a1, [-a1[0], a1[1]]), ...edges.map(mir)]))], a0[0]),
  };
  if (opts.deckOnly) return { log, deck };
  const outer = common(common(planOuter, heightBody(sideOuter)), box(-B, -(hMouth / 2 + t), 0, B, hMouth / 2 + t, B));
  log.mundabschluss = { aufS: Er.isS ?? false };
  // air: Luft auch hinter dem Throat (Öffnung des Throat-Flanschs, flansch.js)
  return { body: cut(outer, channel), log, air: () => channel, deck };
}
