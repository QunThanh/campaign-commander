// The computer plays every side, a simple one in place of the player, and prints the numbers used for balancing.
// Usage: npm run selfplay [-- <games per difficulty> [<campaign id> [vassals] [stories] [boons=<id>,<id>…] [found=<province>,<province>…]]]
// With `vassals` the player wins countries over as well; without it only the computer does.
// With `found` the player is a country of its own on that land, the capital first, in every game.
// With `stories` chance tells the player five stories before every game; `boons` gives the player exactly those advantages.
import path from 'node:path';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { fsSource } from '../electron/packFiles.ts';
import { bombardTargets } from '../src/core/bombard.ts';
import { assimilateEverywhere } from '../src/core/assimilation.ts';
import { annexOffer, annexProblem } from '../src/core/annex.ts';
import { callProblem } from '../src/core/calls.ts';
import { allianceProblem, applyCommand, realmCommand, realmProblem, type Command } from '../src/core/commands.ts';
import { alliesOf, enemiesOf, headOf, punishedIn, warBetween } from '../src/core/diplomacy.ts';
import { buildGraph } from '../src/core/graph.ts';
import { booksOf as treasuryOf, wagesOf } from '../src/core/economy.ts';
import { rankOf } from '../src/core/experience.ts';
import { attackable, heldByFriend, routeOf } from '../src/core/march.ts';
import { FOUNDED, type NewCountry } from '../src/core/founding.ts';
import { loadBundle } from '../src/core/packs/bundle.ts';
import { hasMaxCorps, roomIn } from '../src/core/recruit.ts';
import { loadCatalog } from '../src/core/packs/catalog.ts';
import { DIFFICULTIES, type Difficulty } from '../src/core/packs/types.ts';
import { canDeclareWar, demandProblem, provincesOf } from '../src/core/peace.ts';
import { borderingFactions, isFriend, isHated } from '../src/core/relations.ts';
import { endingWith, renewProblem } from '../src/core/renewal.ts';
import { resolveRules, type World } from '../src/core/rules.ts';
import { startGame } from '../src/core/setup.ts';
import { punishmentOf } from '../src/core/punish.ts';
import { holderOf, isSea, menOf, type Corps, type CorpsKind, type Demand, type GameState, type TurnEvent, type War } from '../src/core/state.ts';
import { boonsOf, chooseForMe, drawStories } from '../src/core/story.ts';
import { runTurn } from '../src/core/turn.ts';
import { bestDemand, bestTerms, taxFor } from '../packs/rules/co-ban/ai.ts';
import { affordable, buildingPlans, purses, RESERVE_TURNS, type Purse } from '../packs/rules/co-ban/lib/budget.ts';
import { answerTo, canWin, courted, openVotes } from '../packs/rules/co-ban/lib/court.ts';
import { strengthOf } from '../packs/rules/co-ban/peace.ts';
import { loadRuleModules } from './lib/ruleModules.ts';

const GAMES = Number(process.argv[2] ?? 30);
const CAMPAIGN = process.argv[3];
const OPTIONS = process.argv.slice(4);
const HAS_COURT = OPTIONS.includes('vassals');
const HAS_STORIES = OPTIONS.includes('stories');
const BOONS = OPTIONS.find((option) => option.startsWith('boons='))?.slice('boons='.length).split(',') ?? [];
const LAND = OPTIONS.find((option) => option.startsWith('found='))?.slice('found='.length).split(',') ?? [];
const unknown = OPTIONS.filter((option) => !['vassals', 'stories'].includes(option) && !option.startsWith('boons=') && !option.startsWith('found='));
if (unknown.length > 0) throw new Error(`Unknown: ${unknown.join(', ')}`);
const MAX_TURNS = 400;
/** A game in which no province changed its owner for this long is not going anywhere. */
const STUCK_AFTER = 60;
const packs = path.resolve(import.meta.dirname, '../packs');

/** The campaign that was asked for, or the first one. */
async function loadWorld(): Promise<World> {
  const source = fsSource(packs);
  const catalog = await loadCatalog(source);
  const id = CAMPAIGN ?? [...catalog.packs.campaigns.keys()][0] ?? '';
  const { bundle, issues } = await loadBundle(source, catalog, id);
  const { rules, issues: ruleIssues } = resolveRules(bundle?.rulesDirs ?? [], await loadRuleModules(packs));
  if (!bundle || !rules) throw new Error([...issues, ...ruleIssues].map((issue) => `${issue.file} ${issue.path}: ${issue.message}`).join('\n'));
  return { bundle, graph: buildGraph(bundle.map), rules };
}

// ---------- The simple player ----------

/** How many times stronger than the defence it wants to be. */
const ENOUGH = 1.15;
const FIT_FOR_BATTLE = 2500;
/** A corps with this share of its men may start another war. */
const RESTED = 0.7;
/** Wages take no more than this share of its income after it has raised a corps. */
const WAGE_SHARE = 0.9;
/** Men it must be able to raise in a province before it does, and the men it gives to a corps with engines. */
const WORTH_A_CORPS = 2500;
const SIEGE_MEN = 2500;
/** It does not call up fewer men than this to fill up a corps. */
const WORTH_FILLING = 300;
/** Tickets it keeps for more important things than feelings. */
const KEPT_TICKETS = 1;

const neighboursOf = (w: World, province: number): number[] => w.graph.neighbours[province] ?? [];

/** Turns one position into the next by sending commands, exactly as the interface will. */
class Player {
  readonly w: World;
  s: GameState;
  private goal: number | undefined;
  readonly events: TurnEvent[] = [];

  constructor(w: World, s: GameState) {
    this.w = w;
    this.s = s;
  }

  send(command: Command): boolean {
    const { state, events, problem } = applyCommand(this.w, this.s, command);
    this.s = state;
    this.events.push(...events);
    return problem === null;
  }

  makePeace(): void {
    for (const enemy of enemiesOf(this.s, this.s.player)) {
      const war = warBetween(this.s, this.s.player, enemy);
      // Whoever is punished may not demand anything.
      if (!war || punishedIn(war) === this.s.player) continue;
      const own = this.demandOf(war);
      const demand = { ...own, shares: this.w.rules.ai.shares(this.w, this.s, war, this.s.player, own) };
      // Land that does not touch the player's cannot be demanded; a war that is won completely ends all the same.
      const isOver = this.w.rules.peace.score(this.w, this.s, war, this.s.player).progress >= 1;
      if ([own, ...demand.shares].some(({ provinces }) => provinces.length > 0) || isOver) this.send({ type: 'demandPeace', from: enemy, demand });
    }
  }

  /** All the land there is, or else obedience and what the other half of the points buys. */
  demandOf(war: War): Demand {
    const { w, s } = this;
    const land = bestDemand(w, s, war, s.player);
    const loser = war.sides[0] === s.player ? war.sides[1] : war.sides[0];
    const isAll = land.provinces.length === s.owner.filter((owner) => owner === loser + 1).length;
    if (!HAS_COURT || isAll || demandProblem(w, s, war, s.player, { provinces: [], men: 0, money: 0, vassal: true }) !== null) return land;
    return bestDemand(w, s, war, s.player, true);
  }

  /** Comes whenever an ally calls, but not against a tyrant, and calls its own when somebody attacks it. */
  answerCalls(): void {
    for (const { from, on } of [...this.s.calls]) this.send({ type: 'answerCall', from, on, accept: punishmentOf(this.s, { from, on }) === undefined });
    for (const { sides: [by, on], since } of [...this.s.wars]) if (HAS_COURT && on === this.s.player && since >= this.s.turn - 1) this.send({ type: 'callAllies', on: by, allies: this.willing(by) });
  }

  /** Allies that can be called to a war against a country, before it is declared or while it goes on. */
  willing(on: number): number[] {
    const { w, s } = this;
    return alliesOf(s, s.player).filter((ally) => callProblem(w, s, s.player, ally, on, !warBetween(s, s.player, on)) === null);
  }

  /** Works on one country it could win over, asks those that are ready, and buys what it can pay for. */
  court(): void {
    const { player } = this.s;
    const isImproving = this.s.efforts.some(({ from, kind }) => from === player && kind === 'improve');
    const target = isImproving || !this.hasSpareTicket() ? undefined : this.friendToBe();
    if (target !== undefined) this.send({ type: 'effort', on: target, kind: 'improve' });
    this.s.factions.forEach((faction, other) => {
      const isWeaker = () => strengthOf(this.w, this.s, other) < strengthOf(this.w, this.s, player);
      if (faction.kind === 'major' && allianceProblem(this.w, this.s, other) === null && isWeaker()) this.send({ type: 'offerAlliance', to: other });
      if (realmProblem(this.w, this.s, 'askVassal', other) === null && enemiesOf(this.s, other).length === 0) this.send(realmCommand('askVassal', other));
      const provinces = provincesOf(this.s, other);
      if (annexProblem(this.w, this.s, player, other) !== null) return;
      const { total, turns, missing } = annexOffer(this.w, this.s, player, other, provinces);
      const { money, income, wages } = this.purse();
      const left = money + turns * (income - wages) - total - wages * RESERVE_TURNS;
      if (missing === 0 && canWin(this.w, this.s, player, other, left)) this.send({ type: 'annex', of: other, provinces });
    });
  }

  /** Vassals and chieftains first, then the strongest neighbour that is weaker than itself. */
  friendToBe(): number | undefined {
    const { w, s } = this;
    const [ready] = courted(w, s, s.player);
    if (ready !== undefined) return ready;
    const mine = strengthOf(w, s, s.player);
    return borderingFactions(w, s, s.player)
      .filter((other) => s.factions[other]?.kind === 'major' && s.factions[other]?.lord === null && !isHated(w, s, s.player, other) && !alliesOf(s, s.player).includes(other) && strengthOf(w, s, other) < mine)
      .sort((a, b) => strengthOf(w, s, b) - strengthOf(w, s, a) || a - b)[0];
  }

  /** Whether it has more tickets than it keeps back. */
  hasSpareTicket(): boolean {
    return (this.s.factions[this.s.player]?.tickets ?? 0) > KEPT_TICKETS;
  }

  /** Wins over provinces that have voted against it, as the computer would in its place. */
  answerVotes(): void {
    const { player } = this.s;
    const wages = wagesOf(this.w, this.s)[player] ?? 0;
    for (const { of } of this.s.ballots.filter(({ by }) => by === player)) {
      const now = () => this.s.ballots.find((ballot) => ballot.by === player && ballot.of === of);
      const first = now();
      for (const vote of first ? openVotes(this.w, this.s, first) : []) {
        const ballot = now();
        const type = ballot && answerTo(this.w, this.s, ballot, vote, wages);
        if (type) this.send({ type, province: vote.province });
      }
    }
  }

  /** Goes on with its alliances, and with a peace when that costs nothing. */
  renew(): void {
    const { player } = this.s;
    for (const { kind, with: other } of endingWith(this.s, player)) {
      const isOffered = this.s.renewals.some(({ by }) => by === other);
      if ((kind === 'alliance' || isOffered) && renewProblem(this.w, this.s, player, other) === null) this.send({ type: 'renew', with: other });
    }
  }

  /** Nothing can be won while it is punished, so it wants out: it offers the land it is behind by, and a white peace when there is none to give. */
  submit(): void {
    const { player } = this.s;
    for (const war of [...this.s.wars].filter((one) => punishedIn(one) === player)) {
      const terms = bestTerms(this.w, this.s, war, player, true);
      this.send(terms ? { type: 'negotiate', to: war.sides[0], terms } : { type: 'proposeCeasefire', to: war.sides[0] });
    }
  }

  /** A country without an army left takes any peace, and asks every enemy for a white one while it has tickets. */
  giveUp(): void {
    const men = this.s.corps.filter((corps) => corps.faction === this.s.player).reduce((sum, corps) => sum + menOf(corps), 0);
    if (men >= FIT_FOR_BATTLE) return;
    for (const { from } of [...this.s.peaceOffers]) this.send({ type: 'answerCeasefire', from, accept: true });
    for (const enemy of enemiesOf(this.s, this.s.player)) this.send({ type: 'proposeCeasefire', to: enemy });
  }

  /** Neighbours it could fight, the weakest first, without those stronger than itself while there are others. */
  prey(): number[] {
    const { w, s } = this;
    const around = new Set(s.owner.flatMap((_, province) => (holderOf(s, province) === s.player + 1 ? neighboursOf(w, province).map((next) => holderOf(s, next) - 1) : [])));
    const mine = strengthOf(w, s, s.player);
    const strength = new Map([...around].filter((faction) => faction >= 0 && canDeclareWar(s, s.player, faction)).map((faction) => [faction, strengthOf(w, s, faction)]));
    const all = [...strength.keys()].sort((a, b) => (strength.get(a) ?? 0) - (strength.get(b) ?? 0) || a - b);
    const weaker = all.filter((faction) => (strength.get(faction) ?? 0) <= mine);
    return weaker.length > 0 ? weaker : all.slice(0, 1);
  }

  /** Works towards a reason for the next wars while the current one goes on. */
  provoke(): void {
    const isSpared = (on: number) => isHated(this.w, this.s, this.s.player, on) || (HAS_COURT && isFriend(this.w, this.s, this.s.player, on));
    const isBusy = this.s.efforts.some(({ from, kind }) => from === this.s.player && kind === 'provoke');
    if (isBusy || !this.hasSpareTicket()) return;
    // One at a time: tickets are few.
    this.prey().some((on) => !isSpared(on) && this.send({ type: 'effort', on, kind: 'provoke' }));
  }

  /** One war at a time, unless its army cannot reach the enemy; only with a reason, against the weakest first. */
  pickEnemy(): void {
    const { w, s } = this;
    const wars = enemiesOf(s, s.player).length;
    const army = s.corps.filter((corps) => corps.faction === s.player && !corps.engaged);
    const isIdle = this.goal === undefined && army.length > 0 && army.every((corps) => menOf(corps) >= RESTED * corps.full);
    if (wars > 2 || (wars > 0 && !isIdle)) return;
    const target = this.prey().find((faction) => isHated(w, s, s.player, faction));
    if (target !== undefined) this.send({ type: 'declareWar', on: target, call: HAS_COURT ? this.willing(target) : [] });
  }

  /** Corps too weak for a battle of their own join each other where they stand. */
  merge(): void {
    const weak = this.s.corps.filter((corps) => corps.faction === this.s.player && !corps.engaged && corps.engines === 0 && menOf(corps) < FIT_FOR_BATTLE);
    for (const corps of weak) {
      const mate = weak.find((other) => other.id < corps.id && other.at === corps.at);
      if (mate) this.send({ type: 'order', corps: corps.id, order: { type: 'merge', into: mate.id } });
    }
  }

  purse(): Purse {
    return purses(this.w, this.s)[this.s.player] ?? { income: 0, wages: 0, money: 0 };
  }

  /** The men a province can give now and the country can feed later. */
  recruits(province: number, purse: Purse, kind: CorpsKind = 'infantry'): number {
    return this.isHome(province) ? affordable(this.w, this.s, purse, province, kind, WAGE_SHARE) : 0;
  }

  /** Builds what the computer would build in its place. */
  build(): void {
    for (const plan of buildingPlans(this.w, this.s, this.s.player, this.purse())) this.send({ type: 'build', ...plan });
  }

  /** Taxes as the computer would set them, and foreign provinces assimilated when there is money for it. */
  govern(): void {
    const { s } = this;
    const level = taxFor(enemiesOf(s, s.player).length > 0, Math.min(...s.stability.filter((_, province) => this.isHome(province))));
    if (level !== s.factions[s.player]?.taxLevel) this.send({ type: 'setTax', level });
    const { cost } = assimilateEverywhere(this.w, this.s, this.s.player);
    const { money, wages } = this.purse();
    if (cost > 0 && money >= wages * RESERVE_TURNS + cost) this.send({ type: 'assimilateAll' });
  }

  /** Heeds the warning that the treasury will be below nothing: the smallest corps go home until it is not. */
  cutBack(): void {
    const free = this.s.corps.filter((corps) => corps.faction === this.s.player && !corps.engaged && corps.engines === 0).sort((a, b) => menOf(a) - menOf(b) || a.id - b.id);
    for (const { id } of free) {
      if (!treasuryOf(this.w, this.s, this.s.player).isShort) return;
      this.send({ type: 'disband', corps: id });
    }
  }

  /** Corps at home that lack men get them before a new one is raised. */
  fillUp(): void {
    for (const corps of this.s.corps.filter(({ faction, engaged }) => faction === this.s.player && !engaged)) {
      if (roomIn(corps) < WORTH_FILLING || !this.isHome(corps.at)) continue;
      const men = affordable(this.w, this.s, this.purse(), corps.at, 'infantry', WAGE_SHARE, roomIn(corps));
      if (men >= WORTH_FILLING) this.send({ type: 'reinforce', corps: corps.id, kind: 'infantry', men });
    }
  }

  /** With as many corps as the land allows and people still waiting, the two smallest corps become one. */
  makeRoom(): void {
    const { w, s } = this;
    if (!hasMaxCorps(w, s, s.player)) return;
    const purse = this.purse();
    if (!s.owner.some((_, province) => this.recruits(province, purse) >= WORTH_A_CORPS)) return;
    const free = s.corps.filter((corps) => corps.faction === s.player && !corps.engaged && corps.engines === 0 && corps.order?.type !== 'merge');
    const [small, mate] = free.sort((a, b) => menOf(a) - menOf(b) || a.id - b.id);
    if (!small || !mate) return;
    if (small.at === mate.at) {
      this.send({ type: 'order', corps: small.id, order: { type: 'merge', into: mate.id } });
      return;
    }
    if (this.send({ type: 'order', corps: small.id, order: { type: 'move', to: mate.at } })) this.send({ type: 'order', corps: mate.id, order: { type: 'defend' } });
  }

  hasEngines(): boolean {
    return this.s.corps.some((corps) => corps.faction === this.s.player && corps.engines > 0);
  }

  /** Fires at the goal, or at any wall in reach. */
  batter(corps: Corps, goal?: number): boolean {
    const targets = bombardTargets(this.w, this.s, corps);
    const to = goal !== undefined && targets.includes(goal) ? goal : targets[0];
    return to !== undefined && this.send({ type: 'order', corps: corps.id, order: { type: 'bombard', to } });
  }

  /** Provinces give a corps when they have enough people for one, those with the most first. One with a forge gives engines when there are none. */
  recruit(): void {
    const places = this.s.owner.map((_, province) => ({ province, men: this.isHome(province) ? this.w.rules.recruit.available(this.w, this.s, province) : 0 }));
    places.sort((a, b) => b.men - a.men || a.province - b.province).forEach(({ province, men: people }) => {
      if (people < WORTH_A_CORPS || hasMaxCorps(this.w, this.s, this.s.player)) return;
      const needsEngines = !this.hasEngines() && this.s.buildings[province]?.includes(this.w.bundle.balance.buildings.forge);
      const men = this.recruits(province, this.purse(), needsEngines ? 'siege' : 'infantry');
      if (men < WORTH_A_CORPS) return;
      this.send({ type: 'raise', province, kind: needsEngines ? 'siege' : 'infantry', men: needsEngines ? Math.min(men, SIEGE_MEN) : men });
    });
  }

  /** Land of the enemy closest to defeat first, its capital before the rest, unowned land last; the best odds among equals. Kept until it falls, gets too strong or something better opens. */
  chooseGoal(army: Corps[]): number | undefined {
    const { w, s } = this;
    const border = new Set(s.owner.flatMap((_, province) => (heldByFriend(s, s.player, province) ? neighboursOf(w, province).filter((next) => attackable(s, s.player, next)) : [])));
    const odds = (province: number) => w.rules.combat.attackPower(w, s, army, province) / Math.max(1, w.rules.combat.defencePower(w, s, province, [s.player]));
    // The war that is closest to its end comes first, so that two enemies do not keep the army running between them.
    const progress = (enemy: number) => {
      const war = warBetween(s, s.player, enemy);
      return war ? w.rules.peace.score(w, s, war, s.player).progress : 0;
    };
    const worth = (province: number) => {
      const holder = holderOf(s, province);
      if (holder === 0) return 0;
      return 1 + 10 * progress(holder - 1) + (s.factions[holder - 1]?.capital === province ? 1 : 0);
    };
    const canReach = (province: number) => army.some((corps) => routeOf(w, s, corps, province) !== null);
    const possible = [...border].filter((province) => odds(province) > ENOUGH && canReach(province));
    const best = Math.max(...possible.map(worth));
    if (this.goal !== undefined && possible.includes(this.goal) && worth(this.goal) === best) return this.goal;
    return possible.filter((province) => worth(province) === best).sort((a, b) => odds(b) - odds(a) || a - b)[0];
  }

  /** Land the player owns and holds: the only place where corps are raised and recover. */
  isHome(province: number): boolean {
    return this.s.owner[province] === this.s.player + 1 && holderOf(this.s, province) === this.s.player + 1;
  }

  /** Corps that are worn out or have nothing to do go home. */
  recover(corps: Corps): void {
    const { w, s } = this;
    const isCutOff = w.rules.supply.strain(w, s, corps)?.cutOff ?? false;
    const { capital } = s.factions[s.player] ?? {};
    if (isCutOff && capital !== undefined && this.send({ type: 'order', corps: corps.id, order: { type: 'move', to: capital } })) return;
    const { order } = corps;
    if (order?.type === 'move' && this.isHome(order.to)) return;
    if (this.isHome(corps.at) && w.rules.recruit.isOpen(w, s, corps.at)) return;
    const homes = s.owner.flatMap((_, province) => (this.isHome(province) && w.rules.recruit.isOpen(w, s, province) ? [province] : []));
    homes.sort((a, b) => w.graph.km(corps.at, a) - w.graph.km(corps.at, b) || a - b)
      .some((to) => this.send({ type: 'order', corps: corps.id, order: { type: 'move', to } }));
  }

  command(): void {
    const { w } = this;
    const mine = this.s.corps.filter((corps) => corps.faction === this.s.player && !corps.engaged);
    const army = mine.filter((corps) => menOf(corps) >= FIT_FOR_BATTLE && corps.engines === 0);
    for (const corps of mine) if (!army.includes(corps) && !(this.isHome(corps.at) && this.batter(corps))) this.recover(corps);
    this.goal = army.length > 0 ? this.chooseGoal(army) : undefined;
    const { goal } = this;
    if (goal === undefined) {
      for (const corps of army) if (!this.batter(corps)) this.recover(corps);
      return;
    }
    const near = army.filter((corps) => corps.at === goal || neighboursOf(w, corps.at).includes(goal));
    const strongEnough = near.length > 0 && w.rules.combat.attackPower(w, this.s, near, goal) > ENOUGH * w.rules.combat.defencePower(w, this.s, goal, [this.s.player]);
    const camps = neighboursOf(w, goal).filter((province) => heldByFriend(this.s, this.s.player, province));
    for (const corps of army) {
      const isNear = near.includes(corps);
      if (isNear && strongEnough) this.send({ type: 'order', corps: corps.id, order: { type: 'attack', to: goal } });
      if (isNear && !strongEnough && !this.batter(corps, goal)) this.send({ type: 'order', corps: corps.id, order: { type: 'defend' } });
      if (!isNear) camps.some((to) => this.send({ type: 'order', corps: corps.id, order: { type: 'move', to } }));
    }
  }

  play(): void {
    this.makePeace();
    if (this.s.outcome) return;
    this.answerCalls();
    this.submit();
    this.giveUp();
    if (HAS_COURT) {
      this.answerVotes();
      this.renew();
    }
    this.pickEnemy();
    if (HAS_COURT) this.court();
    if (this.s.outcome) return;
    this.provoke();
    this.govern();
    this.cutBack();
    // At war corps come first, like for the computer.
    const isAtWar = enemiesOf(this.s, this.s.player).length > 0;
    if (!isAtWar) this.build();
    this.fillUp();
    this.recruit();
    if (isAtWar) this.build();
    this.command();
    this.merge();
    this.makeRoom();
    const { state, events } = runTurn(this.w, this.s);
    this.s = state;
    this.events.push(...events);
  }
}

// ---------- Checks and numbers ----------

function broken(w: World, s: GameState): string | null {
  const { provinces, seas } = w.bundle.map;
  const places = provinces.length + seas.length;
  for (const corps of s.corps) {
    const name = `corps ${corps.id} of ${s.factions[corps.faction]?.name}`;
    if (!corps.units.every((unit) => Number.isInteger(unit.men) && unit.men >= 0)) return `${name} has impossible men`;
    if (menOf(corps) === 0) return `${name} has no men`;
    if (!(corps.at >= 0 && corps.at < places)) return `${name} is nowhere`;
    if (!s.factions[corps.faction]?.alive) return `${name} belongs to a dead faction`;
  }
  if (!s.stability.every((one) => one >= 0 && one <= 100)) return 'impossible stability';
  const isWhole = (shares: Record<string, number>) => Math.abs(Object.values(shares).reduce((sum, share) => sum + share, 0) - 1) < 0.001;
  if (w.bundle.campaign.cultures.length > 0 && !s.cultures.every(isWhole)) return 'cultures that do not add up';
  // Money may be owed, but only in whole coins.
  if (!s.factions.every(({ money }) => Number.isInteger(money))) return 'impossible money';
  if (!s.militiaLost.every((share) => share >= 0 && share <= 1)) return 'impossible militia';
  const numbers = [...s.wall, ...s.garrison, ...s.people];
  return numbers.every((n) => Number.isFinite(n) && n >= 0) ? null : 'impossible wall, garrison or people';
}

interface Conquest { size: number; turns: number; taken: number }
interface Result { outcome: 'won' | 'lost' | 'late' | 'stuck'; turns: number; conquests: Conquest[]; attacked: number; end: string; game: number; ranks: { player: number[]; computer: number[] }; books: Books[]; deserted: Sides; bankrupt: Sides; seceded: { player: number; computer: number }; landings: number; seaFights: number; longestIdle: number; realm: Record<RealmCount, Sides>; talks: Record<TalkCount, Sides>; largest: Largest[]; rivalries: Rivalry[]; joined: number; punished: Punished; lengths: { player: number[]; computer: number[] } }
/** Turns in which others went to war together against the player, how often that happened to the computer, and whether the player lost the game soon after one. */
interface Punished { player: number[]; computer: number; ruined: number }
/** Turns after a punishment that count as its consequence. */
const SOON = 35;

interface Sides { player: number; computer: number }
/** Countries that became vassals, that were annexed, purchases that failed, and vassals that left. */
const REALM_COUNTS = ['sworn', 'annexed', 'annexStopped', 'vassalLeft'] as const;
type RealmCount = (typeof REALM_COUNTS)[number];
/** What the tickets were used for and what came of it. `ticketTurns` counts lords every turn, `tickets` what they had left then. */
const TALK_COUNTS = ['tickets', 'ticketTurns', 'joined', 'against', 'paid', 'pledged', 'pledgeBroken', 'leftStrong', 'leftCold', 'ceasefire', 'settled', 'renewed', 'joinedWar', 'callRefused', 'councils', 'councilsFailed', 'splitOff'] as const;
type TalkCount = (typeof TALK_COUNTS)[number];

/** What an event adds to the counts, for whom. A peace of the player counts as the player's. */
function talksOf(event: TurnEvent, player: number): [TalkCount, number, number][] {
  const isOf = (...sides: number[]) => (sides.includes(player) ? player : (sides[0] ?? -1));
  switch (event.type) {
    case 'voted': return [['joined', event.by, event.joined.length], ['against', event.by, event.against.length]];
    case 'persuaded': return [[event.how, event.by, 1]];
    case 'pledgeBroken': return [['pledgeBroken', event.by, 1]];
    case 'vassalLeft': {
      if (event.why === 'strong') return [['leftStrong', event.lord, 1]];
      return event.why === 'cold' ? [['leftCold', event.lord, 1]] : [];
    }
    // Wars that end because a country obeys somebody now are no peace that was asked for.
    case 'ceasefire': return [['ceasefire', isOf(...event.sides), 1]];
    case 'settled': return [['settled', isOf(event.by, event.with), 1]];
    case 'renewed': return event.accepted ? [['renewed', isOf(event.by, event.with), 1]] : [];
    case 'joinedWar': case 'callRefused': return [[event.type, event.by, 1]];
    case 'council': return [['councils', event.by, 1], ['councilsFailed', event.by, Number(!event.passed)]];
    case 'splitOff': return [['splitOff', event.from, 1]];
    default: return [];
  }
}
/** The share of the map that the largest country of the computer holds, alone and with its vassals. Vassals of the player do not count. */
interface Largest { turn: number; share: number; realm: number }
/** A war between two countries of the computer: which side owned land of the other when it was over, and how long it took. */
interface Rivalry { turns: number; result: 'won' | 'lost' | 'even' }
const LARGEST_TURNS = [100, 200];

/** What a lord has at one of the turns that are looked at. */
interface Books { turn: number; isPlayer: boolean; saved: number; men: number; income: number; wageShare: number }
const BOOK_TURNS = [50, 100, 150];

function booksOf(w: World, s: GameState): Books[] {
  const men = s.factions.map(() => 0);
  for (const corps of s.corps) men[corps.faction] = (men[corps.faction] ?? 0) + menOf(corps);
  return purses(w, s).flatMap(({ income, wages, money }, i) =>
    (s.factions[i]?.alive && s.factions[i]?.kind === 'major' && income > 0
      ? [{ turn: s.turn, isPlayer: i === s.player, saved: money / income, men: men[i] ?? 0, income, wageShare: wages / income }]
      : []));
}

function largestOf(s: GameState): Largest {
  const sizes = s.factions.map(() => 0);
  const realms = s.factions.map(() => 0);
  const add = (list: number[], faction: number) => { if (faction !== s.player) list[faction] = (list[faction] ?? 0) + 1; };
  for (const owner of s.owner) {
    if (owner === 0) continue;
    if (headOf(s, owner - 1) !== s.player) add(sizes, owner - 1);
    add(realms, headOf(s, owner - 1));
  }
  return { turn: s.turn, share: Math.max(...sizes) / s.owner.length, realm: Math.max(...realms) / s.owner.length };
}

/** Follows the wars between countries of the computer from one turn to the next. */
class Rivalries {
  private readonly open: { by: number; on: number; since: number; land: number[] }[] = [];
  readonly over: Rivalry[] = [];

  begin(s: GameState, by: number, on: number, land: readonly number[]): void {
    this.open.push({ by, on, since: s.turn, land: [...land] });
  }

  /** Looks for wars that are over. Land counts for whoever owns more of what was the other's; what went to vassals and allies does not count, so there were at least so many. */
  update(s: GameState): void {
    for (const war of this.open.filter(({ by, on }) => !warBetween(s, by, on))) {
      this.open.splice(this.open.indexOf(war), 1);
      const taken = (by: number, from: number) => s.owner.filter((owner, province) => owner === by + 1 && war.land[province] === from + 1).length;
      const lead = taken(war.by, war.on) - taken(war.on, war.by);
      this.over.push({ turns: s.turn - war.since, result: lead > 0 ? 'won' : lead < 0 ? 'lost' : 'even' });
    }
  }
}

/** One line about a position, to see why a game got stuck. */
function describe(w: World, s: GameState): string {
  const side = (faction: number) => {
    const land = s.owner.filter((owner) => owner === faction + 1).length;
    const corps = s.corps.filter((one) => one.faction === faction);
    const men = corps.map((one) => `${menOf(one)}${w.rules.supply.strain(w, s, one)?.cutOff ? ' (đứt lương)' : ''}`);
    return `${s.factions[faction]?.name} ${land} tỉnh, quân ${men.join(' + ') || 'không còn'}`;
  };
  return `${side(s.player)}; đánh với ${enemiesOf(s, s.player).map(side).join('; ') || 'không ai'}`;
}

/** What the player begins with: the boons asked for, or those of five stories answered by chance. */
function advantages({ bundle: { balance, stories } }: World, player: string, seed: number): string[] {
  const wrong = BOONS.filter((id) => !balance.boons[id]);
  if (wrong.length > 0) throw new Error(`No such boon: ${wrong.join(', ')}`);
  if (!HAS_STORIES || !stories) return BOONS;
  return [...BOONS, ...boonsOf(stories, chooseForMe(drawStories(stories, player, seed), [], seed))];
}

/** The country that `found` asks for. How it looks plays no part. */
const NEW_COUNTRY: NewCountry = { name: 'Nước mới', king: 'Vua mới', color: '#ef8577', flag: { design: '', emblem: null, second: '#000000', ink: '#000000' }, replaces: null, land: LAND };

function playGame(w: World, player: string, difficulty: Difficulty, seed: number): Omit<Result, 'game'> {
  const game = new Player(w, startGame(w, { player, difficulty, seed, boons: advantages(w, player, seed), ...(LAND.length > 0 ? { founding: NEW_COUNTRY } : {}) }));
  /** War by enemy: its size and the turn the war began. */
  const wars = new Map<number, { size: number; turn: number }>();
  const conquests: Conquest[] = [];
  let lastChange = 0;
  let attacked = 0;
  /** Corps by rank, counted every turn. */
  const ranks = { player: [] as number[], computer: [] as number[] };
  const books: Books[] = [];
  const deserted = { player: 0, computer: 0 };
  const bankrupt = { player: 0, computer: 0 };
  /** Countries founded by rebels, by who lost the land. */
  const seceded = { player: 0, computer: 0 };
  /** Landings of the computer, fights at sea, and the most turns one of its corps was at sea without any fight. */
  let [landings, seaFights, longestIdle] = [0, 0, 0];
  const afloat = new Map<number, number>();
  const realm: Result['realm'] = { sworn: { player: 0, computer: 0 }, annexed: { player: 0, computer: 0 }, annexStopped: { player: 0, computer: 0 }, vassalLeft: { player: 0, computer: 0 } };
  const talks = Object.fromEntries(TALK_COUNTS.map((count) => [count, { player: 0, computer: 0 }])) as Result['talks'];
  const largest: Largest[] = [];
  const rivalries = new Rivalries();
  /** How often an ally came to a war between two countries of the computer. */
  let joined = 0;
  const punished: Punished = { player: [], computer: 0, ruined: 0 };
  /** How many turns the wars have taken, those of the player and the others, also those the game ended in. */
  const lengths: Result['lengths'] = { player: [], computer: [] };
  let open: War[] = [];
  const close = (left: readonly War[]) => {
    const isOpen = (war: War) => left.some(({ sides, since }) => since === war.since && sides[0] === war.sides[0] && sides[1] === war.sides[1]);
    for (const war of open) if (!isOpen(war)) lengths[war.sides.includes(game.s.player) ? 'player' : 'computer'].push(game.s.turn - war.since);
    open = [...left];
  };
  while (!game.s.outcome && game.s.turn <= MAX_TURNS) {
    const { turn } = game.s;
    const sizes = game.s.factions.map((_, i) => game.s.owner.filter((owner) => owner === i + 1).length);
    game.events.length = 0;
    const owners = game.s.owner;
    game.play();
    if (game.s.owner.join() !== owners.join()) lastChange = turn;
    if (BOOK_TURNS.includes(game.s.turn)) books.push(...booksOf(w, game.s));
    if (LARGEST_TURNS.includes(game.s.turn)) largest.push(largestOf(game.s));
    for (const { kind, alive, lord, tickets, id } of game.s.factions) {
      if (kind !== 'major' || !alive || lord !== null) continue;
      const side = id === player ? 'player' : 'computer';
      talks.tickets[side] += tickets;
      talks.ticketTurns[side]++;
    }
    for (const event of game.events) {
      for (const [count, faction, amount] of talksOf(event, game.s.player)) talks[count][faction === game.s.player ? 'player' : 'computer'] += amount;
      if (event.type === 'sworn' || event.type === 'vassalLeft') realm[event.type][event.lord === game.s.player ? 'player' : 'computer']++;
      if (event.type === 'annexed' || event.type === 'annexStopped') realm[event.type][event.by === game.s.player ? 'player' : 'computer']++;
      if (event.type === 'deserted') deserted[event.faction === game.s.player ? 'player' : 'computer'] += event.men;
      if (event.type === 'bankrupt') bankrupt[event.faction === game.s.player ? 'player' : 'computer']++;
      if (event.type === 'seceded') seceded[event.from.includes(game.s.player) ? 'player' : 'computer']++;
      if (event.type === 'assault' && event.landed && event.attacker !== game.s.player) landings++;
      if (event.type === 'clash' && isSea(game.s, event.province)) seaFights++;
      if (event.type === 'punished' && event.faction === game.s.player) punished.player.push(turn);
      if (event.type === 'punished' && event.faction !== game.s.player) punished.computer++;
      if (event.type === 'warDeclared') {
        const enemy = [event.by, event.on].find((one) => one !== game.s.player) ?? -1;
        if ([event.by, event.on].includes(game.s.player)) wars.set(enemy, { size: sizes[enemy] ?? 0, turn });
        if (![event.by, event.on].includes(game.s.player)) rivalries.begin(game.s, event.by, event.on, owners);
      }
      if (event.type === 'joinedWar' && ![event.faction, event.by, event.on].includes(game.s.player)) joined++;
      if (event.type === 'warDeclared' && event.on === game.s.player) attacked++;
      if (event.type !== 'peace' || event.winner !== game.s.player) continue;
      const war = wars.get(event.loser);
      if (war) conquests.push({ size: war.size, turns: turn - war.turn, taken: event.provinces.length });
    }
    rivalries.update(game.s);
    close(game.s.wars);
    for (const { id, at, faction, engaged, resting } of game.s.corps) {
      if (!isSea(game.s, at) || engaged || resting || faction === game.s.player) {
        afloat.delete(id);
        continue;
      }
      afloat.set(id, (afloat.get(id) ?? 0) + 1);
      longestIdle = Math.max(longestIdle, afloat.get(id) ?? 0);
    }
    for (const corps of game.s.corps) {
      const list = corps.faction === game.s.player ? ranks.player : ranks.computer;
      const rank = rankOf(w.bundle.balance, corps);
      list[rank] = (list[rank] ?? 0) + 1;
    }
    const problem = broken(w, game.s);
    if (problem) throw new Error(`${difficulty}, seed ${seed}, turn ${turn}: ${problem}`);
  }
  close([]);
  if (game.s.outcome === 'lost') punished.ruined = Number(punished.player.some((turn) => game.s.turn - turn <= SOON));
  const unfinished = game.s.turn - lastChange > STUCK_AFTER ? 'stuck' : 'late';
  return { outcome: game.s.outcome ?? unfinished, turns: game.s.turn, conquests, attacked, ranks, books, deserted, bankrupt, seceded, landings, seaFights, longestIdle, realm, talks, largest, rivalries: rivalries.over, joined, punished, lengths, end: describe(w, game.s) };
}

const mean = (list: number[]): string => (list.length > 0 ? (list.reduce((sum, n) => sum + n, 0) / list.length).toFixed(1) : '-');
const NAMES: Record<Difficulty, string> = { easy: 'Dễ', normal: 'Vừa', hard: 'Khó', extreme: 'Cực khó' };

/** One game, for whichever thread is free next: hard games take longer than easy ones. */
interface Job { difficulty: Difficulty; game: number }
const THREADS = 8;
const STUCK_SHOWN = 3;

/** A thread plays what it is told until nothing is left. */
async function work(): Promise<void> {
  const world = await loadWorld();
  const players = LAND.length > 0 ? [FOUNDED] : world.bundle.campaign.factions.map((faction) => faction.id);
  parentPort?.on('message', (job: Job | null) => {
    if (!job) return parentPort?.close();
    const { difficulty, game } = job;
    parentPort?.postMessage({ difficulty, result: { ...playGame(world, players[(game - 1) % players.length] ?? '', difficulty, game), game } });
  });
  parentPort?.postMessage(null);
}

async function playAll(): Promise<{ difficulty: Difficulty; results: Result[] }[]> {
  const jobs = Array.from({ length: GAMES }, (_, i) => DIFFICULTIES.map((difficulty): Job => ({ difficulty, game: i + 1 }))).flat();
  const found = new Map<Difficulty, Result[]>(DIFFICULTIES.map((difficulty) => [difficulty, []]));
  await Promise.all(Array.from({ length: Math.min(THREADS, jobs.length) }, () => new Promise<void>((resolve, reject) => {
    const worker = new Worker(import.meta.filename, { argv: process.argv.slice(2) });
    worker.on('message', (done: { difficulty: Difficulty; result: Result } | null) => {
      if (done) found.get(done.difficulty)?.push(done.result);
      worker.postMessage(jobs.shift() ?? null);
    });
    worker.once('error', reject);
    worker.once('exit', () => resolve());
  })));
  return [...found].map(([difficulty, results]) => ({ difficulty, results: results.sort((a, b) => a.game - b.game) }));
}

function printRow(difficulty: Difficulty, results: Result[]): void {
  const of = (outcome: Result['outcome']) => results.filter((result) => result.outcome === outcome);
  const share = (outcome: Result['outcome']) => `${Math.round((of(outcome).length / GAMES) * 100)}%`;
  const conquests = results.flatMap((result) => result.conquests);
  const bySize = [[1, 3], [4, 6], [7, Infinity]].map(([low = 0, high = 0]) => conquests.filter(({ size }) => size >= low && size <= high));
  const perSize = (pick: (conquest: Conquest) => number) => bySize.map((list) => mean(list.map(pick))).join(' / ');
  const cells = [
    NAMES[difficulty], share('won'), share('lost'), share('late'), `${of('stuck').length} ván`, mean(of('won').map((result) => result.turns)),
    perSize((conquest) => conquest.turns), perSize((conquest) => conquest.taken), mean(results.map((result) => result.attacked)),
    (['computer', 'player'] as const).map((side) => mean(results.map((result) => result.seceded[side]))).join(' / '),
    mean(results.map((result) => result.landings)), mean(results.map((result) => result.seaFights)), String(Math.max(...results.map((result) => result.longestIdle))),
  ];
  console.log(`| ${cells.join(' | ')} |`);
}

/** How common every rank is among the corps of the player and of the computer. */
function printRanks(names: string[], difficulty: Difficulty, results: Result[]): void {
  const shares = (side: keyof Result['ranks']) => {
    const counts = names.map((_, rank) => results.reduce((sum, { ranks }) => sum + (ranks[side][rank] ?? 0), 0));
    const all = counts.reduce((sum, count) => sum + count, 0) || 1;
    return counts.map((count) => `${((count / all) * 100).toFixed(1)}%`).join(' / ');
  };
  console.log(`| ${NAMES[difficulty]} | ${shares('player')} | ${shares('computer')} |`);
}

const median = (list: number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? NaN;

/** Medians over all lords that are left at a turn: how many turns of income they have saved, their men, income and wages. */
function printBooks(difficulty: Difficulty, results: Result[]): void {
  const cells = (isPlayer: boolean) => BOOK_TURNS.map((turn) => {
    const books = results.flatMap((result) => result.books).filter((one) => one.turn === turn && one.isPlayer === isPlayer);
    if (books.length === 0) return '-';
    const middle = (pick: (one: Books) => number) => median(books.map(pick));
    return `${middle((one) => one.saved).toFixed(1)} lượt, ${middle((one) => one.men)} quân, thu ${middle((one) => one.income)}, lương ${Math.round(middle((one) => one.wageShare) * 100)}%`;
  });
  const lost = (side: 'player' | 'computer') => `${mean(results.map((result) => result.deserted[side]))}, ${mean(results.map((result) => result.bankrupt[side]))} lần`;
  console.log(`| ${NAMES[difficulty]}, người chơi | ${cells(true).join(' | ')} | ${lost('player')} |`);
  console.log(`| ${NAMES[difficulty]}, máy | ${cells(false).join(' | ')} | ${lost('computer')} |`);
}

/** Vassals and annexed countries in a game, and how large the largest country of the computer gets. */
function printRealm(difficulty: Difficulty, results: Result[]): void {
  const counts = REALM_COUNTS.map((count) => (['computer', 'player'] as const).map((side) => mean(results.map(({ realm }) => realm[count][side]))).join(' / '));
  const sizes = LARGEST_TURNS.map((turn) => {
    const found = results.flatMap(({ largest }) => largest).filter((one) => one.turn === turn);
    if (found.length === 0) return '-';
    const huge = found.filter(({ share }) => share > 0.5).length;
    return `${Math.round(median(found.map(({ share }) => share)) * 100)}% bản đồ (cả chư hầu ${Math.round(median(found.map(({ realm }) => realm)) * 100)}%), trên nửa ở ${huge}/${found.length} ván`;
  });
  console.log(`| ${[NAMES[difficulty], ...counts, ...sizes].join(' | ')} |`);
}

/** How the tickets were used in a game, by the computer and by the player. */
function printTalks(difficulty: Difficulty, results: Result[]): void {
  const both = (cell: (side: keyof Sides) => string) => `${cell('computer')} / ${cell('player')}`;
  const sum = (count: TalkCount, side: keyof Sides) => results.reduce((all, { talks }) => all + talks[count][side], 0);
  const share = (part: number, all: number) => (all > 0 ? part / all : NaN);
  const perGame = (count: TalkCount) => both((side) => mean(results.map(({ talks }) => talks[count][side])));
  const cells = [
    both((side) => share(sum('tickets', side), sum('ticketTurns', side)).toFixed(1)),
    both((side) => { const [yes, no] = [sum('joined', side), sum('against', side)]; return yes + no > 0 ? `${Math.round(share(yes, yes + no) * 100)}%` : '-'; }),
    ...(['paid', 'pledged', 'pledgeBroken', 'leftStrong', 'leftCold', 'ceasefire', 'settled', 'renewed'] as const).map(perGame),
  ];
  console.log(`| ${[NAMES[difficulty], ...cells].join(' | ')} |`);
}

/** How often allies were called to a war and came, and how the sides voted on peace, by whose war it was. */
function printCalls(difficulty: Difficulty, results: Result[]): void {
  const both = (cell: (side: keyof Sides) => string) => `${cell('computer')} / ${cell('player')}`;
  const sum = (count: TalkCount, side: keyof Sides) => results.reduce((all, { talks }) => all + talks[count][side], 0);
  const perGame = (...counts: TalkCount[]) => both((side) => mean(results.map(({ talks }) => counts.reduce((all, count) => all + talks[count][side], 0))));
  const share = (part: TalkCount, all: (side: keyof Sides) => number) => both((side) => (all(side) > 0 ? `${Math.round((sum(part, side) / all(side)) * 100)}%` : '-'));
  const cells = [
    perGame('joinedWar', 'callRefused'), share('joinedWar', (side) => sum('joinedWar', side) + sum('callRefused', side)),
    perGame('councils'), share('councilsFailed', (side) => sum('councils', side)), perGame('splitOff'),
  ];
  console.log(`| ${[NAMES[difficulty], ...cells].join(' | ')} |`);
}

/** Wars between countries of the computer, those that were over before the game was. */
function printRivalries(difficulty: Difficulty, results: Result[]): void {
  const all = results.flatMap(({ rivalries }) => rivalries);
  const share = (result: Rivalry['result']) => (all.length > 0 ? `${Math.round((all.filter((one) => one.result === result).length / all.length) * 100)}%` : '-');
  const turns = results.reduce((sum, result) => sum + result.turns, 0);
  const cells = [mean(results.map(({ rivalries }) => rivalries.length)), ((all.length / turns) * 200).toFixed(1), share('won'), share('lost'), all.length > 0 ? String(median(all.map((one) => one.turns))) : '-', mean(results.map((result) => result.joined))];
  console.log(`| ${[NAMES[difficulty], ...cells].join(' | ')} |`);
}

/** How often tyrants were punished, and how many of the players it happened to lost the game soon after. */
function printPunished(difficulty: Difficulty, results: Result[]): void {
  const hit = results.filter(({ punished }) => punished.player.length > 0);
  const share = (part: number, all: number) => (all > 0 ? `${Math.round((part / all) * 100)}%` : '-');
  const first = hit.map(({ punished }) => punished.player[0] ?? 0);
  const cells = [mean(results.map(({ punished }) => punished.player.length)), share(hit.length, results.length), first.length > 0 ? String(median(first)) : '-', share(hit.filter(({ punished }) => punished.ruined > 0).length, hit.length), mean(results.map(({ attacked }) => attacked)), mean(results.map(({ punished }) => punished.computer))];
  console.log(`| ${[NAMES[difficulty], ...cells].join(' | ')} |`);
}

/** How long the wars took, and how many of them dragged on. */
function printLengths(difficulty: Difficulty, results: Result[]): void {
  const cells = (['player', 'computer'] as const).flatMap((side) => {
    const all = results.flatMap(({ lengths }) => lengths[side]);
    const over = (turns: number) => `${((all.filter((one) => one > turns).length / (all.length || 1)) * 100).toFixed(1)}%`;
    return [all.length > 0 ? String(median(all)) : '-', [10, 20, 30].map(over).join(' / '), String(Math.max(0, ...all))];
  });
  console.log(`| ${[NAMES[difficulty], ...cells].join(' | ')} |`);
}

/** Games won by every lord, over all difficulties: some begin with far less than others. */
function printLords(names: string[], results: Result[]): void {
  const cells = names.map((name, i) => {
    const own = results.filter(({ game }) => (game - 1) % names.length === i);
    return `${name} ${Math.round((own.filter(({ outcome }) => outcome === 'won').length / (own.length || 1)) * 100)}%`;
  });
  console.log(`\nThắng theo sứ quân, cả bốn độ khó: ${cells.join(', ')}.`);
}

async function printTable(): Promise<void> {
  const started = performance.now();
  const all = await playAll();
  console.log(`${GAMES} ván mỗi độ khó, tối đa ${MAX_TURNS} lượt, ${LAND.length > 0 ? 'người chơi lập quốc' : 'lần lượt mỗi phe làm người chơi'}.\n`);
  console.log('| Độ khó | Thắng | Thua | Hết giờ | Kẹt | Lượt trung bình khi thắng | Lượt hạ nước 1–3 / 4–6 / trên 6 tỉnh | Tỉnh lấy được mỗi hòa ước (1–3 / 4–6 / trên 6) | Bị tuyên chiến mỗi ván | Ly khai mỗi ván (máy / người chơi) | Máy đổ bộ mỗi ván | Trận trên biển mỗi ván | Lượt lênh đênh lâu nhất |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const { difficulty, results } of all) printRow(difficulty, results);
  const { balance, campaign } = (await loadWorld()).bundle;
  const wins = all.flatMap(({ results }) => results).filter(({ outcome }) => outcome === 'won').length;
  if (LAND.length > 0) console.log(`\nThắng khi lập quốc ở ${LAND.join(', ')}, cả bốn độ khó: ${((wins / (GAMES * all.length)) * 100).toFixed(1)}%.`);
  if (LAND.length === 0) printLords(campaign.factions.map(({ name }) => name), all.flatMap(({ results }) => results));
  const names = ['Chưa có', ...balance.ranks.map(({ name }) => name)];
  console.log(`\n| Quân đoàn theo cấp (${names.join(' / ')}) | Người chơi | Máy |\n|---|---|---|`);
  for (const { difficulty, results } of all) printRanks(names, difficulty, results);
  console.log(`\n| Kho, quân, thu, lương (trung vị) | ${BOOK_TURNS.map((turn) => `Lượt ${turn}`).join(' | ')} | Đào ngũ và phá sản mỗi ván |\n|---|---|---|---|---|`);
  for (const { difficulty, results } of all) printBooks(difficulty, results);
  console.log(`\n| Mỗi ván (máy / người chơi${HAS_COURT ? ', có thu phục' : ', không thu phục'}) | Thành chư hầu | Nhập xong | Nhập hỏng | Chư hầu bỏ đi | ${LARGEST_TURNS.map((turn) => `Nước máy lớn nhất lượt ${turn}`).join(' | ')} |\n|---|---|---|---|---|---|---|`);
  for (const { difficulty, results } of all) printRealm(difficulty, results);
  console.log('\n| Mỗi ván (máy / người chơi) | Phiếu dư | Tỉnh thuận ngay | Thêm tiền | Hứa xây | Thất hứa | Chư hầu bỏ vì mạnh | vì bất mãn | Hòa trắng | Hòa đàm phán | Gia hạn |\n|---|---|---|---|---|---|---|---|---|---|---|');
  for (const { difficulty, results } of all) printTalks(difficulty, results);
  console.log('\n| Mỗi ván (cuộc chiến của máy / của người chơi) | Lời gọi | Nhận lời | Biểu quyết | Không qua | Tách ra |\n|---|---|---|---|---|---|');
  for (const { difficulty, results } of all) printCalls(difficulty, results);
  console.log('\n| Chiến tranh giữa các nước máy | Mỗi ván | Mỗi 200 lượt | Bên đánh lấy được đất | Bên đánh mất đất | Số lượt (trung vị) | Đồng minh tham chiến mỗi ván |\n|---|---|---|---|---|---|---|');
  for (const { difficulty, results } of all) printRivalries(difficulty, results);
  console.log(`\n| Thảo phạt | Người chơi bị, mỗi ván | Số ván bị | Lượt bị lần đầu (trung vị) | Mất ván trong ${SOON} lượt sau đó | Bị tuyên chiến thường mỗi ván | Nước máy bị, mỗi ván |\n|---|---|---|---|---|---|---|`);
  for (const { difficulty, results } of all) printPunished(difficulty, results);
  console.log('\n| Độ dài chiến tranh, số lượt | Người chơi: trung vị | trên 10 / 20 / 30 lượt | dài nhất | Nước máy: trung vị | trên 10 / 20 / 30 lượt | dài nhất |\n|---|---|---|---|---|---|---|');
  for (const { difficulty, results } of all) printLengths(difficulty, results);
  for (const { difficulty, results } of all) {
    for (const { game, end } of results.filter((result) => result.outcome === 'stuck').slice(0, STUCK_SHOWN)) console.log(`\nKẹt. ${NAMES[difficulty]}, ván ${game}: ${end}`);
  }
  console.log(`\n${((performance.now() - started) / 1000).toFixed(1)} giây.`);
}

if (isMainThread) await printTable();
if (!isMainThread) await work();
