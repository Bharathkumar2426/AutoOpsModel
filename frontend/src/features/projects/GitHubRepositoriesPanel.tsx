import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  GitBranch,
  Github,
  Link2,
  RefreshCw,
  Search,
  Unlink,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { normalizeApiError } from '@/services/apiClient';
import { githubService } from '@/services/githubService';
import { formatLocalDateTime } from '@/utils/date';
import type { ConnectedRepositoryResponse, GitHubAccessibleRepo } from '@/types/github';

function ingestionBadge(status: ConnectedRepositoryResponse['ingestion_status']) {
  if (status === 'completed') return <Badge variant="success">INDEXED</Badge>;
  if (status === 'indexing' || status === 'queued') return <Badge variant="warning">{status.toUpperCase()}</Badge>;
  if (status === 'failed') return <Badge variant="danger">FAILED</Badge>;
  return <Badge variant="default">NOT INDEXED</Badge>;
}

export function GitHubRepositoriesPanel({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [tokenInput, setTokenInput] = useState('');
  const [repoSearch, setRepoSearch] = useState('');
  const [selectedBranchByRepo, setSelectedBranchByRepo] = useState<Record<string, string>>({});
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelNotice, setPanelNotice] = useState<string | null>(null);

  const connectionQuery = useQuery({
    queryKey: ['github', 'connection'],
    queryFn: () => githubService.getConnectionStatus(),
  });

  const isConnected = Boolean(connectionQuery.data?.connected);

  const accessibleReposQuery = useQuery({
    queryKey: ['github', 'accessible-repos', repoSearch],
    enabled: isConnected,
    queryFn: () =>
      githubService.listAccessibleRepos({
        per_page: 20,
        search: repoSearch.trim() || undefined,
      }),
  });

  const projectReposQuery = useQuery({
    queryKey: ['projects', projectId, 'repositories'],
    enabled: Boolean(projectId),
    queryFn: () => githubService.listProjectRepos(projectId),
  });

  const connectMutation = useMutation({
    mutationFn: () => githubService.connectGitHub(tokenInput.trim(), 'fine_grained_pat'),
    onSuccess: (res) => {
      setTokenInput('');
      setPanelError(null);
      setPanelNotice(`Connected GitHub account @${res.connection?.github_login ?? 'user'}.`);
      void queryClient.invalidateQueries({ queryKey: ['github'] });
    },
    onError: (err) => setPanelError(normalizeApiError(err).message),
  });

  const disconnectMutation = useMutation({
    mutationFn: () => githubService.disconnectGitHub(),
    onSuccess: () => {
      setPanelError(null);
      setPanelNotice('GitHub connection disconnected.');
      void queryClient.invalidateQueries({ queryKey: ['github'] });
    },
    onError: (err) => setPanelError(normalizeApiError(err).message),
  });

  const associateMutation = useMutation({
    mutationFn: (repo: GitHubAccessibleRepo) =>
      githubService.connectRepoToProject(
        projectId,
        repo.full_name,
        selectedBranchByRepo[repo.full_name] || repo.default_branch,
      ),
    onSuccess: (repo) => {
      setPanelError(null);
      setPanelNotice(`Connected ${repo.full_name} (${repo.selected_branch}) to project.`);
      void queryClient.invalidateQueries({ queryKey: ['projects', projectId, 'repositories'] });
    },
    onError: (err) => setPanelError(normalizeApiError(err).message),
  });

  const ingestMutation = useMutation({
    mutationFn: ({ repoId, force }: { repoId: string; force: boolean }) =>
      githubService.ingestProjectRepo(projectId, repoId, { force_reindex: force }),
    onSuccess: (repo) => {
      setPanelError(null);
      setPanelNotice(
        `Indexed ${repo.full_name}@${repo.selected_branch}: ${repo.indexed_files_count} files, ${repo.indexed_chunks_count} RAG chunks.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['projects', projectId, 'repositories'] });
    },
    onError: (err) => {
      setPanelError(normalizeApiError(err).message);
      void queryClient.invalidateQueries({ queryKey: ['projects', projectId, 'repositories'] });
    },
  });

  const projectRepos = projectReposQuery.data ?? [];
  const accessibleRepos = accessibleReposQuery.data ?? [];

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Github className="h-5 w-5" />
              <span>GitHub Repository Integration &amp; RAG Indexing</span>
            </CardTitle>
            <CardDescription>
              Connect a read-only GitHub token (Contents: Read-only, Metadata: Read-only), select
              authorized repositories, and index source code into project-scoped RAG.
            </CardDescription>
          </div>
          {isConnected && connectionQuery.data?.connection && (
            <div className="flex items-center gap-2">
              <Badge variant="success">
                @{connectionQuery.data.connection.github_login} ({connectionQuery.data.connection.token_hint})
              </Badge>
              <Button
                size="sm"
                variant="secondary"
                disabled={disconnectMutation.isPending}
                onClick={() => disconnectMutation.mutate()}
              >
                <Unlink className="mr-1 h-3.5 w-3.5" />
                Disconnect
              </Button>
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {panelError && (
          <div className="flex items-center gap-2 rounded-md border border-danger/40 bg-danger/10 p-3 text-xs text-danger">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{panelError}</span>
          </div>
        )}
        {panelNotice && (
          <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-400">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{panelNotice}</span>
          </div>
        )}

        {/* GitHub Connection Form */}
        {!isConnected && (
          <div className="flex flex-wrap items-end gap-3 rounded-md border border-border p-3">
            <div className="min-w-[240px] flex-1">
              <label htmlFor="gh-token-input" className="mb-1 block text-xs font-medium text-foreground-muted">
                Fine-Grained GitHub Personal Access Token (encrypted at rest)
              </label>
              <Input
                id="gh-token-input"
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="github_pat_..."
              />
            </div>
            <Button
              disabled={tokenInput.trim().length < 10 || connectMutation.isPending}
              onClick={() => connectMutation.mutate()}
            >
              <Link2 className="mr-1.5 h-4 w-4" />
              {connectMutation.isPending ? 'Verifying...' : 'Connect GitHub'}
            </Button>
          </div>
        )}

        {/* Accessible GitHub Repositories */}
        {isConnected && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Accessible GitHub Repositories</h3>
              <div className="relative w-64">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-foreground-muted" />
                <Input
                  aria-label="Search GitHub repositories"
                  value={repoSearch}
                  onChange={(e) => setRepoSearch(e.target.value)}
                  placeholder="Filter repositories..."
                  className="pl-8 text-xs"
                />
              </div>
            </div>

            {accessibleReposQuery.isLoading ? (
              <p className="text-xs text-foreground-muted">Loading authorized repositories...</p>
            ) : accessibleRepos.length === 0 ? (
              <p className="text-xs text-foreground-muted">No matching repositories found for this token.</p>
            ) : (
              <div className="max-h-56 overflow-y-auto rounded-md border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Repository</TableHead>
                      <TableHead>Branch</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {accessibleRepos.map((repo) => (
                      <TableRow key={repo.github_repo_id}>
                        <TableCell>
                          <div className="font-medium text-xs">{repo.full_name}</div>
                          <div className="text-[11px] text-foreground-muted">
                            {repo.is_private ? 'Private' : 'Public'} {repo.language ? `· ${repo.language}` : ''}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Input
                            aria-label={`Branch for ${repo.full_name}`}
                            value={selectedBranchByRepo[repo.full_name] ?? repo.default_branch}
                            onChange={(e) =>
                              setSelectedBranchByRepo((prev) => ({
                                ...prev,
                                [repo.full_name]: e.target.value,
                              }))
                            }
                            className="h-7 w-32 text-xs"
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={associateMutation.isPending}
                            onClick={() => associateMutation.mutate(repo)}
                          >
                            Connect to Project
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        )}

        {/* Project Connected Repositories & Ingestion Status */}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Project Indexed Repositories</h3>
          {projectReposQuery.isLoading ? (
            <p className="text-xs text-foreground-muted">Loading connected repositories...</p>
          ) : projectRepos.length === 0 ? (
            <p className="text-xs text-foreground-muted">
              No GitHub repositories connected to this project yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Repository &amp; Branch</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>RAG Index</TableHead>
                  <TableHead className="text-right">Ingest</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {projectRepos.map((repo) => (
                  <TableRow key={repo.id}>
                    <TableCell>
                      <div className="text-xs font-medium">{repo.full_name}</div>
                      <div className="flex items-center gap-1 text-[11px] text-foreground-muted">
                        <GitBranch className="h-3 w-3" />
                        <span>{repo.selected_branch}</span>
                        {repo.last_commit_sha && <span>· {repo.last_commit_sha.slice(0, 7)}</span>}
                      </div>
                      {repo.last_error && (
                        <div className="mt-1 text-[11px] text-danger">{repo.last_error}</div>
                      )}
                    </TableCell>
                    <TableCell>{ingestionBadge(repo.ingestion_status)}</TableCell>
                    <TableCell className="text-xs">
                      <div>
                        {repo.indexed_files_count} files · {repo.indexed_chunks_count} chunks
                      </div>
                      {repo.last_indexed_at && (
                        <div className="text-[11px] text-foreground-muted">
                          {formatLocalDateTime(repo.last_indexed_at)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={
                          ingestMutation.isPending || repo.ingestion_status === 'indexing'
                        }
                        onClick={() =>
                          ingestMutation.mutate({
                            repoId: repo.id,
                            force: repo.ingestion_status === 'completed',
                          })
                        }
                      >
                        <RefreshCw className="mr-1 h-3.5 w-3.5" />
                        {repo.ingestion_status === 'completed' ? 'Re-index' : 'Ingest'}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {projectRepos.some((r) => r.indexed_files_count > 0 || r.indexed_chunks_count > 0) && (
            <div className="mt-3 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
              <div className="font-semibold text-emerald-400">
                Indexed Repository Active in AutoOps RAG &amp; AI Pipeline
              </div>
              <div className="mt-1 text-foreground-muted">
                These indexed code chunks are automatically used by: (1) <strong>RAG Copilot</strong> to
                answer code questions, (2) <strong>Connected Project Tree</strong>, (3) <strong>AI RCA Investigations</strong>,
                and (4) <strong>AI Code Remediation</strong>.
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
