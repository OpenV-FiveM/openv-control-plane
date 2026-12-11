import { describe as suite, expect, it } from 'vitest';
import { z } from 'zod/mini';
import { queueRulesSchema, taxRulePayloadSchema, zoneDefinitionSchema } from '@openv/contracts';
import {
  blank,
  describe,
  fieldAt,
  getAt,
  labelOf,
  numberFrom,
  pathTitle,
  setAt,
  shownValue,
  storedFrom,
  typedFrom,
} from './schemaForm.ts';

const schemaOf = (s: z.ZodMiniType) => z.toJSONSchema(s, { unrepresentable: 'any' });

suite('describe', () => {
  it('reads what zod/mini writes', () => {
    const field = describe(
      schemaOf(
        z.object({
          rate: z.number().check(z.gte(0), z.lte(100)),
          count: z.int(),
          name: z.optional(z.string().check(z.maxLength(10))),
          kind: z.enum(['a', 'b']),
          on: z.boolean(),
          tags: z.array(z.string()),
          note: z.nullable(z.string()),
          by: z.record(z.string(), z.number()),
          fixed: z.literal('x'),
        }),
      ),
    );
    expect(field).toEqual({
      kind: 'object',
      fields: [
        { name: 'rate', required: true, field: { kind: 'number', integer: false, min: 0, max: 100 } },
        { name: 'count', required: true, field: { kind: 'number', integer: true } },
        { name: 'name', required: false, field: { kind: 'string', max: 10 } },
        { name: 'kind', required: true, field: { kind: 'string', options: ['a', 'b'] } },
        { name: 'on', required: true, field: { kind: 'boolean' } },
        { name: 'tags', required: true, field: { kind: 'array', item: { kind: 'string' } } },
        { name: 'note', required: true, field: { kind: 'nullable', inner: { kind: 'string' } } },
        { name: 'by', required: true, field: { kind: 'record', value: { kind: 'number', integer: false } } },
        { name: 'fixed', required: true, field: { kind: 'literal', value: 'x' } },
      ],
    });
  });

  it('falls back to JSON for unions and unknown shapes', () => {
    expect(describe(schemaOf(z.union([z.string(), z.number()])))).toEqual({ kind: 'json' });
    expect(describe(null)).toEqual({ kind: 'json' });
    expect(describe({ type: 'object' })).toEqual({ kind: 'json' });
  });
});

suite('blank', () => {
  it('fills required fields inside the bounds', () => {
    const field = describe(
      schemaOf(
        z.object({
          rate: z.number().check(z.gte(5)),
          below: z.number().check(z.lte(-2)),
          kind: z.enum(['a', 'b']),
          extra: z.optional(z.string()),
          pts: z.array(z.boolean()).check(z.minLength(2)),
        }),
      ),
    );
    expect(blank(field)).toEqual({ rate: 5, below: -2, kind: 'a', pts: [false, false] });
  });
});

suite('setAt', () => {
  it('sets nested values without touching the original', () => {
    const before = { a: { b: [1, 2, 3] } };
    expect(setAt(before, ['a', 'b', 1], 9)).toEqual({ a: { b: [1, 9, 3] } });
    expect(before).toEqual({ a: { b: [1, 2, 3] } });
  });
  it('removes with undefined', () => {
    expect(setAt({ a: 1, b: 2 }, ['b'], undefined)).toEqual({ a: 1 });
    expect(setAt({ l: [1, 2, 3] }, ['l', 0], undefined)).toEqual({ l: [2, 3] });
  });
  it('creates missing objects', () => {
    expect(setAt(null, ['a', 'b'], 1)).toEqual({ a: { b: 1 } });
  });
});

suite('numberFrom', () => {
  it('parses numbers and keeps text that is not one', () => {
    expect(numberFrom(' 12.5 ')).toBe(12.5);
    expect(numberFrom('12x')).toBe('12x');
    expect(numberFrom('')).toBe('');
  });
});

suite('getAt', () => {
  it('reads nested values and misses safely', () => {
    expect(getAt({ a: [{ b: 2 }] }, ['a', 0, 'b'])).toBe(2);
    expect(getAt({ a: 1 }, ['a', 'b'])).toBeUndefined();
    expect(getAt(null, ['a'])).toBeUndefined();
  });
});

suite('labelOf', () => {
  it('turns field names into words', () => {
    expect(labelOf('maxPerDay')).toBe('Max per day');
    expect(labelOf('max_per_day')).toBe('Max per day');
    expect(labelOf('rate')).toBe('Rate');
    expect(labelOf('vatID')).toBe('Vat id');
  });
});

suite('plain words', () => {
  const tax = describe(z.toJSONSchema(taxRulePayloadSchema, { unrepresentable: 'any' }));
  const rate = fieldAt(tax, ['rateBps'])!;
  const max = fieldAt(tax, ['maxTax'])!;
  const category = fieldAt(tax, ['category'])!;

  it('reads titles, choices and units from fieldInfo', () => {
    expect(rate.info?.title).toBe('Tax rate');
    expect(shownValue(category, 'payroll.wage')).toBe('Wages');
    expect(shownValue(fieldAt(tax, ['payerType']), undefined)).toBe('Anyone');
    expect(pathTitle(tax, 'rateBps')).toBe('Tax rate');
  });

  it('types percent and dollars, stores basis points and cents', () => {
    expect(shownValue(rate, 550)).toBe('5.5%');
    expect(typedFrom(rate, 550)).toBe('5.5');
    expect(storedFrom(rate, '5.5%')).toBe(550);
    expect(storedFrom(max, '$1,250.50')).toBe(125050);
    expect(shownValue(max, 125050)).toBe('$1,250.5');
    expect(typedFrom(max, 1200)).toBe('12');
    expect(storedFrom(max, 'lots')).toBe('lots');
  });

  it('names nullable and map fields', () => {
    const zone = describe(z.toJSONSchema(zoneDefinitionSchema, { unrepresentable: 'any' }));
    expect(fieldAt(zone, ['bucket'])?.info?.title).toBe('World instance');
    expect(shownValue(fieldAt(zone, ['bucket']), null)).toBe('Every instance');
    expect(fieldAt(zone, ['shape'])?.info?.inWorld).toBe(true);
    const queue = describe(z.toJSONSchema(queueRulesSchema, { unrepresentable: 'any' }));
    expect(pathTitle(queue, 'rolePriority.admin')).toBe('Priority by role › admin');
    expect(shownValue(fieldAt(queue, ['holdMinutes']), 3)).toBe('3 minutes');
  });
});
