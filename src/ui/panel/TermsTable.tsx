import type { Game } from '../../core/game.ts';
import { helpedBy, punishedIn, warBetween } from '../../core/diplomacy.ts';
import { receiverOf } from '../../core/settlement.ts';
import { Banner } from '../art.tsx';
import { toggleTerm, type TermsDraft, type TermsView } from '../demand.ts';
import { gainInWar } from '../tyranny.ts';
import { countryProblemWords, numberWords, percentWords, placeName, pointWords, takenWords, TEXT } from '../words.ts';
import { CouncilRows } from './CouncilRows.tsx';
import { waitOf } from './PeaceActs.tsx';
import { Act, FlagOf, Head, Panel, Tiles } from './parts.tsx';
import { TyrannyBar } from './Tyranny.tsx';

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

/** What the player asks for and gives for peace while the war is still open. */
export function TermsTable({ game, draft, view, isLocked, onDraft, onOffer, onCancel }: Props) {
  const { world, state, bundle } = game;
  const { player } = state;
  const { to, parley } = draft;
  const main = parley ?? player;
  const war = warBetween(state, main, to);
  const other = state.factions[to];
  if (!war || !other) return null;
  /** The player is punished: it asks those who do it for peace, and can only give. */
  const isGivingIn = punishedIn(war) === main && parley === null;
  const others = helpedBy(state, war, 0).length;
  const { peace, tyranny } = bundle.balance;
  const gain = gainInWar.land(world, state, war, [...view.terms.take, ...view.terms.give].filter((province) => receiverOf(state, province) === player));
  const nameOf = (faction: number) => (faction === player ? TEXT.council.you : (state.factions[faction]?.name ?? '?'));
  /** The name within a sentence. */
  const inside = (faction: number) => (faction === player ? TEXT.council.you.toLocaleLowerCase('vi') : nameOf(faction));
  const helpers = view.seats.slice(1).map(({ faction }) => faction);

  const land = (name: string, none: string, provinces: readonly number[], chosen: readonly number[], owner: number, isLocked: boolean) => (
    <div className="row" role="group" aria-label={name}>
      <h3>{name}</h3>
      {provinces.length === 0 && <p className="muted">{none}</p>}
      <ul className="demands">
        {provinces.map((province) => ({ province, mood: takenWords(world, state, province) })).map(({ province, mood }) => (
          <li key={province}>
            <label>
              <input type="checkbox" checked={chosen.includes(province)} disabled={isLocked} onChange={() => onDraft(toggleTerm(state, draft, province))} />
              <span>{placeName(bundle, province)}{helpers.length > 0 && owner === to && <small>{LABEL.receives(nameOf(receiverOf(state, province)))}</small>}<small className={mood.isBad ? 'problem' : undefined}>{mood.text}</small></span>
              <strong>{pointWords(world.rules.peace.landPrice(world, war, owner, province))}</strong>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
  const treasury = (faction: number) => numberWords(Math.max(0, state.factions[faction]?.money ?? 0));
  const money = (name: string, side: 'asked' | 'offered', payer: number) => (
    <label className="men">
      <span>{name}<small>{payer === player ? LABEL.weHave(treasury(payer)) : payer === to ? LABEL.theyHave(treasury(payer)) : LABEL.theirs(nameOf(payer))}</small></span>
      <input type="number" min={0} step={100} value={draft[side]} disabled={isLocked || payer === parley} onChange={(event) => onDraft({ ...draft, [side]: Number(event.target.value) || 0 })} />
    </label>
  );
  const foot = (
    <>
      {gain > 0 && <TyrannyBar game={game} faction={player} name={TEXT.tyranny.grows} gain={gain} />}
      <Tiles tiles={[{ name: LABEL.lead, value: pointWords(view.lead) }, isGivingIn ? { name: TEXT.tyranny.giving, value: pointWords(0 - view.value) } : { name: LABEL.value, value: pointWords(view.value) }, { name: LABEL.chance, value: percentWords(view.chance) }]} />
      {view.problem && <p className="problem">{countryProblemWords(world, state, to, view.problem)}</p>}
      {parley === null && <p className="muted">{isGivingIn && tyranny ? TEXT.tyranny.truce(peace.truceTurns, tyranny.afterPeace) : LABEL.truce(peace.truceTurns)}</p>}
      <div className="buttons">
        <Act name={TEXT.cancel} onClick={onCancel} />
        <Act name={parley === null ? LABEL.offer : LABEL.agree} kind="main" isOff={isLocked || view.problem !== null} onClick={onOffer} />
      </div>
    </>
  );
  return (
    <Panel place="details" name={LABEL.name} about={to} foot={foot}>
      <Head title={isGivingIn ? TEXT.tyranny.title : LABEL.title(other.name)} note={isGivingIn ? TEXT.tyranny.led(other.name, others) : undefined} flag={<FlagOf game={game} faction={to} />} banner={<Banner color={other.color} land={[...view.takeable, ...view.giveable]} />} onClose={onCancel} />
      <div className="body">
        <p className="muted">{isGivingIn ? TEXT.tyranny.how : LABEL.how}</p>
        {view.mayAsk && land(LABEL.take, helpers.length > 0 ? LABEL.noTakeOf : LABEL.noTake, view.takeable, view.terms.take, to, isLocked)}
        {view.mayAsk && money(parley === null ? LABEL.asked : LABEL.helped(nameOf(parley)), 'asked', to)}
        {helpers.map((faction) => (
          <label key={faction} className="men">
            <span>{LABEL.helped(inside(faction))}<small>{LABEL.helpedNote(inside(faction))}</small></span>
            <input type="number" min={0} step={100} value={draft.helped[faction] ?? 0} disabled={isLocked} onChange={(event) => onDraft({ ...draft, helped: { ...draft.helped, [faction]: Number(event.target.value) || 0 } })} />
          </label>
        ))}
        {view.mayGive && land(parley === null ? LABEL.give : LABEL.gives(nameOf(parley)), parley === null ? LABEL.noGive : LABEL.noGiveOf(nameOf(parley)), view.giveable, view.terms.give, main, isLocked || parley !== null)}
        {view.mayGive && money(LABEL.offered, 'offered', main)}
        <CouncilRows game={game} seats={view.seats} wait={waitOf(state, war, main)} />
      </div>
    </Panel>
  );
}
