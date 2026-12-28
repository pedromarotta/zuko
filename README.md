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

I also tried putting an agent inside the real Gather (`agent-server/`). It joined and talked, but Gather needs a separate account per agent, so I dropped it.

## Run it

```bash
npm install
npx convex dev                                   # backend, leave it running
npx convex env set ANTHROPIC_API_KEY <your key>  # in another terminal
npm run dev:frontend                             # http://localhost:5173
```

## Not done yet

- An office map. It's still AI Town's forest.
- Side panels for chat and members.

## Credits

[AI Town](https://github.com/a16z-infra/ai-town) (MIT), [Convex](https://convex.dev), [PixiJS](https://pixijs.com), and the [Generative Agents](https://arxiv.org/abs/2304.03442) paper that started it all.
