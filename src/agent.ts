/**
 * or-agent/src/agent.ts — SSE client for penny-brain POST /v1/agent/run?stream=true
 *
 * All agentic logic (tool execution, multi-step loop, model routing) lives in Rust.
 * This module streams SSE events from penny-brain and re-emits them as typed JS events.
 */

import { EventEmitter } from 'eventemitter3';

// ── Types ─────────────────────────────────────────────────────────────

export interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface StreamableOutputItem {
  type: string;
  [key: string]: unknown;
}

export interface AgentEvents {
  'message:user': (message: Message) => void;
  'message:assistant': (message: Message) => void;
  'item:update': (item: StreamableOutputItem) => void;
  'stream:start': () => void;
  'stream:delta': (delta: string, accumulated: string) => void;
  'stream:end': (fullText: string) => void;
  'tool:call': (name: string, args: unknown) => void;
  'tool:result': (name: string, result: unknown) => void;
  'reasoning:update': (text: string) => void;
  'error': (error: Error) => void;
  'thinking:start': () => void;
  'thinking:end': () => void;
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

export interface AgentConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  instructions?: string;
  tools?: ToolDefinition[];
  maxSteps?: number;
}

// ── Agent class ──────────────────────────────────────────────────────

export class Agent extends EventEmitter<AgentEvents> {
  private messages: Message[] = [];
  private config: Required<Omit<AgentConfig, 'apiKey'>> & { apiKey?: string };

  constructor(config: AgentConfig) {
    super();
    this.config = {
      apiKey: config.apiKey,
      baseUrl: config.baseUrl ?? (process.env.PENNY_BRAIN_URL ?? 'http://localhost:8000'),
      model: config.model ?? (process.env.OPENROUTER_MODEL ?? 'openrouter/auto'),
      instructions: config.instructions ?? 'You are a helpful assistant.',
      tools: config.tools ?? [],
      maxSteps: config.maxSteps ?? 10,
    };
  }

  getMessages(): Message[] {
    return [...this.messages];
  }

  clearHistory(): void {
    this.messages = [];
  }

  setInstructions(instructions: string): void {
    this.config.instructions = instructions;
  }

  addTool(newTool: ToolDefinition): void {
    this.config.tools.push(newTool);
  }

  /**
   * Send a message and stream the SSE response from penny-brain.
   * Returns the final assistant text.
   */
  async send(content: string): Promise<string> {
    const userMessage: Message = { role: 'user', content };
    this.messages.push(userMessage);
    this.emit('message:user', userMessage);
    this.emit('thinking:start');
    this.emit('stream:start');

    let accumulated = '';

    try {
      const body = JSON.stringify({
        message: content,
        instructions: this.config.instructions,
        model: this.config.model,
        max_steps: this.config.maxSteps,
      });

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      };
      if (this.config.apiKey) {
        headers['Authorization'] = `Bearer ${this.config.apiKey}`;
      }

      const resp = await fetch(`${this.config.baseUrl}/v1/agent/run?stream=true`, {
        method: 'POST',
        headers,
        body,
      });

      if (!resp.ok || !resp.body) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`penny-brain /v1/agent/run ${resp.status}: ${errText}`);
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let currentEventType = '';

      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });

        const lines = buf.split('\n');
        // Keep the last incomplete line in the buffer
        buf = lines.pop() ?? '';

        for (const raw of lines) {
          const line = raw.trimEnd();
          if (line.startsWith('event:')) {
            currentEventType = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            const data = line.slice(5).trim();
            const delta = this.handleSseEvent(currentEventType, data);
            if (delta) {
              accumulated += delta;
              this.emit('stream:delta', delta, accumulated);
            }
          } else if (line === '') {
            // blank line = end of one SSE event block; reset event type
            currentEventType = '';
          }
        }
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.emit('error', error);
      this.emit('thinking:end');
      throw error;
    }

    this.emit('stream:end', accumulated);
    const assistantMessage: Message = { role: 'assistant', content: accumulated };
    this.messages.push(assistantMessage);
    this.emit('message:assistant', assistantMessage);
    this.emit('thinking:end');

    return accumulated;
  }

  /**
   * Parse and dispatch a single SSE event.
   * Returns the delta text if this is a `delta` event, otherwise empty string.
   */
  private handleSseEvent(eventType: string, data: string): string {
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return '';
    }

    switch (eventType) {
      case 'delta': {
        return (payload['text'] as string) ?? '';
      }
      case 'tool_call': {
        const name = (payload['name'] as string) ?? '';
        const args = payload['args'] ?? {};
        this.emit('tool:call', name, args);
        break;
      }
      case 'tool_result': {
        const name = (payload['name'] as string) ?? '';
        const result = payload['result'] ?? {};
        this.emit('tool:result', name, result);
        break;
      }
      case 'thinking': {
        const text = (payload['text'] as string) ?? '';
        if (text) this.emit('reasoning:update', text);
        break;
      }
      case 'done': {
        // Final event — informational; consumers can listen to 'stream:end' instead.
        break;
      }
      case 'error': {
        const msg = (payload['error'] as string) ?? 'unknown server error';
        this.emit('error', new Error(msg));
        break;
      }
    }
    return '';
  }

  /**
   * Non-streaming variant — calls stream=false endpoint for programmatic use.
   */
  async sendSync(content: string): Promise<string> {
    const userMessage: Message = { role: 'user', content };
    this.messages.push(userMessage);
    this.emit('message:user', userMessage);

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.config.apiKey) {
      headers['Authorization'] = `Bearer ${this.config.apiKey}`;
    }

    const resp = await fetch(`${this.config.baseUrl}/v1/agent/run`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message: content,
        instructions: this.config.instructions,
        model: this.config.model,
        max_steps: this.config.maxSteps,
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`penny-brain /v1/agent/run ${resp.status}: ${errText}`);
    }

    const data = (await resp.json()) as { text: string };
    const fullText = data.text ?? '';

    const assistantMessage: Message = { role: 'assistant', content: fullText };
    this.messages.push(assistantMessage);
    this.emit('message:assistant', assistantMessage);

    return fullText;
  }
}

export function createAgent(config: AgentConfig): Agent {
  return new Agent(config);
}
