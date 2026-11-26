import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { Loader2, Send } from "lucide-react";
import {
  MAX_CHAT_MESSAGES,
  type ChatMessage,
} from "../../supabase/functions/_shared/api-contract.ts";
import { Notice, PageHeader, PageShell, Panel } from "@/components/dashboard/ui";
import { usePlayground } from "@/hooks/usePlayground";
import { keyPreview, modelCacheKey, summarizeChat } from "@/lib/playground";
import { isChatProvider, isProviderId, type ProviderId } from "@/lib/providers";
import { cn } from "@/lib/utils";

const fieldClass =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus-visible:border-blue-600 focus-visible:outline-none disabled:bg-slate-50 disabled:text-slate-400";
const buttonClass =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors duration-150 hover:border-slate-400 focus-visible:border-blue-600 focus-visible:outline-none disabled:cursor-not-allowed disabled:border-slate-200 disabled:text-slate-400";
const sendClass =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-blue-600 bg-blue-600 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400";
const chipClass =
  "inline-flex shrink-0 items-center rounded-md border border-slate-300 bg-slate-50 px-2 py-1 font-mono text-xs text-slate-700 tabular-nums";
const labelClass = "block text-xs font-medium text-slate-600";

export default function PlaygroundPage() {
  const { chatProviders, models, loadModels, send, loading, error, result } = usePlayground();
  const [searchParams] = useSearchParams();
  const providerParam = searchParams.get("provider");
  const preselected = providerParam && isProviderId(providerParam) ? providerParam : null;
  const [provider, setProvider] = useState<ProviderId | null>(preselected);
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [loadedFor, setLoadedFor] = useState("");
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [requestMessages, setRequestMessages] = useState<ChatMessage[]>([]);

  const isChat = provider !== null && isChatProvider(provider);
  const cacheKey = provider ? modelCacheKey(provider, key) : "";
  const modelsReady = isChat && key.trim().length > 0 && loadedFor === cacheKey && models.length > 0;
  const canSend =
    modelsReady && model.length > 0 && draft.trim().length > 0 && !loading &&
    messages.length < MAX_CHAT_MESSAGES;
  const summary = result ? summarizeChat(requestMessages, result) : null;

  const resetChat = useCallback(() => {
    setKey("");
    setModel("");
    setLoadedFor("");
    setDraft("");
    setMessages([]);
    setRequestMessages([]);
  }, []);

  // A link can change the query parameter while this page stays mounted, so
  // the selection follows the parameter instead of the value on first render.
  useEffect(() => {
    setProvider(providerParam && isProviderId(providerParam) ? providerParam : null);
    resetChat();
  }, [providerParam, resetChat]);

  const chooseProvider = (value: string) => {
    if (!isProviderId(value)) return;
    setProvider(value);
    resetChat();
  };

  const handleLoadModels = async () => {
    if (!provider || key.trim().length === 0) return;
    await loadModels(provider, key);
    setLoadedFor(cacheKey);
    setModel("");
  };

  const handleSend = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSend || !provider) return;
    const nextMessages: ChatMessage[] = [
      ...messages,
      { role: "user", content: draft.trim() },
    ];
    setMessages(nextMessages);
    setRequestMessages(nextMessages);
    setDraft("");
    const response = await send({ provider, key, model, messages: nextMessages });
    if (response) {
      setMessages((previous) => [
        ...previous,
        { role: "assistant" as const, content: response.text },
      ]);
    }
  };

  return (
    <PageShell width="md">
      <PageHeader
        title="Playground"
        description="Send chat messages to a provider model and read back latency and token use."
      />

      {provider === null ? (
        <Panel title="Choose a provider" description="Chat and model lists are available for these providers.">
          <div className="grid gap-2 sm:grid-cols-2">
            {chatProviders.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => chooseProvider(entry.id)}
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3 text-left text-sm font-medium text-slate-800 transition-colors duration-150 hover:border-slate-400 focus-visible:border-blue-600 focus-visible:outline-none"
              >
                {entry.name}
              </button>
            ))}
          </div>
        </Panel>
      ) : !isChat ? (
        <Panel title="Chat not available">
          <p className="text-sm text-slate-700">This provider does not support chat.</p>
          <button type="button" onClick={() => { setProvider(null); resetChat(); }} className={cn(buttonClass, "mt-4")}>
            Choose another provider
          </button>
        </Panel>
      ) : (
        <>
          <Panel title="Connection" description="Paste a key to list the models it can reach. The key stays in this tab.">
            <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
              <div className="space-y-2">
                <label htmlFor="playground-provider" className={labelClass}>Provider</label>
                <select
                  id="playground-provider"
                  value={provider}
                  onChange={(event) => chooseProvider(event.target.value)}
                  className={fieldClass}
                >
                  {chatProviders.map((entry) => (
                    <option key={entry.id} value={entry.id}>{entry.name}</option>
                  ))}
                </select>
              </div>
              <button type="button" onClick={() => { setProvider(null); resetChat(); }} className={buttonClass}>
                Change provider
              </button>
            </div>

            <div className="mt-4 space-y-2">
              <label htmlFor="playground-key" className={labelClass}>API key</label>
              <div className="flex gap-2">
                <input
                  id="playground-key"
                  type="password"
                  autoComplete="off"
                  value={key}
                  onChange={(event) => { setKey(event.target.value); setModel(""); setLoadedFor(""); }}
                  placeholder="Paste your API key"
                  className={fieldClass}
                />
                <button
                  type="button"
                  onClick={() => void handleLoadModels()}
                  disabled={key.trim().length === 0 || loading}
                  className={buttonClass}
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} aria-hidden="true" /> : null}
                  Load models
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              <label htmlFor="playground-model" className={labelClass}>Model</label>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  id="playground-model"
                  value={model}
                  disabled={!modelsReady}
                  onChange={(event) => setModel(event.target.value)}
                  className={cn(fieldClass, "max-w-xs")}
                >
                  <option value="">{modelsReady ? "Select a model" : "Load models first"}</option>
                  {models.map((entry) => (
                    <option key={entry} value={entry}>{entry}</option>
                  ))}
                </select>
                {model.length > 0 && key.trim().length > 0 && (
                  <span className={chipClass} aria-label={`Masked key ${keyPreview(key)}`}>
                    Key {keyPreview(key)}
                  </span>
                )}
              </div>
            </div>
          </Panel>

          <Panel
            title="Conversation"
            description={`${messages.length} of ${MAX_CHAT_MESSAGES} messages`}
          >
            {messages.length === 0 ? (
              <p className="rounded-lg border border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
                Ask a question to start the conversation.
              </p>
            ) : (
              <ol className="space-y-3">
                {messages.map((message, index) => (
                  <li
                    key={index}
                    className={cn(
                      "rounded-lg border px-4 py-3 text-sm leading-6",
                      message.role === "user"
                        ? "border-blue-200 bg-blue-50 text-slate-800"
                        : "border-slate-200 bg-white text-slate-700",
                    )}
                  >
                    <p className="mb-1 text-xs font-medium text-slate-500">
                      {message.role === "user" ? "You" : "Model"}
                    </p>
                    <p className="whitespace-pre-wrap">{message.content}</p>
                  </li>
                ))}
              </ol>
            )}

            <form onSubmit={(event) => void handleSend(event)} className="mt-4 flex gap-2">
              <label htmlFor="playground-message" className="sr-only">Message</label>
              <input
                id="playground-message"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Type a message"
                disabled={!modelsReady || model.length === 0 || messages.length >= MAX_CHAT_MESSAGES}
                className={fieldClass}
              />
              <button type="submit" disabled={!canSend} className={sendClass}>
                <Send className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Send
              </button>
            </form>

            {error && (
              <div className="mt-4">
                <Notice variant="danger">{error}</Notice>
              </div>
            )}
          </Panel>

          <Panel title="Response" description="Figures from the latest run.">
            {summary && result ? (
              <>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Messages</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{summary.messageCount}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500">Latency</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{summary.latencyMs} ms</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500">Total tokens</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
                      {summary.totalTokens ?? "Not reported"}
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4">
                  <span className="rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-xs text-slate-700">Complete</span>
                  <span className="text-xs text-slate-500">{result.provider}</span>
                  <span className="text-xs text-slate-500">{result.model}</span>
                  <span className={chipClass}>Key {keyPreview(key)}</span>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-500">No response yet.</p>
            )}
          </Panel>
        </>
      )}
    </PageShell>
  );
}
