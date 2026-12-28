// Runs the scripted demo on the real game engine and the real agent operations.
// Only the database, the clock and the network are stubbed.
import { getFunctionName } from 'convex/server';
import * as map from '../../data/gentle';
import { Descriptions } from '../../data/characters';
import { queryPromptData } from '../agent/conversation';
import { agentGenerateMessage, agentRememberConversation } from './agentOperations';
import { Game } from './game';
import { blocked } from './movement';

const TASK = 'Check the pending logs and ask Josh if the adjustment is right';
const GREETING = 'Hey! What can I help you with?';

const realConsole = { ...console };
const realRandom = Math.random;
const realFetch = globalThis.fetch;

beforeAll(() => {
  for (const level of ['log', 'debug', 'warn', 'error'] as const) console[level] = () => {};
  process.env.LLM_PROVIDER = 'anthropic';
  process.env.ANTHROPIC_API_KEY = 'fake-key';
});
afterAll(() => {
  Object.assign(console, realConsole);
});
afterEach(() => {
  Math.random = realRandom;
  globalThis.fetch = realFetch;
});

class Town {
  now = 1_000_000;
  messages: { conversationId: string; author: string; text: string }[] = [];
  fetches: { agent: string; url: string }[] = [];
  phases: string[] = [];
  activities = new Set<string>();
  running = '';
  game = new Game({ _id: 'e' } as any, 'w' as any, {
    world: { nextId: 0, agents: [], conversations: [], players: [] },
    playerDescriptions: [],
    agentDescriptions: [],
    worldMap: {
      width: map.mapwidth,
      height: map.mapheight,
      tileSetUrl: map.tilesetpath,
      tileSetDimX: map.tilesetpxw,
      tileSetDimY: map.tilesetpxh,
      tileDim: map.tiledim,
      bgTiles: map.bgtiles,
      objectTiles: map.objmap,
      animatedSprites: map.animatedsprites,
    } as any,
  });

  constructor(names: string[]) {
    // Spread players out while they join, then pin to 0: invites are accepted and sleeps are instant.
    let seed = 1;
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const name of names) {
      const descriptionIndex = Descriptions.findIndex((d) => d.name === name);
      this.game.handleInput(this.now, 'createAgent', { descriptionIndex });
    }
    globalThis.fetch = async (input) => {
      const url = String(input);
      this.fetches.push({ agent: this.running, url });
      const body = url.includes('/v1/agents/')
        ? { system: 'You are Nova.', model: { id: 'fake-model' } }
        : { content: [{ type: 'text', text: 'A real reply' }] };
      return new Response(JSON.stringify(body));
    };
  }

  join(token = 'human', name = 'Sam') {
    this.game.handleInput(this.now, 'join', {
      name,
      character: 'f1',
      description: 'Sam is a human player',
      tokenIdentifier: token,
    });
    Math.random = () => 0;
  }

  player(name: string) {
    const description = [...this.game.playerDescriptions.values()].find((d) => d.name === name)!;
    return this.game.world.players.get(description.playerId)!;
  }

  agent(name: string) {
    const { id } = this.player(name);
    return [...this.game.world.agents.values()].find((a) => a.playerId === id)!;
  }

  // Put a player on the free tile closest to `distance` tiles away from another one.
  place(name: string, near: string, distance: number) {
    const { x, y } = this.player(near).position;
    const player = this.player(name);
    const free = [];
    for (let i = 0; i < map.mapwidth; i++) {
      for (let j = 0; j < map.mapheight; j++) {
        if (!blocked(this.game, this.now, { x: i, y: j }, player.id)) free.push({ x: i, y: j });
      }
    }
    const off = (p: { x: number; y: number }) => Math.abs(Math.hypot(p.x - x, p.y - y) - distance);
    player.position = free.sort((a, b) => off(a) - off(b))[0];
  }

  talkTo(name: string, from = 'Sam') {
    this.game.handleInput(this.now, 'startConversation', {
      playerId: this.player(from).id,
      invitee: this.player(name).id,
    });
  }

  // Accept or reject an invite, or leave a conversation.
  respond(input: 'acceptInvite' | 'rejectInvite' | 'leaveConversation', from = 'Sam') {
    const player = this.player(from);
    this.game.handleInput(this.now, input, {
      playerId: player.id,
      conversationId: this.game.world.playerConversation(player)!.id,
    });
  }

  invited() {
    const sam = this.player('Sam');
    const conversation = this.game.world.playerConversation(sam);
    return conversation?.participants.get(sam.id)?.status.kind === 'invited';
  }

  say(text: string, from = 'Sam') {
    const { id } = this.player(from);
    const conversation = this.game.world.playerConversation(this.player(from))!;
    this.messages.push({ conversationId: conversation.id, author: id, text });
    this.game.handleInput(this.now, 'finishSendingMessage', {
      playerId: id,
      conversationId: conversation.id,
      timestamp: this.now,
    });
  }

  linesOf(name: string) {
    const { id } = this.player(name);
    return this.messages.filter((m) => m.author === id).map((m) => m.text);
  }

  // Tick until `done`, running each scheduled operation as Convex would.
  async until(done: () => boolean, maxMs = 120_000) {
    const deadline = this.now + maxMs;
    while (!done()) {
      if (this.now > deadline) return false;
      this.now += 64;
      this.game.beginStep(this.now);
      this.game.tick(this.now);
      this.observe();
      const operations = this.game.pendingOperations;
      this.game.pendingOperations = [];
      for (const { name, args } of operations) await this.runOperation(name, args);
      this.observe();
    }
    return true;
  }

  observe() {
    const ada = [...this.game.world.agents.values()][0];
    const phase = ada.activeTask?.phase ?? 'none';
    if (this.phases.at(-1) !== phase) this.phases.push(phase);
    const activity = this.game.world.players.get(ada.playerId)!.activity;
    if (activity) this.activities.add(activity.description);
  }

  async runOperation(name: string, args: any) {
    if (name === 'agentDoSomething') {
      // Nobody wanders, so distances stay as each test sets them.
      this.game.handleInput(this.now, 'finishDoSomething', {
        operationId: args.operationId,
        agentId: args.agent.id,
      });
      return;
    }
    this.running = this.game.playerDescriptions.get(args.playerId)!.name;
    const operation: any =
      name === 'agentGenerateMessage' ? agentGenerateMessage : agentRememberConversation;
    await operation._handler(this.ctx, args);
  }

  ctx = {
    vectorSearch: async () => [],
    runQuery: async (ref: any, args: any) => {
      const name = getFunctionName(ref);
      const rows = this.messages.filter((m) => m.conversationId === args.conversationId);
      switch (name) {
        case 'agent/conversation:queryPromptData':
          return await (queryPromptData as any)._handler({ db: this.db }, args);
        case 'messages:listMessages':
          return rows;
        case 'agent/embeddingsCache:getEmbeddingsByText':
          return [];
        case 'agent/memory:loadConversation':
          return {
            player: { id: args.playerId, name: this.running },
            otherPlayer: { id: 'p:other', name: 'Other' },
            conversation: { _creationTime: this.now },
          };
        case 'agent/memory:loadMessages':
          return rows;
        default:
          throw new Error(`Query not stubbed: ${name}`);
      }
    },
    runMutation: async (ref: any, args: any) => {
      const name = getFunctionName(ref);
      if (name === 'aiTown/agent:agentSendMessage') {
        const { conversationId, playerId: author, text } = args;
        this.messages.push({ conversationId, author, text });
        this.game.handleInput(this.now, 'agentFinishSendingMessage', {
          ...args,
          timestamp: this.now,
        });
      } else if (name === 'aiTown/main:sendInput') {
        this.game.handleInput(this.now, args.name, args.args);
      } else if (name === 'agent/embeddingsCache:writeEmbeddings') {
        return;
      } else if (name === 'agent/memory:rankAndTouchMemories') {
        return [];
      } else {
        throw new Error(`Mutation not stubbed: ${name}`);
      }
    },
  };

  db = {
    get: async () => this.game.world.serialize(),
    query: (table: string) => {
      const tables: Record<string, any[]> = {
        playerDescriptions: [...this.game.playerDescriptions.values()],
        agentDescriptions: [...this.game.agentDescriptions.values()],
      };
      let rows = tables[table] ?? [];
      const q = {
        withIndex: (_index: string, range: any) => {
          const eq = {
            eq: (field: string, value: any) => {
              if (field !== 'worldId') rows = rows.filter((row) => row[field] === value);
              return eq;
            },
          };
          range(eq);
          return q;
        },
        order: () => q,
        first: async () => rows[0] ?? null,
      };
      return q;
    },
  };
}

// Sam talks to Ada and gets her greeting.
async function greeted(town: Town) {
  town.join();
  town.talkTo('Ada');
  expect(await town.until(() => town.linesOf('Ada').length > 0)).toBe(true);
  expect(town.linesOf('Ada')).toEqual([GREETING]);
}

test('a fresh town has Ada and Josh, and Ada keeps her demo type', () => {
  const town = new Town(Descriptions.map((d) => d.name));
  const type = (name: string) => town.game.agentDescriptions.get(town.agent(name).id)!.type;
  expect(type('Ada')).toBe('demo');
  expect(type('Josh')).toBe('builtin');
  expect(town.game.world.agents.size).toBe(Descriptions.length);
});

test('the full demo runs, picks Josh over a nearer agent, and Ada never calls a model', async () => {
  const town = new Town(['Ada', 'Lucky', 'Josh']);
  town.place('Lucky', 'Ada', 4);
  town.place('Josh', 'Ada', 12);
  await greeted(town);
  // Left over from before the chat. It must not hide the 'checking ERP logs' step.
  town.player('Ada').activity = { description: 'gardening', until: town.now - 1 };

  town.say(TASK);
  expect(await town.until(() => town.agent('Ada').activeTask?.phase === 'consulting')).toBe(true);
  expect(town.agent('Ada').activeTask!.consultTarget).toBe(town.player('Josh').id);
  expect(await town.until(() => town.invited())).toBe(true);
  town.respond('acceptInvite');
  expect(await town.until(() => town.agent('Ada').activeTask?.phase === 'followup')).toBe(true);
  town.say('Great, set up a meeting for tomorrow at 5 PM');
  expect(await town.until(() => !town.agent('Ada').activeTask)).toBe(true);

  expect(town.phases).toEqual(['none', 'working', 'consulting', 'reporting', 'followup', 'none']);
  expect(town.activities).toContain('checking ERP logs');
  expect(town.linesOf('Ada')).toHaveLength(6);
  expect(town.linesOf('Josh')).toHaveLength(1);
  expect(town.linesOf('Lucky')).toHaveLength(0);

  // Let the last memory step run. Josh's proves the stubbed fetch would have caught Ada's.
  await town.until(() => false, 5_000);
  const callers = town.fetches.map((f) => f.agent);
  expect(callers).toContain('Josh');
  expect(callers).not.toContain('Ada');
});

test('Josh never turns Ada down when she comes to consult him', async () => {
  const town = new Town(['Ada', 'Josh']);
  await greeted(town);
  town.say(TASK);
  expect(await town.until(() => town.agent('Ada').activeTask?.phase === 'consulting')).toBe(true);
  Math.random = () => 0.9; // Above INVITE_ACCEPT_PROBABILITY.
  await town.until(() => town.agent('Ada').activeTask?.phase === 'reporting');
  expect(town.linesOf('Josh')).toHaveLength(1);
});

test.each(['rejected', 'ignored'])('when the report is %s, the task ends and Ada can start over', async (how) => {
  const town = new Town(['Ada', 'Josh']);
  await greeted(town);
  town.say(TASK);
  expect(await town.until(() => town.invited())).toBe(true);
  if (how === 'rejected') town.respond('rejectInvite');
  expect(await town.until(() => !town.agent('Ada').activeTask)).toBe(true);
  expect(town.phases).not.toContain('followup');

  town.talkTo('Ada');
  const lines = town.linesOf('Ada').length;
  expect(await town.until(() => town.linesOf('Ada').length > lines)).toBe(true);
  town.say(TASK);
  expect(await town.until(() => !!town.agent('Ada').activeTask)).toBe(true);
  expect(town.linesOf('Ada').slice(lines)).toEqual([
    GREETING,
    'On it! Checking the ERP and looping in Josh.',
  ]);
});

test('a second person interrupting Ada gets no task lines, and she still asks Josh', async () => {
  const town = new Town(['Ada', 'Josh']);
  town.place('Josh', 'Ada', 12);
  await greeted(town);
  town.join('other', 'Kim');
  town.place('Kim', 'Ada', 3);
  town.say(TASK);
  expect(await town.until(() => town.agent('Ada').activeTask?.phase === 'consulting')).toBe(true);
  town.talkTo('Ada', 'Kim');
  const lines = town.linesOf('Ada').length;
  expect(await town.until(() => town.linesOf('Ada').length > lines)).toBe(true);
  town.say('What are you up to?', 'Kim');
  expect(await town.until(() => town.linesOf('Ada').length > lines + 1)).toBe(true);
  expect(town.linesOf('Ada').slice(lines)).toEqual([
    GREETING,
    "I'm a scripted demo. All I can do is check the pending logs.",
  ]);
  expect(town.agent('Ada').activeTask!.phase).toBe('consulting');

  town.respond('leaveConversation', 'Kim');
  expect(await town.until(() => town.invited())).toBe(true);
  expect(town.linesOf('Josh')).toHaveLength(1);
});

test('Ada still reports when the requester walks up and speaks first', async () => {
  const town = new Town(['Ada', 'Josh']);
  await greeted(town);
  town.place('Sam', 'Ada', 12);
  town.say(TASK);
  expect(await town.until(() => town.agent('Ada').activeTask?.phase === 'reporting')).toBe(true);
  town.talkTo('Ada');
  const talking = () =>
    [...town.game.world.conversations.values()].some((c) =>
      [...c.participants.values()].every((m) => m.status.kind === 'participating'),
    );
  expect(await town.until(talking)).toBe(true);
  town.say('So?');
  expect(await town.until(() => town.agent('Ada').activeTask?.phase === 'followup')).toBe(true);
  expect(town.linesOf('Ada').at(-1)).toMatch(/^Done\. Adjusted all 3 logs/);
});

test('Josh waits for a silent human, and keeps answering one who talks', async () => {
  const town = new Town(['Josh']);
  town.join();
  town.talkTo('Josh');
  await town.until(() => false, 60_000);
  expect(town.linesOf('Josh')).toEqual(['A real reply']);

  for (let i = 2; i <= 8; i++) {
    town.say('And another question?');
    expect(await town.until(() => town.linesOf('Josh').length === i)).toBe(true);
  }
  await town.until(() => false, 5_000);
  expect(town.game.world.conversations.size).toBe(1);
});

test('a failing model is reported once to a silent human, not every few seconds', async () => {
  const town = new Town(['Josh']);
  globalThis.fetch = async () => new Response('no key', { status: 401 });
  town.join();
  town.talkTo('Josh');
  await town.until(() => false, 30_000);
  expect(town.linesOf('Josh')).toEqual([
    "I can't reach my model. Check ANTHROPIC_API_KEY in Convex.",
  ]);
});

test('a webhook agent waits for a silent human, and its chat only goes to the webhook', async () => {
  const town = new Town([]);
  town.game.handleInput(town.now, 'createCustomAgent', {
    name: 'Nova',
    character: 'f2',
    identity: 'External agent connected via webhook',
    plan: 'Respond via external brain.',
    type: 'webhook',
    webhookUrl: 'https://nova.test/',
  });
  const urls: string[] = [];
  globalThis.fetch = async (input) => {
    urls.push(String(input));
    return new Response(JSON.stringify({ text: 'From the webhook' }));
  };
  town.join();
  town.talkTo('Nova');
  await town.until(() => false, 30_000);
  expect(town.linesOf('Nova')).toHaveLength(1);
  town.say('Hi');
  expect(await town.until(() => town.linesOf('Nova').length === 2)).toBe(true);
  town.respond('leaveConversation');
  await town.until(() => false, 5_000);
  expect(town.agent('Nova').toRemember).toBeUndefined();
  expect(urls).toEqual(['https://nova.test/', 'https://nova.test/']);
});

test('no task starts while the human stays silent, and Ada leaves after 10 minutes', async () => {
  const town = new Town(['Ada', 'Josh']);
  await greeted(town);
  await town.until(() => false, 30_000);
  expect(town.linesOf('Ada')).toEqual([GREETING]);
  expect(town.phases).toEqual(['none']);

  town.now += 10 * 60_000;
  expect(await town.until(() => town.game.world.conversations.size === 0)).toBe(true);
  expect(town.linesOf('Ada')).toEqual([GREETING, 'I have to go. Talk later!']);
  expect(town.phases).toEqual(['none']);
  expect(town.fetches).toEqual([]);
});

test('with nobody to consult, the task ends', async () => {
  const town = new Town(['Ada']);
  await greeted(town);
  town.say(TASK);
  expect(await town.until(() => !!town.agent('Ada').activeTask)).toBe(true);
  expect(await town.until(() => !town.agent('Ada').activeTask)).toBe(true);
  await town.until(() => false, 10_000);
  expect(town.phases).toEqual(['none', 'working', 'none']);
});

test('a managed agent answers a human through the Claude API, not the script', async () => {
  const town = new Town([]);
  town.game.handleInput(town.now, 'createCustomAgent', {
    name: 'Nova',
    character: 'f2',
    identity: 'Claude Managed Agent',
    plan: 'Respond via external brain.',
    type: 'managed',
    managedAgentId: 'agent_fake',
  });
  town.join();
  town.talkTo('Nova');
  expect(await town.until(() => town.linesOf('Nova').length === 1)).toBe(true);
  town.say(TASK);
  expect(await town.until(() => town.linesOf('Nova').length === 2)).toBe(true);
  expect(town.linesOf('Nova')).toEqual(['A real reply', 'A real reply']);
  expect(town.agent('Nova').activeTask).toBeUndefined();
  expect(town.fetches.map((f) => f.url)).toContain('https://api.anthropic.com/v1/agents/agent_fake');
});

test('two people can join with different tokens, the same token cannot join twice', () => {
  const town = new Town(['Ada']);
  town.join('token-a');
  town.join('token-b');
  const humans = [...town.game.world.players.values()].filter((p) => p.human);
  expect(humans.map((p) => p.human)).toEqual(['token-a', 'token-b']);
  expect(new Set(humans.map((p) => p.id)).size).toBe(2);
  expect(() => town.join('token-a')).toThrow('You are already in this game!');
});
