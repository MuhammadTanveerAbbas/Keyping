import { assertEquals, assertThrows } from "@std/assert";
import { budgetCost, handleTestApiKey } from "./handler.ts";
import { DEFAULT_ORIGIN } from "../_shared/origins.ts";

// The POST paths use Supabase Auth and the budget RPC. Both are stubbed so the
// request reaches validation without a network call. The original fetch and
// environment are restored after each test so the CORS and method tests above
// stay isolated.
const STUB_USER_ID = "11111111-1111-4111-8111-111111111111";

type ProviderFetch = (
  url: string,
  init: RequestInit | undefined,
) => Response;

function stubAuthAndBudget(providerFetch?: ProviderFetch) {
  const originalFetch = globalThis.fetch;
  const originalEnvGet = Deno.env.get;
  const envValues: Record<string, string> = {
    SUPABASE_URL: "https://supabase.example",
    SUPABASE_ANON_KEY: "anon-test-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-test-key",
  };
  Deno.env.get = ((name: string) => envValues[name]) as typeof Deno.env.get;

  let budgetCalls = 0;

  globalThis.fetch = ((
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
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
      budgetCalls += 1;
      return Promise.resolve(
        new Response("true", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }
    if (providerFetch) {
      return Promise.resolve(providerFetch(url, init));
    }
    return Promise.reject(new Error(`Unexpected fetch to ${url}`));
  }) as typeof fetch;

  const restore = () => {
    globalThis.fetch = originalFetch;
    Deno.env.get = originalEnvGet;
  };
  return Object.assign(restore, {
    budgetCalls: () => budgetCalls,
  });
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

Deno.test("chat makes one provider call per user message and aggregates results", async () => {
  const contextSizes: number[] = [];
  let chatCalls = 0;
  const originalNow = Date.now;
  let now = 1000;
  Date.now = () => now;

  const restore = stubAuthAndBudget((url, init) => {
    const headers = { "content-type": "application/json" };
    // chatCompletion validates the model against the provider catalog first.
    if (url.includes("/models")) {
      return new Response(
        JSON.stringify({ data: [{ id: "gpt-test" }] }),
        { status: 200, headers },
      );
    }
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      messages?: unknown[];
    };
    chatCalls += 1;
    contextSizes.push(body.messages?.length ?? 0);
    // Controlled clock: first turn takes 50ms, second takes 75ms.
    now += chatCalls === 1 ? 50 : 75;
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: `reply-${chatCalls}` } }],
        usage: {
          prompt_tokens: chatCalls * 10,
          completion_tokens: chatCalls * 5,
          total_tokens: chatCalls * 15,
        },
      }),
      { status: 200, headers },
    );
  });

  try {
    const response = await handleTestApiKey(
      new Request("https://function.example", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer valid.test.token",
        },
        body: JSON.stringify({
          operation: "chat",
          provider: "openai",
          apiKey: "sk-test-key",
          model: "gpt-test",
          messages: [
            { role: "user", content: "first" },
            { role: "user", content: "second" },
          ],
        }),
      }),
    );

    assertEquals(response.status, 200);
    const payload = await response.json();
    assertEquals(payload.operation, "chat");
    assertEquals(payload.text, "reply-1\nreply-2");
    assertEquals(payload.latencyMs, 125);
    assertEquals(payload.usage, {
      promptTokens: 30,
      completionTokens: 15,
      totalTokens: 45,
    });
    assertEquals(chatCalls, 2);
    assertEquals(restore.budgetCalls(), 2);
    assertEquals(contextSizes, [1, 2]);
  } finally {
    restore();
    Date.now = originalNow;
  }
});

function postAsUser(body: Record<string, unknown>): Request {
  return new Request("https://function.example", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer valid.test.token",
    },
    body: JSON.stringify(body),
  });
}

const CHAT_BODY = {
  operation: "chat",
  provider: "openai",
  apiKey: "sk-test-key",
  model: "gpt-test",
  messages: [{ role: "user", content: "hi" }],
};

Deno.test("an API key of four characters is rejected with 400 INVALID_REQUEST", async () => {
  const restore = stubAuthAndBudget();
  try {
    const response = await handleTestApiKey(postAsUser({
      operation: "validate",
      provider: "openai",
      apiKey: "abcd",
    }));
    assertEquals(response.status, 400);
    assertEquals((await response.json()).errorDetails.code, "INVALID_REQUEST");
  } finally {
    restore();
  }
});

Deno.test("a chat with no user messages is rejected before any budget charge", async () => {
  const restore = stubAuthAndBudget();
  try {
    const response = await handleTestApiKey(postAsUser({
      ...CHAT_BODY,
      messages: [{ role: "assistant", content: "only an assistant turn" }],
    }));
    assertEquals(response.status, 400);
    assertEquals((await response.json()).errorDetails.code, "INVALID_REQUEST");
    assertEquals(restore.budgetCalls(), 0);
  } finally {
    restore();
  }
});

Deno.test("benchmark key previews hold at most four characters", async () => {
  const restore = stubAuthAndBudget(() =>
    new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  );
  try {
    const response = await handleTestApiKey(postAsUser({
      operation: "benchmark",
      pairs: [{ provider: "openai", model: "gpt-test", key: "sk-secret-91QK" }],
      prompt: "hi",
    }));
    assertEquals(response.status, 200);
    const result = (await response.json()).results[0];
    assertEquals(result.keyPreview, "91QK");
    assertEquals(result.keyPreview.length <= 4, true);
  } finally {
    restore();
  }
});

Deno.test("chat maps provider 400 and 401 to INVALID_API_KEY with invalid", async () => {
  for (const status of [400, 401]) {
    const restore = stubAuthAndBudget(() =>
      new Response("{}", { status, headers: { "content-type": "application/json" } })
    );
    try {
      const response = await handleTestApiKey(postAsUser(CHAT_BODY));
      assertEquals(response.status, 401);
      const body = await response.json();
      assertEquals(body.status, "invalid");
      assertEquals(body.errorDetails.code, "INVALID_API_KEY");
    } finally {
      restore();
    }
  }
});

Deno.test("chat maps provider 429 to RATE_LIMITED with limited", async () => {
  const restore = stubAuthAndBudget(() =>
    new Response("{}", { status: 429, headers: { "content-type": "application/json" } })
  );
  try {
    const response = await handleTestApiKey(postAsUser(CHAT_BODY));
    assertEquals(response.status, 429);
    const body = await response.json();
    assertEquals(body.status, "limited");
    assertEquals(body.errorDetails.code, "RATE_LIMITED");
  } finally {
    restore();
  }
});

Deno.test("benchmark maps provider 401 to invalid and 429 to limited", async () => {
  const benchmarkBody = {
    operation: "benchmark",
    pairs: [{ provider: "openai", model: "gpt-test", key: "sk-test-key" }],
    prompt: "hi",
  };
  let providerStatus = 401;
  const restore = stubAuthAndBudget(() =>
    new Response("{}", {
      status: providerStatus,
      headers: { "content-type": "application/json" },
    })
  );
  try {
    const invalid = await handleTestApiKey(postAsUser(benchmarkBody));
    assertEquals((await invalid.json()).results[0].status, "invalid");
    providerStatus = 429;
    const limited = await handleTestApiKey(postAsUser(benchmarkBody));
    assertEquals((await limited.json()).results[0].status, "limited");
  } finally {
    restore();
  }
});
