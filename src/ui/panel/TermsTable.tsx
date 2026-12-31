import type { Game } from '../../core/game.ts';
import { warBetween } from '../../core/diplomacy.ts';
import { Banner } from '../art.tsx';
import { toggleTerm, type TermsDraft, type TermsView } from '../demand.ts';
import { countryProblemWords, numberWords, percentWords, placeName, TEXT } from '../words.ts';
import { Act, FlagOf, Head, Panel, Tiles } from './parts.tsx';

interface Props {
  game: Game;
  draft: TermsDraft;
  view: TermsView;
  isLocked: boolean;
  onDraft: (draft: TermsDraft) => void;
  onOffer: () => void;
  onCancel: () => void;
}

const { terms: LABEL } = TEXT;
const points = (value: number): string => value.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

/** What the player asks for and gives for peace while the war is still open. */
export function TermsTable({ game, draft, view, isLocked, onDraft, onOffer, onCancel }: Props) {
  const { world, state, bundle } = game;
  const { player } = state;
  const { to } = draft;
  const war = warBetween(state, player, to);
  const other = state.factions[to];
  if (!war || !other) return null;

  const land = (name: string, none: string, provinces: readonly number[], chosen: readonly number[], owner: number) => (
    <div className="row" role="group" aria-label={name}>
      <h3>{name}</h3>
      {provinces.length === 0 && <p className="muted">{none}</p>}
      <ul className="demands">
        {provinces.map((province) => (
          <li key={province}>
            <label>
              <input type="checkbox" checked={chosen.includes(province)} disabled={isLocked} onChange={() => onDraft(toggleTerm(state, draft, province))} />
              <span>{placeName(bundle, province)}</span>
              <strong>{points(world.rules.peace.landPrice(world, war, owner, province))}</strong>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
  const money = (name: string, side: 'asked' | 'offered', payer: number) => (
    <label className="men">
      <span>{name}<small>{(payer === player ? LABEL.weHave : LABEL.theyHave)(numberWords(Math.max(0, state.factions[payer]?.money ?? 0)))}</small></span>
      <input type="number" min={0} step={100} value={draft[side]} disabled={isLocked} onChange={(event) => onDraft({ ...draft, [side]: Number(event.target.value) || 0 })} />
    </label>
  );
  const foot = (
    <>
      <Tiles tiles={[{ name: LABEL.lead, value: points(view.lead) }, { name: LABEL.value, value: points(view.value) }, { name: LABEL.chance, value: percentWords(view.chance) }]} />
      {view.problem && <p className="problem">{countryProblemWords(world, state, to, view.problem)}</p>}
      <p className="muted">{LABEL.truce(bundle.balance.peace.truceTurns)}</p>
      <div className="buttons">
        <Act name={TEXT.cancel} onClick={onCancel} />
        <Act name={LABEL.offer} kind="main" isOff={isLocked || view.problem !== null} onClick={onOffer} />
      </div>
    </>
  );
  return (
    <Panel place="details" name={LABEL.name} about={to} foot={foot}>
      <Head title={LABEL.title(other.name)} flag={<FlagOf game={game} faction={to} />} banner={<Banner color={other.color} land={[...view.takeable, ...view.giveable]} />} onClose={onCancel} />
      <div className="body">
        <p className="muted">{LABEL.how}</p>
        {land(LABEL.take, LABEL.noTake, view.takeable, view.terms.take, to)}
        {money(LABEL.asked, 'asked', to)}
        {land(LABEL.give, LABEL.noGive, view.giveable, view.terms.give, player)}
        {money(LABEL.offered, 'offered', player)}
      </div>
    </Panel>
  );
}
