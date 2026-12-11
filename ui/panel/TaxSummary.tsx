import { TRANSACTION_CATEGORY_LABELS, type TaxRulePayload } from '@openv/contracts';
import { shownValue, type Field, fieldAt } from '../../src/domain/schemaForm.ts';
import type { PickerLists } from './SchemaForm.tsx';

/** One sentence saying what a tax rule does, above its form. */
export function TaxSummary({ field, value, lists }: { field: Field; value: unknown; lists: PickerLists }) {
  const rule = (value ?? {}) as Partial<TaxRulePayload>;
  if (rule.enabled === false)
    return <div className="cp-summary-line">Switched off: this rule takes no tax.</div>;
  const words = (name: keyof TaxRulePayload) => shownValue(fieldAt(field, [name]), rule[name]);
  const category = rule.category ? TRANSACTION_CATEGORY_LABELS[rule.category] : 'payments';
  const treasury = lists.treasury?.find((t) => t.value === String(rule.treasury))?.label ?? 'a treasury';
  const limits = [
    rule.minTax !== undefined && `at least ${words('minTax')}`,
    rule.maxTax !== undefined && `at most ${words('maxTax')}`,
  ].filter(Boolean);
  return (
    <div className="cp-summary-line">
      <strong>{words('rateBps')}</strong> of every payment under “{category}”
      {rule.payerType && <> made by {words('payerType').toLowerCase()}</>}
      {rule.payeeType && <> to {words('payeeType').toLowerCase()}</>} goes to <strong>{treasury}</strong>
      {limits.length > 0 && <> ({limits.join(', ')})</>}. It comes out of the payment, so the receiver gets
      the rest.
    </div>
  );
}

/** A treasury account's owner in words. */
export function treasuryName(owner: string, id: number): string {
  const [kind, name = ''] = owner.split(':');
  const spaced = name.replace(/[_-]+/g, ' ');
  const title = spaced.charAt(0).toUpperCase() + spaced.slice(1);
  if (kind === 'government') return `${title} treasury`;
  if (kind === 'society') return `${title} (society account)`;
  return `${owner} (account ${id})`;
}
