import { ALL_PERMISSIONS, PERMISSION_AREAS } from '@openv/contracts';
import { describe, expect, it } from 'vitest';
import { nameOf, permissionAreas, searchAreas } from './permissions.ts';

describe('permission names', () => {
  it('every declared node has a plain name and a named area', () => {
    for (const p of ALL_PERMISSIONS) {
      expect(p.label.length, p.node).toBeGreaterThan(0);
      expect(PERMISSION_AREAS[p.node.split('.').slice(0, 2).join('.')], p.node).toBeDefined();
    }
  });

  it('names exact nodes, wildcards, everything and unknown nodes', () => {
    expect(nameOf('system.rbac.roles.publish', ALL_PERMISSIONS).label).toBe('Edit roles');
    expect(nameOf('players.characters.*', ALL_PERMISSIONS).label).toBe('Everything in Characters');
    expect(nameOf('*', ALL_PERMISSIONS)).toMatchObject({ label: 'Everything', tier: 'critical' });
    expect(nameOf('a.b.c.d', ALL_PERMISSIONS)).toMatchObject({ label: 'a.b.c.d', tier: null });
  });

  it('groups by area and searches every word', () => {
    const areas = permissionAreas(ALL_PERMISSIONS);
    expect(areas.flatMap((a) => a.items)).toHaveLength(ALL_PERMISSIONS.length);
    const found = searchAreas(areas, 'spawn edit');
    expect(found.flatMap((a) => a.items.map((p) => p.node))).toEqual(['players.characters.spawns.publish']);
    expect(searchAreas(areas, 'characters').map((a) => a.name)).toContain('Characters');
  });
});
