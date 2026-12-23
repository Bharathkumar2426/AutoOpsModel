import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, GitBranch, ListChecks, Pencil, Play, Plus } from 'lucide-react';
import { LoadingSpinner } from '@/components/LoadingSpinner';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { ProjectFormDialog } from '@/features/projects/ProjectFormDialog';
import { AutopilotLaunchCard } from '@/features/projects/AutopilotLaunchCard';
import { AutonomousRCAPanel } from '@/features/projects/AutonomousRCAPanel';
import { GitHubRepositoriesPanel } from '@/features/projects/GitHubRepositoriesPanel';
import { RemediationPanel } from '@/features/projects/RemediationPanel';
import { LogPerfPanel } from '@/features/projects/LogPerfPanel';
import { MonitoringPanel } from '@/features/projects/MonitoringPanel';
import { ProjectArchitectureTree } from '@/features/projects/ProjectArchitectureTree';
import { ProjectCopilotPanel } from '@/features/projects/ProjectCopilotPanel';
import { ProjectIngestionPanel } from '@/features/projects/ProjectIngestionPanel';
import { SecurityThreatsPanel } from '@/features/projects/SecurityThreatsPanel';
import { UnifiedReportPanel } from '@/features/projects/UnifiedReportPanel';
import { WebsitesPanel } from '@/features/projects/WebsitesPanel';
import { WorkspaceFormDialog } from '@/features/projects/WorkspaceFormDialog';
import { TaskFormDialog } from '@/features/tasks/TaskFormDialog';
import { PriorityBadge, StatusBadge } from '@/features/tasks/TaskStatusBadge';
import { normalizeApiError } from '@/services/apiClient';
import { projectService } from '@/services/projectService';
import { taskService } from '@/services/taskService';

export function ProjectDetailPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const queryClient = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [runNotice, setRunNotice] = useState<{ message: string; runId?: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'security_perf' | 'ai_fixes' | 'copilot_report'>('overview');

  const projectQuery = useQuery({
    queryKey: ['projects', projectId],
    enabled: Boolean(projectId),
    queryFn: () => projectService.getProject(projectId),
  });

  const workspacesQuery = useQuery({
    queryKey: ['workspaces', projectId],
    enabled: Boolean(projectId),
    queryFn: () => projectService.listWorkspaces(projectId),
  });

  const tasksQuery = useQuery({
    queryKey: ['tasks', projectId],
    enabled: Boolean(projectId),
    queryFn: () => taskService.listProjectTasks(projectId),
    refetchInterval: (q) => {
      const list = q.state.data ?? [];
      return list.some((t) => t.status === 'in_progress' || t.status === 'pending') ? 2500 : false;
    },
  });

  const investigateMutation = useMutation({
    mutationFn: (taskId: string) => taskService.investigateTask(taskId),
    onSuccess: (run) => {
      setRunNotice({ message: `Investigation started (Run ${run.id.slice(0, 8)}).`, runId: run.id });
      void queryClient.invalidateQueries({ queryKey: ['tasks', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['reports', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['architecture-tree', projectId] });
    },
    onError: (err) => {
      setRunNotice({ message: `Failed to trigger investigation: ${normalizeApiError(err).message}` });
    },
  });

  if (projectQuery.isLoading) {
    return <LoadingSpinner label="Loading project details..." />;
  }

  if (projectQuery.isError || !projectQuery.data) {
    return (
      <Card className="border-danger/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-danger">
            <AlertCircle className="h-5 w-5" />
            <span>Unable to load project</span>
          </CardTitle>
          <CardDescription>
            {projectQuery.error ? normalizeApiError(projectQuery.error).message : 'Project not found.'}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const project = projectQuery.data;
  const workspaces = workspacesQuery.data ?? [];
  const tasks = tasksQuery.data ?? [];
  const hasConfiguredWorkspace = workspaces.some(
    (w) => typeof w.configuration?.root_path === 'string' && w.configuration.root_path.length > 0,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/projects">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" />
              Projects
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold">{project.name}</h2>
              <StatusBadge status={project.status} />
            </div>
            <p className="text-xs text-foreground-muted">
              {project.description || 'No description provided.'}
            </p>
          </div>
        </div>
        <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
          <Pencil className="h-3.5 w-3.5" />
          Edit Project
        </Button>
      </div>

      {runNotice && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/10 px-4 py-2 text-xs">
          <span>{runNotice.message}</span>
          {runNotice.runId ? (
            <Link to={`/investigations/${runNotice.runId}`} className="font-semibold text-primary underline">
              View Live Investigation →
            </Link>
          ) : null}
        </div>
      )}

      {/* One-Click Autopilot Bar */}
      <AutopilotLaunchCard projectId={project.id} compact />

      {/* Unified Command Center Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        {[
          { id: 'overview', label: 'Connected Tree & Overview' },
          { id: 'security_perf', label: 'Security, Monitoring & Perf' },
          { id: 'ai_fixes', label: 'AI RCA & Code Fixes' },
          { id: 'copilot_report', label: 'RAG Copilot & Unified Report' },
        ].map((tab) => (
          <Button
            key={tab.id}
            size="sm"
            variant={activeTab === tab.id ? 'primary' : 'ghost'}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <ProjectArchitectureTree projectId={project.id} />
      )}

      {activeTab === 'security_perf' && (
        <SecurityThreatsPanel projectId={project.id} />
      )}

      {activeTab === 'copilot_report' && (
        <>
          <ProjectCopilotPanel projectId={project.id} />
          <UnifiedReportPanel projectId={project.id} />
        </>
      )}

      {activeTab === 'overview' && (
        <>
      {/* Workspaces */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-primary" />
              <span>Workspaces ({workspaces.length})</span>
            </CardTitle>
            <CardDescription>Authorized repository checkouts and sandbox configurations.</CardDescription>
          </div>
          <Button size="sm" onClick={() => setWsOpen(true)}>
            <Plus className="h-4 w-4" />
            New Workspace
          </Button>
        </CardHeader>
        <CardContent>
          {workspaces.length === 0 ? (
            <p className="text-xs text-foreground-muted">No workspaces configured for this project yet.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {workspaces.map((ws) => (
                <div key={ws.id} className="rounded-md border border-border bg-surface-muted/40 p-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground">{ws.name}</span>
                    <span className="font-mono text-foreground-muted">
                      {String(ws.configuration?.branch ?? 'main')}
                    </span>
                  </div>
                  {ws.description && <p className="mt-1 text-foreground-muted">{ws.description}</p>}
                  {Boolean(ws.configuration?.root_path) && (
                    <p className="mt-2 truncate font-mono text-[11px] text-foreground-muted">
                      root_path: {String(ws.configuration.root_path)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Engineering Tasks */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-primary" />
              <span>Engineering Tasks ({tasks.length})</span>
            </CardTitle>
            <CardDescription>Create tasks and trigger RAG + multi-agent investigations.</CardDescription>
          </div>
          <Button size="sm" onClick={() => setTaskOpen(true)}>
            <Plus className="h-4 w-4" />
            New Task
          </Button>
        </CardHeader>
        <CardContent>
          {tasks.length === 0 ? (
            <p className="text-xs text-foreground-muted">No engineering tasks created yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tasks.map((task) => (
                  <TableRow key={task.id}>
                    <TableCell className="font-medium">
                      <Link to={`/tasks/${task.id}`} className="hover:text-primary">
                        {task.title}
                      </Link>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{task.task_type}</TableCell>
                    <TableCell>
                      <PriorityBadge priority={task.priority} />
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={task.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={task.status === 'in_progress'}
                        onClick={() => investigateMutation.mutate(task.id)}
                      >
                        <Play className="h-3.5 w-3.5" />
                        Investigate
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* GitHub Repository Connection & RAG Ingestion (Phase 13.1) */}
      <GitHubRepositoriesPanel projectId={project.id} />

      {/* Website URL Analysis & Application Discovery (Phase 13.2) */}
      <WebsitesPanel projectId={project.id} />
        </>
      )}

      {(activeTab === 'security_perf') && (
        <>
      {/* Continuous Monitoring & Observability (Phase 13.3) */}
      <MonitoringPanel projectId={project.id} />

      {/* Log Intelligence & Performance Testing (Phase 13.4) */}
      <LogPerfPanel projectId={project.id} />
        </>
      )}

      {(activeTab === 'ai_fixes') && (
        <>
      {/* Autonomous Root-Cause Analysis (Phase 13.5) */}
      <AutonomousRCAPanel projectId={project.id} />

      {/* Autonomous Code Remediation & Self-Healing (Phase 13.6) */}
      <RemediationPanel projectId={project.id} />
        </>
      )}

      {(activeTab === 'overview') && (
      <ProjectIngestionPanel
        projectId={project.id}
        hasConfiguredWorkspace={hasConfiguredWorkspace}
      />
      )}

      <ProjectFormDialog open={editOpen} onClose={() => setEditOpen(false)} project={project} />
      <WorkspaceFormDialog open={wsOpen} onClose={() => setWsOpen(false)} projectId={project.id} />
      <TaskFormDialog
        open={taskOpen}
        onClose={() => setTaskOpen(false)}
        projectId={project.id}
        workspaces={workspaces}
      />
    </div>
  );
}
