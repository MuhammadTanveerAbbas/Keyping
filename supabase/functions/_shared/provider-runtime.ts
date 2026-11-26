import { type ChatMessage, type RateLimitInfo, type StructuredApiError, type TokenUsage } from "./api-contract.ts";
import { isChatProvider, type ProviderId } from "./provider-contract.ts";
import { getRateLimitInfo } from "../test-api-key/providers.ts";
import { fetchWithRetry } from "./retry.ts";

// Binding byte caps for provider traffic. Prompts and responses are measured
// in bytes, not characters, so multi byte content cannot slip past a limit.
export const MAX_PROMPT_BYTES = 32768;
export const MAX_RESPONSE_BYTES = 65536;

const PROVIDER_TIMEOUT_MS = 8000;
const ANTHROPIC_MAX_TOKENS = 1024;
const EMPTY_TOKEN_USAGE: TokenUsage = {};

const RETRY_OPTIONS = {
  timeoutMs: PROVIDER_TIMEOUT_MS,
  maxRetries: 1,
  baseDelayMs: 200,
  maxDelayMs: 1000,
};

// Static per-provider allowlist of model id prefixes. Chat and benchmark
// calls check the requested model here instead of calling the provider's
// models endpoint, which would be an uncharged provider call on every turn.
// Prefixes cover published model families, so a newly released id in an
// existing family keeps working. To add a new family, append its id prefix to
// that provider's list below. The model is still encoded in the request URL,
// so a crafted suffix cannot escape its path segment even when it passes a
// prefix check.
export const MODEL_ALLOWLIST: Readonly<Partial<Record<ProviderId, readonly string[]>>> = {
  openai: ["gpt-", "chatgpt-", "o1", "o3", "o4", "ft:"],
  anthropic: ["claude-"],
  groq: [
    "llama-", "llama3-", "meta-llama/", "mixtral-", "mistral-", "gemma-",
    "deepseek-", "qwen-", "qwen/", "openai/", "moonshotai/", "minimaxai/",
    "canopylabs/", "meta-models/", "allam-",
  ],
  gemini: ["gemini-", "gemma-"],
};

function isAllowedModel(provider: ProviderId, model: string): boolean {
  const prefixes = MODEL_ALLOWLIST[provider];
  return Boolean(prefixes?.some((prefix) => model.startsWith(prefix)));
}

type ChatEndpoint = {
  modelsUrl: string;
  chatUrl: (model: string) => string;
  headers: (apiKey: string) => Record<string, string>;
};

// Hardcoded provider endpoints only. No caller supplied URL ever reaches a
// provider here, which keeps the SSRF surface closed for chat and model calls.
const CHAT_ENDPOINTS: Partial<Record<ProviderId, ChatEndpoint>> = {
  openai: {
    modelsUrl: "https://api.openai.com/v1/models",
    chatUrl: () => "https://api.openai.com/v1/chat/completions",
    headers: (apiKey) => ({
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "User-Agent": "KeyPing/1.0",
    }),
  },
  anthropic: {
    modelsUrl: "https://api.anthropic.com/v1/models",
    chatUrl: () => "https://api.anthropic.com/v1/messages",
    headers: (apiKey) => ({
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
      "User-Agent": "KeyPing/1.0",
    }),
  },
  groq: {
    modelsUrl: "https://api.groq.com/openai/v1/models",
    chatUrl: () => "https://api.groq.com/openai/v1/chat/completions",
    headers: (apiKey) => ({
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "User-Agent": "KeyPing/1.0",
    }),
  },
  gemini: {
    modelsUrl: "https://generativelanguage.googleapis.com/v1beta/models",
    chatUrl: (model) => `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    headers: (apiKey) => ({
      "x-goog-api-key": apiKey,
      "Content-Type": "application/json",
      "User-Agent": "KeyPing/1.0",
    }),
  },
};

function assertChatProvider(provider: ProviderId): void {
  if (!isChatProvider(provider)) {
    throw new Error(`Chat is not supported for provider ${provider}`);
  }
}

function countBytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function promptByteLength(messages: ChatMessage[]): number {
  return messages.reduce((total, message) => total + countBytes(message.content), 0);
}

async function readResponseText(response: Response): Promise<string> {
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
    throw new Error("Provider response exceeded the maximum allowed size");
  }
  return text;
}

async function readJsonPayload(response: Response): Promise<Record<string, unknown>> {
  const text = await readResponseText(response);
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error("Provider returned an unreadable response");
  }
  return (typeof payload === "object" && payload !== null ? payload : {}) as Record<
    string,
    unknown
  >;
}

function toOptionalInt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function parseTokenUsage(
  provider: ProviderId,
  payload: Record<string, unknown>,
): TokenUsage {
  if (provider === "anthropic") {
    const usage = payload.usage as
      | {
        input_tokens?: unknown;
        output_tokens?: unknown;
        total_tokens?: unknown;
      }
      | undefined;
    return {
      promptTokens: toOptionalInt(usage?.input_tokens),
      completionTokens: toOptionalInt(usage?.output_tokens),
      totalTokens: toOptionalInt(usage?.total_tokens),
    };
  }
  if (provider === "gemini") {
    const usageMetadata = payload.usageMetadata as
      | {
        promptTokenCount?: unknown;
        candidatesTokenCount?: unknown;
        totalTokenCount?: unknown;
      }
      | undefined;
    return {
      promptTokens: toOptionalInt(usageMetadata?.promptTokenCount),
      completionTokens: toOptionalInt(usageMetadata?.candidatesTokenCount),
      totalTokens: toOptionalInt(usageMetadata?.totalTokenCount),
    };
  }
  const usage = payload.usage as
    | {
      prompt_tokens?: unknown;
      completion_tokens?: unknown;
      total_tokens?: unknown;
    }
    | undefined;
  return {
    promptTokens: toOptionalInt(usage?.prompt_tokens),
    completionTokens: toOptionalInt(usage?.completion_tokens),
    totalTokens: toOptionalInt(usage?.total_tokens),
  };
}

function extractTextFromPayload(
  provider: ProviderId,
  payload: Record<string, unknown>,
): string {
  if (provider === "anthropic") {
    const content = Array.isArray(payload.content)
      ? payload.content as Array<{ type?: unknown; text?: unknown }>
      : [];
    return content
      .filter((block) => block?.type === "text")
      .map((block) => (typeof block?.text === "string" ? block.text : ""))
      .join("");
  }
  if (provider === "gemini") {
    const candidates = Array.isArray(payload.candidates)
      ? payload.candidates as Array<{
        content?: { parts?: Array<{ text?: unknown }> };
      }>
      : [];
    return candidates
      .map((candidate) =>
        (candidate?.content?.parts ?? [])
          .map((part) => (typeof part?.text === "string" ? part.text : ""))
          .join("")
      )
      .join("");
  }
  const choices = Array.isArray(payload.choices)
    ? payload.choices as Array<{ message?: { content?: unknown } }>
    : [];
  const content = choices[0]?.message?.content;
  return typeof content === "string" ? content : "";
}

function extractModelIds(
  provider: ProviderId,
  payload: Record<string, unknown>,
): string[] {
  const ids: string[] = [];
  const pushId = (value: unknown): void => {
    if (typeof value === "string" && value.length > 0) ids.push(value);
  };
  if (provider === "gemini") {
    const models = Array.isArray(payload.models)
      ? payload.models as Array<{ name?: unknown }>
      : [];
    for (const entry of models) {
      if (typeof entry?.name === "string") {
        ids.push(entry.name.replace(/^models\//, ""));
      }
    }
    return ids;
  }
  const data = Array.isArray(payload.data) ? payload.data as Array<{ id?: unknown }> : [];
  for (const entry of data) pushId(entry?.id);
  return ids;
}

function toStructuredError(status: number): StructuredApiError {
  if (status === 429) {
    return { code: "RATE_LIMITED", message: "Provider rate limit reached", retryable: true };
  }
  if (status === 401 || status === 400) {
    return { code: "INVALID_API_KEY", message: "Invalid API key", retryable: false };
  }
  if (status === 403) {
    return { code: "ACCESS_FORBIDDEN", message: "Provider denied the request", retryable: false };
  }
  if (status === 404) {
    return { code: "INVALID_MODEL", message: "Unknown model", retryable: false };
  }
  if (status >= 500) {
    return { code: "PROVIDER_UNAVAILABLE", message: `Provider returned HTTP ${status}`, retryable: true };
  }
  return { code: "PROVIDER_REJECTED", message: `Provider returned HTTP ${status}`, retryable: false };
}

function buildChatBody(
  provider: ProviderId,
  model: string,
  messages: ChatMessage[],
): Record<string, unknown> {
  if (provider === "anthropic") {
    return {
      model,
      max_tokens: ANTHROPIC_MAX_TOKENS,
      stream: false,
      messages: messages.map((message) => ({
        role: message.role,
        content: message.content,
      })),
    };
  }
  if (provider === "gemini") {
    return {
      contents: messages.map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      })),
    };
  }
  return { model, stream: false, messages };
}

export async function listModels(
  provider: ProviderId,
  apiKey: string,
): Promise<{ models: string[]; rateLimit?: RateLimitInfo }> {
  assertChatProvider(provider);
  const endpoint = CHAT_ENDPOINTS[provider];
  if (!endpoint) {
    throw new Error(`Chat is not supported for provider ${provider}`);
  }

  const response = await fetchWithRetry(endpoint.modelsUrl, {
    method: "GET",
    headers: endpoint.headers(apiKey),
    redirect: "error",
  }, RETRY_OPTIONS);

  const rateLimit = getRateLimitInfo(response);
  if (!response.ok) {
    throw new Error(`Provider returned HTTP ${response.status}`);
  }

  const models = extractModelIds(provider, await readJsonPayload(response));
  return { models, rateLimit };
}

export async function chatCompletion(
  provider: ProviderId,
  apiKey: string,
  model: string,
  messages: ChatMessage[],
): Promise<{
  text: string;
  usage: TokenUsage;
  latencyMs: number;
  rateLimit?: RateLimitInfo;
  error?: StructuredApiError;
}> {
  assertChatProvider(provider);
  const endpoint = CHAT_ENDPOINTS[provider];
  if (!endpoint) {
    throw new Error(`Chat is not supported for provider ${provider}`);
  }
  if (!model.trim()) {
    throw new Error("A model id is required");
  }
  const promptBytes = promptByteLength(messages);
  if (promptBytes > MAX_PROMPT_BYTES) {
    throw new Error("Prompt exceeds the maximum allowed size");
  }
  if (!isAllowedModel(provider, model.trim())) {
    throw new Error("Unknown model");
  }

  const startedAt = Date.now();
  const response = await fetchWithRetry(endpoint.chatUrl(model), {
    method: "POST",
    headers: endpoint.headers(apiKey),
    body: JSON.stringify(buildChatBody(provider, model, messages)),
    redirect: "error",
  }, RETRY_OPTIONS);
  const latencyMs = Date.now() - startedAt;
  const rateLimit = getRateLimitInfo(response);

  const error = response.ok ? undefined : toStructuredError(response.status);
  if (!response.ok && error) {
    if (error.code === "INVALID_MODEL") {
      // A rejected model id is a caller problem, not a provider outage, so it
      // is raised instead of returned as a runtime failure.
      throw new Error(error.message);
    }
    return { text: "", usage: EMPTY_TOKEN_USAGE, latencyMs, rateLimit, error };
  }

  const payload = await readJsonPayload(response);
  return {
    text: extractTextFromPayload(provider, payload),
    usage: parseTokenUsage(provider, payload),
    latencyMs,
    rateLimit,
  };
}
