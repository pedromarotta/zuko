import { getFunctionName } from 'convex/server';
import { agentGenerateMessage } from './agentOperations';

const FALLBACK = "I can't reach my model. Check ANTHROPIC_API_KEY in Convex.";

describe('agentGenerateMessage when the model call throws', () => {
  const { error, log } = console;
  beforeAll(() => {
    console.error = () => {};
    console.log = () => {};
  });
  afterAll(() => {
    console.error = error;
    console.log = log;
  });

  test.each(['start', 'continue', 'leave'])('%s still sends one message', async (type) => {
    const mutations: { name: string; args: any }[] = [];
    let queries = 0;
    const ctx = {
      runQuery: async () => {
        // The first query loads the agent, the rest belong to the model path.
        if (queries++ > 0) throw new Error('raw error with a secret');
        return { agent: { type: 'builtin' }, otherPlayer: { human: 'someone' } };
      },
      runMutation: async (ref: any, args: any) => {
        mutations.push({ name: getFunctionName(ref), args });
      },
    };
    await (agentGenerateMessage as any)._handler(ctx, { type, operationId: 'o:1' });

    expect(mutations).toHaveLength(1);
    expect(mutations[0].name).toBe('aiTown/agent:agentSendMessage');
    expect(mutations[0].args).toMatchObject({
      text: FALLBACK,
      leaveConversation: type === 'leave',
      operationId: 'o:1',
    });
  });
});
