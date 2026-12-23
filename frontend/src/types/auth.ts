export type PlatformRole = 'admin' | 'project_owner' | 'developer' | 'viewer';

export interface UserResponse {
  id: string;
  email: string;
  display_name: string;
  role: PlatformRole | string;
  is_active: boolean;
  created_at: string;
  last_login_at?: string | null;
}

export interface RegisterRequest {
  email: string;
  display_name: string;
  password: string;
  mobile_number?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface TokenPairResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: UserResponse;
}

export interface RefreshTokenRequest {
  refresh_token: string;
}

export interface LogoutRequest {
  refresh_token?: string | null;
}

export interface LogoutResponse {
  message: string;
}
