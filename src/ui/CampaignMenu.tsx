import type { PackIssue } from '../core/packs/types.ts';
import { MODES, type Mode, type SavedNote } from './savedGames.ts';
import { SAVE_PROBLEM_WORDS, TEXT } from './words.ts';

const MAX_LISTED = 20;

export interface CampaignEntry { id: string; name: string; issues: PackIssue[]; saved: Record<Mode, SavedNote | null>; canFound: boolean }

interface Props {
  /** null while packs are being checked. */
  campaigns: CampaignEntry[] | null;
  packIssues: PackIssue[];
  isOpening: boolean;
  onNew: (id: string, mode: Mode) => void;
  onContinue: (id: string, mode: Mode) => void;
  onSettings: () => void;
}

function Issues({ issues, level }: { issues: PackIssue[]; level: PackIssue['level'] }) {
  const shown = (issues ?? []).filter((issue) => issue.level === level);
  if (shown.length === 0) return null;
  return (
    <ul className={level === 'error' ? 'issues' : 'issues warnings'}>
      {shown.slice(0, MAX_LISTED).map((issue) => (
        <li key={`${issue.file}/${issue.path}/${issue.message}`}>
          <code>{issue.file}</code>
          {issue.path && <> → <code>{issue.path}</code></>}
          <br />
          {issue.message}
        </li>
      ))}
      {shown.length > MAX_LISTED && <li>{TEXT.menu.more(shown.length - MAX_LISTED)}</li>}
    </ul>
  );
}

type Handlers = Pick<Props, 'onNew' | 'onContinue'>;

const { menu: LABEL } = TEXT;
/** Names of the buttons for whoever cannot see in which row they stand. */
const NEW_NAMES: Record<Mode, string> = { campaign: LABEL.start, founded: LABEL.ways.founded };
const RESUME_NAMES: Record<Mode, (turn: number) => string> = { campaign: LABEL.resume, founded: LABEL.resumeFounded };

/** Goes on with the saved game of one way to play, or begins a new one. */
function Buttons({ entry: { id, name, saved, canFound }, mode, isShut, isShort = false, onNew, onContinue }: Handlers & { entry: CampaignEntry; mode: Mode; isShut: boolean; isShort?: boolean }) {
  const turn = saved[mode]?.turn ?? null;
  const resume = turn === null ? '' : RESUME_NAMES[mode](turn);
  return (
    <div className="buttons">
      {turn !== null && <button type="button" className="primary" aria-label={`${resume}: ${name}`} disabled={isShut} onClick={() => onContinue(id, mode)}>{isShort ? LABEL.goOn : resume}</button>}
      {(mode === 'campaign' || canFound) && <button type="button" aria-label={`${NEW_NAMES[mode]}: ${name}`} disabled={isShut} onClick={() => onNew(id, mode)}>{LABEL.start}</button>}
    </div>
  );
}

const Problem = ({ saved }: { saved: SavedNote | null }) => saved?.problem && <p className="problem">{SAVE_PROBLEM_WORDS[saved.problem]}</p>;

/** Both ways to play, each with its own saved game. */
function Ways({ entry, ...rest }: Handlers & { entry: CampaignEntry; isShut: boolean }) {
  return (
    <ul className="ways">
      {MODES.map((mode) => {
        const saved = entry.saved[mode];
        return (
          <li key={mode}>
            <div>
              <strong>{LABEL.ways[mode]}</strong>
              <span className="muted">{saved?.turn != null ? LABEL.at(saved.name ?? '', saved.turn) : LABEL.about[mode]}</span>
            </div>
            <Buttons entry={entry} mode={mode} isShort {...rest} />
            <Problem saved={saved} />
          </li>
        );
      })}
    </ul>
  );
}

export function CampaignMenu({ campaigns, packIssues, isOpening, onNew, onContinue, onSettings }: Props) {
  return (
    <main className="menu">
      <h1>Campaign Commander</h1>
      {!campaigns && <p>{TEXT.menu.loading}</p>}
      {campaigns?.length === 0 && <p>{TEXT.menu.empty}</p>}
      <ul className="campaigns" aria-label={TEXT.menu.campaigns}>
        {(campaigns ?? []).map((entry) => {
          const { id, name, issues, saved, canFound } = entry;
          const isShut = isOpening || issues.some((issue) => issue.level === 'error');
          // A game that was begun with a country of one's own goes on, even when the packs can no longer found one.
          const hasWays = canFound || saved.founded !== null;
          return (
            <li key={id}>
              <h2>{name}</h2>
              {hasWays && <Ways entry={entry} isShut={isShut} onNew={onNew} onContinue={onContinue} />}
              {!hasWays && <Buttons entry={entry} mode="campaign" isShut={isShut} onNew={onNew} onContinue={onContinue} />}
              {!hasWays && <Problem saved={saved.campaign} />}
              <Issues issues={issues} level="error" />
              <Issues issues={issues} level="warning" />
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={onSettings}>{TEXT.settings.name}</button>
      {packIssues.length > 0 && (
        <section className="pack-errors">
          <h2>{TEXT.menu.packIssues}</h2>
          <Issues issues={packIssues} level="error" />
        </section>
      )}
      <p className="credit">{TEXT.menu.credit}</p>
    </main>
  );
}
