import type { ControlPlaneSection } from '@openv/contracts';
import { CONTROL_PLANE_SECTIONS } from '@openv/contracts';
import type { ModuleViewProps } from '@openv/ui-kit';
import { Activity, X } from 'lucide-react';
import { useState } from 'react';
import { Doctor } from './Doctor.tsx';
import './panel.css';

export interface PanelProps {
  sections: ControlPlaneSection[];
  viewer: string;
}

const ICONS = { doctor: Activity } as const;

/** The Control Plane shell (docs/03 §B.5): only the sections the server said this player may see. */
export function ControlPlane({ props, request, close }: ModuleViewProps<PanelProps>) {
  const [section, setSection] = useState<ControlPlaneSection>(props.sections[0]!);
  return (
    <div className="cp ov-interactive">
      <nav className="cp__nav">
        <div className="cp__brand ov-display">Staff</div>
        {props.sections.map((id) => {
          const Icon = ICONS[id];
          return (
            <button
              key={id}
              type="button"
              className={`cp__nav-item ov-display${id === section ? ' cp__nav-item--active' : ''}`}
              onClick={() => setSection(id)}
            >
              <Icon size="1.25rem" strokeWidth={1.75} />
              {CONTROL_PLANE_SECTIONS[id].label}
            </button>
          );
        })}
        <div className="cp__viewer">
          Signed in as
          <br />
          <strong>{props.viewer || 'Unknown'}</strong>
        </div>
      </nav>
      <button type="button" className="cp__close" aria-label="Close" onClick={close}>
        <X size="1.25rem" />
      </button>
      {section === 'doctor' && <Doctor request={request} />}
    </div>
  );
}
