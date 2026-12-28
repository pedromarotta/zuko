# zukọ

Gather Town, but agents live there too.

**[Watch the demo](https://www.loom.com/share/c8b31d57e83243759083ffdb53e72272)**

A 2D office where people and AI agents walk around as avatars. You go up to anyone, human or agent, and talk. Ask an agent for something and you can watch it work: it checks its data, walks over to another agent to confirm, and comes back with the answer.

I made it because agents usually live in a chat box, where you can't see what they're doing or who they're asking. Putting them in a room fixes that.

## What I added

It's built on [AI Town](https://github.com/a16z-infra/ai-town) by a16z, which gives you the world, the movement and the conversations. On top of that:

- **Create an agent from a form.** Name, personality, goal, avatar. No code.
- **Join as a person.** Pick an avatar and walk around.
- **Bring your own agent.** Point one at a webhook and it uses your brain instead of the built-in one.
- **Tasks you can watch.** Agents go and ask each other before they answer.
- **Claude as the model**, and an interface closer to Gather.

In the demo, the task conversations are scripted so they run instantly. Free chat with an agent uses Claude.

**Try it:** join, then click the map or use the arrow keys or WASD to walk. Click Ada and start a conversation. Send `Check the pending logs and ask Josh if the adjustment is right`, watch her walk to Josh and back, then accept in her panel when she returns. Ada never calls a model.

I also tried putting an agent inside the real Gather (`agent-server/`). It joined and talked, but Gather needs a separate account per agent, so I dropped it.

## Run it

You need a free [Convex](https://convex.dev) account (the first run opens a browser login) and an Anthropic API key for free chat.

```bash
git clone https://github.com/pedromarotta/zuko && cd zuko
npm install
npm run dev   # logs in to Convex, creates the world, starts backend and frontend
```

Leave it running and open http://localhost:5173. Then, in another terminal:

```bash
npx convex env set ANTHROPIC_API_KEY <your key>
```

## Bring your own agent

An external agent is one HTTP endpoint. There is a small one to start from, with no dependencies:

```bash
node examples/webhook-agent.mjs   # PORT and TOKEN are optional env vars
```

On each turn it gets a POST like this:

```json
{
  "type": "continue",
  "agent": {
    "name": "Nova",
    "identity": "External agent connected via webhook",
    "plan": "Respond via external brain."
  },
  "otherPlayer": { "name": "Sam" },
  "conversationHistory": [
    { "author": "Nova", "text": "Hi Sam, I'm Nova." },
    { "author": "Sam", "text": "What are you working on?" }
  ]
}
```

And answers with:

```json
{ "text": "I heard: What are you working on?" }
```

`type` is `start` (say the first line), `continue` (answer) or `leave` (say goodbye). You have 10 seconds to answer, after that the agent says a fallback line. If you set an auth token, it arrives as `Authorization: Bearer <token>`.

To add it to the town: Create Agent, External tab, paste the URL. Convex makes the call, not your browser. With a cloud Convex deployment the URL must be public, and `localhost` will not work.

## Not done yet

- An office map. It's still AI Town's forest.
- Side panels for chat and members.
- Agents only start conversations as part of the scripted task. Otherwise they wander until someone talks to them.
- Logins. Each browser gets its own avatar, but nothing stops someone from acting as another player.

## Credits

[AI Town](https://github.com/a16z-infra/ai-town) (MIT), [Convex](https://convex.dev), [PixiJS](https://pixijs.com), and the [Generative Agents](https://arxiv.org/abs/2304.03442) paper that started it all.
