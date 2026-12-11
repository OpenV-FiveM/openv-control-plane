import type { DoctorCheck, DoctorReport } from '@openv/contracts';
import { Button, type ModuleViewProps } from '@openv/ui-kit';
import { useCallback, useEffect, useState } from 'react';

type Answer = { ok: true; value: DoctorReport } | { ok: false; reason: string };
const ORDER = { FAIL: 0, WARN: 1, PASS: 2 } as const;

function Status({ status }: { status: DoctorCheck['status'] }) {
  return <span className={`cp-status cp-status--${status.toLowerCase()}`}>{status}</span>;
}

/** The `doctor` console command as a screen: every check, problems first, with its fix. */
export function Doctor({ request }: Pick<ModuleViewProps, 'request'>) {
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const run = useCallback(async () => {
    setBusy(true);
    const answer = await request<Answer>('doctor');
    setBusy(false);
    if (!answer) return setError('No answer from the game client');
    if (!answer.ok) return setError(`The server refused: ${answer.reason}`);
    setError(null);
    setReport(answer.value);
    setSelected(
      (s) => s ?? [...answer.value.checks].sort((a, b) => ORDER[a.status] - ORDER[b.status])[0]?.id ?? null,
    );
  }, [request]);

  useEffect(() => {
    void run();
  }, [run]);

  const checks = [...(report?.checks ?? [])].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const current = checks.find((c) => c.id === selected) ?? null;
  const counts = { FAIL: 0, WARN: 0, PASS: 0 };
  for (const c of checks) counts[c.status] += 1;

  return (
    <>
      <main className="cp__main">
        <header className="cp__header">
          <div className="cp__title ov-display">
            Doctor
            {report && <span className="cp__title-sub">{report.status}</span>}
          </div>
          <Button onClick={() => void run()} disabled={busy}>
            {busy ? 'Running…' : 'Run again'}
          </Button>
        </header>
        {report && (
          <div className="cp__summary">
            {counts.PASS} passed · {counts.WARN} warnings · {counts.FAIL} failed · run at{' '}
            {new Date(report.generatedAt).toLocaleTimeString()}
          </div>
        )}
        {error && <div className="cp__error">{error}</div>}
        <div className="cp-table">
          <div className="cp-table__head ov-display">
            <span>Status</span>
            <span>Area</span>
            <span>Check</span>
          </div>
          {checks.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`cp-table__row${c.id === selected ? ' cp-table__row--active' : ''}`}
              onClick={() => setSelected(c.id)}
            >
              <Status status={c.status} />
              <span className="cp-table__muted">{c.area}</span>
              <span>{c.message}</span>
            </button>
          ))}
        </div>
      </main>
      <aside className="cp__detail">
        {current ? (
          <>
            <div className="cp__detail-title ov-display">{current.id}</div>
            <div className="cp__detail-meta">
              <Status status={current.status} /> {current.area}
            </div>
            <p className="cp__detail-text">{current.message}</p>
            {current.fix && (
              <div className="cp__fix">
                <div className="cp__fix-label ov-display">How to fix</div>
                <p className="cp__detail-text">{current.fix}</p>
              </div>
            )}
          </>
        ) : (
          <div className="cp-table__muted">Choose a check to see its details.</div>
        )}
      </aside>
    </>
  );
}
