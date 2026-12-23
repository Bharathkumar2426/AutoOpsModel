import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { normalizeApiError } from '@/services/apiClient';
import { websiteService } from '@/services/websiteService';
import { formatLocalDateTime } from '@/utils/date';
import type { ProjectWebsiteResponse } from '@/types/website';

function statusBadge(status: ProjectWebsiteResponse['analysis_status']) {
  if (status === 'completed') return <Badge variant="success">ANALYZED</Badge>;
  if (status === 'queued' || status === 'running') {
    return <Badge variant="warning">{status.toUpperCase()}</Badge>;
  }
  if (status === 'failed') return <Badge variant="danger">FAILED</Badge>;
  return <Badge variant="default">PENDING</Badge>;
}

export function WebsitesPanel({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [urlInput, setUrlInput] = useState('');
  const [selectedWebsiteId, setSelectedWebsiteId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelNotice, setPanelNotice] = useState<string | null>(null);

  const websitesQuery = useQuery({
    queryKey: ['websites', projectId],
    enabled: Boolean(projectId),
    queryFn: () => websiteService.listProjectWebsites(projectId),
    refetchInterval: (query) => {
      const list = query.state.data ?? [];
      return list.some((w) => w.analysis_status === 'queued' || w.analysis_status === 'running')
        ? 2000
        : false;
    },
  });

  const websites = websitesQuery.data ?? [];
  const activeWebsite =
    websites.find((w) => w.id === selectedWebsiteId) ?? (websites.length > 0 ? websites[0] : null);

  const analysesQuery = useQuery({
    queryKey: ['website-analyses', projectId, activeWebsite?.id],
    enabled: Boolean(projectId && activeWebsite?.id),
    queryFn: () => websiteService.listAnalyses(projectId, activeWebsite!.id),
    refetchInterval: (query) => {
      const runs = query.state.data ?? [];
      return runs.some((r) => r.status === 'queued' || r.status === 'running') ? 2000 : false;
    },
  });

  const pagesQuery = useQuery({
    queryKey: ['website-pages', projectId, activeWebsite?.id, activeWebsite?.last_analysis_id],
    enabled: Boolean(projectId && activeWebsite?.id && activeWebsite?.last_analysis_id),
    queryFn: () =>
      websiteService.listDiscoveredPages(
        projectId,
        activeWebsite!.id,
        activeWebsite!.last_analysis_id ?? undefined,
      ),
  });

  const registerMutation = useMutation({
    mutationFn: (url: string) => websiteService.registerWebsite(projectId, url),
    onSuccess: (site) => {
      setUrlInput('');
      setSelectedWebsiteId(site.id);
      setPanelError(null);
      setPanelNotice(`Registered website ${site.normalized_url}.`);
      queryClient.invalidateQueries({ queryKey: ['websites', projectId] });
    },
    onError: (err) => setPanelError(normalizeApiError(err).message),
  });

  const analyzeMutation = useMutation({
    mutationFn: (websiteId: string) => websiteService.startAnalysis(projectId, websiteId),
    onSuccess: (run) => {
      setPanelError(null);
      setPanelNotice(`Website analysis queued (run ${run.id.slice(0, 8)}).`);
      queryClient.invalidateQueries({ queryKey: ['websites', projectId] });
      queryClient.invalidateQueries({ queryKey: ['website-analyses', projectId, run.website_id] });
    },
    onError: (err) => setPanelError(normalizeApiError(err).message),
  });

  const removeMutation = useMutation({
    mutationFn: (websiteId: string) => websiteService.removeProjectWebsite(projectId, websiteId),
    onSuccess: (_res, websiteId) => {
      setConfirmRemoveId(null);
      if (selectedWebsiteId === websiteId) setSelectedWebsiteId(null);
      setPanelError(null);
      setPanelNotice('Website removed from project.');
      queryClient.invalidateQueries({ queryKey: ['websites', projectId] });
    },
    onError: (err) => setPanelError(normalizeApiError(err).message),
  });

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setPanelError('Please enter an HTTP or HTTPS website URL.');
      return;
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      setPanelError('URL must start with http:// or https://.');
      return;
    }
    registerMutation.mutate(trimmed);
  };

  const latestAnalysis = (analysesQuery.data ?? [])[0] ?? null;
  const pages = pagesQuery.data ?? [];

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Globe className="h-4 w-4 text-primary" />
              Website URL Analysis &amp; Discovery
            </CardTitle>
            <CardDescription>
              Register public HTTP/HTTPS websites to crawl structure, extract metadata, and index
              sanitized page context for project investigations.
            </CardDescription>
          </div>
          <Badge variant="default">{websites.length} registered</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {panelError ? (
          <div className="flex items-center gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{panelError}</span>
          </div>
        ) : null}

        {panelNotice ? (
          <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-400">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{panelNotice}</span>
          </div>
        ) : null}

        <form onSubmit={handleRegister} className="flex flex-wrap items-center gap-2">
          <Input
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://example.com"
            aria-label="Website URL"
            className="min-w-[260px] flex-1"
          />
          <Button type="submit" size="sm" disabled={registerMutation.isPending}>
            {registerMutation.isPending ? 'Registering...' : 'Add Website'}
          </Button>
        </form>

        {websitesQuery.isLoading ? (
          <p className="text-xs text-muted">Loading registered websites...</p>
        ) : websites.length === 0 ? (
          <p className="text-xs text-muted">
            No websites registered yet. Submit a public HTTP or HTTPS URL above to begin discovery.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Website</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Pages</TableHead>
                <TableHead>Chunks</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {websites.map((site) => {
                const isRunning =
                  site.analysis_status === 'queued' || site.analysis_status === 'running';
                const isSelected = activeWebsite?.id === site.id;
                return (
                  <TableRow
                    key={site.id}
                    className={isSelected ? 'bg-accent/30' : undefined}
                  >
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => setSelectedWebsiteId(site.id)}
                        className="text-left hover:text-primary"
                      >
                        <div className="font-medium">{site.title || site.domain}</div>
                        <div className="font-mono text-xs text-muted">{site.normalized_url}</div>
                      </button>
                      {site.last_error ? (
                        <div className="mt-1 text-xs text-rose-400">{site.last_error}</div>
                      ) : null}
                    </TableCell>
                    <TableCell>{statusBadge(site.analysis_status)}</TableCell>
                    <TableCell className="text-xs">{site.discovered_pages_count}</TableCell>
                    <TableCell className="text-xs">{site.indexed_chunks_count}</TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={isRunning || analyzeMutation.isPending}
                          onClick={() => analyzeMutation.mutate(site.id)}
                        >
                          {site.analysis_status === 'completed' ? (
                            <>
                              <RefreshCw className="h-3.5 w-3.5" />
                              Re-analyze
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" />
                              Analyze
                            </>
                          )}
                        </Button>
                        {confirmRemoveId === site.id ? (
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={removeMutation.isPending}
                            onClick={() => removeMutation.mutate(site.id)}
                          >
                            Confirm Remove
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Remove ${site.domain}`}
                            onClick={() => setConfirmRemoveId(site.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

        {activeWebsite ? (
          <div className="space-y-3 rounded-lg border border-border/70 bg-background/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold">
                  Discovery Details: {activeWebsite.title || activeWebsite.domain}
                </h4>
                <p className="font-mono text-xs text-muted">{activeWebsite.normalized_url}</p>
              </div>
              {activeWebsite.last_analyzed_at ? (
                <span className="text-xs text-muted">
                  Last analyzed: {formatLocalDateTime(activeWebsite.last_analyzed_at)}
                </span>
              ) : null}
            </div>

            <div className="grid gap-2 sm:grid-cols-3 text-xs">
              <div className="rounded border border-border/60 bg-background/60 p-2.5">
                <div className="text-muted">Pages Discovered</div>
                <div className="mt-0.5 text-base font-bold">{pages.length || activeWebsite.discovered_pages_count}</div>
              </div>
              <div className="rounded border border-border/60 bg-background/60 p-2.5">
                <div className="text-muted">RAG Chunks Indexed</div>
                <div className="mt-0.5 text-base font-bold">{activeWebsite.indexed_chunks_count}</div>
              </div>
              <div className="rounded border border-border/60 bg-background/60 p-2.5">
                <div className="text-muted">Detected Stack</div>
                <div className="mt-0.5 font-semibold">
                  {(activeWebsite.website_metadata?.technologies ?? []).map((t) => t.name).join(', ') || 'Standard HTML/Web'}
                </div>
              </div>
            </div>

            {latestAnalysis?.warnings && latestAnalysis.warnings.length > 0 ? (
              <div className="space-y-1.5 rounded-md border border-sky-500/30 bg-sky-500/5 p-3 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-sky-400">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Crawl &amp; SPA Diagnostic Notes ({latestAnalysis.warnings.length})
                </div>
                <ul className="list-disc space-y-0.5 pl-4 text-foreground-muted">
                  {latestAnalysis.warnings.slice(0, 5).map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {(activeWebsite.website_metadata?.technologies ?? []).length > 0 ? (
              <div>
                <div className="mb-1.5 text-xs font-medium text-muted">Technology Indicators</div>
                <div className="flex flex-wrap gap-1.5">
                  {(activeWebsite.website_metadata.technologies ?? []).map((tech) => (
                    <Badge key={tech.name} variant="default" title={tech.evidence}>
                      {tech.name} ({tech.confidence})
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}

            {pagesQuery.isLoading ? (
              <p className="text-xs text-muted">Loading discovered pages...</p>
            ) : pages.length > 0 ? (
              <div className="space-y-2">
                <div className="text-xs font-medium text-muted">
                  Discovered Pages ({pages.length})
                </div>
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {pages.map((page) => (
                    <div
                      key={page.id}
                      className="rounded-md border border-border/60 bg-card/60 p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {page.title || page.url}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="default">{page.page_category}</Badge>
                          <span className="font-mono text-muted">
                            HTTP {page.status_code ?? '—'}
                          </span>
                        </div>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 font-mono text-[11px] text-muted">
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        <span className="truncate">{page.url}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-muted">
                        <span>Headings: {page.headings.length}</span>
                        <span>Internal links: {page.internal_links.length}</span>
                        <span>Forms: {page.forms.length}</span>
                        <span>Images: {page.images.length}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
