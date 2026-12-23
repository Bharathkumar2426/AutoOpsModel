"""auth.py - Authentication & Session Management Endpoints.

AutoOps AI - Phase 9: System Integration & Web Platform (Subphase 9.3)
"""

from email.message import EmailMessage
import hashlib
import os
import secrets
import smtplib
import time
from typing import Dict, Tuple
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...config import BackendSettings
from ...db.exceptions import DuplicateEntityError, PersistenceValidationError
from ...db.models import User
from ...db.services.auth_service import AuthService
from ...dependencies import get_app_settings, get_db
from ...schemas.auth import (
    ForgotPasswordRequest,
    LoginRequest,
    LogoutRequest,
    LogoutResponse,
    RefreshTokenRequest,
    RegisterRequest,
    ResetPasswordRequest,
    TokenPairResponse,
    UserResponse,
)
from ...security.dependencies import get_auth_service, get_current_user
from ...security.exceptions import AuthenticationError, AuthorizationError, PasswordPolicyError
from ...security import hash_password, validate_password_strength
from ...security.tokens import decode_access_token, revoke_access_token

_bearer_scheme = HTTPBearer(auto_error=False)
_ADMIN_SENDER_EMAIL = "laura.nanoteam03@gmail.com"
_PASSWORD_RESET_CODES: Dict[str, Tuple[str, float]] = {}

router = APIRouter(prefix="/auth")


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register User",
    description="Creates a new AutoOps user account with Argon2id password hashing.",
)
def register(
    payload: RegisterRequest,
    auth_service: AuthService = Depends(get_auth_service),
) -> UserResponse:
    try:
        user = auth_service.register_user(
            email=payload.email,
            display_name=payload.display_name,
            password=payload.password,
        )
        return UserResponse.model_validate(user)
    except DuplicateEntityError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except (PasswordPolicyError, PersistenceValidationError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post(
    "/login",
    response_model=TokenPairResponse,
    status_code=status.HTTP_200_OK,
    summary="User Login",
    description="Authenticates user credentials and issues a JWT access token and refresh token.",
)
def login(
    payload: LoginRequest,
    request: Request,
    auth_service: AuthService = Depends(get_auth_service),
) -> TokenPairResponse:
    tracker = getattr(request.app.state, "login_tracker", None)
    client_ip = request.client.host if request.client else "unknown"
    norm_email = payload.email.strip().lower() if isinstance(payload.email, str) else ""
    attempt_key = f"{norm_email}:{client_ip}"

    if tracker is not None:
        locked, retry_after = tracker.is_locked(attempt_key)
        if locked:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed login attempts. Please retry later.",
                headers={"Retry-After": str(retry_after)},
            )

    try:
        user, access_token, refresh_token, expires_in = auth_service.login(
            email=payload.email,
            password=payload.password,
        )
        if tracker is not None:
            tracker.record_success(attempt_key)
        return TokenPairResponse(
            access_token=access_token,
            refresh_token=refresh_token,
            token_type="bearer",
            expires_in=expires_in,
            user=UserResponse.model_validate(user),
        )
    except AuthenticationError as exc:
        if tracker is not None:
            locked, retry_after = tracker.record_failure(attempt_key)
            if locked:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many failed login attempts. Please retry later.",
                    headers={"Retry-After": str(retry_after)},
                ) from exc
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


@router.post(
    "/refresh",
    response_model=TokenPairResponse,
    status_code=status.HTTP_200_OK,
    summary="Refresh Session Tokens",
    description="Rotates a valid refresh token and detects token reuse/replay.",
)
def refresh_tokens(
    payload: RefreshTokenRequest,
    auth_service: AuthService = Depends(get_auth_service),
) -> TokenPairResponse:
    try:
        user, access_token, new_refresh_token, expires_in = auth_service.refresh_session(
            raw_refresh_token=payload.refresh_token,
        )
        return TokenPairResponse(
            access_token=access_token,
            refresh_token=new_refresh_token,
            token_type="bearer",
            expires_in=expires_in,
            user=UserResponse.model_validate(user),
        )
    except AuthenticationError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(exc),
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


@router.post(
    "/logout",
    response_model=LogoutResponse,
    status_code=status.HTTP_200_OK,
    summary="Logout & Revoke Session",
    description="Revokes the active refresh token (or all refresh tokens for the current user).",
)
def logout(
    payload: LogoutRequest | None = None,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    current_user: User = Depends(get_current_user),
    auth_service: AuthService = Depends(get_auth_service),
    settings: BackendSettings = Depends(get_app_settings),
) -> LogoutResponse:
    try:
        raw_token = payload.refresh_token if payload is not None else None
        auth_service.logout(user=current_user, raw_refresh_token=raw_token)
        if credentials is not None and credentials.credentials:
            try:
                claims = decode_access_token(credentials.credentials, settings)
                revoke_access_token(claims.get("jti", ""), claims.get("exp"))
            except Exception:
                pass
        return LogoutResponse(message="Logged out successfully.")
    except AuthorizationError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc


@router.get(
    "/me",
    response_model=UserResponse,
    status_code=status.HTTP_200_OK,
    summary="Current User Profile",
    description="Returns the authenticated user's profile without sensitive credentials.",
)
def get_me(current_user: User = Depends(get_current_user)) -> UserResponse:
    return UserResponse.model_validate(current_user)


@router.post(
    "/forgot-password",
    status_code=status.HTTP_200_OK,
    summary="Send Password Reset Verification Code",
)
def forgot_password(
    payload: ForgotPasswordRequest,
    db: Session = Depends(get_db),
) -> dict:
    norm_email = payload.email.strip().lower()
    user = db.scalars(select(User).where(User.email == norm_email)).first()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account found with that email address.",
        )

    dotenv: Dict[str, str] = {}
    try:
        from pathlib import Path
        env_file = Path(".env")
        if env_file.is_file():
            for raw_line in env_file.read_text(encoding="utf-8").splitlines():
                line = raw_line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                dotenv[k.strip()] = v.strip().strip('"').strip("'")
    except Exception:
        pass
    smtp_password = (
        os.environ.get("AUTOOPS_SMTP_PASSWORD")
        or os.environ.get("GMAIL_APP_PASSWORD")
        or dotenv.get("AUTOOPS_SMTP_PASSWORD")
        or dotenv.get("GMAIL_APP_PASSWORD")
        or ""
    ).strip()
    smtp_user = (
        os.environ.get("AUTOOPS_SMTP_USER")
        or dotenv.get("AUTOOPS_SMTP_USER")
        or _ADMIN_SENDER_EMAIL
    ).strip()
    if not smtp_password:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                f"Email sending is not configured yet for {smtp_user}. "
                "Please provide a Gmail App Password in AUTOOPS_SMTP_PASSWORD in .env."
            ),
        )

    code = f"{secrets.randbelow(900000) + 100000}"
    code_hash = hashlib.sha256(code.encode("utf-8")).hexdigest()
    _PASSWORD_RESET_CODES[norm_email] = (code_hash, time.time() + 900.0)

    msg = EmailMessage()
    msg["Subject"] = "AutoOps AI — Password Reset Verification Code"
    msg["From"] = smtp_user
    msg["To"] = norm_email
    msg.set_content(
        f"Hello {user.display_name},\n\n"
        f"Your AutoOps AI password reset verification code is: {code}\n\n"
        f"This code expires in 15 minutes.\n"
        f"If you did not request this, you can safely ignore this email."
    )

    last_exc: Exception | None = None
    for use_ssl, port in ((True, 465), (False, 587)):
        try:
            if use_ssl:
                with smtplib.SMTP_SSL("smtp.gmail.com", port, timeout=10) as server:
                    server.login(smtp_user, smtp_password)
                    server.send_message(msg)
            else:
                with smtplib.SMTP("smtp.gmail.com", port, timeout=10) as server:
                    server.ehlo()
                    server.starttls()
                    server.ehlo()
                    server.login(smtp_user, smtp_password)
                    server.send_message(msg)
            last_exc = None
            break
        except Exception as exc:
            last_exc = exc

    if last_exc is not None:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to send verification email from {smtp_user}: {last_exc}",
        ) from last_exc

    return {
        "sent": True,
        "sender": smtp_user,
        "message": f"Verification code sent to {norm_email} from {smtp_user}.",
    }


@router.post(
    "/reset-password",
    status_code=status.HTTP_200_OK,
    summary="Verify Code & Save New Password",
)
def reset_password(
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
) -> dict:
    norm_email = payload.email.strip().lower()
    entry = _PASSWORD_RESET_CODES.get(norm_email)
    if not entry:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active verification code found. Please request a new code.",
        )

    expected_hash, expires_at = entry
    if time.time() > expires_at:
        _PASSWORD_RESET_CODES.pop(norm_email, None)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification code has expired. Please request a new code.",
        )

    submitted_hash = hashlib.sha256(payload.code.strip().encode("utf-8")).hexdigest()
    if not secrets.compare_digest(expected_hash, submitted_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid verification code.",
        )

    user = db.scalars(select(User).where(User.email == norm_email)).first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    try:
        validate_password_strength(payload.new_password)
    except PasswordPolicyError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    user.password_hash = hash_password(payload.new_password)
    db.commit()
    _PASSWORD_RESET_CODES.pop(norm_email, None)
    return {"reset": True, "message": "Password updated successfully. You can now sign in."}
