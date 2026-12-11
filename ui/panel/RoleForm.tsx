import type { RoleRecord } from '@openv/contracts';
import { Button, Select } from '@openv/ui-kit';
import { useState } from 'react';
import { PermissionName, PermissionPicker } from './Permissions.tsx';

export interface AreaFormProps {
  /** The record key being edited, e.g. the role name. */
  recordKey: string;
  /** Every key in the namespace (for choices such as a parent role). */
  keys: readonly string[];
  value: unknown;
  onChange: (next: unknown) => void;
}

const NONE = '';
const title = (key: string) => key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ');

function roleOf(value: unknown): RoleRecord {
  const v = (value ?? {}) as Partial<RoleRecord>;
  return {
    label: typeof v.label === 'string' ? v.label : '',
    parent: typeof v.parent === 'string' ? v.parent : null,
    enabled: v.enabled !== false,
    grants: Array.isArray(v.grants) ? v.grants : [],
  };
}

/** An `rbac.roles` record as staff think of it: a name, a role it builds on, and a list of permissions. */
export function RoleForm({ recordKey, keys, value, onChange }: AreaFormProps) {
  const role = roleOf(value);
  const [picking, setPicking] = useState(false);
  const set = (patch: Partial<RoleRecord>) => onChange({ ...role, ...patch });
  const parents = keys.filter((k) => k !== recordKey);

  return (
    <div className="cp-areaform">
      <label className="cp-form__row">
        <span className="cp-form__label">Name staff see</span>
        <input
          className="ov-control"
          maxLength={64}
          value={role.label}
          placeholder="e.g. Senior Moderator"
          onChange={(e) => set({ label: e.target.value })}
        />
      </label>

      <div className="cp-form__row">
        <span className="cp-form__label">Builds on</span>
        <Select
          id="cp-role-parent"
          value={role.parent ?? NONE}
          options={[
            { value: NONE, label: 'Nothing: starts empty' },
            ...parents.map((k) => ({ value: k, label: title(k) })),
          ]}
          onChange={(v) => set({ parent: v === NONE ? null : v })}
        />
        <span className="cp-form__hint">
          {role.parent
            ? `Members also get everything ${title(role.parent)} has.`
            : 'Members get only the permissions listed below.'}
        </span>
      </div>

      <div className="cp-form__row">
        <span className="cp-form__label">Switched on</span>
        <div className="cp-toggle" role="radiogroup">
          {[true, false].map((on) => (
            <button
              key={String(on)}
              type="button"
              role="radio"
              aria-checked={role.enabled === on}
              className={`cp-toggle__option${role.enabled === on ? ' cp-toggle__option--on' : ''}`}
              onClick={() => set({ enabled: on })}
            >
              {on ? 'On' : 'Off'}
            </button>
          ))}
        </div>
        <span className="cp-form__hint">
          {role.enabled
            ? 'Members have this role’s permissions.'
            : 'Members keep the role but get nothing from it until it is switched back on.'}
        </span>
      </div>

      <div className="cp-form__row">
        <span className="cp-form__label">Permissions</span>
        {role.grants.length === 0 && <span className="cp-form__hint">None of its own yet.</span>}
        <div className="cp-grants">
          {role.grants.map((g, i) => (
            <div key={g.pattern} className="cp-grants__row">
              <PermissionName pattern={g.pattern} effect={g.effect} />
              <div className="cp-grants__actions">
                <div className="cp-toggle" role="radiogroup">
                  {(['allow', 'deny'] as const).map((e) => (
                    <button
                      key={e}
                      type="button"
                      role="radio"
                      aria-checked={g.effect === e}
                      className={`cp-toggle__option${g.effect === e ? ' cp-toggle__option--on' : ''}`}
                      onClick={() =>
                        set({ grants: role.grants.map((x, j) => (j === i ? { ...x, effect: e } : x)) })
                      }
                    >
                      {e === 'allow' ? 'Gives' : 'Blocks'}
                    </button>
                  ))}
                </div>
                <Button onClick={() => set({ grants: role.grants.filter((_, j) => j !== i) })}>Remove</Button>
              </div>
            </div>
          ))}
        </div>
        {picking ? (
          <PermissionPicker
            wildcards
            exclude={role.grants.map((g) => g.pattern)}
            closeLabel="Done"
            onCancel={() => setPicking(false)}
            onPick={(pattern) => set({ grants: [...role.grants, { pattern, effect: 'allow' }] })}
          />
        ) : (
          <Button onClick={() => setPicking(true)}>Add permissions</Button>
        )}
        <span className="cp-form__hint">
          “Blocks” stops members even when another of their roles gives it. You can only add permissions you
          have yourself.
        </span>
      </div>
    </div>
  );
}
