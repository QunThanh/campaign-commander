import { useState } from 'react';
import { annexOffer, annexProblem } from '../../core/annex.ts';
import type { Game } from '../../core/game.ts';
import { provincesOf } from '../../core/peace.ts';
import { Banner } from '../art.tsx';
import type { AnnexDraft } from '../selection.ts';
import { annexWords, countryProblemWords, numberWords, placeName, supportWords, TEXT } from '../words.ts';
import { Act, FlagOf, Head, Panel } from './parts.tsx';

interface Props {
  game: Game;
  annex: AnnexDraft;
  isLocked: boolean;
  onAnnex: (annex: AnnexDraft) => void;
  onAsk: () => void;
  onCancel: () => void;
}

const { annex: LABEL } = TEXT;

/** Which provinces of a vassal or a chieftain the player wants, how they would vote today, and what they cost. */
export function AnnexTable({ game, annex, isLocked, onAnnex, onAsk, onCancel }: Props) {
  const { world, state, bundle } = game;
  const { player } = state;
  const { of, provinces } = annex;
  /** The province whose reasons are shown. */
  const [shown, setShown] = useState<number | null>(null);
  const country = state.factions[of];
  if (!country) return null;
  const theirs = provincesOf(state, of);
  const { prices } = annexOffer(world, state, player, of, theirs);
  const { price, short, answer } = annexWords(world, state, of, provinces);
  const problem = annexProblem(world, state, player, of);
  const onToggle = (province: number) => onAnnex({ of, provinces: provinces.includes(province) ? provinces.filter((one) => one !== province) : theirs.filter((one) => one === province || provinces.includes(one)) });

  const foot = (
    <>
      <p>{provinces.length > 0 ? price : LABEL.none}</p>
      {short && <p className="problem">{short}</p>}
      <p>{answer}</p>
      <p className="muted">{LABEL.noRefund(bundle.balance.vassals.annexAt)}</p>
      {problem && <p className="problem">{countryProblemWords(world, state, of, problem)}</p>}
      <div className="buttons">
        <Act name={TEXT.cancel} onClick={onCancel} />
        <Act name={LABEL.ask} kind="main" isOff={isLocked || problem !== null || provinces.length === 0} onClick={onAsk} />
      </div>
    </>
  );
  return (
    <Panel place="details" name={LABEL.name} about={of} foot={foot}>
      <Head title={LABEL.title(country.name)} flag={<FlagOf game={game} faction={of} />} banner={<Banner color={country.color} land={theirs} />} onClose={onCancel} />
      <div className="body">
        <p className="muted">{LABEL.how}</p>
        <ul className="demands">
          {theirs.map((province) => {
            const { percent, isFor, reasons } = supportWords(world, state, of, province);
            const name = placeName(bundle, province);
            return (
              <li key={province}>
                <div className="vote">
                  <label>
                    <input type="checkbox" checked={provinces.includes(province)} disabled={isLocked} onChange={() => onToggle(province)} />
                    <span>{name}<small>{province === country.capital ? `${LABEL.capital}, ` : ''}{LABEL.price(numberWords(prices[province] ?? 0))}</small></span>
                  </label>
                  <button type="button" className={isFor ? 'percent' : 'percent against'} aria-label={LABEL.reasonsOf(name, percent)} aria-expanded={shown === province} onClick={() => setShown(shown === province ? null : province)}>{percent}</button>
                </div>
                {shown === province && <dl className="facts">{reasons.flatMap(({ name: reason, value }) => [<dt key={reason}>{reason}</dt>, <dd key={`${reason}/value`}>{value}</dd>])}</dl>}
              </li>
            );
          })}
        </ul>
      </div>
    </Panel>
  );
}
