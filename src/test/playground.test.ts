import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../supabase/functions/_shared/api-contract.ts";
import { isChatProvider } from "@/lib/providers";
import { buildChatRequest, summarizeChat } from "@/lib/playground";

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
});
