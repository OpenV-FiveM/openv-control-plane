import { CONTROL_PLANE_KEYBINDS, CONTROL_PLANE_RPCS, CONTROL_PLANE_VIEWS } from '@openv/contracts';
import { Keybinds, Rpc, Ui, type UiView } from '@openv/sdk-client';

// Sandbox's `admin_menu` (Home) opens the panel; the server decides which sections the player sees.
let view: UiView | null = null;

async function open(): Promise<void> {
  if (view) return view.close();
  const result = await Rpc.call(CONTROL_PLANE_RPCS.sections, null);
  if (!result.ok)
    return void Ui.notify({ type: 'error', message: `Control Plane unavailable (${result.error})` });
  const { sections, viewer } = result.data;
  if (sections.length === 0)
    return void Ui.notify({ type: 'error', message: 'You have no access to the Control Plane' });
  view = Ui.open(
    CONTROL_PLANE_VIEWS.panel,
    { sections, viewer },
    {
      // The page only names a section's call; the server checks the node on every one.
      onRequest: async (name) => {
        if (name !== 'doctor') return null;
        const report = await Rpc.call(CONTROL_PLANE_RPCS.doctor, null);
        return report.ok ? { ok: true, value: report.data } : { ok: false, reason: report.error };
      },
      onClose: () => {
        view = null;
      },
    },
  );
}

const added = Keybinds.add(CONTROL_PLANE_KEYBINDS.open, () => void open());
if (!added.ok) console.error(`[openv-control-plane] could not add the open bind: ${added.reason}`);
