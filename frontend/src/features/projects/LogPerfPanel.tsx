import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, AlertTriangle, FileSearch, Gauge, Play, Search } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { normalizeApiError } from '@/services/apiClient';
import { logPerfService } from '@/services/logPerfService';
import { websiteService } from '@/services/websiteService';

export function LogPerfPanel({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [logInput, setLogInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [selectedWebsiteId, setSelectedWebsiteId] = useState('');
  const [reqCount, setReqCount] = useState(10);
  const [concurrency, setConcurrency] = useState(2);
  const [panelError, setPanelError] = useState<string | null>(null);

  const websitesQuery = useQuery({
    queryKey: ['websites', projectId],
    enabled: Boolean(projectId),
    queryFn: () => websiteService.listProjectWebsites(projectId),
  });

  const logsQuery = useQuery({
    queryKey: ['logs', projectId, severityFilter, searchQuery],
    enabled: Boolean(projectId),
    queryFn: () =>
      logPerfService.searchLogs(projectId, {
        severity: severityFilter || undefined,
        query: searchQuery || undefined,
        limit: 20,
      }),
  });

  const groupsQuery = useQuery({
    queryKey: ['log-groups', projectId],
    enabled: Boolean(projectId),
    queryFn: () => logPerfService.getErrorGroups(projectId),
  });

  const anomaliesQuery = useQuery({
    queryKey: ['log-anomalies', projectId],
    enabled: Boolean(projectId),
    queryFn: () => logPerfService.getAnomalies(projectId),
  });

  const perfAnalysisQuery = useQuery({
    queryKey: ['perf-analysis', projectId],
    enabled: Boolean(projectId),
    queryFn: () => logPerfService.getPerformanceAnalysis(projectId),
  });

  const perfTestsQuery = useQuery({
    queryKey: ['perf-tests', projectId],
    enabled: Boolean(projectId),
    queryFn: () => logPerfService.listPerformanceTests(projectId),
    refetchInterval: (q) => {
      const list = q.state.data ?? [];
      return list.some((t) => t.status === 'queued' || t.status === 'running') ? 2000 : false;
    },
  });

  const ingestMutation = useMutation({
    mutationFn: (lines: string[]) => logPerfService.ingestLogs(projectId, lines),
    onSuccess: () => {
      setLogInput('');
      setPanelError(null);
      queryClient.invalidateQueries({ queryKey: ['logs', projectId] });
      queryClient.invalidateQueries({ queryKey: ['log-groups', projectId] });
      queryClient.invalidateQueries({ queryKey: ['log-anomalies', projectId] });
    },
    onError: (err) => setPanelError(normalizeApiError(err).message),
  });

  const startPerfMutation = useMutation({
    mutationFn: () => {
      const targetSiteId = selectedWebsiteId || websitesQuery.data?.[0]?.id;
      return logPerfService.startPerformanceTest(projectId, {
        target_type: targetSiteId ? 'registered_website' : 'internal_health',
        website_id: targetSiteId || undefined,
        total_requests: reqCount,
        concurrency,
      });
    },
    onSuccess: () => {
      setPanelError(null);
      queryClient.invalidateQueries({ queryKey: ['perf-tests', projectId] });
    },
    onError: (err) => setPanelError(normalizeApiError(err).message),
  });

  const handleIngest = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = logInput
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setPanelError('Enter at least one log line to ingest.');
      return;
    }
    ingestMutation.mutate(lines);
  };

  const logs = logsQuery.data?.items ?? [];
  const groups = groupsQuery.data ?? [];
  const anomalies = anomaliesQuery.data?.anomalies ?? [];
  const perfAnalysis = perfAnalysisQuery.data;
  const perfTests = perfTestsQuery.data ?? [];

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileSearch className="h-4 w-4 text-primary" />
              Log Intelligence &amp; Performance Testing
            </CardTitle>
            <CardDescription>
              Ingest &amp; normalize operational logs, detect recurring errors/anomalies, and run
              bounded authorized performance tests.
            </CardDescription>
          </div>
          <Badge variant="default">{logsQuery.data?.total ?? 0} logs</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {panelError ? (
          <div className="flex items-center gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{panelError}</span>
          </div>
        ) : null}

        <form onSubmit={handleIngest} className="space-y-2">
          <textarea
            value={logInput}
            onChange={(e) => setLogInput(e.target.value)}
            placeholder="Paste log lines (plaintext or JSON) to normalize, redact, and analyze..."
            aria-label="Log Lines Input"
            rows={3}
            className="w-full rounded-md border border-border bg-background/60 p-2.5 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="submit" size="sm" disabled={ingestMutation.isPending}>
              {ingestMutation.isPending ? 'Ingesting...' : 'Ingest & Analyze Logs'}
            </Button>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search logs..."
                  aria-label="Search Logs"
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <select
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                aria-label="Filter Log Severity"
                className="h-8 rounded-md border border-border bg-background px-2 text-xs"
              >
                <option value="">All Severities</option>
                <option value="CRITICAL">CRITICAL</option>
                <option value="ERROR">ERROR</option>
                <option value="WARNING">WARNING</option>
                <option value="INFO">INFO</option>
              </select>
            </div>
          </div>
        </form>

        {anomalies.length > 0 ? (
          <div className="space-y-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
            <div className="flex items-center gap-1.5 font-medium">
              <AlertTriangle className="h-3.5 w-3.5" />
              Detected Anomalies ({anomalies.length})
            </div>
            {anomalies.map((a, idx) => (
              <div key={idx}>
                <span className="font-semibold">{a.title}:</span> {a.evidence}
              </div>
            ))}
          </div>
        ) : null}

        {groups.length > 0 ? (
          <div className="space-y-2">
            <div className="text-xs font-medium text-muted">
              Recurring Error &amp; Warning Groups ({groups.length})
            </div>
            <div className="space-y-2">
              {groups.slice(0, 5).map((g) => (
                <div
                  key={g.signature_hash}
                  className="rounded-md border border-border/60 bg-background/40 p-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-medium">
                      <Badge variant={g.severity === 'WARNING' ? 'warning' : 'danger'}>
                        {g.severity}
                      </Badge>
                      <span>{g.category}</span>
                      <span className="text-muted">({g.count}x)</span>
                    </div>
                    <span className="text-[11px] text-muted">
                      Confidence: {Math.round(g.confidence * 100)}%
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px]">{g.sample_message}</div>
                  <div className="mt-1 text-[11px] text-muted">
                    Hypothesis: {g.inferred_hypothesis}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {logsQuery.isLoading ? (
          <p className="text-xs text-muted">Loading normalized logs...</p>
        ) : logs.length === 0 ? (
          <p className="text-xs text-muted">
            No project logs ingested yet. Paste log lines above to classify errors and detect
            anomalies.
          </p>
        ) : (
          <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
            {logs.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-start justify-between gap-2 rounded border border-border/50 bg-card/50 p-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <Badge
                      variant={
                        entry.severity === 'ERROR' || entry.severity === 'CRITICAL'
                          ? 'danger'
                          : entry.severity === 'WARNING'
                            ? 'warning'
                            : 'default'
                      }
                    >
                      {entry.severity}
                    </Badge>
                    <span className="font-mono text-[11px] text-muted">{entry.service_name}</span>
                    {entry.request_id ? (
                      <span className="font-mono text-[11px] text-primary">
                        req={entry.request_id}
                      </span>
                    ) : null}
                  </div>
                  <div className="font-mono text-[11px]">{entry.message}</div>
                </div>
                <span className="text-[11px] text-muted">{entry.category}</span>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-3 rounded-lg border border-border/70 bg-background/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-sm font-semibold">
              <Gauge className="h-4 w-4 text-primary" />
              Performance Analysis &amp; Bounded Load Testing
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedWebsiteId || websitesQuery.data?.[0]?.id || ''}
                onChange={(e) => setSelectedWebsiteId(e.target.value)}
                aria-label="Performance Test Target"
                className="h-8 rounded-md border border-border bg-background px-2 text-xs"
              >
                {(websitesQuery.data ?? []).map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.normalized_url}
                  </option>
                ))}
                <option value="">Internal Health Endpoint</option>
              </select>
              <label className="flex items-center gap-1 text-[11px] text-foreground-muted">
                <span>Requests:</span>
                <Input
                  type="number"
                  min={1}
                  max={200}
                  value={reqCount}
                  onChange={(e) => setReqCount(Math.min(200, Math.max(1, Number(e.target.value) || 10)))}
                  aria-label="Performance Test Requests"
                  className="h-8 w-16 text-xs"
                />
              </label>
              <label className="flex items-center gap-1 text-[11px] text-foreground-muted">
                <span>Concurrency:</span>
                <Input
                  type="number"
                  min={1}
                  max={5}
                  value={concurrency}
                  onChange={(e) => setConcurrency(Number(e.target.value) || 2)}
                  aria-label="Performance Test Concurrency"
                  className="h-8 w-14 text-xs"
                />
              </label>
              <Button
                size="sm"
                variant="secondary"
                disabled={startPerfMutation.isPending}
                onClick={() => startPerfMutation.mutate()}
              >
                <Play className="h-3.5 w-3.5" />
                {startPerfMutation.isPending ? 'Starting...' : 'Run Perf Test'}
              </Button>
            </div>
          </div>

          {perfAnalysis ? (
            <div className="grid gap-2 text-xs sm:grid-cols-3">
              <div className="rounded border border-border/50 p-2">
                <div className="text-muted">API P50 / P95 / P99</div>
                <div className="font-semibold">
                  {perfAnalysis.api_performance.p50_latency_ms} /{' '}
                  {perfAnalysis.api_performance.p95_latency_ms} /{' '}
                  {perfAnalysis.api_performance.p99_latency_ms} ms
                </div>
              </div>
              <div className="rounded border border-border/50 p-2">
                <div className="text-muted">DB Query Timings</div>
                <div className="font-medium">
                  {perfAnalysis.database_performance.query_timings_status}
                </div>
              </div>
              <div className="rounded border border-border/50 p-2">
                <div className="text-muted">Throughput</div>
                <div className="font-semibold">
                  {perfAnalysis.api_performance.throughput_rps} req/s
                </div>
              </div>
            </div>
          ) : null}

          {perfTests.length > 0 ? (
            <div className="space-y-3">
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={perfTests
                      .slice(0, 6)
                      .reverse()
                      .map((t, idx) => ({
                        name: `Run ${idx + 1}`,
                        avg: t.avg_latency_ms,
                        p50: t.p50_latency_ms,
                        p95: t.p95_latency_ms,
                        p99: t.p99_latency_ms,
                      }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="avg" name="Avg (ms)" fill="#34d399" />
                    <Bar dataKey="p50" name="P50 (ms)" fill="#60a5fa" />
                    <Bar dataKey="p95" name="P95 (ms)" fill="#f59e0b" />
                    <Bar dataKey="p99" name="P99 (ms)" fill="#f43f5e" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {perfTests.slice(0, 4).map((t) => (
                  <div key={t.id} className="rounded border border-border/50 bg-background/50 p-2 text-[11px]">
                    <div className="flex items-center justify-between font-medium">
                      <span className="truncate font-mono">{t.target_url}</span>
                      <Badge variant={t.error_rate === 0 ? 'success' : 'warning'}>{t.status}</Badge>
                    </div>
                    <div className="mt-1 text-foreground-muted">
                      Avg: {t.avg_latency_ms}ms · P95: {t.p95_latency_ms}ms · {t.throughput_rps} RPS · Err: {(t.error_rate * 100).toFixed(1)}%
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted">No performance tests executed yet.</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
