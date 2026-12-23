import { warBetween } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { toggleProvince, type Draft, type DraftView } from '../demand.ts';
import { numberWords, PROBLEM_WORDS, provinceName, TEXT } from '../words.ts';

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
  if (!war) return null;
  const { minMen } = bundle.balance.combat;
  const theirs = state.owner.flatMap((owner, province) => (owner === draft.from + 1 || draft.provinces.includes(province) ? [province] : []));

  return (
    <section className="peace" aria-label={TEXT.peace.name}>
      <h2>{TEXT.peace.title(state.factions[draft.from]?.name ?? '?')}</h2>
      <p className="muted">{TEXT.peace.how}</p>
      <ul className="demands">
        {theirs.map((province) => {
          const isChosen = draft.provinces.includes(province);
          return (
            <li key={province}>
              <label>
                <input type="checkbox" checked={isChosen} disabled={isLocked || (!isChosen && !view.addable.has(province))} onChange={() => onDraft(toggleProvince(world, state, draft, province))} />
                <span>{provinceName(bundle, province)}{state.occupier[province] === state.player + 1 && <small>{TEXT.peace.occupied}</small>}</span>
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
      <dl className="facts">
        <dt>{TEXT.peace.price}</dt><dd>{points(view.price)}</dd>
        <dt>{TEXT.peace.points}</dt><dd>{points(view.points)}</dd>
        <dt>{TEXT.peace.left}</dt><dd>{points(view.points - view.price)}</dd>
      </dl>
      {view.problem && <p className="problem">{PROBLEM_WORDS[view.problem]}</p>}
      <p className="muted">{TEXT.peace.returned}</p>
      <div className="buttons">
        <button type="button" className="primary" disabled={isLocked || view.problem !== null} onClick={onSign}>{TEXT.peace.sign}</button>
        <button type="button" onClick={onCancel}>{TEXT.cancel}</button>
      </div>
    </section>
  );
}
