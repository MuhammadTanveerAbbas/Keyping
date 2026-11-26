import { assertEquals, assertRejects, assertStringIncludes } from "@std/assert";
import { MAX_PROMPT_BYTES, chatCompletion, listModels } from "../_shared/provider-runtime.ts";

Deno.test("listModels calls only the hardcoded provider URL", async () => {
  const seen: string[] = [];
  globalThis.fetch = ((input: string | URL | Request) => {
    seen.push(String(input));
    return Promise.resolve(new Response(JSON.stringify({ data: [{ id: "m1" }] }), { status: 200 }));
  }) as typeof fetch;
  const result = await listModels("openai", "sk-test");
  assertEquals(result.models, ["m1"]);
  assertEquals(seen.length, 1);
  assertStringIncludes(seen[0]!, "https://api.openai.com/");
});

Deno.test("chatCompletion rejects an oversized prompt before fetch", async () => {
  let called = false;
  globalThis.fetch = (() => { called = true; throw new Error("must not fetch"); }) as typeof fetch;
  await assertRejects(() => chatCompletion("openai", "sk-test", "m1", [
    { role: "user", content: "x".repeat(MAX_PROMPT_BYTES + 1) },
  ]));
  assertEquals(called, false);
});

Deno.test("chatCompletion encodes a crafted model string in the request URL", async () => {
  const seen: string[] = [];
  const crafted = "../evil?x#frag";
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = String(input);
    seen.push(url);
    const body = url.includes(":generateContent")
      ? { candidates: [{ content: { parts: [{ text: "ok" }] } }] }
      : { models: [{ name: `models/${crafted}` }] };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  }) as typeof fetch;
  const result = await chatCompletion("gemini", "sk-test", crafted, [
    { role: "user", content: "hi" },
  ]);
  assertEquals(seen.length, 2);
  assertEquals(
    seen[1],
    "https://generativelanguage.googleapis.com/v1beta/models/..%2Fevil%3Fx%23frag:generateContent",
  );
  assertEquals(result.text, "ok");
});
