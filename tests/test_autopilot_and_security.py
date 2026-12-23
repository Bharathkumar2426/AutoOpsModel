"""test_autopilot_and_security.py - Tests for Autopilot, SecurityScanner, Architecture Tree, Copilot & Unified Report."""

from pathlib import Path
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.config import BackendSettings
from backend.db.base import Base
from backend.workflows.security_scanner import SecurityScanner


def _make_client(tmp_path: Path) -> TestClient:
    db_file = tmp_path / "test_autopilot.db"
    settings = BackendSettings(
        environment="testing",
        database_url=f"sqlite:///{db_file.as_posix()}",
        rag_index_root=str(tmp_path / "rag_indexes"),
        monitoring_enabled=False,
    )
    app = create_app(settings=settings)
    Base.metadata.create_all(bind=app.state.db_manager.engine)
    return TestClient(app)


def _register_and_login(client: TestClient) -> dict:
    client.post(
        "/api/v1/auth/register",
        json={
            "email": "autopilot@example.com",
            "password": "StrongPassword123!",
            "display_name": "Autopilot User",
        },
    )
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": "autopilot@example.com", "password": "StrongPassword123!"},
    )
    assert resp.status_code == 200
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_security_scanner_detects_workspace_issues(tmp_path: Path) -> None:
    ws = tmp_path / "ws"
    ws.mkdir()
    (ws / "bad.py").write_text(
        'API_KEY = "sk_live_1234567890abcdef"\n'
        'DEBUG = True\n'
        'eval("1+1")\n',
        encoding="utf-8",
    )
    res = SecurityScanner().run_audit(project_id="p1", workspace_root=ws)
    assert res.score < 100
    assert res.grade in ("B", "C", "D", "F")
    ids = {f.id for f in res.findings}
    assert "SEC-SECRET-001" in ids
    assert "SEC-CFG-001" in ids
    assert "SEC-INJ-001" in ids
    assert all(f.if_unfixed_impact and f.after_fix_state and f.prevention_guideline for f in res.findings)


def test_autopilot_end_to_end_creates_project_tree_report_and_copilot(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.chdir(tmp_path)
    client = _make_client(tmp_path)
    headers = _register_and_login(client)

    proj_resp = client.post(
        "/api/v1/projects",
        json={"name": "Demo AutoOps Site", "description": "Test project"},
        headers=headers,
    )
    assert proj_resp.status_code == 201
    project_id = proj_resp.json()["id"]

    sec_resp = client.get(f"/api/v1/projects/{project_id}/security-audit", headers=headers)
    assert sec_resp.status_code == 200
    assert "grade" in sec_resp.json()

    tree_resp = client.get(f"/api/v1/projects/{project_id}/architecture-tree", headers=headers)
    assert tree_resp.status_code == 200
    tree_data = tree_resp.json()
    assert tree_data["project_id"] == project_id
    assert len(tree_data["nodes"]) >= 1

    cop_resp = client.post(
        f"/api/v1/projects/{project_id}/copilot/ask",
        json={"question": "What is the security status?"},
        headers=headers,
    )
    assert cop_resp.status_code == 200
    assert "Security Posture" in cop_resp.json()["answer"]

    rep_resp = client.get(f"/api/v1/projects/{project_id}/unified-report", headers=headers)
    assert rep_resp.status_code == 200
    assert "AutoOps Unified Intelligence Report" in rep_resp.json()["markdown"]
