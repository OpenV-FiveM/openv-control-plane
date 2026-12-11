import { CONTROL_PLANE_RPCS } from '@openv/contracts';
import { describe, expect, it } from 'vitest';

describe('Control Plane call inputs', () => {
  it('accepts a server id or account:<id> as a lookup target, nothing else', () => {
    const ok = (target: string) => CONTROL_PLANE_RPCS.access.input.safeParse({ target }).success;
    expect(ok('3')).toBe(true);
    expect(ok('account:12')).toBe(true);
    expect(ok('d')).toBe(false);
    expect(ok('account:')).toBe(false);
    expect(ok('3; DROP')).toBe(false);
  });

  it('pages activity by id and filters by stream', () => {
    const parse = (v: unknown) => CONTROL_PLANE_RPCS.activity.input.safeParse(v).success;
    expect(parse({ accountId: 3, before: null, stream: null })).toBe(true);
    expect(parse({ accountId: 3, before: 120, stream: 'security_telemetry' })).toBe(true);
    expect(parse({ accountId: 3, before: null, stream: 'everything' })).toBe(false);
  });

  it('takes a change set of 2 to 20 drafts with a reason', () => {
    const parse = (n: number, reason = 'move the garage') =>
      CONTROL_PLANE_RPCS.configPublishSet.input.safeParse({
        records: Array.from({ length: n }, (_, i) => ({ namespace: 'spatial.zones', key: `zone_${i}` })),
        reason,
      }).success;
    expect(parse(1)).toBe(false);
    expect(parse(2)).toBe(true);
    expect(parse(20)).toBe(true);
    expect(parse(21)).toBe(false);
    expect(parse(2, '   ')).toBe(false);
  });
});
