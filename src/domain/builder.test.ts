import type { SimpleZoneShape } from '@openv/contracts';
import { shapeContains } from '@openv/shared';
import { describe, expect, it } from 'vitest';
import {
  aimDirection,
  cameraMove,
  fly,
  convert,
  nudge,
  outline,
  place,
  pointNudge,
  pointOutline,
  pointPlace,
  pointScroll,
  readPoint,
  readShape,
  scroll,
  undo,
  withHeight,
} from './builder.ts';

const box: SimpleZoneShape = {
  type: 'box',
  center: { x: 100, y: 200, z: 30 },
  length: 20,
  width: 10,
  heading: 30,
};
const none = { fine: false, alt: false, shift: false };

describe('readShape', () => {
  it('accepts a polygon still being drawn and refuses junk', () => {
    expect(readShape({ shape: { type: 'poly', points: [{ x: 1, y: 2 }] } })?.type).toBe('poly');
    expect(readShape({ shape: { type: 'box', center: { x: 1 } } })).toBeNull();
    expect(readShape(null)).toBeNull();
  });
});

describe('outline', () => {
  it('draws a box the way the kernel tests it', () => {
    const ring = outline(box, 0).rings[0]!;
    const c = box.center;
    for (const p of ring.points) {
      const inner = { x: c.x + (p.x - c.x) * 0.99, y: c.y + (p.y - c.y) * 0.99, z: c.z };
      const outer = { x: c.x + (p.x - c.x) * 1.01, y: c.y + (p.y - c.y) * 1.01, z: c.z };
      expect(shapeContains(box, inner)).toBe(true);
      expect(shapeContains(box, outer)).toBe(false);
    }
    const arrow = outline(box, 0).arrows[0]!;
    expect(Math.hypot(arrow.to.x - c.x, arrow.to.y - c.y)).toBeCloseTo(10);
  });

  it('leaves a polygon open until it has three points, and stands unlimited walls around refZ', () => {
    const ring = outline(
      {
        type: 'poly',
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
        ],
      },
      50,
    ).rings[0]!;
    expect(ring.closed).toBe(false);
    expect([ring.minZ, ring.maxZ]).toEqual([48, 56]);
  });

  it('splits a combo into its parts', () => {
    const o = outline(
      { type: 'combo', parts: [box, { type: 'sphere', center: { x: 0, y: 0, z: 0 }, radius: 3 }] },
      0,
    );
    expect([o.rings.length, o.spheres.length]).toEqual([1, 1]);
  });
});

describe('moving', () => {
  it('follows GTA headings (counter-clockwise from north)', () => {
    const north = cameraMove(0, 1, 0);
    const west = cameraMove(0, 1, 90);
    expect([north.x, north.y].map((n) => Math.round(n))).toEqual([0, 1]);
    expect([west.x, west.y].map((n) => Math.round(n))).toEqual([-1, 0]);
    expect(aimDirection(0, 0).y).toBeCloseTo(1);
    expect(aimDirection(90, 0).z).toBeCloseTo(1);
  });

  it('nudges a centre, or only the last polygon point', () => {
    expect((nudge(box, 0, 1, 0, false) as typeof box).center.y).toBeCloseTo(200.05);
    const poly = nudge(
      {
        type: 'poly',
        points: [
          { x: 0, y: 0 },
          { x: 5, y: 5 },
        ],
      },
      1,
      0,
      0,
      true,
    );
    expect(poly.type === 'poly' && poly.points).toEqual([
      { x: 0, y: 0 },
      { x: 5.01, y: 5 },
    ]);
  });
});

describe('scroll (Sandbox steps)', () => {
  it('turns, lengthens and widens a box', () => {
    const turned = scroll(box, -1, none, 'shape', 0) as typeof box;
    expect(turned.heading).toBe(25);
    expect((scroll({ ...box, heading: 0 }, -1, none, 'shape', 0) as typeof box).heading).toBe(355);
    expect((scroll(box, 1, { ...none, shift: true }, 'shape', 0) as typeof box).length).toBeCloseTo(20.2);
    expect((scroll(box, 1, { ...none, alt: true, fine: true }, 'shape', 0) as typeof box).width).toBeCloseTo(
      10.05,
    );
  });

  it('moves the height band, its bottom or its top', () => {
    const both = scroll(box, 1, none, 'height', 0) as typeof box;
    expect([both.minZ, both.maxZ]).toEqual([29.2, 33.2]);
    const bottom = scroll(box, 1, { ...none, alt: true }, 'height', 0) as typeof box;
    expect([bottom.minZ, bottom.maxZ]).toEqual([29.2, 33]);
    const top = scroll(box, -1, { ...none, shift: true }, 'height', 0) as typeof box;
    expect([top.minZ, top.maxZ]).toEqual([29, 32.8]);
  });

  it('keeps sizes above zero', () => {
    const tiny = { type: 'sphere', center: { x: 0, y: 0, z: 0 }, radius: 0.1 } as const;
    expect((scroll(tiny, -1, none, 'shape', 0) as typeof tiny).radius).toBe(0.1);
  });
});

describe('placing', () => {
  it('adds polygon points and widens a set height band', () => {
    let poly: SimpleZoneShape = withHeight({ type: 'poly', points: [] }, 10);
    poly = place(poly, { x: 1, y: 2, z: 15 });
    expect(poly.type === 'poly' && [poly.points.length, poly.minZ, poly.maxZ]).toEqual([1, 9, 15]);
    expect(undo(poly).type === 'poly' && (undo(poly) as { points: unknown[] }).points).toEqual([]);
  });

  it('moves other shapes to the aim point', () => {
    expect((place(box, { x: 1, y: 2, z: 3 }) as typeof box).center).toEqual({ x: 1, y: 2, z: 3 });
  });

  it('converts between shapes keeping the size', () => {
    const sphere = convert(box, 'sphere', { x: 0, y: 0, z: 0 });
    expect(sphere.type === 'sphere' && sphere.radius).toBe(10);
    expect(convert(null, 'poly', { x: 0, y: 0, z: 0 })).toEqual({ type: 'poly', points: [] });
  });
});

describe('fly (Sandbox freecam)', () => {
  const still = { lookX: 0, lookY: 0, right: 0, forward: 0, up: 0, fast: false, slow: false, frame: 1 / 60 };
  const origin = { x: 0, y: 0, z: 0 };

  it('moves one metre a frame at 60 fps along where it faces', () => {
    const north = fly(origin, origin, { ...still, forward: 1 });
    expect(north.pos.y).toBeCloseTo(1);
    const west = fly(origin, { x: 0, y: 0, z: 90 }, { ...still, forward: 1 });
    expect(west.pos.x).toBeCloseTo(-1);
    expect(fly(origin, origin, { ...still, up: 1, fast: true }).pos.z).toBeCloseTo(10);
    expect(fly(origin, origin, { ...still, right: 1, slow: true }).pos.x).toBeCloseTo(0.1);
  });

  it('looks with the mouse and never past straight up or down', () => {
    const looked = fly(origin, { x: 88, y: 0, z: 0 }, { ...still, lookY: -1, lookX: 1 });
    expect(looked.rot.x).toBe(90);
    expect(looked.rot.z).toBe(-5);
  });
});

describe('points', () => {
  const p = { x: 10, y: 20, z: 30, heading: 0 };

  it('reads the point fields of a spawn point record', () => {
    expect(readPoint({ label: 'LSIA', x: 1, y: 2, z: 3, heading: 90, enabled: true })).toEqual({
      x: 1,
      y: 2,
      z: 3,
      heading: 90,
    });
    expect(readPoint({ x: 1 })).toBeNull();
  });

  it('turns, raises, nudges and places', () => {
    expect(pointScroll(p, -1, none).heading).toBe(355);
    expect(pointScroll(p, 1, { ...none, alt: true }).z).toBeCloseTo(30.2);
    expect(pointNudge(p, 0, 1, 90, false).x).toBeCloseTo(9.95);
    expect(pointPlace(p, { x: 1, y: 2, z: 3 })).toEqual({ x: 1, y: 2, z: 3, heading: 0 });
  });

  it('points its arrow the way it faces', () => {
    const arrow = pointOutline({ ...p, heading: 90 }).arrows[1]!;
    expect(arrow.to.x).toBeCloseTo(8.5);
    expect(arrow.to.y).toBeCloseTo(20);
  });
});
