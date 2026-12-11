import {
  ALL_PERMISSIONS,
  type AccountAccess,
  type PermissionDecision,
  type RbacFailure,
  type RoleView,
} from '@openv/contracts';
import { Button, Select, type ModuleViewProps } from '@openv/ui-kit';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { nameOf } from '../../src/domain/permissions.ts';
import { PermissionField, PermissionName } from './Permissions.tsx';

export type Answer<T> = { ok: true; value: T } | { ok: false; reason: RbacFailure | string };
type Request = ModuleViewProps['request'];
type Tone = 'ok' | 'error';

const FAILURES: Record<string, string> = {
  unknown_account: 'Nobody found. Use the server id of someone online, or account:<number> for anyone.',
  unknown_role: 'That role does not exist.',
  unknown_node: 'That permission does not exist on this server.',
  reserved_pattern: 'Only the Owner role can have everything.',
  not_found: 'There was nothing to remove.',
  invalid_pattern: 'That is not a permission this server knows.',
  forbidden: 'You are not allowed to do that.',
  escalation: 'You can only give or take away permissions you have yourself.',
  reason_required: 'A reason is needed for this one.',
  duration_exceeded: 'High-risk permissions can only be given for a limited time. Pick a shorter time.',
  already_expired: 'That end date has already passed.',
  db_unavailable: 'The database is unavailable. Try again.',
  db_timeout_unknown: 'The database did not answer in time. Look the account up again to see what happened.',
  db_error: 'The database refused. See the server log.',
};
export const failure = (reason: string) => FAILURES[reason] ?? `The server refused: ${reason}`;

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
  console: 'the server console can do everything',
  personal_deny: 'a personal block stops them',
  personal_allow: 'a personal permission gives it to them',
  role_deny: 'one of their roles blocks it',
  role_allow: 'one of their roles gives it to them',
  default_deny: 'none of their roles or personal permissions give it',
};
const who = (principal: string) =>
  principal === 'system:console' ? 'the server console' : principal.replace('account:', 'account ');
const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

export function Grants({ role }: { role: RoleView }) {
  if (role.grants.length === 0) return <span className="cp-table__muted">No permissions of its own</span>;
  return (
    <span className="cp-chips">
      {role.grants.map((g) => (
        <span
          key={g.pattern}
          title={g.pattern}
          className={`cp-chip${g.effect === 'deny' ? ' cp-chip--deny' : ''}`}
        >
          {g.effect === 'deny' ? 'Blocked: ' : ''}
          {nameOf(g.pattern, ALL_PERMISSIONS).label}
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
  roles: RoleView[] | null;
  request: Request;
  reload: () => Promise<void>;
}) {
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pattern, setPattern] = useState('');
  const [effect, setEffect] = useState<'allow' | 'deny'>('allow');
  const [duration, setDuration] = useState(DURATIONS[2]!.value);
  const [reason, setReason] = useState('');
  const [adding, setAdding] = useState(false);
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
      `${effect === 'allow' ? 'Gave' : 'Blocked'} ${nameOf(pattern, ALL_PERMISSIONS).label}.`,
    );
    if (done) closeAdd();
  };

  const revoke = async (e: FormEvent) => {
    e.preventDefault();
    if (!revoking) return;
    const done = await act(
      'permRevoke',
      { accountId: access.accountId, pattern: revoking, reason: revokeReason.trim() },
      `Removed ${nameOf(revoking, ALL_PERMISSIONS).label}.`,
    );
    if (done) {
      setRevoking(null);
      setRevokeReason('');
    }
  };

  const closeAdd = () => {
    setAdding(false);
    setPattern('');
    setReason('');
  };

  const check = async (picked: string) => {
    setNode(picked);
    setDecision(null);
    const answer = await request<Answer<PermissionDecision>>('permCheck', {
      accountId: access.accountId,
      node: picked,
    });
    if (!answer) return setMessage({ tone: 'error', text: 'No answer from the game client' });
    if (!answer.ok) return setMessage({ tone: 'error', text: failure(answer.reason) });
    setDecision(answer.value);
  };

  return (
    <div className="cp-roles">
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
          {(roles ?? []).map((r) => {
            const member = access.roles.includes(r.name);
            return (
              <div key={r.name} className="cp-roles__row">
                <span>
                  {r.label}
                  {member && <span className="cp-table__muted"> · has this role</span>}
                </span>
                <Button
                  variant={member ? 'selected' : 'default'}
                  disabled={busy}
                  onClick={() => toggleRole(r, !member)}
                >
                  {member ? 'Take away' : 'Give role'}
                </Button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="cp-roles__block">
        <div className="cp-menu__heading">Personal permissions</div>
        <div className="cp__summary">
          Extra permissions, or blocks, for this person only, on top of their roles.
        </div>
        {access.overrides.length === 0 && <div className="cp__summary">None yet.</div>}
        {access.overrides.map((o) => (
          <div key={o.pattern} className="cp-roles__override">
            <div className="cp-roles__row">
              <PermissionName pattern={o.pattern} effect={o.effect} />
              <Button
                variant={revoking === o.pattern ? 'selected' : 'default'}
                disabled={busy}
                onClick={() => setRevoking(revoking === o.pattern ? null : o.pattern)}
              >
                Remove
              </Button>
            </div>
            <div className="cp-form__hint">
              {o.expiresAt === null ? 'Never ends' : `Ends ${utc(o.expiresAt)}`} · given by {who(o.grantedBy)}{' '}
              · &ldquo;{o.reason}&rdquo;
            </div>
            {revoking === o.pattern && (
              <form className="cp-form__inline" onSubmit={(e) => void revoke(e)}>
                <input
                  className="ov-control"
                  placeholder="Why remove it? (kept in the log)"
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
        {adding ? (
          <form className="cp-roles__grant" onSubmit={(e) => void grant(e)}>
            <div className="cp-form__label">Which permission?</div>
            <PermissionField
              value={pattern}
              onChange={setPattern}
              wildcards
              startOpen
              exclude={access.overrides.map((o) => o.pattern)}
            />
            {pattern && (
              <>
                <div className="cp-form__label">Give it or block it?</div>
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
                      {v === 'allow' ? 'Give it' : 'Block it'}
                    </button>
                  ))}
                </div>
                <div className="cp-form__hint">
                  {effect === 'allow'
                    ? 'They can do this even if none of their roles allow it.'
                    : 'They cannot do this, even if one of their roles allows it.'}
                </div>
                <div className="cp-form__label">For how long?</div>
                <Select id="cp-grant-duration" value={duration} options={DURATIONS} onChange={setDuration} />
                <div className="cp-form__label">Why?</div>
                <input
                  className="ov-control"
                  placeholder="Kept in the log, e.g. Helping with tonight’s event"
                  maxLength={200}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div className="cp-form__inline">
                  <Button type="submit" variant="primary" disabled={busy || reason.trim() === ''}>
                    {effect === 'allow' ? 'Give permission' : 'Block permission'}
                  </Button>
                  <Button onClick={closeAdd}>Cancel</Button>
                </div>
              </>
            )}
            {!pattern && <Button onClick={closeAdd}>Cancel</Button>}
          </form>
        ) : (
          <Button onClick={() => setAdding(true)}>Add a personal permission</Button>
        )}
      </section>

      <section className="cp-roles__block">
        <div className="cp-menu__heading">Can they…?</div>
        <div className="cp__summary">Pick a permission to see whether this person has it, and why.</div>
        <PermissionField value={node} onChange={(n) => void check(n)} wildcards={false} />
        {decision && (
          <div className={`cp-config__status cp-config__status--${decision.allowed ? 'ok' : 'error'}`}>
            <span>
              {decision.allowed ? 'Yes' : 'No'}: {SOURCES[decision.source]}
              {decision.matched ? ` (${nameOf(decision.matched, ALL_PERMISSIONS).label})` : ''}.
            </span>
          </div>
        )}
      </section>
    </div>
  );
}

/** One account's roles, personal permissions and "Can they…?", for the Players tab. */
export function PlayerAccess({
  accountId,
  roles,
  request,
}: {
  accountId: number;
  roles: RoleView[] | null;
  request: Request;
}) {
  const [access, setAccess] = useState<AccountAccess | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const answer = await request<Answer<AccountAccess>>('access', { target: `account:${accountId}` });
    if (!answer) return setError('No answer from the game client');
    if (!answer.ok) return setError(failure(answer.reason));
    setError(null);
    setAccess(answer.value);
  }, [request, accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <div className="cp__error">{error}</div>;
  if (!access) return <div className="cp__summary">Loading…</div>;
  return <Account access={access} roles={roles} request={request} reload={load} />;
}
