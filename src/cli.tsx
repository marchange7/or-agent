import 'dotenv/config';
import React, { useState, useEffect, useCallback } from 'react';
import { render, Box, Text, useInput, useApp } from 'ink';
import { createAgent, type Agent, type Message } from './agent.js';
import { defaultTools } from './tools.js';

const agent = createAgent({
  apiKey: process.env.OPENROUTER_API_KEY!,
  model: process.env.OPENROUTER_MODEL ?? 'openrouter/auto',
  instructions: 'You are a helpful assistant. Be concise.',
  tools: defaultTools,
});

function ChatMessage({ message }: { message: Message }) {
  const isUser = message.role === 'user';
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text bold color={isUser ? 'cyan' : 'green'}>
        {isUser ? '▶ You' : '◀ Assistant'}
      </Text>
      <Text wrap="wrap">{message.content}</Text>
    </Box>
  );
}

function InputField({
  value,
  onChange,
  onSubmit,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  disabled: boolean;
}) {
  useInput((input, key) => {
    if (disabled) return;
    if (key.return) onSubmit();
    else if (key.backspace || key.delete) onChange(value.slice(0, -1));
    else if (input && !key.ctrl && !key.meta) onChange(value + input);
  });
  return (
    <Box>
      <Text color="yellow">{'> '}</Text>
      <Text>{value}</Text>
      <Text color="gray">{disabled ? ' ···' : '█'}</Text>
    </Box>
  );
}

function App() {
  const { exit } = useApp();
  const [messages, setMessages] = useState<Message[]>([]);
  const [streaming, setStreaming] = useState('');
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [toolActivity, setToolActivity] = useState('');

  useInput((_, key) => { if (key.escape) exit(); });

  useEffect(() => {
    agent.on('thinking:start', () => { setIsLoading(true); setStreaming(''); setToolActivity(''); });
    agent.on('stream:delta', (_, acc) => setStreaming(acc));
    agent.on('tool:call', (name) => setToolActivity(`🔧 ${name}...`));
    agent.on('tool:result', () => setToolActivity(''));
    agent.on('message:assistant', () => {
      setMessages(agent.getMessages());
      setStreaming('');
      setToolActivity('');
      setIsLoading(false);
    });
    agent.on('error', () => setIsLoading(false));
  }, []);

  const sendMessage = useCallback(async () => {
    if (!input.trim() || isLoading) return;
    const text = input.trim();
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    await agent.send(text).catch(() => {});
  }, [input, isLoading]);

  return (
    <Box flexDirection="column" padding={1}>
      <Box marginBottom={1}>
        <Text bold color="magenta">or-agent</Text>
        <Text color="gray"> — {process.env.OPENROUTER_MODEL ?? 'auto'} · Esc to exit</Text>
      </Box>

      <Box flexDirection="column" marginBottom={1}>
        {messages.map((msg, i) => <ChatMessage key={i} message={msg} />)}
        {toolActivity ? <Text color="yellow">{toolActivity}</Text> : null}
        {streaming ? (
          <Box flexDirection="column" marginBottom={1}>
            <Text bold color="green">◀ Assistant</Text>
            <Text wrap="wrap">{streaming}<Text color="gray">▌</Text></Text>
          </Box>
        ) : null}
      </Box>

      <Box borderStyle="single" borderColor="gray" paddingX={1}>
        <InputField value={input} onChange={setInput} onSubmit={sendMessage} disabled={isLoading} />
      </Box>
    </Box>
  );
}

render(<App />);
