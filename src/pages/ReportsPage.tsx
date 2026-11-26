import { format, isValid } from "date-fns";
import { ArrowLeft, Download, FileText, RefreshCw, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  dashSelectContent,
  dashSelectTrigger,
  EmptyState,
  ErrorState,
  Notice,
  PageHeader,
  PageShell,
  Panel,
  SkeletonBlock,
  Stat,
  StatGrid,
} from "@/components/dashboard/ui";
import { useRuns } from "@/hooks/useRuns";
import { downloadTextFile } from "@/lib/csv";
import { PROVIDERS } from "@/lib/providers";
import {
  RUN_STATUS_LABEL,
  maskKey,
  runStatus,
  runsToCsv,
  type Run,
} from "@/lib/runs";
import { cn } from "@/lib/utils";

function formatRunDate(value: string, pattern: string): string {
  const date = new Date(value);
  return isValid(date) ? format(date, pattern) : "Unknown date";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Adds display dots to a stored preview. Stored data is left untouched. */
function shortPreview(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) return "····****";
  const tail = value.length > 4 ? maskKey(value) : value;
  return `····${tail}`;
}

function providerName(id: string): string {
  return PROVIDERS.find((provider) => provider.id === id)?.name || id;
}

function StatusCell({ run }: { run: Run }) {
  const status = runStatus(run);
  const label = RUN_STATUS_LABEL[status];
  const tone = {
    success: "border-emerald-200 bg-emerald-50 text-emerald-800",
    partial: "border-amber-200 bg-amber-50 text-amber-800",
    failed: "border-red-200 bg-red-50 text-red-800",
    unknown: "border-slate-200 bg-slate-50 text-slate-600",
  }[status];
  return (
    <span className={cn("inline-flex rounded-md border px-2 py-0.5 text-xs font-medium", tone)}>
      {label}
    </span>
  );
}

function ChatDetail({ run }: { run: Run }) {
  const transcript = Array.isArray(run.result.messages)
    ? run.result.messages.filter(isRecord)
    : [];
  const fallbackText = typeof run.result.text === "string" ? run.result.text : null;
  const usage = isRecord(run.result.usage) ? run.result.usage : {};
  const totalTokens = typeof usage.totalTokens === "number" ? usage.totalTokens : null;

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-slate-900">Transcript</h3>
      {transcript.length === 0 && fallbackText === null ? (
        <p className="text-sm text-slate-600">This run has no saved transcript.</p>
      ) : (
        <div className="space-y-2">
          {transcript.map((message, index) => {
            const role = message.role === "assistant" ? "Assistant" : "User";
            const content = typeof message.content === "string" ? message.content : "";
            return (
              <div key={`${role}-${index}`} className="rounded-lg border border-slate-200 p-3">
                <p className="mb-1 text-xs font-medium text-slate-500">{role}</p>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">{content}</p>
              </div>
            );
          })}
          {fallbackText !== null && (
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="mb-1 text-xs font-medium text-slate-500">Assistant</p>
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">{fallbackText}</p>
            </div>
          )}
        </div>
      )}
      {totalTokens !== null && (
        <p className="text-xs text-slate-600">
          Total tokens: <span className="font-mono tabular-nums text-slate-800">{totalTokens}</span>
        </p>
      )}
    </div>
  );
}

function BenchmarkDetail({ run }: { run: Run }) {
  const pairs = Array.isArray(run.result.results) ? run.result.results.filter(isRecord) : [];
  const successRate = typeof run.result.successRate === "number" ? run.result.successRate : run.success_rate;

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-slate-900">Per pair results</h3>
      {successRate !== null && (
        <p className="text-xs text-slate-600">
          Success rate: <span className="font-mono tabular-nums text-slate-800">{Math.round(successRate * 100)}%</span>
        </p>
      )}
      {pairs.length === 0 ? (
        <p className="text-sm text-slate-600">This run has no saved pair results.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Provider</th>
                <th scope="col" className="px-3 py-2 font-medium">Model</th>
                <th scope="col" className="px-3 py-2 font-medium">Key reference</th>
                <th scope="col" className="px-3 py-2 font-medium">Status</th>
                <th scope="col" className="px-3 py-2 font-medium">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pairs.map((pair, index) => {
                const preview = shortPreview(pair.keyPreview);
                return (
                  <tr key={`${String(pair.provider)}-${index}`}>
                    <td className="px-3 py-2 text-slate-800">{providerName(String(pair.provider ?? ""))}</td>
                    <td className="px-3 py-2 font-mono text-xs text-slate-700">{typeof pair.model === "string" ? pair.model : ""}</td>
                    <td className="px-3 py-2 font-mono text-xs text-slate-700">{preview}</td>
                    <td className="px-3 py-2 text-slate-700">{typeof pair.status === "string" ? pair.status : ""}</td>
                    <td className="px-3 py-2 font-mono text-xs tabular-nums text-slate-700">
                      {typeof pair.latencyMs === "number" ? `${pair.latencyMs}ms` : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function ReportsPage() {
  const {
    runs,
    loading,
    error,
    refresh,
    removeRun,
    filterOperation,
    setFilterOperation,
    filterProvider,
    setFilterProvider,
    filterStatus,
    setFilterStatus,
  } = useRuns();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const selectedRun = selectedId ? runs.find((run) => run.id === selectedId) ?? null : null;
  const hasFilters = filterOperation !== "all" || filterProvider !== "all" || filterStatus !== "all";

  const successCount = runs.filter((run) => runStatus(run) === "success").length;
  const averageLatency = useMemo(() => {
    const latencies = runs
      .map((run) => run.latency_ms)
      .filter((value): value is number => value !== null);
    if (latencies.length === 0) return null;
    return Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length);
  }, [runs]);

  const clearFilters = () => {
    setFilterOperation("all");
    setFilterProvider("all");
    setFilterStatus("all");
  };

  const exportRuns = () => {
    if (runs.length === 0) {
      toast.info("There are no visible runs to export");
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    try {
      downloadTextFile(`keyping-runs-${stamp}.csv`, runsToCsv(runs), "text/csv");
      toast.success("Visible runs exported");
    } catch {
      toast.error("Could not start the download");
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      const result = await removeRun(pendingDelete);
      if (result.ok) {
        setSelectedId((current) => (current === pendingDelete ? null : current));
        setPendingDelete(null);
        toast.success("Run deleted");
      } else {
        toast.error(result.message || "Could not delete the run");
      }
    } catch {
      toast.error("Could not delete the run");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <PageShell>
      <PageHeader
        title="Run reports"
        description="Review saved playground chats and benchmarks, inspect each result, and export the visible runs."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" onClick={exportRuns} disabled={loading || runs.length === 0} className="h-10 border-slate-200 bg-white">
              <Download className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              Export CSV
            </Button>
            <Button type="button" variant="outline" onClick={() => void refresh()} disabled={loading} className="h-10 border-slate-200 bg-white">
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} strokeWidth={1.5} aria-hidden="true" />
              Refresh
            </Button>
          </div>
        }
      />

      <Notice variant="info">
        Every saved run carries a masked key reference. Full keys are never written, shown or exported.
      </Notice>

      <StatGrid cols={3}>
        <Stat icon={FileText} label="Visible runs" value={runs.length.toLocaleString()} subValue={hasFilters ? "Filtered view" : "All saved runs"} />
        <Stat label="Successful" value={successCount.toLocaleString()} subValue="Complete runs" />
        <Stat label="Average latency" value={averageLatency === null ? "N/A" : `${averageLatency}ms`} subValue="Visible runs" />
      </StatGrid>

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-end sm:justify-between" aria-label="Run filters">
        <div className="grid gap-3 sm:flex">
          <div className="space-y-1.5">
            <label htmlFor="runs-operation-filter" className="text-xs font-semibold text-slate-600">Operation</label>
            <Select value={filterOperation} onValueChange={setFilterOperation}>
              <SelectTrigger id="runs-operation-filter" aria-label="Filter by operation" className={cn("w-full sm:w-40", dashSelectTrigger)}>
                <SelectValue placeholder="All operations" />
              </SelectTrigger>
              <SelectContent className={dashSelectContent}>
                <SelectItem value="all">All operations</SelectItem>
                <SelectItem value="chat">Chat</SelectItem>
                <SelectItem value="benchmark">Benchmark</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="runs-provider-filter" className="text-xs font-semibold text-slate-600">Provider</label>
            <Select value={filterProvider} onValueChange={setFilterProvider}>
              <SelectTrigger id="runs-provider-filter" aria-label="Filter by provider" className={cn("w-full sm:w-44", dashSelectTrigger)}>
                <SelectValue placeholder="All providers" />
              </SelectTrigger>
              <SelectContent className={dashSelectContent}>
                <SelectItem value="all">All providers</SelectItem>
                {PROVIDERS.map((provider) => <SelectItem key={provider.id} value={provider.id}>{provider.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="runs-status-filter" className="text-xs font-semibold text-slate-600">Status</label>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger id="runs-status-filter" aria-label="Filter by status" className={cn("w-full sm:w-36", dashSelectTrigger)}>
                <SelectValue placeholder="All statuses" />
              </SelectTrigger>
              <SelectContent className={dashSelectContent}>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="success">Success</SelectItem>
                <SelectItem value="partial">Partial</SelectItem>
                <SelectItem value="failed">Failed</SelectItem>
                <SelectItem value="unknown">Unknown</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {hasFilters && (
          <Button type="button" variant="ghost" onClick={clearFilters} className="h-10 self-start text-slate-600 sm:self-end">
            Clear filters
          </Button>
        )}
      </div>

      {error && (
        <ErrorState
          title="Run reports could not be loaded"
          description={error}
          action={<Button type="button" variant="outline" onClick={() => void refresh()}>Try again</Button>}
        />
      )}

      {!error && loading && (
        <div className="space-y-3" role="status" aria-label="Loading run reports" aria-live="polite">
          <SkeletonBlock className="h-14" />
          <SkeletonBlock className="h-14" />
          <SkeletonBlock className="h-14" />
          <span className="sr-only">Loading your saved runs.</span>
        </div>
      )}

      {!error && !loading && selectedRun && (
        <Panel
          title="Run detail"
          description={formatRunDate(selectedRun.created_at, "yyyy-MM-dd HH:mm:ss")}
          headerAction={
            <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedId(null)} className="text-slate-600">
              <ArrowLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              Back to runs
            </Button>
          }
        >
          <div className="space-y-5">
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium text-slate-500">Operation</dt>
                <dd className="mt-1 text-sm capitalize text-slate-800">{selectedRun.operation}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Provider</dt>
                <dd className="mt-1 text-sm text-slate-800">{providerName(selectedRun.provider)}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Model</dt>
                <dd className="mt-1 font-mono text-sm text-slate-800">{selectedRun.model ?? "N/A"}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Key references</dt>
                <dd className="mt-1 font-mono text-sm text-slate-800">
                  {selectedRun.key_previews.map(shortPreview).join(" ")}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Status</dt>
                <dd className="mt-1"><StatusCell run={selectedRun} /></dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Latency</dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-slate-800">
                  {selectedRun.latency_ms === null ? "N/A" : `${selectedRun.latency_ms}ms`}
                </dd>
              </div>
            </dl>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-500">Prompt</p>
              <pre className="whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-50 p-3 font-sans text-sm leading-relaxed text-slate-800">
                {selectedRun.prompt ?? "No prompt was saved for this run."}
              </pre>
            </div>

            <div className="border-t border-slate-200 pt-4">
              {selectedRun.operation === "chat" ? (
                <ChatDetail run={selectedRun} />
              ) : (
                <BenchmarkDetail run={selectedRun} />
              )}
            </div>

            <div className="border-t border-slate-200 pt-3">
              <Button type="button" variant="ghost" size="sm" className="text-slate-600 hover:bg-red-50 hover:text-red-700" onClick={() => setPendingDelete(selectedRun.id)}>
                <Trash2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Delete run
              </Button>
            </div>
          </div>
        </Panel>
      )}

      {!error && !loading && !selectedRun && (
        runs.length === 0 ? (
          <Panel ariaLabel="Run reports empty state">
            <EmptyState
              icon={FileText}
              title={hasFilters ? "No matching runs" : "No runs yet"}
              description={hasFilters ? "Try a different operation, provider or status filter." : "Chat in the playground or run a benchmark to build a report."}
              action={hasFilters ? <Button type="button" variant="outline" onClick={clearFilters}>Clear filters</Button> : undefined}
            />
          </Panel>
        ) : (
          <Panel noPadding ariaLabel="Saved runs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">Operation</th>
                    <th scope="col" className="px-4 py-3 font-medium">Provider</th>
                    <th scope="col" className="px-4 py-3 font-medium">Model</th>
                    <th scope="col" className="px-4 py-3 font-medium">Status</th>
                    <th scope="col" className="px-4 py-3 font-medium">Latency</th>
                    <th scope="col" className="px-4 py-3 font-medium">Time</th>
                    <th scope="col" className="px-4 py-3 font-medium"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {runs.map((run) => (
                    <tr key={run.id} className="transition-colors hover:bg-slate-50">
                      <td className="px-4 py-3 capitalize text-slate-800">{run.operation}</td>
                      <td className="px-4 py-3 text-slate-700">{providerName(run.provider)}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700">{run.model ?? "N/A"}</td>
                      <td className="px-4 py-3"><StatusCell run={run} /></td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700">
                        {run.latency_ms === null ? "N/A" : `${run.latency_ms}ms`}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-500">
                        {formatRunDate(run.created_at, "MMM d, yyyy HH:mm")}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button type="button" variant="link" className="h-auto p-0 text-blue-700" onClick={() => setSelectedId(run.id)}>
                          View
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )
      )}

      <AlertDialog open={pendingDelete !== null} onOpenChange={(open) => { if (!open && !deleting) setPendingDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete run?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the saved run and its report. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={deleting} onClick={(event) => { event.preventDefault(); void confirmDelete(); }} className="bg-red-600 text-white hover:bg-red-700">
              {deleting ? "Deleting..." : "Delete run"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}
