import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  CheckSquare,
  FileSearch,
  FolderGit2,
  GitBranch,
  ListChecks,
  Play,
  Plus,
} from 'lucide-react';
import { LoadingSpinner } from '@/components/LoadingSpinner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { DashboardCharts } from '@/features/dashboard/DashboardCharts';
import { AutopilotLaunchCard } from '@/features/projects/AutopilotLaunchCard';
import { ProjectFormDialog } from '@/features/projects/ProjectFormDialog';
import { TaskFormDialog } from '@/features/tasks/TaskFormDialog';
import { PriorityBadge, StatusBadge } from '@/features/tasks/TaskStatusBadge';
import { normalizeApiError } from '@/services/apiClient';
import { projectService } from '@/services/projectService';
import { approvalService, reportService } from '@/services/reportService';
import { systemService } from '@/services/systemService';
import { taskService } from '@/services/taskService';
import type {
  ApprovalResponse,
  InvestigationReportResponse,
  TaskResponse,
  WorkspaceResponse,
} from '@/types/workflow';

export function DashboardPage() {
  const queryClient = useQueryClient();
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const statusQuery = useQuery({
    queryKey: ['system', 'status'],
    queryFn: () => systemService.getSystemStatus(),
  });

  const projectsQuery = useQuery({
    queryKey: ['projects', 'all'],
    queryFn: () => projectService.listProjects({ limit: 50, offset: 0 }),
  });

  const projectIds = useMemo(
    () => (projectsQuery.data ?? []).map((p) => p.id),
    [projectsQuery.data],
  );

  const aggregateQuery = useQuery({
    queryKey: ['dashboard', 'aggregate', projectIds],
    enabled: projectsQuery.isSuccess,
    queryFn: async () => {
      if (projectIds.length === 0) {
        return {
          workspaces: [] as WorkspaceResponse[],
          tasks: [] as TaskResponse[],
          reports: [] as InvestigationReportResponse[],
          approvals: [] as ApprovalResponse[],
        };
      }
      const perProject = await Promise.all(
        projectIds.map(async (pid) => {
          const [workspaces, tasks, reports, approvals] = await Promise.all([
            projectService.listWorkspaces(pid, { limit: 50 }),
            taskService.listProjectTasks(pid, { limit: 50 }),
            reportService.listProjectReports(pid, { limit: 20 }),
            approvalService.listProjectApprovals(pid, { limit: 20 }),
          ]);
          return { workspaces, tasks, reports, approvals };
        }),
      );
      return {
        workspaces: perProject.flatMap((x) => x.workspaces),
        tasks: perProject.flatMap((x) => x.tasks),
        reports: perProject.flatMap((x) => x.reports),
        approvals: perProject.flatMap((x) => x.approvals),
      };
    },
  });

  const startInvestigationMutation = useMutation({
    mutationFn: (taskId: string) => taskService.investigateTask(taskId),
    onSuccess: (run) => {
      setActionBanner(`Investigation queued (Run ID: ${run.id}).`);
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err) => {
      setActionBanner(`Could not start investigation: ${normalizeApiError(err).message}`);
    },
  });

  if (projectsQuery.isLoading) {
    return <LoadingSpinner label="Loading engineering dashboard..." />;
  }

  if (projectsQuery.isError) {
    return (
      <Card className="border-danger/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-danger">
            <AlertCircle className="h-5 w-5" />
            <span>Failed to load dashboard data</span>
          </CardTitle>
          <CardDescription>{normalizeApiError(projectsQuery.error).message}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const projects = projectsQuery.data ?? [];
  const workspaces = aggregateQuery.data?.workspaces ?? [];
  const tasks = aggregateQuery.data?.tasks ?? [];
  const reports = aggregateQuery.data?.reports ?? [];
  const approvals = aggregateQuery.data?.approvals ?? [];

  const pendingApprovals = approvals.filter((a) => a.approval_status === 'pending');
  const activeTasks = tasks.filter(
    (t) => t.status === 'pending' || t.status === 'in_progress' || t.status === 'awaiting_approval',
  );
  const nextPendingTask = tasks.find((t) => t.status === 'pending');

  const recentActivity = [
    ...projects.map((p) => ({
      id: `proj-${p.id}`,
      label: `Project "${p.name}" (${p.status})`,
      at: p.updated_at,
      to: `/projects/${p.id}`,
    })),
    ...tasks.map((t) => ({
      id: `task-${t.id}`,
      label: `Task "${t.title}" · ${t.status}`,
      at: t.updated_at,
      to: `/tasks/${t.id}`,
    })),
    ...reports.map((r) => ({
      id: `rep-${r.id}`,
      label: `Report "${r.title}"`,
      at: r.created_at,
      to: `/tasks/${r.task_id}`,
    })),
  ]
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 6);

  const firstProjectId = projects[0]?.id ?? '';
  const firstProjectWorkspaces = workspaces.filter((w) => w.project_id === firstProjectId);

  return (
    <div className="space-y-6">
      {/* One-Click AutoOps AI Autopilot */}
      <AutopilotLaunchCard />

      {/* Quick Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs text-foreground-muted">
            Backend:{' '}
            <span className="font-medium text-foreground">
              {statusQuery.data
                ? `${statusQuery.data.app_name} v${statusQuery.data.app_version} (${statusQuery.data.environment})`
                : 'Connecting...'}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setCreateProjectOpen(true)}>
            <Plus className="h-4 w-4" />
            Create Project
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={projects.length === 0}
            onClick={() => setCreateTaskOpen(true)}
          >
            <Plus className="h-4 w-4" />
            Create Task
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!nextPendingTask}
            isLoading={startInvestigationMutation.isPending}
            onClick={() => nextPendingTask && startInvestigationMutation.mutate(nextPendingTask.id)}
          >
            <Play className="h-4 w-4" />
            Start Investigation
          </Button>
        </div>
      </div>

      {actionBanner && (
        <div
          role="status"
          className="rounded-md border border-primary/40 bg-primary/10 px-4 py-2.5 text-xs text-foreground"
        >
          {actionBanner}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Total Projects</span>
              <FolderGit2 className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl">{projects.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-foreground-muted">
            {projects.filter((p) => p.status === 'active').length} active
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Active Workspaces</span>
              <GitBranch className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl">{workspaces.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-foreground-muted">
            Across {projects.length} project(s)
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Engineering Tasks</span>
              <ListChecks className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl">{tasks.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-foreground-muted">
            {activeTasks.length} open · {tasks.filter((t) => t.status === 'completed').length}{' '}
            completed
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Reports &amp; Approvals</span>
              <CheckSquare className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-2xl">{reports.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-foreground-muted">
            {pendingApprovals.length} pending approval(s)
          </CardContent>
        </Card>
      </div>

      {/* Charts */}
      <DashboardCharts projects={projects} tasks={tasks} />

      {/* Recent Reports, Pending Approvals & Activity */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <FileSearch className="h-4 w-4 text-primary" />
              <span>Recent Investigation Reports</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {reports.length === 0 ? (
              <p className="text-xs text-foreground-muted">No investigation reports generated yet.</p>
            ) : (
              <ul className="space-y-2.5 text-xs">
                {reports.slice(0, 5).map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 border-b border-border pb-2 last:border-0">
                    <Link to={`/tasks/${r.task_id}`} className="truncate font-medium hover:text-primary">
                      {r.title}
                    </Link>
                    <Badge variant="outline">{r.report_type}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <CheckSquare className="h-4 w-4 text-warning" />
              <span>Pending Approvals</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {pendingApprovals.length === 0 ? (
              <p className="text-xs text-foreground-muted">No pending human approvals.</p>
            ) : (
              <ul className="space-y-2.5 text-xs">
                {pendingApprovals.slice(0, 5).map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 border-b border-border pb-2 last:border-0">
                    <span className="truncate">{a.proposed_changes_summary}</span>
                    <StatusBadge status={a.approval_status} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Activity className="h-4 w-4 text-primary" />
              <span>Recent Activity Timeline</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {recentActivity.length === 0 ? (
              <p className="text-xs text-foreground-muted">No recent engineering activity recorded.</p>
            ) : (
              <ul className="space-y-2.5 text-xs">
                {recentActivity.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2 border-b border-border pb-2 last:border-0">
                    <Link to={item.to} className="truncate hover:text-primary">
                      {item.label}
                    </Link>
                    <PriorityBadge priority={new Date(item.at).toLocaleDateString()} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <ProjectFormDialog open={createProjectOpen} onClose={() => setCreateProjectOpen(false)} />
      {firstProjectId && (
        <TaskFormDialog
          open={createTaskOpen}
          onClose={() => setCreateTaskOpen(false)}
          projectId={firstProjectId}
          workspaces={firstProjectWorkspaces}
        />
      )}
    </div>
  );
}
