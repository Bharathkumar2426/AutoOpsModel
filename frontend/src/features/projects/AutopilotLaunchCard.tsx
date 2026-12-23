import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, GitBranch, Globe, Loader2, Rocket, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { normalizeApiError } from '@/services/apiClient';
import { autopilotService } from '@/services/autopilotService';
import type { AutopilotLaunchResult } from '@/types/autopilot';

interface AutopilotLaunchCardProps {
  projectId?: string;
  compact?: boolean;
  onSuccess?: (result: AutopilotLaunchResult) => void;
}

export function AutopilotLaunchCard({ projectId, compact = false, onSuccess }: AutopilotLaunchCardProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [githubRepoUrl, setGithubRepoUrl] = useState('');
  const [projectName, setProjectName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<AutopilotLaunchResult | null>(null);

  const launchMutation = useMutation({
    mutationFn: () =>
      autopilotService.launchAutopilot({
        project_id: projectId,
        project_name: projectName.trim() || undefined,
        website_url: websiteUrl.trim() || undefined,
        github_repo_url: githubRepoUrl.trim() || undefined,
        auto_propose_fix: true,
      }),
    onSuccess: (res) => {
      setError(null);
      setLastResult(res);
      void queryClient.invalidateQueries();
      if (onSuccess) {
        onSuccess(res);
      } else if (!projectId) {
        navigate(`/projects/${res.project_id}`);
      }
    },
    onError: (err) => {
      setError(normalizeApiError(err).message);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!websiteUrl.trim() && !githubRepoUrl.trim()) {
      setError('Enter a Website URL and/or a GitHub Repository URL.');
      return;
    }
    setError(null);
    launchMutation.mutate();
  };

  return (
    <Card className="border-primary/40 bg-gradient-to-br from-primary/5 via-background to-background">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" />
              AutoOps AI Autopilot — Zero-Manual Full-Stack Scan
            </CardTitle>
            <CardDescription>
              Enter your Website URL and/or GitHub Repo. AutoOps automatically discovers endpoints,
              indexes code into RAG, scans security threats, load-tests performance, runs ML log
              anomaly detection, investigates root causes, and generates AI code fixes.
            </CardDescription>
          </div>
          <Badge variant="primary">Agentic AI + RAG + ML</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <div className="flex items-center gap-2 rounded-md border border-danger/40 bg-danger/10 p-3 text-xs text-danger">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="grid gap-3 md:grid-cols-12">
          {!projectId && !compact ? (
            <div className="md:col-span-3">
              <label className="mb-1 block text-[11px] font-medium text-foreground-muted">
                Project Name (Optional)
              </label>
              <Input
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="My Production App"
              />
            </div>
          ) : null}

          <div className={!projectId && !compact ? 'md:col-span-4' : 'md:col-span-5'}>
            <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-foreground-muted">
              <Globe className="h-3 w-3" />
              Website / API URL
            </label>
            <Input
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://example.com"
            />
          </div>

          <div className={!projectId && !compact ? 'md:col-span-3' : 'md:col-span-4'}>
            <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-foreground-muted">
              <GitBranch className="h-3 w-3" />
              GitHub Repo (owner/repo or URL)
            </label>
            <Input
              value={githubRepoUrl}
              onChange={(e) => setGithubRepoUrl(e.target.value)}
              placeholder="https://github.com/owner/repo"
            />
          </div>

          <div className="flex items-end md:col-span-2">
            <Button type="submit" className="w-full" disabled={launchMutation.isPending}>
              {launchMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Scanning...
                </>
              ) : (
                <>
                  <Rocket className="h-4 w-4" />
                  Run Autopilot
                </>
              )}
            </Button>
          </div>
        </form>

        {lastResult ? (
          <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  Autopilot completed for {lastResult.project_name} — Security Grade:{' '}
                  {lastResult.security_audit.grade} ({lastResult.security_audit.score}/100)
                </span>
              </div>
              {projectId ? null : (
                <Button size="sm" variant="secondary" onClick={() => navigate(`/projects/${lastResult.project_id}`)}>
                  Open Command Center
                </Button>
              )}
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {lastResult.steps.map((s) => (
                <div
                  key={s.step}
                  className="rounded border border-border/60 bg-background/60 px-2.5 py-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-medium">{s.step}</span>
                    <Badge
                      variant={
                        s.status === 'completed'
                          ? 'success'
                          : s.status === 'failed'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {s.status}
                    </Badge>
                  </div>
                  <div className="mt-0.5 text-[11px] text-foreground-muted">{s.detail}</div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
