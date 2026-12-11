import type { ModuleViewProps } from '@openv/ui-kit';
import { Button, KeyHints } from '@openv/ui-kit';
import { useEffect, useRef, useState } from 'react';
import {
  BUILDER_SHAPES,
  readPoint,
  readShape,
  type BuilderKind,
  type BuilderShapeType,
  type Mode,
} from '../../src/domain/builder.ts';
import { getAt, numberFrom, setAt, type Path } from '../../src/domain/schemaForm.ts';

type Request = ModuleViewProps['request'];
type OnMessage = ModuleViewProps['onMessage'];
interface Keys {
  place: string | null;
  undo: string | null;
  form: string | null;
  fly: string | null;
  height: string | null;
}

const SHAPE_NAMES: Record<BuilderShapeType, string> = {
  box: 'Box',
  sphere: 'Sphere',
  cylinder: 'Cylinder',
  poly: 'Outline (any shape)',
};

interface FieldSpec {
  path: Path;
  label: string;
  optional?: boolean;
}
const CENTRE3: FieldSpec[] = [
  { path: ['center', 'x'], label: 'Centre east–west' },
  { path: ['center', 'y'], label: 'Centre north–south' },
  { path: ['center', 'z'], label: 'Centre height' },
];
const BAND: FieldSpec[] = [
  { path: ['minZ'], label: 'Bottom height', optional: true },
  { path: ['maxZ'], label: 'Top height', optional: true },
];
const FIELDS: Record<BuilderShapeType, FieldSpec[]> = {
  box: [
    ...CENTRE3,
    { path: ['length'], label: 'Length (along the heading)' },
    { path: ['width'], label: 'Width' },
    { path: ['heading'], label: 'Facing (degrees)' },
    ...BAND,
  ],
  sphere: [...CENTRE3, { path: ['radius'], label: 'Radius' }],
  cylinder: [
    { path: ['center', 'x'], label: 'Centre east–west' },
    { path: ['center', 'y'], label: 'Centre north–south' },
    { path: ['radius'], label: 'Radius' },
    { path: ['minZ'], label: 'Bottom height' },
    { path: ['maxZ'], label: 'Top height' },
  ],
  poly: BAND,
};

const cap = (key: string | null, fallback: string) => (key ?? fallback).toUpperCase();

const flyHints = (flying: boolean) =>
  flying
    ? [
        { cap: 'WASD + Mouse', label: 'Fly' },
        { cap: 'Q / Z', label: 'Up / down' },
        { cap: 'Shift / Alt', label: 'Fast / slow' },
      ]
    : [];

function pointHints(keys: Keys, flying: boolean) {
  return [
    ...flyHints(flying),
    { cap: cap(keys.place, 'E'), label: 'Move here' },
    { cap: 'Arrows', label: 'Nudge' },
    { cap: 'Scroll', label: 'Turn' },
    { cap: 'Alt + Scroll', label: 'Raise / lower' },
    { cap: 'Ctrl', label: 'Fine' },
    { cap: cap(keys.fly, 'G'), label: flying ? 'Stop flying' : 'Fly' },
    { cap: cap(keys.form, 'Tab'), label: 'Back to the form' },
  ];
}

function hints(type: BuilderShapeType | null, mode: Mode, keys: Keys, flying: boolean) {
  const list = [
    ...flyHints(flying),
    { cap: cap(keys.place, 'E'), label: type === 'poly' ? 'Add point' : 'Move here' },
  ];
  if (type === 'poly') list.push({ cap: cap(keys.undo, 'Backspace'), label: 'Remove point' });
  list.push({ cap: 'Arrows', label: type === 'poly' ? 'Nudge last point' : 'Nudge' });
  if (mode === 'height' && type !== 'sphere')
    list.push(
      { cap: 'Scroll', label: 'Raise / lower' },
      { cap: 'Alt + Scroll', label: 'Bottom' },
      { cap: 'Shift + Scroll', label: 'Top' },
    );
  else if (type === 'box')
    list.push(
      { cap: 'Scroll', label: 'Turn' },
      { cap: 'Shift + Scroll', label: 'Length' },
      { cap: 'Alt + Scroll', label: 'Width' },
    );
  else if (type === 'sphere')
    list.push({ cap: 'Scroll', label: 'Radius' }, { cap: 'Alt + Scroll', label: 'Raise / lower' });
  else if (type === 'cylinder') list.push({ cap: 'Scroll', label: 'Radius' });
  list.push(
    { cap: 'Ctrl', label: 'Fine' },
    ...(type === 'sphere'
      ? []
      : [{ cap: cap(keys.height, 'H'), label: mode === 'height' ? 'Shape mode' : 'Height mode' }]),
    { cap: cap(keys.fly, 'G'), label: flying ? 'Stop flying' : 'Fly' },
    { cap: cap(keys.form, 'Tab'), label: 'Back to the form' },
  );
  return list;
}

const POINT_FIELDS = [
  { key: 'x', label: 'X' },
  { key: 'y', label: 'Y' },
  { key: 'z', label: 'Z' },
  { key: 'heading', label: 'Facing (degrees)' },
] as const;

export interface BuilderProps {
  kind: BuilderKind;
  request: Request;
  onMessage: OnMessage;
  value: unknown;
  live: unknown;
  title: string;
  busy: boolean;
  dirty: boolean;
  /** The editor's last message (saved, or why not), shown instead of the hint. */
  notice: { tone: string; text: string } | null;
  onChange: (next: unknown) => void;
  onSave: () => void;
  onDone: () => void;
}

/** The in-world builders (docs/03 §B.4): a docked sheet over the game, editing the same unsaved draft. */
export function Builder({
  kind,
  request,
  onMessage,
  value,
  live,
  title,
  busy,
  dirty,
  notice,
  onChange,
  onSave,
  onDone,
}: BuilderProps) {
  const [world, setWorld] = useState(false);
  const [mode, setMode] = useState<Mode>('shape');
  const [keys, setKeys] = useState<Keys>({ place: null, undo: null, form: null, fly: null, height: null });
  const [flying, setFlying] = useState(false);
  const fromWorld = useRef<unknown>(undefined);
  const change = useRef(onChange);
  change.current = onChange;

  useEffect(() => {
    void request('builderStart', { kind, value, live });
    const off = onMessage((type, payload) => {
      if (type === 'builder:value') {
        fromWorld.current = payload;
        change.current(payload);
      } else if (type === 'builder:mode') {
        const m = payload as { world: boolean; mode: Mode; flying: boolean; keys: Keys };
        setWorld(m.world);
        setFlying(m.flying);
        setMode(m.mode);
        setKeys(m.keys);
      }
    });
    return () => {
      off();
      void request('builderStop');
    };
  }, []);

  useEffect(() => {
    if (value !== fromWorld.current) void request('builderUpdate', { value });
  }, [value]);

  const raw = getAt(value, ['shape']) as { type?: unknown } | undefined;
  const type = BUILDER_SHAPES.includes(raw?.type as BuilderShapeType)
    ? (raw!.type as BuilderShapeType)
    : null;
  const points = type === 'poly' ? ((getAt(value, ['shape', 'points']) as unknown[] | undefined) ?? []) : [];
  const isPoint = kind === 'point';
  const drawable = isPoint ? readPoint(value) !== null : readShape(value) !== null;
  const here = async () => {
    const point = await request<Record<string, number>>('builderHere');
    if (point) onChange({ ...(value as object), ...point });
  };

  const set = (path: Path, next: unknown) => onChange(setAt(value, ['shape', ...path], next));
  const pick = async (next: BuilderShapeType) => {
    const shape = await request('builderConvert', { type: next });
    if (shape) onChange(setAt(value, ['shape'], shape));
  };

  return (
    <>
      <aside className="cp-builder ov-interactive">
        <header className="cp-builder__head">
          <div className="cp__detail-meta">{isPoint ? 'Point builder' : 'Zone builder'}</div>
          <div className="cp__title ov-display">{String(getAt(value, ['label']) ?? '').trim() || title}</div>
        </header>
        <div className={`cp-config__status cp-config__status--${world ? 'ok' : (notice?.tone ?? 'info')}`}>
          <span>
            {world
              ? `Moving in the world. Press ${cap(keys.form, 'Tab')} to come back to this form.`
              : (notice?.text ??
                (isPoint
                  ? 'Type the numbers, use where you stand, or move in the world and place it with your keys.'
                  : 'Type the numbers here, or move in the world and draw the zone with your keys.'))}
          </span>
        </div>
        {isPoint ? (
          <div className="cp-builder__fields">
            <Button disabled={world} onClick={() => void here()}>
              Use my position
            </Button>
            {POINT_FIELDS.map((f) => {
              const current = getAt(value, [f.key]);
              return (
                <label key={f.key} className="cp-builder__field">
                  <span>{f.label}</span>
                  <input
                    className="ov-control cp-form__number"
                    inputMode="decimal"
                    disabled={world}
                    value={current === undefined ? '' : String(current)}
                    onChange={(e) => onChange(setAt(value, [f.key], numberFrom(e.target.value)))}
                  />
                </label>
              );
            })}
          </div>
        ) : raw?.type === 'combo' ? (
          <div className="cp__summary">
            This zone is made of several parts. Edit them in the full form; the builder shows them here.
          </div>
        ) : (
          <>
            <div className="cp-builder__shapes">
              {BUILDER_SHAPES.map((s) => (
                <Button
                  key={s}
                  variant={s === type ? 'selected' : 'default'}
                  disabled={world}
                  onClick={() => void pick(s)}
                >
                  {SHAPE_NAMES[s]}
                </Button>
              ))}
            </div>
            <div className="cp-builder__fields">
              {type === 'poly' && (
                <div className="cp-builder__points">
                  <span>
                    {points.length} {points.length === 1 ? 'point' : 'points'}
                    {points.length < 3 && ' (a polygon needs at least 3)'}
                  </span>
                  <Button disabled={world || points.length === 0} onClick={() => set(['points'], [])}>
                    Clear points
                  </Button>
                </div>
              )}
              {type &&
                FIELDS[type].map((f) => {
                  const current = getAt(value, ['shape', ...f.path]);
                  return (
                    <label key={f.path.join('.')} className="cp-builder__field">
                      <span>{f.label}</span>
                      <input
                        className="ov-control cp-form__number"
                        inputMode="decimal"
                        disabled={world}
                        placeholder={f.optional ? 'No limit' : ''}
                        value={current === undefined ? '' : String(current)}
                        onChange={(e) =>
                          set(
                            f.path,
                            f.optional && e.target.value.trim() === ''
                              ? undefined
                              : numberFrom(e.target.value),
                          )
                        }
                      />
                    </label>
                  );
                })}
              {!type && <div className="cp__summary">Pick a shape to start.</div>}
            </div>
          </>
        )}
        {!drawable && (isPoint || type) && (
          <div className="cp__error">Some numbers are not valid yet, so nothing is drawn.</div>
        )}
        <Button
          variant="primary"
          disabled={world || (!isPoint && !type)}
          onClick={() => void request('builderWorld')}
        >
          Move in the world
        </Button>
        <footer className="cp-builder__actions">
          <Button disabled={world || busy || !dirty} onClick={onSave}>
            Save draft
          </Button>
          <span className="cp-config__spacer" />
          <Button disabled={world} onClick={onDone}>
            Done
          </Button>
        </footer>
        <div className="cp-builder__legend">
          <span className="cp-builder__swatch cp-builder__swatch--draft" /> Your draft
          <span className="cp-builder__swatch cp-builder__swatch--live" /> What is live now
        </div>
      </aside>
      {world && (
        <div className="cp-builder__keys">
          <KeyHints keys={isPoint ? pointHints(keys, flying) : hints(type, mode, keys, flying)} />
        </div>
      )}
    </>
  );
}
