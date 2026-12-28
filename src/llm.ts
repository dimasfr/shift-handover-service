import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';

export interface LlmCall<T extends z.ZodType> {
  stage: 'extract' | 'thread' | 'verify';
  system: string;
  input: unknown;
  schema: T;
  effort: 'low' | 'medium' | 'high';
}

export interface Llm {
  model: string;
  run<T extends z.ZodType>(call: LlmCall<T>, log: Log): Promise<z.infer<T>>;
}

export interface Log {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

export function anthropicLlm(model = process.env.ANTHROPIC_MODEL || 'claude-opus-5-6'): Llm {
  const client = new Anthropic({ timeout: 90_000, maxRetries: 1 });
  return {
    model,
    async run({ stage, system, input, schema, effort }, log) {
      const started = Date.now();
      const response = await client.beta.messages.parse({
        model,
        max_tokens: 16_000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system,
        messages: [{ role: 'user', content: JSON.stringify(input) }],
        output_config: { effort, format: betaZodOutputFormat(schema) },
      });
      log.info(
        { stage, model: response.model, stopReason: response.stop_reason, usage: response.usage, ms: Date.now() - started, anthropicRequestId: response._request_id },
        'model call finished',
      );
      if (response.stop_reason !== 'end_turn' || !response.parsed_output) {
        throw new Error(`model stage "${stage}" gave no usable output (stop_reason: ${response.stop_reason})`);
      }
      return response.parsed_output;
    },
  };
}
