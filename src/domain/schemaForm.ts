// Forms are generated from each namespace's JSON Schema (docs/03 §B.2), not hand-built. This reads the subset that
// zod/mini's toJSONSchema writes; anything else is edited as raw JSON.

export type Field =
  | { kind: 'object'; fields: { name: string; required: boolean; field: Field }[] }
  | { kind: 'record'; value: Field }
  | { kind: 'array'; item: Field; min?: number; max?: number }
  | { kind: 'string'; options?: string[]; min?: number; max?: number; pattern?: string }
  | { kind: 'number'; integer: boolean; min?: number; max?: number }
  | { kind: 'boolean' }
  | { kind: 'nullable'; inner: Field }
  | { kind: 'literal'; value: string | number | boolean | null }
  | { kind: 'json' };

type Node = Record<string, unknown>;
const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
// zod writes ±MAX_SAFE_INTEGER bounds for every int; they are not real limits.
const bound = (v: unknown): number | undefined => {
  const n = num(v);
  return n === undefined || Math.abs(n) >= Number.MAX_SAFE_INTEGER ? undefined : n;
};

function withBounds<T extends object>(base: T, min: number | undefined, max: number | undefined): T {
  return { ...base, ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) };
}

function isNullNode(v: unknown): boolean {
  return isNode(v) && v['type'] === 'null';
}

export function describe(schema: unknown): Field {
  if (!isNode(schema)) return { kind: 'json' };
  if ('const' in schema) {
    const c = schema['const'];
    return c === null || ['string', 'number', 'boolean'].includes(typeof c)
      ? { kind: 'literal', value: c as string | number | boolean | null }
      : { kind: 'json' };
  }
  const union = schema['anyOf'] ?? schema['oneOf'];
  if (Array.isArray(union)) {
    const rest = union.filter((u) => !isNullNode(u));
    if (rest.length === 1 && rest.length < union.length)
      return { kind: 'nullable', inner: describe(rest[0]) };
    return { kind: 'json' };
  }
  if (Array.isArray(schema['enum'])) {
    const values = schema['enum'];
    return values.every((v) => typeof v === 'string')
      ? { kind: 'string', options: values as string[] }
      : { kind: 'json' };
  }
  const type = schema['type'];
  if (Array.isArray(type)) {
    const rest = type.filter((t) => t !== 'null');
    if (rest.length === 1 && rest.length < type.length)
      return { kind: 'nullable', inner: describe({ ...schema, type: rest[0] }) };
    return { kind: 'json' };
  }
  switch (type) {
    case 'object': {
      const props = schema['properties'];
      if (isNode(props)) {
        const required = new Set(Array.isArray(schema['required']) ? schema['required'] : []);
        return {
          kind: 'object',
          fields: Object.entries(props).map(([name, s]) => ({
            name,
            required: required.has(name),
            field: describe(s),
          })),
        };
      }
      const extra = schema['additionalProperties'];
      return isNode(extra) ? { kind: 'record', value: describe(extra) } : { kind: 'json' };
    }
    case 'array':
      return withBounds(
        { kind: 'array' as const, item: describe(schema['items']) },
        bound(schema['minItems']),
        bound(schema['maxItems']),
      );
    case 'string': {
      const pattern = typeof schema['pattern'] === 'string' ? { pattern: schema['pattern'] } : {};
      return withBounds(
        { kind: 'string' as const, ...pattern },
        bound(schema['minLength']),
        bound(schema['maxLength']),
      );
    }
    case 'number':
    case 'integer':
      return withBounds(
        { kind: 'number' as const, integer: type === 'integer' },
        bound(schema['minimum']) ?? bound(schema['exclusiveMinimum']),
        bound(schema['maximum']) ?? bound(schema['exclusiveMaximum']),
      );
    case 'boolean':
      return { kind: 'boolean' };
    default:
      return { kind: 'json' };
  }
}

/** A starting value for a new key or list entry: required fields only, inside the bounds. */
export function blank(field: Field): unknown {
  switch (field.kind) {
    case 'object':
      return Object.fromEntries(field.fields.filter((f) => f.required).map((f) => [f.name, blank(f.field)]));
    case 'record':
      return {};
    case 'array':
      return Array.from({ length: field.min ?? 0 }, () => blank(field.item));
    case 'string':
      return field.options?.[0] ?? '';
    case 'number':
      return Math.min(Math.max(0, field.min ?? 0), field.max ?? Number.POSITIVE_INFINITY);
    case 'boolean':
      return false;
    case 'nullable':
    case 'json':
      return null;
    case 'literal':
      return field.value;
  }
}

export type Path = readonly (string | number)[];

/** `value` with `next` at `path`; `undefined` removes an object field or a list entry. */
export function setAt(value: unknown, path: Path, next: unknown): unknown {
  if (path.length === 0) return next;
  const [head, ...rest] = path as [string | number, ...(string | number)[]];
  if (Array.isArray(value) && typeof head === 'number') {
    const copy = [...value];
    const inner = setAt(copy[head], rest, next);
    if (inner === undefined && rest.length === 0) copy.splice(head, 1);
    else copy[head] = inner;
    return copy;
  }
  const obj: Node = isNode(value) ? { ...value } : {};
  const inner = setAt(obj[String(head)], rest, next);
  if (inner === undefined) delete obj[String(head)];
  else obj[String(head)] = inner;
  return obj;
}

/** Text typed into a number field: a number when it parses, otherwise the text (the server then says why). */
export function numberFrom(text: string): number | string {
  const trimmed = text.trim();
  if (trimmed === '') return text;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : text;
}

/** The value at `path`, or undefined. */
export function getAt(value: unknown, path: Path): unknown {
  let at = value;
  for (const step of path) {
    if (typeof at !== 'object' || at === null) return undefined;
    at = (at as Record<string | number, unknown>)[step];
  }
  return at;
}

/** A schema field name as a label: `maxPerDay` and `max_per_day` become "Max per day". */
export function labelOf(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : name;
}
