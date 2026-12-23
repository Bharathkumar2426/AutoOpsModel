export type EvaluationExecutionMode = 'mock' | 'simulated' | 'live_provider';
export type RagRetrievalStrategy = 'semantic' | 'keyword' | 'hybrid';

export interface RagDatasetSummary {
  dataset_id: string;
  version: string;
  name: string;
  description: string;
  document_count: number;
  case_count: number;
}

export interface AgentDatasetSummary {
  dataset_id: string;
  version: string;
  description: string;
  total_scenarios: number;
  categories: Record<string, number>;
}

export interface RagEvaluationCreateRequest {
  dataset_id: string;
  strategy: RagRetrievalStrategy;
  top_k: number;
  execution_mode: EvaluationExecutionMode;
  provider?: string | null;
  model?: string | null;
}

export interface AgentEvaluationCreateRequest {
  dataset_id: string;
  execution_mode: EvaluationExecutionMode;
  provider_name?: string | null;
  model_name?: string | null;
  max_tool_executions_per_run?: number;
  max_retries?: number;
}

export interface EvaluationRunResponse {
  id: string;
  project_id: string;
  created_by_user_id: string;
  dataset_id: string;
  dataset_version: string;
  execution_mode: string;
  is_simulated: boolean;
  provider_name: string;
  model_name: string;
  status: string;
  passed: boolean;
  config_json: Record<string, unknown>;
  aggregate_metrics: Record<string, unknown>;
  report_json: Record<string, unknown>;
  error_info: string | null;
  created_at: string;
}

export interface MetricDeltaEntry {
  baseline: number;
  candidate: number;
  delta: number;
  status: 'improved' | 'regressed' | 'unchanged';
}

export interface EvaluationComparisonResponse {
  baseline_run_id: string;
  candidate_run_id: string;
  baseline_dataset?: string;
  candidate_dataset?: string;
  metric_deltas: Record<string, MetricDeltaEntry>;
  improved_metrics: string[];
  regressed_metrics: string[];
  unchanged_metrics: string[];
}
