import type { ConfigFieldPicker } from '@openv/contracts';
import { Button, Select } from '@openv/ui-kit';
import { Plus, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import {
  blank,
  getAt,
  setAt,
  shownValue,
  storedFrom,
  titleOf,
  typedFrom,
  type Field,
  type Path,
} from '../../src/domain/schemaForm.ts';

/** Choices for fields that pick from a list (`fieldInfo({ picker })`), loaded by the Config screen. */
export type PickerLists = Partial<Record<ConfigFieldPicker, { value: string; label: string }[]>>;

interface EditorProps {
  field: Field;
  value: unknown;
  path: Path;
  /** What is live, to mark the fields this edit changes. */
  base: unknown;
  lists: PickerLists;
  onChange: (path: Path, next: unknown) => void;
}

const idOf = (path: Path) => `cp-field-${path.join('-') || 'root'}`;
const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isLeaf = (f: Field) => !['object', 'record', 'array'].includes(f.kind);
const UNIT_SUFFIX = { percent: '%', minutes: 'minutes', metres: 'm', degrees: '°' } as const;

/** Raw JSON for shapes the form can't draw; the text is kept until it parses. */
function JsonEditor({
  value,
  path,
  onChange,
  tall,
}: Pick<EditorProps, 'value' | 'path' | 'onChange'> & { tall?: boolean }) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2) ?? '');
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setText(JSON.stringify(value, null, 2) ?? '');
    setBad(false);
  }, [value]);
  return (
    <>
      <textarea
        id={idOf(path)}
        className={`ov-control cp-json${tall ? ' cp-json--tall' : ''}${bad ? ' ov-control--invalid' : ''}`}
        value={text}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          try {
            onChange(path, JSON.parse(text));
            setBad(false);
          } catch {
            setBad(true);
          }
        }}
      />
      {bad && <span className="ov-field__error">Not valid JSON yet; fix it to apply.</span>}
    </>
  );
}

/** A number typed in the field's unit (dollars, percent, minutes…) and stored as the schema wants it. */
function NumberInput({ field, value, path, onChange }: EditorProps & { field: { kind: 'number' } }) {
  const [text, setText] = useState(() => typedFrom(field, value));
  useEffect(() => {
    if (storedFrom(field, text) !== value) setText(typedFrom(field, value));
  }, [value]);
  const unit = field.info?.unit;
  const limits = [
    field.min !== undefined && `at least ${shownValue(field, field.min)}`,
    field.max !== undefined && `at most ${shownValue(field, field.max)}`,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <div className="cp-form__inline">
      {unit === 'money' && <span className="cp-form__unit">$</span>}
      <input
        id={idOf(path)}
        className="ov-control cp-form__number"
        inputMode={field.integer && !unit ? 'numeric' : 'decimal'}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(path, storedFrom(field, e.target.value));
        }}
      />
      {unit && unit !== 'money' && <span className="cp-form__unit">{UNIT_SUFFIX[unit]}</span>}
      {limits && <span className="cp-form__hint">{limits}</span>}
    </div>
  );
}

function Scalar(props: EditorProps) {
  const { field, value, path, lists, onChange } = props;
  const id = idOf(path);
  const picks = field.info?.picker ? lists[field.info.picker] : undefined;
  if (picks && (field.kind === 'number' || field.kind === 'string')) {
    const current = value === undefined || value === null ? '' : String(value);
    const known = picks.some((p) => p.value === current);
    return (
      <Select
        id={id}
        value={current}
        options={[
          ...(known ? [] : [{ value: current, label: current ? `Unknown (${current})` : 'Choose…' }]),
          ...picks,
        ]}
        onChange={(v) => onChange(path, field.kind === 'number' ? Number(v) : v)}
      />
    );
  }
  switch (field.kind) {
    case 'string':
      return field.options ? (
        <Select
          id={id}
          value={String(value ?? '')}
          options={field.options.map((o) => ({ value: o, label: field.info?.options?.[o] ?? o }))}
          onChange={(v) => onChange(path, v)}
        />
      ) : (
        <input
          id={id}
          className="ov-control"
          value={String(value ?? '')}
          maxLength={field.max}
          onChange={(e) => onChange(path, e.target.value)}
        />
      );
    case 'number':
      return <NumberInput {...props} field={field} />;
    case 'boolean':
      return (
        <div className="cp-toggle" role="radiogroup">
          {[true, false].map((b) => (
            <button
              key={String(b)}
              type="button"
              role="radio"
              aria-checked={value === b}
              className={`cp-toggle__option${value === b ? ' cp-toggle__option--on' : ''}`}
              onClick={() => onChange(path, b)}
            >
              {b ? 'On' : 'Off'}
            </button>
          ))}
        </div>
      );
    case 'literal':
      return <span className="cp-form__hint">{shownValue(field, field.value)} (can’t be changed)</span>;
    default:
      return field.info?.inWorld ? (
        <span className="cp-form__hint">Drawn in the world. Use “Edit in world” above to change it.</span>
      ) : (
        <JsonEditor value={value} path={path} onChange={onChange} />
      );
  }
}

function Row({
  label,
  help,
  children,
  onRemove,
  was,
}: {
  label: string;
  help?: string | undefined;
  children: ReactNode;
  onRemove?: (() => void) | undefined;
  /** Set when this leaf differs from live: the live value in words. */
  was?: string | undefined;
}) {
  return (
    <div className={`cp-form__row${was !== undefined ? ' cp-form__row--changed' : ''}`}>
      <div className="cp-form__label">
        <span>{label}</span>
        {was !== undefined && <span className="cp-form__was">was {was}</span>}
        {onRemove && (
          <button type="button" className="cp-form__icon" aria-label={`Remove ${label}`} onClick={onRemove}>
            <X size="0.875rem" />
          </button>
        )}
      </div>
      {help && <div className="cp-form__help">{help}</div>}
      {children}
    </div>
  );
}

function wasOf(field: Field, value: unknown, base: unknown, path: Path) {
  if (!isLeaf(field)) return undefined;
  const live = getAt(base, path);
  return JSON.stringify(live) === JSON.stringify(value) ? undefined : shownValue(field, live);
}

function Child(props: EditorProps & { label: string; onRemove?: (() => void) | undefined }) {
  const { label, onRemove, ...editor } = props;
  return (
    <Row
      label={label}
      help={editor.field.info?.description}
      onRemove={onRemove}
      was={wasOf(editor.field, editor.value, editor.base, editor.path)}
    >
      <FieldEditor {...editor} />
    </Row>
  );
}

/** An optional choice: "Anyone" (or what the field says empty means) plus its choices. */
function OptionalChoice({ field, value, path, onChange }: EditorProps & { field: { kind: 'string' } }) {
  const options = field.options ?? [];
  return (
    <Select
      id={idOf(path)}
      value={typeof value === 'string' ? value : ''}
      options={[
        { value: '', label: field.info?.empty ?? 'Any' },
        ...options.map((o) => ({ value: o, label: field.info?.options?.[o] ?? o })),
      ]}
      onChange={(v) => onChange(path, v === '' ? undefined : v)}
    />
  );
}

function RecordEntries(props: EditorProps & { field: { kind: 'record' } }) {
  const { field, value, path, onChange, lists } = props;
  const [name, setName] = useState('');
  const entries = isPlain(value) ? Object.entries(value) : [];
  const picks = field.info?.picker ? lists[field.info.picker] : undefined;
  const nameOf = (k: string) => picks?.find((p) => p.value === k)?.label ?? k;
  const free = picks?.filter((p) => !entries.some(([k]) => k === p.value));
  const taken = entries.some(([k]) => k === name.trim());
  const add = (k: string) => {
    onChange([...path, k], blank(field.value));
    setName('');
  };
  return (
    <div className="cp-form__group">
      {entries.length === 0 && <span className="cp-form__hint">None yet.</span>}
      {entries.map(([k, v]) => (
        <Child
          key={k}
          {...props}
          label={nameOf(k)}
          field={field.value}
          value={v}
          path={[...path, k]}
          onRemove={() => onChange([...path, k], undefined)}
        />
      ))}
      {free ? (
        free.length > 0 && (
          <div className="cp-form__optional">
            <span className="cp-form__hint">Add:</span>
            {free.map((p) => (
              <Button key={p.value} onClick={() => add(p.value)}>
                <Plus size="1rem" /> {p.label}
              </Button>
            ))}
          </div>
        )
      ) : (
        <div className="cp-form__inline">
          <input
            className="ov-control"
            placeholder="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button disabled={!name.trim() || taken} onClick={() => add(name.trim())}>
            <Plus size="1rem" /> Add
          </Button>
        </div>
      )}
    </div>
  );
}

export function FieldEditor(props: EditorProps) {
  const { field, value, path, base, onChange } = props;
  switch (field.kind) {
    case 'object': {
      const obj = isPlain(value) ? value : {};
      const optionalChoice = (f: (typeof field.fields)[number]) =>
        !f.required && f.field.kind === 'string' && !!f.field.options;
      const missing = field.fields.filter(
        (f) => !f.required && obj[f.name] === undefined && !optionalChoice(f),
      );
      return (
        <div className="cp-form__group">
          {field.fields
            .filter((f) => f.required || obj[f.name] !== undefined || optionalChoice(f))
            .map((f) =>
              optionalChoice(f) ? (
                <Row
                  key={f.name}
                  label={titleOf(f.field, f.name)}
                  help={f.field.info?.description}
                  was={wasOf(f.field, obj[f.name], base, [...path, f.name])}
                >
                  <OptionalChoice
                    {...props}
                    field={f.field as Field & { kind: 'string' }}
                    value={obj[f.name]}
                    path={[...path, f.name]}
                  />
                </Row>
              ) : (
                <Child
                  key={f.name}
                  {...props}
                  label={titleOf(f.field, f.name)}
                  field={f.field}
                  value={obj[f.name]}
                  path={[...path, f.name]}
                  onRemove={f.required ? undefined : () => onChange([...path, f.name], undefined)}
                />
              ),
            )}
          {missing.length > 0 && (
            <div className="cp-form__optional">
              <span className="cp-form__hint">Optional:</span>
              {missing.map((f) => (
                <Button key={f.name} onClick={() => onChange([...path, f.name], blank(f.field))}>
                  <Plus size="1rem" /> {titleOf(f.field, f.name)}
                </Button>
              ))}
            </div>
          )}
        </div>
      );
    }
    case 'record':
      return <RecordEntries {...props} field={field} />;
    case 'array': {
      const list = Array.isArray(value) ? value : [];
      const full = field.max !== undefined && list.length >= field.max;
      const atMin = field.min !== undefined && list.length <= field.min;
      return (
        <div className="cp-form__group">
          {list.length === 0 && <span className="cp-form__hint">None yet.</span>}
          {list.map((item, i) => (
            <Child
              // Entries have no identity of their own; the index is what the path addresses.
              key={i}
              {...props}
              label={`${i + 1}.`}
              field={field.item}
              value={item}
              path={[...path, i]}
              onRemove={atMin ? undefined : () => onChange([...path, i], undefined)}
            />
          ))}
          <div className="cp-form__optional">
            <Button disabled={full} onClick={() => onChange([...path, list.length], blank(field.item))}>
              <Plus size="1rem" /> Add another
            </Button>
          </div>
        </div>
      );
    }
    case 'nullable':
      return value === null || value === undefined ? (
        <div className="cp-form__inline">
          <span className="cp-form__hint">{field.info?.empty ?? 'Not set'}</span>
          <Button onClick={() => onChange(path, blank(field.inner))}>
            <Plus size="1rem" /> Choose one
          </Button>
        </div>
      ) : (
        <div className="cp-form__inline">
          <FieldEditor {...props} field={field.inner} />
          <Button onClick={() => onChange(path, null)}>{field.info?.empty ?? 'Clear'}</Button>
        </div>
      );
    default:
      return <Scalar {...props} />;
  }
}

/** The whole value: a generated form, or raw JSON on request. */
export function SchemaForm({
  field,
  value,
  base,
  raw,
  lists,
  onChange,
}: {
  field: Field;
  value: unknown;
  base: unknown;
  raw: boolean;
  lists: PickerLists;
  onChange: (next: unknown) => void;
}) {
  const change = (path: Path, next: unknown) => onChange(setAt(value, path, next));
  return raw || field.kind === 'json' ? (
    <JsonEditor value={value} path={[]} onChange={change} tall />
  ) : (
    <FieldEditor field={field} value={value} path={[]} base={base} lists={lists} onChange={change} />
  );
}
