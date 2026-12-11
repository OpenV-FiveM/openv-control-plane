import {
  boxShapeSchema,
  comboShapeSchema,
  cylinderShapeSchema,
  sphereShapeSchema,
  vec2Schema,
  type SimpleZoneShape,
  type Vec2,
  type Vec3,
  type ZoneShape,
} from '@openv/contracts';
import { z } from 'zod/mini';

// The zone builder's pure half (docs/03 §B.4). Keys and steps follow Sandbox's zone creation
// (`sandbox-polyzone/creation/*`, as Framework-V's `fv-core/src/client/zones/managers/creation.ts` re-implemented it);
// aiming at the world to place points is OpenV's addition. The server re-validates whatever this produces.

export const BUILDER_SHAPES = ['box', 'sphere', 'cylinder', 'poly'] as const;
export type BuilderShapeType = (typeof BUILDER_SHAPES)[number];
export type Mode = 'shape' | 'height';
export interface Mods {
  fine: boolean;
  alt: boolean;
  shift: boolean;
}

// While it is being drawn a polygon may have fewer than three points; publishing still needs three.
const draftPoly = z.object({
  type: z.literal('poly'),
  points: z.array(vec2Schema).check(z.maxLength(256)),
  minZ: z.optional(z.number()),
  maxZ: z.optional(z.number()),
});
const draftShape = z.discriminatedUnion('type', [
  boxShapeSchema,
  sphereShapeSchema,
  cylinderShapeSchema,
  draftPoly,
  comboShapeSchema,
]);

/** The shape inside a zone record, or null when it can't be drawn. */
export function readShape(zone: unknown): ZoneShape | null {
  const shape = (zone as { shape?: unknown } | null)?.shape;
  const parsed = draftShape.safeParse(shape);
  return parsed.success ? (parsed.data as ZoneShape) : null;
}

const STEP = {
  move: { normal: 0.05, fine: 0.01 },
  size: { normal: 0.2, fine: 0.05 },
  turn: { normal: 5, fine: 1 },
  radius: { normal: 0.05, fine: 0.01 },
} as const;
const MIN_SIZE = 0.1;

const step = (kind: keyof typeof STEP, fine: boolean) => STEP[kind][fine ? 'fine' : 'normal'];
const wrap = (degrees: number) => ((degrees % 360) + 360) % 360;
const round = (n: number) => Math.round(n * 1000) / 1000;

/** Rotates a camera-relative move (x = right, y = forward) by the camera heading into world metres. */
export function cameraMove(right: number, forward: number, heading: number): Vec2 {
  const h = (heading * Math.PI) / 180;
  return {
    x: right * Math.cos(h) - forward * Math.sin(h),
    y: right * Math.sin(h) + forward * Math.cos(h),
  };
}

/** Arrow keys: the centre, or a polygon's last point, moves relative to the camera. */
export function nudge(
  shape: SimpleZoneShape,
  right: number,
  forward: number,
  heading: number,
  fine: boolean,
): SimpleZoneShape {
  const d = step('move', fine);
  const m = cameraMove(right * d, forward * d, heading);
  if (shape.type === 'poly') {
    const last = shape.points[shape.points.length - 1];
    if (!last) return shape;
    const points = [...shape.points.slice(0, -1), { x: round(last.x + m.x), y: round(last.y + m.y) }];
    return { ...shape, points };
  }
  const x = round(shape.center.x + m.x);
  const y = round(shape.center.y + m.y);
  return shape.type === 'cylinder'
    ? { ...shape, center: { x, y } }
    : { ...shape, center: { ...shape.center, x, y } };
}

/** The height band Sandbox starts a box with (1 m below to 3 m above its centre). */
export function withHeight(shape: SimpleZoneShape, groundZ: number): SimpleZoneShape {
  if (shape.type === 'box' && (shape.minZ === undefined || shape.maxZ === undefined))
    return {
      ...shape,
      minZ: shape.minZ ?? round(shape.center.z - 1),
      maxZ: shape.maxZ ?? round(shape.center.z + 3),
    };
  if (shape.type === 'poly' && (shape.minZ === undefined || shape.maxZ === undefined))
    return { ...shape, minZ: shape.minZ ?? round(groundZ - 1), maxZ: shape.maxZ ?? round(groundZ + 3) };
  return shape;
}

const band = (minZ: number, maxZ: number, delta: number, mods: Mods) =>
  mods.alt
    ? { minZ: round(minZ + delta), maxZ }
    : mods.shift
      ? { minZ, maxZ: round(maxZ + delta) }
      : { minZ: round(minZ + delta), maxZ: round(maxZ + delta) };

/** One scroll notch (`dir` +1 up, -1 down) with Sandbox's modifiers. */
export function scroll(
  shape: SimpleZoneShape,
  dir: 1 | -1,
  mods: Mods,
  mode: Mode,
  groundZ: number,
): SimpleZoneShape {
  if (mode === 'height' && shape.type !== 'sphere') {
    const s = withHeight(shape, groundZ);
    if (s.type === 'sphere' || s.minZ === undefined || s.maxZ === undefined) return s;
    return { ...s, ...band(s.minZ, s.maxZ, step('size', mods.fine) * dir, mods) };
  }
  switch (shape.type) {
    case 'box': {
      const d = step('size', mods.fine) * dir;
      if (mods.alt) return { ...shape, width: round(Math.max(MIN_SIZE, shape.width + d)) };
      if (mods.shift) return { ...shape, length: round(Math.max(MIN_SIZE, shape.length + d)) };
      return { ...shape, heading: wrap(shape.heading + step('turn', mods.fine) * dir) };
    }
    case 'sphere': {
      const d = step('radius', mods.fine) * dir;
      if (mods.alt) return { ...shape, center: { ...shape.center, z: round(shape.center.z + d) } };
      return { ...shape, radius: round(Math.max(MIN_SIZE, shape.radius + d)) };
    }
    case 'cylinder':
      return { ...shape, radius: round(Math.max(MIN_SIZE, shape.radius + step('radius', mods.fine) * dir)) };
    case 'poly':
      return shape;
  }
}

/** The place key: a polygon gains a point where the player aims; other shapes move their centre there. */
export function place(shape: SimpleZoneShape, at: Vec3): SimpleZoneShape {
  const x = round(at.x);
  const y = round(at.y);
  switch (shape.type) {
    case 'poly': {
      if (shape.points.length >= 256) return shape;
      const next = { ...shape, points: [...shape.points, { x, y }] };
      if (shape.minZ !== undefined && at.z < shape.minZ) next.minZ = round(at.z);
      if (shape.maxZ !== undefined && at.z > shape.maxZ) next.maxZ = round(at.z);
      return next;
    }
    case 'cylinder':
      return { ...shape, center: { x, y } };
    default:
      return { ...shape, center: { x, y, z: round(at.z) } };
  }
}

export function undo(shape: SimpleZoneShape): SimpleZoneShape {
  return shape.type === 'poly' ? { ...shape, points: shape.points.slice(0, -1) } : shape;
}

/** A fresh shape of another type around a point (the player's feet), keeping what carries over. */
export function convert(shape: ZoneShape | null, type: BuilderShapeType, at: Vec3): SimpleZoneShape {
  const c = { x: round(at.x), y: round(at.y), z: round(at.z) };
  const size =
    shape?.type === 'box'
      ? Math.max(shape.length, shape.width) / 2
      : shape?.type === 'sphere' || shape?.type === 'cylinder'
        ? shape.radius
        : 5;
  switch (type) {
    case 'box':
      return { type, center: c, length: size * 2, width: size * 2, heading: 0, minZ: c.z - 1, maxZ: c.z + 3 };
    case 'sphere':
      return { type, center: c, radius: size };
    case 'cylinder':
      return { type, center: { x: c.x, y: c.y }, radius: size, minZ: c.z - 1, maxZ: c.z + 3 };
    case 'poly':
      return { type, points: [] };
  }
}

export interface Ring {
  points: Vec2[];
  minZ: number;
  maxZ: number;
  /** False for an open polygon still being drawn (fewer than three points). */
  closed: boolean;
}
export interface Outline {
  rings: Ring[];
  spheres: { center: Vec3; radius: number }[];
  /** A box's heading arrow, from its centre to the front edge. */
  arrows: { from: Vec3; to: Vec3 }[];
}

const CIRCLE_SEGMENTS = 32;

/** What to draw for a shape. Without a height limit the walls stand around `refZ`, which is only a hint. */
export function outline(shape: ZoneShape, refZ: number): Outline {
  const out: Outline = { rings: [], spheres: [], arrows: [] };
  const parts: SimpleZoneShape[] = shape.type === 'combo' ? shape.parts : [shape];
  for (const part of parts) {
    switch (part.type) {
      case 'sphere':
        out.spheres.push({ center: part.center, radius: part.radius });
        break;
      case 'cylinder': {
        const points = Array.from({ length: CIRCLE_SEGMENTS }, (_, i) => {
          const a = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
          return {
            x: part.center.x + Math.cos(a) * part.radius,
            y: part.center.y + Math.sin(a) * part.radius,
          };
        });
        out.rings.push({ points, minZ: part.minZ, maxZ: part.maxZ, closed: true });
        break;
      }
      case 'box': {
        const h = (part.heading * Math.PI) / 180;
        const f = { x: -Math.sin(h) * (part.length / 2), y: Math.cos(h) * (part.length / 2) };
        const r = { x: Math.cos(h) * (part.width / 2), y: Math.sin(h) * (part.width / 2) };
        const c = part.center;
        const points = [
          { x: c.x + f.x + r.x, y: c.y + f.y + r.y },
          { x: c.x + f.x - r.x, y: c.y + f.y - r.y },
          { x: c.x - f.x - r.x, y: c.y - f.y - r.y },
          { x: c.x - f.x + r.x, y: c.y - f.y + r.y },
        ];
        const minZ = part.minZ ?? c.z - 2;
        const maxZ = part.maxZ ?? c.z + 6;
        out.rings.push({ points, minZ, maxZ, closed: true });
        const mid = (minZ + maxZ) / 2;
        out.arrows.push({ from: { x: c.x, y: c.y, z: mid }, to: { x: c.x + f.x, y: c.y + f.y, z: mid } });
        break;
      }
      case 'poly':
        out.rings.push({
          points: part.points,
          minZ: part.minZ ?? refZ - 2,
          maxZ: part.maxZ ?? refZ + 6,
          closed: part.points.length >= 3,
        });
        break;
    }
  }
  return out;
}

/** Camera rotation (degrees, GTA order 2) to a unit direction. */
export function aimDirection(pitch: number, heading: number): Vec3 {
  const p = (pitch * Math.PI) / 180;
  const h = (heading * Math.PI) / 180;
  const flat = Math.abs(Math.cos(p));
  return { x: -Math.sin(h) * flat, y: Math.cos(h) * flat, z: Math.sin(p) };
}

/** Sandbox's freecam feel (`noclip/freecam.lua`, as Framework-V's `fv-admin/src/client/admin/noclip.ts` reads it). */
export const FLY = { fov: 45, look: 5, speed: 1, fast: 10, slow: 0.1, easeMs: 1000 } as const;

export interface FlyInput {
  /** Mouse, as control normals (-1…1). */
  lookX: number;
  lookY: number;
  /** WASD: right and forward (-1…1); Q/Z: up and down. */
  right: number;
  forward: number;
  up: number;
  fast: boolean;
  slow: boolean;
  /** Seconds since the last frame. */
  frame: number;
}

/** One frame of the fly camera: look first, then move along where it now faces. */
export function fly(pos: Vec3, rot: Vec3, input: FlyInput): { pos: Vec3; rot: Vec3 } {
  const nextRot = {
    x: Math.max(-90, Math.min(90, rot.x - input.lookY * FLY.look)),
    y: 0,
    z: (rot.z - input.lookX * FLY.look) % 360,
  };
  const speed = FLY.speed * (input.fast ? FLY.fast : input.slow ? FLY.slow : 1) * input.frame * 60;
  const forward = aimDirection(nextRot.x, nextRot.z);
  const right = cameraMove(1, 0, nextRot.z);
  return {
    rot: nextRot,
    pos: {
      x: pos.x + (forward.x * input.forward + right.x * input.right) * speed,
      y: pos.y + (forward.y * input.forward + right.y * input.right) * speed,
      z: pos.z + (forward.z * input.forward + input.up) * speed,
    },
  };
}

/** What a namespace's entries are drawn as: a zone shape, or a single point with a heading (a spawn point). */
export type BuilderKind = 'zone' | 'point';

export interface Point {
  x: number;
  y: number;
  z: number;
  heading: number;
}

const pointSchema = z.object({ x: z.number(), y: z.number(), z: z.number(), heading: z.number() });

/** The point fields of a record (`x`, `y`, `z`, `heading` at its top level), or null. */
export function readPoint(record: unknown): Point | null {
  const parsed = pointSchema.safeParse(record);
  return parsed.success
    ? { x: parsed.data.x, y: parsed.data.y, z: parsed.data.z, heading: parsed.data.heading }
    : null;
}

/** Scroll turns the heading; Alt + Scroll raises or lowers it (the box steps). */
export function pointScroll(p: Point, dir: 1 | -1, mods: Mods): Point {
  if (mods.alt) return { ...p, z: round(p.z + step('size', mods.fine) * dir) };
  return { ...p, heading: wrap(p.heading + step('turn', mods.fine) * dir) };
}

export function pointNudge(p: Point, right: number, forward: number, heading: number, fine: boolean): Point {
  const d = step('move', fine);
  const m = cameraMove(right * d, forward * d, heading);
  return { ...p, x: round(p.x + m.x), y: round(p.y + m.y) };
}

export function pointPlace(p: Point, at: Vec3): Point {
  return { ...p, x: round(at.x), y: round(at.y), z: round(at.z) };
}

/** A small ball on the spot, a post above it and an arrow the way it faces. */
export function pointOutline(p: Point): Outline {
  const f = cameraMove(0, 1.5, p.heading);
  const at = { x: p.x, y: p.y, z: p.z };
  return {
    rings: [],
    spheres: [{ center: at, radius: 0.25 }],
    arrows: [
      { from: at, to: { x: p.x, y: p.y, z: p.z + 2 } },
      { from: at, to: { x: p.x + f.x, y: p.y + f.y, z: p.z } },
    ],
  };
}
