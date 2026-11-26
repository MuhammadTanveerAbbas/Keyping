# KeyPing workbench expansion design

Date: 2026-11-26
Status: draft for approval

## Intent and why

KeyPing currently validates API keys and records the result. The free tools in this space do a single check and stop. The user wants KeyPing to be the place someone goes to test an API properly: pick a key, exercise real models, compare them, and leave with a report.

The user confirmed three scope choices:

1. Signed-in users only.
2. Provider models only, no arbitrary HTTP endpoints.
3. Benchmarks measure speed and reliability, not answer quality.

## Goals

1. Add a Playground page. The user picks a supported provider key, sees the models available for that provider, picks a model, sends chat messages, and gets a response report with status, latency, token use and the masked key reference.
2. Add a Benchmarks page. The user picks up to four provider and model pairs, sends one prompt to all of them, and compares latency, success rate, token use and rate limit signals.
3. Add a Run reports page. Every playground chat and benchmark run is saved with a masked key, viewable in detail, filterable on that page, and exportable as CSV.
4. Enhance existing surfaces: raise the Bulk Test cap from 10 rows to 50, and add an "Open in playground" action on a saved valid key.
5. Redesign the dashboard sidebar and clean the dashboard UI under the unslop and hallmark rules, including the duplicated mobile nav and the Overview copy.
6. Keep the existing key validation path working exactly as it does today.

## Non-goals

1. No public or anonymous access to the new tools.
2. No user-supplied URLs in the playground. Requests go only to hardcoded provider endpoints.
3. No answer quality scoring, judge model or rubric grading.
4. No email or webhook delivery for expiry alerts in this phase. The alerts page already says delivery is not connected, and connecting it needs a mail provider and credentials.
5. No team sharing of run reports in this phase. Team sharing of key tests stays as it is.
6. No new provider validators. Notion stays declared in the database constraint but unimplemented in the contract. AWS and Supabase stay limited.
7. No repeated trials in a benchmark and no carrying a full key between pages.

## Anti-goals

1. Breaking the current `validate` contract or the saved key history shape.
2. Showing, logging or exporting a raw API key anywhere. Reports carry a masked reference only.
3. Logging a user prompt or response body. The existing `logEvent` is secret-free and stays that way.
4. Letting one benchmark bypass the per-user rate limit.
5. Bringing back gradients, glow, blur layers, hover scale, uppercase tracked labels, emoji icons or looping motion in the dashboard.

## Constraints

1. Stack: React 18, Vite 5, TypeScript, pnpm 10.6.5, Tailwind 3, Supabase Auth and Postgres, Supabase Edge Functions.
2. Project scripts: `dev`, `build`, `typecheck`, `lint`, `test`, `check:copy`. Use these, not invented commands.
3. The Edge Function gateway runs with `verify_jwt = true`. All new operations keep that auth path, the CORS allowlist, the 160 KB body cap and the secret-free `logEvent`.
4. The live budget is `consume_request_budget` at 60 units per 60 seconds and it fails closed. Every new operation goes through it.
5. The private schema holds the RLS helpers and the rate limiter. It is not exposed over PostgREST. New tables need owner-only RLS in `security.sql` and a path in `upgrade.sql` for existing databases.
6. The machine has 4 CPU threads and about 8 GB RAM. Run one heavy process at a time.
7. `docs/diagrams.md` states that a diagram must change in the same change as the implementation. Update it for the new tables and the new request flow.
8. Font system is real work and stays: PT Sans for body, Bricolage Grotesque for display, Roboto Condensed for mono and figures. Reduce display weight from 700 to 600 at most.
9. No em dashes, no emoji as icons, no invented metrics or testimonials in copy.

## Approaches

### A. Extend the existing Edge Function (picked)

Add an optional `operation` field to `TestApiKeyRequest` with values `validate`, `models`, `chat` and `benchmark`. `validate` stays the default so every current caller is unchanged. Add a shared adapter module for model lists and chat calls. The handler dispatches on the operation before the existing provider logic, and every path uses the same JWT check, rate limiter, CORS allowlist and structured error contract.

Files expected to change:

- `supabase/functions/_shared/api-contract.ts` (operation field, separate response types for chat, models and benchmark, token usage fields, chat error codes)
- `supabase/functions/_shared/provider-contract.ts` (chat capability flag and model allowlist)
- `supabase/functions/test-api-key/providers.ts` and a new adapter module (POST chat calls, model catalog, token parsing)
- `supabase/functions/test-api-key/handler.ts` (operation dispatch, `validate` path untouched) and its test files
- `supabase/database/structure.sql`, `security.sql`, `upgrade.sql` (runs table, RLS and grants)
- `src/lib/edge-function.ts`, `src/lib/providers.ts` (typed wrappers and capability flags)
- `src/App.tsx` (three lazy routes under `ProtectedRoute`)
- `src/components/DashboardLayout.tsx` (`navSections`, mobile nav, header and account menu)
- `src/components/dashboard/pageMeta.ts`, `src/components/CommandPalette.tsx`
- `src/components/dashboard/ui.tsx`, `src/index.css` (UI cleanup)
- `src/components/dashboard/Overview.tsx` (copy and decoration cleanup)
- new pages under `src/pages/`
- `docs/diagrams.md`

Tradeoff: the handler grows, but there is one security boundary, one rate limit and one error contract. This is the smallest coherent first version.

### B. Separate Edge Functions (considered, not picked)

Add `playground-chat`, `list-models` and `benchmark` as their own functions with shared private helpers. Each gets an independent budget and can scale alone.

Tradeoff: three more deployments, repeated auth and rate-limit wiring, and more surface to review. Rejected for v1. The existing shared origin module already records drift caused by this kind of duplication.

### C. Promote RequestLab as the playground (dropped)

Reuse the existing generic HTTP tester and add client-side model presets.

Tradeoff: it sends keys from the browser, conflicts with the provider-only decision, and drops the server-side promise. Dropped.

## Decisions carried forward

1. Model listing and chat are available only for providers whose key can call an LLM style endpoint: OpenAI, Anthropic, Groq and Gemini. Stripe, GitHub, X, Supabase and AWS show a clear "not supported for chat" state instead of an empty picker.
2. The existing limiter charges one unit per Edge Function call. A benchmark makes N provider calls, so it must charge N units, either through N budget calls or a cost parameter. Cap a run at four models and a chat at 20 messages. Note that 60 units per 60 seconds is tight for a four-model benchmark, so the cost model is a build-time decision recorded below.
3. Model list calls go to hardcoded provider URLs. No user URL reaches the Edge Function in these operations. The `custom` and SSRF path is excluded from the new operations. Prompt and response bytes are capped.
4. New operations need their own response types and client wrappers. The current `invokeTestApiKey` expects a `status` string, so a chat response must not be forced into that shape.
5. Runs are a new user-owned table, separate from `key_tests`. Validation results keep their current table and shape.
6. Run reports store the provider, model, masked key reference, prompt, result JSON, latency, token use and status. The raw key is never written.
7. CSV export of a run includes the masked reference only.

### Calls made by the lead after the builder review

These were marked as my calls because the project or a sensible default answers them. You can override any of them when you approve the doc.

8. "Open in playground" navigates with provider and model preselected and asks the user to paste the key again. No key is carried in page state, session storage or local storage. This follows the privacy promise that full keys are never written.
9. History keeps only key validation tests. Run reports owns every chat and benchmark run with its own filters and detail view. This avoids a second query or union in History.
10. One benchmark run is one row with up to four per-pair results in result JSON. Success rate is the share of those calls that returned a valid response. There are no repeated trials in v1.
11. A chat is one provider call per user message, carrying up to 20 messages as context. Each message charges one budget unit. The report aggregates latency and token use across the messages.
12. Each benchmark pair carries its own key, so the request is an array of provider, model and key triples. The run stores one masked reference per pair, not one shared reference.

## UI direction

- Product: KeyPing tests API keys against providers and reports validity, latency, scopes and health, then lets the user exercise real models and compare speed and reliability.
- Character: exact, steady, instrument-like.
- World: a calibration bench with labeled ports, a probe and a readout. Cool graphite neutrals, one signal accent.
- Moments: the response transcript with token and latency marks, and one latency trace chart on a muted grid.
- Signature: the masked key chip with its last four characters beside the active model.

Sidebar structure, flat and sentence case:

- Test: Tester, Playground, Benchmarks, Bulk test
- Review: Analytics, History, Run reports, Expiry alerts
- Workspace: Team
- Pinned at bottom: Settings
- Footer outside nav: collapse control and account menu

Benchmarks stays under Test because it runs calls. Run reports stays under Review because it reads results. Section labels are sentence case, not tracked capitals.

Audit findings to fix:

- `DashboardLayout.tsx:138` tracked capital labels, `153-159`, `208-209`, `246` blue gradients, colored shadows, scale and `transition-all`.
- `DashboardLayout.tsx:166`, `216` blur overlays on the active row.
- `DashboardLayout.tsx:170-173`, `220-223` gradient icon tiles with inset shadows.
- `DashboardLayout.tsx:180`, `230` icon scale and drop shadow on hover.
- `DashboardLayout.tsx:280` backdrop blur bar, `296` nine pixel labels.
- `DashboardLayout.tsx:374`, `381` gradient avatar and menu header.
- The duplicated mobile nav needs the same flat treatment.
- `dashboard/ui.tsx:8`, `11`, `17` `transition-all`, `172`, `176` hover lift and scale, `181` capitals label, `14`, `95` shadow heavy panels.
- `index.css:52` unused `--primary-glow` token, `130-132` weight 700 with negative tracking, `150-154` radial dot grid, `9-16` looping marquee, `91` `overflow-x: hidden` and `171-177` hidden scrollbars. Change overflow to `clip` and allow visible scrollbars where content scrolls.
- `Overview.tsx:14`, `55` Sparkles decoration, `36-41`, `316` greeting plus tracked capitals, `50-54`, `74-79` gradient banners, blur blobs and colored shadows, `111`, `123` meaningless violet, `128-139`, `291-302` template cards with hover lift, `317-318` generic "command center" copy, `181` empty state without a next action.

Rules for the redesign: one tinted neutral ramp, one blue accent, three text roles, 4px spacing grid, 16px icons at 1.5 stroke, one icon set, hairline borders, flat active state as a surface step with a hairline, named transitions only, one short entrance on load. Replace the greeting and generic dashboard copy with specific copy about keys and tests. Give the empty state one next action. The benchmark chart gets one accent and a muted grid. No generated images in the dashboard.

## What is left to the builder

1. Decide the cost model before code: N `consume_request_budget` calls per benchmark, or a cost parameter in `consume_rate_limit`. Decide whether the 60 per 60 second allowance needs a separate benchmark budget.
2. Confirm the exact model list and chat endpoints and request and response shapes for OpenAI, Anthropic, Groq and Gemini against the installed SDK or provider docs. No chat capability exists today. `ProviderRequest` is GET only and `ValidationResult` has no token usage, so this is the main work.
3. Decide whether model list calls consume a rate limit unit. The default in this doc is no, with a short cache in the function instance.
4. Add typed contract tests for the four operations, a run save and RLS test, and update `docs/diagrams.md` in the same change.
5. Keep the first screen of each new page inside the existing `PageShell`, `PageHeader` and `Panel` components, with the UI rules above applied to those shared components.
