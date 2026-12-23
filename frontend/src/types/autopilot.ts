export interface SecurityFinding {
  id: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  category: string;
  title: string;
  description: string;
  location: string;
  remediation_hint: string;
  if_unfixed_impact: string;
  after_fix_state: string;
  prevention_guideline: string;
}

export interface HeaderCheck {
  header: string;
  present: boolean;
  value: string | null;
  status: 'pass' | 'warn' | 'fail';
  recommendation: string;
}

export interface SecurityAuditResult {
  project_id: string;
  score: number;
  grade: string;
  website_url: string | null;
  header_checks: HeaderCheck[];
  findings: SecurityFinding[];
  scanned_files: number;
  summary: string;
}

export interface AutopilotStep {
  step: string;
  status: 'completed' | 'failed' | 'skipped';
  detail: string;
}

export interface AutopilotLaunchResult {
  project_id: string;
  project_name: string;
  created_project: boolean;
  workspace_id: string;
  website_id: string | null;
  repository_id: string | null;
  perf_run_id: string | null;
  task_id: string;
  agent_run_id: string;
  report_id: string;
  remediation_id: string | null;
  discovered_pages: number;
  security_audit: SecurityAuditResult;
  steps: AutopilotStep[];
}

export interface ArchitectureNode {
  id: string;
  type: 'project' | 'website' | 'endpoint' | 'repository' | 'performance' | 'logs' | 'rca' | 'remediation';
  label: string;
  status: string;
  meta: Record<string, unknown>;
}

export interface ArchitectureEdge {
  source: string;
  target: string;
  label: string;
}

export interface ArchitectureTreeResponse {
  project_id: string;
  project_name: string;
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
}

export interface CopilotCitation {
  source: string;
  score: number;
  excerpt: string;
}

export interface CopilotResponse {
  project_id: string;
  question: string;
  answer: string;
  citations: CopilotCitation[];
}

export interface UnifiedReportResponse {
  project_id: string;
  project_name: string;
  generated_at: string;
  security: SecurityAuditResult;
  websites_count: number;
  repositories_count: number;
  latest_performance: {
    target_url: string;
    avg_latency_ms: number;
    p95_latency_ms: number;
    throughput_rps: number;
    error_rate: number;
  } | null;
  latest_rca: {
    id: string;
    title: string;
    summary: string;
    confidence_score: number;
  } | null;
  remediations_count: number;
  markdown: string;
}

export interface WorkspaceFileEntry {
  path: string;
  size_bytes: number;
}

export interface WorkspaceFilesResponse {
  project_id: string;
  workspace_root: string;
  files: WorkspaceFileEntry[];
  selected_path: string | null;
  selected_content: string | null;
}
