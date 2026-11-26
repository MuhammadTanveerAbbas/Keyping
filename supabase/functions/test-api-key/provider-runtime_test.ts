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

Deno.test("chatCompletion rejects an unknown model without a provider call", async () => {
  let called = false;
  globalThis.fetch = (() => {
    called = true;
    throw new Error("must not fetch");
  }) as typeof fetch;
  await assertRejects(
    () =>
      chatCompletion("gemini", "sk-test", "../evil?x#frag", [
        { role: "user", content: "hi" },
      ]),
    Error,
    "Unknown model",
  );
  assertEquals(called, false);
});

Deno.test("chatCompletion makes one call and encodes an allowed model in the URL", async () => {
  const seen: string[] = [];
  const model = "gemini-1.5?pro#x";
  globalThis.fetch = ((input: string | URL | Request) => {
    seen.push(String(input));
    return Promise.resolve(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "ok" }] } }],
        }),
        { status: 200 },
      ),
    );
  }) as typeof fetch;
  const result = await chatCompletion("gemini", "sk-test", model, [
    { role: "user", content: "hi" },
  ]);
  assertEquals(seen.length, 1);
  assertEquals(
    seen[0],
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5%3Fpro%23x:generateContent",
  );
  assertEquals(result.text, "ok");
});
