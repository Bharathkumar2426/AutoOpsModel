"""auth.py - Authentication & Project Membership Pydantic Schemas.

AutoOps AI - Phase 9: System Integration & Web Platform (Subphase 9.3)
"""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field

from ..security.rbac import ProjectRole


class RegisterRequest(BaseModel):
    """User registration payload (extra fields forbidden to prevent mass assignment)."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(..., min_length=3, max_length=255, description="User email address")
    display_name: str = Field(..., min_length=1, max_length=255, description="Display name")
    password: str = Field(..., min_length=1, max_length=128, description="Account password")
    mobile_number: Optional[str] = Field(default=None, max_length=32, description="Optional mobile number")


class ForgotPasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(..., min_length=3, max_length=255)


class ResetPasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(..., min_length=3, max_length=255)
    code: str = Field(..., min_length=4, max_length=12)
    new_password: str = Field(..., min_length=1, max_length=128)


class LoginRequest(BaseModel):
    """User login payload."""

    model_config = ConfigDict(extra="forbid")

    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)


class RefreshTokenRequest(BaseModel):
    """Refresh token rotation payload."""

    model_config = ConfigDict(extra="forbid")

    refresh_token: str = Field(..., min_length=16, max_length=512)


class LogoutRequest(BaseModel):
    """Logout payload (if refresh_token is omitted, revokes all sessions for the user)."""

    model_config = ConfigDict(extra="forbid")

    refresh_token: Optional[str] = Field(default=None, max_length=512)


class UserResponse(BaseModel):
    """Safe user representation (never exposes password hashes or tokens)."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    display_name: str
    role: str
    is_active: bool
    created_at: datetime
    last_login_at: Optional[datetime] = None


class TokenPairResponse(BaseModel):
    """JWT access + refresh token pair returned on login or refresh."""

    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserResponse


class LogoutResponse(BaseModel):
    """Logout confirmation response."""

    message: str


class ProjectMemberAssignRequest(BaseModel):
    """Payload for adding or updating a project member's role."""

    model_config = ConfigDict(extra="forbid")

    user_id: str = Field(..., min_length=1, max_length=36)
    role: ProjectRole = Field(default=ProjectRole.DEVELOPER)


class ProjectMemberResponse(BaseModel):
    """Project membership response."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    project_id: str
    user_id: str
    role: str
    created_at: datetime
