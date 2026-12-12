import type { ConfigChange, EditableNamespace } from '@openv/contracts';
import { Button, type ModuleViewProps } from '@openv/ui-kit';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { BuilderKind } from '../../src/domain/builder.ts';
import {
  blank,
  describe,
  fieldAt,
  labelOf,
  pathTitle,
  shownValue,
  type Field,
} from '../../src/domain/schemaForm.ts';
import { SchemaForm, type PickerLists } from './SchemaForm.tsx';
import { TaxSummary, treasuryName } from './TaxSummary.tsx';
import { Builder } from './Builder.tsx';
import { RoleForm, type AreaFormProps } from './RoleForm.tsx';
import { PublishSet, draftsIn } from './PublishSet.tsx';

// Areas with a form written for them; every other area gets the generic schema form.
const FORMS = new Map<string, (props: AreaFormProps) => ReactNode>([['rbac.roles', RoleForm]]);

type Answer<T> = { ok: true; value: T } | { ok: false; reason: string; message?: string };
type Request = ModuleViewProps['request'];

/** Namespaces whose entries can be drawn in the world (docs/03 §B.4), and as what. */
const BUILDERS = new Map<string, BuilderKind>([
  ['spatial.zones', 'zone'],
  ['characters.spawnPoints', 'point'],
  ['player.selectSpots', 'point'],
]);

interface HistoryEntry {
  version: number;
  status: 'draft' | 'published' | 'superseded' | 'discarded';
  author: string;
  reason: string | null;
  createdAt: number;
  publishedAt: number | null;
}
interface RecordView {
  live: unknown;
  publishedVersion: number | null;
  draft: unknown;
  draftVersion: number | null;
  changes: ConfigChange[];
  history: HistoryEntry[];
}
/** Where the player is: every area, one area's entries, or one entry's settings. */
type Place =
  | { level: 'areas' }
  | { level: 'set' }
  | { level: 'entries'; namespace: string }
  | { level: 'edit'; namespace: string; key: string };
type Tone = 'info' | 'warn' | 'error' | 'ok';

const KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const FAILURES: Record<string, string> = {
  invalid_payload: 'Some values aren’t allowed',
  rejected: 'This can’t be saved',
  too_large: 'This is too big to save',
  invalid_key: 'That name can’t be used: lowercase letters, digits, _ and - only',
  no_draft: 'There is no draft to publish',
  not_found: 'That version doesn’t exist any more',
  unchanged: 'Nothing has changed',
  reason_required: 'Write a reason first',
  forbidden: 'You can’t change this',
  conflict: 'Someone else changed this at the same time. Reopen it and try again',
  unknown_namespace: 'This settings area no longer exists',
  db_unavailable: 'The database is down, so nothing was saved',
  db_timeout_unknown: 'The database was too slow to answer. Reopen this to see whether it saved',
  db_error: 'The database refused the change',
  no_answer: 'The game didn’t answer',
};
/** Server messages name schema fields (`rateBps: too big`); swap in their plain names. */
const plainMessage = (message: string, field: Field | null) =>
  field?.kind === 'object'
    ? field.fields.reduce(
        (text, f) => (f.field.info ? text.replaceAll(f.name, f.field.info.title) : text),
        message,
      )
    : message;
const failure = (a: Answer<unknown>, field: Field | null = null) =>
  a.ok
    ? ''
    : `${FAILURES[a.reason] ?? a.reason.replaceAll('_', ' ')}${a.message ? `: ${plainMessage(a.message, field)}` : ''}.`;
/** Who made a change, in words. */
const authorName = (principal: string) => {
  if (principal === 'system:console') return 'the server console';
  const [kind, id] = principal.split(':');
  return kind === 'account' ? `account ${id}` : principal;
};
/** Pickers a form needs (`fieldInfo({ picker })`). */
const pickersIn = (field: Field | undefined, found = new Set<string>()): Set<string> => {
  if (!field) return found;
  if (field.info?.picker) found.add(field.info.picker);
  if (field.kind === 'object') for (const f of field.fields) pickersIn(f.field, found);
  if (field.kind === 'record') pickersIn(field.value, found);
  if (field.kind === 'array') pickersIn(field.item, found);
  if (field.kind === 'nullable') pickersIn(field.inner, found);
  return found;
};
const nameOf = (ns: EditableNamespace) => ns.info?.label ?? ns.namespace;
// One built-in entry (a settings area) opens straight away; areas of named entries (zones) always list them.
const single = (ns: EditableNamespace) => ns.keys.length === 1 && ns.keys[0]!.hasDefault;

async function ask<T>(request: Request, name: string, payload?: unknown): Promise<Answer<T>> {
  const answer = await request<Answer<T>>(name, payload);
  return answer ?? { ok: false, reason: 'no_answer', message: 'the game client did not answer' };
}

function Crumbs({ trail, go }: { trail: { label: string; to: Place | null }[]; go: (p: Place) => void }) {
  return (
    <nav className="cp-crumbs" aria-label="Where you are">
      {trail.map((c, i) => (
        <span key={c.label} className="cp-crumbs__step">
          {i > 0 && <ChevronRight size="1rem" />}
          {c.to ? (
            <button type="button" className="cp-crumbs__link" onClick={() => go(c.to!)}>
              {c.label}
            </button>
          ) : (
            <span className="cp-crumbs__here">{c.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

function Areas({
  namespaces,
  open,
}: {
  namespaces: EditableNamespace[];
  open: (ns: EditableNamespace) => void;
}) {
  const [filter, setFilter] = useState('');
  const term = filter.trim().toLowerCase();
  const shown = namespaces.filter(
    (n) =>
      !term ||
      `${nameOf(n)} ${n.info?.description ?? ''} ${n.info?.group ?? ''} ${n.namespace}`
        .toLowerCase()
        .includes(term),
  );
  const groups = [...new Set(shown.map((n) => n.info?.group ?? 'Other'))];
  return (
    <>
      <label className="cp-search">
        <Search size="1rem" />
        <input placeholder="Search settings" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </label>
      <div className="cp-menu">
        {shown.length === 0 && <div className="cp__summary">Nothing matches.</div>}
        {groups.map((group) => (
          <section key={group} className="cp-menu__group">
            <div className="cp-menu__heading">{group}</div>
            {shown
              .filter((n) => (n.info?.group ?? 'Other') === group)
              .map((n) => {
                const drafts = n.keys.filter((k) => k.draftVersion !== null).length;
                return (
                  <button key={n.namespace} type="button" className="cp-menu__item" onClick={() => open(n)}>
                    <span className="cp-menu__text">
                      <span className="cp-menu__label">{nameOf(n)}</span>
                      {n.info && <span className="cp-menu__description">{n.info.description}</span>}
                    </span>
                    {drafts > 0 && <span className="cp-chip cp-chip--warn">{plural(drafts, 'draft')}</span>}
                    {!single(n) && (
                      <span className="cp-menu__count">
                        {n.keys.length === 1 ? '1 entry' : `${n.keys.length} entries`}
                      </span>
                    )}
                    <ChevronRight size="1.25rem" className="cp-menu__chevron" />
                  </button>
                );
              })}
          </section>
        ))}
      </div>
    </>
  );
}

function Entries({ ns, open }: { ns: EditableNamespace; open: (key: string) => void }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const taken = ns.keys.some((k) => k.key === name);
  return (
    <div className="cp-menu">
      <section className="cp-menu__group">
        {ns.keys.length === 0 && <div className="cp__summary">No entries yet.</div>}
        {ns.keys.map((k) => (
          <button key={k.key} type="button" className="cp-menu__item" onClick={() => open(k.key)}>
            <span className="cp-menu__text">
              <span className="cp-menu__label">{labelOf(k.key)}</span>
              <span className="cp-menu__description">{k.key}</span>
            </span>
            {k.draftVersion !== null && <span className="cp-chip cp-chip--warn">draft</span>}
            <span className="cp-chip">
              {k.publishedVersion === null ? 'default' : `live v${k.publishedVersion}`}
            </span>
            <ChevronRight size="1.25rem" className="cp-menu__chevron" />
          </button>
        ))}
        {adding ? (
          <form
            className="cp-menu__new"
            onSubmit={(e) => {
              e.preventDefault();
              if (KEY_PATTERN.test(name) && !taken) open(name);
            }}
          >
            <input
              className="ov-control"
              placeholder="A short name, e.g. fuel_tax"
              value={name}
              onChange={(e) => setName(e.target.value.toLowerCase())}
            />
            <Button type="submit" variant="primary" disabled={!KEY_PATTERN.test(name) || taken}>
              Create
            </Button>
            <Button onClick={() => setAdding(false)}>Cancel</Button>
            {name && !KEY_PATTERN.test(name) && (
              <span className="cp-form__hint">Use lowercase letters, numbers, _ and - (no spaces).</span>
            )}
            {taken && <span className="cp-form__hint">That entry exists already.</span>}
          </form>
        ) : (
          <button type="button" className="cp-menu__item cp-menu__item--add" onClick={() => setAdding(true)}>
            <Plus size="1.25rem" />
            <span className="cp-menu__label">Add new</span>
          </button>
        )}
      </section>
    </div>
  );
}

function History({
  record,
  busy,
  onRollback,
}: {
  record: RecordView;
  busy: boolean;
  onRollback: (version: number, reason: string) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const versions = record.history.filter((h) => h.status === 'published' || h.status === 'superseded');
  if (versions.length === 0)
    return <div className="cp__summary">Never changed: the built-in default is in use.</div>;
  return (
    <div className="cp-config__history">
      {versions.map((h) => (
        <div key={h.version} className={`cp-config__version cp-config__version--${h.status}`}>
          <div className="cp-config__version-head">
            <strong>Version {h.version}</strong>
            {h.status === 'published' && <span className="cp-chip cp-chip--ok">live</span>}
          </div>
          <div className="cp__detail-meta">
            By {authorName(h.author)} · {utc(h.publishedAt ?? h.createdAt)}
          </div>
          {h.reason && <div className="cp-config__reason">“{h.reason}”</div>}
          {h.status === 'superseded' &&
            (open === h.version ? (
              <div className="cp-config__rollback">
                <input
                  className="ov-control"
                  placeholder="Why go back to this version?"
                  maxLength={200}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div className="cp-form__inline">
                  <Button
                    variant="danger"
                    disabled={busy || !reason.trim()}
                    onClick={() => {
                      onRollback(h.version, reason);
                      setOpen(null);
                      setReason('');
                    }}
                  >
                    Go back now
                  </Button>
                  <Button onClick={() => setOpen(null)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <Button onClick={() => setOpen(h.version)}>Go back to this version</Button>
            ))}
        </div>
      ))}
    </div>
  );
}

/** Config records (docs/03 §B.3) as menus: area › entry › settings, then Draft → Publish → Rollback. */
export interface ConfigProps {
  request: Request;
  /** Loaded by the panel shell, which lists the areas in its sidebar too. */
  namespaces: EditableNamespace[] | null;
  loadError: string | null;
  reload: () => Promise<void>;
  /** The area picked in the sidebar (null: every area); `onArea` tells the sidebar where Config went. */
  area: string | null;
  onArea: (namespace: string | null) => void;
  onMessage: ModuleViewProps['onMessage'];
  /** Tells the shell to step aside while the in-world builder is open. */
  onBuilding: (building: boolean) => void;
}

const placeOf = (namespaces: EditableNamespace[] | null, area: string | null): Place => {
  const n = area ? namespaces?.find((x) => x.namespace === area) : undefined;
  if (!n) return { level: 'areas' };
  return single(n)
    ? { level: 'edit', namespace: n.namespace, key: n.keys[0]!.key }
    : { level: 'entries', namespace: n.namespace };
};
const areaOf = (p: Place) => (p.level === 'areas' || p.level === 'set' ? null : p.namespace);

export function Config({
  request,
  namespaces,
  loadError,
  reload,
  area,
  onArea,
  onMessage,
  onBuilding,
}: ConfigProps) {
  const [place, setPlace] = useState<Place>(() => placeOf(namespaces, area));
  const [pending, setPending] = useState<Place | null>(null);
  const [record, setRecord] = useState<RecordView | null>(null);
  const [value, setValue] = useState<unknown>(null);
  const [dirty, setDirty] = useState(false);
  const [raw, setRaw] = useState(false);
  const [tab, setTab] = useState<'review' | 'history'>('review');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [building, setBuilding] = useState(false);
  const [lists, setLists] = useState<PickerLists>({});

  const ns =
    place.level === 'areas' || place.level === 'set'
      ? null
      : (namespaces?.find((n) => n.namespace === place.namespace) ?? null);
  const key = place.level === 'edit' ? place.key : null;
  const field = useMemo(() => describe(ns?.jsonSchema), [ns]);
  const AreaForm = ns ? FORMS.get(ns.namespace) : undefined;

  useEffect(() => {
    const wanted = pickersIn(field);
    const load = async () => {
      const next: PickerLists = {};
      if (wanted.has('treasury')) {
        const t = await ask<{ id: number; owner: string }[]>(request, 'treasuries');
        if (t.ok)
          next.treasury = t.value.map((a) => ({ value: String(a.id), label: treasuryName(a.owner, a.id) }));
      }
      if (wanted.has('role')) {
        const r = await ask<{ name: string; label: string }[]>(request, 'roles');
        if (r.ok) next.role = r.value.map((x) => ({ value: x.name, label: x.label || labelOf(x.name) }));
      }
      setLists(next);
    };
    void load();
  }, [field, request]);
  const changed = (next: unknown) => {
    setValue(next);
    setDirty(true);
    setMessage(null);
  };

  const loadRecord = useCallback(async () => {
    if (!ns || !key) return setRecord(null);
    const answer = await ask<RecordView>(request, 'configRecord', { namespace: ns.namespace, key });
    if (!answer.ok) return setMessage({ tone: 'error', text: failure(answer, field) });
    setRecord(answer.value);
    setValue(answer.value.draft ?? answer.value.live ?? blank(field));
    setDirty(false);
  }, [request, ns, key, field]);

  useEffect(() => {
    void loadRecord();
  }, [loadRecord]);

  const build = (on: boolean) => {
    setBuilding(on);
    onBuilding(on);
  };

  const enter = (to: Place) => {
    setMessage(null);
    setRaw(false);
    setTab('review');
    setPlace(to);
    onArea(areaOf(to));
  };
  const go = (to: Place) => (dirty ? setPending(to) : enter(to));
  const openArea = (n: EditableNamespace) => go(placeOf([n], n.namespace));

  // A pick in the sidebar: open that area unless Config is already there.
  useEffect(() => {
    if (area === areaOf(place) || !namespaces) return;
    go(placeOf(namespaces, area));
  }, [area, namespaces]);

  const act = async (name: string, payload: object, done: string) => {
    if (!ns || !key) return;
    setBusy(true);
    const answer = await ask<unknown>(request, name, { namespace: ns.namespace, key, ...payload });
    setBusy(false);
    if (!answer.ok) return setMessage({ tone: 'error', text: failure(answer, field) });
    setMessage({ tone: 'ok', text: done });
    if (name === 'configPublish') setReason('');
    if (name === 'configDraft') setTab('review');
    await Promise.all([loadRecord(), reload()]);
  };

  const trail: { label: string; to: Place | null }[] = [
    { label: 'Config', to: place.level === 'areas' ? null : { level: 'areas' } },
  ];
  if (place.level === 'set') trail.push({ label: 'Publish together', to: null });
  if (ns)
    trail.push({
      label: nameOf(ns),
      to: place.level === 'edit' && !single(ns) ? { level: 'entries', namespace: ns.namespace } : null,
    });
  if (ns && key && !single(ns)) trail.push({ label: labelOf(key), to: null });

  const guard = pending && (
    <div className="cp-config__status cp-config__status--warn">
      <span>You have unsaved changes. Leave without saving them?</span>
      <Button
        variant="danger"
        onClick={() => {
          setDirty(false);
          setPending(null);
          enter(pending);
        }}
      >
        Leave
      </Button>
      <Button
        onClick={() => {
          setPending(null);
          onArea(areaOf(place));
        }}
      >
        Stay
      </Button>
    </div>
  );

  if (namespaces && namespaces.length === 0)
    return (
      <main className="cp__main cp__main--wide">
        <div className="cp__summary">You may not change any config.</div>
      </main>
    );

  const waiting = namespaces ? draftsIn(namespaces).length : 0;

  if (place.level === 'set')
    return (
      <main className="cp__main cp__main--wide">
        <header className="cp__header">
          <div className="cp__title ov-display">Publish together</div>
        </header>
        <Crumbs trail={trail} go={go} />
        {namespaces && (
          <PublishSet
            request={request}
            namespaces={namespaces}
            onOpen={(namespace, key) => {
              const n = namespaces.find((x) => x.namespace === namespace);
              go(n && single(n) ? placeOf([n], namespace) : { level: 'edit', namespace, key });
            }}
            onDone={async (text) => {
              await reload();
              enter({ level: 'areas' });
              setMessage({ tone: 'ok', text });
            }}
          />
        )}
      </main>
    );

  if (place.level !== 'edit')
    return (
      <main className="cp__main cp__main--wide">
        <header className="cp__header">
          <div className="cp__title ov-display">{ns ? nameOf(ns) : 'Config'}</div>
        </header>
        {!ns && message?.tone === 'ok' && (
          <div className="cp-config__status cp-config__status--ok">
            <span>{message.text}</span>
          </div>
        )}
        {!ns && waiting >= 2 && (
          <div className="cp-config__status cp-config__status--info">
            <span>{waiting} drafts are waiting. Changes that belong together can go live in one step.</span>
            <Button onClick={() => go({ level: 'set' })}>Publish together</Button>
          </div>
        )}
        {trail.length > 1 && <Crumbs trail={trail} go={go} />}
        <div className="cp__summary">
          {ns
            ? (ns.info?.description ?? ns.namespace)
            : 'Pick what you want to change. Nothing reaches players until you publish it.'}
        </div>
        {message?.tone === 'error' && <div className="cp__error">{message.text}</div>}
        {loadError && <div className="cp__error">Could not load the config areas: {loadError}</div>}
        {!namespaces && !loadError && <div className="cp__summary">Loading…</div>}
        {namespaces && !ns && <Areas namespaces={namespaces} open={openArea} />}
        {ns && <Entries ns={ns} open={(k) => go({ level: 'edit', namespace: ns.namespace, key: k })} />}
      </main>
    );

  const hasDraft = record?.draftVersion !== null && record?.draftVersion !== undefined;
  const changes = record?.changes ?? [];
  const isNew = !!record && record.publishedVersion === null && record.live === null && !hasDraft;
  const status: { tone: Tone; text: string } | null = !record
    ? null
    : dirty
      ? { tone: 'warn', text: 'You have unsaved changes. Save them as a draft to check them.' }
      : hasDraft && changes.length > 0
        ? {
            tone: 'info',
            text: `Draft saved with ${plural(changes.length, 'change')}. Publish it on the right when ready.`,
          }
        : hasDraft
          ? { tone: 'info', text: 'The draft is the same as what is live. Change something or discard it.' }
          : isNew
            ? { tone: 'info', text: 'New entry. Fill it in and save a draft to create it.' }
            : {
                tone: 'info',
                text: record.publishedVersion
                  ? `Live since version ${record.publishedVersion}. Change anything below to start a draft.`
                  : 'Using the built-in default. Change anything below to start a draft.',
              };
  const shownMessage = message ?? status;
  const blockers = [
    !hasDraft && 'save a draft first',
    dirty && 'save your latest changes',
    hasDraft && changes.length === 0 && 'the draft changes nothing',
    !reason.trim() && 'write a reason',
  ].filter(Boolean) as string[];

  const title = ns && single(ns) ? nameOf(ns) : labelOf(key ?? '');

  if (building && record)
    return (
      <Builder
        kind={BUILDERS.get(ns?.namespace ?? '') ?? 'zone'}
        request={request}
        onMessage={onMessage}
        value={value}
        live={record.live}
        title={title}
        busy={busy}
        dirty={dirty}
        notice={message}
        onChange={(next) => {
          setValue(next);
          setDirty(true);
          setMessage(null);
        }}
        onSave={() =>
          void act('configDraft', { value }, 'Draft saved. Publish it from the full form when ready.')
        }
        onDone={() => build(false)}
      />
    );

  return (
    <>
      <main className="cp__main">
        <header className="cp__header">
          <div className="cp__title ov-display">{title}</div>
          {record && (
            <div className="cp__header-actions">
              {ns && BUILDERS.has(ns.namespace) && !raw && (
                <Button onClick={() => build(true)}>Edit in world</Button>
              )}
              <Button variant={raw ? 'selected' : 'default'} onClick={() => setRaw(!raw)}>
                {raw ? 'Back to the form' : 'Advanced: JSON'}
              </Button>
            </div>
          )}
        </header>
        {trail.length > 1 && <Crumbs trail={trail} go={go} />}
        {guard ||
          (shownMessage && (
            <div className={`cp-config__status cp-config__status--${shownMessage.tone}`}>
              <span>{shownMessage.text}</span>
              {message && (
                <button type="button" className="cp-form__icon" onClick={() => setMessage(null)}>
                  Dismiss
                </button>
              )}
            </div>
          ))}
        {!record && <div className="cp__summary">Loading…</div>}
        {record && (
          <div className="cp-config__form">
            {AreaForm && !raw && place.level === 'edit' ? (
              <AreaForm
                recordKey={place.key}
                keys={ns?.keys.map((k) => k.key) ?? []}
                value={value}
                onChange={changed}
              />
            ) : (
              <>
                {ns?.namespace === 'economy.taxRules' && !raw && (
                  <TaxSummary field={field} value={value} lists={lists} />
                )}
                <SchemaForm
                  field={field}
                  value={value}
                  base={record.live}
                  raw={raw}
                  lists={lists}
                  onChange={changed}
                />
              </>
            )}
          </div>
        )}
        {record && (
          <footer className="cp-config__actions">
            <Button
              variant="primary"
              disabled={busy || !dirty}
              onClick={() =>
                void act('configDraft', { value }, 'Draft saved. Players see nothing until you publish.')
              }
            >
              Save draft
            </Button>
            <Button
              disabled={busy || !dirty}
              onClick={() => {
                setValue(record.draft ?? record.live ?? blank(field));
                setDirty(false);
              }}
            >
              Undo changes
            </Button>
            <span className="cp-config__spacer" />
            <Button
              variant="danger"
              disabled={busy || !hasDraft}
              onClick={() => void act('configDiscard', {}, 'Draft discarded.')}
            >
              Discard draft
            </Button>
          </footer>
        )}
      </main>
      <aside className="cp__detail">
        <div className="cp-tabs">
          <button
            type="button"
            className={`cp-tabs__tab${tab === 'review' ? ' cp-tabs__tab--active' : ''}`}
            onClick={() => setTab('review')}
          >
            Review & publish
          </button>
          <button
            type="button"
            className={`cp-tabs__tab${tab === 'history' ? ' cp-tabs__tab--active' : ''}`}
            onClick={() => setTab('history')}
          >
            History
          </button>
        </div>
        {record && tab === 'review' && (
          <>
            {hasDraft ? (
              <div className="cp-config__changes">
                <div className="cp__detail-meta">What the draft changes</div>
                {changes.length === 0 && <div className="cp__summary">Nothing.</div>}
                {changes.map((c) => (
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
            ) : (
              <div className="cp__summary">
                No draft yet. Change something and save a draft; it shows here.
              </div>
            )}
            <div className="cp-config__publish">
              <textarea
                className="ov-control"
                placeholder="Why are you changing this? (kept in the history)"
                maxLength={200}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <Button
                variant="primary"
                disabled={busy || blockers.length > 0}
                onClick={() => void act('configPublish', { reason }, 'Published. Players see it now.')}
              >
                Publish draft
              </Button>
              {blockers.length > 0 && <div className="cp__summary">To publish: {blockers.join(', ')}.</div>}
            </div>
          </>
        )}
        {record && tab === 'history' && (
          <History
            record={record}
            busy={busy}
            onRollback={(version, why) =>
              void act('configRollback', { version, reason: why }, `Version ${version} is live again.`)
            }
          />
        )}
      </aside>
    </>
  );
}
