import { useState, type FormEvent } from "react";
import { Gauge, Plus, Trash2 } from "lucide-react";
import {
  MAX_BENCHMARK_PAIRS,
  type BenchmarkPair,
} from "../../supabase/functions/_shared/api-contract.ts";
import { Notice, PageHeader, PageShell, Panel } from "@/components/dashboard/ui";
import { useBenchmarks } from "@/hooks/useBenchmarks";
import { summarizeBenchmark } from "@/lib/benchmark";
import { keyPreview } from "@/lib/playground";
import { CHAT_PROVIDERS, isProviderId, PROVIDERS, type ProviderId } from "@/lib/providers";
import { cn } from "@/lib/utils";

const providerNames = new Map(PROVIDERS.map((entry) => [entry.id, entry.name]));

const fieldClass =
  "h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus-visible:border-blue-600 focus-visible:outline-none disabled:bg-slate-50 disabled:text-slate-400";
const labelClass = "block text-xs font-medium text-slate-600";
const primaryClass =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-blue-600 bg-blue-600 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400";
const quietClass =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-600 transition-colors duration-150 hover:bg-slate-50 focus-visible:border-blue-600 focus-visible:outline-none disabled:cursor-not-allowed disabled:text-slate-400";

export default function BenchmarksPage() {
  const { pairs, addPair, removePair, run, loading, error, result } = useBenchmarks();
  const [provider, setProvider] = useState<ProviderId>("openai");
  const [key, setKey] = useState("");
  const [model, setModel] = useState("");
  const [prompt, setPrompt] = useState("");

  const canAdd =
    !loading &&
    pairs.length < MAX_BENCHMARK_PAIRS &&
    key.trim().length > 0 &&
    model.trim().length > 0;
  const canRun = !loading && pairs.length > 0 && prompt.trim().length > 0;

  const handleAdd = () => {
    const next: BenchmarkPair = {
      provider,
      key: key.trim(),
      model: model.trim(),
      keyPreview: keyPreview(key),
    };
    if (addPair(next)) {
      setKey("");
      setModel("");
    }
  };

  const handleRun = (event: FormEvent) => {
    event.preventDefault();
    if (canRun) void run(prompt);
  };

  const summary = result ? summarizeBenchmark(result) : null;
  const maxLatency = result
    ? result.results.reduce((peak, entry) => Math.max(peak, entry.latencyMs), 1)
    : 1;

  return (
    <PageShell width="lg">
      <PageHeader
        title="Benchmarks"
        description="Send one prompt to up to four provider models and compare speed and reliability."
      />

      {error && <Notice variant="danger">{error}</Notice>}

      <Panel
        title="Benchmark pairs"
        description={`Add up to ${MAX_BENCHMARK_PAIRS} pairs. Each pair carries its own key.`}
      >
        <div className="grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <div className="space-y-2">
            <label htmlFor="benchmark-provider" className={labelClass}>Provider</label>
            <select
              id="benchmark-provider"
              value={provider}
              onChange={(event) => {
                if (isProviderId(event.target.value)) setProvider(event.target.value);
              }}
              className={fieldClass}
            >
              {CHAT_PROVIDERS.map((id) => (
                <option key={id} value={id}>{providerNames.get(id) ?? id}</option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <label htmlFor="benchmark-key" className={labelClass}>API key</label>
            <input
              id="benchmark-key"
              type="password"
              autoComplete="off"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder="Paste a key"
              className={fieldClass}
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="benchmark-model" className={labelClass}>Model</label>
            <input
              id="benchmark-model"
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder="Model name"
              className={fieldClass}
            />
          </div>
          <button type="button" onClick={handleAdd} disabled={!canAdd} className={quietClass}>
            <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            Add pair
          </button>
        </div>

        {pairs.length === 0 ? (
          <p className="mt-4 rounded-md border border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
            No pairs yet. Add a provider, key and model to begin.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
            {pairs.map((entry, index) => (
              <li key={`${entry.provider}:${entry.model}`} className="flex items-center justify-between gap-4 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-900">{entry.model}</p>
                  <p className="truncate text-xs text-slate-500">
                    {providerNames.get(entry.provider) ?? entry.provider} (key ····{entry.keyPreview})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removePair(index)}
                  disabled={loading}
                  aria-label={`Remove ${entry.model}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-500 transition-colors duration-150 hover:bg-slate-50 focus-visible:border-blue-600 focus-visible:outline-none disabled:cursor-not-allowed disabled:text-slate-400"
                >
                  <Trash2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Prompt" description="One prompt goes to every pair. Keep it under 32768 bytes.">
        <form onSubmit={handleRun} className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="benchmark-prompt" className={labelClass}>Prompt</label>
            <textarea
              id="benchmark-prompt"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={4}
              placeholder="Ask the same question of every model"
              className={cn(fieldClass, "h-auto py-2 leading-relaxed")}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs tabular-nums text-slate-500">
              {new TextEncoder().encode(prompt).length} bytes
            </p>
            <button type="submit" disabled={!canRun} className={primaryClass}>
              <Gauge className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              {loading ? "Running" : "Run benchmark"}
            </button>
          </div>
        </form>
      </Panel>

      {result && summary && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
              <p className="text-xs font-medium text-slate-500">Success rate</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
                {Math.round(summary.successRate * 100)}%
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
              <p className="text-xs font-medium text-slate-500">Fastest valid pair</p>
              <p className="mt-1 truncate text-sm font-medium text-slate-900">
                {summary.fastest
                  ? `${providerNames.get(summary.fastest.provider as ProviderId) ?? summary.fastest.provider} ${summary.fastest.model}`
                  : "None"}
              </p>
            </div>
          </div>

          <Panel
            title="Latency by pair"
            description="Lower is faster. The fastest valid pair carries the accent."
          >
            <div
              role="img"
              aria-label={`Latency chart for ${result.results.length} pairs`}
              className="space-y-4"
            >
              {result.results.map((entry) => {
                const isFastest =
                  summary.fastest?.provider === entry.provider &&
                  summary.fastest.model === entry.model;
                const width = `${Math.max(3, Math.round((entry.latencyMs / maxLatency) * 100))}%`;
                return (
                  <div
                    key={`${entry.provider}:${entry.model}`}
                    className="grid gap-2 sm:grid-cols-[minmax(0,160px)_minmax(0,1fr)_72px] sm:items-center"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">{entry.model}</p>
                      <p className="truncate text-xs text-slate-500">
                        {providerNames.get(entry.provider) ?? entry.provider}
                      </p>
                    </div>
                    <div className="relative h-6 rounded-sm">
                      <div className="absolute inset-0 grid grid-cols-4" aria-hidden="true">
                        {[0, 1, 2, 3].map((line) => (
                          <span key={line} className="border-r border-slate-100 last:border-r-0" />
                        ))}
                      </div>
                      <div
                        className={cn(
                          "absolute inset-y-1 left-0 rounded-sm transition-[width] duration-300",
                          isFastest ? "bg-blue-600" : "bg-slate-300",
                        )}
                        style={{ width }}
                      />
                    </div>
                    <p className="text-right text-sm font-medium tabular-nums text-slate-900">
                      {entry.latencyMs} ms
                    </p>
                  </div>
                );
              })}
            </div>
          </Panel>

          <Panel title="Pair results" description="Latency, status, tokens and masked key for each pair.">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th scope="col" className="px-2 py-2 font-medium">Provider</th>
                    <th scope="col" className="px-2 py-2 font-medium">Model</th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">Latency</th>
                    <th scope="col" className="px-2 py-2 font-medium">Status</th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">Tokens</th>
                    <th scope="col" className="px-2 py-2 font-medium">Masked key</th>
                  </tr>
                </thead>
                <tbody>
                  {result.results.map((entry) => (
                    <tr
                      key={`${entry.provider}:${entry.model}`}
                      className="border-b border-slate-100 last:border-b-0"
                    >
                      <td className="px-2 py-2 text-slate-600">
                        {providerNames.get(entry.provider) ?? entry.provider}
                      </td>
                      <td className="px-2 py-2 font-medium text-slate-900">{entry.model}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-slate-900">
                        {entry.latencyMs} ms
                      </td>
                      <td className="px-2 py-2">
                        <span
                          className={cn(
                            "inline-flex rounded-md border px-2 py-0.5 text-xs font-medium",
                            entry.status === "valid"
                              ? "border-slate-300 bg-slate-50 text-slate-900"
                              : "border-slate-200 bg-white text-slate-500",
                          )}
                        >
                          {entry.status}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums text-slate-600">
                        {entry.usage.totalTokens ?? 0}
                      </td>
                      <td className="px-2 py-2 font-mono text-xs tabular-nums text-slate-600">
                        {`····${entry.keyPreview}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </PageShell>
  );
}
