"""autopilot.py - Unified Autopilot, Security Audit, Project Tree, RAG Copilot & Unified Report API."""

from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ...config import BackendSettings
from ...db.exceptions import EntityNotFoundError, PersistenceValidationError
from ...db.models import User
from ...dependencies import get_app_settings, get_db
from ...security.dependencies import get_current_user
from ...security.exceptions import AuthorizationError
from ...workflows.autopilot_service import AutopilotService

router = APIRouter()


class AutopilotLaunchRequest(BaseModel):
    project_id: Optional[str] = None
    project_name: Optional[str] = Field(default=None, max_length=120)
    website_url: Optional[str] = Field(default=None, max_length=2048)
    github_repo_url: Optional[str] = Field(default=None, max_length=512)
    auto_propose_fix: bool = True


class CopilotAskRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)


def _handle_exc(exc: Exception) -> HTTPException:
    if isinstance(exc, AuthorizationError):
        return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    if isinstance(exc, EntityNotFoundError):
        return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    if isinstance(exc, PersistenceValidationError):
        return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Autopilot operation failed.")


@router.post(
    "/autopilot/launch",
    status_code=status.HTTP_201_CREATED,
    summary="Launch One-Click Full-Stack AutoOps Scan & Remediation",
)
def launch_autopilot(
    payload: AutopilotLaunchRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: BackendSettings = Depends(get_app_settings),
) -> Dict[str, Any]:
    try:
        return AutopilotService(db, settings).launch_autopilot(
            user=current_user,
            project_id=payload.project_id,
            project_name=payload.project_name,
            website_url=payload.website_url,
            github_repo_url=payload.github_repo_url,
            auto_propose_fix=payload.auto_propose_fix,
        )
    except Exception as exc:
        raise _handle_exc(exc) from exc


@router.get(
    "/projects/{project_id}/architecture-tree",
    summary="Get Connected Project Architecture & Telemetry Tree",
)
def get_project_architecture_tree(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: BackendSettings = Depends(get_app_settings),
) -> Dict[str, Any]:
    try:
        return AutopilotService(db, settings).get_architecture_tree(current_user, project_id)
    except Exception as exc:
        raise _handle_exc(exc) from exc


@router.get(
    "/projects/{project_id}/security-audit",
    summary="Run & Return Automated Security Threat Audit",
)
def get_project_security_audit(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: BackendSettings = Depends(get_app_settings),
) -> Dict[str, Any]:
    try:
        return AutopilotService(db, settings).run_security_audit(current_user, project_id)
    except Exception as exc:
        raise _handle_exc(exc) from exc


@router.get(
    "/projects/{project_id}/workspace-files",
    summary="List & Read Project Workspace Files for IDE Remediation Explorer",
)
def get_project_workspace_files(
    project_id: str,
    path: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: BackendSettings = Depends(get_app_settings),
) -> Dict[str, Any]:
    try:
        return AutopilotService(db, settings).list_workspace_files(current_user, project_id, file_path=path)
    except Exception as exc:
        raise _handle_exc(exc) from exc


@router.post(
    "/projects/{project_id}/copilot/ask",
    summary="Ask Project-Scoped RAG Copilot",
)
def ask_project_copilot(
    project_id: str,
    payload: CopilotAskRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: BackendSettings = Depends(get_app_settings),
) -> Dict[str, Any]:
    try:
        return AutopilotService(db, settings).ask_copilot(current_user, project_id, payload.question)
    except Exception as exc:
        raise _handle_exc(exc) from exc


@router.get(
    "/projects/{project_id}/unified-report",
    summary="Generate Unified Executive Intelligence Report",
)
def get_unified_report(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: BackendSettings = Depends(get_app_settings),
) -> Dict[str, Any]:
    try:
        return AutopilotService(db, settings).get_unified_report(current_user, project_id)
    except Exception as exc:
        raise _handle_exc(exc) from exc
