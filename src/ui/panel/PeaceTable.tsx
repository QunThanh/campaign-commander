import { warBetween } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { Banner } from '../art.tsx';
import { toggleProvince, type Draft, type DraftView } from '../demand.ts';
import { foesWords, numberWords, PROBLEM_WORDS, placeName, TEXT } from '../words.ts';
import { Act, FlagOf, Head, Panel, Tiles } from './parts.tsx';

interface Props {
  game: Game;
  draft: Draft;
  view: DraftView;
  isLocked: boolean;
  onDraft: (draft: Draft) => void;
  onSign: () => void;
  onCancel: () => void;
}

const points = (value: number): string => value.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

export function PeaceTable({ game, draft, view, isLocked, onDraft, onSign, onCancel }: Props) {
  const { world, state, bundle } = game;
  const war = warBetween(state, state.player, draft.from);
  const loser = state.factions[draft.from];
  if (!war || !loser) return null;
  const { minMen } = bundle.balance.combat;
  // Whoever is in debt has nothing to give.
  const most = Math.max(0, loser.money);
  const foes = draft.vassal ? foesWords(state, draft.from) : null;
  const theirs = state.owner.flatMap((owner, province) => (owner === draft.from + 1 || draft.provinces.includes(province) ? [province] : []));

  const foot = (
    <>
      <Tiles tiles={[{ name: TEXT.peace.price, value: points(view.price) }, { name: TEXT.peace.points, value: points(view.points) }, { name: TEXT.peace.left, value: points(view.points - view.price) }]} />
      {view.problem && <p className="problem">{PROBLEM_WORDS[view.problem]}</p>}
      <div className="buttons">
        <Act name={TEXT.cancel} onClick={onCancel} />
        <Act name={TEXT.peace.sign} kind="main" isOff={isLocked || view.problem !== null} onClick={onSign} />
      </div>
    </>
  );
  return (
    <Panel place="details" name={TEXT.peace.name} foot={foot}>
      <Head title={TEXT.peace.title(loser.name)} flag={<FlagOf game={game} faction={draft.from} />} banner={<Banner color={loser.color} land={theirs} />} onClose={onCancel} />
      <div className="body">
        <p className="muted">{TEXT.peace.how} {TEXT.peace.returned}</p>
        <ul className="demands">
          {loser.kind === 'major' && (
            <li>
              <label>
                <input type="checkbox" checked={draft.vassal} disabled={isLocked || (!draft.vassal && !view.canObey)} onChange={() => onDraft({ ...draft, vassal: !draft.vassal })} />
                <span>{TEXT.peace.vassal}<small>{view.canObey ? TEXT.peace.vassalNote : PROBLEM_WORDS.notWeaker}</small>{foes && <small className="problem">{foes}</small>}{view.outgrows && <small className="problem">{TEXT.peace.outgrows(bundle.balance.vassals.restlessTurns)}</small>}</span>
                <strong>{points(view.vassalPrice)}</strong>
              </label>
            </li>
          )}
          {theirs.map((province) => {
            const isChosen = draft.provinces.includes(province);
            return (
              <li key={province}>
                <label>
                  <input type="checkbox" checked={isChosen} disabled={isLocked || (!isChosen && !view.addable.has(province))} onChange={() => onDraft(toggleProvince(world, state, draft, province))} />
                  <span>{placeName(bundle, province)}{state.occupier[province] === state.player + 1 && <small>{TEXT.peace.occupied}</small>}</span>
                  <strong>{points(world.rules.peace.landPrice(world, war, draft.from, province))}</strong>
                </label>
              </li>
            );
          })}
        </ul>
        <label className="men">
          <span>{TEXT.peace.men}<small>{TEXT.peace.menNote(numberWords(minMen))}</small></span>
          <input type="number" min={0} step={100} value={draft.men} disabled={isLocked} onChange={(event) => onDraft({ ...draft, men: Number(event.target.value) || 0 })} />
        </label>
        <label className="men">
          <span>{TEXT.peace.money}<small>{TEXT.peace.moneyNote(numberWords(most))}</small></span>
          <input type="number" min={0} max={most} step={100} value={draft.money} disabled={isLocked} onChange={(event) => onDraft({ ...draft, money: Number(event.target.value) || 0 })} />
        </label>
      </div>
    </Panel>
  );
}
