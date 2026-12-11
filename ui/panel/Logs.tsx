import {
  TELEMETRY_EVENT_LABELS,
  TELEMETRY_EVENTS,
  TELEMETRY_STREAM_LABELS,
  TELEMETRY_STREAMS,
  ULID_PATTERN,
  sidecarToClientSchema,
  liveEventSchema,
  type ActivityEvent,
  type LiveEvent,
  type TelemetryEventName,
  type TelemetryStream,
} from '@openv/contracts';
import { Button, Select, type ModuleViewProps } from '@openv/ui-kit';
import { Search, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EventList, StreamFilters, eventLabel, type EventPage } from './EventList.tsx';

const LIVE_EVERY_MS = 3000;

interface Filters {
  stream: TelemetryStream | null;
  name: TelemetryEventName | null;
  correlationId: string | null;
  who: string | null;
}
const NONE: Filters = { stream: null, name: null, correlationId: null, who: null };

/** What staff type in the search box: a log reference, an account number, or account:/character:<id>. */
function parseSearch(text: string): Partial<Filters> | null {
  const t = text.trim();
  if (ULID_PATTERN.test(t.toUpperCase())) return { correlationId: t.toUpperCase() };
  if (/^\d{1,18}$/.test(t)) return { who: `account:${t}` };
  if (/^(account|character):\d{1,18}$/.test(t)) return { who: t };
  return null;
}

const whoWords = (p: string) => p.replace(':', ' ');

const matches = (f: Filters, e: LiveEvent) =>
  (!f.stream || e.stream === f.stream) &&
  (!f.name || e.name === f.name) &&
  (!f.correlationId || e.correlationId === f.correlationId) &&
  (!f.who || e.actor === f.who || e.subject === f.who);

type Ticket =
  | { ok: true; value: { url: string; ticket: string; topics: string[] } }
  | { ok: false; reason: string };

/** Every stored event, searchable, with a live view for watching what happens now (docs/reference/control-plane.md#logs). */
export function Logs({ request }: Pick<ModuleViewProps, 'request'>) {
  const [filters, setFilters] = useState<Filters>(NONE);
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(false);
  const [fresh, setFresh] = useState<ReadonlySet<number>>(new Set());
  const [search, setSearch] = useState('');
  const newest = useRef(0);
  // Live events have no stored id yet; they get negative ids on this screen only.
  const liveId = useRef(0);
  const [mode, setMode] = useState<'socket' | 'polling' | null>(null);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const ask = useCallback(
    async (page: { before: number | null; after: number | null }) => {
      const answer = await request<EventPage>('events', { ...filters, ...page });
      if (!answer) {
        setError('No answer from the game client');
        return null;
      }
      if (!answer.ok) {
        setError(
          answer.reason === 'forbidden'
            ? 'You can’t see server logs. It needs the “See server logs” permission.'
            : answer.reason === 'rate_limited'
              ? null
              : `Could not load the logs (${answer.reason})`,
        );
        return null;
      }
      setError(null);
      return answer.value;
    },
    [request, filters],
  );

  const load = useCallback(
    async (before: number | null) => {
      setBusy(true);
      const page = await ask({ before, after: null });
      setBusy(false);
      if (!page) return;
      if (before === null) {
        newest.current = page.events[0]?.id ?? 0;
        setFresh(new Set());
      }
      setEvents((list) => (before === null ? page.events : [...list, ...page.events]));
      setMore(page.more);
    },
    [ask],
  );

  useEffect(() => {
    void load(null);
  }, [load]);

  const loadRef = useRef(load);
  loadRef.current = load;

  // Watch live: pushed by the realtime sidecar when it runs (docs/06-realtime-sidecar.md), else checked every 3 s.
  useEffect(() => {
    if (!live) return setMode(null);
    let closed = false;
    let socket: WebSocket | null = null;
    const fallback = () => {
      if (closed) return;
      setMode('polling');
      void loadRef.current(null);
    };
    const start = async () => {
      const ticket = await request<Ticket>('realtimeTicket');
      if (closed) return;
      if (!ticket?.ok || !ticket.value.topics.includes('telemetry')) return fallback();
      try {
        socket = new WebSocket(ticket.value.url);
      } catch {
        return fallback();
      }
      const ws = socket;
      ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', ticket: ticket.value.ticket }));
      ws.onmessage = (e) => {
        let raw: unknown;
        try {
          raw = JSON.parse(String(e.data));
        } catch {
          return;
        }
        const m = sidecarToClientSchema.safeParse(raw);
        if (!m.success) return;
        if (m.data.type === 'ready') return setMode('socket');
        if (m.data.type !== 'message' || m.data.topic !== 'telemetry') return;
        const event = liveEventSchema.safeParse(m.data.data);
        if (!event.success || !matches(filtersRef.current, event.data)) return;
        const id = --liveId.current;
        setFresh(new Set([id]));
        setEvents((list) => [{ ...event.data, id }, ...list].slice(0, 500));
      };
      ws.onclose = () => fallback();
    };
    void start();
    return () => {
      closed = true;
      socket?.close(1000, 'stopped watching');
    };
  }, [live, request]);

  useEffect(() => {
    if (!live || mode !== 'polling') return;
    const timer = setInterval(() => {
      const poll = async () => {
        const page = await ask({ before: null, after: newest.current });
        if (!page || page.events.length === 0) return;
        newest.current = page.events[0]!.id;
        setFresh(new Set(page.events.map((e) => e.id)));
        setEvents((list) => [...page.events, ...list].slice(0, 500));
      };
      void poll();
    }, LIVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [live, mode, ask]);

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const parsed = search.trim() ? parseSearch(search) : null;
  const chips = [
    filters.name && { label: eventLabel(filters.name), clear: () => set({ name: null }) },
    filters.who && { label: `Only ${whoWords(filters.who)}`, clear: () => set({ who: null }) },
    filters.correlationId && {
      label: 'Everything from one action',
      clear: () => set({ correlationId: null }),
    },
  ].filter(Boolean) as { label: string; clear: () => void }[];

  return (
    <main className="cp__main cp__main--wide">
      <header className="cp__header">
        <div className="cp__title ov-display">Logs</div>
        <div className="cp__header-actions cp-logs__actions">
          <Button variant={live ? 'selected' : 'default'} onClick={() => setLive(!live)}>
            {live ? 'Live: on' : 'Watch live'}
          </Button>
        </div>
      </header>
      <div className="cp__summary">
        Everything the server recorded, newest first. Times are UTC. Pick a line for its details.
        {mode === 'socket' && ' New events appear at the top as they happen.'}
        {mode === 'polling' && ' New events appear at the top every few seconds.'}
      </div>
      <StreamFilters stream={filters.stream} onStream={(stream) => set({ stream })} />
      <div className="cp-logs__bar">
        <form
          className="cp-search cp-logs__search"
          onSubmit={(e) => {
            e.preventDefault();
            if (!parsed) return;
            set(parsed);
            setSearch('');
          }}
        >
          <Search size="1rem" />
          <input
            placeholder="Account number, character:12, or a log reference"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </form>
        <Select
          id="cp-logs-kind"
          value={filters.name ?? ''}
          options={[
            { value: '', label: 'Every kind of event' },
            ...(filters.stream ? [filters.stream] : TELEMETRY_STREAMS).flatMap((s) =>
              (Object.keys(TELEMETRY_EVENT_LABELS) as TelemetryEventName[])
                .filter((n) => TELEMETRY_EVENTS[n] === s)
                .map((n) => ({ value: n, label: `${TELEMETRY_STREAM_LABELS[s]}: ${eventLabel(n)}` })),
            ),
          ]}
          onChange={(v) => set({ name: v === '' ? null : (v as TelemetryEventName) })}
        />
      </div>
      {search.trim() && !parsed && (
        <span className="cp-form__hint">
          Type an account number (12), character:12, account:12, or a 26-letter log reference, then press
          Enter.
        </span>
      )}
      {chips.length > 0 && (
        <div className="cp-activity__filters">
          {chips.map((c) => (
            <button key={c.label} type="button" className="cp-filter cp-filter--on" onClick={c.clear}>
              {c.label} <X size="0.75rem" />
            </button>
          ))}
          <button type="button" className="cp-filter" onClick={() => setFilters(NONE)}>
            Clear all
          </button>
        </div>
      )}
      {error && <div className="cp__error">{error}</div>}
      {!error && events.length === 0 && !busy && <div className="cp__summary">Nothing matches.</div>}
      <EventList
        events={events}
        fresh={fresh}
        onTrace={(correlationId) => setFilters({ ...NONE, correlationId })}
        onWho={(who) => set({ who })}
      />
      {more && (
        <Button disabled={busy} onClick={() => void load(events[events.length - 1]?.id ?? null)}>
          {busy ? 'Loading…' : 'Load older'}
        </Button>
      )}
    </main>
  );
}
