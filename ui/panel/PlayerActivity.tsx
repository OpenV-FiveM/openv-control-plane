import type { AccountCharacter, ActivityEvent, TelemetryStream } from '@openv/contracts';
import { Button, type ModuleViewProps } from '@openv/ui-kit';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EventList, StreamFilters, type EventPage } from './EventList.tsx';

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
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [own, setOwn] = useState<ReadonlyMap<number, string>>(new Map());
  const owner = useMemo(() => ({ accountId, characters: own }), [accountId, own]);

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
      const answer = await request<EventPage>('activity', { accountId, before, stream });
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
      <StreamFilters stream={stream} onStream={setStream} />
      {error && <div className="cp__error">{error}</div>}
      {!error && events.length === 0 && !busy && <div className="cp__summary">Nothing recorded yet.</div>}
      <EventList events={events} owner={owner} />
      {more && (
        <Button disabled={busy} onClick={() => void load(events[events.length - 1]?.id ?? null)}>
          {busy ? 'Loading…' : 'Load older'}
        </Button>
      )}
    </section>
  );
}
