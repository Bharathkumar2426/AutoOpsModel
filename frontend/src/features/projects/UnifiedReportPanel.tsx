import { useQuery } from '@tanstack/react-query';
import { Download, FileText, Printer, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { autopilotService } from '@/services/autopilotService';

export function UnifiedReportPanel({ projectId }: { projectId: string }) {
  const reportQuery = useQuery({
    queryKey: ['unified-report', projectId],
    enabled: Boolean(projectId),
    queryFn: () => autopilotService.getUnifiedReport(projectId),
  });

  const data = reportQuery.data;

  const handleDownloadMarkdown = () => {
    if (!data) return;
    const blob = new Blob([data.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.project_name.replace(/[^a-z0-9_-]+/gi, '_')}_autoops_report.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileText className="h-4 w-4 text-primary" />
              Unified Intelligence Report &amp; Export
            </CardTitle>
            <CardDescription>
              Single executive report combining Security Grade, Websites, GitHub RAG, Performance
              Load Tests, AI Root-Cause Analysis, and Code Remediations.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void reportQuery.refetch()}
              disabled={reportQuery.isFetching}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${reportQuery.isFetching ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button size="sm" variant="secondary" onClick={handleDownloadMarkdown} disabled={!data}>
              <Download className="h-3.5 w-3.5" />
              Download .md
            </Button>
            <Button size="sm" onClick={() => window.print()} disabled={!data}>
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-xs">
        {reportQuery.isLoading ? (
          <p className="text-foreground-muted">Generating unified report...</p>
        ) : !data ? (
          <p className="text-foreground-muted">No report data available.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-border/60 bg-background/50 p-3">
                <div className="text-foreground-muted">Security Score</div>
                <div className="mt-1 flex items-center gap-2 text-lg font-bold">
                  <span>{data.security.score}/100</span>
                  <Badge variant={data.security.score >= 80 ? 'success' : 'warning'}>
                    Grade {data.security.grade}
                  </Badge>
                </div>
              </div>
              <div className="rounded-lg border border-border/60 bg-background/50 p-3">
                <div className="text-foreground-muted">Connected Assets</div>
                <div className="mt-1 text-lg font-bold">
                  {data.websites_count} Site(s) · {data.repositories_count} Repo(s)
                </div>
              </div>
              <div className="rounded-lg border border-border/60 bg-background/50 p-3">
                <div className="text-foreground-muted">Latest P95 Latency</div>
                <div className="mt-1 text-lg font-bold">
                  {data.latest_performance ? `${data.latest_performance.p95_latency_ms} ms` : 'Not tested'}
                </div>
              </div>
              <div className="rounded-lg border border-border/60 bg-background/50 p-3">
                <div className="text-foreground-muted">AI Code Fixes</div>
                <div className="mt-1 text-lg font-bold">{data.remediations_count} Proposal(s)</div>
              </div>
            </div>

            <pre className="max-h-72 overflow-auto rounded-lg border border-border/60 bg-zinc-950 p-4 font-mono text-[11px] leading-relaxed text-zinc-200">
              {data.markdown}
            </pre>
          </>
        )}
      </CardContent>
    </Card>
  );
}
