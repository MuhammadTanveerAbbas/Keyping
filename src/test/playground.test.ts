import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../supabase/functions/_shared/api-contract.ts";
import { isChatProvider } from "@/lib/providers";
import { buildChatRequest, keyPreview, modelCacheKey, summarizeChat } from "@/lib/playground";

describe("playground requests", () => {
  it("shows an unsupported state for a non chat provider", () => {
    expect(isChatProvider("stripe")).toBe(false);
    expect(() => buildChatRequest("stripe", "k", "m", [])).toThrow("CHAT_UNSUPPORTED");
  });

  it("sums latency and tokens across a chat run", () => {
    const messages = [
      { role: "user", content: "hello" },
      { role: "assistant", content: "hi" },
    ] as ChatMessage[];
    const summary = summarizeChat(messages, {
      operation: "chat", provider: "openai", model: "m", text: "hi",
      latencyMs: 120, usage: { totalTokens: 40 },
    });
    expect(summary).toEqual({ messageCount: 2, latencyMs: 120, totalTokens: 40 });
  });

  it("separates cache entries for keys that share a suffix", () => {
    const firstKey = "sk-secret-one-abcd";
    const secondKey = "sk-secret-two-abcd";
    const firstEntry = modelCacheKey("openai", firstKey);
    const secondEntry = modelCacheKey("openai", secondKey);
    expect(firstEntry).not.toBe(secondEntry);
    expect(firstEntry).toBe(modelCacheKey("openai", firstKey));
    expect(firstEntry).not.toContain(firstKey);
    expect(secondEntry).not.toContain(secondKey);
  });

  it("never shows a short key in full", () => {
    expect(keyPreview("abcd")).not.toContain("abcd");
    expect(keyPreview("ab")).not.toContain("ab");
    expect(keyPreview("abcd")).toBe("····");
    expect(keyPreview("sk-secret-abcd")).toBe("····abcd");
  });
});
