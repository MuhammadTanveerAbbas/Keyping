import { useCallback, useRef, useState } from "react";
import {
  MAX_BENCHMARK_PAIRS,
  type BenchmarkPair,
  type BenchmarkRequest,
  type BenchmarkResponse,
} from "../../supabase/functions/_shared/api-contract.ts";
import { buildBenchmarkRequest } from "@/lib/benchmark";
import { describeEdgeFunctionError, invokeBenchmark } from "@/lib/edge-function";
import { keyPreview } from "@/lib/playground";
import { isChatProvider } from "@/lib/providers";

function describeValidationError(code: string): string {
  switch (code) {
    case "TOO_MANY_PAIRS":
      return `A benchmark accepts at most ${MAX_BENCHMARK_PAIRS} pairs.`;
    case "DUPLICATE_PAIR":
      return "Each provider and model pair must be unique.";
    case "CHAT_UNSUPPORTED":
      return "Choose providers that support chat models.";
    case "PROMPT_TOO_LARGE":
      return "The prompt is too large. Keep it under 32768 bytes.";
    default:
      return "Add at least one pair and a prompt before running.";
  }
}

export function useBenchmarks() {
  const [pairs, setPairs] = useState<BenchmarkPair[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BenchmarkResponse | null>(null);
  // Mirrors state so quick additions in one tick cannot pass the pair cap or
  // add the same pair twice before the next render.
  const pairsRef = useRef<BenchmarkPair[]>([]);

  const commit = useCallback((next: BenchmarkPair[]) => {
    pairsRef.current = next;
    setPairs(next);
  }, []);

  const addPair = useCallback((pair: BenchmarkPair): boolean => {
    if (!isChatProvider(pair.provider)) {
      setError("That provider cannot run a model. Choose a chat provider.");
      return false;
    }
    if (pairsRef.current.length >= MAX_BENCHMARK_PAIRS) {
      setError(`A benchmark accepts at most ${MAX_BENCHMARK_PAIRS} pairs.`);
      return false;
    }
    if (
      pairsRef.current.some(
        (entry) => entry.provider === pair.provider && entry.model === pair.model,
      )
    ) {
      setError("That provider and model pair is already added.");
      return false;
    }
    if (pair.key.trim().length === 0 || pair.model.trim().length === 0) {
      setError("Add a key and a model for this pair.");
      return false;
    }

    // Rebuild the preview from the key. A caller cannot put a full key on
    // screen by supplying its own preview value here.
    const masked: BenchmarkPair = {
      provider: pair.provider,
      model: pair.model,
      key: pair.key,
      keyPreview: keyPreview(pair.key),
    };
    commit([...pairsRef.current, masked]);
    setError(null);
    return true;
  }, [commit]);

  const removePair = useCallback((index: number): void => {
    commit(pairsRef.current.filter((_, position) => position !== index));
    setError(null);
  }, [commit]);

  const run = useCallback(async (prompt: string): Promise<BenchmarkResponse | null> => {
    let request: BenchmarkRequest;
    try {
      request = buildBenchmarkRequest(pairsRef.current, prompt);
    } catch (cause) {
      setResult(null);
      setError(describeValidationError(cause instanceof Error ? cause.message : "INVALID_REQUEST"));
      return null;
    }

    // The run owns this count. A pair removed while the request is in flight
    // must not make a genuine partial result look complete.
    const expectedPairs = pairsRef.current.length;
    setResult(null);
    setError(null);
    setLoading(true);
    try {
      const response = await invokeBenchmark(request);
      const missing = expectedPairs - response.results.length;
      if (missing > 0) {
        setResult(null);
        setError(
          `The run returned ${response.results.length} of ${expectedPairs} results. ` +
          `${missing} result${missing === 1 ? "" : "s"} missing.`,
        );
        return null;
      }
      setResult(response);
      return response;
    } catch (cause) {
      setResult(null);
      setError(describeEdgeFunctionError(cause));
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  return { pairs, addPair, removePair, run, loading, error, result };
}
