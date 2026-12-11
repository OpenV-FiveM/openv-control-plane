import {
  CONTROL_PLANE_KEYBINDS,
  CONTROL_PLANE_RPCS,
  CONTROL_PLANE_VIEWS,
  REALTIME_RPCS,
} from '@openv/contracts';
import { Keybinds, Rpc, Ui, type UiView } from '@openv/sdk-client';
import {
  builderWorld,
  convertShape,
  pointHere,
  startBuilder,
  stopBuilder,
  updateBuilder,
} from '../managers/builder.ts';

// Sandbox's `admin_menu` (Home) opens the panel; the server decides which sections the player sees.
let view: UiView | null = null;

// Page request name → RPC. Each of these RPCs already answers a Result; the server checks the payload and the node.
const CALLS = new Map<string, (typeof CONTROL_PLANE_RPCS)[keyof typeof CONTROL_PLANE_RPCS]>([
  ['configNamespaces', CONTROL_PLANE_RPCS.configNamespaces],
  ['configRecord', CONTROL_PLANE_RPCS.configRecord],
  ['configDraft', CONTROL_PLANE_RPCS.configDraft],
  ['configPublish', CONTROL_PLANE_RPCS.configPublish],
  ['configPublishSet', CONTROL_PLANE_RPCS.configPublishSet],
  ['configRollback', CONTROL_PLANE_RPCS.configRollback],
  ['configDiscard', CONTROL_PLANE_RPCS.configDiscard],
  ['roles', CONTROL_PLANE_RPCS.roles],
  ['characters', CONTROL_PLANE_RPCS.characters],
  ['activity', CONTROL_PLANE_RPCS.activity],
  ['events', CONTROL_PLANE_RPCS.events],
  ['moneyAccounts', CONTROL_PLANE_RPCS.moneyAccounts],
  ['moneyStatement', CONTROL_PLANE_RPCS.moneyStatement],
  ['moneyAdjust', CONTROL_PLANE_RPCS.moneyAdjust],
  ['moneyUndo', CONTROL_PLANE_RPCS.moneyUndo],
  ['treasuries', CONTROL_PLANE_RPCS.treasuries],
  ['access', CONTROL_PLANE_RPCS.access],
  ['permCheck', CONTROL_PLANE_RPCS.permCheck],
  ['roleSet', CONTROL_PLANE_RPCS.roleSet],
  ['permGrant', CONTROL_PLANE_RPCS.permGrant],
  ['permRevoke', CONTROL_PLANE_RPCS.permRevoke],
]);

// The zone builder: the page's own draft, drawn and edited in the world; nothing here reaches the server.
function builder(name: string, payload: unknown): unknown {
  const p = (payload ?? {}) as { kind?: unknown; value?: unknown; live?: unknown; type?: unknown };
  if (name === 'builderStart' && view) startBuilder(view, p.kind, p.value, p.live);
  else if (name === 'builderUpdate') updateBuilder(p.value);
  else if (name === 'builderWorld') builderWorld(true);
  else if (name === 'builderConvert') return convertShape(p.type);
  else if (name === 'builderHere') return pointHere();
  else if (name === 'builderStop') stopBuilder();
  return true;
}

async function answer(name: string, payload: unknown): Promise<unknown> {
  if (name.startsWith('builder')) return builder(name, payload);
  if (name === 'sessions') {
    const rows = await Rpc.call(CONTROL_PLANE_RPCS.sessions, null);
    return rows.ok ? { ok: true, value: rows.data } : { ok: false, reason: rows.error };
  }
  if (name === 'realtimeTicket') {
    const ticket = await Rpc.call(REALTIME_RPCS.ticket, null);
    return ticket.ok ? ticket.data : { ok: false, reason: ticket.error };
  }
  if (name === 'doctor') {
    const report = await Rpc.call(CONTROL_PLANE_RPCS.doctor, null);
    return report.ok ? { ok: true, value: report.data } : { ok: false, reason: report.error };
  }
  const def = CALLS.get(name);
  if (!def) return null;
  const result = await Rpc.call(def, payload as never);
  return result.ok ? result.data : { ok: false, reason: result.error };
}

async function open(): Promise<void> {
  if (view) return view.close();
  const result = await Rpc.call(CONTROL_PLANE_RPCS.sections, null);
  if (!result.ok)
    return void Ui.notify({ type: 'error', message: `Control Plane unavailable (${result.error})` });
  const { sections, actions, viewer } = result.data;
  if (sections.length === 0)
    return void Ui.notify({ type: 'error', message: 'You have no access to the Control Plane' });
  view = Ui.open(
    CONTROL_PLANE_VIEWS.panel,
    { sections, actions, viewer },
    {
      onRequest: answer,
      onClose: () => {
        stopBuilder();
        view = null;
      },
    },
  );
}

const added = Keybinds.add(CONTROL_PLANE_KEYBINDS.open, () => void open());
if (!added.ok) console.error(`[openv-control-plane] could not add the open bind: ${added.reason}`);
