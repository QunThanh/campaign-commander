# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Campaign Commander is a turn-based map strategy game: a desktop app (Electron, TypeScript, React, WebGL2) for macOS and Windows. The user speaks Vietnamese: reply and write in-game text in Vietnamese; code, comments and names stay in English.

## Commands

```bash
npm run dev                     # app with hot reload
npm run typecheck
npm test                        # unit tests (Vitest), a few seconds
npx vitest run tests/unit/view.test.ts -t "zoom"   # one unit test
npm run test:e2e                # builds, then drives the real app (Playwright)
npx playwright test play -g "dragging"             # one e2e test; needs `npm run build` first
npm run check:packs             # validates packs/; also accepts another folder as argument
npm run selfplay                # the computer plays whole games and prints balance numbers; `-- 60` for 60 games per difficulty, `-- 60 <campaign id> vassals` to let the simple player win countries over too
npm run bench                   # 10,082 generated provinces; run it alone, timings are sensitive
npm run build && npm run dist:mac   # or dist:win; output in release/
```

If `npm install` fails with `EACCES` in `~/.npm`, the cache has root-owned files: set `npm_config_cache` to another folder instead of using sudo.

## Architecture

- `src/core`: packs, game state, turns, commands, saves, camera math. No React, Electron, Node or DOM; imports use explicit `.ts` because `tools/checkPacks.ts` runs it directly in Node.
- `src/core/game.ts`: `Game` is the only holder of the running state. The interface changes it through `dispatch` (commands), `endTurn` and `replace` (loading), and learns of changes from `subscribe`/`revision`.
- `src/turnWorker.ts` runs `runTurn` in a Web Worker; `src/ui/turnRunner.ts` talks to it. While a turn is worked out, commands are refused; a failed turn leaves the state as it was.
- `src/render`: `scene.ts` turns a state into plain lists of what to draw, once per change of state, and is the place that keeps hidden things hidden; `cards.ts` (where cards go and how large their parts are), `drawCard.ts`, `orders.ts` (geometry in `shapes.ts`) and `overlay.ts` only draw those lists on a 2D canvas. A corps ordered to attack or move has its card half way along its arrow (`crossings.ts`), though it still stands in its province. `mapLayer.ts` draws province codes to an offscreen buffer, then colours and borders from it, so borders also work across raster tiles.
- `src/ui`: React. The map fills the window and the panels lie over it (`layout.ts` holds how much they cover; what the player asks to see is centred beside them). `art.tsx` draws icons, flags and pictures from the packs, `panel/parts.tsx` holds what all panels share. `MapStage.tsx` keeps the camera in a ref, owns the small map (`render/miniMap.ts`) and paints at most once per frame; `GameScreen.tsx` puts map, panels and `Game` together; `selection.ts` is a reducer for what is picked (several corps at once: box or Cmd+click), which list or page is open and what the next click means; `group.ts` turns one order into commands for all of them. Shortcuts go through `keys.ts`: a tap of Space ends the turn, held Space drags the map, A chooses the attack. Everything the player reads is in `words.ts` (fixed labels in `TEXT`); `boundaries.test.ts` enforces it. Numbers and reasons come from `core` or `world.rules`, never from the interface.
- `electron`: window, `packFiles.ts`, which serves files from `packs/` through the preload bridge and refuses paths outside it, and `saves.ts`, one save per campaign in `userData/saves`, written atomically. `src/ui/autosave.ts` saves after every command and turn.

`ui` and `render` may import `core`, never the reverse. `tests/unit/boundaries.test.ts` enforces this, and fails when a province, faction or building from `packs/` is named in the code.

### Turns and rules

- `startGame` makes a `GameState` (plain data), `applyCommand` handles everything the player does, `runTurn` plays a turn for everybody. The last two return a new state plus `TurnEvent`s and never change the one given. Events and problems carry codes and indexes only; the interface puts them into words.
- Order of a turn (`turn.ts`): march, clashes, bombardment (`bombard.ts`), assaults (`battle.ts`), merging, attrition, income and wages (`economy.ts`), engines with too few men retreat, corps without men or with under 20 after a fight this turn vanish, recovery, payments for annexed countries (`payAnnexations`, right after the wages), the computer builds, fills up and raises corps (building first at peace, corps first at war), the people grow, buildings go on (`works.ts`), assimilation, stability and secession (`rebels.ts`), walls and garrisons, lost factions, annexed countries change hands (`finishAnnexations`), diplomacy of the computer, friendliness (`relations.ts`), vassals that leave (`advanceVassals`), next turn, expired pacts and alliances, warnings of unrest, taxes and assimilation of the computer (`ai.govern`), orders of the computer.
- Formulas are code in the rule pack (`packs/rules/<id>/*.ts`), numbers are in its `balance.json`. `resolveRules` picks each file along the `extends` chain. Vite bundles the rule code, so in the packaged app only the numbers can be edited. `src/core` never imports from `packs/`; rule files may import from `src/core`.
- All chance comes from `random(s)`, whose seed is in the state: the same state always gives the same turn. No `Math.random` or `Date`.
- Inside `withCorpsIndex`, corps may only be moved, added or removed with the functions in `state.ts`.
- `GameState.occupier` is land taken during a war; `holderOf` is who controls a province now. `Corps.faction` and war sides are plain faction indexes, without the + 1 of `owner`.
- `Corps.wins` is an average over the men, so it may be a fraction. Only victories over a foreign corps count, each for 1 to 2 by how even the fight was (`winWorth` in the rule pack). `addUnit` needs the wins of the men who join; ranks come from `experience.ts` and `ranks` in `balance.json`. Never tell the player the rank of a foreign corps.
- `GameState.people` and `cultures` (shares, mixed once by `startGame`) are per province. How many can be called up is worked out by `rules.recruit.available`, never stored. Men come from there only, through `recruit.ts`; those who recover are the wounded and cost no people.
- `Faction.money` is never negative: what is missing for wages makes men desert. Chieftains have no money and pay nothing. `booksOf` gives the interface income, wages and the change of the next turn. Prices, wages and taxes are in `economy` and `construction` of `balance.json`, the formulas in `packs/rules/co-ban/economy.ts`.
- `GameState.peak` is the most people a province ever had; `available` counts from it, so many small calls give no more than one large. The people themselves have no upper limit.
- `Corps.homes` are weights per province index (`save.ts` writes ids), not numbers of men: `homecoming` turns them into men, `joinedHomes` adds them up in a merge. `disband` sends the men there.
- `construction` in `balance.json` lists what can be built, its price and what it `needs`; roles such as wall, stable or forge are in `buildings`. `retired` in `buildings.json` lists ids that only old saves may still hold.
- `GameState.works` is what each province is building: one at a time per province, any number of provinces, paid in full at the start. Only `construct` and `cancelWork` in `works.ts` begin and end one; a finished building goes into `buildings`, and nothing counts before that.
- Land changes hands only through `changeHands` in `state.ts`: it drops the work when the holder changes, puts stability back to 100 for a new owner and stops assimilation. Never write `owner` or `occupier` directly.
- `GameState.stability` (0 to 100 per province) moves by `rules.stability.change`; `forecast` in `stability.ts` tells when riots or secession come. At `riotAt` a province pays no taxes and gives no men, at 0 it breaks away, except a capital. `GameState.assimilation` holds the turns left and the shares it began with.
- `Faction.taxLevel` is one level for the whole country, kept for `economy.taxTurns` turns: `taxed` counts how long it has been collected, `taxWait` tells how long another level has to wait, for the computer as well, and a change of the same turn can be taken back; what another level would give comes from `booksAt` and `losingStability`, without changing the state. `ai.govern` runs right before `ai.orders`, after the turn number has gone up, which is when the player decides too: called between the books and stability, taxes and their effect on the people would follow different levels.
- `Corps.raised` is how many men it had when it was raised, the most `reinforce` fills it up to: a merge adds, a split halves, losses never lower it. `full` is something else, the limit of recovery.
- Rebels are ordinary lords with `isRebel`, made during the game: `state.factions` may be longer than `campaign.factions`. A dead rebel country's place is used again, and there are never more than 255 factions, since the map shader has no more colours. Names and colours come from `rebels` in `campaign.json`; without it nothing breaks away.
- Nothing about the works, stability or assimilation of another country may reach the screen.
- `packs/rules/co-ban/lib/` holds helpers of the rule files, such as `budget.ts` (what the computer can pay for); only files directly in the rule folder are rules. `affordable` runs for every province the computer may recruit in, so nothing in it may go through all corps or provinces.
- `Corps.full` and `lost` drive recovery: battles set `lost`, hunger and peace lower `full`, a merge resets both. `Corps.engines` are equipment, not men: `siegeClass` only gives their picture, name and pace.
- A place is a province or a sea zone: provinces come first, then `map.seas`. `Corps.at` and orders hold places; `isSea(s, place)` tells them apart, `placeAt` (`places.ts`) gives name and position. Lists by province (`owner`, `people`, `works`…) have no entry for a zone.
- `graph.neighbours` is land only, `graph.ways` has land and sea by place, `graph.coasts` the zones at a province. Use `neighbours` for borders, walls and range, `ways` for marching, fleeing and supply.
- Corps embark only at a building with the role `port`, held by their side; `march.ts` picks the way and `voyageOf` its turns and wages at sea. `settle` takes a corps home that has no coast left to go to. The computer decides about the sea in `packs/rules/co-ban/lib/fleet.ts`, and about allies, vassals and annexing in `lib/court.ts`.
- `Faction.lord` is the country a vassal obeys, or null; a lord has no lord itself, so a lord and its vassals are one group (`headOf`). `friendly`, `friendsOf`, `hostile`, `groupsAtWar` and `principalOf` in `diplomacy.ts` go by groups and are what fighting, passing and supplies ask; `allied` and `alliesOf` are only the pact between two countries, `warBetween` and `enemiesOf` only the wars a country has itself. Use `foesGained` and `drawnIn` to tell whom a step would make an enemy.
- `warsBehind` tells whose war makes two countries enemies, `isJustWar` whether declaring one of its own has a reason; `purchasesEnded` in `commands.ts` which purchases an order of the player would end. Ask these for words and warnings, not `warBetween` or `isHated`.
- A bond begins only through `swear` and ends only through `vassals.ts` or `eliminate`, which returns what it has to tell. A vassal has no alliances of its own; its tribute is `Income.tribute`, below 0 for the vassal, and counted by `totalOf`.
- `GameState.annexations` are countries being bought, oldest first: the price is fixed at the start, one payment a turn after the wages, and `finishAnnexations` hands everything over with `handOver`, which `chieftainJoins` shares. End one only with `stopAnnexations`, so that the player is told. The computer spends `spendable` (`budget.ts`), its money without what it owes.
- `opinions` keeps only pairs that differ from the start value: read it with `opinionOf`, change it with `changeOpinion`.
- `save.ts` writes ids and checks every field when reading. A new field of `GameState` must be added there; `save.test.ts` fails otherwise.

### Packs

The user's main requirement: maps, rules, units, symbols and campaigns are independent and replaceable. Adding a map or campaign must never need a change in `src/`.

- `campaign.json` names one pack of each type and holds owners, buildings, people of every province and cultures. Packs refer to each other only by id. Maps hold geography only; who owns what belongs to the campaign.
- `loadCatalog` finds packs, `loadBundle` reads and validates one campaign. Every problem becomes a `PackIssue` with file and path; errors lock that campaign in the menu, warnings do not.
- `extends` merges a pack over its parent key by key (lists are replaced whole). Symbol images fall back along the same chain.
- In symbol images `#CLOTH` becomes the colour of the side. Pictures of units stand in a coloured frame: there `#CLOTH` is what stands out from it and `#FIELD` the colour of the frame. A building may have `<id>-<era>.svg`, which goes before `<id>.svg`.
- A campaign may bring flags: `flags/<faction id>.svg` (or png, jpg, webp), found along the `extends` chain. A country without one gets a plain flag in its colour, so a new campaign needs no drawing.
- `terrain` of a province in `map.json` (`plain`, `hills`, `mountain`; plain when absent) only sets how fast its people grow.
- `marks/work.svg` and `marks/riot.svg` of a symbols pack mark own provinces that build or riot. A pack without them draws nothing and reports nothing. The user chose a hammer and a flame from `docs/mockups/ky-hieu/dau-tinh.html`; the importer writes them too.
- A province has a stable `id` and a number `px` used in the `*.u16.gz` id rasters. Sea zones (`seas`, `seaLinks`) have their own coarse raster `seas-0`; the land raster always wins at the coast. A map without `seas` has no sea and no ports. Province index (position in `map.provinces`) is runtime only: never store it.
- `GameState.owner` holds 0 for unowned, otherwise faction index + 1.
- In the packaged app packs are plain files in `resources/packs`. `PACKS_DIR` overrides the folder in development and tests only.

E2e tests start the app with their own temporary `--user-data-dir` (`tests/e2e/launch.ts`); never start it without one in a test, or it writes over the user's saved games. Panels cover parts of the map: click it with `clickMap`, which moves the camera when something lies over the point.

Tests run on packs freshly imported from the mockup into a temporary folder, so editing `packs/` never breaks them; live `packs/` is only checked for errors.

### Mockup

`tools/mockup/` is a read-only copy of the browser prototype. Port rules and drawing from it (`src/js/06-rules.js`, `07-draw-map.js`, `08-orders.js`, `09-battle.js`; expected behaviour in `tests/rules.test.mjs`). `tools/importMockup.mjs` generated the data in `packs/` (not the rule `.ts` files); rerunning it with `--force` overwrites manual edits, so change balance numbers in both places. The images in `packs/symbols/` are newer than the importer: they come from `docs/mockups/ky-hieu/symbols.js`, the draft on which the user settled the look of all symbols.

## Decisions made with the user

- A real desktop app, not a website. Electron was chosen by the user after a benchmark against Godot.
- The map must scale to the whole world later, so rendering and turn logic must cope with about 10,000 provinces and 2,000 corps. The mockup's path search does not: use a priority queue and look corps up by province.
- Players never draw: they pick a corps and an order, the game draws arrows and defence lines.
- Flat symbols only, no 2.5D or 3D.
- The interface is dark and game-like, with a neutral frame of dark metal and thin brass: no decoration of one culture or era, because campaigns differ. Beside the name of a country stands its flag. The settled draft is `docs/mockups/giao-dien-choi/`. Icons come from game-icons.net (CC BY 3.0): the credit in the menu must stay.
- Defence and moats are drawn along the whole province border, defence as one continuous battlement line. No stakes: fortifications are walls and moats only.
- Corps cards are one piece in the "flag" look: name on top, size mark above the number of men on the right, rank on the left (bar, then one to three stars). Frames: self rectangle, ally square, enemy diamond, others a silver clover.
- Symbol colours: self blue, allies green, enemies red, others black. Province fill follows the lord, not the relation.
- Fixed by the user, do not tune: difficulty −10/0/+15/+25% on attack and defence of every computer country, allies included, never of the player; 500 men per working engine, corps with engines never attack and retreat under 300 men, range of 2 provinces, walls only; recruiting up to 50% of the most people a province ever had (half as many of another culture), from 1 man, a new corps when called up from a province, or into a corps at home up to the size it was raised with, never on occupied land; every province may build at the same time, one building each, Thành in 4 turns; no Ruộng lúa at the start; one tax level for a country, each kept for at least 5 turns; riots that end in secession; assimilation over 30 turns, for single provinces or all with more than 20% of another culture; people grow without a limit; cavalry needs a stable and siege engines a forge; at most 3 corps plus 1 per 3 provinces, for the player and the computer, which raises only what it can go on paying; difficulty never changes money; disbanded men go back to the provinces they came from; 1 point of a peace is 300 money; any corps blocks the road, however small; corps vanish only without men or under 20 after a fight; a corps needs more than 20 men to attack a province (`captureMen`, checked by `canCapture`); 0–20% of the other culture where two meet; peace and alliances of 35 turns; sea zones about 5 provinces large, one zone per turn, embarking only at a port, landing on any coast without a penalty, double wages at sea; friendliness starting at 10, war justified from −60, friends from 30, allies from 60, −10 with neighbours for an unjustified war; a vassal only from an ally or a beaten enemy, and only when it is weaker than its lord; at a peace it costs half of the points, the rest may buy land; annexing takes 8 turns of payments and a vassal first (chieftains without), several at once; a vassal does not count as beaten, only an annexed country does; the computer wins countries over as well; a country that loses its capital at a peace gets the province with most points as its new one, and the player has lost only without any land.
- Other balance numbers are provisional and may be tuned. `docs/HUONG_DI.md` is the source for game rules: change it together with code and tests. Ask the user about items under "Còn chờ chốt"; do not decide them.
- Do not present invented numbers as history; uncertain places and dates are listed in `docs/HUONG_DI.md`.

## Open points

- The map does not show Hoàng Sa and Trường Sa (Natural Earth does not include them with Vietnam). The user supplied data that has both (`docs/DU_LIEU_THE_GIOI.md`), not used yet. Raise this with the user before any release.
- World map, population and religion data for a later phase is described in `docs/DU_LIEU_THE_GIOI.md`. It lies outside the project and is not to be used until the user starts that phase.
- On a map of world size with a sea a turn takes about 1 s in the worker (synthetic: 10,000 provinces, 400 zones, 2,000 corps; 0.15 s without a sea), nearly all of it `routeOf` for corps at sea or about to embark. `npm run bench` has no sea and does not show it. Look at this before the world map.
- The app is unsigned and still has the default Electron icon.
- Steps 1 (shell and map), 2a (combat core), the balance step after it, 2b (playing UI) and 3a (money, people, buildings, `docs/superpowers/plans/2026-12-24-buoc-3a-tien-dan-cong-trinh.md`), 3a+ (buildings over several turns, taxes, stability, assimilation, country page, `docs/superpowers/plans/2026-12-24-xay-lau-thue-bao-loan.md`) 3b (the sea, `docs/superpowers/plans/2026-12-25-buoc-3b-duong-bien.md`) and 4 (vassals and annexing, `docs/superpowers/plans/2026-12-25-thu-phuc-chu-hau.md`) are done: a whole game can be played. What comes next is under "Việc tiếp theo" in `docs/HUONG_DI.md`.
- `WAGE_SHARE` in `ai.ts` (0.4) is the strongest knob of the difficulty. Measured with it and `taxPerThousand` 6.5 since vassals: 97/83/69/60% wins and 29 games stuck when the simple player wins countries over too (`vassals`), 82/69/41/34% and 72 stuck when only the computer does, against a target of 87/76/65/55 ±6 and at most 29 (92/84/63/46% and 77 before vassals); three other settings are measured at the end of `docs/superpowers/specs/2026-12-25-thu-phuc-chu-hau-design.md`, the user chose to keep the present ones; what was tried is at the end of `docs/superpowers/specs/2026-12-24-kinh-te-va-bien-design.md` and in "Đã đo" at the end of `docs/superpowers/specs/2026-12-24-xay-lau-thue-bao-loan-design.md`; run `npm run selfplay -- 200` after any change of money or fighting.
- The repo is `git@github.com:QunThanh/campaign-commander.git`, branch `main`. Commit and push only when the user asks. `docs/` is ignored by git at the user's wish, so it exists on this computer only: look before deleting or overwriting anything there.
