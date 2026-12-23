import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Clock, RefreshCw } from 'lucide-react';
import { LoadingSpinner } from '@/components/LoadingSpinner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { AgentActivityPanel } from '@/features/investigations/AgentActivityPanel';
import { EvidenceExplorer } from '@/features/investigations/EvidenceExplorer';
import { parseInvestigationReport } from '@/features/investigations/reportParser';
import { RootCauseAnalysisPanel } from '@/features/investigations/RootCauseAnalysisPanel';
import { StatusBadge } from '@/features/tasks/TaskStatusBadge';
import { normalizeApiError } from '@/services/apiClient';
import { formatLocalDateTime } from '@/utils/date';
import { reportService } from '@/services/reportService';
import { taskService } from '@/services/taskService';

const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled']);

function formatDuration(startedAt?: string | null, completedAt?: string | null): string {
  if (!startedAt || !completedAt) return 'Unavailable';
  const diffMs = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'Unavailable';
  return `${(diffMs / 1000).toFixed(2)}s`;
}

export function InvestigationDetailPage() {
  const { runId = '' } = useParams<{ runId: string }>();

  const runQuery = useQuery({
    queryKey: ['runs', 'detail', runId],
    enabled: Boolean(runId),
    queryFn: () => taskService.getAgentRun(runId),
    refetchInterval: (query) => {
      const status = query.state.data?.execution_status;
      if (!status || TERMINAL_STATUSES.has(status)) return false;
      return 2500;
    },
  });

  const run = runQuery.data;
  const reportIdFromMeta =
    run?.execution_metadata && typeof run.execution_metadata.report_id === 'string'
      ? run.execution_metadata.report_id
      : null;

  const reportQuery = useQuery({
    queryKey: ['reports', 'for-run', runId, reportIdFromMeta, run?.task_id],
    enabled: Boolean(run && run.execution_status === 'completed'),
    queryFn: async () => {
      if (reportIdFromMeta) {
        return reportService.getReport(reportIdFromMeta);
      }
      if (run?.task_id) {
        const list = await reportService.listTaskReports(run.task_id, { limit: 10 });
        return list.find((r) => r.agent_run_id === run.id) ?? list[0] ?? null;
      }
      return null;
    },
  });

  const parsedReport = useMemo(
    () => (reportQuery.data ? parseInvestigationReport(reportQuery.data) : null),
    [reportQuery.data],
  );

  if (runQuery.isLoading) {
    return <LoadingSpinner label="Loading investigation run..." />;
  }

  if (runQuery.isError || !run) {
    return (
      <Card className="border-danger/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-danger">
            <AlertCircle className="h-5 w-5" />
            <span>Failed to load investigation run</span>
          </CardTitle>
          <CardDescription>
            {runQuery.error ? normalizeApiError(runQuery.error).message : 'Run not found.'}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const isPolling = !TERMINAL_STATUSES.has(run.execution_status);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/investigations">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" />
              Investigations
            </Button>
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-base font-semibold">Run {run.id.slice(0, 8)}…</h2>
              <StatusBadge status={run.execution_status} />
              {isPolling && (
                <Badge variant="primary" className="gap-1">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  Live Polling
                </Badge>
              )}
            </div>
            <p className="text-xs text-foreground-muted">{run.input_summary || 'Engineering investigation'}</p>
          </div>
        </div>

        <Link to={`/tasks/${run.task_id}`}>
          <Button variant="secondary" size="sm">
            View Associated Task
          </Button>
        </Link>
      </div>

      {/* Live Run Monitoring Telemetry */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Clock className="h-4 w-4 text-primary" />
            <span>Execution Telemetry</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-foreground-muted">Status</p>
            <div className="mt-1">
              <StatusBadge status={run.execution_status} />
            </div>
          </div>
          <div>
            <p className="text-foreground-muted">Started At</p>
            <p className="mt-1 font-mono text-foreground">
              {run.started_at ? formatLocalDateTime(run.started_at) : 'Pending'}
            </p>
          </div>
          <div>
            <p className="text-foreground-muted">Completed At</p>
            <p className="mt-1 font-mono text-foreground">
              {run.completed_at ? formatLocalDateTime(run.completed_at) : 'In progress'}
            </p>
          </div>
          <div>
            <p className="text-foreground-muted">Elapsed Duration</p>
            <p className="mt-1 font-mono text-foreground">
              {formatDuration(run.started_at, run.completed_at)}
            </p>
          </div>

          {run.error_info && (
            <div className="sm:col-span-2 lg:col-span-4 rounded-md border border-danger/40 bg-danger/10 p-3 text-danger">
              <p className="font-semibold">Execution Error</p>
              <p className="mt-1 font-mono">{run.error_info}</p>
            </div>
          )}

          {run.output_summary && !run.error_info && (
            <div className="sm:col-span-2 lg:col-span-4 rounded-md bg-surface-muted/40 p-3 text-foreground">
              <span className="font-medium">Output Summary: </span>
              {run.output_summary}
            </div>
          )}
        </CardContent>
      </Card>

      {/* AI Agent Activity */}
      <AgentActivityPanel run={run} parsedReport={parsedReport} />

      {/* Root-Cause Analysis & Evidence Explorer */}
      {reportQuery.isLoading ? (
        <LoadingSpinner label="Loading investigation report..." />
      ) : reportQuery.data && parsedReport ? (
        <>
          <RootCauseAnalysisPanel report={reportQuery.data} parsed={parsedReport} />
          <EvidenceExplorer
            evidence={parsedReport.supportingEvidence}
            evidenceReferences={parsedReport.evidenceReferences}
            hypotheses={parsedReport.hypotheses}
          />
        </>
      ) : run.execution_status === 'completed' ? (
        <Card>
          <CardContent className="py-6 text-center text-xs text-foreground-muted">
            No investigation report was returned for this completed run.
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
