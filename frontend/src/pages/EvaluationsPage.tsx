import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  Bot,
  CheckCircle2,
  Database,
  GitCompare,
  Play,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { evaluationService } from '@/services/evaluationService';
import { projectService } from '@/services/projectService';
import type {
  EvaluationExecutionMode,
  EvaluationRunResponse,
  RagRetrievalStrategy,
} from '@/types/evaluation';

type EvalTab = 'rag' | 'agent';

function fmtScore(val: unknown): string {
  if (typeof val !== 'number' || Number.isNaN(val)) return 'N/A';
  return val.toFixed(4);
}

function ModeBadge({ mode, isSimulated }: { mode: string; isSimulated: boolean }) {
  if (!isSimulated && mode === 'live_provider') {
    return <Badge variant="success">LIVE PROVIDER</Badge>;
  }
  return <Badge variant="warning">{mode.toUpperCase()} (SIMULATED)</Badge>;
}

export function EvaluationsPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<EvalTab>('rag');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('');
  const [executionMode, setExecutionMode] = useState<EvaluationExecutionMode>('mock');
  const [strategy, setStrategy] = useState<RagRetrievalStrategy>('hybrid');
  const [topK, setTopK] = useState<number>(3);
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [baselineId, setBaselineId] = useState<string>('');
  const [candidateId, setCandidateId] = useState<string>('');

  const projectsQuery = useQuery({
    queryKey: ['projects'],
    queryFn: () => projectService.listProjects(),
  });

  const projects = useMemo(() => projectsQuery.data ?? [], [projectsQuery.data]);
  useEffect(() => {
    const firstProject = projects[0];
    if (!selectedProjectId && firstProject) {
      setSelectedProjectId(firstProject.id);
    }
  }, [projects, selectedProjectId]);

  const ragDatasetsQuery = useQuery({
    queryKey: ['evaluations', 'rag-datasets'],
    queryFn: () => evaluationService.listRagDatasets(),
  });

  const agentDatasetsQuery = useQuery({
    queryKey: ['evaluations', 'agent-datasets'],
    queryFn: () => evaluationService.listAgentDatasets(),
  });

  const ragDatasets = useMemo(() => ragDatasetsQuery.data ?? [], [ragDatasetsQuery.data]);
  const agentDatasets = useMemo(() => agentDatasetsQuery.data ?? [], [agentDatasetsQuery.data]);

  useEffect(() => {
    const firstRag = ragDatasets[0];
    const firstAgent = agentDatasets[0];
    if (activeTab === 'rag' && firstRag) {
      setSelectedDatasetId(firstRag.dataset_id);
    } else if (activeTab === 'agent' && firstAgent) {
      setSelectedDatasetId(firstAgent.dataset_id);
    }
    setBaselineId('');
    setCandidateId('');
  }, [activeTab, ragDatasets, agentDatasets]);

  const runsQuery = useQuery({
    queryKey: ['evaluations', 'runs', selectedProjectId],
    queryFn: () => evaluationService.listProjectEvaluations(selectedProjectId),
    enabled: Boolean(selectedProjectId),
  });

  const filteredRuns = useMemo(() => {
    const all = runsQuery.data ?? [];
    if (activeTab === 'agent') {
      return all.filter(
        (r) =>
          r.dataset_id.includes('agent') ||
          'planning_score' in (r.aggregate_metrics || {}),
      );
    }
    return all.filter(
      (r) =>
        !r.dataset_id.includes('agent') &&
        !('planning_score' in (r.aggregate_metrics || {})),
    );
  }, [runsQuery.data, activeTab]);

  const compareQuery = useQuery({
    queryKey: ['evaluations', 'compare', selectedProjectId, activeTab, baselineId, candidateId],
    queryFn: () =>
      activeTab === 'agent'
        ? evaluationService.compareAgentEvaluations(selectedProjectId, baselineId, candidateId)
        : evaluationService.compareRagEvaluations(selectedProjectId, baselineId, candidateId),
    enabled: Boolean(selectedProjectId && baselineId && candidateId),
  });

  const runMutation = useMutation({
    mutationFn: async () => {
      if (!selectedProjectId) throw new Error('Select a project first.');
      if (activeTab === 'agent') {
        return evaluationService.runAgentEvaluation(selectedProjectId, {
          dataset_id: selectedDatasetId || 'autoops-agent-benchmark-v1',
          execution_mode: executionMode,
        });
      }
      return evaluationService.runRagEvaluation(selectedProjectId, {
        dataset_id: selectedDatasetId || 'autoops-benchmark-v1',
        strategy,
        top_k: topK,
        execution_mode: executionMode,
      });
    },
    onSuccess: () => {
      setConfirmOpen(false);
      queryClient.invalidateQueries({ queryKey: ['evaluations', 'runs', selectedProjectId] });
    },
  });

  const comparisonChartData = useMemo(() => {
    if (!compareQuery.data?.metric_deltas) return [];
    return Object.entries(compareQuery.data.metric_deltas).map(([metric, entry]) => ({
      metric: metric.replace(/_/g, ' '),
      baseline: entry.baseline,
      candidate: entry.candidate,
    }));
  }, [compareQuery.data]);

  const renderMetricsSummary = (run: EvaluationRunResponse) => {
    const m = run.aggregate_metrics || {};
    if (activeTab === 'agent') {
      return (
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          <span>Overall: <strong>{fmtScore(m.overall_score)}</strong></span>
          <span>Planning: <strong>{fmtScore(m.planning_score)}</strong></span>
          <span>Tool Use: <strong>{fmtScore(m.tool_score)}</strong></span>
          <span>Coord: <strong>{fmtScore(m.coordination_score)}</strong></span>
          <span>Recovery: <strong>{fmtScore(m.recovery_score)}</strong></span>
          <span>Decision: <strong>{fmtScore(m.decision_score)}</strong></span>
        </div>
      );
    }
    return (
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <span>P@K: <strong>{fmtScore(m.mean_precision_at_k)}</strong></span>
        <span>R@K: <strong>{fmtScore(m.mean_recall_at_k)}</strong></span>
        <span>MRR: <strong>{fmtScore(m.mrr)}</strong></span>
        <span>NDCG@K: <strong>{fmtScore(m.mean_ndcg_at_k)}</strong></span>
        <span>Factual: <strong>{fmtScore(m.mean_factual_correctness)}</strong></span>
        <span>Halluc: <strong>{fmtScore(m.mean_hallucination_rate)}</strong></span>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            AI &amp; Agent Evaluation Dashboard
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Execute reproducible RAG and Agent benchmarks, inspect persisted thresholds, and compare runs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant={activeTab === 'rag' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('rag')}
          >
            <Database className="mr-2 h-4 w-4" />
            RAG Evaluation
          </Button>
          <Button
            variant={activeTab === 'agent' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('agent')}
          >
            <Bot className="mr-2 h-4 w-4" />
            Agent Evaluation
          </Button>
        </div>
      </div>

      {/* Configuration & Execution Card */}
      <Card className="p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label
              htmlFor="eval-project-select"
              className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              Project Scope
            </label>
            <select
              id="eval-project-select"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            >
              {projects.length === 0 && <option value="">No projects available</option>}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="eval-dataset-select"
              className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              Benchmark Dataset
            </label>
            <select
              id="eval-dataset-select"
              value={selectedDatasetId}
              onChange={(e) => setSelectedDatasetId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            >
              {activeTab === 'rag'
                ? ragDatasets.map((ds) => (
                    <option key={ds.dataset_id} value={ds.dataset_id}>
                      {ds.name} (v{ds.version}, {ds.case_count} cases)
                    </option>
                  ))
                : agentDatasets.map((ds) => (
                    <option key={ds.dataset_id} value={ds.dataset_id}>
                      {ds.dataset_id} (v{ds.version}, {ds.total_scenarios} scenarios)
                    </option>
                  ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="eval-mode-select"
              className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              Execution Mode
            </label>
            <select
              id="eval-mode-select"
              value={executionMode}
              onChange={(e) => setExecutionMode(e.target.value as EvaluationExecutionMode)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="mock">Mock (Deterministic Offline)</option>
              <option value="simulated">Simulated Provider</option>
              <option value="live_provider">Live LLM Provider</option>
            </select>
          </div>

          {activeTab === 'rag' ? (
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label
                  htmlFor="eval-strategy-select"
                  className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Strategy (Top-K)
                </label>
                <div className="flex gap-1">
                  <select
                    id="eval-strategy-select"
                    value={strategy}
                    onChange={(e) => setStrategy(e.target.value as RagRetrievalStrategy)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="hybrid">Hybrid</option>
                    <option value="semantic">Dense (Semantic)</option>
                    <option value="keyword">BM25 (Keyword)</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={topK}
                    onChange={(e) => setTopK(Number(e.target.value) || 3)}
                    aria-label="Top K"
                    className="w-16 rounded-md border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </div>
              <Button
                onClick={() => setConfirmOpen(true)}
                disabled={!selectedProjectId || !selectedDatasetId || runMutation.isPending}
              >
                <Play className="mr-1.5 h-4 w-4" />
                Run
              </Button>
            </div>
          ) : (
            <div className="flex items-end justify-end">
              <Button
                onClick={() => setConfirmOpen(true)}
                disabled={!selectedProjectId || !selectedDatasetId || runMutation.isPending}
              >
                <Play className="mr-1.5 h-4 w-4" />
                Run Agent Benchmark
              </Button>
            </div>
          )}
        </div>

        {runMutation.isError && (
          <div className="mt-3 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{(runMutation.error as Error)?.message || 'Evaluation execution failed.'}</span>
          </div>
        )}
      </Card>

      {/* Persisted Run History */}
      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {activeTab === 'rag' ? 'RAG Evaluation Run History' : 'Agent Evaluation Run History'}
          </h2>
          <span className="text-xs text-slate-500">
            {filteredRuns.length} persisted run{filteredRuns.length === 1 ? '' : 's'}
          </span>
        </div>

        {runsQuery.isLoading ? (
          <p className="py-6 text-center text-sm text-slate-500">Loading evaluation runs...</p>
        ) : runsQuery.isError ? (
          <p className="py-6 text-center text-sm text-red-600">
            Failed to load project evaluations. Verify your project permissions.
          </p>
        ) : filteredRuns.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            No persisted {activeTab === 'rag' ? 'RAG' : 'Agent'} evaluation runs for this project yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
                  <th className="py-2 pr-4">Dataset</th>
                  <th className="py-2 pr-4">Mode &amp; Provider</th>
                  <th className="py-2 pr-4">Key Metrics</th>
                  <th className="py-2 pr-4">Threshold Gate</th>
                  <th className="py-2 pr-4">Compare</th>
                  <th className="py-2 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRuns.map((run) => (
                  <tr key={run.id} className="align-top">
                    <td className="py-3 pr-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {run.dataset_id}
                      </div>
                      <div className="text-xs text-slate-500">
                        v{run.dataset_version} &middot; {new Date(run.created_at).toLocaleString()}
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <ModeBadge mode={run.execution_mode} isSimulated={run.is_simulated} />
                      <div className="mt-1 text-xs text-slate-500">
                        {run.provider_name} / {run.model_name}
                      </div>
                    </td>
                    <td className="py-3 pr-4">{renderMetricsSummary(run)}</td>
                    <td className="py-3 pr-4">
                      {run.passed ? (
                        <Badge variant="success">
                          <CheckCircle2 className="mr-1 inline h-3 w-3" />
                          PASSED
                        </Badge>
                      ) : (
                        <Badge variant="danger">
                          <XCircle className="mr-1 inline h-3 w-3" />
                          FAILED
                        </Badge>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex flex-col gap-1 text-xs">
                        <button
                          type="button"
                          onClick={() => setBaselineId(run.id)}
                          className={`rounded px-2 py-0.5 text-left ${
                            baselineId === run.id
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {baselineId === run.id ? 'Baseline ✓' : 'Set Baseline'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCandidateId(run.id)}
                          className={`rounded px-2 py-0.5 text-left ${
                            candidateId === run.id
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {candidateId === run.id ? 'Candidate ✓' : 'Set Candidate'}
                        </button>
                      </div>
                    </td>
                    <td className="py-3 text-right">
                      <Link
                        to={`/evaluations/${run.id}`}
                        className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        Inspect Report
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Baseline vs Candidate Comparison */}
      <Card className="p-5">
        <div className="mb-4 flex items-center gap-2">
          <GitCompare className="h-5 w-5 text-indigo-500" />
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Baseline vs. Candidate Comparison
          </h2>
        </div>

        {!baselineId || !candidateId ? (
          <p className="text-sm text-slate-500">
            Select a Baseline run and a Candidate run from the table above to compare metrics.
          </p>
        ) : compareQuery.isLoading ? (
          <p className="text-sm text-slate-500">Computing comparison deltas...</p>
        ) : compareQuery.isError ? (
          <p className="text-sm text-red-600">Failed to compare selected evaluation runs.</p>
        ) : compareQuery.data ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3 text-xs">
              <Badge variant="success">
                Improved: {compareQuery.data.improved_metrics.length}
              </Badge>
              <Badge variant="danger">
                Regressed: {compareQuery.data.regressed_metrics.length}
              </Badge>
              <Badge variant="default">
                Unchanged: {compareQuery.data.unchanged_metrics.length}
              </Badge>
            </div>

            {comparisonChartData.length > 0 && (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparisonChartData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="metric" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 1]} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="baseline" name="Baseline" fill="#6366f1" />
                    <Bar dataKey="candidate" name="Candidate" fill="#10b981" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        ) : null}
      </Card>

      {/* Explicit Confirmation Dialog */}
      <Dialog
        open={confirmOpen}
        onClose={() => !runMutation.isPending && setConfirmOpen(false)}
        title="Confirm Evaluation Benchmark Execution"
      >
        <div className="space-y-4 text-sm text-slate-600 dark:text-slate-300">
          <p>
            You are about to execute a{' '}
            <strong>{activeTab === 'rag' ? 'RAG' : 'Multi-Agent'}</strong> evaluation benchmark on
            dataset <code>{selectedDatasetId}</code> in{' '}
            <strong>{executionMode.toUpperCase()}</strong> mode.
          </p>
          {executionMode === 'live_provider' && (
            <p className="rounded bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
              Live provider mode will fail with 503 if no live LLM provider is configured; it will
              never silently fall back to mock execution.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => setConfirmOpen(false)}
              disabled={runMutation.isPending}
            >
              Cancel
            </Button>
            <Button onClick={() => runMutation.mutate()} disabled={runMutation.isPending}>
              <BarChart3 className="mr-1.5 h-4 w-4" />
              {runMutation.isPending ? 'Running...' : 'Confirm & Execute'}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
