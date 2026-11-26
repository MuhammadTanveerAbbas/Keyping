import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import {
  MAX_CHAT_MESSAGES,
  type ChatMessage,
  type ChatResponse,
} from "../../supabase/functions/_shared/api-contract.ts";
import { useAuth } from "@/lib/auth";
import { notifyDataChanged } from "@/lib/data-events";
import { describeEdgeFunctionError, invokeChat, invokeModels } from "@/lib/edge-function";
import { buildChatRequest, modelCacheKey } from "@/lib/playground";
import { PROVIDERS, isChatProvider, type ProviderId } from "@/lib/providers";
import { buildRunRow, saveRun } from "@/lib/runs";

type SendArgs = {
  provider: ProviderId;
  key: string;
  model: string;
  messages: ChatMessage[];
};

const chatProviders = PROVIDERS.filter((provider) => isChatProvider(provider.id));

export function usePlayground() {
  const { user } = useAuth();
  const [models, setModels] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ChatResponse | null>(null);
  // Models are cached per provider and a digest of the whole key. Two keys
  // that end in the same four characters get separate entries. The key itself
  // is never kept in state.
  const modelCache = useRef(new Map<string, string[]>());

  const loadModels = useCallback(async (provider: ProviderId, key: string) => {
    if (!isChatProvider(provider) || key.trim().length === 0) return;

    const cacheKey = modelCacheKey(provider, key);
    const cached = modelCache.current.get(cacheKey);
    if (cached) {
      setModels(cached);
      setError(null);
      return;
    }

    setModels([]);
    setLoading(true);
    setError(null);
    try {
      const response = await invokeModels({ operation: "models", provider, apiKey: key });
      modelCache.current.set(cacheKey, response.models);
      setModels(response.models);
    } catch (cause) {
      setError(describeEdgeFunctionError(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  const send = useCallback(async ({ provider, key, model, messages }: SendArgs): Promise<ChatResponse | null> => {
    if (
      !isChatProvider(provider) ||
      key.trim().length === 0 ||
      model.trim().length === 0 ||
      messages.length === 0
    ) {
      return null;
    }

    const sentMessages = messages.slice(-MAX_CHAT_MESSAGES);
    setResult(null);
    setLoading(true);
    setError(null);
    try {
      const request = buildChatRequest(provider, key, model, sentMessages);
      const response = await invokeChat(request);
      if (user) {
        const row = buildRunRow({
          operation: "chat",
          provider: request.provider,
          model: request.model,
          keys: [key],
          prompt: sentMessages[sentMessages.length - 1]?.content ?? null,
          result: { messages: sentMessages, text: response.text, usage: response.usage },
          successRate: null,
          latencyMs: response.latencyMs,
        }, user.id);
        const saved = await saveRun(row);
        if (saved.ok) notifyDataChanged("runs");
        else toast.warning(saved.message || "Could not save the run");
      }
      setResult(response);
      return response;
    } catch (cause) {
      setError(describeEdgeFunctionError(cause));
      return null;
    } finally {
      setLoading(false);
    }
  }, [user]);

  return { chatProviders, models, loadModels, send, loading, error, result };
}
