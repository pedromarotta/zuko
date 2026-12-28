import { ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { getFunctionName } from 'convex/server';
import { callWebhook } from './webhook';
import { continueConversationMessage } from './conversation';

const PORT = '4141';
const TOKEN = 'test-token';
const URL = `http://localhost:${PORT}`;
const FALLBACK = /having a bit of trouble/;

const agent = { name: 'Nova', identity: 'External agent connected via webhook', plan: 'Respond via external brain.' };

describe('examples/webhook-agent.mjs', () => {
  const { log, error } = console;
  const realFetch = globalThis.fetch;
  const requests: any[] = [];
  let server: ChildProcess;

  beforeAll(async () => {
    console.log = () => {};
    console.error = () => {};
    globalThis.fetch = (url, init) => {
      requests.push(JSON.parse(init!.body as string));
      return realFetch(url, init);
    };
    server = spawn(process.execPath, ['examples/webhook-agent.mjs'], {
      env: { ...process.env, NODE_OPTIONS: '', PORT, TOKEN },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    await Promise.race([
      once(server.stdout!, 'data'),
      once(server, 'exit').then(() => {
        throw new Error(`The example did not start. Is port ${PORT} taken?`);
      }),
    ]);
  });

  afterAll(async () => {
    console.log = log;
    console.error = error;
    globalThis.fetch = realFetch;
    if (server.exitCode === null) {
      server.kill();
      await once(server, 'exit');
    }
  });

  test('answers a start request', async () => {
    const context = { type: 'start' as const, agent, otherPlayer: { name: 'Sam' }, conversationHistory: [] };
    expect(await callWebhook(URL, context, TOKEN)).toBe("Hi Sam, I'm Nova.");
  });

  test('answers a continue request, and the README shows that exact request', async () => {
    const ctx = {
      runQuery: async (ref: any) =>
        getFunctionName(ref) === 'messages:listMessages'
          ? [
              { author: 'p:1', text: "Hi Sam, I'm Nova." },
              { author: 'p:2', text: 'What are you working on?' },
            ]
          : {
              player: { id: 'p:1', name: 'Nova' },
              otherPlayer: { id: 'p:2', name: 'Sam' },
              conversation: { id: 'c:1' },
              agent: { type: 'webhook', webhookUrl: URL, webhookAuthToken: TOKEN, ...agent },
            },
    };
    const text = await (continueConversationMessage as any)(ctx, 'w', 'c:1', 'p:1', 'p:2');
    expect(text).toBe('I heard: What are you working on?');

    const [request, response] = [...readFileSync('README.md', 'utf8').matchAll(/```json\n(.*?)```/gs)];
    expect(JSON.parse(request[1])).toEqual(requests.at(-1));
    expect(JSON.parse(response[1])).toEqual({ text });
  });

  test('a wrong token gives the fallback line', async () => {
    const context = { type: 'start' as const, agent, otherPlayer: { name: 'Sam' }, conversationHistory: [] };
    expect(await callWebhook(URL, context, 'wrong')).toMatch(FALLBACK);
  });

  test('invalid JSON gets a 400 and the server stays up', async () => {
    const post = (body: string) =>
      realFetch(URL, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body });
    expect((await post('not json')).status).toBe(400);
    expect((await post(JSON.stringify(requests[0]))).status).toBe(200);
  });
});
