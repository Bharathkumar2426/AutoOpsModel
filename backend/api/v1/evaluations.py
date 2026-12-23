"""evaluations.py - AI & RAG Evaluation Endpoints.

AutoOps AI - Phase 11: Evaluation, Optimization & Hardening (Subphase 11.1)
"""

import os
from pathlib import Path
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from evaluation import (
    AgentEvaluationConfig,
    AgentEvaluationEngine,
    AgentEvaluationThresholds,
    DatasetValidationError,
    EvaluationConfig,
    EvaluationEngine,
    EvaluationError,
    EvaluationProviderError,
    EvaluationThresholds,
    ExecutionMode,
    compare_agent_evaluation_runs,
    compare_evaluation_runs,
    get_agent_dataset,
    get_dataset,
    list_agent_datasets,
    list_datasets,
)
from llm.providers.manager import create_default_provider_manager
from rag.retrieval.models import RetrievalStrategy

from ...config import BackendSettings
from ...db.exceptions import EntityNotFoundError
from ...db.models import User
from ...db.repositories import AuditRepository, EvaluationRunRepository
from ...db.services.auth_service import AuthorizationService
from ...dependencies import get_app_settings, get_db
from ...schemas.workflow import (
    AgentEvaluationDatasetSummaryResponse,
    AgentEvaluationRunCreateRequest,
    EvaluationDatasetSummaryResponse,
    EvaluationRunCreateRequest,
    EvaluationRunResponse,
)
from ...security.dependencies import get_authorization_service, get_current_user
from ...security.exceptions import AuthorizationError
from ...security.rbac import Permission

router = APIRouter()


def _init_live_provider_manager(execution_mode: str, settings: BackendSettings):
    if execution_mode != "live_provider" or settings.environment == "testing":
        return None
    env_file = Path(".env")
    if env_file.is_file():
        for raw_line in env_file.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k = k.strip()
            v = v.strip().strip('"').strip("'")
            if k in {"GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "AUTOOPS_LLM_PROVIDER", "AUTOOPS_LLM_MODEL"} and v and not os.environ.get(k):
                os.environ[k] = v
    return create_default_provider_manager()


@router.get(
    "/evaluations/datasets",
    response_model=List[EvaluationDatasetSummaryResponse],
    status_code=status.HTTP_200_OK,
    summary="List Evaluation Datasets",
)
def list_evaluation_datasets(
    _current_user: User = Depends(get_current_user),
) -> List[EvaluationDatasetSummaryResponse]:
    return [
        EvaluationDatasetSummaryResponse(
            dataset_id=ds.dataset_id,
            version=ds.version,
            name=ds.name,
            description=ds.description,
            document_count=len(ds.documents),
            case_count=len(ds.cases),
        )
        for ds in list_datasets()
    ]


@router.post(
    "/projects/{project_id}/evaluations",
    response_model=EvaluationRunResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Run AI & RAG Evaluation Benchmark",
)
def run_project_evaluation(
    project_id: str,
    payload: EvaluationRunCreateRequest,
    current_user: User = Depends(get_current_user),
    authz: AuthorizationService = Depends(get_authorization_service),
    db: Session = Depends(get_db),
    settings: BackendSettings = Depends(get_app_settings),
) -> EvaluationRunResponse:
    try:
        authz.verify_project_access(current_user, project_id, Permission.AGENT_RUN_EXECUTE)
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    dataset = get_dataset(payload.dataset_id)
    if dataset is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Evaluation dataset '{payload.dataset_id}' not found.",
        )

    thresholds = EvaluationThresholds(**(payload.thresholds or {})) if payload.thresholds else EvaluationThresholds()
    provider_mgr = _init_live_provider_manager(payload.execution_mode, settings)
    effective_provider = (
        settings.default_llm_provider
        if (payload.execution_mode == "live_provider" and payload.provider == "mock")
        else payload.provider
    )
    cfg = EvaluationConfig(
        dataset_id=payload.dataset_id,
        strategy=RetrievalStrategy(payload.strategy),
        top_k=payload.top_k,
        execution_mode=ExecutionMode(payload.execution_mode),
        provider=effective_provider,
        model=payload.model,
        thresholds=thresholds,
    )

    engine = EvaluationEngine()
    try:
        report = engine.run_evaluation(dataset=dataset, config=cfg, provider_manager=provider_mgr)
    except EvaluationProviderError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except (DatasetValidationError, EvaluationError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    repo = EvaluationRunRepository(db)
    audits = AuditRepository(db)
    report_dict = report.to_dict()
    saved = repo.create_run(
        project_id=project_id,
        created_by_user_id=current_user.id,
        dataset_id=report.dataset_id,
        dataset_version=report.dataset_version,
        execution_mode=report.execution_mode,
        is_simulated=report.is_simulated,
        provider_name=report.provider_name,
        model_name=report.model_name,
        status="completed",
        passed=report.passed,
        config_json=report.config,
        aggregate_metrics=report_dict["aggregate_metrics"],
        report_json=report_dict,
    )
    audits.record_event(
        project_id=project_id,
        actor_reference=current_user.id,
        action="evaluation.executed",
        resource_type="evaluation_run",
        resource_id=saved.id,
        event_details={
            "dataset_id": saved.dataset_id,
            "execution_mode": saved.execution_mode,
            "is_simulated": saved.is_simulated,
            "passed": saved.passed,
        },
    )
    db.commit()
    return EvaluationRunResponse.model_validate(saved)


@router.get(
    "/projects/{project_id}/evaluations",
    response_model=List[EvaluationRunResponse],
    status_code=status.HTTP_200_OK,
    summary="List Project Evaluation History",
)
def list_project_evaluations(
    project_id: str,
    dataset_id: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    authz: AuthorizationService = Depends(get_authorization_service),
    db: Session = Depends(get_db),
) -> List[EvaluationRunResponse]:
    try:
        authz.verify_project_access(current_user, project_id, Permission.REPORT_VIEW)
        runs = EvaluationRunRepository(db).list_by_project(
            project_id=project_id,
            dataset_id=dataset_id,
            limit=limit,
            offset=offset,
        )
        return [EvaluationRunResponse.model_validate(r) for r in runs]
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get(
    "/projects/{project_id}/evaluations/compare",
    status_code=status.HTTP_200_OK,
    summary="Compare Two Evaluation Runs",
)
def compare_project_evaluations(
    project_id: str,
    baseline_id: str = Query(...),
    candidate_id: str = Query(...),
    current_user: User = Depends(get_current_user),
    authz: AuthorizationService = Depends(get_authorization_service),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    try:
        authz.verify_project_access(current_user, project_id, Permission.REPORT_VIEW)
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    repo = EvaluationRunRepository(db)
    baseline = repo.get_by_id(baseline_id)
    candidate = repo.get_by_id(candidate_id)
    if (
        baseline is None
        or candidate is None
        or baseline.project_id != project_id
        or candidate.project_id != project_id
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="One or both evaluation runs were not found in this project.",
        )

    return compare_evaluation_runs(baseline.report_json, candidate.report_json)


@router.get(
    "/evaluations/agent-datasets",
    response_model=List[AgentEvaluationDatasetSummaryResponse],
    status_code=status.HTTP_200_OK,
    summary="List Agent Evaluation Datasets",
)
def list_agent_evaluation_datasets(
    _current_user: User = Depends(get_current_user),
) -> List[AgentEvaluationDatasetSummaryResponse]:
    return [AgentEvaluationDatasetSummaryResponse(**ds) for ds in list_agent_datasets()]


@router.get(
    "/evaluations/{evaluation_id}",
    response_model=EvaluationRunResponse,
    status_code=status.HTTP_200_OK,
    summary="Get Evaluation Run Details",
)
def get_evaluation_run(
    evaluation_id: str,
    current_user: User = Depends(get_current_user),
    authz: AuthorizationService = Depends(get_authorization_service),
    db: Session = Depends(get_db),
) -> EvaluationRunResponse:
    run = EvaluationRunRepository(db).get_by_id(evaluation_id)
    if run is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Evaluation run '{evaluation_id}' not found.",
        )
    try:
        authz.verify_project_access(current_user, run.project_id, Permission.REPORT_VIEW)
        return EvaluationRunResponse.model_validate(run)
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


# ==============================================================================
# Phase 11.2 Agent Intelligence & Orchestration Evaluation Endpoints
# ==============================================================================

@router.post(
    "/projects/{project_id}/agent-evaluations",
    response_model=EvaluationRunResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Run Agent Intelligence & Orchestration Evaluation",
)
def run_project_agent_evaluation(
    project_id: str,
    payload: AgentEvaluationRunCreateRequest,
    current_user: User = Depends(get_current_user),
    authz: AuthorizationService = Depends(get_authorization_service),
    db: Session = Depends(get_db),
    settings: BackendSettings = Depends(get_app_settings),
) -> EvaluationRunResponse:
    try:
        authz.verify_project_access(current_user, project_id, Permission.AGENT_RUN_EXECUTE)
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    try:
        dataset = get_agent_dataset(payload.dataset_id)
    except DatasetValidationError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    thresholds = (
        AgentEvaluationThresholds(**payload.thresholds)
        if payload.thresholds
        else AgentEvaluationThresholds()
    )
    provider_mgr = _init_live_provider_manager(payload.execution_mode, settings)
    effective_provider_name = (
        settings.default_llm_provider
        if (payload.execution_mode == "live_provider" and not payload.provider_name)
        else payload.provider_name
    )
    cfg = AgentEvaluationConfig(
        dataset_id=payload.dataset_id,
        execution_mode=ExecutionMode(payload.execution_mode),
        provider_name=effective_provider_name,
        model_name=payload.model_name,
        max_tool_executions_per_run=payload.max_tool_executions_per_run,
        max_retries=payload.max_retries,
        thresholds=thresholds,
    )

    engine = AgentEvaluationEngine()
    try:
        report = engine.evaluate(dataset=dataset, config=cfg)
    except EvaluationProviderError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except (DatasetValidationError, EvaluationError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    repo = EvaluationRunRepository(db)
    audits = AuditRepository(db)
    report_dict = report.to_dict()
    saved = repo.create_run(
        project_id=project_id,
        created_by_user_id=current_user.id,
        dataset_id=report.dataset_id,
        dataset_version=report.dataset_version,
        execution_mode=report.execution_mode,
        is_simulated=report.is_simulated,
        provider_name=report.provider_name,
        model_name=report.model_name,
        status="completed",
        passed=report.passed,
        config_json=report.config,
        aggregate_metrics=report_dict["aggregate_metrics"],
        report_json=report_dict,
    )
    audits.record_event(
        project_id=project_id,
        actor_reference=current_user.id,
        action="agent_evaluation.executed",
        resource_type="evaluation_run",
        resource_id=saved.id,
        event_details={
            "dataset_id": saved.dataset_id,
            "execution_mode": saved.execution_mode,
            "is_simulated": saved.is_simulated,
            "passed": saved.passed,
        },
    )
    db.commit()
    return EvaluationRunResponse.model_validate(saved)


@router.get(
    "/projects/{project_id}/agent-evaluations/compare",
    status_code=status.HTTP_200_OK,
    summary="Compare Two Agent Evaluation Runs",
)
def compare_project_agent_evaluations(
    project_id: str,
    baseline_id: str = Query(...),
    candidate_id: str = Query(...),
    current_user: User = Depends(get_current_user),
    authz: AuthorizationService = Depends(get_authorization_service),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    try:
        authz.verify_project_access(current_user, project_id, Permission.REPORT_VIEW)
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except EntityNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    repo = EvaluationRunRepository(db)
    baseline = repo.get_by_id(baseline_id)
    candidate = repo.get_by_id(candidate_id)
    if (
        baseline is None
        or candidate is None
        or baseline.project_id != project_id
        or candidate.project_id != project_id
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="One or both agent evaluation runs were not found in this project.",
        )

    return compare_agent_evaluation_runs(baseline.report_json, candidate.report_json)
