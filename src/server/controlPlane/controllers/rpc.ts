import {
  CONTROL_PLANE_RPCS,
  CONTROL_PLANE_SECTIONS,
  type ControlPlaneSection,
  CONTROL_PLANE_ACTIONS,
  type ControlPlaneAction,
} from '@openv/contracts';
import {
  Characters,
  Config,
  Diagnostics,
  Ledger,
  Permissions,
  Rpc,
  Sessions,
  Telemetry,
} from '@openv/sdk-server';

async function mayEditConfig(source: number): Promise<boolean> {
  const editable = await Config.edit.namespaces(source);
  return editable.ok && editable.value.length > 0;
}

// Every section is hidden unless the viewer holds its node; each section's RPC checks the node again (contracts).
const results = [
  Rpc.register(CONTROL_PLANE_RPCS.sections, async (_input, ctx) => {
    const sections: ControlPlaneSection[] = [];
    for (const [id, section] of Object.entries(CONTROL_PLANE_SECTIONS)) {
      const shown = section.node
        ? await Permissions.has(ctx.source, section.node)
        : await mayEditConfig(ctx.source);
      if (shown) sections.push(id as ControlPlaneSection);
    }
    const actions: ControlPlaneAction[] = [];
    for (const [id, node] of Object.entries(CONTROL_PLANE_ACTIONS)) {
      if (await Permissions.has(ctx.source, node)) actions.push(id as ControlPlaneAction);
    }
    return { sections, actions, viewer: GetPlayerName(String(ctx.source)) ?? '' };
  }),
  Rpc.register(CONTROL_PLANE_RPCS.doctor, () => Diagnostics.doctor()),
  Rpc.register(CONTROL_PLANE_RPCS.sessions, () => {
    const playing = new Map(Characters.online().map((o) => [o.source, o.character]));
    return Sessions.list().map((s) => {
      const c = playing.get(s.source);
      const character = c ? { id: c.id, stateId: c.stateId, name: `${c.firstName} ${c.lastName}` } : null;
      return Object.assign(s, { character });
    });
  }),

  Rpc.register(CONTROL_PLANE_RPCS.characters, ({ accountId }) => Characters.ofAccount(accountId)),

  Rpc.register(CONTROL_PLANE_RPCS.treasuries, (_input, ctx) => Ledger.treasuries(ctx.source)),
  Rpc.register(CONTROL_PLANE_RPCS.moneyAccounts, (query, ctx) => Ledger.explore(ctx.source, query)),
  Rpc.register(CONTROL_PLANE_RPCS.moneyStatement, (query, ctx) => Ledger.statement(ctx.source, query)),
  Rpc.register(CONTROL_PLANE_RPCS.moneyAdjust, (request, ctx) => Ledger.adjust(ctx.source, request)),
  Rpc.register(CONTROL_PLANE_RPCS.moneyUndo, (request, ctx) => Ledger.undo(ctx.source, request)),
  Rpc.register(CONTROL_PLANE_RPCS.events, (query, ctx) => Telemetry.search(ctx.source, query)),
  Rpc.register(CONTROL_PLANE_RPCS.activity, (query, ctx) => Telemetry.ofAccount(ctx.source, query)),

  // Roles: the kernel acts with the player's own permissions, as with the role / perm console commands.
  Rpc.register(CONTROL_PLANE_RPCS.roles, (_input, ctx) => Permissions.edit.roles(ctx.source)),
  Rpc.register(CONTROL_PLANE_RPCS.access, ({ target }, ctx) => Permissions.edit.account(ctx.source, target)),
  Rpc.register(CONTROL_PLANE_RPCS.permCheck, ({ accountId, node }, ctx) =>
    Permissions.edit.explain(ctx.source, accountId, node),
  ),
  Rpc.register(CONTROL_PLANE_RPCS.roleSet, ({ accountId, role, member }, ctx) =>
    Permissions.edit.setRole(ctx.source, accountId, role, member, ctx.correlationId),
  ),
  Rpc.register(CONTROL_PLANE_RPCS.permGrant, (request, ctx) =>
    Permissions.edit.grant(ctx.source, request, ctx.correlationId),
  ),
  Rpc.register(CONTROL_PLANE_RPCS.permRevoke, ({ accountId, pattern, reason }, ctx) =>
    Permissions.edit.revoke(ctx.source, accountId, pattern, reason, ctx.correlationId),
  ),

  // Config: the kernel acts with the player's own permissions on every call.
  Rpc.register(CONTROL_PLANE_RPCS.configNamespaces, (_input, ctx) => Config.edit.namespaces(ctx.source)),
  Rpc.register(CONTROL_PLANE_RPCS.configRecord, async ({ namespace, key }, ctx) => {
    const state = await Config.edit.state(ctx.source, namespace, key);
    if (!state.ok) return state;
    const history = await Config.edit.history(ctx.source, namespace, key);
    if (!history.ok) return history;
    const diff =
      state.value.draftVersion === null ? null : await Config.edit.diff(ctx.source, namespace, key);
    if (diff && !diff.ok) return diff;
    return {
      ok: true as const,
      value: {
        ...state.value,
        changes: diff ? diff.value : [],
        history: history.value.map((r) => ({
          version: r.version,
          status: r.status,
          author: r.author,
          reason: r.reason,
          createdAt: r.createdAt,
          publishedAt: r.publishedAt,
        })),
      },
    };
  }),
  Rpc.register(CONTROL_PLANE_RPCS.configDraft, ({ namespace, key, value }, ctx) =>
    Config.edit.draft(ctx.source, namespace, key, value, ctx.correlationId),
  ),
  Rpc.register(CONTROL_PLANE_RPCS.configPublish, ({ namespace, key, reason }, ctx) =>
    Config.edit.publish(ctx.source, namespace, key, reason, ctx.correlationId),
  ),
  Rpc.register(CONTROL_PLANE_RPCS.configPublishSet, ({ records, reason }, ctx) =>
    Config.edit.publishSet(ctx.source, records, reason, ctx.correlationId),
  ),
  Rpc.register(CONTROL_PLANE_RPCS.configRollback, ({ namespace, key, version, reason }, ctx) =>
    Config.edit.rollback(ctx.source, namespace, key, version, reason, ctx.correlationId),
  ),
  Rpc.register(CONTROL_PLANE_RPCS.configDiscard, ({ namespace, key }, ctx) =>
    Config.edit.discard(ctx.source, namespace, key, ctx.correlationId),
  ),
];
for (const result of results)
  if (!result.ok) console.error(`[openv-control-plane] could not register: ${result.reason}`);
