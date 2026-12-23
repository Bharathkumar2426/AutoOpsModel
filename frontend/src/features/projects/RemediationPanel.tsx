import { useEffect, useMemo, useState } from 'react';
import Editor, { DiffEditor } from '@monaco-editor/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  FileCode2,
  Files,
  Folder,
  FolderOpen,
  GitBranch,
  Lightbulb,
  Play,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { normalizeApiError } from '@/services/apiClient';
import { autopilotService } from '@/services/autopilotService';
import { remediationService } from '@/services/remediationService';
import { reportService } from '@/services/reportService';
import type { WorkspaceFileEntry } from '@/types/autopilot';
import type { RemediationResponse } from '@/types/remediation';

function statusBadge(status: RemediationResponse['status']) {
  if (status === 'applied') return <Badge variant="success">APPLIED</Badge>;
  if (status === 'approved') return <Badge variant="primary">APPROVED</Badge>;
  if (status === 'pending_approval') return <Badge variant="warning">PENDING</Badge>;
  if (status === 'rolled_back') return <Badge variant="default">ROLLED BACK</Badge>;
  return <Badge variant="danger">{status.toUpperCase()}</Badge>;
}

function parseUnifiedDiff(diff: string): { original: string; modified: string } {
  const origLines: string[] = [];
  const modLines: string[] = [];
  for (const line of diff.split('\n')) {
    if (line.startsWith('---') || line.startsWith('+++') || line.startsWith('@@')) continue;
    if (line.startsWith('-')) origLines.push(line.slice(1));
    else if (line.startsWith('+')) modLines.push(line.slice(1));
    else if (line.startsWith(' ')) {
      origLines.push(line.slice(1));
      modLines.push(line.slice(1));
    } else {
      origLines.push(line);
      modLines.push(line);
    }
  }
  return { original: origLines.join('\n'), modified: modLines.join('\n') };
}

function detectMonacoLanguage(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx')) return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'yaml';
  if (lower.endsWith('.toml')) return 'ini';
  if (lower.endsWith('.md')) return 'markdown';
  if (lower.endsWith('.html')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  return 'plaintext';
}

function fileExtBadge(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.py')) return <span className="text-[10px] font-bold text-sky-400">PY</span>;
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return <span className="text-[10px] font-bold text-blue-400">TS</span>;
  if (lower.endsWith('.js') || lower.endsWith('.jsx')) return <span className="text-[10px] font-bold text-yellow-400">JS</span>;
  if (lower.endsWith('.md')) return <span className="text-[10px] font-bold text-zinc-400">MD</span>;
  if (lower.endsWith('.json')) return <span className="text-[10px] font-bold text-amber-400">{'{}'}</span>;
  return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />;
}

interface TreeNode {
  name: string;
  fullPath: string;
  isDir: boolean;
  children: TreeNode[];
}

function buildFileTree(files: WorkspaceFileEntry[]): TreeNode[] {
  const root: TreeNode = { name: '', fullPath: '', isDir: true, children: [] };
  for (const file of files) {
    const parts = file.path.split('/').filter(Boolean);
    let current = root;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const isLast = i === parts.length - 1;
      const fullPath = parts.slice(0, i + 1).join('/');
      let child = current.children.find((c) => c.name === part && c.isDir === !isLast);
      if (!child) {
        child = { name: part, fullPath, isDir: !isLast, children: [] };
        current.children.push(child);
      }
      current = child;
    }
  }
  const sortTree = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => (a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.localeCompare(b.name)));
    nodes.forEach((n) => sortTree(n.children));
  };
  sortTree(root.children);
  return root.children;
}

export function RemediationPanel({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [activityTab, setActivityTab] = useState<'explorer' | 'search' | 'fixes'>('explorer');
  const [bottomTab, setBottomTab] = useState<'guide' | 'problems' | 'output'>('guide');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [expandedDirs, setExpandedDirs] = useState<Record<string, boolean>>({});
  const [fileFilter, setFileFilter] = useState('');
  const [viewMode, setViewMode] = useState<'diff' | 'code'>('diff');
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelNotice, setPanelNotice] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['remediations', projectId],
    enabled: Boolean(projectId),
    queryFn: () => remediationService.listRemediations(projectId),
  });

  const reportsQuery = useQuery({
    queryKey: ['reports', projectId],
    enabled: Boolean(projectId),
    queryFn: () => reportService.listProjectReports(projectId),
  });

  const securityQuery = useQuery({
    queryKey: ['security-audit', projectId],
    enabled: Boolean(projectId),
    queryFn: () => autopilotService.getSecurityAudit(projectId),
  });

  const filesListQuery = useQuery({
    queryKey: ['workspace-files', projectId],
    enabled: Boolean(projectId),
    queryFn: () => autopilotService.getWorkspaceFiles(projectId),
  });

  const fileContentQuery = useQuery({
    queryKey: ['workspace-file-content', projectId, selectedFilePath],
    enabled: Boolean(projectId && selectedFilePath),
    queryFn: () => autopilotService.getWorkspaceFiles(projectId, selectedFilePath ?? undefined),
  });

  const items = listQuery.data ?? [];
  const workspaceFiles = filesListQuery.data?.files ?? [];
  const securityFindings = securityQuery.data?.findings ?? [];

  // Auto-open the first remediated file or first workspace file on load
  useEffect(() => {
    if (!selectedFilePath) {
      const initial = items[0]?.target_file_path ?? workspaceFiles[0]?.path ?? null;
      if (initial) {
        setSelectedFilePath(initial);
        setOpenTabs((prev) => (prev.includes(initial) ? prev : [initial]));
      }
    }
  }, [items, workspaceFiles, selectedFilePath]);

  const openFileTab = (path: string) => {
    setSelectedFilePath(path);
    setOpenTabs((prev) => (prev.includes(path) ? prev : [...prev, path].slice(-8)));
    const fix = items.find((i) => i.target_file_path === path);
    if (fix) {
      setSelectedId(fix.id);
      setViewMode('diff');
    } else {
      setViewMode('code');
    }
  };

  const closeFileTab = (path: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((p) => p !== path);
      if (selectedFilePath === path) {
        const fallback = next[next.length - 1] ?? null;
        setSelectedFilePath(fallback);
      }
      return next;
    });
  };

  const proposeMutation = useMutation({
    mutationFn: async (explicitTargetPath?: string) => {
      const firstReport = reportsQuery.data?.[0];
      if (!firstReport) throw new Error('Run Autopilot or an Investigation first to generate a report.');
      return remediationService.proposeRemediation(projectId, {
        report_id: firstReport.id,
        target_file_path: explicitTargetPath,
      });
    },
    onSuccess: (rem) => {
      setPanelError(null);
      setSelectedId(rem.id);
      openFileTab(rem.target_file_path);
      setViewMode('diff');
      setBottomTab('guide');
      setPanelNotice(`AI proposed a code replacement for ${rem.target_file_path}.`);
      void queryClient.invalidateQueries({ queryKey: ['remediations', projectId] });
    },
    onError: (err) => setPanelError(err instanceof Error ? err.message : normalizeApiError(err).message),
  });

  const decideMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approve' | 'reject' | 'cancel' }) =>
      remediationService.decideRemediation(projectId, id, decision),
    onSuccess: (rem) => {
      setPanelError(null);
      setPanelNotice(`Remediation ${rem.id.slice(0, 8)} marked ${rem.status}.`);
      void queryClient.invalidateQueries({ queryKey: ['remediations', projectId] });
    },
    onError: (err) => setPanelError(normalizeApiError(err).message),
  });

  const applyMutation = useMutation({
    mutationFn: (id: string) => remediationService.applyRemediation(projectId, id),
    onSuccess: (rem) => {
      setPanelError(null);
      setPanelNotice(`Patch applied safely to ${rem.target_file_path}.`);
      void queryClient.invalidateQueries({ queryKey: ['remediations', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['workspace-file-content', projectId] });
    },
    onError: (err) => setPanelError(normalizeApiError(err).message),
  });

  const rollbackMutation = useMutation({
    mutationFn: (id: string) => remediationService.rollbackRemediation(projectId, id),
    onSuccess: (rem) => {
      setPanelError(null);
      setPanelNotice(`Rolled back patch on ${rem.target_file_path}.`);
      void queryClient.invalidateQueries({ queryKey: ['remediations', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['workspace-file-content', projectId] });
    },
    onError: (err) => setPanelError(normalizeApiError(err).message),
  });

  const filteredFiles = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    return q ? workspaceFiles.filter((f) => f.path.toLowerCase().includes(q)) : workspaceFiles;
  }, [workspaceFiles, fileFilter]);

  const treeNodes = useMemo(() => buildFileTree(filteredFiles), [filteredFiles]);

  const active = useMemo(() => {
    if (selectedFilePath) {
      return items.find((i) => i.target_file_path === selectedFilePath) ?? null;
    }
    return items.find((i) => i.id === selectedId) ?? items[0] ?? null;
  }, [items, selectedId, selectedFilePath]);

  const parsedDiff = useMemo(
    () => (active ? parseUnifiedDiff(active.unified_diff) : { original: '', modified: '' }),
    [active],
  );

  const activeFileName = selectedFilePath ?? active?.target_file_path ?? '';

  const renderTreeNodes = (nodes: TreeNode[], depth = 0) =>
    nodes.map((node) => {
      if (node.isDir) {
        const isOpen = expandedDirs[node.fullPath] ?? true;
        return (
          <div key={node.fullPath}>
            <button
              type="button"
              onClick={() => setExpandedDirs((prev) => ({ ...prev, [node.fullPath]: !isOpen }))}
              style={{ paddingLeft: `${depth * 12 + 8}px` }}
              className="flex w-full items-center gap-1.5 py-1 pr-2 text-left font-mono text-[12px] text-zinc-300 hover:bg-[#2a2d2e]"
            >
              {isOpen ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              )}
              {isOpen ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              )}
              <span className="truncate">{node.name}</span>
            </button>
            {isOpen ? renderTreeNodes(node.children, depth + 1) : null}
          </div>
        );
      }

      const fix = items.find((i) => i.target_file_path === node.fullPath);
      const isSelected = activeFileName === node.fullPath;
      return (
        <button
          key={node.fullPath}
          type="button"
          onClick={() => openFileTab(node.fullPath)}
          style={{ paddingLeft: `${depth * 12 + 22}px` }}
          className={`flex w-full items-center justify-between gap-1.5 py-1 pr-2 text-left font-mono text-[12px] ${
            isSelected ? 'bg-[#37373d] text-white' : 'text-zinc-300 hover:bg-[#2a2d2e]'
          }`}
        >
          <span className="flex items-center gap-1.5 truncate">
            {fileExtBadge(node.name)}
            <span className="truncate">{node.name}</span>
          </span>
          {fix ? (
            <span
              className={`rounded px-1 text-[9px] font-bold ${
                fix.status === 'applied'
                  ? 'bg-emerald-500/20 text-emerald-400'
                  : 'bg-amber-500/20 text-amber-400'
              }`}
            >
              {fix.status === 'applied' ? 'FIXED' : 'FIX'}
            </span>
          ) : null}
        </button>
      );
    });

  return (
    <div className="overflow-hidden rounded-lg border border-[#333333] bg-[#1e1e1e] text-zinc-200 shadow-xl">
      {/* VS Code Top Title Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2d2d2d] bg-[#181818] px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          <Wrench className="h-3.5 w-3.5 text-sky-400" />
          <span className="font-semibold text-zinc-200">AutoOps Antigravity IDE</span>
          <span className="hidden text-zinc-500 sm:inline">
            — {workspaceFiles.length} workspace files · {items.length} AI fix proposals
          </span>
        </div>
        <div className="flex items-center gap-2">
          {active ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-[11px] text-zinc-300 hover:bg-[#2a2d2e]"
              onClick={() => setViewMode((m) => (m === 'diff' ? 'code' : 'diff'))}
            >
              <Code2 className="h-3.5 w-3.5" />
              {viewMode === 'diff' ? 'View Full File' : 'View AI Diff'}
            </Button>
          ) : null}
          <Button
            size="sm"
            className="h-7 text-[11px]"
            onClick={() => proposeMutation.mutate(selectedFilePath ?? undefined)}
            disabled={proposeMutation.isPending || (reportsQuery.data ?? []).length === 0}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {proposeMutation.isPending ? 'Generating...' : 'Propose AI Fix'}
          </Button>
        </div>
      </div>

      {panelError ? (
        <div className="flex items-center gap-2 border-b border-rose-500/40 bg-rose-950/50 px-3 py-1.5 text-xs text-rose-300">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{panelError}</span>
        </div>
      ) : null}
      {panelNotice ? (
        <div className="flex items-center gap-2 border-b border-emerald-500/40 bg-emerald-950/40 px-3 py-1.5 text-xs text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{panelNotice}</span>
        </div>
      ) : null}

      {/* Main VS Code Workbench Body */}
      <div className="flex min-h-[580px] flex-col md:flex-row">
        {/* Far-Left Activity Bar */}
        <div className="flex flex-row justify-around border-b border-[#2d2d2d] bg-[#181818] py-1 md:w-11 md:flex-col md:justify-start md:gap-2 md:border-b-0 md:border-r md:py-2">
          <button
            type="button"
            title="Explorer"
            onClick={() => setActivityTab('explorer')}
            className={`flex items-center justify-center p-2 ${
              activityTab === 'explorer'
                ? 'border-l-2 border-sky-400 text-white'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <Files className="h-5 w-5" />
          </button>
          <button
            type="button"
            title="Search Files"
            onClick={() => setActivityTab('search')}
            className={`flex items-center justify-center p-2 ${
              activityTab === 'search'
                ? 'border-l-2 border-sky-400 text-white'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <Search className="h-5 w-5" />
          </button>
          <button
            type="button"
            title="AI Code Fixes"
            onClick={() => setActivityTab('fixes')}
            className={`relative flex items-center justify-center p-2 ${
              activityTab === 'fixes'
                ? 'border-l-2 border-sky-400 text-white'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <GitBranch className="h-5 w-5" />
            {items.length > 0 ? (
              <span className="absolute right-1 top-1 rounded-full bg-sky-500 px-1 text-[9px] font-bold text-white">
                {items.length}
              </span>
            ) : null}
          </button>
        </div>

        {/* Left Sidebar (Explorer / Search / AI Fixes) */}
        <div className="flex w-full shrink-0 flex-col border-b border-[#2d2d2d] bg-[#181818] md:w-64 md:border-b-0 md:border-r">
          <div className="flex items-center justify-between px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            <span>
              {activityTab === 'explorer'
                ? 'Explorer'
                : activityTab === 'search'
                  ? 'Search Project'
                  : 'AI Fix Proposals'}
            </span>
          </div>

          {activityTab === 'search' ? (
            <div className="px-2 pb-2">
              <input
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder="Search files by name..."
                className="w-full rounded border border-[#3c3c3c] bg-[#252526] px-2.5 py-1 text-xs text-zinc-200 outline-none focus:border-sky-500"
              />
            </div>
          ) : null}

          {activityTab === 'fixes' ? (
            <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-2">
              {items.length === 0 ? (
                <p className="p-2 text-xs text-zinc-500">No AI fixes proposed yet.</p>
              ) : (
                items.map((rem) => (
                  <button
                    key={rem.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(rem.id);
                      openFileTab(rem.target_file_path);
                    }}
                    className={`w-full rounded border p-2 text-left text-xs ${
                      active?.id === rem.id
                        ? 'border-sky-500/60 bg-[#2a2d2e]'
                        : 'border-[#2d2d2d] bg-[#1e1e1e] hover:bg-[#2a2d2e]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate font-mono font-semibold text-zinc-200">
                        {rem.target_file_path}
                      </span>
                      {statusBadge(rem.status)}
                    </div>
                    <div className="mt-1 line-clamp-2 text-[11px] text-zinc-400">
                      {rem.proposed_fix_rationale}
                    </div>
                  </button>
                ))
              )}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto max-h-[380px] md:max-h-[430px]">
              {filesListQuery.isLoading ? (
                <p className="p-3 text-xs text-zinc-500">Syncing project files...</p>
              ) : treeNodes.length === 0 ? (
                <p className="p-3 text-xs text-zinc-500">
                  No project files loaded yet. Connect a GitHub repo or run Autopilot.
                </p>
              ) : (
                renderTreeNodes(treeNodes)
              )}
            </div>
          )}

          {/* Collapsible Outline / AI Fixes Footer in Sidebar */}
          <div className="border-t border-[#2d2d2d] px-3 py-1.5 text-[11px] text-zinc-400">
            <div className="flex items-center justify-between font-semibold uppercase tracking-wider">
              <span>AI Fixes ({items.length})</span>
              <span>Problems ({securityFindings.length})</span>
            </div>
          </div>
        </div>

        {/* Center Editor + Bottom Panel */}
        <div className="flex min-w-0 flex-1 flex-col bg-[#1e1e1e]">
          {/* Open Editor Tabs */}
          <div className="flex items-center overflow-x-auto border-b border-[#2d2d2d] bg-[#181818]">
            {openTabs.map((tabPath) => {
              const isActive = activeFileName === tabPath;
              const shortName = tabPath.split('/').pop() ?? tabPath;
              return (
                <div
                  key={tabPath}
                  className={`flex items-center gap-2 border-r border-[#2d2d2d] px-3 py-1.5 font-mono text-xs ${
                    isActive
                      ? 'border-t-2 border-t-sky-400 bg-[#1e1e1e] text-white'
                      : 'bg-[#181818] text-zinc-400 hover:bg-[#252526]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => openFileTab(tabPath)}
                    className="flex items-center gap-1.5"
                  >
                    {fileExtBadge(shortName)}
                    <span>{shortName}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Close ${shortName}`}
                    onClick={() => closeFileTab(tabPath)}
                    className="rounded p-0.5 hover:bg-zinc-700"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Breadcrumb + Action Bar */}
          {activeFileName ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2d2d2d] bg-[#1e1e1e] px-3 py-1.5 text-xs">
              <div className="font-mono text-[11px] text-zinc-400">
                {activeFileName.split('/').join(' › ')}
              </div>
              {active ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {statusBadge(active.status)}
                  {active.status === 'pending_approval' ? (
                    <>
                      <Button
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        disabled={decideMutation.isPending}
                        onClick={() => decideMutation.mutate({ id: active.id, decision: 'approve' })}
                      >
                        <ShieldCheck className="h-3 w-3" />
                        {active.validation_status === 'failed' ? 'Approve Fix (Override)' : 'Approve Fix'}
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        className="h-6 px-2 text-[11px]"
                        disabled={decideMutation.isPending}
                        onClick={() => decideMutation.mutate({ id: active.id, decision: 'reject' })}
                      >
                        <XCircle className="h-3 w-3" />
                        Reject
                      </Button>
                    </>
                  ) : null}
                  {active.status === 'approved' ? (
                    <Button
                      size="sm"
                      className="h-6 px-2 text-[11px]"
                      disabled={applyMutation.isPending}
                      onClick={() => applyMutation.mutate(active.id)}
                    >
                      <Play className="h-3 w-3" />
                      {applyMutation.isPending ? 'Applying...' : 'Apply Patch'}
                    </Button>
                  ) : null}
                  {active.status === 'applied' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-6 px-2 text-[11px]"
                      disabled={rollbackMutation.isPending}
                      onClick={() => rollbackMutation.mutate(active.id)}
                    >
                      <RotateCcw className="h-3 w-3" />
                      Rollback
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Main Monaco Editor / DiffEditor */}
          <div className="min-h-[340px] flex-1">
            {active && viewMode === 'diff' ? (
              <DiffEditor
                height="360px"
                theme="vs-dark"
                language={detectMonacoLanguage(active.target_file_path)}
                original={parsedDiff.original}
                modified={parsedDiff.modified}
                options={{
                  readOnly: true,
                  renderSideBySide: true,
                  minimap: { enabled: true },
                  fontSize: 13,
                  scrollBeyondLastLine: false,
                }}
              />
            ) : activeFileName ? (
              <Editor
                height="360px"
                theme="vs-dark"
                language={detectMonacoLanguage(activeFileName)}
                value={fileContentQuery.data?.selected_content ?? '// Loading file...'}
                options={{
                  readOnly: true,
                  minimap: { enabled: true },
                  fontSize: 13,
                  scrollBeyondLastLine: false,
                }}
              />
            ) : (
              <div className="flex h-[360px] items-center justify-center text-xs text-zinc-500">
                Select any file in the Explorer on the left to open it in the IDE.
              </div>
            )}
          </div>

          {/* Bottom VS Code Panel: PROBLEMS | AI FIX GUIDE | OUTPUT */}
          <div className="border-t border-[#2d2d2d] bg-[#181818]">
            <div className="flex items-center gap-4 border-b border-[#2d2d2d] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider">
              <button
                type="button"
                onClick={() => setBottomTab('guide')}
                className={`flex items-center gap-1 pb-0.5 ${
                  bottomTab === 'guide' ? 'border-b border-sky-400 text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <Lightbulb className="h-3.5 w-3.5" />
                AI Fix Guide
              </button>
              <button
                type="button"
                onClick={() => setBottomTab('problems')}
                className={`flex items-center gap-1 pb-0.5 ${
                  bottomTab === 'problems' ? 'border-b border-sky-400 text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Problems ({securityFindings.length})
              </button>
              <button
                type="button"
                onClick={() => setBottomTab('output')}
                className={`flex items-center gap-1 pb-0.5 ${
                  bottomTab === 'output' ? 'border-b border-sky-400 text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <Terminal className="h-3.5 w-3.5" />
                Output
              </button>
            </div>

            <div className="max-h-48 overflow-y-auto p-3 text-xs">
              {bottomTab === 'guide' ? (
                active ? (
                  <div className="grid gap-3 md:grid-cols-3">
                    <div className="rounded border border-rose-500/30 bg-rose-950/20 p-2.5">
                      <div className="flex items-center gap-1 font-semibold text-rose-400">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        If Not Debugged / Fixed
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-300">{active.root_cause_summary}</p>
                    </div>
                    <div className="rounded border border-emerald-500/30 bg-emerald-950/20 p-2.5">
                      <div className="flex items-center gap-1 font-semibold text-emerald-400">
                        <ArrowRight className="h-3.5 w-3.5" />
                        After Applying This Fix
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-300">{active.expected_outcome}</p>
                    </div>
                    <div className="rounded border border-sky-500/30 bg-sky-950/20 p-2.5">
                      <div className="flex items-center gap-1 font-semibold text-sky-400">
                        <Lightbulb className="h-3.5 w-3.5" />
                        How to Prevent Next Time
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-300">
                        Add regression tests, enforce CI lint/security checks, and monitor latency &amp; error alerts.
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-zinc-500">
                    Click <strong>Propose AI Fix</strong> or select a file with a <code>FIX</code> badge to view the visual before/after debugging guide.
                  </p>
                )
              ) : bottomTab === 'problems' ? (
                securityFindings.length === 0 ? (
                  <p className="text-zinc-500">No problems detected in workspace.</p>
                ) : (
                  <div className="space-y-1.5">
                    {securityFindings.map((f, idx) => (
                      <div
                        key={`${f.id}-${idx}`}
                        className="flex items-start justify-between gap-2 rounded bg-[#252526] px-2.5 py-1.5 text-[11px]"
                      >
                        <div>
                          <span className="font-semibold text-amber-400">[{f.severity.toUpperCase()}]</span>{' '}
                          <span className="text-zinc-200">{f.title}</span> —{' '}
                          <span className="text-zinc-400">{f.remediation_hint}</span>
                        </div>
                        <span className="shrink-0 font-mono text-zinc-500">{f.location}</span>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <pre className="font-mono text-[11px] text-zinc-300">
                  {active
                    ? JSON.stringify(active.validation_results, null, 2)
                    : 'AutoOps IDE ready. Workspace root: ' + (filesListQuery.data?.workspace_root ?? 'N/A')}
                </pre>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* VS Code Bottom Status Bar */}
      <div className="flex items-center justify-between bg-[#007acc] px-3 py-0.5 text-[11px] text-white">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <GitBranch className="h-3 w-3" />
            main
          </span>
          <span>0 Errors · {securityFindings.length} Warnings</span>
        </div>
        <div className="flex items-center gap-3 font-mono">
          <span>{activeFileName ? detectMonacoLanguage(activeFileName).toUpperCase() : 'PLAINTEXT'}</span>
          <span>UTF-8</span>
          <span>AutoOps IDE</span>
        </div>
      </div>
    </div>
  );
}
