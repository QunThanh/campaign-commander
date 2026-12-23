/** A complete balance.json for the tiny packs, which only have one unit class and two buildings. */
export const tinyBalance = {
  marchSpeed: { linh: 1 },
  jointAttackBonus: [0, 0, 0.05],
  attack: { linh: 1 },
  defence: { linh: 1.1 },
  buildings: { wall: 'thanh', moat: 'trai', barracks: 'trai', stable: 'trai', granary: 'trai', tower: 'trai' },
  siegeClass: 'linh', regularClass: 'linh', levyClass: 'linh', cavalryClass: 'linh',
  combat: {
    eraLagPenalty: 0.12, stableBonus: 0.1, wallBonus: 0.35, moatBonus: 0.2, towerBonus: 0.05, defendStance: 1.25, attackStance: 0.7, militia: 1000, capitalMilitia: 2500,
    luck: 0.12, jointMinMen: 1000, minMen: 300, retreatMinMen: 400, wallDamageMin: 6, wallDamageMax: 60, wallDamagePerMan: 0.0035, siegeWallFactor: 2, siegeMinMen: 500, bombardDamage: 15, bombardMax: 45, bombardRange: 2, wallRepair: 25, closeWinBonus: 1,
  },
  supply: {
    cutOffFirst: 0.04, cutOffStep: 0.02, cutOffMax: 0.12, surroundedPerProvince: 0.03, surroundedMax: 0.12, totalMax: 0.2, granaryFactor: 0.5,
    playerSideCap: 9000, computerCap: 6000,
  },
  peace: {
    capitalBase: 10, provinceBase: 2, perBuilding: 1, maxBuildings: 4, menPerPoint: 1000, capitalProgress: 0.5, demandAt: 0.8, normalPriceUpTo: 50,
    truceTurns: 10, ceasefireMin: 0.05, ceasefireMax: 0.95, ceasefireRetry: 3,
  },
  difficulty: {
    easy: { garrison: 200, chieftainMen: 1000, power: 0.9 }, normal: { garrison: 600, chieftainMen: 1500, power: 1 },
    hard: { garrison: 1500, chieftainMen: 2500, power: 1.15 }, extreme: { garrison: 2500, chieftainMen: 3500, power: 1.25 },
  },
  chieftains: { minProvinces: 2, maxProvinces: 4, share: 0.6 },
  start: { capitalMen: 5000, otherMen: 3000, playerCorps: 3, largeCorps: 2, smallCorps: 1, largeFrom: 3, mixes: [[{ class: 'linh', lag: 0, share: 1 }]] },
  raise: {
    perTurn: 0.01, limit: 0.1, barracksFactor: 2, regrowth: 0.005, maxMen: 3000, cavalryShare: 0.2, stableShare: 0.6, siegeMen: 800, siegeFrom: 1000,
    baseCorps: 3, provincesPerCorps: 5,
  },
  ranks: [{ name: 'Sĩ', wins: 2, bonus: 0.03 }, { name: 'Úy', wins: 5, bonus: 0.06 }, { name: 'Tá', wins: 10, bonus: 0.09 }, { name: 'Tướng', wins: 15, bonus: 0.12 }],
  buildable: ['trai'], maxAllies: 2,
  relations: {
    start: 10, friend: 30, ally: 60, hatred: -60, driftTurns: 5, effortTurns: 30, maxEfforts: 2, improve: 2, provoke: -5,
    warTarget: -50, warFriends: -20, warHaters: 15, unjustWar: -10, landTaken: -20,
    allianceTurns: 35, allianceKept: 10, allianceBroken: -40, allianceBrokenOthers: -10, breakTruce: 5, allianceRetry: 5,
  },
  alliance: {
    base: 0.4, perPoint: 0.01, sameCulture: 0.2, otherCulture: -0.2, commonEnemy: 0.2, warOnFriend: -0.3, alliedWithHated: -0.3, weak: -0.15, weakBelow: 0.5,
    min: 0.05, max: 0.95,
  },
};
