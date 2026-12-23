import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Brain,
  FileCode2,
  GitBranch,
  Globe,
  Network,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { autopilotService } from '@/services/autopilotService';
import type { ArchitectureNode } from '@/types/autopilot';

function nodeIcon(type: ArchitectureNode['type']) {
  switch (type) {
    case 'website':
      return <Globe className="h-4 w-4 text-sky-400" />;
    case 'endpoint':
      return <FileCode2 className="h-4 w-4 text-cyan-400" />;
    case 'repository':
      return <GitBranch className="h-4 w-4 text-violet-400" />;
    case 'performance':
      return <Activity className="h-4 w-4 text-emerald-400" />;
    case 'logs':
      return <ShieldAlert className="h-4 w-4 text-amber-400" />;
    case 'rca':
      return <Brain className="h-4 w-4 text-pink-400" />;
    case 'remediation':
      return <Wrench className="h-4 w-4 text-primary" />;
    default:
      return <Network className="h-4 w-4 text-primary" />;
  }
}

function statusVariant(status: string): 'success' | 'warning' | 'danger' | 'primary' | 'default' {
  const s = status.toLowerCase();
  if (['healthy', 'completed', 'active', 'applied', 'approved', 'indexed'].includes(s)) return 'success';
  if (['warning', 'degraded', 'pending_approval', 'queued', 'running', 'pending'].includes(s)) return 'warning';
  if (['error', 'failed', 'rejected'].includes(s)) return 'danger';
  return 'default';
}

export function ProjectArchitectureTree({ projectId }: { projectId: string }) {
  const [selectedNode, setSelectedNode] = useState<ArchitectureNode | null>(null);

  const treeQuery = useQuery({
    queryKey: ['architecture-tree', projectId],
    enabled: Boolean(projectId),
    queryFn: () => autopilotService.getArchitectureTree(projectId),
  });

  const nodes = treeQuery.data?.nodes ?? [];
  const edges = treeQuery.data?.edges ?? [];
  const rootNode = nodes.find((n) => n.type === 'project');
  const childNodes = nodes.filter((n) => n.type !== 'project');

  const grouped: Record<string, ArchitectureNode[]> = {
    'Websites & Files': childNodes.filter((n) => n.type === 'website' || n.type === 'endpoint'),
    'GitHub Repositories': childNodes.filter((n) => n.type === 'repository'),
    'Perf, Logs & Tasks': childNodes.filter((n) => n.type === 'performance' || n.type === 'logs'),
    'AI RCA & Code Fixes': childNodes.filter((n) => n.type === 'rca' || n.type === 'remediation'),
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Network className="h-4 w-4 text-primary" />
              Connected Project Tree Visualization
            </CardTitle>
            <CardDescription>
              Interactive visual map connecting your Project Root, Websites, GitHub Repo &amp;
              Files, Performance, ML Logs/Tasks, AI RCA, and Code Fixes. Click any node to inspect.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="default">
              {nodes.length} nodes · {edges.length} links
            </Badge>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void treeQuery.refetch()}
              disabled={treeQuery.isFetching}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${treeQuery.isFetching ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-xs">
        {treeQuery.isLoading ? (
          <p className="text-foreground-muted">Building connected project tree...</p>
        ) : (
          <div className="space-y-0">
            {/* Root Node */}
            {rootNode ? (
              <div className="flex flex-col items-center">
                <button
                  type="button"
                  onClick={() => setSelectedNode(rootNode)}
                  className="flex items-center gap-2 rounded-lg border-2 border-primary/70 bg-primary/15 px-5 py-2.5 font-semibold shadow-sm transition hover:bg-primary/25"
                >
                  {nodeIcon(rootNode.type)}
                  <span>{rootNode.label}</span>
                  <Badge variant={statusVariant(rootNode.status)}>{rootNode.status}</Badge>
                </button>
                {/* Visual vertical stem + horizontal branch connector */}
                <div className="h-5 w-0.5 bg-primary/50" />
                <div className="hidden h-0.5 w-3/4 bg-primary/40 md:block" />
              </div>
            ) : null}

            {/* Connected Branches */}
            <div className="grid gap-3 pt-2 md:grid-cols-2 lg:grid-cols-4">
              {Object.entries(grouped).map(([groupName, items]) => (
                <div key={groupName} className="flex flex-col items-center">
                  <div className="hidden h-3 w-0.5 bg-primary/40 md:block" />
                  <div className="w-full flex-1 rounded-lg border border-border/70 bg-background/40 p-3 space-y-2">
                    <div className="flex items-center justify-between border-b border-border/50 pb-1.5 font-semibold text-foreground-muted">
                      <span>{groupName}</span>
                      <Badge variant="default">{items.length}</Badge>
                    </div>
                    {items.length === 0 ? (
                      <p className="text-[11px] text-foreground-muted">No connected nodes yet.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {items.map((node) => {
                          const incoming = edges.find((e) => e.target === node.id);
                          return (
                            <button
                              key={node.id}
                              type="button"
                              onClick={() => setSelectedNode(node)}
                              className={`w-full rounded-md border p-2 text-left transition ${
                                selectedNode?.id === node.id
                                  ? 'border-primary bg-primary/10'
                                  : 'border-border/60 bg-background/60 hover:border-primary/40'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="flex items-center gap-1.5 font-medium truncate">
                                  {nodeIcon(node.type)}
                                  <span className="truncate">{node.label}</span>
                                </span>
                                <Badge variant={statusVariant(node.status)}>{node.status}</Badge>
                              </div>
                              {incoming ? (
                                <div className="mt-1 font-mono text-[10px] text-foreground-muted">
                                  └─ {incoming.label}
                                </div>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Selected Node Inspector */}
            {selectedNode ? (
              <div className="mt-4 rounded-lg border border-primary/40 bg-primary/5 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold">
                    {nodeIcon(selectedNode.type)}
                    <span>{selectedNode.label}</span>
                    <Badge variant="primary">{selectedNode.type}</Badge>
                  </div>
                  <Badge variant={statusVariant(selectedNode.status)}>{selectedNode.status}</Badge>
                </div>
                <pre className="overflow-auto rounded bg-zinc-950 p-2 font-mono text-[11px] text-zinc-200">
                  {JSON.stringify(selectedNode.meta, null, 2)}
                </pre>
              </div>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
