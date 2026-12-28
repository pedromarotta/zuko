import { gameDescriptions, joinWorld, leaveWorld } from './world';

// Just enough of ctx.db for these handlers. Queries ignore their index and return the whole table.
function stubCtx(tables: Record<string, any[]>) {
  const inputs: any[] = [];
  const db = {
    get: async (id: string) =>
      Object.values(tables)
        .flat()
        .find((row) => row._id === id) ?? null,
    query: (table: string) => {
      const rows = tables[table] ?? [];
      const q = {
        withIndex: () => q,
        order: () => q,
        collect: async () => rows,
        first: async () => rows[0] ?? null,
        unique: async () => rows[0] ?? null,
      };
      return q;
    },
    insert: async (table: string, row: any) => {
      if (table === 'inputs') inputs.push(row);
      return 'inserted';
    },
  };
  return { ctx: { db }, inputs };
}

const run = (fn: any, ctx: any, args: any) => fn._handler(ctx, args);

test('gameDescriptions never returns agent secrets', async () => {
  const secrets = {
    anthropicApiKey: 'fake-api-key',
    webhookAuthToken: 'fake-webhook-token',
    webhookUrl: 'https://fake-webhook.example',
    managedAgentId: 'fake-managed-id',
  };
  const visible = { agentId: 'a:1', identity: 'Tester', plan: 'Test', type: 'webhook' };
  const { ctx } = stubCtx({
    maps: [{ _id: 'map' }],
    agentDescriptions: [{ _id: 'd1', worldId: 'w', ...visible, ...secrets }],
  });
  const result = await run(gameDescriptions, ctx, { worldId: 'w' });
  expect(result.agentDescriptions).toEqual([visible]);
  for (const secret of Object.values(secrets)) {
    expect(JSON.stringify(result)).not.toContain(secret);
  }
});

describe('player tokens', () => {
  const town = () =>
    stubCtx({
      worlds: [
        {
          _id: 'w',
          players: [{ id: 'p:0' }, { id: 'p:1', human: 'token-a' }, { id: 'p:2', human: 'token-b' }],
        },
      ],
      worldStatus: [{ _id: 's', worldId: 'w', engineId: 'e' }],
      engines: [{ _id: 'e' }],
    });

  test('joinWorld joins with the given token', async () => {
    const { ctx, inputs } = town();
    await run(joinWorld, ctx, { worldId: 'w', name: 'Cy', character: 'f1', tokenIdentifier: 'token-c' });
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({ name: 'join', args: { name: 'Cy', tokenIdentifier: 'token-c' } });
  });

  test('joinWorld rejects an empty token', async () => {
    const { ctx, inputs } = town();
    await expect(run(joinWorld, ctx, { worldId: 'w', tokenIdentifier: '' })).rejects.toThrow();
    expect(inputs).toHaveLength(0);
  });

  test('leaveWorld only removes the player with that token', async () => {
    const { ctx, inputs } = town();
    await run(leaveWorld, ctx, { worldId: 'w', tokenIdentifier: 'token-b' });
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({ name: 'leave', args: { playerId: 'p:2' } });
  });
});
