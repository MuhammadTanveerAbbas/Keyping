import { describe, expect, it } from "vitest";
import { buildRunRow, maskKey, normalizeRuns, runsToCsv } from "@/lib/runs";
import type { Run } from "@/lib/runs";

describe("maskKey", () => {
  it("masks a key to its last four characters", () => {
    expect(maskKey("sk-live-91QK")).toBe("91QK");
  });

  it("does not reveal a key that is four characters or shorter", () => {
    expect(maskKey("91QK")).toBe("****");
    expect(maskKey("abc")).toBe("****");
    expect(maskKey("")).toBe("****");
  });
});

describe("buildRunRow", () => {
  it("saves only masked previews of at most four characters", () => {
    const fullKey = "sk-live-secret-91QK";
    const row = buildRunRow({
      operation: "benchmark",
      provider: "openai",
      model: "gpt-4o-mini",
      keys: [fullKey, "gsk-test-wxyz"],
      prompt: "hi",
      result: {},
      successRate: 1,
      latencyMs: 100,
    }, "user-1");

    expect(row.user_id).toBe("user-1");
    expect(row.key_previews).toEqual(["91QK", "wxyz"]);
    expect(row.key_previews.every((preview) => preview.length <= 4)).toBe(true);
    expect(JSON.stringify(row)).not.toContain(fullKey);
    expect(JSON.stringify(row)).not.toContain("gsk-test");
  });
});

describe("normalizeRuns", () => {
  it("keeps a well formed row and masks each reference", () => {
    expect(normalizeRuns([{
      id: "r1",
      user_id: "u1",
      operation: "benchmark",
      provider: "openai",
      model: "m",
      key_previews: ["91QK"],
      prompt: "hi",
      result: { results: [] },
      success_rate: 1,
      latency_ms: 100,
      created_at: "2026-01-01T00:00:00Z",
    }])).toEqual([{
      id: "r1",
      user_id: "u1",
      operation: "benchmark",
      provider: "openai",
      model: "m",
      key_previews: ["91QK"],
      prompt: "hi",
      result: { results: [] },
      success_rate: 1,
      latency_ms: 100,
      created_at: "2026-01-01T00:00:00Z",
    }]);
  });

  it("drops a row whose key preview is longer than four characters", () => {
    expect(normalizeRuns([{ id: "r2", key_previews: ["sk-live-91QK"] }])).toEqual([]);
  });

  it("drops a row with no previews, a bad operation, or no id", () => {
    expect(normalizeRuns([
      { id: "r3", operation: "chat", key_previews: [] },
      { id: "r4", operation: "validate", key_previews: ["ABCD"] },
      { operation: "chat", key_previews: ["ABCD"] },
    ])).toEqual([]);
  });

  it("rejects a non array input", () => {
    expect(normalizeRuns(null as unknown as unknown[])).toEqual([]);
  });
});

describe("runsToCsv", () => {
  const run: Run = {
    id: "r1", user_id: "u1", operation: "benchmark", provider: "openai",
    model: "m", key_previews: ["91QK"], prompt: "hi", result: {},
    success_rate: 1, latency_ms: 100, created_at: "2026-01-01T00:00:00Z",
  };

  it("CSV export contains masked references only", () => {
    const csv = runsToCsv([run]);
    expect(csv).toContain("91QK");
    expect(csv).not.toContain("sk-live");
  });

  it("does not export the raw result object", () => {
    const csv = runsToCsv([{ ...run, result: { apiKey: "sk-live-secret" } }]);
    expect(csv).not.toContain("sk-live-secret");
  });

  it("returns an empty string when there are no runs", () => {
    expect(runsToCsv([])).toBe("");
  });
});
