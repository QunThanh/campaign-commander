import { useCallback, useState } from 'react';
import { FOUNDED, tidyName, type NewCountry } from '../../core/founding.ts';
import type { Difficulty, FlagKit } from '../../core/packs/types.ts';
import type { World } from '../../core/rules.ts';
import type { OwnFlag } from '../../core/state.ts';
import type { Choice } from '../../core/story.ts';
import { BundleContext } from '../art.tsx';
import type { SavedNote } from '../savedGames.ts';
import { StoryScreen } from '../StoryScreen.tsx';
import { LandScreen } from './LandScreen.tsx';
import { MakeScreen } from './MakeScreen.tsx';
import { NO_LAND, type Land } from './pickLand.ts';
import { SumScreen } from './SumScreen.tsx';

/** Everything the player has chosen so far. It outlasts every step, so that going back loses nothing. */
export interface Draft { land: Land; name: string; king: string; color: string; flag: OwnFlag; difficulty: Difficulty; story: Choice[] }

const FALLBACK = '#808080';
const newDraft = ({ paints, inks, designs }: FlagKit): Draft => ({
  land: NO_LAND, name: '', king: '', color: paints[0] ?? FALLBACK, difficulty: 'normal', story: [],
  flag: { design: designs[0]?.id ?? '', emblem: null, second: inks[0] ?? FALLBACK, ink: inks[1] ?? inks[0] ?? FALLBACK },
});

type Step = 'land' | 'make' | 'story';

interface Props {
  world: World;
  kit: FlagKit;
  /** Decides which stories are told. */
  seed: number;
  /** The saved game that a new one would replace. */
  saved: SavedNote | null;
  onStart: (founding: NewCountry, difficulty: Difficulty, story: Choice[]) => void;
  onCancel: () => void;
}

/** Founding a country: land, flag and names, the life of its king, and what it all adds up to. */
export function FoundScreen({ world, kit, seed, saved, onStart, onCancel }: Props) {
  const [step, setStep] = useState<Step>('land');
  const [draft, setDraft] = useState(() => newDraft(kit));
  const onDraft = useCallback((change: Partial<Draft>) => setDraft((all) => ({ ...all, ...change })), []);
  const onLand = useCallback((land: Land) => onDraft({ land }), [onDraft]);
  const onAnswers = useCallback((story: Choice[]) => onDraft({ story }), [onDraft]);

  const { land, name, king, color, flag, difficulty, story } = draft;
  const country: NewCountry = { ...land, name: tidyName(name), king: tidyName(king), color, flag };
  const renderSum = (choices: Choice[], onBack: () => void) => (
    <SumScreen world={world} country={country} story={choices} difficulty={difficulty} saved={saved}
      onDifficulty={(one) => onDraft({ difficulty: one })} onStart={() => onStart(country, difficulty, choices)} onBack={onBack} />
  );
  const renderStep = () => {
    if (step === 'land') return <LandScreen world={world} land={land} color={color} onLand={onLand} onNext={() => setStep('make')} onBack={onCancel} />;
    if (step === 'make') return <MakeScreen world={world} kit={kit} draft={draft} onDraft={onDraft} onNext={() => setStep('story')} onBack={() => setStep('land')} />;
    const { stories } = world.bundle;
    const onBack = () => setStep('make');
    // A campaign without stories goes straight on to the last page.
    if (!stories) return renderSum([], onBack);
    return <StoryScreen world={world} stories={stories} player={FOUNDED} seed={seed} isRandom={false} answered={story} onAnswers={onAnswers} onBack={onBack} renderSum={renderSum} />;
  };
  return <BundleContext value={world.bundle}>{renderStep()}</BundleContext>;
}
