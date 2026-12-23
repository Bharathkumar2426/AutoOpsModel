"""router.py - Aggregates API v1 Route Handlers.

AutoOps AI - Phase 9: System Integration & Web Platform (Subphase 9.1)
"""

from fastapi import APIRouter
from .approvals import router as approvals_router
from .audit import router as audit_router
from .auth import router as auth_router
from .autopilot import router as autopilot_router
from .evaluations import router as evaluations_router
from .github import router as github_router
from .health import router as health_router
from .intelligence import router as intelligence_router
from .log_perf import router as log_perf_router
from .memberships import router as memberships_router
from .monitoring import router as monitoring_router
from .projects import router as projects_router
from .remediations import router as remediations_router
from .reports import router as reports_router
from .status import router as status_router
from .tasks import router as tasks_router
from .websites import router as websites_router

api_v1_router = APIRouter(prefix="/v1")

api_v1_router.include_router(health_router, tags=["Health"])
api_v1_router.include_router(status_router, tags=["Status"])
api_v1_router.include_router(auth_router, tags=["Authentication"])
api_v1_router.include_router(memberships_router, tags=["Authorization"])
api_v1_router.include_router(projects_router, tags=["Projects & Workspaces"])
api_v1_router.include_router(tasks_router, tags=["Engineering Tasks & Runs"])
api_v1_router.include_router(reports_router, tags=["Investigation Reports"])
api_v1_router.include_router(approvals_router, tags=["Approvals & Actions"])
api_v1_router.include_router(audit_router, tags=["Audit Trail"])
api_v1_router.include_router(evaluations_router, tags=["AI Evaluation"])
api_v1_router.include_router(intelligence_router, tags=["Operational Intelligence"])
api_v1_router.include_router(github_router, tags=["GitHub & Repository Ingestion"])
api_v1_router.include_router(websites_router, tags=["Website URL Analysis & Discovery"])
api_v1_router.include_router(monitoring_router, tags=["Continuous Monitoring & Observability"])
api_v1_router.include_router(log_perf_router, tags=["Log Intelligence & Performance Testing"])
api_v1_router.include_router(remediations_router, tags=["Autonomous Code Remediation"])
api_v1_router.include_router(autopilot_router, tags=["Autopilot & Unified Intelligence"])
