import type { AccountCharacter } from '@openv/contracts';
import type { ModuleViewProps } from '@openv/ui-kit';
import { useEffect, useState } from 'react';

type Answer = { ok: true; value: AccountCharacter[] } | { ok: false; reason: string };

const day = (ms: number | null) => (ms === null ? 'Never' : new Date(ms).toISOString().slice(0, 10));

/** A player page's Overview: every character on the account, the one in play marked. */
export function PlayerOverview({
  accountId,
  playingId,
  request,
}: {
  accountId: number;
  playingId: number | null;
  request: ModuleViewProps['request'];
}) {
  const [characters, setCharacters] = useState<AccountCharacter[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      const answer = await request<Answer>('characters', { accountId });
      if (!answer) return setError('No answer from the game client');
      if (!answer.ok) return setError(`Could not load their characters (${answer.reason})`);
      setCharacters(answer.value);
    };
    void load();
  }, [request, accountId]);

  if (error) return <div className="cp__error">{error}</div>;
  if (!characters) return <div className="cp__summary">Loading…</div>;
  const kept = characters.filter((c) => c.deletedAt === null).length;
  return (
    <section className="cp-roles__block">
      <div className="cp-menu__heading">Characters</div>
      <div className="cp__summary">
        {kept} character{kept === 1 ? '' : 's'}
        {characters.length > kept ? `, ${characters.length - kept} deleted` : ''}
      </div>
      {characters.length > 0 && (
        <div className="cp-table">
          <div className="cp-table__head cp-table--chars ov-display">
            <span>Name</span>
            <span>State id</span>
            <span>Born</span>
            <span>Last played</span>
          </div>
          {characters.map((c) => (
            <div
              key={c.id}
              className={`cp-table__row cp-table--chars${c.deletedAt === null ? '' : ' cp-table__row--gone'}`}
            >
              <span>
                {c.firstName} {c.lastName}
                {c.id === playingId && <span className="cp-tag">Playing now</span>}
                {c.deletedAt !== null && (
                  <span className="cp-tag cp-tag--muted">Deleted {day(c.deletedAt)}</span>
                )}
              </span>
              <span className="cp-table__muted">{c.stateId}</span>
              <span className="cp-table__muted">{c.dob}</span>
              <span className="cp-table__muted">{day(c.lastPlayedAt)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
