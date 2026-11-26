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
 * The last four characters of a key. This is the only part of a key that may
 * be shown in the interface, and it is also the cache key for model lists.
 */
export function keyPreview(key: string): string {
  const trimmed = key.trim();
  return trimmed.length <= 4 ? trimmed : trimmed.slice(-4);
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
