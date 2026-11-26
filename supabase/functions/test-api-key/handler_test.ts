import { assertEquals, assertThrows } from "@std/assert";
import { budgetCost, handleTestApiKey } from "./handler.ts";
import { DEFAULT_ORIGIN } from "../_shared/origins.ts";

// The POST paths use Supabase Auth and the budget RPC. Both are stubbed so the
// request reaches validation without a network call. The original fetch and
// environment are restored after each test so the CORS and method tests above
// stay isolated.
const STUB_USER_ID = "11111111-1111-4111-8111-111111111111";

function stubAuthAndBudget(): () => void {
  const originalFetch = globalThis.fetch;
  const originalEnvGet = Deno.env.get;
  const envValues: Record<string, string> = {
    SUPABASE_URL: "https://supabase.example",
    SUPABASE_ANON_KEY: "anon-test-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-test-key",
  };
  Deno.env.get = ((name: string) => envValues[name]) as typeof Deno.env.get;

  globalThis.fetch = ((input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url;
    if (url.includes("/auth/v1/user")) {
      return Promise.resolve(
        new Response(JSON.stringify({ id: STUB_USER_ID }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }
    if (url.includes("/rest/v1/rpc/consume_rate_limit")) {
      return Promise.resolve(
        new Response("true", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }
    return Promise.reject(new Error(`Unexpected fetch to ${url}`));
  }) as typeof fetch;

  return () => {
    globalThis.fetch = originalFetch;
    Deno.env.get = originalEnvGet;
  };
}

// Regression test. The origin the app is actually served from was missing from
// the allowlist, so the browser blocked the response and the endpoint was
// unusable in production. The default origin is asserted here so that list
// cannot silently lose the live host again.
Deno.test("OPTIONS allows the live deployment origin", async () => {
  const response = await handleTestApiKey(
    new Request("https://function.example", {
      method: "OPTIONS",
      headers: { origin: DEFAULT_ORIGIN },
    }),
  );
  assertEquals(response.status, 204);
  assertEquals(
    response.headers.get("access-control-allow-origin"),
    DEFAULT_ORIGIN,
  );
  assertEquals(response.headers.get("vary"), "Origin");
});

Deno.test("OPTIONS falls back to the default for an unknown origin", async () => {
  // keyping.app is a different product that shares the name. It must not be
  // echoed back, and it must not receive a wildcard.
  const response = await handleTestApiKey(
    new Request("https://function.example", {
      method: "OPTIONS",
      headers: { origin: "https://keyping.app" },
    }),
  );
  assertEquals(response.status, 204);
  assertEquals(
    response.headers.get("access-control-allow-origin"),
    DEFAULT_ORIGIN,
  );
});

Deno.test("handler returns an explicit method error for a non POST", async () => {
  const response = await handleTestApiKey(
    new Request("https://function.example", { method: "GET" }),
  );
  const body = await response.json();
  assertEquals(response.status, 405);
  assertEquals(body.status, "invalid");
  assertEquals(body.errorDetails.code, "INVALID_REQUEST");
});

Deno.test("budgetCost charges one unit per call and caps a chat at 20", () => {
  assertEquals(budgetCost({ operation: "validate" }), 1);
  assertEquals(budgetCost({ operation: "models" }), 1);
  assertEquals(budgetCost({ operation: "chat", messages: [{}, {}, {}] }), 3);
  assertEquals(budgetCost({ operation: "benchmark", pairs: [{}, {}, {}, {}] }), 4);
  assertThrows(() => budgetCost({ operation: "chat", messages: Array(21).fill({}) }));
});

Deno.test("an oversized key is rejected with 400", async () => {
  const restore = stubAuthAndBudget();
  try {
    const response = await handleTestApiKey(new Request("https://function.example", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer valid.test.token" },
      body: JSON.stringify({ operation: "validate", provider: "openai", apiKey: "x".repeat(600) }),
    }));
    assertEquals(response.status, 400);
  } finally {
    restore();
  }
});

Deno.test("benchmark rejects more than four pairs before any provider call", async () => {
  const restore = stubAuthAndBudget();
  try {
    const response = await handleTestApiKey(new Request("https://function.example", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer valid.test.token" },
      body: JSON.stringify({ operation: "benchmark", pairs: Array(5).fill({}), prompt: "hi" }),
    }));
    assertEquals(response.status, 400);
    assertEquals((await response.json()).errorDetails.code, "TOO_MANY_PAIRS");
  } finally {
    restore();
  }
});
