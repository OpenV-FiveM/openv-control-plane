import { PERMISSION_AREAS, type PermissionDefinition, type RiskTier } from '@openv/contracts';

export interface PatternName {
  label: string;
  /** What it covers, in plain words. */
  detail: string;
  /** null for an exact node nobody declared. */
  tier: RiskTier | null;
}

export interface PermissionArea {
  /** `domain.category`, the prefix of every node in it. */
  prefix: string;
  name: string;
  items: PermissionDefinition[];
}

const areaPrefix = (node: string) => node.split('.').slice(0, 2).join('.');
export const areaName = (prefix: string) => PERMISSION_AREAS[prefix] ?? prefix;

/** Every declared permission grouped by area, areas and items in alphabetical order of their plain names. */
export function permissionAreas(declared: readonly PermissionDefinition[]): PermissionArea[] {
  const byPrefix = new Map<string, PermissionDefinition[]>();
  for (const p of declared) {
    const prefix = areaPrefix(p.node);
    byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), p]);
  }
  return [...byPrefix]
    .map(([prefix, items]) => ({
      prefix,
      name: areaName(prefix),
      items: [...items].sort((a, b) => a.label.localeCompare(b.label)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Areas with only the items whose name, description, node or area name contain every word searched. */
export function searchAreas(areas: readonly PermissionArea[], term: string): PermissionArea[] {
  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...areas];
  return areas
    .map((area) => ({
      ...area,
      items: area.items.filter((p) => {
        const text = `${p.label} ${p.description} ${p.node} ${area.name}`.toLowerCase();
        return words.every((w) => text.includes(w));
      }),
    }))
    .filter((area) => area.items.length > 0);
}

/** A node or wildcard in plain words, for every staff screen that shows one. */
export function nameOf(pattern: string, declared: readonly PermissionDefinition[]): PatternName {
  if (pattern === '*')
    return { label: 'Everything', detail: 'Every permission, including ones added later', tier: 'critical' };
  if (pattern.endsWith('.*')) {
    const prefix = pattern.slice(0, -2);
    const parts = prefix.split('.');
    const covered = declared.filter((p) => p.node.startsWith(`${prefix}.`)).length;
    const where = parts.length === 2 ? areaName(prefix) : prefix;
    return {
      label: `Everything in ${where}`,
      detail: `${covered} permission${covered === 1 ? '' : 's'} now, and any added there later`,
      tier: 'critical',
    };
  }
  const found = declared.find((p) => p.node === pattern);
  return found
    ? { label: found.label, detail: found.description, tier: found.riskTier }
    : { label: pattern, detail: 'Not a permission this server knows', tier: null };
}
