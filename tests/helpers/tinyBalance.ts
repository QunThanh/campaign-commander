import type { Balance } from '../../src/core/packs/types.ts';

/** A complete balance.json for the tiny packs, which only have one unit class and two buildings. */
export const tinyBalance: Balance = {
  marchSpeed: { linh: 1 },
  jointAttackBonus: [0, 0, 0.05],
  attack: { linh: 1 },
  defence: { linh: 1.1 },
  buildings: { citadel: 'thanh', wall: 'thanh', moat: 'trai', barracks: 'trai', stable: 'trai', forge: 'trai', tower: 'trai', medic: 'trai', port: 'trai', farm: null },
  siegeClass: 'linh', regularClass: 'linh', levyClass: 'linh', cavalryClass: 'linh',
  combat: {
    eraLagPenalty: 0.12, stableBonus: 0.1, wallBonus: 0.35, moatBonus: 0.2, towerBonus: 0.05, defendStance: 1.25, attackStance: 0.7, militia: 1000, openMilitia: 500, capitalMilitia: 2500,
    luck: 0.12, jointMinMen: 1000, minMen: 300, breakUpMen: 20, captureMen: 21, wallDamageMin: 6, wallDamageMax: 60, wallDamagePerMan: 0.0035, menPerEngine: 500, bombardDamage: 5, bombardMax: 45, bombardRange: 2, wallRepair: 25, closeWinBonus: 1, shellMen: 0.0015, shellMilitia: 0.005, militiaRecovery: 0.1,
  },
  supply: {
    cutOffFirst: 0.04, cutOffStep: 0.02, cutOffMax: 0.12, surroundedPerProvince: 0.03, surroundedMax: 0.12, totalMax: 0.2,
  },
  peace: {
    capitalBase: 10, provinceBase: 2, perBuilding: 1, maxBuildings: 4, menPerPoint: 1000, capitalProgress: 0.5, demandAt: 0.8, normalPriceUpTo: 50,
    truceTurns: 10, ceasefireMin: 0.05, ceasefireMax: 0.95, ceasefireRetry: 3, chancePerPoint: 0.03, wearyAfter: 10, wearyPerTurn: 0,
  },
  difficulty: {
    easy: { garrison: 200, chieftainMen: 1000, power: 0.9 }, normal: { garrison: 600, chieftainMen: 1500, power: 1 },
    hard: { garrison: 1500, chieftainMen: 2500, power: 1.15 }, extreme: { garrison: 2500, chieftainMen: 3500, power: 1.25 },
  },
  chieftains: { minProvinces: 2, maxProvinces: 4, share: 0.6 },
  start: { capitalMen: 5000, otherMen: 3000, playerCorps: 3, largeCorps: 2, smallCorps: 1, largeFrom: 3, mixes: [[{ class: 'linh', lag: 0, share: 1 }]] },
  raise: { share: 0.5, foreignShare: 0.5, cavalryShare: 0.6, baseCorps: 3, provincesPerCorps: 3 },
  recovery: { perTurn: 0.2, medicPerTurn: 0.4, limit: 0.8 },
  cultureMix: 0.2,
  ranks: [{ name: 'Sĩ', wins: 2, bonus: 0.03 }, { name: 'Úy', wins: 5, bonus: 0.06 }, { name: 'Tá', wins: 10, bonus: 0.09 }, { name: 'Tướng', wins: 15, bonus: 0.12 }],
  construction: { thanh: { price: 1000, turns: 4, needs: null, tax: 0.2, growth: 0.0025, money: 0, coast: false }, trai: { price: 800, turns: 2, needs: null, tax: 0, growth: 0, money: 0, coast: false } },
  economy: {
    startMoney: 1500, taxPerThousand: 10, taxTurns: 5, tradePerFriend: 0.05, tradeMax: 0.2, growth: { plain: 0.005, hills: 0.004, mountain: 0.0025 }, desertion: 0.1, inflationAtWar: 1.5, inflationRate: 0.1, debtTurns: 5, campWage: 0.75, campPrice: 0.75, enginePrice: 120, moneyPerPoint: 300, seaWage: 2,
    wages: { linh: 35 }, prices: { linh: 150 },
  },
  taxLevels: { low: { rate: 0.7, stability: 5 }, normal: { rate: 1, stability: 2 }, high: { rate: 1.3, stability: -2 }, extreme: { rate: 1.6, stability: -5 } },
  stability: { riotAt: 50, guardMen: 1000, guard: 4, foreign: -3, assimilating: -1, warnTurns: 5, rebelShare: 0.15, rebelMin: 500, rebelMoney: 500, bankrupt: -15, ceded: 80, fought: 65, stormed: 50 },
  assimilation: { turns: 30, minShare: 0.2, costPerThousand: 5 },
  buildable: ['trai'], buildableOccupied: ['trai'], maxAllies: 5,
  relations: {
    start: 10, friend: 30, ally: 60, hatred: -60, driftTurns: 5, effortTurns: 30, maxEfforts: 2, improve: 2, provoke: -5,
    warTarget: -50, warFriends: -20, warHaters: 15, unjustWar: -10, landTaken: -20,
    allianceTurns: 35, allianceKept: 10, allianceBroken: -40, allianceBrokenOthers: -10, breakTruce: 5, allianceRetry: 5, renewBase: 0.5, renewPerPoint: 0.005, renewAsk: 0.5,
  },
  alliance: {
    base: 0.4, perPoint: 0.01, sameCulture: 0.2, otherCulture: -0.2, commonEnemy: 0.2, warOnFriend: -0.3, alliedWithHated: -0.3, weak: -0.15, weakBelow: 0.5,
    min: 0.05, max: 0.95,
  },
  vassals: {
    chanceFactor: 2, chanceMin: 0.05, chanceMax: 0.95, retry: 5, peaceShare: 0.5, tribute: 0.2, restlessTurns: 7,
    annexTurns: 5, annexAt: 60, annexPerPoint: 300, annexIncomeShare: 0.4,
    annexIncomeTurns: 8, allyTurns: 5, strengthAt: 0.8, serveTurns: 5, warnAgain: 2, agreeBase: 0.5, agreePerPoint: 0.01, agreeMax: 0.9,
  },
  vote: {
    base: 50, perOpinion: 0.5, culture: 15, religion: 10, stabilityFrom: 75, perStability: 0.4, peoplePerPoint: 3000, peopleMax: 15, capital: 15, passAt: 50,
    step: 10, stepPrice: 0.1, stepMost: 3, maxAdded: 20, spareTurns: 5, maxWishes: 3, warnTurns: 3,
  },
  calls: { base: 0.5, perPoint: 0.01, attacked: 0.2, hatesThem: 0.2, friendOfThem: -0.4, unjust: -0.15, busy: -0.2, outmatched: -0.2, min: 0.05, max: 0.95, refused: -15, retry: 5, joined: -20 },
  council: { base: 0.6, goodShare: 0.25, goodFrom: 0.5, nothing: -0.3, losing: 0.2, bled: 0.15, bledFrom: 0.3, hatesThem: -0.2, min: 0.05, max: 0.95, passAbove: 0.5, mostWeight: 0.5, splitAfter: 2, retry: 3 },
  tyranny: { justWar: 5, unjustWar: 15, perLandPercent: 4, calm: 0.5, resentedAt: 50, resentment: -2, warnAt: 75, punishedAt: 100, afterPeace: 20, restrainedAt: 80, chancePerPoint: 0.06, demandAt: 0.5 },
  tickets: { start: 2, most: 4, every: 5 },
  founding: { extra: 2, people: 30_000, buildings: ['thanh', 'trai'] },
  boons: { kho: { kind: 'money', value: 500, buildings: [] }, trai: { kind: 'build', value: 0.4, buildings: ['trai'] } },
};
