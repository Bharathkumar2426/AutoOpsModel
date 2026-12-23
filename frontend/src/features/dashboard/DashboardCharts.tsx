import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, CheckCircle2, FolderKanban } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import type { ProjectResponse, TaskResponse } from '@/types/workflow';

const TASK_STATUS_COLORS: Record<string, string> = {
  completed: '#10b981',
  in_progress: '#38bdf8',
  pending: '#f59e0b',
  awaiting_approval: '#8b5cf6',
  failed: '#f43f5e',
  cancelled: '#64748b',
};

const PROJECT_STATUS_COLORS: Record<string, string> = {
  active: '#10b981',
  paused: '#f59e0b',
  archived: '#64748b',
};

const FALLBACK_COLORS = ['#38bdf8', '#10b981', '#f59e0b', '#8b5cf6', '#f43f5e'];

function formatLabel(raw: string): string {
  return raw
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function DashboardCharts({
  projects,
  tasks,
}: {
  projects: ProjectResponse[];
  tasks: TaskResponse[];
}) {
  const statusCounts = Object.entries(
    tasks.reduce<Record<string, number>>((acc, t) => {
      acc[t.status] = (acc[t.status] ?? 0) + 1;
      return acc;
    }, {}),
  ).map(([status, count]) => ({
    status,
    name: formatLabel(status),
    count,
    color: TASK_STATUS_COLORS[status] ?? '#3b82f6',
  }));

  const projectStatusCounts = Object.entries(
    projects.reduce<Record<string, number>>((acc, p) => {
      acc[p.status] = (acc[p.status] ?? 0) + 1;
      return acc;
    }, {}),
  ).map(([status, value], idx) => ({
    status,
    name: formatLabel(status),
    value,
    color: PROJECT_STATUS_COLORS[status] ?? FALLBACK_COLORS[idx % FALLBACK_COLORS.length]!,
  }));

  const activeProjects = projects.filter((p) => p.status === 'active').length;
  const activePct = projects.length > 0 ? Math.round((activeProjects / projects.length) * 100) : 0;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* Engineering Tasks by Status */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="h-4 w-4 text-primary" />
                Engineering Tasks by Status
              </CardTitle>
              <CardDescription>Live distribution across your authorized projects</CardDescription>
            </div>
            <Badge variant="default">{tasks.length} total</Badge>
          </div>
          {statusCounts.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-2">
              {statusCounts.map((s) => (
                <span
                  key={s.status}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-background/60 px-2.5 py-0.5 text-[11px]"
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                  <span className="text-foreground-muted">{s.name}:</span>
                  <span className="font-semibold">{s.count}</span>
                </span>
              ))}
            </div>
          ) : null}
        </CardHeader>
        <CardContent>
          {statusCounts.length === 0 ? (
            <div className="flex h-52 items-center justify-center text-xs text-foreground-muted">
              No engineering tasks recorded yet.
            </div>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={statusCounts} barCategoryGap="24%">
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                    contentStyle={{
                      backgroundColor: '#09090b',
                      borderColor: '#27272a',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" name="Tasks" radius={[6, 6, 0, 0]} maxBarSize={48}>
                    {statusCounts.map((entry) => (
                      <Cell key={entry.status} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Project Health Overview */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <FolderKanban className="h-4 w-4 text-primary" />
                Project Health Overview
              </CardTitle>
              <CardDescription>Authorized projects grouped by lifecycle status</CardDescription>
            </div>
            <Badge variant={activePct >= 80 ? 'success' : 'primary'}>
              <CheckCircle2 className="mr-1 h-3 w-3" />
              {activePct}% Active
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          {projectStatusCounts.length === 0 ? (
            <div className="flex h-52 items-center justify-center text-xs text-foreground-muted">
              No projects available yet.
            </div>
          ) : (
            <div className="grid items-center gap-4 sm:grid-cols-12">
              <div className="relative h-52 sm:col-span-7">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={projectStatusCounts}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={56}
                      outerRadius={80}
                      paddingAngle={4}
                      cornerRadius={6}
                      stroke="none"
                    >
                      {projectStatusCounts.map((entry) => (
                        <Cell key={entry.status} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#09090b',
                        borderColor: '#27272a',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-2xl font-bold">{projects.length}</span>
                  <span className="text-[11px] text-foreground-muted">Projects</span>
                </div>
              </div>

              <div className="space-y-2 sm:col-span-5">
                {projectStatusCounts.map((item) => {
                  const pct = projects.length > 0 ? Math.round((item.value / projects.length) * 100) : 0;
                  return (
                    <div
                      key={item.status}
                      className="flex items-center justify-between rounded-lg border border-border/60 bg-background/50 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                        <span className="font-medium">{item.name}</span>
                      </div>
                      <div className="font-mono">
                        <span className="font-semibold">{item.value}</span>{' '}
                        <span className="text-foreground-muted">({pct}%)</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
