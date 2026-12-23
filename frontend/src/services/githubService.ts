import type {
  ConnectedRepositoryResponse,
  GitHubAccessibleRepo,
  GitHubBranch,
  GitHubConnectionStatusResponse,
} from '@/types/github';
import { apiClient } from './apiClient';

export const githubService = {
  async getConnectionStatus(): Promise<GitHubConnectionStatusResponse> {
    const res = await apiClient.get<GitHubConnectionStatusResponse>('/api/v1/github/connection');
    return res.data;
  },

  async connectGitHub(
    accessToken: string,
    authType: 'fine_grained_pat' | 'pat' | 'oauth' = 'fine_grained_pat',
  ): Promise<GitHubConnectionStatusResponse> {
    const res = await apiClient.post<GitHubConnectionStatusResponse>(
      '/api/v1/github/connect',
      {
        access_token: accessToken,
        auth_type: authType,
      },
      { timeout: 30000 },
    );
    return res.data;
  },

  async disconnectGitHub(): Promise<{ disconnected: boolean; message: string }> {
    const res = await apiClient.delete<{ disconnected: boolean; message: string }>(
      '/api/v1/github/connection',
    );
    return res.data;
  },

  async listAccessibleRepos(params?: {
    page?: number;
    per_page?: number;
    search?: string;
  }): Promise<GitHubAccessibleRepo[]> {
    const res = await apiClient.get<GitHubAccessibleRepo[]>('/api/v1/github/repositories', {
      params,
      timeout: 30000,
    });
    return res.data;
  },

  async listRepoBranches(owner: string, repo: string): Promise<GitHubBranch[]> {
    const res = await apiClient.get<GitHubBranch[]>(
      `/api/v1/github/repositories/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`,
    );
    return res.data;
  },

  async listProjectRepos(projectId: string): Promise<ConnectedRepositoryResponse[]> {
    const res = await apiClient.get<ConnectedRepositoryResponse[]>(
      `/api/v1/projects/${projectId}/repositories`,
    );
    return res.data;
  },

  async connectRepoToProject(
    projectId: string,
    fullName: string,
    branch?: string,
  ): Promise<ConnectedRepositoryResponse> {
    const res = await apiClient.post<ConnectedRepositoryResponse>(
      `/api/v1/projects/${projectId}/repositories`,
      { full_name: fullName, branch },
    );
    return res.data;
  },

  async ingestProjectRepo(
    projectId: string,
    repositoryId: string,
    options?: { branch?: string; force_reindex?: boolean },
  ): Promise<ConnectedRepositoryResponse> {
    const res = await apiClient.post<ConnectedRepositoryResponse>(
      `/api/v1/projects/${projectId}/repositories/${repositoryId}/ingest`,
      options ?? {},
      { timeout: 60000 },
    );
    return res.data;
  },
};
