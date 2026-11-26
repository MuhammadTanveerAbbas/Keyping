/**
 * Run report normalization and export.
 *
 * A run row is untrusted input from PostgREST. The database constrains each
 * key preview to at most four characters, but a row is dropped here if a
 * longer value is present. That keeps a full key from reaching the screen or
 * the export even if a bad writer bypassed the schema.
 */

import { buildCsv } from "@/lib/csv";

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
