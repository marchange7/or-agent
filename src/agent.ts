import { OpenRouter } from '@openrouter/sdk';
import { EventEmitter } from 'eventemitter3';

// Message types
export interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

// Tool definition
export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => Promise<unknown>;
}

// Agent events
export interface AgentEvents {
  'message:user': (message: Message) => void;
  'message:assistant': (message: Message) => void;
  'stream:start': () => void;
  'stream:delta': (delta: string, accumulated: string) => void;
  'stream:end': (fullText: string) => void;
  'tool:call': (name: string, args: unknown) => void;
  'tool:result': (name: string, result: unknown) => void;
  'error': (error: Error) => void;
  'thinking:start': () => void;
  'thinking:end': () => void;
}

// Agent configuration
export interface AgentConfig {
  apiKey: string;
  model?: string;
  instructions?: string;
  tools?: ToolDef[];
  maxSteps?: number;
}

export class Agent extends EventEmitter<AgentEvents> {
  private client: OpenRouter;
  private messages: Array<Record<string, unknown>> = [];
  private config: Required<Omit<AgentConfig, 'apiKey'>> & { apiKey: string };

  constructor(config: AgentConfig) {
    super();
    this.client = new OpenRouter({ apiKey: config.apiKey });
    this.config = {
      apiKey: config.apiKey,
      model: config.model ?? 'openrouter/free',
      instructions: config.instructions ?? 'You are a helpful assistant.',
      tools: config.tools ?? [],
      maxSteps: config.maxSteps ?? 5,
    };
  }

  getMessages(): Message[] {
    return this.messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: String(m.content ?? '') }));
  }

  clearHistory(): void {
    this.messages = [];
  }

  setInstructions(instructions: string): void {
    this.config.instructions = instructions;
  }

  addTool(tool: ToolDef): void {
    this.config.tools.push(tool);
  }

  private allMessages() {
    return [{ role: 'system', content: this.config.instructions }, ...this.messages];
  }

  private toolsSchema() {
    if (!this.config.tools.length) return undefined;
    return this.config.tools.map((t) => ({
      type: 'function' as const,
      function: { name: t.name, description: t.description, parameters: t.parameters },
    }));
  }

  // Send with streaming + agentic tool loop
  async send(content: string): Promise<string> {
    this.messages.push({ role: 'user', content });
    this.emit('message:user', { role: 'user', content });
    this.emit('thinking:start');
    this.emit('stream:start');

    let fullText = '';
    let steps = 0;

    try {
      while (steps < this.config.maxSteps) {
        steps++;
        const tools = this.toolsSchema();

        const response = await this.client.chat.send({
          chatRequest: {
            model: this.config.model,
            messages: this.allMessages() as any,
            ...(tools ? { tools, tool_choice: 'auto' } : {}),
            stream: true,
          },
        });

        // EventStream response
        let accumulated = '';
        const toolCalls: Array<{ id: string; name: string; args: string }> = [];

        if (Symbol.asyncIterator in (response as any)) {
          for await (const chunk of response as any) {
            const delta = chunk?.data?.choices?.[0]?.delta ?? chunk?.choices?.[0]?.delta;
            if (!delta) continue;

            if (delta.content) {
              accumulated += delta.content;
              this.emit('stream:delta', delta.content, accumulated);
            }

            if (delta.tool_calls) {
              for (const tc of delta.tool_calls) {
                const idx = tc.index ?? 0;
                if (!toolCalls[idx]) toolCalls[idx] = { id: tc.id ?? '', name: tc.function?.name ?? '', args: '' };
                if (tc.function?.name) toolCalls[idx].name = tc.function.name;
                if (tc.function?.arguments) toolCalls[idx].args += tc.function.arguments;
              }
            }
          }
        } else {
          // Non-streaming fallback
          const r = response as any;
          accumulated = r?.choices?.[0]?.message?.content ?? '';
        }

        if (!toolCalls.length) {
          fullText = accumulated;
          break;
        }

        // Push assistant turn with tool calls
        this.messages.push({
          role: 'assistant',
          content: accumulated || null,
          tool_calls: toolCalls.map((tc) => ({
            id: tc.id, type: 'function',
            function: { name: tc.name, arguments: tc.args },
          })),
        });

        // Execute tools, push results
        for (const tc of toolCalls) {
          let args: Record<string, unknown> = {};
          try { args = JSON.parse(tc.args); } catch {}
          this.emit('tool:call', tc.name, args);

          const toolDef = this.config.tools.find((t) => t.name === tc.name);
          let result: unknown = { error: `Tool '${tc.name}' not found` };
          if (toolDef) {
            try { result = await toolDef.execute(args); } catch (e) { result = { error: String(e) }; }
          }

          this.emit('tool:result', tc.name, result);
          this.messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(result) });
        }
      }

      this.emit('stream:end', fullText);
      this.messages.push({ role: 'assistant', content: fullText });
      this.emit('message:assistant', { role: 'assistant', content: fullText });
      return fullText;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.emit('error', error);
      throw error;
    } finally {
      this.emit('thinking:end');
    }
  }

  // Send without streaming
  async sendSync(content: string): Promise<string> {
    this.messages.push({ role: 'user', content });
    this.emit('message:user', { role: 'user', content });

    try {
      const response = await this.client.chat.send({
        chatRequest: {
          model: this.config.model,
          messages: this.allMessages() as any,
          stream: false,
        },
      });

      const r = response as any;
      const fullText = r?.choices?.[0]?.message?.content ?? '';
      this.messages.push({ role: 'assistant', content: fullText });
      this.emit('message:assistant', { role: 'assistant', content: fullText });
      return fullText;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.emit('error', error);
      throw error;
    }
  }
}

export function createAgent(config: AgentConfig): Agent {
  return new Agent(config);
}
