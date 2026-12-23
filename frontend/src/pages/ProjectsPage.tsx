import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertCircle, ExternalLink, FolderGit2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { LoadingSpinner } from '@/components/LoadingSpinner';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ProjectFormDialog } from '@/features/projects/ProjectFormDialog';
import { StatusBadge } from '@/features/tasks/TaskStatusBadge';
import { normalizeApiError } from '@/services/apiClient';
import { projectService } from '@/services/projectService';
import type { ProjectResponse } from '@/types/workflow';

const PAGE_SIZE = 12;

export function ProjectsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [page, setPage] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectResponse | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const projectsQuery = useQuery({
    queryKey: ['projects', page],
    queryFn: () => projectService.listProjects({ limit: PAGE_SIZE, offset: page * PAGE_SIZE }),
  });

  const deleteMutation = useMutation({
    mutationFn: (projectId: string) => projectService.deleteProject(projectId),
    onSuccess: () => {
      setConfirmDeleteId(null);
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const filtered = useMemo(() => {
    const list = projectsQuery.data ?? [];
    return list.filter((p) => {
      const matchesStatus = statusFilter === 'all' || p.status === statusFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.description ?? '').toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [projectsQuery.data, search, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-foreground-muted" />
            <Input
              placeholder="Search projects..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            aria-label="Filter projects by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-3 text-sm text-foreground"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="archived">Archived</option>
          </select>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New Project
        </Button>
      </div>

      {projectsQuery.isLoading ? (
        <LoadingSpinner label="Loading projects..." />
      ) : projectsQuery.isError ? (
        <Card className="border-danger/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-danger">
              <AlertCircle className="h-5 w-5" />
              <span>Failed to load projects</span>
            </CardTitle>
            <CardDescription>{normalizeApiError(projectsQuery.error).message}</CardDescription>
          </CardHeader>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <FolderGit2 className="h-10 w-10 text-foreground-muted" />
            <h2 className="mt-3 text-base font-semibold">No projects found</h2>
            <p className="mt-1 max-w-sm text-xs text-foreground-muted">
              Create your first engineering project to organize workspaces, tasks, and AI
              investigations.
            </p>
            <Button className="mt-4" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Project
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((project) => (
            <Card key={project.id} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <Link
                    to={`/projects/${project.id}`}
                    className="text-base font-semibold hover:text-primary"
                  >
                    {project.name}
                  </Link>
                  <StatusBadge status={project.status} />
                </div>
                <CardDescription className="line-clamp-2">
                  {project.description || 'No description provided.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                <span className="text-foreground-muted">
                  Updated {new Date(project.updated_at).toLocaleDateString()}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Edit ${project.name}`}
                    onClick={() => setEditingProject(project)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  {confirmDeleteId === project.id ? (
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(project.id)}
                    >
                      {deleteMutation.isPending ? 'Deleting...' : 'Confirm'}
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${project.name}`}
                      onClick={() => setConfirmDeleteId(project.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-danger" />
                    </Button>
                  )}
                  <Link to={`/projects/${project.id}`}>
                    <Button variant="secondary" size="sm">
                      <span>Open</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={page === 0}
          onClick={() => setPage((p) => Math.max(0, p - 1))}
        >
          Previous
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={(projectsQuery.data?.length ?? 0) < PAGE_SIZE}
          onClick={() => setPage((p) => p + 1)}
        >
          Next
        </Button>
      </div>

      <ProjectFormDialog open={createOpen} onClose={() => setCreateOpen(false)} />
      <ProjectFormDialog
        open={Boolean(editingProject)}
        onClose={() => setEditingProject(null)}
        project={editingProject}
      />
    </div>
  );
}
