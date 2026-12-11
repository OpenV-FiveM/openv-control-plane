import { ALL_PERMISSIONS, RISK_TIER_LABELS, type RiskTier } from '@openv/contracts';
import { Button } from '@openv/ui-kit';
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { nameOf, permissionAreas, searchAreas } from '../../src/domain/permissions.ts';

function Tier({ tier }: { tier: RiskTier | null }) {
  if (!tier) return <span className="cp-tier cp-tier--unknown">Unknown</span>;
  return <span className={`cp-tier cp-tier--${tier}`}>{RISK_TIER_LABELS[tier]}</span>;
}

/** A node or wildcard as staff read it: its plain name, what it covers, and the node in small print. */
export function PermissionName({ pattern, effect }: { pattern: string; effect?: 'allow' | 'deny' }) {
  const name = nameOf(pattern, ALL_PERMISSIONS);
  return (
    <span className="cp-perm">
      <span className="cp-perm__label">
        {effect === 'deny' && <span className="cp-perm__deny">Blocked: </span>}
        {name.label}
        <Tier tier={name.tier} />
      </span>
      <span className="cp-perm__detail">{name.detail}</span>
      <span className="cp-perm__node">{pattern}</span>
    </span>
  );
}

/** Search and pick a permission by its plain name; areas can be picked whole when `wildcards` is on. */
export function PermissionPicker({
  onPick,
  onCancel,
  wildcards,
  exclude = [],
  closeLabel = 'Cancel',
}: {
  onPick: (pattern: string) => void;
  onCancel?: () => void;
  closeLabel?: string;
  wildcards: boolean;
  exclude?: readonly string[];
}) {
  const [term, setTerm] = useState('');
  const areas = useMemo(() => permissionAreas(ALL_PERMISSIONS), []);
  const shown = searchAreas(areas, term);
  return (
    <div className="cp-picker">
      <div className="cp-picker__bar">
        <label className="cp-search">
          <Search size="1rem" />
          <input
            autoFocus
            placeholder="Search permissions"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          />
        </label>
        {onCancel && <Button onClick={onCancel}>{closeLabel}</Button>}
      </div>
      <div className="cp-picker__list">
        {shown.length === 0 && <div className="cp__summary">Nothing matches.</div>}
        {shown.map((area) => (
          <section key={area.prefix} className="cp-picker__area">
            <div className="cp-picker__heading">
              <span className="cp-menu__heading">{area.name}</span>
              {wildcards && !exclude.includes(`${area.prefix}.*`) && (
                <button type="button" className="cp-picker__all" onClick={() => onPick(`${area.prefix}.*`)}>
                  Everything in {area.name}
                </button>
              )}
            </div>
            {area.items.map((p) => (
              <button
                key={p.node}
                type="button"
                className="cp-picker__item"
                disabled={exclude.includes(p.node)}
                onClick={() => onPick(p.node)}
              >
                <PermissionName pattern={p.node} />
                {exclude.includes(p.node) && <span className="cp-form__hint">Already added</span>}
              </button>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

/** One chosen permission with a button that opens the picker in place. */
export function PermissionField({
  value,
  onChange,
  wildcards,
  exclude,
  startOpen = false,
}: {
  value: string;
  onChange: (pattern: string) => void;
  wildcards: boolean;
  exclude?: readonly string[];
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen && value === '');
  if (open)
    return (
      <PermissionPicker
        wildcards={wildcards}
        exclude={exclude}
        onCancel={value || !startOpen ? () => setOpen(false) : undefined}
        onPick={(pattern) => {
          onChange(pattern);
          setOpen(false);
        }}
      />
    );
  if (!value) return <Button onClick={() => setOpen(true)}>Choose a permission</Button>;
  return (
    <div className="cp-perm-field">
      <PermissionName pattern={value} />
      <Button onClick={() => setOpen(true)}>Change</Button>
    </div>
  );
}
