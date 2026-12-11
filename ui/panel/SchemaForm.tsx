import { Button, Select } from '@openv/ui-kit';
import { Plus, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import {
  blank,
  getAt,
  labelOf,
  numberFrom,
  setAt,
  type Field,
  type Path,
} from '../../src/domain/schemaForm.ts';

interface EditorProps {
  field: Field;
  value: unknown;
  path: Path;
  /** What is live, to mark the fields this edit changes. */
  base: unknown;
  onChange: (path: Path, next: unknown) => void;
}

const idOf = (path: Path) => `cp-field-${path.join('-') || 'root'}`;
const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isLeaf = (f: Field) => !['object', 'record', 'array'].includes(f.kind);
const shown = (v: unknown) => (v === undefined ? 'not set' : v === null ? 'none' : JSON.stringify(v));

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

function Scalar({ field, value, path, onChange }: EditorProps) {
  const id = idOf(path);
  switch (field.kind) {
    case 'string':
      return field.options ? (
        <Select
          id={id}
          value={String(value ?? '')}
          options={field.options.map((o) => ({ value: o, label: o }))}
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
    case 'number': {
      const hint = [
        field.min !== undefined && `min ${field.min}`,
        field.max !== undefined && `max ${field.max}`,
      ]
        .filter(Boolean)
        .join(' · ');
      return (
        <div className="cp-form__inline">
          <input
            id={id}
            className="ov-control cp-form__number"
            inputMode={field.integer ? 'numeric' : 'decimal'}
            value={String(value ?? '')}
            onChange={(e) => onChange(path, numberFrom(e.target.value))}
          />
          {hint && <span className="cp-form__hint">{hint}</span>}
        </div>
      );
    }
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
      return <span className="cp-form__hint">{JSON.stringify(field.value)} (fixed)</span>;
    default:
      return <JsonEditor value={value} path={path} onChange={onChange} />;
  }
}

function Row({
  label,
  children,
  onRemove,
  was,
}: {
  label: string;
  children: ReactNode;
  onRemove?: (() => void) | undefined;
  /** Set when this leaf differs from live: the live value. */
  was?: { value: unknown } | undefined;
}) {
  return (
    <div className={`cp-form__row${was ? ' cp-form__row--changed' : ''}`}>
      <div className="cp-form__label">
        <span>{label}</span>
        {was && <span className="cp-form__was">was {shown(was.value)}</span>}
        {onRemove && (
          <button type="button" className="cp-form__icon" aria-label={`Remove ${label}`} onClick={onRemove}>
            <X size="0.875rem" />
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

function wasOf(field: Field, value: unknown, base: unknown, path: Path) {
  if (!isLeaf(field)) return undefined;
  const live = getAt(base, path);
  return JSON.stringify(live) === JSON.stringify(value) ? undefined : { value: live };
}

function Child(props: EditorProps & { label: string; onRemove?: (() => void) | undefined }) {
  const { label, onRemove, ...editor } = props;
  return (
    <Row label={label} onRemove={onRemove} was={wasOf(editor.field, editor.value, editor.base, editor.path)}>
      <FieldEditor {...editor} />
    </Row>
  );
}

function RecordEntries({ field, value, path, base, onChange }: EditorProps & { field: { kind: 'record' } }) {
  const [name, setName] = useState('');
  const entries = isPlain(value) ? Object.entries(value) : [];
  const taken = entries.some(([k]) => k === name.trim());
  return (
    <div className="cp-form__group">
      {entries.length === 0 && <span className="cp-form__hint">No entries.</span>}
      {entries.map(([k, v]) => (
        <Child
          key={k}
          label={k}
          field={field.value}
          value={v}
          path={[...path, k]}
          base={base}
          onChange={onChange}
          onRemove={() => onChange([...path, k], undefined)}
        />
      ))}
      <div className="cp-form__inline">
        <input
          className="ov-control"
          placeholder="Entry name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button
          disabled={!name.trim() || taken}
          onClick={() => {
            onChange([...path, name.trim()], blank(field.value));
            setName('');
          }}
        >
          <Plus size="1rem" /> Add entry
        </Button>
      </div>
    </div>
  );
}

export function FieldEditor({ field, value, path, base, onChange }: EditorProps) {
  switch (field.kind) {
    case 'object': {
      const obj = isPlain(value) ? value : {};
      const missing = field.fields.filter((f) => !f.required && obj[f.name] === undefined);
      return (
        <div className="cp-form__group">
          {field.fields
            .filter((f) => f.required || obj[f.name] !== undefined)
            .map((f) => (
              <Child
                key={f.name}
                label={labelOf(f.name)}
                field={f.field}
                value={obj[f.name]}
                path={[...path, f.name]}
                base={base}
                onChange={onChange}
                onRemove={f.required ? undefined : () => onChange([...path, f.name], undefined)}
              />
            ))}
          {missing.length > 0 && (
            <div className="cp-form__optional">
              <span className="cp-form__hint">Optional:</span>
              {missing.map((f) => (
                <Button key={f.name} onClick={() => onChange([...path, f.name], blank(f.field))}>
                  <Plus size="1rem" /> {labelOf(f.name)}
                </Button>
              ))}
            </div>
          )}
        </div>
      );
    }
    case 'record':
      return <RecordEntries field={field} value={value} path={path} base={base} onChange={onChange} />;
    case 'array': {
      const list = Array.isArray(value) ? value : [];
      const full = field.max !== undefined && list.length >= field.max;
      const atMin = field.min !== undefined && list.length <= field.min;
      return (
        <div className="cp-form__group">
          {list.length === 0 && <span className="cp-form__hint">Empty list.</span>}
          {list.map((item, i) => (
            <Child
              // Entries have no identity of their own; the index is what the path addresses.
              key={i}
              label={`${i + 1}.`}
              field={field.item}
              value={item}
              path={[...path, i]}
              base={base}
              onChange={onChange}
              onRemove={atMin ? undefined : () => onChange([...path, i], undefined)}
            />
          ))}
          <div className="cp-form__optional">
            <Button disabled={full} onClick={() => onChange([...path, list.length], blank(field.item))}>
              <Plus size="1rem" /> Add to list
            </Button>
          </div>
        </div>
      );
    }
    case 'nullable':
      return value === null || value === undefined ? (
        <div className="cp-form__inline">
          <span className="cp-form__hint">Not set</span>
          <Button onClick={() => onChange(path, blank(field.inner))}>
            <Plus size="1rem" /> Set a value
          </Button>
        </div>
      ) : (
        <div className="cp-form__inline">
          <FieldEditor field={field.inner} value={value} path={path} base={base} onChange={onChange} />
          <Button onClick={() => onChange(path, null)}>Clear</Button>
        </div>
      );
    default:
      return <Scalar field={field} value={value} path={path} base={base} onChange={onChange} />;
  }
}

/** The whole value: a generated form, or raw JSON on request. */
export function SchemaForm({
  field,
  value,
  base,
  raw,
  onChange,
}: {
  field: Field;
  value: unknown;
  base: unknown;
  raw: boolean;
  onChange: (next: unknown) => void;
}) {
  const change = (path: Path, next: unknown) => onChange(setAt(value, path, next));
  return raw || field.kind === 'json' ? (
    <JsonEditor value={value} path={[]} onChange={change} tall />
  ) : (
    <FieldEditor field={field} value={value} path={[]} base={base} onChange={change} />
  );
}
