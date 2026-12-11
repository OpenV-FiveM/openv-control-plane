import type { RoleView } from '@openv/contracts';
import { Button, type ModuleViewProps } from '@openv/ui-kit';
import { useEffect, useState } from 'react';
import { failure, Grants, type Answer } from './Access.tsx';

/** The staff roles on this server and what each can do. People are given roles from the Players tab. */
export function Roles({
  request,
  onEditRoles,
}: Pick<ModuleViewProps, 'request'> & { onEditRoles: (() => void) | null }) {
  const [roles, setRoles] = useState<RoleView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      const answer = await request<Answer<RoleView[]>>('roles');
      if (!answer) return setError('No answer from the game client');
      if (!answer.ok) return setError(failure(answer.reason));
      setRoles(answer.value);
    };
    void load();
  }, [request]);

  const labelOf = (name: string) => roles?.find((r) => r.name === name)?.label ?? name;

  return (
    <>
      <main className="cp__main">
        <header className="cp__header">
          <div className="cp__title ov-display">Roles</div>
          {onEditRoles && <Button onClick={onEditRoles}>Edit roles</Button>}
        </header>
        <div className="cp__summary">The staff roles on this server and what each one can do.</div>
        {error && <div className="cp__error">{error}</div>}
        {!roles && !error && <div className="cp__summary">Loading…</div>}
        <div className="cp-rolecards">
          {roles?.map((r) => (
            <section key={r.name} className="cp-rolecard">
              <div className="cp-rolecard__name ov-display">{r.label}</div>
              <div className="cp-form__hint">
                {r.parent ? `Also has everything ${labelOf(r.parent)} has` : 'Starts from nothing'}
              </div>
              <Grants role={r} />
            </section>
          ))}
        </div>
      </main>
      <aside className="cp__detail">
        <div className="cp__detail-title ov-display">How roles work</div>
        <p className="cp__detail-text">
          A role is a set of permissions. Someone with several roles gets all of them. A role can build on
          another one and get everything it has too.
        </p>
        <p className="cp__detail-text">
          To give someone a role, or a permission just for them, open them on the <strong>Players</strong>{' '}
          tab.
        </p>
        {onEditRoles && (
          <p className="cp__detail-text">
            <strong>Edit roles</strong> changes what a role can do or adds a new one. Changes are saved as a
            draft first and only apply when you publish them.
          </p>
        )}
      </aside>
    </>
  );
}
