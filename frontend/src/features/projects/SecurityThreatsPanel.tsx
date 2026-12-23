import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, RefreshCw, Shield, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { autopilotService } from '@/services/autopilotService';

function severityBadge(sev: string) {
  if (sev === 'critical' || sev === 'high') return <Badge variant="danger">{sev.toUpperCase()}</Badge>;
  if (sev === 'medium') return <Badge variant="warning">{sev.toUpperCase()}</Badge>;
  return <Badge variant="default">{sev.toUpperCase()}</Badge>;
}

function gradeBadge(grade: string, score: number) {
  const variant =
    grade === 'A' || grade === 'B'
      ? 'success'
      : grade === 'C'
        ? 'warning'
        : 'danger';
  return (
    <Badge variant={variant}>
      Grade {grade} ({score}/100)
    </Badge>
  );
}

export function SecurityThreatsPanel({ projectId }: { projectId: string }) {
  const auditQuery = useQuery({
    queryKey: ['security-audit', projectId],
    enabled: Boolean(projectId),
    queryFn: () => autopilotService.getSecurityAudit(projectId),
  });

  const audit = auditQuery.data;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Shield className="h-4 w-4 text-primary" />
              Security Threat Scanner &amp; Prevention Guide
            </CardTitle>
            <CardDescription>
              Automated HTTP security header, TLS, CORS, secret exposure, and code vulnerability
              checks with visual before/after debugging impact.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {audit ? gradeBadge(audit.grade, audit.score) : null}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void auditQuery.refetch()}
              disabled={auditQuery.isFetching}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${auditQuery.isFetching ? 'animate-spin' : ''}`} />
              Rescan
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-xs">
        {auditQuery.isLoading ? (
          <p className="text-foreground-muted">Running security threat scan...</p>
        ) : !audit ? (
          <p className="text-foreground-muted">No security scan data available.</p>
        ) : (
          <>
            <div className="rounded-md border border-border/60 bg-background/50 p-3">
              <div className="font-medium">{audit.summary}</div>
            </div>

            {audit.header_checks.length > 0 ? (
              <div className="space-y-1.5">
                <div className="font-semibold text-foreground-muted">HTTP Security Headers</div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  {audit.header_checks.map((hc) => (
                    <div
                      key={hc.header}
                      className="rounded border border-border/60 bg-background/40 p-2"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[11px] font-medium truncate">
                          {hc.header}
                        </span>
                        {hc.present ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        )}
                      </div>
                      <div className="mt-1 text-[10px] text-foreground-muted">
                        {hc.present ? 'Configured' : 'Missing'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {audit.findings.length === 0 ? (
              <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-400">
                <ShieldCheck className="h-4 w-4" />
                <span>No security threats detected in this scan.</span>
              </div>
            ) : (
              <div className="space-y-3">
                {audit.findings.map((finding) => (
                  <div
                    key={`${finding.id}-${finding.location}`}
                    className="space-y-2 rounded-lg border border-border/70 bg-background/40 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold">
                        <ShieldAlert className="h-4 w-4 text-amber-400" />
                        <span>{finding.title}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="default">{finding.category}</Badge>
                        {severityBadge(finding.severity)}
                      </div>
                    </div>
                    <div className="font-mono text-[11px] text-primary">{finding.location}</div>
                    <p className="text-foreground-muted">{finding.description}</p>

                    {/* Visual Before / After / Prevention */}
                    <div className="grid gap-2 pt-1 md:grid-cols-3">
                      <div className="rounded border border-rose-500/30 bg-rose-500/5 p-2">
                        <div className="font-semibold text-rose-400">If Not Fixed (Risk)</div>
                        <div className="mt-0.5 text-[11px]">{finding.if_unfixed_impact}</div>
                      </div>
                      <div className="rounded border border-emerald-500/30 bg-emerald-500/5 p-2">
                        <div className="font-semibold text-emerald-400">After Fix (Healthy)</div>
                        <div className="mt-0.5 text-[11px]">{finding.after_fix_state}</div>
                      </div>
                      <div className="rounded border border-sky-500/30 bg-sky-500/5 p-2">
                        <div className="font-semibold text-sky-400">How to Prevent Next Time</div>
                        <div className="mt-0.5 text-[11px]">{finding.prevention_guideline}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
