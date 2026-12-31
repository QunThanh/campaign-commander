import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Game } from '../../core/game.ts';
import { Icon } from '../art.tsx';
import type { IconName } from '../icons.ts';
import { sectionsOf, type Sign, type SignKind } from '../pacts.ts';
import { signWords, TEXT } from '../words.ts';
import { FlagOf } from './parts.tsx';

const SIGN_ICONS: Record<SignKind, IconName> = {
  war: 'crossed-swords', lord: 'crown', vassal: 'kneel', ally: 'shaking-hands', improve: 'plus', provoke: 'minus', annex: 'scroll-quill', truce: 'dove', friend: 'heart', hostile: 'broken-heart',
};

/** The flag of a country with what it is to somebody in the corner. */
export const SignedFlag = ({ game, sign: { kind, on } }: { game: Game; sign: Sign }) => (
  <span className="pact"><FlagOf game={game} faction={on} /><span className={`sign ${kind}`}><Icon name={SIGN_ICONS[kind]} /></span></span>
);

/** Pixels between a flag and what is told about it, and the least from the edge of the window. */
const GAP = 8;

/** Lies over everything, since a panel cuts off what sticks out of it: above the flag, or below where there is no room. */
function Tip({ over, name, text }: { over: Element; name: string; text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const tip = ref.current;
    if (!tip) return;
    const { left, top, bottom } = over.getBoundingClientRect();
    const { offsetWidth, offsetHeight } = tip;
    const above = top - offsetHeight - GAP;
    tip.style.left = `${Math.max(GAP, Math.min(innerWidth - offsetWidth - GAP, left))}px`;
    tip.style.top = `${above >= GAP ? above : Math.min(innerHeight - offsetHeight - GAP, bottom + GAP)}px`;
  });
  return createPortal(<div className="tip" role="tooltip" ref={ref}><b>{name}</b>{text}</div>, document.body);
}

interface PactProps { game: Game; sign: Sign; onFaction: (faction: number) => void }
function Pact({ game, sign, onFaction }: PactProps) {
  const [over, setOver] = useState<Element | null>(null);
  const frameRef = useRef(0);
  const onHide = useCallback(() => {
    cancelAnimationFrame(frameRef.current);
    setOver(null);
  }, []);
  // Focus scrolls the flag into sight, which is heard of in the next frame: only then does it stand still.
  const onFocus = ({ currentTarget }: { currentTarget: Element }) => {
    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => setOver(currentTarget));
  };
  const onClick = () => {
    onHide();
    onFaction(sign.on);
  };
  useEffect(() => () => cancelAnimationFrame(frameRef.current), []);
  useEffect(() => {
    if (!over) return;
    addEventListener('scroll', onHide, { capture: true });
    return () => removeEventListener('scroll', onHide, { capture: true });
  }, [onHide, over]);

  const name = game.state.factions[sign.on]?.name ?? '?';
  const words = signWords(sign);
  return (
    <button type="button" aria-label={`${name}: ${words}`} onMouseEnter={({ currentTarget }) => setOver(currentTarget)} onMouseLeave={onHide} onFocus={onFocus} onBlur={onHide} onClick={onClick}>
      <SignedFlag game={game} sign={sign} />
      {over && <Tip over={over} name={name} text={words} />}
    </button>
  );
}

/** Whom a country fights, sides with and works on, and who likes it or not: a flag with a sign for each. */
export function Pacts({ game, faction, onFaction }: { game: Game; faction: number; onFaction: (faction: number) => void }) {
  const sections = sectionsOf(game.world, game.state, faction);
  if (sections.length === 0) return null;
  return (
    <div className="pacts">
      {sections.map(({ id, signs }) => (
        <section key={id} aria-label={TEXT.pacts[id]}>
          <h3>{TEXT.pacts[id]}</h3>
          <div className="flags">{signs.map((sign) => <Pact key={`${sign.kind}/${sign.on}`} game={game} sign={sign} onFaction={onFaction} />)}</div>
        </section>
      ))}
    </div>
  );
}
