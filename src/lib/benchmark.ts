import {
  MAX_BENCHMARK_PAIRS,
  type BenchmarkPair,
  type BenchmarkRequest,
  type BenchmarkResponse,
} from "../../supabase/functions/_shared/api-contract.ts";
import { isChatProvider } from "@/lib/providers";

const MAX_PROMPT_BYTES = 32768;

export type BenchmarkSummary = {
  successRate: number;
  fastest?: { provider: string; model: string; latencyMs: number };
};

/**
 * Builds a benchmark request and refuses invalid work before any network call.
 *
 * The page can also check these rules so the user sees the reason immediately,
 * but this function is the last gate before the Edge Function is invoked.
 */
export function buildBenchmarkRequest(pairs: BenchmarkPair[], prompt: string): BenchmarkRequest {
  if (pairs.length > MAX_BENCHMARK_PAIRS) throw new Error("TOO_MANY_PAIRS");
  if (pairs.length === 0) throw new Error("INVALID_REQUEST");

  const seen = new Set<string>();
  for (const pair of pairs) {
    if (!isChatProvider(pair.provider)) throw new Error("CHAT_UNSUPPORTED");
    const identity = `${pair.provider}\u0000${pair.model}`;
    if (seen.has(identity)) throw new Error("DUPLICATE_PAIR");
    seen.add(identity);
  }

  if (new TextEncoder().encode(prompt).byteLength > MAX_PROMPT_BYTES) {
    throw new Error("PROMPT_TOO_LARGE");
  }

  return { operation: "benchmark", pairs, prompt };
}

/**
 * Summarizes the pair results into the two figures the readout shows.
 * Only valid responses count toward success rate and the fastest pair.
 */
export function summarizeBenchmark(response: BenchmarkResponse): BenchmarkSummary {
  const valid = response.results.filter((result) => result.status === "valid");
  const successRate = response.results.length === 0
    ? 0
    : valid.length / response.results.length;

  let fastest: BenchmarkSummary["fastest"];
  for (const result of valid) {
    if (!fastest || result.latencyMs < fastest.latencyMs) {
      fastest = {
        provider: result.provider,
        model: result.model,
        latencyMs: result.latencyMs,
      };
    }
  }

  return fastest ? { successRate, fastest } : { successRate };
}
