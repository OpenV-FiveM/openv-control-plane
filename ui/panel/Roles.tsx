import type { AccountAccess, PermissionDecision, RbacFailure, RoleView } from '@openv/contracts';
import { Button, Select, type ModuleViewProps } from '@openv/ui-kit';
import { Search } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

type Answer<T> = { ok: true; value: T } | { ok: false; reason: RbacFailure | string };
type Request = ModuleViewProps['request'];
type Tone = 'ok' | 'error';

const FAILURES: Record<string, string> = {
  unknown_account: 'No such account. Use a server id of someone online, or account:<id>.',
  unknown_role: 'That role does not exist.',
  unknown_node: 'That node is not declared. Check the spelling, or use a wildcard ending in .*',
  reserved_pattern: 'Only the owner role can hold *.',
  not_found: 'Nothing to remove.',
  invalid_pattern: 'That is not a node or a wildcard.',
  forbidden: 'You are not allowed to do that.',
  escalation: 'You can only give or take away what you hold yourself.',
  reason_required: 'A reason is needed for this one.',
  duration_exceeded: 'Critical overrides need an end date within the allowed limit.',
  already_expired: 'That end date has already passed.',
  db_unavailable: 'The database is unavailable. Try again.',
  db_timeout_unknown: 'The database did not answer in time. Look the account up again to see what happened.',
  db_error: 'The database refused. See the server log.',
};
const failure = (reason: string) => FAILURES[reason] ?? `The server refused: ${reason}`;

const HOUR = 3_600_000;
const DURATIONS = [
  { value: '1800000', label: '30 minutes' },
  { value: String(12 * HOUR), label: '12 hours' },
  { value: String(24 * HOUR), label: '1 day' },
  { value: String(7 * 24 * HOUR), label: '7 days' },
  { value: String(14 * 24 * HOUR), label: '2 weeks' },
  { value: 'never', label: 'Never ends' },
];
const SOURCES: Record<PermissionDecision['source'], string> = {
  console: 'the server console',
  personal_deny: 'a personal deny',
  personal_allow: 'a personal allow',
  role_deny: 'a role deny',
  role_allow: 'a role allow',
  default_deny: 'nothing allows it',
};
const NODE = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*){3}$/;
const GRANT = /^([a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*){0,2}\.\*|[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*){3})$/;
const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

function Grants({ role }: { role: RoleView }) {
  if (role.grants.length === 0) return <span className="cp-table__muted">No patterns yet</span>;
  return (
    <span className="cp-chips">
      {role.grants.map((g) => (
        <span key={g.pattern} className={`cp-chip${g.effect === 'deny' ? ' cp-chip--deny' : ''}`}>
          {g.effect === 'deny' ? '− ' : ''}
          {g.pattern}
        </span>
      ))}
    </span>
  );
}

function Account({
  access,
  roles,
  request,
  reload,
}: {
  access: AccountAccess;
  roles: RoleView[];
  request: Request;
  reload: () => Promise<void>;
}) {
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pattern, setPattern] = useState('');
  const [effect, setEffect] = useState<'allow' | 'deny'>('allow');
  const [duration, setDuration] = useState(DURATIONS[2]!.value);
  const [reason, setReason] = useState('');
  const [revoking, setRevoking] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [node, setNode] = useState('');
  const [decision, setDecision] = useState<PermissionDecision | null>(null);

  const act = async (name: string, payload: unknown, done: string): Promise<boolean> => {
    setBusy(true);
    const answer = await request<Answer<true>>(name, payload);
    setBusy(false);
    if (!answer) {
      setMessage({ tone: 'error', text: 'No answer from the game client' });
      return false;
    }
    if (!answer.ok) {
      setMessage({ tone: 'error', text: failure(answer.reason) });
      return false;
    }
    setMessage({ tone: 'ok', text: done });
    await reload();
    return true;
  };

  const toggleRole = (role: RoleView, member: boolean) =>
    void act(
      'roleSet',
      { accountId: access.accountId, role: role.name, member },
      member ? `Added to ${role.label}.` : `Removed from ${role.label}.`,
    );

  const grant = async (e: FormEvent) => {
    e.preventDefault();
    const durationMs = duration === 'never' ? null : Number(duration);
    const done = await act(
      'permGrant',
      { accountId: access.accountId, pattern, effect, durationMs, reason: reason.trim() },
      `${effect === 'allow' ? 'Allowed' : 'Denied'} ${pattern}.`,
    );
    if (done) {
      setPattern('');
      setReason('');
    }
  };

  const revoke = async (e: FormEvent) => {
    e.preventDefault();
    if (!revoking) return;
    const done = await act(
      'permRevoke',
      { accountId: access.accountId, pattern: revoking, reason: revokeReason.trim() },
      `Removed the override on ${revoking}.`,
    );
    if (done) {
      setRevoking(null);
      setRevokeReason('');
    }
  };

  const check = async (e: FormEvent) => {
    e.preventDefault();
    const answer = await request<Answer<PermissionDecision>>('permCheck', {
      accountId: access.accountId,
      node,
    });
    if (!answer) return setMessage({ tone: 'error', text: 'No answer from the game client' });
    if (!answer.ok) return setMessage({ tone: 'error', text: failure(answer.reason) });
    setDecision(answer.value);
  };

  return (
    <div className="cp-roles">
      <div className="cp-roles__who">
        <span className="cp__detail-title ov-display">{access.name ?? `Account ${access.accountId}`}</span>
        <span className="cp-table__muted">
          account {access.accountId}
          {access.name ? ' · online' : ' · offline'}
        </span>
      </div>
      {message && (
        <div className={`cp-config__status cp-config__status--${message.tone}`}>
          <span>{message.text}</span>
          <button type="button" className="cp-form__icon" onClick={() => setMessage(null)}>
            Dismiss
          </button>
        </div>
      )}

      <section className="cp-roles__block">
        <div className="cp-menu__heading">Roles</div>
        <div className="cp-roles__list">
          {roles.map((r) => {
            const member = access.roles.includes(r.name);
            return (
              <div key={r.name} className="cp-roles__row">
                <span>
                  {r.label}
                  <span className="cp-table__muted"> · {r.name}</span>
                </span>
                <Button
                  variant={member ? 'selected' : 'default'}
                  disabled={busy}
                  onClick={() => toggleRole(r, !member)}
                >
                  {member ? 'Remove' : 'Add'}
                </Button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="cp-roles__block">
        <div className="cp-menu__heading">Personal overrides</div>
        {access.overrides.length === 0 && <div className="cp__summary">None.</div>}
        {access.overrides.map((o) => (
          <div key={o.pattern} className="cp-roles__override">
            <div className="cp-roles__row">
              <span>
                <span className={`cp-chip${o.effect === 'deny' ? ' cp-chip--deny' : ''}`}>
                  {o.effect === 'deny' ? 'deny' : 'allow'} {o.pattern}
                </span>
              </span>
              <Button
                variant={revoking === o.pattern ? 'selected' : 'default'}
                disabled={busy}
                onClick={() => setRevoking(revoking === o.pattern ? null : o.pattern)}
              >
                Remove
              </Button>
            </div>
            <div className="cp-form__hint">
              {o.expiresAt === null ? 'never ends' : `ends ${utc(o.expiresAt)}`} · by {o.grantedBy} ·{' '}
              {o.reason}
            </div>
            {revoking === o.pattern && (
              <form className="cp-form__inline" onSubmit={(e) => void revoke(e)}>
                <input
                  className="ov-control"
                  placeholder="Why remove it?"
                  maxLength={200}
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                />
                <Button type="submit" variant="danger" disabled={busy || revokeReason.trim() === ''}>
                  Remove
                </Button>
              </form>
            )}
          </div>
        ))}
        <form className="cp-roles__grant" onSubmit={(e) => void grant(e)}>
          <input
            className="ov-control"
            placeholder="Node or wildcard, e.g. system.config.records.read"
            value={pattern}
            onChange={(e) => setPattern(e.target.value.trim())}
          />
          <div className="cp-form__inline">
            <div className="cp-toggle" role="radiogroup">
              {(['allow', 'deny'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={effect === v}
                  className={`cp-toggle__option${effect === v ? ' cp-toggle__option--on' : ''}`}
                  onClick={() => setEffect(v)}
                >
                  {v === 'allow' ? 'Allow' : 'Deny'}
                </button>
              ))}
            </div>
            <Select id="cp-grant-duration" value={duration} options={DURATIONS} onChange={setDuration} />
          </div>
          <input
            className="ov-control"
            placeholder="Why? (kept in the audit log)"
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button
            type="submit"
            variant="primary"
            disabled={busy || !GRANT.test(pattern) || reason.trim() === ''}
          >
            Add override
          </Button>
        </form>
      </section>

      <section className="cp-roles__block">
        <div className="cp-menu__heading">Check a node</div>
        <form className="cp-form__inline" onSubmit={(e) => void check(e)}>
          <input
            className="ov-control"
            placeholder="e.g. system.diagnostics.doctor.read"
            value={node}
            onChange={(e) => {
              setNode(e.target.value.trim());
              setDecision(null);
            }}
          />
          <Button type="submit" disabled={!NODE.test(node)}>
            Check
          </Button>
        </form>
        {decision && (
          <div className={`cp-config__status cp-config__status--${decision.allowed ? 'ok' : 'error'}`}>
            <span>
              {decision.allowed ? 'Allowed' : 'Denied'}: {SOURCES[decision.source]}
              {decision.matched ? ` (${decision.matched})` : ''}
            </span>
          </div>
        )}
      </section>
    </div>
  );
}

/** The `role` and `perm` console commands as a screen. Every change is checked against the viewer's own rights. */
export function Roles({ request }: Pick<ModuleViewProps, 'request'>) {
  const [roles, setRoles] = useState<RoleView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const [access, setAccess] = useState<AccountAccess | null>(null);

  useEffect(() => {
    const load = async () => {
      const answer = await request<Answer<RoleView[]>>('roles');
      if (!answer) return setError('No answer from the game client');
      if (!answer.ok) return setError(failure(answer.reason));
      setRoles(answer.value);
    };
    void load();
  }, [request]);

  const lookUp = useCallback(
    async (who: string) => {
      const answer = await request<Answer<AccountAccess>>('access', { target: who });
      if (!answer) return setError('No answer from the game client');
      if (!answer.ok) {
        setAccess(null);
        return setError(failure(answer.reason));
      }
      setError(null);
      setAccess(answer.value);
    },
    [request],
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void lookUp(target.trim());
  };

  return (
    <>
      <main className="cp__main">
        <header className="cp__header">
          <div className="cp__title ov-display">Roles</div>
        </header>
        <div className="cp__summary">
          Look someone up by server id (while online) or account:&lt;id&gt;. You can only give or take away
          what you hold yourself; every change is in the audit log.
        </div>
        <form onSubmit={submit}>
          <label className="cp-search">
            <Search size="1rem" />
            <input
              placeholder="Server id or account:<id>"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
          </label>
        </form>
        {error && <div className="cp__error">{error}</div>}
        {access && roles && (
          <Account
            key={access.accountId}
            access={access}
            roles={roles}
            request={request}
            reload={() => lookUp(`account:${access.accountId}`)}
          />
        )}
      </main>
      <aside className="cp__detail">
        <div className="cp__detail-title ov-display">Roles on this server</div>
        {!roles && <div className="cp-table__muted">Loading…</div>}
        {roles?.map((r) => (
          <div key={r.name} className="cp-roles__ref">
            <div>
              {r.label} <span className="cp-table__muted">· {r.name}</span>
            </div>
            {r.parent && (
              <div className="cp-form__hint">
                inherits {roles.find((p) => p.name === r.parent)?.label ?? r.parent}
              </div>
            )}
            <Grants role={r} />
          </div>
        ))}
      </aside>
    </>
  );
}
