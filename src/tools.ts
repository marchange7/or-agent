import type { ToolDef } from './agent.js';

export const timeTool: ToolDef = {
  name: 'get_current_time',
  description: 'Get the current date and time',
  parameters: {
    type: 'object',
    properties: {
      timezone: { type: 'string', description: 'Timezone (e.g., "UTC", "America/New_York")' },
    },
  },
  execute: async ({ timezone }) => ({
    time: new Date().toLocaleString('en-US', { timeZone: (timezone as string) || 'UTC' }),
    timezone: timezone || 'UTC',
  }),
};

export const calculatorTool: ToolDef = {
  name: 'calculate',
  description: 'Perform mathematical calculations',
  parameters: {
    type: 'object',
    properties: {
      expression: { type: 'string', description: 'Math expression (e.g., "2 + 2", "sqrt(16)")' },
    },
    required: ['expression'],
  },
  execute: async ({ expression }) => {
    const sanitized = (expression as string).replace(/[^0-9+\-*/().\s]/g, '');
    const result = Function(`"use strict"; return (${sanitized})`)();
    return { expression, result };
  },
};

export const fetchModelsTool: ToolDef = {
  name: 'list_models',
  description: 'List available OpenRouter models, optionally filtered by author or price',
  parameters: {
    type: 'object',
    properties: {
      author: { type: 'string', description: 'Filter by provider, e.g. "anthropic", "google", "meta-llama"' },
      free_only: { type: 'boolean', description: 'Only show free models (price = 0)' },
      min_context: { type: 'number', description: 'Minimum context length in tokens' },
    },
  },
  execute: async ({ author, free_only, min_context }) => {
    const res = await fetch('https://openrouter.ai/api/v1/models');
    const data = (await res.json()) as {
      data: Array<{ id: string; name: string; context_length: number; pricing: { prompt: string; completion: string } }>;
    };
    let models = data.data;
    if (author) models = models.filter((m) => m.id.startsWith((author as string) + '/'));
    if (free_only) models = models.filter((m) => parseFloat(m.pricing.prompt) === 0);
    if (min_context) models = models.filter((m) => m.context_length >= (min_context as number));
    return models.slice(0, 20).map((m) => ({
      id: m.id,
      name: m.name,
      context: m.context_length,
      prompt_price: m.pricing.prompt,
      completion_price: m.pricing.completion,
    }));
  },
};

export const defaultTools: ToolDef[] = [timeTool, calculatorTool, fetchModelsTool];
