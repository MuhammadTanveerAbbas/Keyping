import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  BenchmarkPair,
  BenchmarkResponse,
} from "../../supabase/functions/_shared/api-contract.ts";
import { buildBenchmarkRequest, summarizeBenchmark } from "@/lib/benchmark";
import { useBenchmarks } from "@/hooks/useBenchmarks";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { invokeBenchmark } = vi.hoisted(() => ({ invokeBenchmark: vi.fn() }));

vi.mock("@/lib/edge-function", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/edge-function")>();
  return { ...actual, invokeBenchmark };
});

// The hook reads the signed-in user so a successful run can be saved.
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { id: "user-1" },
    session: null,
    loading: false,
    error: null,
    signInWithGoogle: vi.fn(),
    signInWithEmail: vi.fn(),
    signUpWithEmail: vi.fn(),
    resetPassword: vi.fn(),
    signOut: vi.fn(),
  }),
}));

const pair: BenchmarkPair = {
  provider: "openai",
  model: "gpt-4o-mini",
  key: "sk-test-abcd",
  keyPreview: "····abcd",
};

type HookValue = ReturnType<typeof useBenchmarks>;

function mountHook() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const latest: { value: HookValue | null } = { value: null };

  function Probe() {
    latest.value = useBenchmarks();
    return null;
  }

  act(() => {
    root.render(createElement(Probe));
  });

  return {
    get current(): HookValue {
      if (!latest.value) throw new Error("Hook is not mounted");
      return latest.value;
    },
    unmount() {
      act(() => root.unmount());
      host.remove();
    },
  };
}

afterEach(() => {
  invokeBenchmark.mockReset();
});

describe("benchmark requests", () => {
  it("rejects a fifth pair before a request is built", () => {
    expect(() => buildBenchmarkRequest(Array(5).fill(pair), "hi")).toThrow("TOO_MANY_PAIRS");
  });

  it("rejects a duplicate provider and model pair", () => {
    expect(() => buildBenchmarkRequest([pair, { ...pair }], "hi")).toThrow("DUPLICATE_PAIR");
  });

  it("rejects a provider that cannot run a model", () => {
    expect(() => buildBenchmarkRequest([{ ...pair, provider: "stripe" }], "hi")).toThrow(
      "CHAT_UNSUPPORTED",
    );
  });

  it("rejects a prompt over 32768 bytes", () => {
    expect(() => buildBenchmarkRequest([pair], "x".repeat(32769))).toThrow("PROMPT_TOO_LARGE");
  });

  it("computes success rate from the returned results", () => {
    const result = summarizeBenchmark({
      operation: "benchmark",
      results: [
        { provider: "openai", model: "m", keyPreview: "ab12", status: "valid", usage: {}, latencyMs: 100 },
        { provider: "groq", model: "m", keyPreview: "cd34", status: "invalid", usage: {}, latencyMs: 100 },
      ],
      successRate: 0.5,
    });
    expect(result.successRate).toBe(0.5);
    expect(result.fastest?.provider).toBe("openai");
  });

  it("names the missing result count when the budget is exhausted", async () => {
    const second: BenchmarkPair = {
      provider: "groq",
      model: "llama-3.1-8b",
      key: "gsk-test-wxyz",
      keyPreview: "····wxyz",
    };
    const harness = mountHook();
    act(() => {
      expect(harness.current.addPair(pair)).toBe(true);
      expect(harness.current.addPair(second)).toBe(true);
    });

    invokeBenchmark.mockResolvedValueOnce({
      operation: "benchmark",
      results: [
        {
          provider: "openai",
          model: "gpt-4o-mini",
          keyPreview: "····abcd",
          status: "valid",
          usage: {},
          latencyMs: 120,
        },
      ],
      successRate: 1,
    } satisfies BenchmarkResponse);

    let returned: BenchmarkResponse | null = null;
    await act(async () => {
      returned = await harness.current.run("hi");
    });

    expect(returned).toBeNull();
    expect(harness.current.result).toBeNull();
    expect(harness.current.error).toContain("1");
    expect(harness.current.error).toMatch(/missing/i);
    expect(invokeBenchmark).toHaveBeenCalledTimes(1);
    harness.unmount();
  });

  it("stores a caller supplied full key as only its last four characters", () => {
    const fullKey = "sk-live-secret-9xyz";
    const harness = mountHook();
    act(() => {
      expect(
        harness.current.addPair({
          provider: "openai",
          model: "gpt-4o-mini",
          key: fullKey,
          keyPreview: fullKey,
        }),
      ).toBe(true);
    });

    const stored = harness.current.pairs[0];
    expect(stored?.keyPreview).toBe("9xyz");
    expect(stored?.keyPreview).not.toContain(fullKey);
    expect(stored?.keyPreview).toHaveLength(4);
    expect(stored?.key).toBe(fullKey);
    harness.unmount();
  });

  it("keeps the missing count when a pair is removed mid run", async () => {
    const second: BenchmarkPair = {
      provider: "groq",
      model: "llama-3.1-8b",
      key: "gsk-test-wxyz",
      keyPreview: "····wxyz",
    };
    let resolveResponse!: (value: BenchmarkResponse) => void;
    invokeBenchmark.mockImplementationOnce(
      () => new Promise<BenchmarkResponse>((done) => { resolveResponse = done; }),
    );
    const harness = mountHook();
    act(() => {
      expect(harness.current.addPair(pair)).toBe(true);
      expect(harness.current.addPair(second)).toBe(true);
    });

    let pending!: Promise<BenchmarkResponse | null>;
    await act(async () => {
      pending = harness.current.run("hi");
    });
    act(() => {
      harness.current.removePair(1);
    });
    await act(async () => {
      resolveResponse({
        operation: "benchmark",
        results: [
          {
            provider: "openai",
            model: "gpt-4o-mini",
            keyPreview: "····abcd",
            status: "valid",
            usage: {},
            latencyMs: 120,
          },
        ],
        successRate: 1,
      });
      await pending;
    });

    expect(harness.current.error).toContain("1");
    expect(harness.current.result).toBeNull();
    harness.unmount();
  });
});
