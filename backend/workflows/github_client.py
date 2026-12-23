"""github_client.py - Bounded, Safe GitHub REST API Client.

AutoOps AI - Phase 13: Product & Feature Expansion (Subphase 13.1)

Provides read-only GitHub REST API v3 access with:
- Pluggable HTTP transport for deterministic unit/integration testing.
- Strict timeout enforcement and safe error classification.
- Rate-limit detection (X-RateLimit-Remaining / Retry-After).
- Zero secret/token leakage in exceptions or logs.
"""

import base64
import json
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen


class GitHubClientError(Exception):
    """Base error for GitHub API interactions."""


class GitHubAuthError(GitHubClientError):
    """Raised on 401 invalid, expired, or revoked GitHub credentials."""


class GitHubPermissionError(GitHubClientError):
    """Raised on 403 insufficient repository permissions."""


class GitHubRateLimitError(GitHubClientError):
    """Raised when GitHub API rate limit is exceeded."""
    def __init__(self, message: str, retry_after: Optional[int] = None) -> None:
        super().__init__(message)
        self.retry_after = retry_after


class GitHubNotFoundError(GitHubClientError):
    """Raised on 404 repository, branch, or resource not found / inaccessible."""


class GitHubTransientError(GitHubClientError):
    """Raised on network timeouts or 5xx GitHub API failures."""


# Transport signature: (method, url, headers, timeout) -> (status_code, response_headers_dict, body_bytes)
GitHubTransport = Callable[[str, str, Dict[str, str], float], Tuple[int, Dict[str, str], bytes]]


def default_urllib_transport(
    method: str,
    url: str,
    headers: Dict[str, str],
    timeout: float,
) -> Tuple[int, Dict[str, str], bytes]:
    req = Request(url=url, method=method, headers=headers)
    try:
        with urlopen(req, timeout=timeout) as resp:
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            return resp.status, resp_headers, resp.read()
    except HTTPError as exc:
        resp_headers = {k.lower(): v for k, v in (exc.headers.items() if exc.headers else [])}
        body = exc.read() if hasattr(exc, "read") else b""
        return exc.code, resp_headers, body
    except (URLError, TimeoutError, OSError) as exc:
        raise GitHubTransientError(f"GitHub network/timeout error: {type(exc).__name__}") from exc


class GitHubClient:
    """Read-only GitHub REST API client."""

    def __init__(
        self,
        base_url: str = "https://api.github.com",
        timeout_seconds: float = 15.0,
        transport: Optional[GitHubTransport] = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds
        self._transport = transport or default_urllib_transport

    def _request_json(
        self,
        path: str,
        token: Optional[str] = None,
        params: Optional[Dict[str, Any]] = None,
    ) -> Tuple[Any, Dict[str, str]]:
        url = f"{self.base_url}{path}"
        if params:
            url = f"{url}?{urlencode(params)}"
        headers = {
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "AutoOps-AI-Platform/1.0",
        }
        if token and token.strip():
            headers["Authorization"] = f"Bearer {token.strip()}"
        status_code, resp_headers, raw_body = self._transport("GET", url, headers, self.timeout_seconds)

        if status_code == 401:
            raise GitHubAuthError("GitHub credentials are invalid, expired, or revoked.")
        if status_code == 403:
            remaining = resp_headers.get("x-ratelimit-remaining")
            retry_after_raw = resp_headers.get("retry-after")
            retry_after = int(retry_after_raw) if retry_after_raw and retry_after_raw.isdigit() else None
            if remaining == "0" or retry_after is not None:
                raise GitHubRateLimitError(
                    "GitHub API rate limit exceeded. Please retry later.",
                    retry_after=retry_after,
                )
            raise GitHubPermissionError(
                "GitHub token lacks required read-only permissions for this resource."
            )
        if status_code == 429:
            retry_after_raw = resp_headers.get("retry-after")
            retry_after = int(retry_after_raw) if retry_after_raw and retry_after_raw.isdigit() else None
            raise GitHubRateLimitError("GitHub API secondary rate limit exceeded.", retry_after=retry_after)
        if status_code == 404:
            raise GitHubNotFoundError("Requested GitHub repository, branch, or resource was not found.")
        if status_code >= 500:
            raise GitHubTransientError(f"GitHub upstream service error (HTTP {status_code}).")
        if status_code >= 400:
            raise GitHubClientError(f"GitHub API request failed (HTTP {status_code}).")

        try:
            data = json.loads(raw_body.decode("utf-8"))
        except Exception as exc:
            raise GitHubClientError("Invalid JSON response received from GitHub API.") from exc
        return data, resp_headers

    def get_authenticated_user(self, token: str) -> Dict[str, Any]:
        data, headers = self._request_json("/user", token)
        scopes_raw = headers.get("x-oauth-scopes", "")
        scopes = [s.strip() for s in scopes_raw.split(",") if s.strip()] if scopes_raw else []
        return {
            "github_user_id": str(data.get("id", "")),
            "github_login": str(data.get("login", "")),
            "scopes": scopes,
        }

    def list_repositories(
        self,
        token: str,
        page: int = 1,
        per_page: int = 30,
        search: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        data, _ = self._request_json(
            "/user/repos",
            token,
            params={
                "affiliation": "owner,collaborator,organization_member",
                "sort": "updated",
                "page": page,
                "per_page": per_page,
            },
        )
        repos = data if isinstance(data, list) else []
        q = search.strip().lower() if search and search.strip() else None
        results: List[Dict[str, Any]] = []
        for r in repos:
            full_name = str(r.get("full_name", ""))
            desc = str(r.get("description") or "")
            if q and q not in full_name.lower() and q not in desc.lower():
                continue
            owner_obj = r.get("owner") or {}
            results.append({
                "github_repo_id": int(r.get("id", 0)),
                "full_name": full_name,
                "owner": str(owner_obj.get("login") or full_name.split("/")[0]),
                "name": str(r.get("name") or full_name.split("/")[-1]),
                "default_branch": str(r.get("default_branch") or "main"),
                "is_private": bool(r.get("private", False)),
                "html_url": r.get("html_url"),
                "description": r.get("description"),
                "language": r.get("language"),
                "size_kb": int(r.get("size", 0)),
            })
        return results

    def get_repository(self, token: Optional[str], owner: str, repo: str) -> Dict[str, Any]:
        safe_owner = quote(owner, safe="")
        safe_repo = quote(repo, safe="")
        r, _ = self._request_json(f"/repos/{safe_owner}/{safe_repo}", token)
        owner_obj = r.get("owner") or {}
        return {
            "github_repo_id": int(r.get("id", 0)),
            "full_name": str(r.get("full_name", f"{owner}/{repo}")),
            "owner": str(owner_obj.get("login") or owner),
            "name": str(r.get("name") or repo),
            "default_branch": str(r.get("default_branch") or "main"),
            "is_private": bool(r.get("private", False)),
            "html_url": r.get("html_url"),
            "description": r.get("description"),
            "language": r.get("language"),
            "size_kb": int(r.get("size", 0)),
        }

    def list_branches(
        self,
        token: Optional[str],
        owner: str,
        repo: str,
        page: int = 1,
        per_page: int = 50,
    ) -> List[Dict[str, Any]]:
        safe_owner = quote(owner, safe="")
        safe_repo = quote(repo, safe="")
        data, _ = self._request_json(
            f"/repos/{safe_owner}/{safe_repo}/branches",
            token,
            params={"page": page, "per_page": per_page},
        )
        branches = data if isinstance(data, list) else []
        return [
            {
                "name": str(b.get("name", "")),
                "commit_sha": str((b.get("commit") or {}).get("sha", "")),
                "protected": bool(b.get("protected", False)),
            }
            for b in branches
            if b.get("name")
        ]

    def get_branch_tree(
        self,
        token: Optional[str],
        owner: str,
        repo: str,
        branch: str,
    ) -> Tuple[str, List[Dict[str, Any]], bool]:
        """Returns (commit_sha, tree_entries, truncated)."""
        safe_owner = quote(owner, safe="")
        safe_repo = quote(repo, safe="")
        safe_branch = quote(branch, safe="")
        branch_data, _ = self._request_json(
            f"/repos/{safe_owner}/{safe_repo}/branches/{safe_branch}",
            token,
        )
        commit_sha = str(((branch_data.get("commit") or {}).get("sha")) or "")
        if not commit_sha:
            raise GitHubNotFoundError(f"Could not resolve commit SHA for branch '{branch}'.")

        tree_data, _ = self._request_json(
            f"/repos/{safe_owner}/{safe_repo}/git/trees/{commit_sha}",
            token,
            params={"recursive": "1"},
        )
        entries = tree_data.get("tree") if isinstance(tree_data, dict) else []
        truncated = bool(tree_data.get("truncated", False)) if isinstance(tree_data, dict) else False
        return commit_sha, list(entries or []), truncated

    def get_blob_text(self, token: Optional[str], owner: str, repo: str, blob_sha: str) -> Optional[str]:
        """Fetches a Git blob and decodes UTF-8 text; returns None for binary files."""
        safe_owner = quote(owner, safe="")
        safe_repo = quote(repo, safe="")
        safe_sha = quote(blob_sha, safe="")
        data, _ = self._request_json(f"/repos/{safe_owner}/{safe_repo}/git/blobs/{safe_sha}", token)
        if data.get("encoding") == "base64":
            raw_b64 = str(data.get("content") or "").replace("\n", "")
            raw_bytes = base64.b64decode(raw_b64)
            if b"\x00" in raw_bytes[:1024]:
                return None  # Binary file
            try:
                return raw_bytes.decode("utf-8")
            except UnicodeDecodeError:
                return None
        content = data.get("content")
        return str(content) if isinstance(content, str) else None
