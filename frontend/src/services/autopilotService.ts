import { apiClient } from './apiClient';
import type {
  ArchitectureTreeResponse,
  AutopilotLaunchResult,
  CopilotResponse,
  SecurityAuditResult,
  UnifiedReportResponse,
  WorkspaceFilesResponse,
} from '@/types/autopilot';

export const autopilotService = {
  async launchAutopilot(payload: {
    project_id?: string;
    project_name?: string;
    website_url?: string;
    github_repo_url?: string;
    auto_propose_fix?: boolean;
  }): Promise<AutopilotLaunchResult> {
    const { data } = await apiClient.post<AutopilotLaunchResult>('/api/v1/autopilot/launch', payload, {
      timeout: 60000,
    });
    return data;
  },

  async getArchitectureTree(projectId: string): Promise<ArchitectureTreeResponse> {
    const { data } = await apiClient.get<ArchitectureTreeResponse>(
      `/api/v1/projects/${projectId}/architecture-tree`,
    );
    return data;
  },

  async getSecurityAudit(projectId: string): Promise<SecurityAuditResult> {
    const { data } = await apiClient.get<SecurityAuditResult>(
      `/api/v1/projects/${projectId}/security-audit`,
    );
    return data;
  },

  async askCopilot(projectId: string, question: string): Promise<CopilotResponse> {
    const { data } = await apiClient.post<CopilotResponse>(
      `/api/v1/projects/${projectId}/copilot/ask`,
      { question },
    );
    return data;
  },

  async getUnifiedReport(projectId: string): Promise<UnifiedReportResponse> {
    const { data } = await apiClient.get<UnifiedReportResponse>(
      `/api/v1/projects/${projectId}/unified-report`,
    );
    return data;
  },

  async getWorkspaceFiles(projectId: string, filePath?: string): Promise<WorkspaceFilesResponse> {
    const { data } = await apiClient.get<WorkspaceFilesResponse>(
      `/api/v1/projects/${projectId}/workspace-files`,
      { params: filePath ? { path: filePath } : undefined },
    );
    return data;
  },
};
