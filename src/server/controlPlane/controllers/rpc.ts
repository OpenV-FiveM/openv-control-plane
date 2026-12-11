import { CONTROL_PLANE_RPCS, CONTROL_PLANE_SECTIONS, type ControlPlaneSection } from '@openv/contracts';
import { Diagnostics, Permissions, Rpc } from '@openv/sdk-server';

// Every section is hidden unless the viewer holds its node; each section's RPC checks the node again (contracts).
const results = [
  Rpc.register(CONTROL_PLANE_RPCS.sections, async (_input, ctx) => {
    const sections: ControlPlaneSection[] = [];
    for (const [id, section] of Object.entries(CONTROL_PLANE_SECTIONS))
      if (await Permissions.has(ctx.source, section.node)) sections.push(id as ControlPlaneSection);
    return { sections, viewer: GetPlayerName(String(ctx.source)) ?? '' };
  }),
  Rpc.register(CONTROL_PLANE_RPCS.doctor, () => Diagnostics.doctor()),
];
for (const result of results)
  if (!result.ok) console.error(`[openv-control-plane] could not register: ${result.reason}`);
