"""github_ingestion_service.py - GitHub Connection, Discovery, and RAG Ingestion Service.

AutoOps AI - Phase 13: Product & Feature Expansion (Subphase 13.1)

Reuses existing Phase 7 RAG (Document, RecursiveCharacterChunker, MockEmbeddingModel,
InMemoryVectorStore, RAGIndexingPipeline, RetrievalService, RAGPipeline) and Phase 11.3
prompt-injection/secret sanitization without duplicating RAG infrastructure.
"""

import fnmatch
import hashlib
import os
from pathlib import Path, PurePosixPath
import threading
from typing import Any, Dict, List, Optional, Set, Tuple
from sqlalchemy import select
from sqlalchemy.orm import Session

from agents.safety.prompt_guard import sanitize_untrusted_text
from rag.chunking.recursive_chunker import RecursiveCharacterChunker
from rag.documents.models import Document, DocumentMetadata
from rag.embeddings.factory import resolve_embedding_model
from rag.indexing.pipeline import RAGIndexingPipeline
from rag.pipeline.pipeline import RAGPipeline
from rag.retrieval.models import RetrievalStrategy
from rag.retrieval.service import RetrievalService
from rag.vector_store.memory_store import InMemoryVectorStore

from ..config import BackendSettings
from ..db.base import utc_now
from ..db.exceptions import EntityNotFoundError, PersistenceValidationError
from ..db.models import ConnectedRepository, GitHubConnection, RepositoryFileIndex, User
from ..db.repositories import AuditRepository
from ..db.services.auth_service import AuthorizationService
from ..security.crypto import decrypt_secret, encrypt_secret, mask_token_hint
from ..security.rbac import Permission
from .github_client import GitHubClient, GitHubTransport


_INGESTION_LOCK = threading.Lock()
_ACTIVE_REPO_INGESTIONS: Set[str] = set()

ALLOWED_SOURCE_EXTENSIONS: Set[str] = {
    ".py", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
    ".java", ".go", ".rs", ".cpp", ".cc", ".c", ".h", ".hpp",
    ".cs", ".rb", ".php", ".swift", ".kt", ".scala",
    ".sql", ".sh", ".ps1", ".md", ".rst", ".txt",
    ".json", ".yaml", ".yml", ".toml", ".ini", ".cfg",
}

EXCLUDED_DIR_PARTS: Set[str] = {
    ".git", "node_modules", "__pycache__", ".pytest_cache", ".mypy_cache",
    ".venv", "venv", "env", "dist", "build", "target", "coverage",
    ".next", ".nuxt", ".idea", ".vscode", ".autoops_backups",
}

SECRET_FILE_NAMES: Set[str] = {
    ".env", ".env.local", ".env.production", ".env.development",
    "id_rsa", "id_ed25519", "credentials.json", "secrets.json",
}

SECRET_EXTENSIONS: Set[str] = {".pem", ".key", ".p12", ".pfx", ".keystore", ".jks"}


def _parse_gitignore(content: str) -> List[str]:
    patterns: List[str] = []
    for line in content.splitlines():
        cleaned = line.strip()
        if not cleaned or cleaned.startswith("#") or cleaned.startswith("!"):
            continue
        patterns.append(cleaned.rstrip("/"))
    return patterns


def is_allowed_repo_file(
    file_path: str,
    file_size_bytes: int,
    max_file_size_bytes: int,
    gitignore_patterns: Optional[List[str]] = None,
) -> Tuple[bool, Optional[str]]:
    """Deterministic filter excluding secrets, binaries, build dirs, and oversized files."""
    if (
        not file_path
        or file_path.startswith("/")
        or "\\" in file_path
        or ".." in file_path.split("/")
    ):
        return False, "unsafe_path"
    if file_size_bytes <= 0:
        return False, "empty_file"
    if file_size_bytes > max_file_size_bytes:
        return False, "exceeds_max_file_size"

    pure = PurePosixPath(file_path)
    parts_lower = {p.lower() for p in pure.parts[:-1]}
    if parts_lower.intersection(EXCLUDED_DIR_PARTS):
        return False, "excluded_directory"

    name_lower = pure.name.lower()
    if name_lower in SECRET_FILE_NAMES or name_lower.startswith(".env."):
        if name_lower != ".env.example":
            return False, "secret_file_excluded"

    ext = pure.suffix.lower()
    if ext in SECRET_EXTENSIONS:
        return False, "secret_extension_excluded"
    if ext not in ALLOWED_SOURCE_EXTENSIONS:
        return False, "unsupported_extension"

    if gitignore_patterns:
        for pat in gitignore_patterns:
            if fnmatch.fnmatch(file_path, pat) or fnmatch.fnmatch(pure.name, pat) or any(
                fnmatch.fnmatch(part, pat) for part in pure.parts[:-1]
            ):
                return False, "gitignore_excluded"

    return True, None


class DuplicateIngestionError(Exception):
    """Raised when an ingestion is already active for the same repository."""


class GitHubRepositoryService:
    """Manages GitHub connections, repository discovery, and project-scoped RAG ingestion."""

    def __init__(
        self,
        session: Session,
        settings: BackendSettings,
        transport: Optional[GitHubTransport] = None,
    ) -> None:
        self.session = session
        self.settings = settings
        self.authz = AuthorizationService(session)
        self.audits = AuditRepository(session)
        self.client = GitHubClient(
            base_url=settings.github_api_base_url,
            timeout_seconds=settings.github_request_timeout_seconds,
            transport=transport,
        )

    def _get_active_connection(self, user: User) -> Optional[GitHubConnection]:
        return self.session.scalars(
            select(GitHubConnection)
            .where(GitHubConnection.user_id == user.id, GitHubConnection.status == "active")
            .order_by(GitHubConnection.connected_at.desc())
        ).first()

    def _require_active_token(self, user: User) -> Tuple[GitHubConnection, str]:
        conn = self._get_active_connection(user)
        if conn is None or not conn.encrypted_token:
            raise PersistenceValidationError(
                "No active GitHub connection found for the current user."
            )
        token = decrypt_secret(conn.encrypted_token, self.settings)
        return conn, token

    def connect_github(
        self,
        user: User,
        access_token: str,
        auth_type: str = "fine_grained_pat",
    ) -> GitHubConnection:
        raw_token = (access_token or "").strip()
        if len(raw_token) < 10:
            raise PersistenceValidationError("GitHub access token appears malformed or too short.")

        gh_user = self.client.get_authenticated_user(raw_token)
        encrypted = encrypt_secret(raw_token, self.settings)
        hint = mask_token_hint(raw_token)

        # Revoke prior active connections for this user cleanly
        prior = list(
            self.session.scalars(
                select(GitHubConnection).where(
                    GitHubConnection.user_id == user.id,
                    GitHubConnection.status == "active",
                )
            ).all()
        )
        for p in prior:
            p.status = "revoked"
            p.revoked_at = utc_now()
            p.encrypted_token = ""

        conn = GitHubConnection(
            user_id=user.id,
            github_user_id=gh_user["github_user_id"],
            github_login=gh_user["github_login"],
            auth_type=auth_type,
            encrypted_token=encrypted,
            token_hint=hint,
            scopes=gh_user["scopes"],
            status="active",
            last_verified_at=utc_now(),
        )
        self.session.add(conn)
        self.session.flush()
        self.audits.record_event(
            actor_reference=user.id,
            action="github.connected",
            resource_type="github_connection",
            resource_id=conn.id,
            event_details={"github_login": conn.github_login, "auth_type": conn.auth_type},
        )
        self.session.commit()
        return conn

    def get_connection_status(self, user: User) -> Dict[str, Any]:
        conn = self._get_active_connection(user)
        if conn is None:
            return {"connected": False, "connection": None}
        return {
            "connected": True,
            "connection": {
                "id": conn.id,
                "github_user_id": conn.github_user_id,
                "github_login": conn.github_login,
                "auth_type": conn.auth_type,
                "token_hint": conn.token_hint,
                "scopes": conn.scopes,
                "status": conn.status,
                "connected_at": conn.connected_at,
                "last_verified_at": conn.last_verified_at,
            },
        }

    def disconnect_github(self, user: User) -> Dict[str, Any]:
        conn = self._get_active_connection(user)
        if conn is None:
            return {"disconnected": False, "message": "No active GitHub connection."}
        conn.status = "revoked"
        conn.revoked_at = utc_now()
        conn.encrypted_token = ""
        self.audits.record_event(
            actor_reference=user.id,
            action="github.disconnected",
            resource_type="github_connection",
            resource_id=conn.id,
            event_details={"github_login": conn.github_login},
        )
        self.session.commit()
        return {"disconnected": True, "message": "GitHub connection revoked and token cleared."}

    def list_accessible_repositories(
        self,
        user: User,
        page: int = 1,
        per_page: int = 30,
        search: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        conn, token = self._require_active_token(user)
        repos = self.client.list_repositories(token=token, page=page, per_page=per_page, search=search)
        conn.last_verified_at = utc_now()
        self.session.commit()
        return repos

    def list_repository_branches(self, user: User, owner: str, repo: str) -> List[Dict[str, Any]]:
        _, token = self._require_active_token(user)
        return self.client.list_branches(token=token, owner=owner, repo=repo)

    def connect_repository_to_project(
        self,
        user: User,
        project_id: str,
        full_name: str,
        branch: Optional[str] = None,
    ) -> ConnectedRepository:
        self.authz.verify_project_access(user, project_id, Permission.WORKSPACE_MANAGE)
        parts = [p.strip() for p in full_name.split("/") if p.strip()]
        if len(parts) != 2:
            raise PersistenceValidationError("Repository full_name must be in 'owner/repo' format.")
        owner, repo_name = parts
        conn, token = self._require_active_token(user)
        meta = self.client.get_repository(token=token, owner=owner, repo=repo_name)
        selected_branch = (branch or meta["default_branch"]).strip()

        existing = self.session.scalars(
            select(ConnectedRepository).where(
                ConnectedRepository.project_id == project_id,
                ConnectedRepository.full_name == meta["full_name"],
            )
        ).first()
        if existing is not None:
            existing.connection_id = conn.id
            existing.selected_branch = selected_branch
            existing.default_branch = meta["default_branch"]
            existing.is_private = meta["is_private"]
            existing.html_url = meta["html_url"]
            existing.description = meta["description"]
            repo_obj = existing
        else:
            repo_obj = ConnectedRepository(
                project_id=project_id,
                connection_id=conn.id,
                github_repo_id=meta["github_repo_id"],
                full_name=meta["full_name"],
                owner=meta["owner"],
                name=meta["name"],
                default_branch=meta["default_branch"],
                selected_branch=selected_branch,
                is_private=meta["is_private"],
                html_url=meta["html_url"],
                description=meta["description"],
                repo_metadata={"language": meta.get("language"), "size_kb": meta.get("size_kb")},
            )
            self.session.add(repo_obj)
            self.session.flush()

        self.audits.record_event(
            project_id=project_id,
            actor_reference=user.id,
            action="github.repository_connected",
            resource_type="connected_repository",
            resource_id=repo_obj.id,
            event_details={"full_name": repo_obj.full_name, "branch": repo_obj.selected_branch},
        )
        self.session.commit()
        return repo_obj

    def list_project_repositories(self, user: User, project_id: str) -> List[ConnectedRepository]:
        self.authz.verify_project_access(user, project_id, Permission.PROJECT_READ)
        return list(
            self.session.scalars(
                select(ConnectedRepository)
                .where(ConnectedRepository.project_id == project_id)
                .order_by(ConnectedRepository.created_at.desc())
            ).all()
        )

    def get_project_repository(self, user: User, project_id: str, repository_id: str) -> ConnectedRepository:
        self.authz.verify_project_access(user, project_id, Permission.PROJECT_READ)
        repo_obj = self.session.get(ConnectedRepository, repository_id)
        if repo_obj is None or repo_obj.project_id != project_id:
            raise EntityNotFoundError(f"Connected repository '{repository_id}' not found in project '{project_id}'.")
        return repo_obj

    def _get_index_path(self, project_id: str, repository_id: str) -> Path:
        root = Path(self.settings.rag_index_root).resolve()
        target = (root / project_id / repository_id / "index.json").resolve()
        if os.path.commonpath([str(target), str(root)]) != str(root):
            raise PersistenceValidationError("Invalid RAG index path.")
        target.parent.mkdir(parents=True, exist_ok=True)
        return target

    def ingest_repository(
        self,
        user: User,
        project_id: str,
        repository_id: str,
        branch: Optional[str] = None,
        force_reindex: bool = False,
    ) -> ConnectedRepository:
        self.authz.verify_project_access(user, project_id, Permission.WORKSPACE_MANAGE)
        repo_obj = self.get_project_repository(user, project_id, repository_id)

        with _INGESTION_LOCK:
            if repo_obj.id in _ACTIVE_REPO_INGESTIONS or repo_obj.ingestion_status == "indexing":
                raise DuplicateIngestionError(
                    f"Ingestion is already in progress for repository '{repo_obj.full_name}'."
                )
            _ACTIVE_REPO_INGESTIONS.add(repo_obj.id)

        try:
            target_branch = (branch or repo_obj.selected_branch or repo_obj.default_branch).strip()
            repo_obj.selected_branch = target_branch
            repo_obj.ingestion_status = "indexing"
            repo_obj.last_error = None
            self.session.commit()

            conn = self._get_active_connection(user)
            token: Optional[str] = None
            if conn and conn.encrypted_token:
                token = decrypt_secret(conn.encrypted_token, self.settings)
            if repo_obj.is_private and not token:
                raise PersistenceValidationError(
                    "No active GitHub connection found for this private repository."
                )
            commit_sha, tree_entries, truncated = self.client.get_branch_tree(
                token=token,
                owner=repo_obj.owner,
                repo=repo_obj.name,
                branch=target_branch,
            )

            # Parse .gitignore if present in tree
            gitignore_patterns: List[str] = []
            for entry in tree_entries:
                if entry.get("type") == "blob" and entry.get("path") == ".gitignore" and entry.get("sha"):
                    gi_text = self.client.get_blob_text(token, repo_obj.owner, repo_obj.name, str(entry["sha"]))
                    if gi_text:
                        gitignore_patterns = _parse_gitignore(gi_text)
                    break

            existing_files = {
                row.file_path: row
                for row in self.session.scalars(
                    select(RepositoryFileIndex).where(
                        RepositoryFileIndex.repository_id == repo_obj.id,
                        RepositoryFileIndex.branch == target_branch,
                    )
                ).all()
            }

            index_path = self._get_index_path(project_id, repo_obj.id)
            embed_model = resolve_embedding_model(
                index_path=str(index_path) if (index_path.exists() and not force_reindex) else None,
            )
            if not force_reindex and index_path.exists():
                header = InMemoryVectorStore.inspect_index_file(str(index_path))
                if header is not None:
                    saved_dim = header.get("dimension")
                    saved_model = header.get("embedding_model")
                    if saved_dim is not None and saved_dim != embed_model.dimension:
                        raise PersistenceValidationError(
                            f"Existing repository index uses dimension {saved_dim} (model '{saved_model}'), "
                            f"which is incompatible with configured embedding dimension {embed_model.dimension} "
                            f"(model '{embed_model.model_name}'). Re-index with force_reindex=True or align AUTOOPS_EMBEDDING_PROVIDER."
                        )
                    if saved_model and saved_model != embed_model.model_name:
                        raise PersistenceValidationError(
                            f"Existing repository index was built with embedding model '{saved_model}', "
                            f"which differs from configured model '{embed_model.model_name}'. "
                            "Re-index with force_reindex=True or align AUTOOPS_EMBEDDING_PROVIDER."
                        )

            vector_store = InMemoryVectorStore(
                dimension=embed_model.dimension,
                on_duplicate="overwrite",
                persist_path=str(index_path) if not force_reindex else None,
            )
            vector_store.embedding_model_name = embed_model.model_name
            vector_store.is_semantic = embed_model.is_semantic
            vector_store.persist_path = str(index_path)

            indexing_pipeline = RAGIndexingPipeline(
                chunker=RecursiveCharacterChunker(chunk_size=1000, chunk_overlap=150),
                embedding_model=embed_model,
                vector_store=vector_store,
            )

            docs_to_index: List[Document] = []
            pending_file_records: List[Tuple[str, str, int, str]] = []
            skipped_count = 0
            total_bytes = 0
            seen_paths: Set[str] = set()
            reused_chunks = 0

            for entry in tree_entries:
                if entry.get("type") != "blob":
                    continue
                fpath = str(entry.get("path") or "")
                fsize = int(entry.get("size") or 0)
                bsha = str(entry.get("sha") or "")
                seen_paths.add(fpath)

                allowed, _reason = is_allowed_repo_file(
                    file_path=fpath,
                    file_size_bytes=fsize,
                    max_file_size_bytes=self.settings.github_max_file_size_bytes,
                    gitignore_patterns=gitignore_patterns,
                )
                if not allowed:
                    skipped_count += 1
                    continue

                if len(pending_file_records) + len(docs_to_index) >= self.settings.github_max_files_per_ingestion:
                    skipped_count += 1
                    continue
                if total_bytes + fsize > self.settings.github_max_repo_size_bytes:
                    skipped_count += 1
                    continue

                prev = existing_files.get(fpath)
                if not force_reindex and prev is not None and prev.blob_sha == bsha:
                    # Unchanged file already indexed for this branch
                    prev.commit_sha = commit_sha
                    total_bytes += prev.file_size_bytes
                    reused_chunks += prev.chunk_count
                    pending_file_records.append((fpath, bsha, prev.file_size_bytes, prev.content_hash))
                    continue

                raw_text = self.client.get_blob_text(token, repo_obj.owner, repo_obj.name, bsha)
                if raw_text is None or not raw_text.strip():
                    skipped_count += 1
                    continue

                # Sanitize untrusted repo text against secrets and prompt-injection delimiters
                scan = sanitize_untrusted_text(raw_text, neutralize_delimiters=True)
                clean_text = scan.sanitized_text
                c_hash = hashlib.sha256(clean_text.encode("utf-8")).hexdigest()
                total_bytes += fsize

                doc_id = f"gh:{repo_obj.id}:{target_branch}:{fpath}"
                if prev is not None:
                    vector_store.delete_document(doc_id)

                ext_clean = PurePosixPath(fpath).suffix.lower()
                ftype = ext_clean.lstrip(".") or "text"
                doc = Document(
                    document_id=doc_id,
                    source_name=PurePosixPath(fpath).name,
                    source_path=fpath,
                    file_type=ftype,
                    extracted_text=clean_text,
                    metadata=DocumentMetadata(
                        source_name=PurePosixPath(fpath).name,
                        source_path=fpath,
                        file_type=ftype,
                        file_extension=ext_clean,
                        file_size_bytes=fsize,
                        custom={
                            "project_id": project_id,
                            "repository_id": repo_obj.id,
                            "repository": repo_obj.full_name,
                            "branch": target_branch,
                            "commit_sha": commit_sha,
                            "blob_sha": bsha,
                            "source_type": "github_repository",
                        },
                    ),
                )
                docs_to_index.append(doc)
                pending_file_records.append((fpath, bsha, fsize, c_hash))

            # Remove deleted files from index and DB
            for old_path, old_row in existing_files.items():
                if old_path not in seen_paths:
                    vector_store.delete_document(f"gh:{repo_obj.id}:{target_branch}:{old_path}")
                    self.session.delete(old_row)

            if docs_to_index:
                indexing_pipeline.index_documents(docs_to_index)

            vector_store.persist(str(index_path))

            # Persist RepositoryFileIndex rows
            for fpath, bsha, fsize, c_hash in pending_file_records:
                prev = existing_files.get(fpath)
                doc_id = f"gh:{repo_obj.id}:{target_branch}:{fpath}"
                chunk_cnt = len(vector_store.get_by_document(doc_id))
                if prev is not None:
                    prev.blob_sha = bsha
                    prev.commit_sha = commit_sha
                    prev.file_size_bytes = fsize
                    prev.content_hash = c_hash
                    prev.chunk_count = chunk_cnt or prev.chunk_count
                    prev.indexed_at = utc_now()
                else:
                    self.session.add(
                        RepositoryFileIndex(
                            repository_id=repo_obj.id,
                            project_id=project_id,
                            file_path=fpath,
                            branch=target_branch,
                            blob_sha=bsha,
                            commit_sha=commit_sha,
                            file_size_bytes=fsize,
                            chunk_count=chunk_cnt,
                            content_hash=c_hash,
                        )
                    )

            repo_obj.ingestion_status = "completed"
            repo_obj.last_commit_sha = commit_sha
            repo_obj.last_indexed_at = utc_now()
            repo_obj.indexed_files_count = len(pending_file_records)
            repo_obj.indexed_chunks_count = vector_store.count()
            repo_obj.skipped_files_count = skipped_count
            repo_obj.total_bytes_indexed = total_bytes
            repo_obj.repo_metadata = {**(repo_obj.repo_metadata or {}), "tree_truncated": truncated}

            self.audits.record_event(
                project_id=project_id,
                actor_reference=user.id,
                action="github.repository_ingested",
                resource_type="connected_repository",
                resource_id=repo_obj.id,
                event_details={
                    "full_name": repo_obj.full_name,
                    "branch": target_branch,
                    "commit_sha": commit_sha,
                    "indexed_files": repo_obj.indexed_files_count,
                    "indexed_chunks": repo_obj.indexed_chunks_count,
                },
            )
            self.session.commit()
            return repo_obj
        except Exception as exc:
            self.session.rollback()
            refreshed = self.session.get(ConnectedRepository, repository_id)
            if refreshed is not None:
                refreshed.ingestion_status = "failed"
                refreshed.last_error = f"{type(exc).__name__}: {str(exc)[:300]}"
                self.session.commit()
            raise
        finally:
            with _INGESTION_LOCK:
                _ACTIVE_REPO_INGESTIONS.discard(repository_id)

    def retrieve_project_repository_context(
        self,
        project_id: str,
        query: str,
        repository_id: Optional[str] = None,
        top_k: int = 5,
    ) -> Tuple[List[Dict[str, Any]], Optional[str]]:
        """
        Retrieves evidence chunks from persisted project-scoped GitHub RAG indexes.
        Returns (evidence_items, rag_summary).
        """
        stmt = select(ConnectedRepository).where(
            ConnectedRepository.project_id == project_id,
            ConnectedRepository.ingestion_status == "completed",
        )
        if repository_id:
            stmt = stmt.where(ConnectedRepository.id == repository_id)
        repos = list(self.session.scalars(stmt).all())
        if not repos:
            return [], None

        combined_items: List[Dict[str, Any]] = []
        summaries: List[str] = []

        for repo_obj in repos:
            idx_path = Path(self.settings.rag_index_root).resolve() / project_id / repo_obj.id / "index.json"
            if not idx_path.exists():
                continue
            embed_model = resolve_embedding_model(index_path=str(idx_path))
            header = InMemoryVectorStore.inspect_index_file(str(idx_path))
            if header is not None:
                saved_dim = header.get("dimension")
                saved_model = header.get("embedding_model")
                if saved_dim is not None and saved_dim != embed_model.dimension:
                    raise PersistenceValidationError(
                        f"Persisted index for '{repo_obj.full_name}' uses dimension {saved_dim} "
                        f"but configured embedding dimension is {embed_model.dimension}. Re-index with force_reindex=True."
                    )
                if saved_model and saved_model != embed_model.model_name:
                    raise PersistenceValidationError(
                        f"Persisted index for '{repo_obj.full_name}' uses model '{saved_model}' "
                        f"but configured model is '{embed_model.model_name}'. Re-index with force_reindex=True."
                    )
            store = InMemoryVectorStore(dimension=embed_model.dimension, on_duplicate="overwrite")
            store.load(str(idx_path))
            if store.count() == 0:
                continue

            retrieval_svc = RetrievalService(vector_store=store, embedding_model=embed_model)
            rag_pipeline = RAGPipeline(
                retrieval_service=retrieval_svc,
                default_provider=self.settings.default_llm_provider,
            )
            rag_resp = rag_pipeline.query(query=query, strategy=RetrievalStrategy.HYBRID, top_k=top_k)
            if rag_resp.answer:
                summaries.append(f"[{repo_obj.full_name}@{repo_obj.selected_branch}] {rag_resp.answer}")
            for chunk in rag_resp.evidence:
                meta = getattr(chunk, "metadata", {}) or {}
                src = getattr(chunk, "source_path", None) or meta.get("source", "repository")
                combined_items.append({
                    "source_file": src,
                    "chunk_id": chunk.chunk_id,
                    "score": round(float(chunk.score), 4),
                    "snippet": (getattr(chunk, "text", "") or "")[:300],
                    "repository": repo_obj.full_name,
                    "branch": repo_obj.selected_branch,
                    "commit_sha": repo_obj.last_commit_sha,
                    "source_type": "github_repository",
                })

        combined_items.sort(key=lambda x: x["score"], reverse=True)
        return combined_items[:top_k], ("\n\n".join(summaries) if summaries else None)
