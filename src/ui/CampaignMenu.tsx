import type { PackIssue } from '../core/packs/types.ts';
import type { SavedNote } from './savedGames.ts';
import { SAVE_PROBLEM_WORDS, TEXT } from './words.ts';

const MAX_LISTED = 20;

export interface CampaignEntry { id: string; name: string; issues: PackIssue[]; saved: SavedNote | null }

interface Props {
  /** null while packs are being checked. */
  campaigns: CampaignEntry[] | null;
  packIssues: PackIssue[];
  isOpening: boolean;
  onNew: (id: string) => void;
  onContinue: (id: string) => void;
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

export function CampaignMenu({ campaigns, packIssues, isOpening, onNew, onContinue, onSettings }: Props) {
  return (
    <main className="menu">
      <h1>Campaign Commander</h1>
      {!campaigns && <p>{TEXT.menu.loading}</p>}
      {campaigns?.length === 0 && <p>{TEXT.menu.empty}</p>}
      <ul className="campaigns" aria-label={TEXT.menu.campaigns}>
        {(campaigns ?? []).map(({ id, name, issues, saved }) => {
          const isBroken = issues.some((issue) => issue.level === 'error');
          return (
            <li key={id}>
              <h2>{name}</h2>
              <div className="buttons">
                {saved?.turn != null && (
                  <button type="button" className="primary" aria-label={`${TEXT.menu.resume(saved.turn)}: ${name}`} disabled={isBroken || isOpening} onClick={() => onContinue(id)}>{TEXT.menu.resume(saved.turn)}</button>
                )}
                <button type="button" aria-label={`${TEXT.menu.start}: ${name}`} disabled={isBroken || isOpening} onClick={() => onNew(id)}>{TEXT.menu.start}</button>
              </div>
              {saved?.problem && <p className="problem">{SAVE_PROBLEM_WORDS[saved.problem]}</p>}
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
