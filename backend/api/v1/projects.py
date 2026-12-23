"""projects.py - Project and Workspace Management Endpoints.

AutoOps AI - Phase 9: System Integration & Web Platform (Subphase 9.4)
"""

from typing import List
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ...db.exceptions import DuplicateEntityError, EntityNotFoundError, PersistenceValidationError
from ...db.models import Project, ProjectMember, User
from ...db.services.auth_service import AuthorizationService
from ...db.services.platform_service import EngineeringPersistenceService
from ...dependencies import get_db, get_persistence_service
from ...schemas.workflow import (
    ProjectCreateRequest,
    ProjectResponse,
    ProjectUpdateRequest,
    WorkspaceCreateRequest,
    WorkspaceResponse,
)
from ...security.dependencies import (
    get_authorization_service,
    get_current_user,
    require_platform_permission,
)
from ...security.exceptions import AuthorizationError
from ...security.rbac import Permission, PlatformRole

router = APIRouter()


@router.post(
    "/projects",
    response_model=ProjectResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Project",
    description="Creates a new engineering project owned by the authenticated user.",
)
def create_project(
    payload: ProjectCreateRequest,
    current_user: User = Depends(require_platform_permission(Permission.CREATE_PROJECT)),
    persistence: EngineeringPersistenceService = Depends(get_persistence_service),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    try:
        project = persistence.create_project(
            name=payload.name,
            owner_user_id=current_user.id,
            description=payload.description,
            repository_url=payload.repository_url,
            actor_reference=current_user.id,
        )
        db.commit()
        return ProjectResponse.model_validate(project)
    except DuplicateEntityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except PersistenceValidationError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get(
    "/projects",
    response_model=List[ProjectResponse],
    status_code=status.HTTP_200_OK,
    summary="List Authorized Projects",
    description="Lists projects owned by or shared with the authenticated user (or all for Admin).",
)
def list_projects(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[ProjectResponse]:
    if current_user.role == PlatformRole.ADMIN.value:
        stmt = select(Project).order_by(Project.created_at.desc()).offset(offset).limit(limit)
    else:
        member_project_ids = select(ProjectMember.project_id).where(ProjectMember.user_id == current_user.id)
        stmt = (
            select(Project)
            .where(or_(Project.owner_user_id == current_user.id, Project.id.in_(member_project_ids)))
            .order_by(Project.created_at.desc())
            .offset(offset)
            .limit(limit)
        )
    projects = list(db.scalars(stmt).all())
    return [ProjectResponse.model_validate(p) for p in projects]


@router.get(
    "/projects/{project_id}",
    response_model=ProjectResponse,
    status_code=status.HTTP_200_OK,
    summary="Get Project Details",
)
def get_project(
    project_id: str,
    current_user: User = Depends(get_current_user),
    authz: AuthorizationService = Depends(get_authorization_service),
) -> ProjectResponse:
    try:
        project = authz.verify_project_access(current_user, project_id, Permission.PROJECT_READ)
        return ProjectResponse.model_validate(project)
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.patch(
    "/projects/{project_id}",
    response_model=ProjectResponse,
    status_code=status.HTTP_200_OK,
    summary="Update Project Metadata",
)
def update_project(
    project_id: str,
    payload: ProjectUpdateRequest,
    current_user: User = Depends(get_current_user),
    authz: AuthorizationService = Depends(get_authorization_service),
    persistence: EngineeringPersistenceService = Depends(get_persistence_service),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    try:
        project = authz.verify_project_access(current_user, project_id, Permission.PROJECT_MANAGE)
        if payload.name is not None:
            project.name = payload.name
        if payload.description is not None:
            project.description = payload.description
        if payload.repository_url is not None:
            project.repository_url = payload.repository_url
        if payload.status is not None:
            project.status = payload.status
        persistence.projects.flush()
        persistence.audits.record_event(
            project_id=project.id,
            actor_reference=current_user.id,
            action="project.updated",
            resource_type="project",
            resource_id=project.id,
            event_details={"status": project.status},
        )
        db.commit()
        return ProjectResponse.model_validate(project)
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except DuplicateEntityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except PersistenceValidationError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.delete(
    "/projects/{project_id}",
    status_code=status.HTTP_200_OK,
    summary="Delete Project",
)
def delete_project(
    project_id: str,
    current_user: User = Depends(get_current_user),
    authz: AuthorizationService = Depends(get_authorization_service),
    persistence: EngineeringPersistenceService = Depends(get_persistence_service),
    db: Session = Depends(get_db),
) -> dict:
    try:
        project = authz.verify_project_access(current_user, project_id, Permission.PROJECT_MANAGE)
        project_name = project.name
        persistence.audits.record_event(
            actor_reference=current_user.id,
            action="project.deleted",
            resource_type="project",
            resource_id=project_id,
            event_details={"name": project_name},
        )
        db.delete(project)
        db.commit()
        return {"deleted": True, "project_id": project_id, "name": project_name}
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post(
    "/projects/{project_id}/workspaces",
    response_model=WorkspaceResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Project Workspace",
)
def create_workspace(
    project_id: str,
    payload: WorkspaceCreateRequest,
    current_user: User = Depends(get_current_user),
    authz: AuthorizationService = Depends(get_authorization_service),
    persistence: EngineeringPersistenceService = Depends(get_persistence_service),
    db: Session = Depends(get_db),
) -> WorkspaceResponse:
    try:
        authz.verify_project_access(current_user, project_id, Permission.WORKSPACE_MANAGE)
        workspace = persistence.create_workspace(
            project_id=project_id,
            name=payload.name,
            description=payload.description,
            configuration=payload.configuration,
            actor_reference=current_user.id,
        )
        db.commit()
        return WorkspaceResponse.model_validate(workspace)
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except DuplicateEntityError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except PersistenceValidationError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get(
    "/projects/{project_id}/workspaces",
    response_model=List[WorkspaceResponse],
    status_code=status.HTTP_200_OK,
    summary="List Project Workspaces",
)
def list_workspaces(
    project_id: str,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    authz: AuthorizationService = Depends(get_authorization_service),
    persistence: EngineeringPersistenceService = Depends(get_persistence_service),
) -> List[WorkspaceResponse]:
    try:
        authz.verify_project_access(current_user, project_id, Permission.PROJECT_READ)
        workspaces = persistence.workspaces.list_by_project(project_id, limit=limit, offset=offset)
        return [WorkspaceResponse.model_validate(ws) for ws in workspaces]
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get(
    "/workspaces/{workspace_id}",
    response_model=WorkspaceResponse,
    status_code=status.HTTP_200_OK,
    summary="Get Workspace Details",
)
def get_workspace(
    workspace_id: str,
    current_user: User = Depends(get_current_user),
    authz: AuthorizationService = Depends(get_authorization_service),
) -> WorkspaceResponse:
    try:
        ws = authz.verify_workspace_access(current_user, workspace_id, Permission.PROJECT_READ)
        return WorkspaceResponse.model_validate(ws)
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
