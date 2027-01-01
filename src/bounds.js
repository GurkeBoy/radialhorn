// Zahlenbereiche der Entwurfswerte: einzige Quelle für Regler (App.jsx, WallRibsCard.jsx, MantleRibsCard.jsx)
// und Prüfung beim Laden von Projektdateien und Einstellungen (project.js: checkDesignValue).
//
// Feste Bereiche (DESIGN_BOUNDS) gelten unverändert für Regler und Prüfung. Entwurfsabhängige Bereiche
// (DEPENDENT_BOUNDS) haben am Regler Grenzen aus dem übrigen Entwurf (z. B. L_MAX, Wandstärke, Rippendicke,
// Mundhöhe); hier stehen ihre festen Außengrenzen für die Prüfung – wo eine Seite am Regler fest ist, liest
// auch der Regler sie hier.

export const L_MAX = 1200;

/** Feste Bereiche [min, max], direkt für Regler und Prüfung. */
export const DESIGN_BOUNDS = {
  throatDiam: [10, 150],
  openingAngle: [60, 160],
  roundAngle: [10, 160],
  clothoidLength: [1, 150],
  arcRadius: [10, 1000],
  ovalHAngle: [2, 170],
  ovalVAngle: [2, 170],
  ovalHT: [0, 2],
  ovalVT: [0, 2],
  hypexT: [0, 2],
  filletR: [1, 1000],
  filletClothoidLength: [1, 600],
  dw: [10, 300],
  dh: [10, 250],
  rimAngle: [0, 80],
  ovalRimAngle: [0, 80],
  mouthFlangeT: [2, 40],
  mouthFlangeW: [3, 100],
  mouthHolesX: [2, 10],
  mouthHolesY: [2, 10],
  mouthHoles: [0, 24],
  mouthHoleAngle: [0, 180],
  mouthHoleD: [2, 12],
  mouthHoleEdge: [2, 80],
  mouthSinkD: [3, 25],
  flangeT: [2, 40],
  holeCount: [0, 12],
  holeD: [2, 20],
  ribThickness: [1, 20],
  ribLength: [5, 150],
  ribRootR: [0, 20],
  roundR: [0.5, 10],
  vaneCount: [1, 8],
  vaneThickness: [0.5, 10],
  vaneTipLength: [2, 40],
  vaneStages: [1, 3],
  vaneStageChannel: [5, 120],
  wallRibThickness: [1, 20],
  wallRibHeight: [1, 80],
  wallRibLongCount: [1, 9],
  wallRibSplitInto: [2, 5],
  wallRibSplitLength: [5, 400],
  wallRibCrossCount: [1, 12],
  wallRibFlankHeight: [1, 80],
  wallRibFlankLongCount: [1, 5],
  wallRibFlankCrossCount: [1, 12],
  wallRibCrossBossD: [4, 60],
  wallRibCrossBoreD: [0, 40],
  wallRibCrossBoreDepth: [1, 100],
  wallRibFlankBossD: [4, 60],
  wallRibFlankBoreD: [0, 40],
  wallRibFlankBoreDepth: [1, 100],
  wallRibLongRootR: [0, 20],
  wallRibCrossRootR: [0, 20],
  wallRibFlankRootR: [0, 20],
  wallE: [0.5, 200],
  wallRho: [300, 8000],
  wallLimit: [1, 20],
  simTemp: [-10, 40],
  "driver.Re": [1, 16],
  "driver.Le": [0, 1],
  "driver.Bl": [1, 40],
  "driver.mass": [0.1, 50],
  "driver.Cms": [1, 1000],
  "driver.Rms": [0.01, 20],
  "driver.Sd": [1, 500],
  "driver.Vtc": [0, 50],
  "driver.Atc": [0, 200],
  "driver.Vrc": [0, 2000],
};

/**
 * Entwurfsabhängige Werte: äußere Grenzen [min, max] unabhängig vom übrigen Entwurf (null = jede endliche Zahl).
 * Die engeren Regler-Grenzen hängen am aktuellen Entwurf oder an App-Aktionen (toggleRaumecke rechnet L um ±(dw/2 + dh) um,
 * applyWallAdvice setzt wandstaerke ab 0,5 mm, BossShort erhöht bossH über 100 mm); wo eine Seite am Regler fest ist, liest
 * auch der Regler sie aus dieser Tabelle.
 */
export const DEPENDENT_BOUNDS = {
  L: null,                         // toggleRaumecke schreibt ungeklemmt L ± (dw/2 + dh); der Kern klemmt L auf L_MAX + off
  roundL: [1, L_MAX],
  ovalL: [1, L_MAX],
  Lt: [0, L_MAX],
  roundLt: [0, L_MAX],
  ovalHLt: [0, L_MAX],
  ovalVLt: [0, L_MAX],
  wandstaerke: [0.5, 200],         // Regler [1, 100], applyWallAdvice empfiehlt ab ROUND_TO = 0,5 mm
  hMouth: [10, 600],
  ovalHMouth: [10, 800],
  ovalVMouth: [10, 800],
  boxCorner: [0, 800],
  flareZ: [1, L_MAX],
  morphLength: [1, L_MAX],
  mouthRoundR: [1, 600],
  edgeR: [1, 200],
  flangeD: [10, 1000],
  holeCircle: [5, 1000],
  holeAngle: [0, 360],
  ribEndRim: [0.4, 20],
  ribEndTip: [0.4, 20],
  ribHeadR: [0, 10],
  mouthFlangeR: [0, 1000],
  vaneStart: [0, 3000],
  vaneEnd: [0, 3000],
  vaneStageZ1: [0, L_MAX],
  vaneStageZ2: [0, L_MAX],
  vaneStageZ3: [0, L_MAX],
  wallRibCap: [1, 1000],
  wallRibLongStart: [0, L_MAX],
  wallRibLongEnd: [0, L_MAX],
  wallRibSplitZ: [0, L_MAX],
  wallRibCrossFrom: [0, L_MAX],
  wallRibCrossTo: [0, L_MAX],
  wallRibCrossBossH: [1, 200],     // Regler [1, 100], BossShort (bossHeightFor) kann > 100 mm setzen
  wallRibFlankLongStart: [0, L_MAX],
  wallRibFlankLongEnd: [0, L_MAX],
  wallRibFlankCrossFrom: [0, L_MAX],
  wallRibFlankCrossTo: [0, L_MAX],
  wallRibFlankBossH: [1, 200],
  wallRibCornerR: [0, 80],
  wallRibLongRampStart: [1, 3000],
  wallRibLongRampEnd: [1, 3000],
  wallRibCrossRampStart: [1, 3000],
  wallRibCrossRampEnd: [1, 3000],
  wallRibFlankLongRampStart: [1, 3000],
  wallRibFlankLongRampEnd: [1, 3000],
  wallRibFlankCrossRampStart: [1, 3000],
  wallRibFlankCrossRampEnd: [1, 3000],
  wallRibLongHeadR: [0, 10],
  wallRibCrossHeadR: [0, 10],
  wallRibFlankHeadR: [0, 10],
};

/** Feste Bereiche für Einträge in Listen (Knoten der Wandrippen, Längsrippen auf dem Mantel). */
export const LIST_ITEM_BOUNDS = {
  spokeAngle: [-180, 180],
  spokeLength: [2, 600],
  bossD: [4, 60],
  bossH: [1, 200],                 // Regler [1, 100], BossShort kann > 100 mm setzen
  boreD: [0, 40],
  boreDepth: [1, 100],
  mantleAngle: [-180, 180],
  mantleZ: [0, 3000],
  nodeS: [0, 3000],
};

/** Bereich [min, max] zu einem Entwurfsschlüssel (fest oder entwurfsabhängig), sonst null. */
export const boundsOf = key => DESIGN_BOUNDS[key] ?? DEPENDENT_BOUNDS[key] ?? null;

/** Liegt value im gültigen Bereich für key? Nicht-Zahlen und Schlüssel ohne Bereich bleiben unberührt (true). */
export function inBounds(key, value) {
  if (typeof value !== "number") return true;
  const b = boundsOf(key);
  return !b || (value >= b[0] && value <= b[1]);
}

/** { min, max } für Regler aus DESIGN_BOUNDS (oder LIST_ITEM_BOUNDS). */
export function sliderBounds(key) {
  const b = DESIGN_BOUNDS[key] ?? LIST_ITEM_BOUNDS[key];
  return { min: b[0], max: b[1] };
}
