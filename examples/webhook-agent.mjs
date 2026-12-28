// A minimal external agent for zukọ. Run: node examples/webhook-agent.mjs
import { createServer } from 'node:http';

const { PORT = 8787, TOKEN } = process.env;

async function reply({ type, agent, otherPlayer, conversationHistory }) {
  // Call your own model or agent here.
  if (type === 'start') return `Hi ${otherPlayer.name}, I'm ${agent.name}.`;
  if (type === 'leave') return `I have to go, ${otherPlayer.name}. Bye!`;
  return `I heard: ${conversationHistory.at(-1).text}`;
}

createServer(async (req, res) => {
  const send = (status, body) =>
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  if (TOKEN && req.headers.authorization !== `Bearer ${TOKEN}`) {
    return send(401, { error: 'Wrong token' });
  }
  try {
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) body += chunk;
    send(200, { text: await reply(JSON.parse(body)) });
  } catch (e) {
    console.error(e.message);
    send(400, { error: 'Bad request' });
  }
}).listen(PORT, () => console.log(`Agent listening on http://localhost:${PORT}`));
