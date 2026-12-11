import { CONTROL_PLANE_KEYBINDS, type SimpleZoneShape, type Vec3, type ZoneShape } from '@openv/contracts';
import { Keybinds, Ui, type UiView } from '@openv/sdk-client';
import {
  BUILDER_SHAPES,
  FLY,
  aimDirection,
  convert,
  fly,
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
  type BuilderKind,
  type BuilderShapeType,
  type Mode,
  type Outline,
  type Point,
} from '../../../domain/builder.ts';

// The builders' client half (docs/03 §B.4): draws the draft and what is live (a zone, or a point with its heading),
// and while the staff member moves in the world, turns Sandbox's zone creation keys into draft edits for the page. Only ever a draft: the server
// re-validates it on save and publish. Flying moves a script camera only; the character stays where it stood.

interface Flight {
  cam: number;
  pos: Vec3;
  rot: Vec3;
}

interface Session {
  view: UiView;
  kind: BuilderKind;
  /** The whole record being edited: a zone's `shape`, or a point's `x y z heading`, is what the keys change. */
  value: Record<string, unknown>;
  live: unknown;
  mode: Mode;
  world: boolean;
  flight: Flight | null;
  tick: number;
  changed: boolean;
  pushedAt: number;
}

let session: Session | null = null;

const PUSH_EVERY_MS = 100;
const AIM_DISTANCE = 80;
const DRAFT: [number, number, number] = [80, 220, 120];
const HEIGHT: [number, number, number] = [235, 90, 80];
const LIVE: [number, number, number] = [255, 255, 255];

// GTA controls, as Sandbox's creation tools read them.
const CTRL = 36;
const ALT = 19;
const SHIFT = 21;
// Sandbox's freecam: mouse look, WASD, Q up and Z down; chat, pause and push-to-talk stay on.
const LOOK_X = 1;
const LOOK_Y = 2;
const MOVE_X = 30;
const MOVE_Y = 31;
const FLY_UP = 44;
const FLY_DOWN = 20;
const KEEP = [245, 199, 200, 249];
const SCROLL_DOWN = 81;
const SCROLL_UP = 99;
const ARROW_UP = 27;
const ARROW_DOWN = 173;
const ARROW_LEFT = 174;
const ARROW_RIGHT = 175;

function playerPosition(): Vec3 {
  const [x = 0, y = 0, z = 0] = GetEntityCoords(PlayerPedId(), true);
  return { x, y, z };
}

// Works whether the control is enabled or disabled (flying disables them all).
const held = (control: number) => IsControlPressed(0, control) || IsDisabledControlPressed(0, control);
const tapped = (control: number) =>
  IsControlJustPressed(0, control) || IsDisabledControlJustPressed(0, control);

function camera(): { pos: Vec3; rot: Vec3 } {
  const f = session?.flight;
  if (f) return { pos: f.pos, rot: f.rot };
  const [rx = 0, , rz = 0] = GetGameplayCamRot(2);
  const [x = 0, y = 0, z = 0] = GetGameplayCamCoord();
  return { pos: { x, y, z }, rot: { x: rx, y: 0, z: rz } };
}

function aim(): Vec3 | null {
  const { pos, rot } = camera();
  const [cx, cy, cz] = [pos.x, pos.y, pos.z];
  const d = aimDirection(rot.x, rot.z);
  const test = StartExpensiveSynchronousShapeTestLosProbe(
    cx,
    cy,
    cz,
    cx + d.x * AIM_DISTANCE,
    cy + d.y * AIM_DISTANCE,
    cz + d.z * AIM_DISTANCE,
    -1,
    PlayerPedId(),
    4,
  );
  const [, hit, end] = GetShapeTestResult(test) as unknown as [number, boolean | number, number[]];
  if (!(hit === true || hit === 1)) return null;
  const [x = 0, y = 0, z = 0] = end;
  return { x, y, z };
}

function sphere(center: Vec3, radius: number, rgb: readonly number[], alpha: number): void {
  const [r = 0, g = 0, b = 0] = rgb;
  DrawMarker(
    28,
    center.x,
    center.y,
    center.z,
    0,
    0,
    0,
    0,
    0,
    0,
    radius,
    radius,
    radius,
    r,
    g,
    b,
    alpha,
    false,
    false,
    2,
    false,
    null as unknown as string,
    null as unknown as string,
    false,
  );
}

function draw(o: Outline, rgb: readonly number[], walls: boolean): void {
  const [r = 0, g = 0, b = 0] = rgb;
  for (const ring of o.rings) {
    const { points, minZ, maxZ } = ring;
    const edges = ring.closed ? points.length : points.length - 1;
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      DrawLine(p.x, p.y, minZ, p.x, p.y, maxZ, r, g, b, 200);
      if (i >= edges) continue;
      const q = points[(i + 1) % points.length]!;
      DrawLine(p.x, p.y, minZ, q.x, q.y, minZ, r, g, b, 200);
      DrawLine(p.x, p.y, maxZ, q.x, q.y, maxZ, r, g, b, 200);
      if (!walls) continue;
      // Both faces, so the wall shows from inside and outside.
      DrawPoly(p.x, p.y, minZ, p.x, p.y, maxZ, q.x, q.y, minZ, r, g, b, 48);
      DrawPoly(p.x, p.y, maxZ, q.x, q.y, maxZ, q.x, q.y, minZ, r, g, b, 48);
      DrawPoly(q.x, q.y, minZ, q.x, q.y, maxZ, p.x, p.y, maxZ, r, g, b, 48);
      DrawPoly(q.x, q.y, minZ, p.x, p.y, maxZ, p.x, p.y, minZ, r, g, b, 48);
    }
  }
  for (const s of o.spheres) sphere(s.center, s.radius, rgb, walls ? 48 : 24);
  for (const a of o.arrows) DrawLine(a.from.x, a.from.y, a.from.z, a.to.x, a.to.y, a.to.z, r, g, b, 255);
}

const simple = (shape: ZoneShape | null): SimpleZoneShape | null =>
  shape && shape.type !== 'combo' ? shape : null;

function setShape(s: Session, shape: SimpleZoneShape): void {
  s.value = { ...s.value, shape };
  s.changed = true;
}

function setPoint(s: Session, point: Point): void {
  s.value = { ...s.value, ...point };
  s.changed = true;
}

function pointInput(s: Session, point: Point): void {
  BlockWeaponWheelThisFrame();
  for (const control of [CTRL, SCROLL_DOWN, SCROLL_UP, ARROW_UP]) DisableControlAction(0, control, true);
  const mods = { fine: held(CTRL), alt: held(ALT), shift: held(SHIFT) };
  let next = point;
  const up = tapped(SCROLL_UP);
  if (up || tapped(SCROLL_DOWN)) next = pointScroll(next, up ? 1 : -1, mods);
  const forward = (held(ARROW_UP) ? 1 : 0) - (held(ARROW_DOWN) ? 1 : 0);
  const right = (held(ARROW_RIGHT) ? 1 : 0) - (held(ARROW_LEFT) ? 1 : 0);
  if (forward || right) next = pointNudge(next, right, forward, camera().rot.z, mods.fine);
  if (next !== point) setPoint(s, next);
}

function drawRecord(s: Session, record: unknown, rgb: readonly number[], walls: boolean, refZ: number): void {
  if (s.kind === 'point') {
    const point = readPoint(record);
    if (point) draw(pointOutline(point), rgb, walls);
    return;
  }
  const shape = readShape(record);
  if (shape) draw(outline(shape, refZ), rgb, walls);
}

function pushMode(s: Session): void {
  s.view.push('builder:mode', {
    world: s.world,
    mode: s.mode,
    flying: s.flight !== null,
    keys: {
      place: Keybinds.keyOf(CONTROL_PLANE_KEYBINDS.builderPlace),
      undo: Keybinds.keyOf(CONTROL_PLANE_KEYBINDS.builderUndo),
      form: Keybinds.keyOf(CONTROL_PLANE_KEYBINDS.builderForm),
      fly: Keybinds.keyOf(CONTROL_PLANE_KEYBINDS.builderFly),
      height: Keybinds.keyOf(CONTROL_PLANE_KEYBINDS.builderHeight),
    },
  });
}

function steer(f: Flight): void {
  DisableAllControlActions(0);
  for (const control of KEEP) EnableControlAction(0, control, true);
  const next = fly(f.pos, f.rot, {
    lookX: GetDisabledControlNormal(0, LOOK_X),
    lookY: GetDisabledControlNormal(0, LOOK_Y),
    right: GetDisabledControlNormal(0, MOVE_X),
    forward: -GetDisabledControlNormal(0, MOVE_Y),
    up: (held(FLY_UP) ? 1 : 0) - (held(FLY_DOWN) ? 1 : 0),
    fast: held(SHIFT),
    slow: held(ALT),
    frame: GetFrameTime(),
  });
  f.pos = next.pos;
  f.rot = next.rot;
  SetCamCoord(f.cam, f.pos.x, f.pos.y, f.pos.z);
  SetCamRot(f.cam, f.rot.x, 0, f.rot.z, 2);
  SetFocusPosAndVel(f.pos.x, f.pos.y, f.pos.z, 0, 0, 0);
  const interior = GetInteriorAtCoords(f.pos.x, f.pos.y, f.pos.z);
  if (interior !== 0) LoadInterior(interior);
}

function takeOff(s: Session): void {
  const { pos, rot } = camera();
  const cam = CreateCamWithParams(
    'DEFAULT_SCRIPTED_CAMERA',
    pos.x,
    pos.y,
    pos.z,
    rot.x,
    0,
    rot.z,
    FLY.fov,
    true,
    2,
  );
  RenderScriptCams(true, true, FLY.easeMs, true, true);
  s.flight = { cam, pos, rot };
}

function land(s: Session): void {
  const f = s.flight;
  if (!f) return;
  RenderScriptCams(false, true, FLY.easeMs, true, true);
  DestroyCam(f.cam, false);
  ClearFocus();
  s.flight = null;
}

function input(s: Session, shape: SimpleZoneShape, groundZ: number): void {
  BlockWeaponWheelThisFrame();
  for (const control of [CTRL, SCROLL_DOWN, SCROLL_UP, ARROW_UP]) DisableControlAction(0, control, true);
  const mods = { fine: held(CTRL), alt: held(ALT), shift: held(SHIFT) };
  let next = shape;
  const up = tapped(SCROLL_UP);
  if (up || tapped(SCROLL_DOWN)) next = scroll(next, up ? 1 : -1, mods, s.mode, groundZ);
  const forward = (held(ARROW_UP) ? 1 : 0) - (held(ARROW_DOWN) ? 1 : 0);
  const right = (held(ARROW_RIGHT) ? 1 : 0) - (held(ARROW_LEFT) ? 1 : 0);
  if (forward || right) next = nudge(next, right, forward, camera().rot.z, mods.fine);
  if (next !== shape) setShape(s, next);
}

function frame(): void {
  const s = session;
  if (!s) return;
  const at = s.flight?.pos ?? playerPosition();
  if (s.world && s.flight) steer(s.flight);
  if (s.world && s.kind === 'zone') {
    const editable = simple(readShape(s.value));
    if (editable) input(s, editable, at.z);
  } else if (s.world) {
    const point = readPoint(s.value);
    if (point) pointInput(s, point);
  }
  drawRecord(s, s.live, LIVE, false, at.z);
  drawRecord(s, s.value, s.mode === 'height' ? HEIGHT : DRAFT, true, at.z);
  if (s.world) {
    const hit = aim();
    if (hit) sphere(hit, 0.15, LIVE, 200);
  }
  const now = GetGameTimer();
  if (s.changed && now - s.pushedAt >= PUSH_EVERY_MS) {
    s.changed = false;
    s.pushedAt = now;
    s.view.push('builder:value', s.value);
  }
}

export function startBuilder(view: UiView, kind: unknown, value: unknown, live: unknown): void {
  stopBuilder();
  session = {
    view,
    kind: kind === 'point' ? 'point' : 'zone',
    value: value && typeof value === 'object' ? { ...(value as Record<string, unknown>) } : {},
    live,
    mode: 'shape',
    world: false,
    flight: null,
    tick: setTick(frame),
    changed: false,
    pushedAt: 0,
  };
  pushMode(session);
}

/** The page changed the zone in the form. */
export function updateBuilder(value: unknown): void {
  if (session && value && typeof value === 'object')
    session.value = { ...(value as Record<string, unknown>) };
}

export function builderWorld(world: boolean): void {
  const s = session;
  if (!s || s.world === world) return;
  s.world = world;
  s.view.suspend(world);
  pushMode(s);
}

/** A fresh shape of another type at the player's feet, or where the flying camera looks. */
export function convertShape(type: unknown): SimpleZoneShape | null {
  if (!session || !BUILDER_SHAPES.includes(type as BuilderShapeType)) return null;
  const at = (session.flight && aim()) || playerPosition();
  const shape = convert(readShape(session.value), type as BuilderShapeType, at);
  setShape(session, shape);
  session.changed = false;
  return shape;
}

/** A point where the character stands, facing the way it faces. */
export function pointHere(): Point | null {
  if (!session || session.kind !== 'point') return null;
  const at = playerPosition();
  const point = pointPlace({ ...at, heading: 0 }, at);
  point.heading = Math.round(GetEntityHeading(PlayerPedId()) * 1000) / 1000;
  setPoint(session, point);
  session.changed = false;
  return point;
}

export function stopBuilder(): void {
  if (!session) return;
  clearTick(session.tick);
  land(session);
  if (session.world) session.view.suspend(false);
  session = null;
}

function onKey(act: (s: Session, shape: SimpleZoneShape) => void): () => void {
  return () => {
    const s = session;
    if (!s?.world || s.kind !== 'zone') return;
    const shape = simple(readShape(s.value));
    if (!shape) return void Ui.notify({ type: 'error', message: 'Pick a shape in the form first' });
    act(s, shape);
  };
}

const binds = [
  Keybinds.add(CONTROL_PLANE_KEYBINDS.builderPlace, () => {
    const s = session;
    if (!s?.world) return;
    const hit = aim();
    if (!hit) return void Ui.notify({ type: 'error', message: 'Aim at the ground or a wall' });
    if (s.kind === 'point') {
      const point = readPoint(s.value) ?? { x: 0, y: 0, z: 0, heading: 0 };
      return setPoint(s, pointPlace(point, hit));
    }
    onKey((current, shape) => setShape(current, place(shape, hit)))();
  }),
  Keybinds.add(
    CONTROL_PLANE_KEYBINDS.builderUndo,
    onKey((s, shape) => setShape(s, undo(shape))),
  ),
  Keybinds.add(CONTROL_PLANE_KEYBINDS.builderForm, () => builderWorld(false)),
  Keybinds.add(CONTROL_PLANE_KEYBINDS.builderFly, () => {
    const s = session;
    if (!s?.world) return;
    if (s.flight) land(s);
    else takeOff(s);
    pushMode(s);
  }),
  Keybinds.add(CONTROL_PLANE_KEYBINDS.builderHeight, () => {
    const s = session;
    if (!s?.world || s.kind !== 'zone') return;
    s.mode = s.mode === 'shape' ? 'height' : 'shape';
    pushMode(s);
  }),
];
for (const bind of binds)
  if (!bind.ok) console.error(`[openv-control-plane] could not add a builder bind: ${bind.reason}`);

on('onClientResourceStop', (resource: string) => {
  if (resource === GetCurrentResourceName()) stopBuilder();
});
