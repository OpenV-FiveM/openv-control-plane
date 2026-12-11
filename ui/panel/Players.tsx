import type { PlayerRow } from '@openv/contracts';
import { Button, type ModuleViewProps } from '@openv/ui-kit';
import { Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

type Answer = { ok: true; value: PlayerRow[] } | { ok: false; reason: string };

const REFRESH_MS = 15_000;
const STATES: Record<PlayerRow['state'], string> = {
  connecting: 'Connecting',
  joined: 'Loading in',
  selecting: 'Choosing a character',
  active: 'Playing',
  dropping: 'Leaving',
  closed: 'Left',
};

function since(startedAt: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - startedAt) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** The `sessions` console command as a screen: who is online, read-only. */
export function Players({ request }: Pick<ModuleViewProps, 'request'>) {
  const [rows, setRows] = useState<PlayerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    setBusy(true);
    const answer = await request<Answer>('sessions');
    setBusy(false);
    setNow(Date.now());
    if (!answer) return setError('No answer from the game client');
    if (!answer.ok) return setError(`The server refused: ${answer.reason}`);
    setError(null);
    setRows(answer.value);
  }, [request]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const term = filter.trim().toLowerCase();
  const shown = [...(rows ?? [])]
    .sort((a, b) => a.source - b.source)
    .filter(
      (r) =>
        !term ||
        [r.name, r.character?.name ?? '', String(r.source), String(r.character?.stateId ?? '')].some((v) =>
          v.toLowerCase().includes(term),
        ),
    );
  const current = rows?.find((r) => r.sessionId === selected) ?? null;
  const playing = rows?.filter((r) => r.state === 'active').length ?? 0;

  return (
    <>
      <main className="cp__main">
        <header className="cp__header">
          <div className="cp__title ov-display">Players</div>
          <Button onClick={() => void load()} disabled={busy}>
            {busy ? 'Loading…' : 'Refresh'}
          </Button>
        </header>
        {rows && (
          <div className="cp__summary">
            {rows.length} online · {playing} playing a character · updates every 15 seconds
          </div>
        )}
        {error && <div className="cp__error">{error}</div>}
        <label className="cp-search">
          <Search size="1rem" />
          <input
            placeholder="Search by name, character, server id or state id"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <div className="cp-table">
          <div className="cp-table__head cp-table--players ov-display">
            <span>ID</span>
            <span>Player</span>
            <span>Character</span>
            <span>Online for</span>
          </div>
          {rows && shown.length === 0 && (
            <div className="cp__summary">{rows.length === 0 ? 'Nobody is online.' : 'Nobody matches.'}</div>
          )}
          {shown.map((r) => (
            <button
              key={r.sessionId}
              type="button"
              className={`cp-table__row cp-table--players${r.sessionId === selected ? ' cp-table__row--active' : ''}`}
              onClick={() => setSelected(r.sessionId)}
            >
              <span className="cp-table__muted">{r.source}</span>
              <span>{r.name || 'Unknown'}</span>
              <span className={r.character ? '' : 'cp-table__muted'}>
                {r.character ? r.character.name : STATES[r.state]}
              </span>
              <span className="cp-table__muted">{since(r.startedAt, now)}</span>
            </button>
          ))}
        </div>
      </main>
      <aside className="cp__detail">
        {current ? (
          <>
            <div className="cp__detail-title ov-display">{current.name || 'Unknown'}</div>
            <div className="cp__detail-meta">{STATES[current.state]}</div>
            <dl className="cp-facts">
              <dt>Server id</dt>
              <dd>{current.source}</dd>
              <dt>Account</dt>
              <dd>{current.accountId}</dd>
              <dt>Character</dt>
              <dd>
                {current.character
                  ? `${current.character.name} (state id ${current.character.stateId})`
                  : 'None in play'}
              </dd>
              <dt>Online since</dt>
              <dd>{utc(current.startedAt)}</dd>
              <dt>Session</dt>
              <dd className="cp-facts__code">{current.sessionId}</dd>
              <dt>Correlation id</dt>
              <dd className="cp-facts__code">{current.correlationId}</dd>
            </dl>
            <p className="cp__detail-text cp-table__muted">
              Everything this session did is logged under its correlation id.
            </p>
          </>
        ) : (
          <div className="cp-table__muted">Choose a player to see their session.</div>
        )}
      </aside>
    </>
  );
}
