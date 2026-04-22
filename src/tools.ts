/**
 * or-agent/src/tools.ts — tool descriptors for penny-brain
 *
 * Tool execution happens in Rust (penny-brain/src/agent.rs).
 * These definitions are kept for documentation / reference only.
 * They are passed through AgentConfig.tools but ignored by the client.
 */

import type { ToolDefinition } from './agent.js';

export const timeTool: ToolDefinition = {
  type: 'function',
  function: {
    name: 'get_current_time',
    description: 'Get the current date and time, optionally in a specific timezone.',
    parameters: {
      type: 'object',
      properties: {
        timezone: {
          type: 'string',
          description: 'IANA timezone name, e.g. "UTC", "America/New_York"',
        },
      },
      required: [],
    },
  },
};

export const calculatorTool: ToolDefinition = {
  type: 'function',
  function: {
    name: 'calculate',
    description: 'Evaluate a mathematical expression using basic arithmetic.',
    parameters: {
      type: 'object',
      properties: {
        expression: {
          type: 'string',
          description: 'Arithmetic expression, e.g. "2 + 2", "(3 + 4) * 5"',
        },
      },
      required: ['expression'],
    },
  },
};

export const defaultTools: ToolDefinition[] = [timeTool, calculatorTool];
