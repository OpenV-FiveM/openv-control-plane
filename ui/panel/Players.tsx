import type { PlayerRow, RoleView } from '@openv/contracts';
import { Button, type ModuleViewProps } from '@openv/ui-kit';
import { ArrowLeft, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useLive } from './live.ts';
import { PlayerAccess, type Answer as AccessAnswer } from './Access.tsx';
import { PlayerActivity } from './PlayerActivity.tsx';
import { PlayerOverview } from './PlayerOverview.tsx';

type Tab = 'overview' | 'activity' | 'permissions';
const TAB_LABELS: Record<Tab, string> = {
  overview: 'Overview',
  activity: 'Activity',
  permissions: 'Permissions',
};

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

/** Who is online; open a player to see their session and manage their roles and personal permissions. */
export function Players({ request, canManage }: Pick<ModuleViewProps, 'request'> & { canManage: boolean }) {
  const [rows, setRows] = useState<PlayerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<{ accountId: number; sessionId: string | null } | null>(null);
  const [filter, setFilter] = useState('');
  const [offline, setOffline] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [roles, setRoles] = useState<RoleView[] | null>(null);
  const [tab, setTab] = useState<Tab>('overview');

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

  // With the realtime sidecar, a join, leave or character change refreshes the list (at most once a second);
  // without it, the list refreshes every 15 seconds.
  const soon = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useLive(request, 'sessions', true, () => {
    soon.current ??= setTimeout(() => {
      soon.current = null;
      void load();
    }, 1000);
  });

  useEffect(() => {
    void load();
    const timer =
      live === 'socket'
        ? setInterval(() => setNow(Date.now()), 30_000)
        : setInterval(() => void load(), REFRESH_MS);
    return () => {
      clearInterval(timer);
      if (soon.current) clearTimeout(soon.current);
      soon.current = null;
    };
  }, [load, live]);

  useEffect(() => {
    if (!canManage) return;
    const loadRoles = async () => {
      const answer = await request<AccessAnswer<RoleView[]>>('roles');
      if (answer?.ok) setRoles(answer.value);
    };
    void loadRoles();
  }, [request, canManage]);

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
  const playing = rows?.filter((r) => r.state === 'active').length ?? 0;
  const current = opened?.sessionId ? (rows?.find((r) => r.sessionId === opened.sessionId) ?? null) : null;

  const openOffline = (e: FormEvent) => {
    e.preventDefault();
    const id = Number(offline.trim());
    if (!Number.isInteger(id) || id <= 0) return;
    setTab('overview');
    setOpened({ accountId: id, sessionId: null });
  };

  if (opened) {
    const title = current?.name || (opened.sessionId ? 'Unknown' : `Account ${opened.accountId}`);
    return (
      <>
        <main className="cp__main">
          <header className="cp__header">
            <div className="cp-player__title">
              <button type="button" className="cp-back" onClick={() => setOpened(null)}>
                <ArrowLeft size="1rem" /> All players
              </button>
              <div className="cp__title ov-display">{title}</div>
            </div>
          </header>
          <div className="cp__summary">
            {current
              ? `${current.character ? current.character.name : STATES[current.state]} · server id ${current.source}`
              : opened.sessionId
                ? 'This player has left.'
                : 'Not online right now.'}
          </div>
          <div className="cp-tabs cp-tabs--page">
            {(['overview', 'activity', ...(canManage ? ['permissions'] : [])] as Tab[]).map((t) => (
              <button
                key={t}
                type="button"
                className={`cp-tabs__tab${tab === t ? ' cp-tabs__tab--active' : ''}`}
                onClick={() => setTab(t)}
              >
                {TAB_LABELS[t]}
              </button>
            ))}
          </div>
          <div className="cp-page">
            {tab === 'overview' && (
              <PlayerOverview
                accountId={opened.accountId}
                playingId={current?.character?.id ?? null}
                request={request}
              />
            )}
            {tab === 'activity' && <PlayerActivity accountId={opened.accountId} request={request} />}
            {tab === 'permissions' && canManage && (
              <PlayerAccess accountId={opened.accountId} roles={roles} request={request} />
            )}
          </div>
        </main>
        <aside className="cp__detail">
          <div className="cp__detail-title ov-display">Session</div>
          {current ? (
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
              <dt>Online for</dt>
              <dd>{since(current.startedAt, now)}</dd>
              <dt>Joined</dt>
              <dd>{utc(current.startedAt)}</dd>
              <dt>Session</dt>
              <dd className="cp-facts__code">{current.sessionId}</dd>
              <dt>Correlation id</dt>
              <dd className="cp-facts__code">{current.correlationId}</dd>
            </dl>
          ) : (
            <dl className="cp-facts">
              <dt>Account</dt>
              <dd>{opened.accountId}</dd>
            </dl>
          )}
          {current && (
            <p className="cp__detail-text cp-table__muted">
              Everything this session did is logged under its correlation id.
            </p>
          )}
        </aside>
      </>
    );
  }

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
              className="cp-table__row cp-table--players"
              onClick={() => {
                setTab('overview');
                setOpened({ accountId: r.accountId, sessionId: r.sessionId });
              }}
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
        <div className="cp__detail-title ov-display">Open a player</div>
        <p className="cp__detail-text">
          Click someone in the list to see their session{canManage ? ', roles and personal permissions' : ''}.
        </p>
        {canManage && (
          <form className="cp-offline" onSubmit={openOffline}>
            <div className="cp-form__label">Someone who is offline?</div>
            <div className="cp-form__inline">
              <input
                className="ov-control"
                inputMode="numeric"
                placeholder="Their account number"
                value={offline}
                onChange={(e) => setOffline(e.target.value.replace(/\D/g, ''))}
              />
              <Button type="submit" disabled={offline === ''}>
                Open
              </Button>
            </div>
            <div className="cp-form__hint">
              The account number is shown on their page while they are online.
            </div>
          </form>
        )}
      </aside>
    </>
  );
}
