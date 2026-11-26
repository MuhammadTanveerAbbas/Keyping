import { assertEquals, assertThrows } from "@std/assert";
import { normalizeOperation } from "../_shared/api-contract.ts";
import { isChatProvider } from "../_shared/provider-contract.ts";

Deno.test("normalizeOperation defaults to validate and rejects unknown values", () => {
  assertEquals(normalizeOperation(undefined), "validate");
  assertEquals(normalizeOperation("chat"), "chat");
  assertThrows(() => normalizeOperation("explode"));
});

Deno.test("chat is available only to the four LLM providers", () => {
  assertEquals(isChatProvider("openai"), true);
  assertEquals(isChatProvider("gemini"), true);
  assertEquals(isChatProvider("stripe"), false);
  assertEquals(isChatProvider("custom"), false);
});
