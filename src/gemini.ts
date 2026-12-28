import { z } from 'zod';
import type { Llm } from './llm.js';

const THINKING_LEVEL = { low: 'LOW', medium: 'MEDIUM', high: 'HIGH' } as const;

interface GeminiResponse {
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: object;
  modelVersion?: string;
  responseId?: string;
}

export function geminiLlm(apiKey: string, model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'): Llm {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  return {
    model,
    async run({ stage, system, input, schema, effort }, log) {
      const started = Date.now();
      const { $schema, ...jsonSchema } = z.toJSONSchema(schema);
      const body = JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(input) }] }],
        generationConfig: {
          maxOutputTokens: 16_000,
          thinkingConfig: { thinkingLevel: THINKING_LEVEL[effort] },
          responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: jsonSchema } },
        },
      });
      const send = () =>
        fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body,
          signal: AbortSignal.timeout(90_000),
        });

      let res = await send();
      // One retry, as with the Anthropic client. The free tier answers 429 when a limit is hit.
      if (res.status === 429 || res.status >= 500) {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        res = await send();
      }
      if (!res.ok) {
        // Only the status goes into the error: an error body can echo the request, which holds log text.
        throw new Error(`model stage "${stage}" failed: Gemini HTTP ${res.status}`);
      }

      const data = (await res.json()) as GeminiResponse;
      const candidate = data.candidates?.[0];
      const stopReason = candidate?.finishReason ?? data.promptFeedback?.blockReason;
      log.info(
        { stage, model: data.modelVersion, stopReason, usage: data.usageMetadata, ms: Date.now() - started, geminiResponseId: data.responseId },
        'model call finished',
      );

      const text = candidate?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join('');
      if (stopReason !== 'STOP' || !text) {
        throw new Error(`model stage "${stage}" gave no usable output (stop_reason: ${stopReason})`);
      }
      try {
        return schema.parse(JSON.parse(text));
      } catch {
        // Parse errors quote the model output, so they are not passed on to the logs.
        throw new Error(`model stage "${stage}" returned output that does not match the schema`);
      }
    },
  };
}
