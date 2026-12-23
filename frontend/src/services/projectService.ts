import type {
  ProjectCreateRequest,
  ProjectMemberResponse,
  ProjectResponse,
  ProjectUpdateRequest,
  WorkspaceCreateRequest,
  WorkspaceResponse,
} from '@/types/workflow';
import { apiClient } from './apiClient';

export const projectService = {
  async listProjects(params?: { limit?: number; offset?: number }): Promise<ProjectResponse[]> {
    const res = await apiClient.get<ProjectResponse[]>('/api/v1/projects', { params });
    return res.data;
  },

  async getProject(projectId: string): Promise<ProjectResponse> {
    const res = await apiClient.get<ProjectResponse>(`/api/v1/projects/${projectId}`);
    return res.data;
  },

  async createProject(payload: ProjectCreateRequest): Promise<ProjectResponse> {
    const res = await apiClient.post<ProjectResponse>('/api/v1/projects', payload);
    return res.data;
  },

  async updateProject(projectId: string, payload: ProjectUpdateRequest): Promise<ProjectResponse> {
    const res = await apiClient.patch<ProjectResponse>(`/api/v1/projects/${projectId}`, payload);
    return res.data;
  },

  async deleteProject(projectId: string): Promise<{ deleted: boolean; project_id: string }> {
    const res = await apiClient.delete<{ deleted: boolean; project_id: string }>(
      `/api/v1/projects/${projectId}`,
    );
    return res.data;
  },

  async listWorkspaces(
    projectId: string,
    params?: { limit?: number; offset?: number },
  ): Promise<WorkspaceResponse[]> {
    const res = await apiClient.get<WorkspaceResponse[]>(
      `/api/v1/projects/${projectId}/workspaces`,
      { params },
    );
    return res.data;
  },

  async getWorkspace(workspaceId: string): Promise<WorkspaceResponse> {
    const res = await apiClient.get<WorkspaceResponse>(`/api/v1/workspaces/${workspaceId}`);
    return res.data;
  },

  async createWorkspace(
    projectId: string,
    payload: WorkspaceCreateRequest,
  ): Promise<WorkspaceResponse> {
    const res = await apiClient.post<WorkspaceResponse>(
      `/api/v1/projects/${projectId}/workspaces`,
      payload,
    );
    return res.data;
  },

  async listMembers(projectId: string): Promise<ProjectMemberResponse[]> {
    const res = await apiClient.get<ProjectMemberResponse[]>(
      `/api/v1/projects/${projectId}/members`,
    );
    return res.data;
  },
};
