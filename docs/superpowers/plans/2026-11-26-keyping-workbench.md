# KeyPing Workbench Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a signed-in Playground, speed and reliability Benchmarks, saved Run reports, and a cleaned dashboard shell to KeyPing without changing the existing key validation path.

**Architecture:** One Supabase Edge Function gains an optional `operation` field with `validate`, `models`, `chat` and `benchmark`. A shared runtime module holds the model catalog and chat adapters. Every operation reuses the current JWT check, fail-closed budget, CORS allowlist and error contract. A new user-owned `runs` table holds reports. The dashboard gains three pages and a flat sidebar.

**Tech Stack:** React 18, Vite 5, TypeScript, pnpm 10.6.5, Tailwind 3, Supabase Auth and Postgres, Deno Edge Functions, vitest.

**Spec:** `docs/superpowers/specs/2026-11-26-keyping-workbench-design.md`

## Global Constraints

- Use project scripts only: `pnpm dev`, `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm check:copy`.
- Deno tests run from `supabase/functions/test-api-key` with `deno test`.
- Git actions require explicit user approval before execution. Do not run any git command until the user confirms.
- `validate` stays the default operation. Existing callers and saved `key_tests` rows must not change.
- Budget: `consumeRequestBudget` is 60 units per 60 seconds and fails closed. No provider call without a charge.
- Cap a benchmark at 4 pairs and a chat at 20 messages. Cap prompt bytes at 32768 and response bytes at 65536. Bulk Test allows at most 50 rows.
- Only hardcoded provider URLs for `models`, `chat` and `benchmark`. Never accept a user URL in these operations. Never log a key, prompt, model response or body.
- UI rules: one tinted neutral ramp, one blue accent, three text roles, 4px spacing grid, 16px icons at 1.5 stroke, sentence case labels, flat active state, named transitions only, no gradients, glow, blur, scale on hover or uppercase tracked labels.
- Copy rules: no em dashes, no emoji icons, no exclamation marks in interface text, no invented metrics. `pnpm check:copy` must pass.
- Update `docs/diagrams.md` in the same change that adds the `runs` table and the new request flow.

## Review Focus

- A non chat provider, or `custom`, sent to the playground must show a clear unsupported state, not an empty picker or a crash. Pinned in Task 1 and Task 6.
- A benchmark with more than 4 pairs, or a pair with an unsupported provider, must be rejected before any budget charge. Pinned in Task 3 and Task 7.
- An oversized prompt or key must be rejected before a provider call, with no secret in the log. Pinned in Task 2 and Task 3.
- A chat over 20 messages or a run that exhausts the budget must fail with a clear message, not a silent zero. Pinned in Task 3 and Task 7.
- A saved run must carry masked references only, including in CSV export. Pinned in Task 4 and Task 8.

---

### Task 1: Operation contract and chat capability

**Files:**
- Modify: `supabase/functions/_shared/api-contract.ts`
- Modify: `supabase/functions/_shared/provider-contract.ts`
- Test: `supabase/functions/test-api-key/api-contract_test.ts` (create)

**Interfaces:**
- Consumes: `ProviderId`, `ValidationCheck` from `provider-contract.ts`.
- Produces: `Operation`, `normalizeOperation(value: unknown): Operation`, `ChatMessage`, `TokenUsage`, `ModelListRequest`, `ModelListResponse`, `ChatRequest`, `ChatResponse`, `BenchmarkPair`, `BenchmarkRequest`, `BenchmarkPairResult`, `BenchmarkResponse`; error codes `CHAT_UNSUPPORTED`, `MODEL_LIST_UNAVAILABLE`, `INVALID_MODEL`, `PROMPT_TOO_LARGE`, `TOO_MANY_PAIRS`; `CHAT_PROVIDERS` and `isChatProvider(provider: ProviderId): boolean` from `provider-contract.ts`; `chatSupported: boolean` added to `ProviderCapability` with `true` only for openai, anthropic, groq and gemini.

- [ ] **Step 1: Write the failing test**

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd supabase/functions/test-api-key && deno test api-contract_test.ts`
Expected: FAIL with module or export not found.

- [ ] **Step 3: Add the types, error codes, helper and capability flag**

`normalizeOperation` returns `"validate"` for `undefined` and throws an `Error` for any unknown string. Keep `calculateHealthScore` unchanged. Add `chatSupported` to every provider in `PROVIDER_CAPABILITIES`, `true` only for the four chat providers. Export `CHAT_PROVIDERS` as a readonly array.

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd supabase/functions/test-api-key && deno test api-contract_test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/_shared/api-contract.ts supabase/functions/_shared/provider-contract.ts supabase/functions/test-api-key/api-contract_test.ts
git commit -m "feat: add operation contract and chat capability flags"
```

### Task 2: Provider runtime adapter

**Files:**
- Create: `supabase/functions/_shared/provider-runtime.ts`
- Test: `supabase/functions/test-api-key/provider-runtime_test.ts` (create)

**Interfaces:**
- Consumes: `ProviderId`, `RateLimitInfo`, `StructuredApiError`, `ChatMessage`, `TokenUsage` from Task 1.
- Produces: `MAX_PROMPT_BYTES = 32768`, `MAX_RESPONSE_BYTES = 65536`, `listModels(provider: ProviderId, apiKey: string): Promise<{ models: string[]; rateLimit?: RateLimitInfo }>`, `chatCompletion(provider: ProviderId, apiKey: string, model: string, messages: ChatMessage[]): Promise<{ text: string; usage: TokenUsage; latencyMs: number; rateLimit?: RateLimitInfo; error?: StructuredApiError }>`.

- [ ] **Step 1: Write the failing tests**

```ts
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
```

Import `assertEquals`, `assertRejects` and `assertStringIncludes` from `@std/assert`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd supabase/functions/test-api-key && deno test provider-runtime_test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the adapter**

Use `fetchWithRetry` from `_shared/retry.ts` with the same 8 second timeout as validation. Hardcode GET model endpoints and POST chat endpoints for openai, anthropic, groq and gemini. Parse model ids from each provider's own response shape. Parse token usage into `TokenUsage` and rate limit headers with `getRateLimitInfo` from `test-api-key/providers.ts`. Throw an `Error` on non chat providers, unknown models and oversized prompts. Never accept a URL argument. Never log the key, messages or response body.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd supabase/functions/test-api-key && deno test provider-runtime_test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/_shared/provider-runtime.ts supabase/functions/test-api-key/provider-runtime_test.ts
git commit -m "feat: add provider model and chat runtime"
```

### Task 3: Handler operation dispatch and budget cost

**Files:**
- Modify: `supabase/functions/test-api-key/handler.ts`
- Test: `supabase/functions/test-api-key/handler_test.ts`

**Interfaces:**
- Consumes: `normalizeOperation`, `ChatRequest`, `BenchmarkRequest` from Task 1; `listModels`, `chatCompletion` from Task 2; `consumeRequestBudget(userId)` already in `handler.ts`.
- Produces: `budgetCost(body: Record<string, unknown>): number`, exported for tests. Responses for `models`, `chat` and `benchmark` operations.

- [ ] **Step 1: Write the failing tests**

```ts
Deno.test("budgetCost charges one unit per call and caps a chat at 20", () => {
  assertEquals(budgetCost({ operation: "validate" }), 1);
  assertEquals(budgetCost({ operation: "models" }), 1);
  assertEquals(budgetCost({ operation: "chat", messages: [{}, {}, {}] }), 3);
  assertEquals(budgetCost({ operation: "benchmark", pairs: [{}, {}, {}, {}] }), 4);
  assertThrows(() => budgetCost({ operation: "chat", messages: Array(21).fill({}) }));
});

Deno.test("an oversized key is rejected with 400", async () => {
  const response = await handleTestApiKey(new Request("https://function.example", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer valid-test-token" },
    body: JSON.stringify({ operation: "validate", provider: "openai", apiKey: "x".repeat(600) }),
  }));
  assertEquals(response.status, 400);
});

Deno.test("benchmark rejects more than four pairs before any provider call", async () => {
  const response = await handleTestApiKey(new Request("https://function.example", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer valid-test-token" },
    body: JSON.stringify({ operation: "benchmark", pairs: Array(5).fill({}), prompt: "hi" }),
  }));
  assertEquals(response.status, 400);
  assertEquals((await response.json()).errorDetails.code, "TOO_MANY_PAIRS");
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd supabase/functions/test-api-key && deno test handler_test.ts`
Expected: FAIL because `budgetCost` is not exported and the operation is unknown.

- [ ] **Step 3: Dispatch operations before the existing validation logic**

After auth and body read, call `normalizeOperation`. Validate shape: a benchmark has 1 to 4 pairs, each with a provider in `CHAT_PROVIDERS`, a key and a model; a chat has 1 to 20 messages. Compute `cost = budgetCost(body)` and charge with that many `consumeRequestBudget(callerId)` calls before any provider call. Return 429 on the first refusal. Keep the `validate` body and response identical to today. Return operation specific JSON for the other three. Use `errorResponse` for structured errors and `logEvent` only with fixed labels, provider ids and status codes.

- [ ] **Step 4: Run the tests and the full Deno suite**

Run: `cd supabase/functions/test-api-key && deno test`
Expected: PASS, including the existing CORS and method regressions.

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/test-api-key/handler.ts supabase/functions/test-api-key/handler_test.ts
git commit -m "feat: dispatch playground operations with per-call budget"
```

### Task 4: Runs table, RLS and diagrams

**Files:**
- Modify: `supabase/database/structure.sql`, `supabase/database/security.sql`, `supabase/database/upgrade.sql`, `docs/diagrams.md`
- Test: `src/test/sql-contract.test.ts` (create)

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `public.runs` with columns `id`, `user_id`, `operation` in `('chat','benchmark')`, `provider`, `model`, `key_previews TEXT[]`, `prompt`, `result JSONB`, `success_rate`, `latency_ms`, `created_at`; owner-only RLS policies and grants; cleanup in `delete_user_account`.

- [ ] **Step 1: Write the failing test**

```ts
it("defines owner-only runs access in both database paths", () => {
  const structure = readFileSync("supabase/database/structure.sql", "utf8");
  const security = readFileSync("supabase/database/security.sql", "utf8");
  const upgrade = readFileSync("supabase/database/upgrade.sql", "utf8");
  expect(structure).toContain("CREATE TABLE IF NOT EXISTS public.runs");
  expect(structure).toContain("operation IN ('chat', 'benchmark')");
  for (const path of [security, upgrade]) {
    expect(path).toContain("public.runs");
    expect(path).toContain("user_id = auth.uid()");
  }
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test -- src/test/sql-contract.test.ts`
Expected: FAIL because the table is not defined.

- [ ] **Step 3: Add the table, policies and documentation**

Mirror the `key_tests` block: cascade user foreign key, indexes on user id, created at and operation, constraints on previews length 1 to 4, prompt length at most 32768, result object, success rate 0 to 1 and nonnegative latency. Add four RLS policies named "Users can view/insert/update/delete own runs" using `user_id = auth.uid()`, grants to authenticated and service_role, and a delete in `delete_user_account`. Add the same table to `upgrade.sql` in its create-if-missing section. Add `runs` to the ER diagram and the new operation flow to the request diagram in `docs/diagrams.md`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test -- src/test/sql-contract.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add supabase/database/structure.sql supabase/database/security.sql supabase/database/upgrade.sql docs/diagrams.md src/test/sql-contract.test.ts
git commit -m "feat: add runs table with owner-only access"
```

### Task 5: Typed client wrappers

**Files:**
- Modify: `src/lib/edge-function.ts`, `src/lib/providers.ts`
- Test: `src/test/edge-function.test.ts`

**Interfaces:**
- Consumes: request and response types from Task 1, `CHAT_PROVIDERS` from Task 1.
- Produces: `invokeModels(body: ModelListRequest): Promise<ModelListResponse>`, `invokeChat(body: ChatRequest): Promise<ChatResponse>`, `invokeBenchmark(body: BenchmarkRequest): Promise<BenchmarkResponse>`; `CHAT_PROVIDERS` and `isChatProvider` re-exported from `src/lib/providers.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
it("each wrapper sends its operation and validates the response shape", async () => {
  invoke.mockResolvedValueOnce({
    data: { operation: "chat", text: "ok", usage: {}, latencyMs: 10 },
    error: null,
  });
  await invokeChat({ operation: "chat", provider: "openai", apiKey: "k", model: "m", messages: [] });
  expect(invoke).toHaveBeenCalledWith("test-api-key", expect.objectContaining({
    body: expect.objectContaining({ operation: "chat" }),
  }));
});

it("rejects a response with the wrong operation", async () => {
  invoke.mockResolvedValueOnce({ data: { operation: "models", models: [] }, error: null });
  await expect(invokeChat({ operation: "chat", provider: "openai", apiKey: "k", model: "m", messages: [] }))
    .rejects.toMatchObject({ name: "EdgeFunctionError" });
});
```

Use the module mock and the `invoke` handle already at the top of `src/test/edge-function.test.ts`. Do not add a new mock helper.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test -- src/test/edge-function.test.ts`
Expected: FAIL because the wrappers do not exist.

- [ ] **Step 3: Add a shared invoke helper and the three wrappers**

Factor the error parsing already in `invokeTestApiKey` into `invokeOperation<T>(body, expectedOperation)`. Keep `invokeTestApiKey` calling it with `validate` and keep its current behaviour. Each new wrapper checks `data.operation === expectedOperation` before returning, and throws `EdgeFunctionError` otherwise. Do not change `describeEdgeFunctionError`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm test -- src/test/edge-function.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/edge-function.ts src/lib/providers.ts src/test/edge-function.test.ts
git commit -m "feat: add typed playground client wrappers"
```

### Task 6: Playground page

**Files:**
- Create: `src/lib/playground.ts`, `src/hooks/usePlayground.ts`, `src/pages/PlaygroundPage.tsx`
- Modify: `src/App.tsx`, `src/components/dashboard/pageMeta.ts`, `src/components/CommandPalette.tsx`
- Test: `src/test/playground.test.ts` (create)

**Interfaces:**
- Consumes: `invokeModels`, `invokeChat`, `isChatProvider` from Task 5; `ChatMessage`, `ChatResponse` from Task 1.
- Produces: `buildChatRequest(provider: ProviderId, key: string, model: string, messages: ChatMessage[]): ChatRequest`, `summarizeChat(messages: ChatMessage[], response: ChatResponse): { messageCount: number; latencyMs: number; totalTokens?: number }`, `usePlayground()` returning `{ chatProviders, models, loadModels, send, loading, error, result }`.

- [ ] **Step 1: Write the failing tests**

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test -- src/test/playground.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Build the page and wire the route**

`buildChatRequest` throws `CHAT_UNSUPPORTED` for a provider outside `CHAT_PROVIDERS`. The hook loads models only after a key is entered, caches them per provider and key preview, and calls `invokeChat` on send with up to 20 messages. The page uses `PageShell`, `PageHeader` and `Panel`, shows one masked key chip, a model select, a message list, a composer and a response summary with tabular figures. A non chat provider renders the exact sentence "This provider does not support chat." with no picker. Add the route `/dashboard/playground`, its `pageMeta` entry and a command palette item.

- [ ] **Step 4: Run the focused checks**

Run: `pnpm test -- src/test/playground.test.ts && pnpm typecheck && pnpm check:copy`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/playground.ts src/hooks/usePlayground.ts src/pages/PlaygroundPage.tsx src/App.tsx src/components/dashboard/pageMeta.ts src/components/CommandPalette.tsx src/test/playground.test.ts
git commit -m "feat: add model playground page"
```

### Task 7: Benchmarks page

**Files:**
- Create: `src/lib/benchmark.ts`, `src/hooks/useBenchmarks.ts`, `src/pages/BenchmarksPage.tsx`
- Modify: `src/App.tsx`, `src/components/dashboard/pageMeta.ts`, `src/components/CommandPalette.tsx`
- Test: `src/test/benchmark.test.ts` (create)

**Interfaces:**
- Consumes: `invokeBenchmark`, `isChatProvider` from Task 5; `BenchmarkPair`, `BenchmarkResponse` from Task 1.
- Produces: `buildBenchmarkRequest(pairs: BenchmarkPair[], prompt: string): BenchmarkRequest`, `summarizeBenchmark(response: BenchmarkResponse): { successRate: number; fastest?: { provider: string; model: string; latencyMs: number } }`, `useBenchmarks()` returning `{ pairs, addPair, run, loading, error, result }`.

- [ ] **Step 1: Write the failing tests**

```ts
it("rejects a fifth pair before a request is built", () => {
  expect(() => buildBenchmarkRequest(Array(5).fill(pair), "hi")).toThrow("TOO_MANY_PAIRS");
});

it("computes success rate from the returned results", () => {
  const result = summarizeBenchmark({ operation: "benchmark", results: [
    { provider: "openai", model: "m", keyPreview: "ab12", status: "valid", usage: {}, latencyMs: 100 },
    { provider: "groq", model: "m", keyPreview: "cd34", status: "invalid", usage: {}, latencyMs: 100 },
  ], successRate: 0.5 });
  expect(result.successRate).toBe(0.5);
  expect(result.fastest?.provider).toBe("openai");
});
```

Define `pair` as a valid `BenchmarkPair` in the test file. Add a hook test that pins the budget exhaustion case: when `result.results` has fewer entries than pairs, the hook sets an error that names the missing count, not an empty result.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test -- src/test/benchmark.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Build the page and wire the route**

`buildBenchmarkRequest` rejects more than 4 pairs, duplicate provider and model pairs, a non chat provider and a prompt over 32768 bytes. The page lets the user add up to 4 rows of provider, key, model, then one shared prompt. Results show one chart with a muted grid and a single accent on the fastest pair, plus a short table of latency, status, tokens and masked key. Add the route, `pageMeta` entry and palette item.

- [ ] **Step 4: Run the focused checks**

Run: `pnpm test -- src/test/benchmark.test.ts && pnpm typecheck && pnpm check:copy`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/benchmark.ts src/hooks/useBenchmarks.ts src/pages/BenchmarksPage.tsx src/App.tsx src/components/dashboard/pageMeta.ts src/components/CommandPalette.tsx src/test/benchmark.test.ts
git commit -m "feat: add speed benchmark page"
```

### Task 8: Run reports and masked export

**Files:**
- Create: `src/lib/runs.ts`, `src/hooks/useRuns.ts`, `src/pages/ReportsPage.tsx`
- Modify: `src/App.tsx`, `src/components/dashboard/pageMeta.ts`, `src/components/CommandPalette.tsx`, `src/pages/HistoryPage.tsx`
- Test: `src/test/runs.test.ts` (create)

**Interfaces:**
- Consumes: `runs` table from Task 4.
- Produces: `type Run = { id: string; user_id: string; operation: "chat" | "benchmark"; provider: string; model: string | null; key_previews: string[]; prompt: string | null; result: Record<string, unknown>; success_rate: number | null; latency_ms: number | null; created_at: string }`; `maskKey(key: string): string` returning the last 4 characters; `normalizeRuns(rows: unknown[]): Run[]`; `runsToCsv(runs: Run[]): string`; `useRuns()` returning `{ runs, loading, error, refresh, removeRun }`.

- [ ] **Step 1: Write the failing tests**

```ts
it("masks a key to its last four characters", () => {
  expect(maskKey("sk-live-91QK")).toBe("91QK");
});

it("CSV export contains masked references only", () => {
  const csv = runsToCsv([{
    id: "r1", user_id: "u1", operation: "benchmark", provider: "openai",
    model: "m", key_previews: ["91QK"], prompt: "hi", result: {},
    success_rate: 1, latency_ms: 100, created_at: "2026-01-01T00:00:00Z",
  }]);
  expect(csv).toContain("91QK");
  expect(csv).not.toContain("sk-live");
});

it("drops a row whose key preview is longer than four characters", () => {
  expect(normalizeRuns([{ id: "r2", key_previews: ["sk-live-91QK"] }])).toEqual([]);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test -- src/test/runs.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Build the page and wire the route**

The hook reads `public.runs` scoped by `user_id`, ordered by `created_at`, limited to 500, with the same request guard as `useHistory`. Subscribe it to `notifyDataChanged(["runs"])`. The page lists runs with operation, provider, model, status, latency and time, opens a detail view with the transcript or per pair results, and exports CSV through `runsToCsv`. Add the route, `pageMeta` entry and palette item. In `HistoryPage`, add an action on a valid saved key that links to `/dashboard/playground?provider=<id>` and carries no key value.

- [ ] **Step 4: Run the focused checks**

Run: `pnpm test -- src/test/runs.test.ts && pnpm typecheck && pnpm check:copy`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/runs.ts src/hooks/useRuns.ts src/pages/ReportsPage.tsx src/pages/HistoryPage.tsx src/App.tsx src/components/dashboard/pageMeta.ts src/components/CommandPalette.tsx src/test/runs.test.ts
git commit -m "feat: add masked run reports and export"
```

### Task 9: Sidebar and dashboard cleanup

**Files:**
- Create: `src/components/dashboard/nav.ts`
- Modify: `src/components/DashboardLayout.tsx`, `src/components/dashboard/ui.tsx`, `src/index.css`, `src/components/dashboard/Overview.tsx`
- Test: `src/test/dashboard-layout.test.tsx`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `navSections` from `dashboard/nav.ts` with sections `Test`, `Review`, `Workspace` and items in the order Tester, Playground, Benchmarks, Bulk test / Analytics, History, Run reports, Expiry alerts / Team.

- [ ] **Step 1: Write the failing test**

```tsx
it("orders the sidebar sections and uses sentence case labels", () => {
  expect(navSections.map((s) => s.label)).toEqual(["Test", "Review", "Workspace"]);
  expect(navSections[0]!.items.map((i) => i.label)).toEqual(["Tester", "Playground", "Benchmarks", "Bulk test"]);
});
```

Add a DOM assertion that the active row has no gradient class and that section labels do not use uppercase tracking classes.

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test -- src/test/dashboard-layout.test.tsx`
Expected: FAIL because `nav.ts` does not exist.

- [ ] **Step 3: Apply the UI passes in order**

Spacing first: 4px grid, equal row heights, aligned icon columns. Color second: one neutral ramp, one blue accent, hairline borders, flat active surface step. Icons third: one lucide set at 16px and 1.5 stroke, no per icon colors. Copy fourth: sentence case labels, replace the greeting and "Command center" wording with specific copy about keys and tests, give the empty state one next action. Type fifth: reduce heading weight to 600, remove negative tracking on small text. Layout sixth: sidebar 240 to 280px, footer holds collapse and account menu, apply the same structure to the mobile nav. Details and motion last: nested radii, tabular figures, named transitions only, no looping motion. In `index.css` change `overflow-x: hidden` to `clip`, remove `--primary-glow`, remove the radial dot grid, keep the reduced motion block.

- [ ] **Step 4: Run the full verification**

Run: `pnpm test && pnpm typecheck && pnpm lint && pnpm check:copy && pnpm build`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/components/dashboard/nav.ts src/components/DashboardLayout.tsx src/components/dashboard/ui.tsx src/index.css src/components/dashboard/Overview.tsx src/test/dashboard-layout.test.tsx
git commit -m "refactor: flatten dashboard shell and sidebar"
```

### Task 10: Raise the Bulk Test cap

**Files:**
- Create: `src/lib/bulk.ts`
- Modify: `src/pages/BulkTestPage.tsx`
- Test: `src/test/bulk.test.ts` (create)

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `MAX_ROWS = 50` from `src/lib/bulk.ts`.

- [ ] **Step 1: Write the failing test**

```ts
it("allows fifty bulk rows", () => {
  expect(MAX_ROWS).toBe(50);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm test -- src/test/bulk.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Move the cap into the shared module**

Create `src/lib/bulk.ts` exporting `MAX_ROWS = 50`. Remove the local `MAX_ROWS = 10` from `BulkTestPage.tsx` and import the constant. Keep the row id generator, validation and 10 minute key clearing unchanged.

- [ ] **Step 4: Run the focused checks**

Run: `pnpm test -- src/test/bulk.test.ts && pnpm typecheck`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/bulk.ts src/pages/BulkTestPage.tsx src/test/bulk.test.ts
git commit -m "feat: allow fifty bulk test rows"
```
