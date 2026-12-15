import type { AiProviderName } from '../config.js';
import { config } from '../config.js';

export interface LlmJsonCompletionParams {
  systemPrompt: string;
  userPrompt: string;
}

export interface LlmJsonCompletionResult {
  rawJson: unknown;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  model: string;
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  return JSON.parse(candidate);
}

export async function callStructuredLlm(
  provider: Exclude<AiProviderName, 'mock'>,
  params: LlmJsonCompletionParams,
): Promise<LlmJsonCompletionResult> {
  const inputTokens = Math.ceil((params.systemPrompt.length + params.userPrompt.length) / 4);

  if (provider === 'openai') {
    if (!config.openai.apiKey) {
      throw new Error('OPENAI_API_KEY is not configured. Set it in .env or switch AI_PROVIDER=mock.');
    }

    const response = await fetch(`${config.openai.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.openai.apiKey}`,
      },
      body: JSON.stringify({
        model: config.openai.model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`OpenAI API error (${response.status}): ${errText.slice(0, 300)}`);
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const content = payload.choices?.[0]?.message?.content ?? '';
    if (!content) {
      throw new Error('OpenAI returned an empty completion.');
    }

    return {
      rawJson: extractJsonObject(content),
      estimatedInputTokens: payload.usage?.prompt_tokens ?? inputTokens,
      estimatedOutputTokens: payload.usage?.completion_tokens ?? Math.ceil(content.length / 4),
      model: config.openai.model,
    };
  }

  // Gemini REST API
  if (!config.gemini.apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Set it in .env or switch AI_PROVIDER=mock.');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.gemini.model,
  )}:generateContent?key=${encodeURIComponent(config.gemini.apiKey)}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: params.systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini API error (${response.status}): ${errText.slice(0, 300)}`);
  }

  const payload = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };
  const content = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  if (!content) {
    throw new Error('Gemini returned an empty completion.');
  }

  return {
    rawJson: extractJsonObject(content),
    estimatedInputTokens: payload.usageMetadata?.promptTokenCount ?? inputTokens,
    estimatedOutputTokens: payload.usageMetadata?.candidatesTokenCount ?? Math.ceil(content.length / 4),
    model: config.gemini.model,
  };
}
