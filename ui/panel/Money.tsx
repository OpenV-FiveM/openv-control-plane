import {
  LEDGER_ACCOUNT_KIND_LABELS,
  LEDGER_ACCOUNT_KINDS,
  TRANSACTION_CATEGORY_LABELS,
  type LedgerAccount,
  type LedgerAccountKind,
  type MoneyAdjustment,
  type StatementLine,
} from '@openv/contracts';
import { Button, type ModuleViewProps } from '@openv/ui-kit';
import { ArrowLeft, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { storedFrom } from '../../src/domain/schemaForm.ts';

type Request = ModuleViewProps['request'];
type Answer<T> = { ok: true; value: T } | { ok: false; reason: string; message?: string };

const MONEY_FIELD = { kind: 'number', integer: true, info: { title: 'Amount', unit: 'money' } } as const;
const usd = (cents: number) =>
  (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 });
const signed = (cents: number) => `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${usd(Math.abs(cents))}`;
const when = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** An account owner in words. */
export function ownerName(owner: string): string {
  if (owner === 'system:mint') return 'Money source';
  if (owner === 'system:sink') return 'Money drain';
  if (owner === 'system:console') return 'The server console';
  const [kind, id = ''] = owner.split(':');
  const name = id.replace(/[_-]+/g, ' ');
  if (kind === 'government') return `${name.charAt(0).toUpperCase()}${name.slice(1)} government`;
  if (kind === 'society') return `${name.charAt(0).toUpperCase()}${name.slice(1)} (business)`;
  if (kind === 'account') return `Account ${id}`;
  if (kind === 'character') return `Character ${id}`;
  if (kind === 'resource') return id;
  return owner;
}

const FAILURES: Record<string, string> = {
  forbidden: 'You don’t have permission to do that.',
  not_found: 'That account doesn’t exist.',
  unchanged: 'The balance is already that amount.',
  invalid_amount: 'Enter an amount above zero.',
  insufficient_funds: 'There isn’t enough money in the account for that.',
  account_frozen: 'The account is frozen.',
  invalid_reversal: 'That payment can’t be undone: it was already undone, or it is itself an undo.',
  memo_required: 'Write a reason.',
  invalid_direction: 'Money can’t leave the money drain.',
  db_unavailable: 'The database is down, so nothing changed.',
  db_timeout_unknown:
    'The database was too slow to answer. Reopen the account to see whether it went through.',
  db_error: 'The database refused the change.',
  rate_limited: 'Slow down a little and try again.',
};
const failure = (a: { reason: string; message?: string }) =>
  FAILURES[a.reason] ?? `Something went wrong (${a.reason.replaceAll('_', ' ')}).`;

async function ask<T>(request: Request, name: string, payload: unknown): Promise<Answer<T>> {
  return (await request<Answer<T>>(name, payload)) ?? { ok: false, reason: 'no_answer' };
}

const DIRECTION = { in: '· paid by', out: '· paid to' } as const;

/** What a statement line was, in words: "Wages · paid by Police (business)". */
function lineTitle(line: StatementLine): string {
  const what = TRANSACTION_CATEGORY_LABELS[line.category];
  const other = line.others.find((o) => Math.sign(o.delta) !== Math.sign(line.delta)) ?? line.others[0];
  if (!other || line.category === 'mint.admin' || line.category === 'sink.admin') return what;
  const direction = line.delta >= 0 ? DIRECTION.in : DIRECTION.out;
  return `${what} ${direction} ${ownerName(other.owner)}`;
}

function AdjustForm({
  account,
  request,
  onDone,
}: {
  account: LedgerAccount;
  request: Request;
  onDone: (message: string) => void;
}) {
  const [mode, setMode] = useState<MoneyAdjustment | null>(null);
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const amount = storedFrom(MONEY_FIELD, text);
  const valid = typeof amount === 'number' && amount >= 0 && (mode === 'set' || amount > 0);
  const after =
    !valid || typeof amount !== 'number'
      ? null
      : mode === 'add'
        ? account.balance + amount
        : mode === 'remove'
          ? account.balance - amount
          : amount;

  if (!mode)
    return (
      <div className="cp-money__actions">
        <Button onClick={() => setMode('add')}>Add money</Button>
        <Button onClick={() => setMode('remove')}>Remove money</Button>
        <Button onClick={() => setMode('set')}>Set the balance</Button>
      </div>
    );
  const verb = mode === 'add' ? 'Add' : mode === 'remove' ? 'Remove' : 'Set the balance to';
  return (
    <div className="cp-money__form">
      <div className="cp-form__label">{verb}</div>
      <div className="cp-form__inline">
        <span className="cp-form__unit">$</span>
        <input
          className="ov-control cp-form__number"
          inputMode="decimal"
          placeholder="0.00"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
      <input
        className="ov-control"
        placeholder="Why? (kept in the logs)"
        maxLength={200}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {after !== null && (
        <div className="cp-form__help">
          The balance goes from {usd(account.balance)} to {usd(after)}.{' '}
          {mode === 'set'
            ? 'The difference is added or removed.'
            : mode === 'add'
              ? 'New money is created for this.'
              : 'The money leaves the economy.'}
        </div>
      )}
      {error && <div className="cp__error">{error}</div>}
      <div className="cp-form__inline">
        <Button
          variant="primary"
          disabled={busy || !valid || reason.trim().length < 3}
          onClick={() => {
            const run = async () => {
              setBusy(true);
              const answer = await ask<{ transactionId: number; balance: number }>(request, 'moneyAdjust', {
                accountId: account.id,
                adjustment: mode,
                amount,
                reason: reason.trim(),
              });
              setBusy(false);
              if (!answer.ok) return setError(failure(answer));
              onDone(`Done. The balance is now ${usd(answer.value.balance)}.`);
            };
            void run();
          }}
        >
          {busy ? 'Working…' : 'Confirm'}
        </Button>
        <Button onClick={() => setMode(null)}>Cancel</Button>
      </div>
    </div>
  );
}

function UndoForm({
  line,
  request,
  onDone,
}: {
  line: StatementLine;
  request: Request;
  onDone: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!open) return <Button onClick={() => setOpen(true)}>Undo this payment</Button>;
  return (
    <div className="cp-money__form">
      <div className="cp-form__help">
        Puts every amount back exactly as it was, tax included. It is refused if the money has already been
        spent.
      </div>
      <input
        className="ov-control"
        placeholder="Why undo it? (kept in the logs)"
        maxLength={200}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {error && <div className="cp__error">{error}</div>}
      <div className="cp-form__inline">
        <Button
          variant="danger"
          disabled={busy || reason.trim().length < 3}
          onClick={() => {
            const run = async () => {
              setBusy(true);
              const answer = await ask<unknown>(request, 'moneyUndo', {
                transactionId: line.transactionId,
                reason: reason.trim(),
              });
              setBusy(false);
              if (!answer.ok) return setError(failure(answer));
              onDone('Payment undone.');
            };
            void run();
          }}
        >
          {busy ? 'Working…' : 'Undo it'}
        </Button>
        <Button onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </div>
  );
}

function AccountPage({
  accountId,
  request,
  canAdjust,
  canUndo,
  onBack,
  onOpen,
}: {
  accountId: number;
  request: Request;
  canAdjust: boolean;
  canUndo: boolean;
  onBack: () => void;
  onOpen: (accountId: number) => void;
}) {
  const [account, setAccount] = useState<LedgerAccount | null>(null);
  const [lines, setLines] = useState<StatementLine[]>([]);
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);

  const load = useCallback(
    async (before: number | null) => {
      setBusy(true);
      const answer = await ask<{ account: LedgerAccount; lines: StatementLine[]; more: boolean }>(
        request,
        'moneyStatement',
        { accountId, before },
      );
      setBusy(false);
      if (!answer.ok) return setError(failure(answer));
      setError(null);
      setAccount(answer.value.account);
      setLines((list) => (before === null ? answer.value.lines : [...list, ...answer.value.lines]));
      setMore(answer.value.more);
    },
    [request, accountId],
  );

  useEffect(() => {
    void load(null);
  }, [load, round]);

  const done = (message: string) => {
    setNotice(message);
    setOpen(null);
    setRound((r) => r + 1);
  };

  return (
    <>
      <main className="cp__main">
        <button type="button" className="cp-back" onClick={onBack}>
          <ArrowLeft size="0.875rem" /> All accounts
        </button>
        <header className="cp__header">
          <div className="cp__title ov-display">{account ? ownerName(account.owner) : 'Account'}</div>
        </header>
        {account && (
          <div className="cp__summary">
            {LEDGER_ACCOUNT_KIND_LABELS[account.kind]} · account {account.id}
          </div>
        )}
        {notice && (
          <div className="cp-config__status cp-config__status--ok">
            <span>{notice}</span>
            <button type="button" className="cp-form__icon" onClick={() => setNotice(null)}>
              Dismiss
            </button>
          </div>
        )}
        {error && <div className="cp__error">{error}</div>}
        {!error && lines.length === 0 && !busy && <div className="cp__summary">No payments yet.</div>}
        <div className="cp-activity">
          {lines.map((l) => (
            <div key={l.entryId}>
              <button
                type="button"
                className={`cp-money__line${open === l.entryId ? ' cp-activity__row--open' : ''}`}
                onClick={() => setOpen(open === l.entryId ? null : l.entryId)}
              >
                <span className="cp-activity__time">{when(l.at).slice(0, 16)}</span>
                <span className="cp-activity__what">
                  {lineTitle(l)}
                  {l.reversedBy !== null && <span className="cp-tag cp-money__tag">Undone</span>}
                  {l.memo && <span className="cp-table__muted"> · “{l.memo}”</span>}
                </span>
                <span className={`cp-money__amount${l.delta < 0 ? ' cp-money__amount--out' : ''}`}>
                  {signed(l.delta)}
                </span>
                <span className="cp-money__after">{usd(l.balanceAfter)}</span>
              </button>
              {open === l.entryId && (
                <div className="cp-activity__details">
                  <dl className="cp-facts">
                    <div className="cp-activity__fact">
                      <dt>Kind of payment</dt>
                      <dd>{TRANSACTION_CATEGORY_LABELS[l.category]}</dd>
                    </div>
                    <div className="cp-activity__fact">
                      <dt>Amount paid</dt>
                      <dd>{usd(l.gross)}</dd>
                    </div>
                    {l.tax > 0 && (
                      <div className="cp-activity__fact">
                        <dt>Tax taken</dt>
                        <dd>
                          {usd(l.tax)}
                          {l.taxRuleId && ` (tax rule “${l.taxRuleId}”)`}
                        </dd>
                      </div>
                    )}
                    {l.others.map((o) => (
                      <div key={o.accountId} className="cp-activity__fact">
                        <dt>{o.delta >= 0 ? 'Went to' : 'Came from'}</dt>
                        <dd>
                          <button type="button" className="cp-link" onClick={() => onOpen(o.accountId)}>
                            {ownerName(o.owner)} (
                            {LEDGER_ACCOUNT_KIND_LABELS[o.kind as LedgerAccountKind] ?? o.kind}, account{' '}
                            {o.accountId})
                          </button>{' '}
                          {signed(o.delta)}
                        </dd>
                      </div>
                    ))}
                    {l.memo && (
                      <div className="cp-activity__fact">
                        <dt>Reason</dt>
                        <dd>{l.memo}</dd>
                      </div>
                    )}
                    <div className="cp-activity__fact">
                      <dt>Done by</dt>
                      <dd>{ownerName(l.actor)}</dd>
                    </div>
                    {l.reverses !== null && (
                      <div className="cp-activity__fact">
                        <dt>Undoes</dt>
                        <dd>payment {l.reverses}</dd>
                      </div>
                    )}
                    {l.reversedBy !== null && (
                      <div className="cp-activity__fact">
                        <dt>Undone by</dt>
                        <dd>payment {l.reversedBy}</dd>
                      </div>
                    )}
                    <div className="cp-activity__fact">
                      <dt>Payment number</dt>
                      <dd className="cp-facts__code">{l.transactionId}</dd>
                    </div>
                    <div className="cp-activity__fact">
                      <dt>Log reference</dt>
                      <dd className="cp-facts__code">{l.correlationId}</dd>
                    </div>
                  </dl>
                  {canUndo && l.reversedBy === null && l.category !== 'reversal' && (
                    <UndoForm line={l} request={request} onDone={done} />
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
        {more && (
          <Button disabled={busy} onClick={() => void load(lines[lines.length - 1]?.entryId ?? null)}>
            {busy ? 'Loading…' : 'Load older'}
          </Button>
        )}
      </main>
      <aside className="cp__detail">
        {account && (
          <>
            <div className="cp__detail-meta">Balance</div>
            <div className="cp-money__balance ov-display">{usd(account.balance)}</div>
            <dl className="cp-facts">
              <div className="cp-activity__fact">
                <dt>Owner</dt>
                <dd>{ownerName(account.owner)}</dd>
              </div>
              <div className="cp-activity__fact">
                <dt>Kind</dt>
                <dd>{LEDGER_ACCOUNT_KIND_LABELS[account.kind]}</dd>
              </div>
              <div className="cp-activity__fact">
                <dt>Can go below zero by</dt>
                <dd>{account.overdraftLimit > 0 ? usd(account.overdraftLimit) : 'Not at all'}</dd>
              </div>
              {account.frozen && (
                <div className="cp-activity__fact">
                  <dt>Frozen</dt>
                  <dd>Yes: no money can move in or out</dd>
                </div>
              )}
            </dl>
            {canAdjust && !account.kind.startsWith('system') && (
              <AdjustForm key={round} account={account} request={request} onDone={done} />
            )}
          </>
        )}
      </aside>
    </>
  );
}

/** The ledger as a screen: every account, each one's statement, and staff corrections (docs/reference/control-plane.md#money). */
export function Money({
  request,
  canAdjust,
  canUndo,
}: {
  request: Request;
  canAdjust: boolean;
  canUndo: boolean;
}) {
  const [opened, setOpened] = useState<number | null>(null);
  const [search, setSearch] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (before: number | null) => {
      setBusy(true);
      const answer = await ask<{ accounts: LedgerAccount[]; more: boolean }>(request, 'moneyAccounts', {
        search,
        before,
      });
      setBusy(false);
      if (!answer.ok)
        return setError(
          answer.reason === 'invalid_input'
            ? 'Search by account number (12), owner (character:4, society:police) or kind.'
            : failure(answer),
        );
      setError(null);
      setAccounts((list) => (before === null ? answer.value.accounts : [...list, ...answer.value.accounts]));
      setMore(answer.value.more);
    },
    [request, search],
  );

  useEffect(() => {
    if (opened === null) void load(null);
  }, [load, opened]);

  if (opened !== null)
    return (
      <AccountPage
        key={opened}
        accountId={opened}
        request={request}
        canAdjust={canAdjust}
        canUndo={canUndo}
        onBack={() => setOpened(null)}
        onOpen={setOpened}
      />
    );

  return (
    <main className="cp__main cp__main--wide">
      <header className="cp__header">
        <div className="cp__title ov-display">Money</div>
      </header>
      <div className="cp__summary">
        Every account and its balance. Open one for its full history. Money only moves through payments, so
        the history always explains the balance.
      </div>
      <div className="cp-activity__filters">
        <button
          type="button"
          className={`cp-filter${search === null ? ' cp-filter--on' : ''}`}
          onClick={() => setSearch(null)}
        >
          All
        </button>
        {LEDGER_ACCOUNT_KINDS.filter((k) => !k.startsWith('system')).map((k) => (
          <button
            key={k}
            type="button"
            className={`cp-filter${search === k ? ' cp-filter--on' : ''}`}
            onClick={() => setSearch(k)}
          >
            {LEDGER_ACCOUNT_KIND_LABELS[k]}
          </button>
        ))}
      </div>
      <form
        className="cp-search"
        onSubmit={(e) => {
          e.preventDefault();
          const t = text.trim();
          setSearch(t === '' ? null : t);
        }}
      >
        <Search size="1rem" />
        <input
          placeholder="Account number, or an owner like character:4 or society:police, then Enter"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </form>
      {error && <div className="cp__error">{error}</div>}
      {!error && accounts.length === 0 && !busy && <div className="cp__summary">No accounts match.</div>}
      {accounts.length > 0 && (
        <div className="cp-table cp-table--money">
          <div className="cp-table__head ov-display">
            <span>Account</span>
            <span>Owner</span>
            <span>Kind</span>
            <span>Balance</span>
          </div>
          {accounts.map((a) => (
            <button key={a.id} type="button" className="cp-table__row" onClick={() => setOpened(a.id)}>
              <span className="cp-table__muted">{a.id}</span>
              <span>
                {ownerName(a.owner)}
                {a.frozen && <span className="cp-tag cp-money__tag">Frozen</span>}
              </span>
              <span className="cp-table__muted">{LEDGER_ACCOUNT_KIND_LABELS[a.kind]}</span>
              <span className={`cp-money__amount${a.balance < 0 ? ' cp-money__amount--out' : ''}`}>
                {usd(a.balance)}
              </span>
            </button>
          ))}
        </div>
      )}
      {more && (
        <Button disabled={busy} onClick={() => void load(accounts[accounts.length - 1]?.id ?? null)}>
          {busy ? 'Loading…' : 'Load more'}
        </Button>
      )}
    </main>
  );
}
