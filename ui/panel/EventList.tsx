import {
  TELEMETRY_EVENT_LABELS,
  TELEMETRY_STREAM_LABELS,
  TELEMETRY_STREAMS,
  type ActivityEvent,
  type TelemetryStream,
} from '@openv/contracts';
import { useState } from 'react';

export type EventPage =
  | { ok: true; value: { events: ActivityEvent[]; more: boolean } }
  | { ok: false; reason: string };

export const eventLabel = (name: string) => (TELEMETRY_EVENT_LABELS as Record<string, string>)[name] ?? name;

/** Whose events these are, so they show as "them": an account and its characters (id → name). */
export interface Owner {
  accountId: number;
  characters: ReadonlyMap<number, string>;
}

/** A principal as staff read it. */
function who(principal: string | null, owner: Owner | null): string | null {
  if (!principal) return null;
  if (principal === 'system:console') return 'the server console';
  const [kind, id] = principal.split(':');
  if (owner && principal === `account:${owner.accountId}`) return 'them';
  if (owner && kind === 'character' && owner.characters.has(Number(id))) return 'them';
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

/** What an event was about, in words. */
function about(subject: string, owner: Owner | null): string {
  const [kind, id] = subject.split(':');
  if (owner && subject === `account:${owner.accountId}`) return 'Them';
  if (owner && kind === 'character' && owner.characters.has(Number(id)))
    return `Their character ${owner.characters.get(Number(id))}`;
  if (kind === 'account') return `Account ${id}`;
  if (kind === 'character') return `Character ${id}`;
  return subject;
}

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const timeOf = (ms: number) => new Date(ms).toISOString().slice(11, 19);

/** One button per type of event, plus Everything. */
export function StreamFilters({
  stream,
  onStream,
}: {
  stream: TelemetryStream | null;
  onStream: (s: TelemetryStream | null) => void;
}) {
  return (
    <div className="cp-activity__filters">
      {[null, ...TELEMETRY_STREAMS].map((s) => (
        <button
          key={s ?? 'all'}
          type="button"
          className={`cp-filter${stream === s ? ' cp-filter--on' : ''}`}
          onClick={() => onStream(s)}
        >
          {s ? TELEMETRY_STREAM_LABELS[s] : 'Everything'}
        </button>
      ))}
    </div>
  );
}

/** Events newest first, grouped by day (UTC); a click shows the details. */
export function EventList({
  events,
  owner = null,
  fresh,
  onTrace,
  onWho,
}: {
  events: ActivityEvent[];
  owner?: Owner | null;
  /** Ids to highlight as just arrived. */
  fresh?: ReadonlySet<number>;
  /** "Everything from this action": filter by the event's correlation id. */
  onTrace?: (correlationId: string) => void;
  /** Filter by a player (`account:<id>` / `character:<id>`). */
  onWho?: (principal: string) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const person = (p: string | null) => !!p && /^(account|character):\d+$/.test(p);
  return (
    <div className="cp-activity">
      {events.map((e, i) => {
        const by = who(e.actor, owner);
        const newDay = i === 0 || dayOf(events[i - 1]!.at) !== dayOf(e.at);
        return (
          <div key={e.id}>
            {newDay && <div className="cp-menu__heading cp-activity__day">{dayOf(e.at)}</div>}
            <button
              type="button"
              className={`cp-activity__row cp-activity__row--${e.stream}${open === e.id ? ' cp-activity__row--open' : ''}${fresh?.has(e.id) ? ' cp-activity__row--fresh' : ''}`}
              onClick={() => setOpen(open === e.id ? null : e.id)}
            >
              <span className="cp-activity__time">{timeOf(e.at)}</span>
              <span className="cp-activity__what">
                {eventLabel(e.name)}
                {by && by !== 'them' && <span className="cp-table__muted"> · by {by}</span>}
                {!owner && e.subject && e.subject !== e.actor && (
                  <span className="cp-table__muted"> · for {about(e.subject, null).toLowerCase()}</span>
                )}
              </span>
              <span className="cp-activity__stream">{TELEMETRY_STREAM_LABELS[e.stream]}</span>
            </button>
            {open === e.id && (
              <div className="cp-activity__details">
                <dl className="cp-facts">
                  {details(e.data).map(([k, v]) => (
                    <div key={k} className="cp-activity__fact">
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                  {e.actor && (
                    <div className="cp-activity__fact">
                      <dt>Done by</dt>
                      <dd>{by === 'them' ? 'Them' : (by ?? e.actor)}</dd>
                    </div>
                  )}
                  {e.subject && (
                    <div className="cp-activity__fact">
                      <dt>About</dt>
                      <dd>{about(e.subject, owner)}</dd>
                    </div>
                  )}
                  <div className="cp-activity__fact">
                    <dt>Event</dt>
                    <dd className="cp-facts__code">{e.name}</dd>
                  </div>
                  <div className="cp-activity__fact">
                    <dt>Log reference</dt>
                    <dd className="cp-facts__code">{e.correlationId}</dd>
                  </div>
                </dl>
                {(onTrace || onWho) && (
                  <div className="cp-form__inline cp-activity__actions">
                    {onTrace && (
                      <button type="button" className="cp-filter" onClick={() => onTrace(e.correlationId)}>
                        Everything from this action
                      </button>
                    )}
                    {onWho && person(e.actor) && (
                      <button type="button" className="cp-filter" onClick={() => onWho(e.actor!)}>
                        Only {who(e.actor, null)}
                      </button>
                    )}
                    {onWho && person(e.subject) && e.subject !== e.actor && (
                      <button type="button" className="cp-filter" onClick={() => onWho(e.subject!)}>
                        Only {about(e.subject!, null).toLowerCase()}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
