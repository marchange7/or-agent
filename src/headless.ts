import 'dotenv/config';
import { createAgent } from './agent.js';
import { defaultTools } from './tools.js';

async function main() {
  const agent = createAgent({
    apiKey: process.env.OPENROUTER_API_KEY!,
    model: process.env.OPENROUTER_MODEL ?? 'openrouter/free',
    instructions: 'You are a helpful assistant with access to tools. Be concise.',
    tools: defaultTools,
  });

  agent.on('thinking:start', () => process.stderr.write('\n[thinking...]\n'));
  agent.on('tool:call', (name, args) => process.stderr.write(`[tool: ${name}] ${JSON.stringify(args)}\n`));
  agent.on('stream:delta', (delta) => process.stdout.write(delta));
  agent.on('stream:end', () => process.stdout.write('\n'));
  agent.on('error', (err) => process.stderr.write(`[error] ${err.message}\n`));

  const readline = await import('readline');
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });

  process.stderr.write('or-agent ready (Ctrl+C to exit)\n\n');

  const prompt = () => {
    rl.question('You: ', async (input) => {
      if (!input.trim()) { prompt(); return; }
      await agent.send(input).catch(() => {});
      prompt();
    });
  };

  prompt();
}

main().catch(console.error);
