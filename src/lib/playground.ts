import type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
} from "../../supabase/functions/_shared/api-contract.ts";
import { isChatProvider, type ProviderId } from "@/lib/providers";

export type ChatSummary = {
  messageCount: number;
  latencyMs: number;
  totalTokens?: number;
};

/**
 * A masked key for display. Short keys are hidden completely so there is no
 * key length at which the full value can be read back from the interface.
 */
export function keyPreview(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length === 0) return "";
  if (trimmed.length <= 4) return "····";
  return `····${trimmed.slice(-4)}`;
}

/**
 * A stable digest of the whole key for the in memory model cache. Only the
 * digest is kept in the ref, the key itself is never stored or logged.
 */
export function keyDigest(key: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Cache identity for a model list, derived from the provider and whole key. */
export function modelCacheKey(provider: ProviderId, key: string): string {
  return `${provider}:${keyDigest(key)}`;
}

/** Builds a chat request and refuses any provider that cannot run a model. */
export function buildChatRequest(
  provider: ProviderId,
  key: string,
  model: string,
  messages: ChatMessage[],
): ChatRequest {
  if (!isChatProvider(provider)) {
    throw new Error("CHAT_UNSUPPORTED");
  }
  return { operation: "chat", provider, apiKey: key, model, messages };
}

/** Aggregates one chat run into the figures shown in the response readout. */
export function summarizeChat(
  messages: ChatMessage[],
  response: ChatResponse,
): ChatSummary {
  const summary: ChatSummary = {
    messageCount: messages.length,
    latencyMs: response.latencyMs,
  };
  if (response.usage.totalTokens !== undefined) {
    summary.totalTokens = response.usage.totalTokens;
  }
  return summary;
}
