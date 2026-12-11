import { REALTIME_TOPICS, sidecarToClientSchema, type RealtimeTopic } from '@openv/contracts';
import type { ModuleViewProps } from '@openv/ui-kit';
import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod/mini';

type Ticket =
  | { ok: true; value: { url: string; ticket: string; topics: string[] } }
  | { ok: false; reason: string };
type Data<T extends RealtimeTopic> = z.infer<(typeof REALTIME_TOPICS)[T]['schema']>;

/** `socket`: pushed by the realtime sidecar; `fallback`: it is off or dropped, so the screen polls as before. */
export type LiveMode = 'socket' | 'fallback' | null;

/**
 * Receives one topic from the realtime sidecar while `enabled` (docs/reference/realtime.md). When the sidecar is
 * off, refuses, or drops, the mode turns `fallback` and `onFallback` runs once, so the screen can reload and poll.
 */
export function useLive<T extends RealtimeTopic>(
  request: ModuleViewProps['request'],
  topic: T,
  enabled: boolean,
  onData: (data: Data<T>) => void,
  onFallback?: () => void,
): LiveMode {
  const [mode, setMode] = useState<LiveMode>(null);
  const handlers = useRef({ onData, onFallback });
  handlers.current = { onData, onFallback };

  useEffect(() => {
    if (!enabled) return setMode(null);
    let closed = false;
    let socket: WebSocket | null = null;
    const fallback = () => {
      if (closed) return;
      closed = true;
      setMode('fallback');
      handlers.current.onFallback?.();
    };
    const start = async () => {
      const ticket = await request<Ticket>('realtimeTicket');
      if (closed) return;
      if (!ticket?.ok || !ticket.value.topics.includes(topic)) return fallback();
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
        if (m.data.type === 'topics' && !m.data.topics.includes(topic))
          return ws.close(1000, 'topic withdrawn');
        if (m.data.type !== 'message' || m.data.topic !== topic) return;
        const data = REALTIME_TOPICS[topic].schema.safeParse(m.data.data);
        if (data.success) handlers.current.onData(data.data as Data<T>);
      };
      ws.onclose = () => fallback();
    };
    void start();
    return () => {
      closed = true;
      socket?.close(1000, 'screen closed');
    };
  }, [enabled, request, topic]);

  return mode;
}
