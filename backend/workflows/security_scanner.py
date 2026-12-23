"""security_scanner.py - Automated Website & Codebase Security Threat Scanner.

Performs SSRF-safe HTTP security header / TLS / CORS checks on registered websites
and static vulnerability / secret-exposure scans on project workspace files.
Every finding includes visual before/after debugging impact and prevention guidelines.
"""

from dataclasses import asdict, dataclass, field
from pathlib import Path
import re
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

from .website_security import (
    DNSResolver,
    SSRFBlockedError,
    URLValidationError,
    WebsiteFetchError,
    WebsiteTransport,
    safe_http_fetch,
)


@dataclass
class SecurityFinding:
    id: str
    severity: str  # critical | high | medium | low
    category: str  # transport | headers | secrets | injection | configuration
    title: str
    description: str
    location: str
    remediation_hint: str
    if_unfixed_impact: str
    after_fix_state: str
    prevention_guideline: str


@dataclass
class HeaderCheck:
    header: str
    present: bool
    value: Optional[str]
    status: str  # pass | warn | fail
    recommendation: str


@dataclass
class SecurityAuditResult:
    project_id: str
    score: int
    grade: str
    website_url: Optional[str]
    header_checks: List[HeaderCheck] = field(default_factory=list)
    findings: List[SecurityFinding] = field(default_factory=list)
    scanned_files: int = 0
    summary: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return {
            "project_id": self.project_id,
            "score": self.score,
            "grade": self.grade,
            "website_url": self.website_url,
            "header_checks": [asdict(h) for h in self.header_checks],
            "findings": [asdict(f) for f in self.findings],
            "scanned_files": self.scanned_files,
            "summary": self.summary,
        }


_CODE_RULES: List[Dict[str, Any]] = [
    {
        "id": "SEC-SECRET-001",
        "severity": "critical",
        "category": "secrets",
        "title": "Potential hardcoded secret or API key",
        "pattern": re.compile(
            r"""(?:api[_-]?key|secret[_-]?key|access[_-]?token|password|private[_-]?key)\s*[:=]\s*["'][A-Za-z0-9_\-\/+]{12,}["']""",
            re.IGNORECASE,
        ),
        "description": "A literal credential or API secret appears hardcoded in source code.",
        "remediation_hint": "Move the credential to an environment variable (os.environ / process.env) and rotate the exposed key.",
        "if_unfixed_impact": "Anyone with read access to the repository or client bundle can extract the secret and compromise external services.",
        "after_fix_state": "Credentials are loaded dynamically from runtime environment/secret manager with zero plaintext secrets in git history.",
        "prevention_guideline": "Use .env files excluded via .gitignore and enable pre-commit secret scanning.",
    },
    {
        "id": "SEC-INJ-001",
        "severity": "high",
        "category": "injection",
        "title": "Dynamic code execution via eval() or exec()",
        "pattern": re.compile(r"\b(?:eval|exec)\s*\("),
        "description": "Use of eval() or exec() can allow arbitrary code execution if any part of the input is user-controlled.",
        "remediation_hint": "Replace eval()/exec() with ast.literal_eval(), JSON.parse(), or an explicit dispatch table.",
        "if_unfixed_impact": "Attackers can inject malicious payloads to execute arbitrary commands on the server or browser.",
        "after_fix_state": "Only safe, structured data parsing or allowlisted operations are permitted.",
        "prevention_guideline": "Ban eval/exec in ESLint/Ruff/Bandit rules and review all dynamic expression evaluators.",
    },
    {
        "id": "SEC-INJ-002",
        "severity": "high",
        "category": "injection",
        "title": "Shell command execution with shell=True",
        "pattern": re.compile(r"subprocess\.\w+\([^)]*shell\s*=\s*True"),
        "description": "Invoking subprocess with shell=True passes commands through a system shell, risking command injection.",
        "remediation_hint": "Pass an argument list with shell=False (e.g., subprocess.run(['cmd', arg], shell=False)).",
        "if_unfixed_impact": "Shell metacharacters (;, &&, |) in inputs can execute unintended OS commands.",
        "after_fix_state": "OS processes are invoked directly without shell interpolation.",
        "prevention_guideline": "Always use list-form subprocess arguments with shell=False.",
    },
    {
        "id": "SEC-XSS-001",
        "severity": "high",
        "category": "injection",
        "title": "Unsanitized DOM HTML injection (innerHTML / dangerouslySetInnerHTML)",
        "pattern": re.compile(r"(?:\.innerHTML\s*=|dangerouslySetInnerHTML)"),
        "description": "Direct HTML injection into the DOM without sanitization can introduce Cross-Site Scripting (XSS).",
        "remediation_hint": "Use textContent / React JSX text interpolation, or sanitize HTML with DOMPurify before rendering.",
        "if_unfixed_impact": "Malicious scripts can execute in user browsers, stealing JWT tokens or session cookies.",
        "after_fix_state": "Rendered content is escaped or sanitized, blocking script execution.",
        "prevention_guideline": "Prefer declarative JSX rendering and enforce Content-Security-Policy (CSP) headers.",
    },
    {
        "id": "SEC-TLS-001",
        "severity": "medium",
        "category": "transport",
        "title": "TLS certificate verification disabled (verify=False)",
        "pattern": re.compile(r"verify\s*=\s*False"),
        "description": "Disabling TLS certificate verification exposes outbound HTTP requests to Man-in-the-Middle (MitM) attacks.",
        "remediation_hint": "Remove verify=False and use the system CA bundle or a pinned certificate.",
        "if_unfixed_impact": "Network attackers can intercept or tamper with API traffic without detection.",
        "after_fix_state": "All outbound HTTPS connections validate server certificates against trusted CAs.",
        "prevention_guideline": "Never disable TLS verification in production code; use test fixtures for local mocks.",
    },
    {
        "id": "SEC-CFG-001",
        "severity": "medium",
        "category": "configuration",
        "title": "Debug mode enabled in configuration (DEBUG = True)",
        "pattern": re.compile(r"\bDEBUG\s*=\s*True\b"),
        "description": "Running with DEBUG=True in production can expose detailed stack traces, environment variables, and internal paths.",
        "remediation_hint": "Default DEBUG to False and control it via environment configuration.",
        "if_unfixed_impact": "Unhandled errors leak internal source code, SQL queries, and configuration details to callers.",
        "after_fix_state": "Errors return sanitized messages to clients while full traces stay in server logs.",
        "prevention_guideline": "Validate production settings at application startup.",
    },
]

_SCANNABLE_EXTENSIONS = {".py", ".js", ".jsx", ".ts", ".tsx", ".json", ".yml", ".yaml", ".env", ".cfg", ".ini"}
_SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "venv", "dist", "build", ".autoops_backups"}

_SEVERITY_PENALTY = {"critical": 25, "high": 15, "medium": 8, "low": 3}


def _compute_grade(score: int) -> str:
    if score >= 90:
        return "A"
    if score >= 80:
        return "B"
    if score >= 65:
        return "C"
    if score >= 50:
        return "D"
    return "F"


class SecurityScanner:
    """Performs automated website header/TLS audits and codebase static security scans."""

    def scan_website_headers(
        self,
        website_url: str,
        timeout_seconds: float = 8.0,
        transport: Optional[WebsiteTransport] = None,
        resolver: Optional[DNSResolver] = None,
    ) -> tuple[List[HeaderCheck], List[SecurityFinding]]:
        checks: List[HeaderCheck] = []
        findings: List[SecurityFinding] = []

        parsed = urlparse(website_url)
        if parsed.scheme.lower() != "https":
            findings.append(
                SecurityFinding(
                    id="SEC-TLS-HTTP",
                    severity="high",
                    category="transport",
                    title="Website served over unencrypted HTTP",
                    description=f"'{website_url}' uses HTTP instead of HTTPS, leaving traffic unencrypted in transit.",
                    location=website_url,
                    remediation_hint="Enable TLS/HTTPS and redirect all HTTP traffic to HTTPS with HSTS.",
                    if_unfixed_impact="Credentials, tokens, and user data can be sniffed or modified on public networks.",
                    after_fix_state="All client-server traffic is encrypted via TLS with automatic HTTPS upgrade.",
                    prevention_guideline="Configure TLS termination at your reverse proxy/CDN (Cloudflare, Nginx, Caddy).",
                )
            )

        try:
            resp = safe_http_fetch(
                website_url,
                timeout_seconds=timeout_seconds,
                max_bytes=131072,
                max_redirects=3,
                transport=transport,
                resolver=resolver,
            )
            headers = {k.lower(): v for k, v in (resp.headers or {}).items()}
        except (SSRFBlockedError, URLValidationError, WebsiteFetchError) as exc:
            findings.append(
                SecurityFinding(
                    id="SEC-PROBE-ERR",
                    severity="medium",
                    category="transport",
                    title="Unable to complete live HTTP security header probe",
                    description=f"Security probe could not fetch '{website_url}': {exc}",
                    location=website_url,
                    remediation_hint="Verify the target URL is publicly reachable and responds to HTTP GET requests.",
                    if_unfixed_impact="Automated security posture verification cannot confirm live header protections.",
                    after_fix_state="Endpoint responds cleanly to health and security probes.",
                    prevention_guideline="Ensure uptime monitoring and firewall allowlists permit health checks.",
                )
            )
            return checks, findings

        required_headers = [
            (
                "strict-transport-security",
                "Strict-Transport-Security",
                "medium",
                "Add 'Strict-Transport-Security: max-age=31536000; includeSubDomains' to enforce HTTPS.",
            ),
            (
                "content-security-policy",
                "Content-Security-Policy",
                "medium",
                "Add a Content-Security-Policy header to restrict script/style origins and block XSS.",
            ),
            (
                "x-content-type-options",
                "X-Content-Type-Options",
                "low",
                "Add 'X-Content-Type-Options: nosniff' to prevent MIME-type sniffing.",
            ),
            (
                "x-frame-options",
                "X-Frame-Options",
                "low",
                "Add 'X-Frame-Options: DENY' or 'SAMEORIGIN' to prevent clickjacking.",
            ),
            (
                "referrer-policy",
                "Referrer-Policy",
                "low",
                "Add 'Referrer-Policy: strict-origin-when-cross-origin' to limit URL leakage.",
            ),
        ]

        for key, display_name, sev, rec in required_headers:
            val = headers.get(key)
            present = bool(val)
            checks.append(
                HeaderCheck(
                    header=display_name,
                    present=present,
                    value=val,
                    status="pass" if present else "warn",
                    recommendation="Configured." if present else rec,
                )
            )
            if not present:
                findings.append(
                    SecurityFinding(
                        id=f"SEC-HDR-{display_name.upper().replace('-', '_')}",
                        severity=sev,
                        category="headers",
                        title=f"Missing {display_name} security header",
                        description=f"The response from '{website_url}' does not include the '{display_name}' header.",
                        location=website_url,
                        remediation_hint=rec,
                        if_unfixed_impact=f"Browsers lack {display_name} protection, increasing exposure to downgrade, XSS, or framing attacks.",
                        after_fix_state=f"Browser enforces {display_name} policy on every response.",
                        prevention_guideline="Apply security headers centrally in reverse-proxy or backend security middleware.",
                    )
                )

        acao = headers.get("access-control-allow-origin")
        if acao == "*":
            findings.append(
                SecurityFinding(
                    id="SEC-CORS-WILDCARD",
                    severity="medium",
                    category="configuration",
                    title="Overly permissive CORS policy (Access-Control-Allow-Origin: *)",
                    description="Wildcard CORS allows any external website to issue cross-origin reads against this endpoint.",
                    location=website_url,
                    remediation_hint="Restrict Access-Control-Allow-Origin to explicit trusted frontend origins.",
                    if_unfixed_impact="Untrusted third-party sites may read API responses from user browsers.",
                    after_fix_state="Only allowlisted origins can make cross-origin requests.",
                    prevention_guideline="Use an explicit origin allowlist in CORS middleware.",
                )
            )

        return checks, findings

    def scan_workspace_files(self, workspace_root: Path, max_files: int = 200) -> tuple[int, List[SecurityFinding]]:
        findings: List[SecurityFinding] = []
        scanned = 0
        if not workspace_root.exists() or not workspace_root.is_dir():
            return 0, findings

        for path in workspace_root.rglob("*"):
            if scanned >= max_files:
                break
            if not path.is_file():
                continue
            if any(part in _SKIP_DIRS for part in path.parts):
                continue
            if path.suffix.lower() not in _SCANNABLE_EXTENSIONS:
                continue
            if path.stat().st_size > 262144:
                continue

            scanned += 1
            rel_path = path.relative_to(workspace_root).as_posix()
            try:
                content = path.read_text(encoding="utf-8", errors="ignore")
            except Exception:
                continue

            for rule in _CODE_RULES:
                match = rule["pattern"].search(content)
                if match:
                    line_no = content[: match.start()].count("\n") + 1
                    findings.append(
                        SecurityFinding(
                            id=rule["id"],
                            severity=rule["severity"],
                            category=rule["category"],
                            title=rule["title"],
                            description=rule["description"],
                            location=f"{rel_path}:{line_no}",
                            remediation_hint=rule["remediation_hint"],
                            if_unfixed_impact=rule["if_unfixed_impact"],
                            after_fix_state=rule["after_fix_state"],
                            prevention_guideline=rule["prevention_guideline"],
                        )
                    )
                    if len(findings) >= 40:
                        return scanned, findings

        return scanned, findings

    def run_audit(
        self,
        project_id: str,
        website_url: Optional[str] = None,
        workspace_root: Optional[Path] = None,
        transport: Optional[WebsiteTransport] = None,
        resolver: Optional[DNSResolver] = None,
    ) -> SecurityAuditResult:
        header_checks: List[HeaderCheck] = []
        findings: List[SecurityFinding] = []
        scanned_files = 0

        if website_url:
            hc, wf = self.scan_website_headers(
                website_url=website_url,
                transport=transport,
                resolver=resolver,
            )
            header_checks.extend(hc)
            findings.extend(wf)

        if workspace_root is not None:
            scanned_files, cf = self.scan_workspace_files(workspace_root)
            findings.extend(cf)

        penalty = sum(_SEVERITY_PENALTY.get(f.severity, 5) for f in findings)
        score = max(0, min(100, 100 - penalty))
        grade = _compute_grade(score)

        crit_high = sum(1 for f in findings if f.severity in ("critical", "high"))
        summary = (
            f"Security Grade {grade} ({score}/100): "
            f"{len(findings)} finding(s) detected ({crit_high} critical/high) across "
            f"{'live website probe' if website_url else 'no website'} and {scanned_files} scanned file(s)."
        )
        return SecurityAuditResult(
            project_id=project_id,
            score=score,
            grade=grade,
            website_url=website_url,
            header_checks=header_checks,
            findings=findings,
            scanned_files=scanned_files,
            summary=summary,
        )
