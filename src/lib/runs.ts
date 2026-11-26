/**
 * Run report normalization and export.
 *
 * A run row is untrusted input from PostgREST. The database constrains each
 * key preview to at most four characters, but a row is dropped here if a
 * longer value is present. That keeps a full key from reaching the screen or
 * the export even if a bad writer bypassed the schema.
 */

import { buildCsv } from "@/lib/csv";
import { supabase } from "@/integrations/supabase/client";

export type RunOperation = "chat" | "benchmark";

export type Run = {
  id: string;
  user_id: string;
  operation: RunOperation;
  provider: string;
  model: string | null;
  key_previews: string[];
  prompt: string | null;
  result: Record<string, unknown>;
  success_rate: number | null;
  latency_ms: number | null;
  created_at: string;
};

export type RunStatus = "success" | "partial" | "failed" | "unknown";

/** The columns every runs read needs. */
export const RUN_FIELDS =
  "id, user_id, operation, provider, model, key_previews, prompt, result, success_rate, latency_ms, created_at";

/**
 * Returns the last four characters of a key, never the whole value.
 *
 * A key of four characters or fewer is hidden completely so there is no key
 * length at which the full value can be read back from a report.
 */
export function maskKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 4) return "****";
  return trimmed.slice(-4);
}

/** What a caller supplies when a chat or benchmark finishes successfully. */
export type RunRowInput = {
  operation: RunOperation;
  provider: string;
  model: string | null;
  keys: string[];
  prompt: string | null;
  result: Record<string, unknown>;
  successRate: number | null;
  latencyMs: number | null;
};

/** The insert shape. The database fills id and created_at. */
export type RunRow = Omit<Run, "id" | "created_at">;

/**
 * Builds one row for public.runs and masks every key before it is stored.
 *
 * The table allows at most four characters per preview. A full key never
 * reaches the insert, so a later read cannot expose one from a saved report.
 */
export function buildRunRow(input: RunRowInput, userId: string): RunRow {
  const previews = input.keys.slice(0, 4).map(maskKey);
  return {
    user_id: userId,
    operation: input.operation,
    provider: input.provider,
    model: input.model,
    key_previews: previews.length > 0 ? previews : ["****"],
    prompt: input.prompt,
    result: input.result,
    success_rate: input.successRate,
    latency_ms: input.latencyMs,
  };
}

type RunsInsertQuery = {
  insert(row: RunRow): Promise<{ error: { message: string } | null }>;
};

type RunsInsertTable = {
  from(table: "runs"): RunsInsertQuery;
};

// The runs table is not in the generated Database type yet. This is the one
// boundary that describes the insert.
const runsInsertTable = supabase as unknown as RunsInsertTable;

/** Inserts one run row. A failed save never breaks the operation that made it. */
export async function saveRun(
  row: RunRow,
): Promise<{ ok: boolean; message?: string }> {
  try {
    const { error } = await runsInsertTable.from("runs").insert(row);
    if (error) return { ok: false, message: error.message };
    return { ok: true };
  } catch (cause) {
    return {
      ok: false,
      message: cause instanceof Error ? cause.message : "Could not save the run",
    };
  }
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function finiteRate(value: unknown): number | null {
  const rate = finiteNumber(value);
  if (rate === null || rate < 0 || rate > 1) return null;
  return rate;
}

/** A display status derived from the stored success rate. */
export function runStatus(run: Run): RunStatus {
  if (run.success_rate === null) return "unknown";
  if (run.success_rate >= 1) return "success";
  if (run.success_rate > 0) return "partial";
  return "failed";
}

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  success: "Success",
  partial: "Partial",
  failed: "Failed",
  unknown: "Unknown",
};

/**
 * Converts an untrusted query result into rows the interface can render.
 *
 * Rows without an id, with an unsupported operation, or with any preview that
 * is not a short string are dropped rather than repaired. Every later action
 * is addressed by id, and a long preview means the row is not safe to show.
 */
export function normalizeRuns(rows: unknown[]): Run[] {
  if (!Array.isArray(rows)) return [];
  const normalized: Run[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    if (typeof item.id !== "string" || item.id.length === 0) continue;
    if (item.operation !== "chat" && item.operation !== "benchmark") continue;
    if (!Array.isArray(item.key_previews) || item.key_previews.length === 0) continue;

    const previews: string[] = [];
    let unsafe = false;
    for (const preview of item.key_previews) {
      if (typeof preview !== "string" || preview.length === 0 || preview.length > 4) {
        unsafe = true;
        break;
      }
      previews.push(preview);
    }
    if (unsafe) continue;

    const result =
      item.result && typeof item.result === "object" && !Array.isArray(item.result)
        ? (item.result as Record<string, unknown>)
        : {};

    normalized.push({
      id: item.id,
      user_id: typeof item.user_id === "string" ? item.user_id : "",
      operation: item.operation,
      provider: typeof item.provider === "string" ? item.provider : "unknown",
      model: typeof item.model === "string" ? item.model : null,
      key_previews: previews,
      prompt: typeof item.prompt === "string" ? item.prompt : null,
      result,
      success_rate: finiteRate(item.success_rate),
      latency_ms: finiteNumber(item.latency_ms),
      created_at: typeof item.created_at === "string" ? item.created_at : new Date().toISOString(),
    });
  }
  return normalized;
}

/**
 * Builds the CSV file body for a list of runs.
 *
 * The result JSON is deliberately not exported. It can hold provider text and
 * token usage, but it is not a safe place to promise that no full key appears.
 * Masked references and the run metadata are enough for a report file.
 */
export function runsToCsv(runs: Run[]): string {
  if (runs.length === 0) return "";
  const headers = [
    "Id",
    "Operation",
    "Provider",
    "Model",
    "Key references",
    "Prompt",
    "Status",
    "Success rate",
    "Latency (ms)",
    "Created at",
  ];
  const rows = runs.map((run) => [
    run.id,
    run.operation,
    run.provider,
    run.model ?? "",
    // Previews stored on a run are already masked and at most four characters.
    run.key_previews.join(" "),
    run.prompt ?? "",
    RUN_STATUS_LABEL[runStatus(run)],
    run.success_rate ?? "",
    run.latency_ms ?? "",
    run.created_at,
  ]);
  return buildCsv("keyping-runs", [headers, ...rows]).content;
}
