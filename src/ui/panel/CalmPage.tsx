import type { Command } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import { forecast, guardMissing, stabilityStep } from '../../core/stability.ts';
import { forecastWords, numberWords, placeName, signedWords, stabilityWords, stepRows, TAX_NAMES, TEXT, turnsWords } from '../words.ts';
import { Act, Head, Panel, Tiles } from './parts.tsx';

interface Props {
  game: Game;
  province: number;
  isLocked: boolean;
  onRun: (command: Command) => void;
  onTax: () => void;
  onBack: () => void;
  onClose: () => void;
}

const { calm: LABEL } = TEXT;

/** How content the people of an own province are, why, and everything that can be done about it. */
export function CalmPage({ game, province, isLocked, onRun, onTax, onBack, onClose }: Props) {
  const { world, state, bundle } = game;
  const { rules } = world;
  const { stability, assimilation } = bundle.balance;
  const rows = stepRows(rules.stability.change(world, state, province));
  const next = forecastWords(forecast(world, state, province));
  const missing = guardMissing(world, state, province);
  const going = state.assimilation[province] ?? null;
  const isForeign = rules.stability.foreignShare(state, province) > 0;
  const cost = numberWords(rules.economy.assimilationCost(world, state, province));
  const level = state.factions[state.player]?.taxLevel;

  return (
    <Panel place="details" name={LABEL.name} about={province}>
      <Head title={LABEL.name} note={placeName(bundle, province)} onBack={onBack} onClose={onClose} />
      <div className="body">
        <Tiles tiles={[{ name: LABEL.now, value: stabilityWords(state.stability[province] ?? 100) }, { name: LABEL.step, value: signedWords(stabilityStep(world, state, province)) }]} />
        {rules.stability.isRioting(world, state, province) && <p className="problem">{TEXT.province.rioting}</p>}
        {next && <p className="problem">{next}</p>}
        <div className="row">
          <h3>{LABEL.why}</h3>
          {rows.length === 0 && <p className="muted">{LABEL.steady}</p>}
          <dl className="facts steps">{rows.flatMap(([name, value]) => [<dt key={name}>{name}</dt>, <dd key={`${name}/value`}>{value}</dd>])}</dl>
        </div>
        <p className="muted">{missing > 0 ? LABEL.unguarded(missing, stability.guard) : LABEL.guarded(stability.guard)}</p>
        {bundle.campaign.cultures.length > 0 && !isForeign && <p className="muted">{LABEL.same}</p>}
        {isForeign && (
          <>
            <Act
              name={going ? LABEL.stop : LABEL.assimilate} note={going ? LABEL.going(cost, turnsWords(going.left)) : LABEL.price(cost, assimilation.turns)}
              icon={going ? 'cancel' : 'three-friends'} isOff={isLocked} onClick={() => onRun({ type: going ? 'stopAssimilation' : 'assimilate', province })}
            />
            <p className="muted">{LABEL.meanwhile(going !== null, stability.assimilating)}</p>
          </>
        )}
        <Act name={LABEL.taxes} note={level && TAX_NAMES[level]} icon="two-coins" onClick={onTax} />
      </div>
    </Panel>
  );
}
