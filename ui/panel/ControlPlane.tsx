import type { ControlPlaneAction, ControlPlaneSection, EditableNamespace } from '@openv/contracts';
import { CONTROL_PLANE_SECTIONS, KERNEL_CONFIG_NAMESPACES } from '@openv/contracts';
import type { ModuleViewProps } from '@openv/ui-kit';
import { Activity, Banknote, ScrollText, ShieldCheck, SlidersHorizontal, Users, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Config } from './Config.tsx';
import { Doctor } from './Doctor.tsx';
import { Logs } from './Logs.tsx';
import { Money } from './Money.tsx';
import { Players } from './Players.tsx';
import { Roles } from './Roles.tsx';
import './panel.css';

export interface PanelProps {
  sections: ControlPlaneSection[];
  actions: ControlPlaneAction[];
  viewer: string;
}

const ICONS = {
  doctor: Activity,
  players: Users,
  money: Banknote,
  logs: ScrollText,
  roles: ShieldCheck,
  config: SlidersHorizontal,
} as const;
type Answer<T> = { ok: true; value: T } | { ok: false; reason: string; message?: string };

/** The Control Plane shell (docs/03 §B.5): only the sections the server said this player may see. */
export function ControlPlane({ props, request, onMessage, close }: ModuleViewProps<PanelProps>) {
  const [section, setSection] = useState<ControlPlaneSection>(props.sections[0]!);
  const [namespaces, setNamespaces] = useState<EditableNamespace[] | null>(null);
  const [area, setArea] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);

  const reload = useCallback(async () => {
    const answer = await request<Answer<EditableNamespace[]>>('configNamespaces');
    if (answer?.ok) {
      setNamespaces(answer.value);
      setLoadError(null);
    } else setLoadError(answer ? (answer.message ?? answer.reason) : 'the game client did not answer');
  }, [request]);

  useEffect(() => {
    if ((section === 'config' || section === 'roles') && !namespaces) void reload();
  }, [section, namespaces, reload]);

  return (
    <div className={building ? 'cp cp--building' : 'cp ov-interactive'}>
      {!building && (
        <nav className="cp__nav">
          <div className="cp__brand ov-display">Staff</div>
          <div className="cp__nav-list">
            {props.sections.map((id) => {
              const Icon = ICONS[id];
              const active = id === section;
              return (
                <div key={id} className="cp__nav-group">
                  <button
                    type="button"
                    className={`cp__nav-item ov-display${active && !(id === 'config' && area) ? ' cp__nav-item--active' : ''}`}
                    onClick={() => {
                      setSection(id);
                      if (id === 'config') setArea(null);
                    }}
                  >
                    <Icon size="1.25rem" strokeWidth={1.75} />
                    {CONTROL_PLANE_SECTIONS[id].label}
                  </button>
                  {id === 'config' && active && namespaces && (
                    <div className="cp__subnav">
                      {namespaces.map((n) => (
                        <button
                          key={n.namespace}
                          type="button"
                          className={`cp__subnav-item${area === n.namespace ? ' cp__subnav-item--active' : ''}`}
                          onClick={() => setArea(n.namespace)}
                        >
                          {n.info?.label ?? n.namespace}
                          {n.keys.some((k) => k.draftVersion !== null) && <span className="cp__subnav-dot" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="cp__viewer">
            Signed in as
            <br />
            <strong>{props.viewer || 'Unknown'}</strong>
          </div>
        </nav>
      )}
      {!building && (
        <button type="button" className="cp__close" aria-label="Close" onClick={close}>
          <X size="1.25rem" />
        </button>
      )}
      {section === 'doctor' && <Doctor request={request} />}
      {section === 'logs' && <Logs request={request} />}
      {section === 'money' && (
        <Money
          request={request}
          canAdjust={props.actions.includes('moneyAdjust')}
          canUndo={props.actions.includes('moneyUndo')}
        />
      )}
      {section === 'players' && <Players request={request} canManage={props.sections.includes('roles')} />}
      {section === 'roles' && (
        <Roles
          request={request}
          onEditRoles={
            props.sections.includes('config') &&
            namespaces?.some((n) => n.namespace === KERNEL_CONFIG_NAMESPACES.roles)
              ? () => {
                  setSection('config');
                  setArea(KERNEL_CONFIG_NAMESPACES.roles);
                }
              : null
          }
        />
      )}
      {section === 'config' && (
        <Config
          request={request}
          namespaces={namespaces}
          loadError={loadError}
          reload={reload}
          area={area}
          onArea={setArea}
          onMessage={onMessage}
          onBuilding={setBuilding}
        />
      )}
    </div>
  );
}
