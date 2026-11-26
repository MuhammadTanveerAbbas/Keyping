/**
 * Signed-in reads of the user's runs.
 *
 * The hook mirrors useHistory: a bounded query, a request guard so a slow
 * response cannot overwrite a newer one, and a data-event subscription so a
 * deletion on another page refreshes this list.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import {
  onDataChanged,
  notifyDataChanged,
  type Dataset,
} from "@/lib/data-events";
import { createRequestGuard } from "./rows";
import { RUN_FIELDS, normalizeRuns, runStatus, type Run, type RunStatus } from "@/lib/runs";

/**
 * The runs table exists in SQL but is not in the generated Database type yet.
 * This file cannot edit that generated file, so the table name and its query
 * are described at this one boundary. Returned rows are still normalized.
 */
type RunsResponse = {
  data: unknown[] | null;
  error: { message: string } | null;
};

type RunsQuery = {
  eq(column: string, value: string): RunsQuery;
  order(column: string, options: { ascending: boolean }): RunsQuery;
  limit(count: number): RunsQuery;
  then: Promise<RunsResponse>["then"];
};

type RunsTable = {
  from(table: "runs"): {
    select(fields: string): RunsQuery;
    delete(): { eq(column: string, value: string): Promise<RunsResponse> };
  };
};

const runsTable = supabase as unknown as RunsTable;

// `runs` is not in the shared Dataset union yet. This task cannot edit
// data-events.ts, so the new dataset name is cast at this single boundary.
const RUNS_DATASET = "runs" as Dataset;

export function useRuns() {
  const { user } = useAuth();
  const [runs, setRuns] = useState<Run[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterOperation, setFilterOperation] = useState("all");
  const [filterProvider, setFilterProvider] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const guard = useRef(createRequestGuard());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const fetchRuns = useCallback(async () => {
    const isCurrent = guard.current.begin();

    if (!user) {
      if (!isCurrent()) return;
      setRuns([]);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    // Row level security already scopes this to the caller. The explicit
    // filter keeps the query self describing and matches the user_id index.
    let query = runsTable
      .from("runs")
      .select(RUN_FIELDS)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(500);

    if (filterOperation !== "all") query = query.eq("operation", filterOperation);
    if (filterProvider !== "all") query = query.eq("provider", filterProvider);

    const { data, error: queryError } = await query;

    if (!isCurrent() || !mounted.current) return;

    if (queryError) {
      setError(queryError.message);
      setRuns([]);
    } else {
      setRuns(normalizeRuns(data ?? []));
    }
    setLoading(false);
  }, [user, filterOperation, filterProvider]);

  useEffect(() => {
    void fetchRuns();
  }, [fetchRuns]);

  // A run saved or deleted while this page is mounted refreshes the list.
  useEffect(
    () => onDataChanged([RUNS_DATASET], () => void fetchRuns()),
    [fetchRuns],
  );

  const removeRun = useCallback(async (id: string): Promise<{ ok: boolean; message?: string }> => {
    const { error: deleteError } = await runsTable.from("runs").delete().eq("id", id);
    if (deleteError) {
      return { ok: false, message: deleteError.message };
    }
    setRuns((previous) => previous.filter((run) => run.id !== id));
    notifyDataChanged(RUNS_DATASET);
    return { ok: true };
  }, []);

  // Status is derived from success_rate, so it is filtered here rather than
  // sent to PostgREST as a column comparison.
  const visibleRuns = useMemo(() => {
    if (filterStatus === "all") return runs;
    return runs.filter((run) => runStatus(run) === (filterStatus as RunStatus));
  }, [runs, filterStatus]);

  return {
    runs: visibleRuns,
    loading,
    error,
    refresh: fetchRuns,
    removeRun,
    filterOperation,
    setFilterOperation,
    filterProvider,
    setFilterProvider,
    filterStatus,
    setFilterStatus,
  };
}
