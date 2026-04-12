import { tool } from '@openrouter/sdk/lib/tool.js';
import { z } from 'zod';

export const timeTool = tool({
  name: 'get_current_time',
  description: 'Get the current date and time',
  inputSchema: z.object({
    timezone: z.string().optional().describe('Timezone (e.g., "UTC", "America/New_York")'),
  }),
  execute: async ({ timezone }) => ({
    time: new Date().toLocaleString('en-US', { timeZone: timezone || 'UTC' }),
    timezone: timezone || 'UTC',
  }),
});

export const calculatorTool = tool({
  name: 'calculate',
  description: 'Perform mathematical calculations',
  inputSchema: z.object({
    expression: z.string().describe('Math expression (e.g., "2 + 2", "sqrt(16)")'),
  }),
  execute: async ({ expression }) => {
    const sanitized = expression.replace(/[^0-9+\-*/().\s]/g, '');
    const result = Function(`"use strict"; return (${sanitized})`)();
    return { expression, result };
  },
});

export const fetchModelsTool = tool({
  name: 'list_models',
  description: 'List available OpenRouter models, optionally filtered by author, price, or context length',
  inputSchema: z.object({
    author: z.string().optional().describe('Provider prefix, e.g. "anthropic", "google", "meta-llama"'),
    free_only: z.boolean().optional().describe('Only return free models (price = 0)'),
    min_context: z.number().optional().describe('Minimum context length in tokens'),
  }),
  execute: async ({ author, free_only, min_context }) => {
    const res = await fetch('https://openrouter.ai/api/v1/models');
    const data = (await res.json()) as {
      data: Array<{
        id: string;
        name: string;
        context_length: number;
        pricing: { prompt: string; completion: string };
      }>;
    };
    let models = data.data;
    if (author) models = models.filter((m) => m.id.startsWith(author + '/'));
    if (free_only) models = models.filter((m) => parseFloat(m.pricing.prompt) === 0);
    if (min_context) models = models.filter((m) => m.context_length >= min_context);
    return models.slice(0, 20).map((m) => ({
      id: m.id,
      name: m.name,
      context: m.context_length,
      prompt_price: m.pricing.prompt,
      completion_price: m.pricing.completion,
    }));
  },
});

export const defaultTools = [timeTool, calculatorTool, fetchModelsTool];
