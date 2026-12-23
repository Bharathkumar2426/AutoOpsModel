import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, AlertCircle, ExternalLink, Search } from 'lucide-react';
import { LoadingSpinner } from '@/components/LoadingSpinner';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { StatusBadge } from '@/features/tasks/TaskStatusBadge';
import { normalizeApiError } from '@/services/apiClient';
import { formatLocalDateTime } from '@/utils/date';
import { projectService } from '@/services/projectService';
import { taskService } from '@/services/taskService';
import type { AgentRunResponse, ProjectResponse, TaskResponse } from '@/types/workflow';

interface InvestigationListItem {
  run: AgentRunResponse;
  projectName: string;
  taskTitle: string;
  taskType: string;
}

export function InvestigationsPage() {
  const [projectFilter, setProjectFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [taskTypeFilter, setTaskTypeFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [search, setSearch] = useState('');

  const projectsQuery = useQuery({
    queryKey: ['projects', 'all'],
    queryFn: () => projectService.listProjects({ limit: 100 }),
  });

  const projects = projectsQuery.data ?? [];

  const investigationsQuery = useQuery({
    queryKey: ['investigations', 'all', projects.map((p) => p.id)],
    enabled: projectsQuery.isSuccess,
    queryFn: async (): Promise<InvestigationListItem[]> => {
      if (projects.length === 0) return [];
      const projectMap = new Map<string, ProjectResponse>(projects.map((p) => [p.id, p]));
      const tasksPerProject = await Promise.all(
        projects.map((p) => taskService.listProjectTasks(p.id, { limit: 100 })),
      );
      const allTasks: TaskResponse[] = tasksPerProject.flat();
      if (allTasks.length === 0) return [];

      const runsPerTask = await Promise.all(
        allTasks.map(async (t) => {
          const runs = await taskService.listTaskRuns(t.id, { limit: 25 });
          return runs.map((run) => ({
            run,
            projectName: projectMap.get(t.project_id)?.name ?? t.project_id,
            taskTitle: t.title,
            taskType: t.task_type,
          }));
        }),
      );

      return runsPerTask
        .flat()
        .sort(
          (a, b) =>
            new Date(b.run.created_at).getTime() - new Date(a.run.created_at).getTime(),
        );
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (investigationsQuery.data ?? []).filter((item) => {
      if (projectFilter !== 'all' && item.run.project_id !== projectFilter) return false;
      if (statusFilter !== 'all' && item.run.execution_status !== statusFilter) return false;
      if (taskTypeFilter !== 'all' && item.taskType !== taskTypeFilter) return false;
      if (dateFrom) {
        const created = new Date(item.run.created_at).getTime();
        const after = new Date(dateFrom).getTime();
        if (Number.isFinite(after) && created < after) return false;
      }
      if (q) {
        const hay = `${item.run.id} ${item.taskTitle} ${item.projectName} ${item.taskType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [investigationsQuery.data, projectFilter, statusFilter, taskTypeFilter, dateFrom, search]);

  const distinctTaskTypes = useMemo(
    () => Array.from(new Set((investigationsQuery.data ?? []).map((i) => i.taskType))),
    [investigationsQuery.data],
  );

  if (projectsQuery.isLoading || investigationsQuery.isLoading) {
    return <LoadingSpinner label="Loading investigations..." />;
  }

  if (projectsQuery.isError || investigationsQuery.isError) {
    const err = projectsQuery.error ?? investigationsQuery.error;
    return (
      <Card className="border-danger/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-danger">
            <AlertCircle className="h-5 w-5" />
            <span>Failed to load investigations</span>
          </CardTitle>
          <CardDescription>{normalizeApiError(err).message}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-foreground-muted" />
            <Input
              placeholder="Search runs or tasks..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-3 text-sm text-foreground"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-3 text-sm text-foreground"
          >
            <option value="all">All Statuses</option>
            <option value="queued">Queued</option>
            <option value="running">Running</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
          </select>

          <select
            aria-label="Filter by task type"
            value={taskTypeFilter}
            onChange={(e) => setTaskTypeFilter(e.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-3 text-sm text-foreground"
          >
            <option value="all">All Task Types</option>
            {distinctTaskTypes.map((tt) => (
              <option key={tt} value={tt}>
                {tt}
              </option>
            ))}
          </select>

          <input
            aria-label="Filter created after date"
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-3 text-sm text-foreground"
          />
        </div>

        <Link to="/tasks">
          <Button variant="secondary" size="sm">
            Go to Tasks to Trigger
          </Button>
        </Link>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center py-12 text-center">
            <Activity className="h-10 w-10 text-foreground-muted" />
            <h2 className="mt-3 text-base font-semibold">No investigation runs found</h2>
            <p className="mt-1 max-w-md text-xs text-foreground-muted">
              Trigger an investigation from an engineering task to inspect RAG evidence, agent
              findings, and root-cause analysis.
            </p>
            <Link to="/tasks" className="mt-4">
              <Button size="sm">Browse Engineering Tasks</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Run ID</TableHead>
              <TableHead>Project</TableHead>
              <TableHead>Task</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
              <TableHead className="text-right">Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map(({ run, projectName, taskTitle, taskType }) => (
              <TableRow key={run.id}>
                <TableCell className="font-mono text-xs">{run.id.slice(0, 8)}…</TableCell>
                <TableCell className="text-xs font-medium">{projectName}</TableCell>
                <TableCell className="text-xs">{taskTitle}</TableCell>
                <TableCell className="font-mono text-xs">{taskType}</TableCell>
                <TableCell>
                  <StatusBadge status={run.execution_status} />
                </TableCell>
                <TableCell className="text-xs text-foreground-muted">
                  {formatLocalDateTime(run.created_at)}
                </TableCell>
                <TableCell className="text-right">
                  <Link to={`/investigations/${run.id}`}>
                    <Button size="sm" variant="secondary">
                      <span>Inspect</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Button>
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
