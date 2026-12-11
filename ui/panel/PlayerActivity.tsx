import {
  TELEMETRY_EVENT_LABELS,
  TELEMETRY_STREAM_LABELS,
  TELEMETRY_STREAMS,
  type AccountCharacter,
  type ActivityEvent,
  type TelemetryStream,
} from '@openv/contracts';
import { Button, type ModuleViewProps } from '@openv/ui-kit';
import { useCallback, useEffect, useState } from 'react';

type Answer = { ok: true; value: { events: ActivityEvent[]; more: boolean } } | { ok: false; reason: string };

const labelOf = (name: string) => (TELEMETRY_EVENT_LABELS as Record<string, string>)[name] ?? name;

/** A principal as staff read it. This player, and their own characters, show as "them". */
function who(principal: string | null, accountId: number, own: ReadonlyMap<number, string>): string | null {
  if (!principal) return null;
  if (principal === `account:${accountId}`) return 'them';
  if (principal === 'system:console') return 'the server console';
  const [kind, id] = principal.split(':');
  if (kind === 'character' && own.has(Number(id))) return 'them';
  if (kind === 'account') return `account ${id}`;
  if (kind === 'character') return `character ${id}`;
  if (kind === 'resource') return id ?? principal;
  if (kind === 'system') return 'the server';
  return principal;
}

/** `stateId` → "State id". */
const words = (key: string) => {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

function details(data: string | null): [string, string][] {
  if (!data) return [];
  try {
    const parsed = JSON.parse(data) as unknown;
    if (typeof parsed !== 'object' || parsed === null) return [['Details', String(parsed)]];
    return Object.entries(parsed).map(([k, v]) => [words(k), typeof v === 'string' ? v : JSON.stringify(v)]);
  } catch {
    return [['Details', data]];
  }
}

/** What an event was about, in words: their own account or character by name. */
function about(subject: string, accountId: number, own: ReadonlyMap<number, string>): string {
  if (subject === `account:${accountId}`) return 'Them';
  const [kind, id] = subject.split(':');
  if (kind === 'character' && own.has(Number(id))) return `Their character ${own.get(Number(id))}`;
  return subject;
}

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const timeOf = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/** A player page's Activity: what they did and what happened to them, newest first. */
export function PlayerActivity({
  accountId,
  request,
}: {
  accountId: number;
  request: ModuleViewProps['request'];
}) {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [more, setMore] = useState(false);
  const [stream, setStream] = useState<TelemetryStream | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [own, setOwn] = useState<ReadonlyMap<number, string>>(new Map());

  useEffect(() => {
    const loadOwn = async () => {
      const answer = await request<{ ok: true; value: AccountCharacter[] } | { ok: false }>('characters', {
        accountId,
      });
      if (answer?.ok) setOwn(new Map(answer.value.map((c) => [c.id, `${c.firstName} ${c.lastName}`])));
    };
    void loadOwn();
  }, [request, accountId]);

  const load = useCallback(
    async (before: number | null) => {
      setBusy(true);
      const answer = await request<Answer>('activity', { accountId, before, stream });
      setBusy(false);
      if (!answer) return setError('No answer from the game client');
      if (!answer.ok)
        return setError(
          answer.reason === 'forbidden'
            ? 'You can’t see player activity. It needs the “See player activity” permission.'
            : `Could not load their activity (${answer.reason})`,
        );
      setError(null);
      setEvents((list) => (before === null ? answer.value.events : [...list, ...answer.value.events]));
      setMore(answer.value.more);
    },
    [request, accountId, stream],
  );

  useEffect(() => {
    void load(null);
  }, [load]);

  return (
    <section className="cp-roles__block">
      <div className="cp-activity__filters">
        {[null, ...TELEMETRY_STREAMS].map((s) => (
          <button
            key={s ?? 'all'}
            type="button"
            className={`cp-filter${stream === s ? ' cp-filter--on' : ''}`}
            onClick={() => setStream(s)}
          >
            {s ? TELEMETRY_STREAM_LABELS[s] : 'Everything'}
          </button>
        ))}
      </div>
      {error && <div className="cp__error">{error}</div>}
      {!error && events.length === 0 && !busy && <div className="cp__summary">Nothing recorded yet.</div>}
      <div className="cp-activity">
        {events.map((e, i) => {
          const by = who(e.actor, accountId, own);
          const newDay = i === 0 || dayOf(events[i - 1]!.at) !== dayOf(e.at);
          return (
            <div key={e.id}>
              {newDay && <div className="cp-menu__heading cp-activity__day">{dayOf(e.at)}</div>}
              <button
                type="button"
                className={`cp-activity__row cp-activity__row--${e.stream}${open === e.id ? ' cp-activity__row--open' : ''}`}
                onClick={() => setOpen(open === e.id ? null : e.id)}
              >
                <span className="cp-activity__time">{timeOf(e.at)}</span>
                <span className="cp-activity__what">
                  {labelOf(e.name)}
                  {by && by !== 'them' && <span className="cp-table__muted"> · by {by}</span>}
                </span>
                <span className="cp-activity__stream">{TELEMETRY_STREAM_LABELS[e.stream]}</span>
              </button>
              {open === e.id && (
                <dl className="cp-facts cp-activity__details">
                  {details(e.data).map(([k, v]) => (
                    <div key={k} className="cp-activity__fact">
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                  {e.subject && (
                    <div className="cp-activity__fact">
                      <dt>About</dt>
                      <dd>{about(e.subject, accountId, own)}</dd>
                    </div>
                  )}
                  <div className="cp-activity__fact">
                    <dt>Event</dt>
                    <dd className="cp-facts__code">{e.name}</dd>
                  </div>
                  <div className="cp-activity__fact">
                    <dt>Correlation id</dt>
                    <dd className="cp-facts__code">{e.correlationId}</dd>
                  </div>
                </dl>
              )}
            </div>
          );
        })}
      </div>
      {more && (
        <Button disabled={busy} onClick={() => void load(events[events.length - 1]?.id ?? null)}>
          {busy ? 'Loading…' : 'Load older'}
        </Button>
      )}
    </section>
  );
}
