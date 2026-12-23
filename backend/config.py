"""config.py - Centralized Configuration Management for AutoOps Backend.

AutoOps AI - Phase 9: System Integration & Web Platform (Subphase 9.1)

Provides:
- EnvironmentType: Enum for runtime environments (development, testing, production).
- BackendSettings: Pydantic configuration model with environment variable overrides.
- get_settings: Cached settings loader for dependency injection.
"""

from enum import Enum
from typing import List, Optional
from functools import lru_cache
import os
import json
import secrets
from urllib.parse import urlsplit, urlunsplit
from pydantic import BaseModel, Field, field_validator


_ALLOWED_JWT_ALGORITHMS = {"HS256", "HS384", "HS512"}
_EPHEMERAL_DEV_JWT_SECRET = secrets.token_urlsafe(48)


def mask_database_url(url: str) -> str:
    """Masks any embedded credentials in a database URL before logging or display."""
    if not url:
        return ""
    try:
        parsed = urlsplit(url)
        if parsed.password or parsed.username:
            netloc_host = parsed.hostname or ""
            if parsed.port:
                netloc_host = f"{netloc_host}:{parsed.port}"
            user_part = parsed.username or "***"
            masked_netloc = f"{user_part}:***@{netloc_host}"
            return urlunsplit((parsed.scheme, masked_netloc, parsed.path, parsed.query, parsed.fragment))
        return url
    except Exception:
        return "<masked_database_url>"


class EnvironmentType(str, Enum):
    """Runtime environment designations."""
    DEVELOPMENT = "development"
    TESTING = "testing"
    PRODUCTION = "production"


class BackendSettings(BaseModel):
    """
    Central operational configuration for the AutoOps backend service.

    Guarantees:
    - Sensible defaults for local development.
    - Environment variable loading without hardcoded secrets.
    - Strict validation of network host, port, and CORS origins.
    """
    app_name: str = "AutoOps AI Backend"
    app_description: str = (
        "AutoOps – Intelligent Software Engineering Assistant API combining software testing, "
        "log analysis, machine learning, deep learning, NLP, LLMs, RAG, autonomous agents, "
        "and controlled workspace automation."
    )
    app_version: str = "1.0.0"
    api_prefix: str = "/api/v1"
    environment: EnvironmentType = Field(
        default=EnvironmentType.DEVELOPMENT,
        description="Environment mode: development, testing, or production",
    )
    debug: bool = Field(default=False, description="Debug mode flag")
    host: str = Field(default="127.0.0.1", description="Server listening host interface")
    port: int = Field(default=8000, description="Server listening port")
    cors_origins: List[str] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:8000",
            "http://127.0.0.1:8000",
        ],
        description="Allowed CORS origins",
    )
    cors_allow_credentials: bool = Field(default=True, description="Allow CORS credentials")
    cors_allow_methods: List[str] = Field(
        default_factory=lambda: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        description="Allowed HTTP methods for CORS",
    )
    cors_allow_headers: List[str] = Field(
        default_factory=lambda: ["Authorization", "Content-Type", "X-Request-ID"],
        description="Allowed HTTP headers for CORS",
    )
    max_request_body_bytes: int = Field(
        default=2 * 1024 * 1024,
        ge=1024,
        description="Maximum allowed HTTP request body size in bytes",
    )
    rate_limit_enabled: bool = Field(default=True, description="Enable API sliding-window rate limiting")
    api_rate_limit_requests: int = Field(default=300, ge=10, description="Max API requests per window per client")
    api_rate_limit_window_seconds: int = Field(default=60, ge=1, description="Rate limit window in seconds")
    auth_login_max_failures: int = Field(default=10, ge=3, description="Max failed logins before temporary lockout")
    auth_login_lockout_seconds: int = Field(default=300, ge=10, description="Login lockout window in seconds")
    log_level: str = Field(default="INFO", description="Standard logging level")
    docs_enabled: bool = Field(default=True, description="Whether OpenAPI / Swagger docs are enabled")
    reload: bool = Field(default=False, description="Auto-reload on code change (dev only)")

    # LLM & Agent configuration passthrough (preserves Phase 6-8 configuration)
    default_llm_provider: str = Field(default="mock", description="Default active LLM provider")
    default_llm_model: Optional[str] = Field(default=None, description="Default active model identifier")

    # Database configuration (Phase 9.2)
    database_url: str = Field(
        default="sqlite:///./autoops.db",
        description="SQLAlchemy database connection URL",
    )
    database_echo: bool = Field(
        default=False,
        description="Enable SQLAlchemy SQL query echoing (never use in production)",
    )
    database_pool_size: int = Field(
        default=5,
        ge=1,
        description="Connection pool size for pooled database backends (e.g. PostgreSQL)",
    )
    database_max_overflow: int = Field(
        default=10,
        ge=0,
        description="Max overflow connections for pooled database backends",
    )
    database_pool_timeout: int = Field(
        default=30,
        ge=1,
        description="Connection pool checkout timeout in seconds for pooled RDBMS",
    )
    database_pool_recycle: int = Field(
        default=1800,
        ge=60,
        description="Connection recycle interval in seconds for pooled RDBMS",
    )
    trusted_proxy_hosts: List[str] = Field(
        default_factory=lambda: ["127.0.0.1"],
        description="Trusted reverse-proxy IPs for X-Forwarded-* headers",
    )
    encryption_key: Optional[str] = Field(
        default=None,
        description="Symmetric key used to encrypt external integration credentials at rest",
    )
    github_api_base_url: str = Field(
        default="https://api.github.com",
        description="Base URL for GitHub REST API",
    )
    github_request_timeout_seconds: float = Field(
        default=15.0,
        ge=1.0,
        description="Timeout in seconds for GitHub API HTTP calls",
    )
    github_max_file_size_bytes: int = Field(
        default=512 * 1024,
        ge=1024,
        description="Maximum single repository file size to ingest",
    )
    github_max_repo_size_bytes: int = Field(
        default=10 * 1024 * 1024,
        ge=10240,
        description="Maximum total repository bytes per ingestion run",
    )
    github_max_files_per_ingestion: int = Field(
        default=200,
        ge=1,
        description="Maximum number of files ingested per repository run",
    )
    rag_index_root: str = Field(
        default="./workspaces/.rag_indexes",
        description="Directory where project-scoped persisted RAG vector indexes are stored",
    )

    # Website URL Analysis & Discovery configuration (Phase 13.2)
    website_max_pages_per_analysis: int = Field(
        default=20,
        ge=1,
        le=100,
        description="Maximum number of pages crawled per website analysis run",
    )
    website_max_crawl_depth: int = Field(
        default=2,
        ge=0,
        le=5,
        description="Maximum BFS link depth from the submitted website URL",
    )
    website_request_timeout_seconds: float = Field(
        default=10.0,
        ge=1.0,
        le=60.0,
        description="Per-request HTTP/HTTPS timeout in seconds for website crawling",
    )
    website_max_response_bytes: int = Field(
        default=2 * 1024 * 1024,
        ge=10240,
        le=20 * 1024 * 1024,
        description="Maximum response body size in bytes per crawled URL",
    )
    website_max_concurrent_requests: int = Field(
        default=3,
        ge=1,
        le=10,
        description="Maximum concurrent outbound requests per website analysis",
    )
    website_max_redirects: int = Field(
        default=10,
        ge=0,
        le=10,
        description="Maximum HTTP redirects followed per URL (each hop re-validated for SSRF)",
    )
    website_domain_delay_seconds: float = Field(
        default=0.2,
        ge=0.0,
        le=10.0,
        description="Minimum per-domain request pacing delay in seconds",
    )
    website_max_retries: int = Field(
        default=1,
        ge=0,
        le=5,
        description="Number of retries for transient 5xx/timeout errors per URL",
    )
    website_allow_subdomains: bool = Field(
        default=True,
        description="Whether to allow crawling subdomains of the registered domain",
    )
    website_respect_robots_txt: bool = Field(
        default=True,
        description="Whether to respect robots.txt Disallow rules during crawling",
    )

    # Continuous Monitoring & Observability configuration (Phase 13.3)
    monitoring_enabled: bool = Field(
        default=True,
        description="Whether the background continuous monitoring loop is enabled",
    )
    monitoring_interval_seconds: float = Field(
        default=30.0,
        ge=1.0,
        le=3600.0,
        description="Interval in seconds between periodic health and threshold evaluations",
    )
    monitoring_error_rate_threshold: float = Field(
        default=0.10,
        ge=0.0,
        le=1.0,
        description="5xx API error rate threshold (0.0 - 1.0) triggering a degraded/incident alert",
    )
    monitoring_p95_latency_ms_threshold: float = Field(
        default=1500.0,
        ge=10.0,
        le=60000.0,
        description="API P95 latency threshold in milliseconds",
    )
    monitoring_slow_request_ms: float = Field(
        default=1000.0,
        ge=10.0,
        le=60000.0,
        description="Threshold in milliseconds to classify an API request as slow",
    )
    monitoring_memory_percent_threshold: float = Field(
        default=90.0,
        ge=10.0,
        le=100.0,
        description="Process/system memory usage percentage threshold",
    )
    monitoring_snapshot_retention: int = Field(
        default=120,
        ge=10,
        le=5000,
        description="Maximum number of historical monitoring snapshots retained in database",
    )

    # Log Intelligence & Performance Testing configuration (Phase 13.4)
    log_max_ingest_batch: int = Field(
        default=500,
        ge=1,
        le=2000,
        description="Maximum log lines or entries accepted per ingestion request",
    )
    log_retention_per_project: int = Field(
        default=5000,
        ge=100,
        le=50000,
        description="Maximum persisted log entries retained per project",
    )
    log_anomaly_error_spike_ratio: float = Field(
        default=2.0,
        ge=1.1,
        le=20.0,
        description="Multiplier over baseline error rate to flag a log error spike anomaly",
    )
    perf_test_max_requests: int = Field(
        default=200,
        ge=1,
        le=200,
        description="Hard upper bound on requests per authorized performance test run",
    )
    perf_test_max_concurrency: int = Field(
        default=5,
        ge=1,
        le=10,
        description="Hard upper bound on concurrent workers per performance test run",
    )
    perf_test_max_timeout_seconds: float = Field(
        default=10.0,
        ge=0.5,
        le=30.0,
        description="Hard upper bound on per-request timeout during performance tests",
    )
    perf_test_max_duration_seconds: float = Field(
        default=30.0,
        ge=1.0,
        le=60.0,
        description="Hard upper bound on total duration of a performance test run",
    )

    # Authentication & JWT configuration (Phase 9.3)
    jwt_secret_key: Optional[str] = Field(
        default=None,
        description="JWT signing secret loaded from environment (mandatory in production)",
    )
    jwt_algorithm: str = Field(
        default="HS256",
        description="Allowed symmetric JWT signing algorithm (HS256, HS384, HS512)",
    )
    jwt_access_token_expire_minutes: int = Field(
        default=30,
        ge=1,
        description="Access token lifetime in minutes",
    )
    jwt_refresh_token_expire_days: int = Field(
        default=7,
        ge=1,
        description="Refresh token lifetime in days",
    )
    jwt_issuer: str = Field(
        default="autoops-ai",
        description="JWT issuer claim",
    )

    @field_validator("jwt_algorithm")
    @classmethod
    def _validate_jwt_algorithm(cls, value: str) -> str:
        upper = value.strip().upper()
        if upper not in _ALLOWED_JWT_ALGORITHMS:
            raise ValueError(
                f"Unsupported JWT algorithm '{value}'. Allowed: {sorted(_ALLOWED_JWT_ALGORITHMS)}"
            )
        return upper

    def get_effective_jwt_secret(self) -> str:
        """
        Returns the configured JWT signing secret.
        In production, refuses to run without an explicit strong secret (>= 32 chars).
        In development/testing, falls back to an ephemeral per-process CSPRNG secret.
        """
        if self.jwt_secret_key and len(self.jwt_secret_key.strip()) >= 32:
            return self.jwt_secret_key.strip()
        if self.environment == EnvironmentType.PRODUCTION:
            raise RuntimeError(
                "AUTOOPS_JWT_SECRET_KEY (or JWT_SECRET_KEY) must be configured with at least 32 characters in production."
            )
        if self.jwt_secret_key and self.jwt_secret_key.strip():
            # Explicit short key in dev/test is rejected to prevent weak secrets
            raise ValueError("JWT secret key must be at least 32 characters long.")
        return _EPHEMERAL_DEV_JWT_SECRET

    def validate_production_settings(self) -> None:
        """
        Enforces strict security invariants when environment == PRODUCTION.
        Fails fast on startup if critical secrets or unsafe dev flags are set.
        """
        if self.environment != EnvironmentType.PRODUCTION:
            return
        self.get_effective_jwt_secret()
        if not self.encryption_key or len(self.encryption_key.strip()) < 16:
            raise RuntimeError(
                "AUTOOPS_ENCRYPTION_KEY must be configured with at least 16 characters in production."
            )
        if self.debug:
            raise RuntimeError("AUTOOPS_DEBUG must be false in production.")
        if self.database_echo:
            raise RuntimeError("AUTOOPS_DB_ECHO must be false in production.")
        if any(origin.strip() == "*" for origin in self.cors_origins):
            raise RuntimeError("Wildcard '*' CORS origin is forbidden in production.")

    @property
    def env(self) -> str:
        """Convenience alias for environment string."""
        return self.environment.value

    @property
    def llm_provider(self) -> str:
        """Convenience alias for default_llm_provider."""
        return self.default_llm_provider

    @classmethod
    def from_env(cls) -> "BackendSettings":
        """Constructs settings overriding defaults with environment variables (and optional .env without mutating os.environ)."""
        dotenv_map: dict[str, str] = {}
        try:
            from dotenv import dotenv_values
            dotenv_map = {k: v for k, v in dotenv_values(".env").items() if v is not None}
        except ImportError:
            pass
        env_map = {**dotenv_map, **os.environ}

        env_mode_str = (
            env_map.get("AUTOOPS_ENV")
            or env_map.get("AUTOOPS_BACKEND_ENV")
            or "development"
        ).lower()

        try:
            env_mode = EnvironmentType(env_mode_str)
        except ValueError:
            env_mode = EnvironmentType.DEVELOPMENT

        debug_val = env_map.get("AUTOOPS_DEBUG") or env_map.get("AUTOOPS_BACKEND_DEBUG")
        debug_bool = (
            debug_val.lower() in ("true", "1", "yes")
            if debug_val
            else (env_mode == EnvironmentType.DEVELOPMENT)
        )

        host_val = env_map.get("AUTOOPS_HOST") or env_map.get("AUTOOPS_BACKEND_HOST") or "127.0.0.1"
        port_val = int(env_map.get("AUTOOPS_PORT") or env_map.get("AUTOOPS_BACKEND_PORT") or 8000)

        cors_env = env_map.get("AUTOOPS_CORS_ORIGINS") or env_map.get("AUTOOPS_BACKEND_CORS_ORIGINS")
        if cors_env:
            try:
                cors_list = json.loads(cors_env) if cors_env.startswith("[") else [o.strip() for o in cors_env.split(",") if o.strip()]
            except Exception:
                cors_list = [
                    "http://localhost:5173",
                    "http://127.0.0.1:5173",
                    "http://localhost:3000",
                    "http://127.0.0.1:3000",
                ]
        else:
            cors_list = [
                "http://localhost:5173",
                "http://127.0.0.1:5173",
                "http://localhost:3000",
                "http://127.0.0.1:3000",
                "http://localhost:8000",
                "http://127.0.0.1:8000",
            ]

        log_level_val = env_map.get("AUTOOPS_LOG_LEVEL") or ("DEBUG" if debug_bool else "INFO")

        # Check docs enabled
        docs_env = env_map.get("AUTOOPS_DOCS_ENABLED")
        if docs_env is not None:
            docs_enabled = docs_env.lower() in ("true", "1", "yes")
        else:
            disable_docs = env_map.get("AUTOOPS_DISABLE_DOCS")
            docs_enabled = not (env_mode == EnvironmentType.PRODUCTION and disable_docs == "true")

        reload_env = env_map.get("AUTOOPS_RELOAD")
        reload_bool = reload_env.lower() in ("true", "1", "yes") if reload_env else False

        llm_provider = env_map.get("AUTOOPS_LLM_PROVIDER") or "mock"
        llm_model = env_map.get("AUTOOPS_LLM_MODEL")

        database_url = (
            env_map.get("DATABASE_URL")
            or env_map.get("AUTOOPS_DATABASE_URL")
            or "sqlite:///./autoops.db"
        )
        db_echo_val = env_map.get("AUTOOPS_DB_ECHO") or env_map.get("DATABASE_ECHO")
        db_echo = db_echo_val.lower() in ("true", "1", "yes") if db_echo_val else False
        db_pool_size = int(env_map.get("AUTOOPS_DB_POOL_SIZE") or 5)
        db_max_overflow = int(env_map.get("AUTOOPS_DB_MAX_OVERFLOW") or 10)
        db_pool_timeout = int(env_map.get("AUTOOPS_DB_POOL_TIMEOUT") or 30)
        db_pool_recycle = int(env_map.get("AUTOOPS_DB_POOL_RECYCLE") or 1800)

        proxy_env = env_map.get("AUTOOPS_TRUSTED_PROXY_HOSTS")
        trusted_proxies = (
            [h.strip() for h in proxy_env.split(",") if h.strip()]
            if proxy_env
            else ["127.0.0.1"]
        )

        jwt_secret = env_map.get("AUTOOPS_JWT_SECRET_KEY") or env_map.get("JWT_SECRET_KEY")
        encryption_key = env_map.get("AUTOOPS_ENCRYPTION_KEY")
        github_api_base = env_map.get("AUTOOPS_GITHUB_API_BASE_URL") or "https://api.github.com"
        rag_index_root = env_map.get("AUTOOPS_RAG_INDEX_ROOT") or "./workspaces/.rag_indexes"
        jwt_algorithm = env_map.get("AUTOOPS_JWT_ALGORITHM") or "HS256"
        jwt_access_mins = int(env_map.get("AUTOOPS_JWT_ACCESS_EXPIRE_MINUTES") or 30)
        jwt_refresh_days = int(env_map.get("AUTOOPS_JWT_REFRESH_EXPIRE_DAYS") or 7)
        jwt_issuer = env_map.get("AUTOOPS_JWT_ISSUER") or "autoops-ai"

        website_max_pages = int(env_map.get("AUTOOPS_WEBSITE_MAX_PAGES") or 20)
        website_max_depth = int(env_map.get("AUTOOPS_WEBSITE_MAX_DEPTH") or 2)
        website_timeout = float(env_map.get("AUTOOPS_WEBSITE_REQUEST_TIMEOUT_SECONDS") or 10.0)
        website_max_bytes = int(env_map.get("AUTOOPS_WEBSITE_MAX_RESPONSE_BYTES") or (2 * 1024 * 1024))
        website_max_conc = int(env_map.get("AUTOOPS_WEBSITE_MAX_CONCURRENT_REQUESTS") or 3)
        website_max_redirects = int(env_map.get("AUTOOPS_WEBSITE_MAX_REDIRECTS") or 10)
        website_domain_delay = float(env_map.get("AUTOOPS_WEBSITE_DOMAIN_DELAY_SECONDS") or 0.2)
        website_max_retries = int(env_map.get("AUTOOPS_WEBSITE_MAX_RETRIES") or 1)
        website_allow_sub = (env_map.get("AUTOOPS_WEBSITE_ALLOW_SUBDOMAINS") or "true").lower() in ("true", "1", "yes")
        website_robots = (env_map.get("AUTOOPS_WEBSITE_RESPECT_ROBOTS_TXT") or "true").lower() in ("true", "1", "yes")

        mon_enabled = (env_map.get("AUTOOPS_MONITORING_ENABLED") or "true").lower() in ("true", "1", "yes")
        mon_interval = float(env_map.get("AUTOOPS_MONITORING_INTERVAL_SECONDS") or 30.0)
        mon_err_rate = float(env_map.get("AUTOOPS_MONITORING_ERROR_RATE_THRESHOLD") or 0.10)
        mon_p95_ms = float(env_map.get("AUTOOPS_MONITORING_P95_LATENCY_MS_THRESHOLD") or 1500.0)
        mon_slow_ms = float(env_map.get("AUTOOPS_MONITORING_SLOW_REQUEST_MS") or 1000.0)
        mon_mem_pct = float(env_map.get("AUTOOPS_MONITORING_MEMORY_PERCENT_THRESHOLD") or 90.0)
        mon_retention = int(env_map.get("AUTOOPS_MONITORING_SNAPSHOT_RETENTION") or 120)

        log_max_batch = int(env_map.get("AUTOOPS_LOG_MAX_INGEST_BATCH") or 500)
        log_retention = int(env_map.get("AUTOOPS_LOG_RETENTION_PER_PROJECT") or 5000)
        log_spike_ratio = float(env_map.get("AUTOOPS_LOG_ANOMALY_SPIKE_RATIO") or 2.0)
        perf_max_req = int(env_map.get("AUTOOPS_PERF_TEST_MAX_REQUESTS") or 200)
        perf_max_conc = int(env_map.get("AUTOOPS_PERF_TEST_MAX_CONCURRENCY") or 5)
        perf_max_timeout = float(env_map.get("AUTOOPS_PERF_TEST_MAX_TIMEOUT_SECONDS") or 10.0)
        perf_max_dur = float(env_map.get("AUTOOPS_PERF_TEST_MAX_DURATION_SECONDS") or 30.0)

        return cls(
            environment=env_mode,
            debug=debug_bool,
            host=host_val,
            port=port_val,
            cors_origins=cors_list,
            log_level=log_level_val.upper(),
            docs_enabled=docs_enabled,
            reload=reload_bool,
            default_llm_provider=llm_provider.lower(),
            default_llm_model=llm_model,
            database_url=database_url,
            database_echo=db_echo,
            database_pool_size=db_pool_size,
            database_max_overflow=db_max_overflow,
            database_pool_timeout=db_pool_timeout,
            database_pool_recycle=db_pool_recycle,
            trusted_proxy_hosts=trusted_proxies,
            jwt_secret_key=jwt_secret,
            encryption_key=encryption_key,
            github_api_base_url=github_api_base.rstrip("/"),
            rag_index_root=rag_index_root,
            jwt_algorithm=jwt_algorithm,
            jwt_access_token_expire_minutes=jwt_access_mins,
            jwt_refresh_token_expire_days=jwt_refresh_days,
            jwt_issuer=jwt_issuer,
            website_max_pages_per_analysis=website_max_pages,
            website_max_crawl_depth=website_max_depth,
            website_request_timeout_seconds=website_timeout,
            website_max_response_bytes=website_max_bytes,
            website_max_concurrent_requests=website_max_conc,
            website_max_redirects=website_max_redirects,
            website_domain_delay_seconds=website_domain_delay,
            website_max_retries=website_max_retries,
            website_allow_subdomains=website_allow_sub,
            website_respect_robots_txt=website_robots,
            monitoring_enabled=mon_enabled,
            monitoring_interval_seconds=mon_interval,
            monitoring_error_rate_threshold=mon_err_rate,
            monitoring_p95_latency_ms_threshold=mon_p95_ms,
            monitoring_slow_request_ms=mon_slow_ms,
            monitoring_memory_percent_threshold=mon_mem_pct,
            monitoring_snapshot_retention=mon_retention,
            log_max_ingest_batch=log_max_batch,
            log_retention_per_project=log_retention,
            log_anomaly_error_spike_ratio=log_spike_ratio,
            perf_test_max_requests=perf_max_req,
            perf_test_max_concurrency=perf_max_conc,
            perf_test_max_timeout_seconds=perf_max_timeout,
            perf_test_max_duration_seconds=perf_max_dur,
        )


@lru_cache()
def get_settings() -> BackendSettings:
    """
    Cached settings factory for FastAPI dependency injection.
    Override with app.dependency_overrides[get_settings] in tests.
    """
    return BackendSettings.from_env()
