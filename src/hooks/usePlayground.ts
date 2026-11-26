import { useCallback, useRef, useState } from "react";
import {
  MAX_CHAT_MESSAGES,
  type ChatMessage,
  type ChatResponse,
} from "../../supabase/functions/_shared/api-contract.ts";
import { describeEdgeFunctionError, invokeChat, invokeModels } from "@/lib/edge-function";
import { buildChatRequest, modelCacheKey } from "@/lib/playground";
import { PROVIDERS, isChatProvider, type ProviderId } from "@/lib/providers";

type SendArgs = {
  provider: ProviderId;
  key: string;
  model: string;
  messages: ChatMessage[];
};

const chatProviders = PROVIDERS.filter((provider) => isChatProvider(provider.id));

export function usePlayground() {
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

    setResult(null);
    setLoading(true);
    setError(null);
    try {
      const request = buildChatRequest(provider, key, model, messages.slice(-MAX_CHAT_MESSAGES));
      const response = await invokeChat(request);
      setResult(response);
      return response;
    } catch (cause) {
      setError(describeEdgeFunctionError(cause));
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  return { chatProviders, models, loadModels, send, loading, error, result };
}
