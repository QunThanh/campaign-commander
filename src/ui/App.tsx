import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadCatalog } from '../core/packs/catalog.ts';
import { FOUNDED } from '../core/founding.ts';
import type { Catalog } from '../core/packs/types.ts';
import type { World } from '../core/rules.ts';
import { startGame, type StartOptions } from '../core/setup.ts';
import type { GameState } from '../core/state.ts';
import { boonsOf, type Choice } from '../core/story.ts';
import { Paints } from './art.tsx';
import { exposeForTests, newSeed, packSource } from './bridge.ts';
import { CampaignMenu, type CampaignEntry } from './CampaignMenu.tsx';
import { FoundScreen } from './found/FoundScreen.tsx';
import { GameScreen } from './GameScreen.tsx';
import { ShortcutContext } from './keys.ts';
import { loadWorld } from './loadWorld.ts';
import { canFound, noteOf, readSaved, type Mode, type SavedNote } from './savedGames.ts';
import { SetupScreen, type Picked, type Way } from './SetupScreen.tsx';
import { SettingsScreen } from './SettingsScreen.tsx';
import { PreferencesContext, readPreferences, writePreferences, type Preferences } from './preferences.ts';
import { readShortcuts, writeShortcuts, type Shortcuts } from './shortcuts.ts';
import { SoundBox, SoundContext } from './soundBox.ts';
import { StoryScreen } from './StoryScreen.tsx';

type Screen =
  | { kind: 'menu' }
  | { kind: 'settings' }
  /** `saved` is the game that starting a new one would replace. */
  | { kind: 'setup'; world: World; saved: SavedNote | null; seed: number; picked: Picked | null }
  /** `seed` decides the stories, and stays the same when the player goes back to choose a lord. */
  | { kind: 'story'; world: World; saved: SavedNote | null; seed: number; picked: Picked; isRandom: boolean }
  | { kind: 'found'; world: World; saved: SavedNote | null; seed: number }
  /** A new key per opening: a map canvas cannot be used again after its screen closed. */
  | { kind: 'game'; world: World; start: GameState; key: number };

/** What the menu says about a campaign that can be played. */
const notesOf = async (world: World): Promise<Pick<CampaignEntry, 'saved' | 'canFound'>> =>
  ({ saved: { campaign: await noteOf(world, 'campaign'), founded: await noteOf(world, 'founded') }, canFound: canFound(world.bundle) });
const NO_NOTES: Pick<CampaignEntry, 'saved' | 'canFound'> = { saved: { campaign: null, founded: null }, canFound: false };

/** One for the app: a sound may outlast the screen it began on. */
function openSounds(): SoundBox {
  const heard: string[] = [];
  exposeForTests(heard, '__sounds');
  return new SoundBox(packSource, undefined, (id) => heard.push(id));
}

export function App() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignEntry[] | null>(null);
  const [screen, setScreen] = useState<Screen>({ kind: 'menu' });
  const [isOpening, setIsOpening] = useState(false);
  const [shortcuts, setShortcuts] = useState(readShortcuts);
  const [preferences, setPreferences] = useState(readPreferences);
  const [sounds] = useState(openSounds);
  // State updates arrive too late to stop the second click of a double click.
  const openingRef = useRef(false);
  const openCountRef = useRef(0);

  const update = useCallback((id: string, change: Partial<CampaignEntry>) => {
    setCampaigns((entries) => (entries ?? []).map((entry) => (entry.id === id ? { ...entry, ...change } : entry)));
  }, []);

  /** Loads a campaign again, because its files may have changed since the menu was shown. */
  const withWorld = useCallback(async (id: string, run: (world: World) => Promise<void>) => {
    if (!catalog || openingRef.current) return;
    openingRef.current = true;
    setIsOpening(true);
    try {
      const { world, issues } = await loadWorld(packSource, catalog, id);
      update(id, { issues });
      if (world) await run(world);
    } finally {
      openingRef.current = false;
      setIsOpening(false);
    }
  }, [catalog, update]);

  const play = useCallback((world: World, start: GameState) => {
    sounds.use(world.bundle.symbolsDirs);
    setScreen({ kind: 'game', world, start, key: ++openCountRef.current });
  }, [sounds]);

  const onNew = useCallback((id: string, mode: Mode) => withWorld(id, async (world) => {
    const saved = await noteOf(world, mode);
    if (mode === 'campaign') return setScreen({ kind: 'setup', world, saved, seed: newSeed(), picked: null });
    // The files may have changed since the menu was shown.
    if (!canFound(world.bundle)) return update(id, await notesOf(world));
    sounds.use(world.bundle.symbolsDirs);
    setScreen({ kind: 'found', world, saved, seed: newSeed() });
  }), [sounds, update, withWorld]);

  const onContinue = useCallback((id: string, mode: Mode) => withWorld(id, async (world) => {
    const saved = await readSaved(world, mode);
    if (saved?.state) return play(world, saved.state);
    // The file has changed since the menu was shown.
    update(id, await notesOf(world));
  }), [play, update, withWorld]);

  const start = useCallback((world: World, picked: Picked & Pick<StartOptions, 'founding'>, story: Choice[]) => {
    const { stories } = world.bundle;
    play(world, startGame(world, { ...picked, seed: newSeed(), story, boons: stories ? boonsOf(stories, story) : [] }));
  }, [play]);

  const onPicked = useCallback((picked: Picked, way: Way) => {
    if (screen.kind !== 'setup') return;
    const { world, saved, seed } = screen;
    if (way === 'plain') return start(world, picked, []);
    sounds.use(world.bundle.symbolsDirs);
    setScreen({ kind: 'story', world, saved, seed, picked, isRandom: way === 'random' });
  }, [screen, sounds, start]);

  const onExit = useCallback(async (world: World) => {
    update(world.bundle.manifest.id, await notesOf(world));
    setScreen({ kind: 'menu' });
  }, [update]);

  const onShortcuts = useCallback((all: Shortcuts) => {
    setShortcuts(all);
    writeShortcuts(all);
  }, []);

  const onPreferences = useCallback((change: Partial<Preferences>) => setPreferences((all) => ({ ...all, ...change })), []);
  useEffect(() => writePreferences(preferences), [preferences]);
  useEffect(() => sounds.setOn(preferences.hasSound), [preferences.hasSound, sounds]);
  const choice = useMemo(() => ({ preferences, onPreferences }), [onPreferences, preferences]);

  const onCancel = useCallback(() => setScreen({ kind: 'menu' }), []);

  useEffect(() => {
    const check = async (found: Catalog, id: string): Promise<Omit<CampaignEntry, 'id' | 'name'>> => {
      const { world, issues } = await loadWorld(packSource, found, id);
      return { issues, ...(world ? await notesOf(world) : NO_NOTES) };
    };
    const checkAll = async () => {
      const found = await loadCatalog(packSource);
      const entries: CampaignEntry[] = [];
      // One at a time: decoded maps are large and only a few lines about each are kept.
      for (const [id, { manifest }] of found.packs.campaigns) entries.push({ id, name: manifest.name, ...(await check(found, id)) });
      setCatalog(found);
      setCampaigns(entries);
    };
    void checkAll();
  }, []);

  const renderStory = ({ world, saved, seed, picked, isRandom }: Extract<Screen, { kind: 'story' }>) => {
    const { stories } = world.bundle;
    if (!stories) return null;
    return (
      <StoryScreen world={world} stories={stories} player={picked.player} seed={seed} isRandom={isRandom}
        onStart={(story) => start(world, picked, story)} onBack={() => setScreen({ kind: 'setup', world, saved, seed, picked })} />
    );
  };
  const renderFound = ({ world, saved, seed }: Extract<Screen, { kind: 'found' }>) => {
    const { flagKit } = world.bundle;
    if (!flagKit) return null;
    return (
      <FoundScreen world={world} kit={flagKit} seed={seed} saved={saved} onCancel={onCancel}
        onStart={(founding, difficulty, story) => start(world, { player: FOUNDED, difficulty, founding }, story)} />
    );
  };
  const renderScreen = () => {
    if (screen.kind === 'game') return <GameScreen key={screen.key} world={screen.world} start={screen.start} onExit={onExit} />;
    if (screen.kind === 'setup') return <SetupScreen world={screen.world} saved={screen.saved} picked={screen.picked} onStart={onPicked} onCancel={onCancel} />;
    if (screen.kind === 'story') return renderStory(screen);
    if (screen.kind === 'found') return renderFound(screen);
    if (screen.kind === 'settings') return <SettingsScreen shortcuts={shortcuts} onChange={onShortcuts} onBack={onCancel} />;
    return <CampaignMenu campaigns={campaigns} packIssues={catalog?.issues ?? []} isOpening={isOpening} onNew={onNew} onContinue={onContinue} onSettings={() => setScreen({ kind: 'settings' })} />;
  };
  return <ShortcutContext value={shortcuts}><PreferencesContext value={choice}><SoundContext value={sounds}><Paints />{renderScreen()}</SoundContext></PreferencesContext></ShortcutContext>;
}
