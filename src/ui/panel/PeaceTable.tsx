import { warBetween } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { Banner } from '../art.tsx';
import { setPart, toggleProvince, type Draft, type DraftView } from '../demand.ts';
import { gainInWar } from '../tyranny.ts';
import { foesWords, numberWords, PROBLEM_WORDS, placeName, pointWords, takenWords, TEXT } from '../words.ts';
import { Act, FlagOf, Head, Panel, Tiles } from './parts.tsx';
import { ShareTabs } from './ShareTabs.tsx';
import { TyrannyBar } from './Tyranny.tsx';

interface Props {
  game: Game;
  draft: Draft;
  view: DraftView;
  isLocked: boolean;
  onDraft: (draft: Draft) => void;
  onSign: () => void;
  onCancel: () => void;
}

/** What everybody on the winning side gets: first the player, then the others out of what is left. */
export function PeaceTable({ game, draft, view, isLocked, onDraft, onSign, onCancel }: Props) {
  const { world, state, bundle } = game;
  const { player } = state;
  const main = draft.parley ?? player;
  const war = warBetween(state, main, draft.from);
  const loser = state.factions[draft.from];
  if (!war || !loser) return null;
  const { minMen } = bundle.balance.combat;
  // Whoever is in debt has nothing to give.
  const most = Math.max(0, loser.money);
  const foes = draft.vassal ? foesWords(state, draft.from) : null;
  const theirs = state.owner.flatMap((owner, province) => (owner === draft.from + 1 ? [province] : []));
  const isOwn = draft.tab === player;
  const open = view.parts.find(({ faction }) => faction === draft.tab) ?? view.parts[0];
  const nameOf = (faction: number) => (faction === player ? TEXT.council.you : (state.factions[faction]?.name ?? '?'));
  const wrong = view.parts.find(({ problem }) => problem !== null);
  const why = wrong && view.parts.length > 1 ? TEXT.peace.problemOf(nameOf(wrong.faction), PROBLEM_WORDS[wrong.problem ?? 'points']) : view.problem && PROBLEM_WORDS[view.problem];
  /** Who holds a province now, or who gets it in a part that is not open. */
  const noteOf = (province: number): string => {
    const holder = (state.occupier[province] ?? 0) - 1;
    const other = view.parts.find((part) => part !== open && part.provinces.includes(province));
    const inside = (faction: number) => (faction === player ? TEXT.council.you.toLocaleLowerCase('vi') : nameOf(faction));
    const isAlone = holder === player && view.parts.length < 2;
    const held = isAlone ? TEXT.peace.occupied : holder >= 0 ? TEXT.peace.heldBy(inside(holder)) : '';
    return [held, other ? TEXT.peace.partOf(inside(other.faction)) : ''].filter(Boolean).join(', ');
  };

  const mine = view.parts.find(({ faction }) => faction === player)?.provinces ?? [];
  const foot = (
    <>
      {war.isPunitive ? <p className="muted">{TEXT.tyranny.free}</p> : <TyrannyBar game={game} faction={player} name={TEXT.tyranny.grows} gain={gainInWar.land(world, state, war, mine)} />}
      <Tiles tiles={[{ name: TEXT.peace.price, value: pointWords(view.price) }, { name: TEXT.peace.points, value: pointWords(view.points) }, { name: TEXT.peace.left, value: pointWords(view.points - view.price) }]} />
      {why && <p className="problem">{why}</p>}
      <div className="buttons">
        <Act name={TEXT.cancel} onClick={onCancel} />
        <Act name={TEXT.peace.sign} kind="main" isOff={isLocked || view.problem !== null} onClick={onSign} />
      </div>
    </>
  );
  return (
    <Panel place="details" name={TEXT.peace.name} about={draft.tab} foot={foot}>
      <Head title={TEXT.peace.title(loser.name)} flag={<FlagOf game={game} faction={draft.from} />} banner={<Banner color={loser.color} land={theirs} />} onClose={onCancel} />
      <div className="body">
        <ShareTabs game={game} parts={view.parts} tab={draft.tab} onTab={(tab) => onDraft({ ...draft, tab })} />
        <p className="muted">{TEXT.peace.how} {TEXT.peace.returned}{view.parts.length > 1 && ` ${TEXT.peace.helper}`}</p>
        <ul className="demands">
          {loser.kind === 'major' && isOwn && main === player && !war.isPunitive && (
            <li>
              <label>
                <input type="checkbox" checked={draft.vassal} disabled={isLocked || (!draft.vassal && !view.canObey)} onChange={() => onDraft({ ...draft, vassal: !draft.vassal })} />
                <span>{TEXT.peace.vassal}<small>{view.canObey ? TEXT.peace.vassalNote : PROBLEM_WORDS.notWeaker}</small>{foes && <small className="problem">{foes}</small>}{view.outgrows && <small className="problem">{TEXT.peace.outgrows(bundle.balance.vassals.restlessTurns)}</small>}</span>
                <strong>{pointWords(view.vassalPrice)}</strong>
              </label>
            </li>
          )}
          {theirs.map((province) => {
            const isChosen = open?.provinces.includes(province) ?? false;
            const note = noteOf(province);
            const mood = takenWords(world, state, province);
            return (
              <li key={province}>
                <label>
                  <input type="checkbox" checked={isChosen} disabled={isLocked || (!isChosen && !view.addable.has(province))} onChange={() => onDraft(toggleProvince(world, state, draft, province))} />
                  <span>{placeName(bundle, province)}{note && <small>{note}</small>}<small className={mood.isBad ? 'problem' : undefined}>{mood.text}</small></span>
                  <strong>{pointWords(world.rules.peace.landPrice(world, war, draft.from, province))}</strong>
                </label>
              </li>
            );
          })}
        </ul>
        {isOwn && <label className="men">
          <span>{TEXT.peace.men}<small>{TEXT.peace.menNote(numberWords(minMen))}</small></span>
          <input type="number" min={0} step={100} value={draft.men} disabled={isLocked} onChange={(event) => onDraft(setPart(world, state, draft, { men: Number(event.target.value) || 0 }))} />
        </label>}
        <label className="men">
          <span>{TEXT.peace.money}<small>{TEXT.peace.moneyNote(numberWords(most))}</small></span>
          <input type="number" min={0} max={most} step={100} value={open?.money ?? 0} disabled={isLocked} onChange={(event) => onDraft(setPart(world, state, draft, { money: Number(event.target.value) || 0 }))} />
        </label>
      </div>
    </Panel>
  );
}
