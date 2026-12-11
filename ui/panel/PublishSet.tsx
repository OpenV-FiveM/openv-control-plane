import { CONFIG_SET_MAX, type ConfigChange, type EditableNamespace } from '@openv/contracts';
import { Button, type ModuleViewProps } from '@openv/ui-kit';
import { useEffect, useState } from 'react';
import { describe, fieldAt, labelOf, pathTitle, shownValue } from '../../src/domain/schemaForm.ts';

type Request = ModuleViewProps['request'];
type Answer<T> = { ok: true; value: T } | { ok: false; reason: string; message?: string };

interface Draft {
  ns: EditableNamespace;
  key: string;
  ref: string;
}

const refOf = (namespace: string, key: string) => `${namespace}:${key}`;
const nameOf = (ns: EditableNamespace) => ns.info?.label ?? ns.namespace;
const single = (ns: EditableNamespace) => ns.keys.length === 1 && ns.keys[0]!.hasDefault;
const draftName = (d: Draft) => (single(d.ns) ? nameOf(d.ns) : `${nameOf(d.ns)} › ${labelOf(d.key)}`);

/** Every open draft the player may publish, listed by name. */
export function draftsIn(namespaces: EditableNamespace[]): Draft[] {
  return namespaces.flatMap((ns) =>
    ns.keys
      .filter((k) => k.draftVersion !== null)
      .map((k) => ({ ns, key: k.key, ref: refOf(ns.namespace, k.key) })),
  );
}

/** "spatial.zones:garage_a: …" from the server, with names in place of the reference. */
function named(message: string, drafts: Draft[]): string {
  let out = message;
  for (const d of drafts) out = out.replaceAll(d.ref, draftName(d));
  return out;
}

const FAILURES: Record<string, string> = {
  forbidden: 'You may not publish one of these',
  no_draft: 'One of these has no draft any more',
  unchanged: 'One of these drafts is the same as what is live',
  invalid_payload: 'One of these drafts no longer fits its settings',
  rejected: 'The drafts don’t work together',
  conflict: 'A draft was changed while you were looking. Nothing was published; check them and try again',
  reason_required: 'Write a reason first',
  invalid_input: 'Pick between 2 and 20 drafts',
  db_unavailable: 'The database is down, so nothing was published',
  db_timeout_unknown: 'The database was too slow to answer. Reload to see whether they went live',
  db_error: 'The database refused the change, so nothing was published',
};

/** A change set (docs/03 §B.3): several drafts published together, all or none. */
export function PublishSet({
  request,
  namespaces,
  onOpen,
  onDone,
}: {
  request: Request;
  namespaces: EditableNamespace[];
  onOpen: (namespace: string, key: string) => void;
  onDone: (message: string) => Promise<void>;
}) {
  const drafts = draftsIn(namespaces);
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(drafts.slice(0, CONFIG_SET_MAX).map((d) => d.ref)),
  );
  const [changes, setChanges] = useState<Record<string, ConfigChange[] | null>>({});
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refs = drafts.map((d) => d.ref).join(',');

  useEffect(() => {
    const load = async () => {
      const next: Record<string, ConfigChange[] | null> = {};
      for (const d of draftsIn(namespaces)) {
        const answer = await request<Answer<{ changes: ConfigChange[] }>>('configRecord', {
          namespace: d.ns.namespace,
          key: d.key,
        });
        next[d.ref] = answer?.ok ? answer.value.changes : null;
      }
      setChanges(next);
    };
    void load();
  }, [request, refs]);

  const chosen = drafts.filter((d) => picked.has(d.ref));
  const toggle = (ref: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(ref)) next.delete(ref);
      else next.add(ref);
      return next;
    });
  const blocked = [
    chosen.length < 2 && 'pick at least two drafts (to publish one, open it)',
    chosen.length > CONFIG_SET_MAX && `pick at most ${CONFIG_SET_MAX}`,
    !reason.trim() && 'write a reason',
  ].filter(Boolean);

  return (
    <>
      <div className="cp__summary">
        Publish several drafts at once, for changes that only make sense together (a zone and the spawn points
        inside it). They go live together, or if one of them can’t, none of them do.
      </div>
      {drafts.length === 0 && <div className="cp__summary">No drafts are waiting.</div>}
      <div className="cp-set">
        {drafts.map((d) => {
          const on = picked.has(d.ref);
          const field = describe(d.ns.jsonSchema);
          const list = changes[d.ref];
          return (
            <div key={d.ref} className={`cp-set__item${on ? ' cp-set__item--on' : ''}`}>
              <div className="cp-set__head">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  className={`cp-filter${on ? ' cp-filter--on' : ''}`}
                  onClick={() => toggle(d.ref)}
                >
                  {on ? 'Included' : 'Left out'}
                </button>
                <span className="cp-set__name">{draftName(d)}</span>
                <button type="button" className="cp-link" onClick={() => onOpen(d.ns.namespace, d.key)}>
                  Open
                </button>
              </div>
              {list === undefined && <div className="cp-table__muted">Loading…</div>}
              {list === null && <div className="cp-table__muted">Could not load what it changes.</div>}
              {list?.length === 0 && <div className="cp-table__muted">Same as what is live.</div>}
              {list?.map((c) => (
                <div key={c.path} className="cp-config__change">
                  <span className="cp-config__path">{pathTitle(field, c.path)}</span>
                  <span className="cp-config__before">
                    {shownValue(fieldAt(field, c.path ? c.path.split('.') : []), c.before)}
                  </span>
                  <span className="cp-config__arrow">→</span>
                  <span className="cp-config__after">
                    {shownValue(fieldAt(field, c.path ? c.path.split('.') : []), c.after)}
                  </span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {drafts.length > 0 && (
        <div className="cp-money__form">
          <input
            className="ov-control"
            placeholder="Why? (one reason for all of them, kept in the history)"
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          {error && <div className="cp__error">{error}</div>}
          {blocked.length > 0 && <div className="cp-form__help">To publish: {blocked.join(', ')}.</div>}
          <div className="cp-form__inline">
            <Button
              variant="primary"
              disabled={busy || blocked.length > 0}
              onClick={() => {
                const run = async () => {
                  setBusy(true);
                  const answer = await request<Answer<unknown[]>>('configPublishSet', {
                    records: chosen.map((d) => ({ namespace: d.ns.namespace, key: d.key })),
                    reason: reason.trim(),
                  });
                  setBusy(false);
                  if (!answer?.ok) {
                    const reason = answer?.reason ?? 'no_answer';
                    const detail = answer?.message ? `: ${named(answer.message, drafts)}` : '';
                    return setError(`${FAILURES[reason] ?? reason.replaceAll('_', ' ')}${detail}.`);
                  }
                  setReason('');
                  setError(null);
                  await onDone(`Published ${chosen.length} drafts together. Players see them now.`);
                };
                void run();
              }}
            >
              {busy ? 'Publishing…' : `Publish ${chosen.length} together`}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
