from database import (
    DATABASE_PATH,
    BeerShoutDB,
    BeerShoutUseDB,
    BillingCycleDB,
    EmployeeDB,
    InventoryHistoryDB,
    InventoryVarianceDB,
    MenuItemDB,
    MerchItemDB,
    MerchPurchaseDB,
    OrderDB,
    PieDayAuditDB,
    PieDayBakeryDB,
    PieDayEventDB,
    PieDayLedgerEntryDB,
    PieDayMenuItemDB,
    PieDayOrderDB,
    PieDayRefundDB,
    RestockCorrectionDB,
    RestockLineDB,
    RestockRunDB,
    SettingsDB,
    create_db_and_tables,
    db,
    engine,
)
from fastapi import FastAPI, APIRouter, File, Header, HTTPException, UploadFile
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import asyncio
import base64
import json
import os
import logging
import secrets
import smtplib
import ssl
import sys
import unicodedata
from email.message import EmailMessage
from email.utils import getaddresses
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import Any, Dict, List, Literal, Optional, Sequence, Tuple, Union
import uuid
from datetime import date, datetime, timezone, timedelta
from decimal import Decimal, InvalidOperation
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl import load_workbook
from sqlmodel import Session, select
import io
import json
import sqlite3
import zipfile
from fastapi.responses import HTMLResponse, StreamingResponse
from urllib.parse import urlencode
import requests
import re
import cv2
import numpy as np
from rapidocr_onnxruntime import RapidOCR

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')
# Keep mail settings outside the installed application files so updates do not
# overwrite them. Loading this in development too means the exact same email
# setup can be tested before a beta installer is built.
load_dotenv(Path(os.environ.get("LOCALAPPDATA", Path.home())) / "JoeRoom" / ".env")

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

MAX_BACKUP_BYTES = 128 * 1024 * 1024
# Electron supplies its package version whenever it starts the local backend.
# This avoids a second hard-coded version that can drift from a release.
APP_VERSION = os.environ.get("JOEROOM_APP_VERSION", "Development build")
APP_DATA_DIR = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "JoeRoom"
GMAIL_OAUTH_CLIENT_PATH = APP_DATA_DIR / "gmail-oauth-client.json"
GMAIL_OAUTH_TOKEN_PATH = APP_DATA_DIR / "gmail-oauth-token.json"
GMAIL_OAUTH_REDIRECT_URI = "http://127.0.0.1:8000/api/settings/gmail/oauth-callback"
GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send"
GMAIL_OAUTH_STATES: Dict[str, datetime] = {}
LOCAL_RECEIPT_OCR: Optional[RapidOCR] = None
MERCH_SESSIONS: Dict[str, datetime] = {}


def _parse_timestamp(value: Optional[str]) -> Optional[datetime]:
    """Parse legacy and current ISO timestamps as UTC-aware datetimes."""
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _committee_recipients(value: str) -> List[str]:
    """Accept a comma or semicolon separated list of committee email addresses."""
    addresses = []
    for _, address in getaddresses([value.replace(";", ",")]):
        address = address.strip()
        if address and "@" in address:
            addresses.append(address)
    return addresses


def _mail_delivery_configured() -> bool:
    host = os.environ.get("JOEROOM_SMTP_HOST")
    username = os.environ.get("JOEROOM_SMTP_USERNAME", "")
    password = os.environ.get("JOEROOM_SMTP_PASSWORD", "")
    sender = os.environ.get("JOEROOM_SMTP_SENDER") or username
    # Some internal SMTP relays authenticate by network address rather than
    # password; authenticated providers such as Gmail need all three fields.
    return bool(host and sender and (not username or password))


class GmailAPIError(RuntimeError):
    """A safe, user-facing failure while using Gmail's HTTPS API."""


def _read_json_object(path: Path) -> Optional[Dict[str, Any]]:
    """Read a small local JSON object, returning None when it does not exist."""
    if not path.exists():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise GmailAPIError(f"The Gmail setup file at {path.name} is not valid JSON.") from exc
    if not isinstance(payload, dict):
        raise GmailAPIError(f"The Gmail setup file at {path.name} must contain a JSON object.")
    return payload


def _write_gmail_private_json(path: Path, payload: Dict[str, Any]) -> None:
    """Keep OAuth material outside the installed application and source tree."""
    try:
        APP_DATA_DIR.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    except OSError as exc:
        raise GmailAPIError("JoeRoom could not save the Gmail connection on this device.") from exc


def _validate_gmail_oauth_client(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Validate a downloaded Google OAuth Web application client file."""
    client = payload.get("web")
    if not isinstance(client, dict):
        raise GmailAPIError(
            "Choose the JSON downloaded for a Google OAuth Web application client."
        )

    client_id = str(client.get("client_id", "")).strip()
    client_secret = str(client.get("client_secret", "")).strip()
    redirect_uris = client.get("redirect_uris", [])
    if not client_id or not client_secret:
        raise GmailAPIError("The Google client file is missing its client ID or client secret.")
    if not isinstance(redirect_uris, list) or GMAIL_OAUTH_REDIRECT_URI not in redirect_uris:
        raise GmailAPIError(
            "The Google client must include this authorised redirect URI: "
            f"{GMAIL_OAUTH_REDIRECT_URI}"
        )
    return client


def _load_gmail_oauth_client() -> Dict[str, Any]:
    payload = _read_json_object(GMAIL_OAUTH_CLIENT_PATH)
    if payload is None:
        raise GmailAPIError(
            "Add the Google OAuth client JSON first, then connect the Gmail sender account."
        )
    return _validate_gmail_oauth_client(payload)


def _gmail_oauth_client_configured() -> bool:
    try:
        _load_gmail_oauth_client()
    except GmailAPIError:
        return False
    return True


def _load_gmail_oauth_token() -> Optional[Dict[str, Any]]:
    return _read_json_object(GMAIL_OAUTH_TOKEN_PATH)


def _gmail_api_ready() -> bool:
    try:
        token = _load_gmail_oauth_token() or {}
        _load_gmail_oauth_client()
    except GmailAPIError:
        return False
    return bool(token.get("refresh_token") and token.get("email"))


def _gmail_account_email() -> str:
    try:
        token = _load_gmail_oauth_token() or {}
    except GmailAPIError:
        return ""
    return str(token.get("email", "")).strip()


def _google_response_json(response: requests.Response, failure_message: str) -> Dict[str, Any]:
    try:
        payload = response.json()
    except ValueError as exc:
        raise GmailAPIError(failure_message) from exc
    if not isinstance(payload, dict):
        raise GmailAPIError(failure_message)
    return payload


def _refresh_gmail_access_token_sync() -> Dict[str, Any]:
    """Refresh a saved Gmail OAuth token only when its short-lived access token expires."""
    client = _load_gmail_oauth_client()
    token = _load_gmail_oauth_token() or {}
    refresh_token = str(token.get("refresh_token", "")).strip()
    if not refresh_token:
        raise GmailAPIError("Gmail is not connected. Select Connect Gmail and authorise the sender account.")

    expires_at = _parse_timestamp(token.get("expires_at"))
    if token.get("access_token") and expires_at and expires_at > datetime.now(timezone.utc) + timedelta(seconds=60):
        return token

    try:
        response = requests.post(
            "https://oauth2.googleapis.com/token",
            data={
                "client_id": client["client_id"],
                "client_secret": client["client_secret"],
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
            timeout=15,
        )
    except requests.RequestException as exc:
        raise GmailAPIError("JoeRoom could not reach Google over HTTPS. Check the internet connection.") from exc

    if not response.ok:
        raise GmailAPIError("Google rejected the saved Gmail connection. Select Connect Gmail and try again.")
    refreshed = _google_response_json(response, "Google returned an invalid Gmail access response.")
    access_token = str(refreshed.get("access_token", "")).strip()
    if not access_token:
        raise GmailAPIError("Google did not provide an access token. Select Connect Gmail and try again.")

    token["access_token"] = access_token
    token["expires_at"] = (
        datetime.now(timezone.utc) + timedelta(seconds=int(refreshed.get("expires_in", 3600)))
    ).isoformat()
    _write_gmail_private_json(GMAIL_OAUTH_TOKEN_PATH, token)
    return token


def _complete_gmail_oauth_sync(code: str) -> str:
    """Exchange the one-time browser code and remember the authorised Gmail account."""
    client = _load_gmail_oauth_client()
    try:
        response = requests.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": client["client_id"],
                "client_secret": client["client_secret"],
                "redirect_uri": GMAIL_OAUTH_REDIRECT_URI,
                "grant_type": "authorization_code",
            },
            timeout=15,
        )
    except requests.RequestException as exc:
        raise GmailAPIError("JoeRoom could not reach Google over HTTPS. Check the internet connection.") from exc

    if not response.ok:
        raise GmailAPIError(
            "Google could not complete the sign-in. Check the redirect URI in the Google client setup and try again."
        )
    token = _google_response_json(response, "Google returned an invalid Gmail sign-in response.")
    access_token = str(token.get("access_token", "")).strip()
    refresh_token = str(token.get("refresh_token", "")).strip()
    if not access_token or not refresh_token:
        raise GmailAPIError(
            "Google did not provide a reusable Gmail connection. Select Connect Gmail again and approve access."
        )

    try:
        profile_response = requests.get(
            "https://www.googleapis.com/oauth2/v3/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
            timeout=15,
        )
    except requests.RequestException as exc:
        raise GmailAPIError("Gmail was authorised, but JoeRoom could not confirm the sender account.") from exc
    if not profile_response.ok:
        raise GmailAPIError("Gmail was authorised, but JoeRoom could not confirm the sender account.")
    profile = _google_response_json(profile_response, "Google returned an invalid sender account response.")
    email = str(profile.get("email", "")).strip()
    if not email or "@" not in email:
        raise GmailAPIError("Google did not return a valid sender email address.")

    token["email"] = email
    token["expires_at"] = (
        datetime.now(timezone.utc) + timedelta(seconds=int(token.get("expires_in", 3600)))
    ).isoformat()
    _write_gmail_private_json(GMAIL_OAUTH_TOKEN_PATH, token)
    return email


def _add_email_attachment(
    message: EmailMessage,
    attachment: Optional[Union[Tuple[str, bytes, str], Sequence[Tuple[str, bytes, str]]]],
) -> None:
    """Attach one or more generated files while keeping ordinary alerts plain and small.

    Existing callers pass a single ``(filename, bytes, media type)`` tuple.  The
    sequence form is used when one notification needs to carry a related set of
    files, such as the billing workbook and aggregate sales PDF.
    """
    if not attachment:
        return

    if (
        isinstance(attachment, tuple)
        and len(attachment) == 3
        and isinstance(attachment[0], str)
    ):
        attachments = [attachment]
    else:
        attachments = list(attachment)

    for filename, content, media_type in attachments:
        maintype, subtype = media_type.split("/", 1)
        message.add_attachment(
            content,
            maintype=maintype,
            subtype=subtype,
            filename=filename,
        )


def _send_gmail_api_email_sync(
    recipients: List[str],
    subject: str,
    body: str,
    attachment: Optional[Union[Tuple[str, bytes, str], Sequence[Tuple[str, bytes, str]]]] = None,
) -> None:
    """Send a committee alert through Gmail's HTTPS API instead of blocked SMTP."""
    token = _refresh_gmail_access_token_sync()
    sender = str(token.get("email", "")).strip()
    access_token = str(token.get("access_token", "")).strip()
    if not sender or not access_token:
        raise GmailAPIError("Gmail is not connected. Select Connect Gmail and authorise the sender account.")

    message = EmailMessage()
    message["From"] = sender
    message["To"] = ", ".join(recipients)
    message["Subject"] = subject
    message.set_content(body)
    _add_email_attachment(message, attachment)
    raw_message = base64.urlsafe_b64encode(message.as_bytes()).decode("ascii")

    try:
        response = requests.post(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
            headers={"Authorization": f"Bearer {access_token}"},
            json={"raw": raw_message},
            timeout=15,
        )
    except requests.RequestException as exc:
        raise GmailAPIError("JoeRoom could not reach Gmail over HTTPS. Check the internet connection.") from exc

    if response.status_code == 401:
        raise GmailAPIError("The Gmail connection has expired. Select Connect Gmail and authorise it again.")
    if response.status_code == 403:
        raise GmailAPIError("Google did not allow JoeRoom to send from this account. Reconnect Gmail and approve send access.")
    if not response.ok:
        raise GmailAPIError("Gmail could not send the email. Check the connected Gmail account and try again.")


def _send_email_sync(
    recipients: List[str],
    subject: str,
    body: str,
    attachment: Optional[Union[Tuple[str, bytes, str], Sequence[Tuple[str, bytes, str]]]] = None,
) -> None:
    """Send a small plain-text email through the committee's configured SMTP service."""
    host = os.environ["JOEROOM_SMTP_HOST"]
    try:
        port = int(os.environ.get("JOEROOM_SMTP_PORT", "587"))
    except ValueError as exc:
        raise RuntimeError("JOEROOM_SMTP_PORT must be a number") from exc

    username = os.environ.get("JOEROOM_SMTP_USERNAME", "")
    password = os.environ.get("JOEROOM_SMTP_PASSWORD", "")
    sender = os.environ.get("JOEROOM_SMTP_SENDER") or username
    use_ssl = os.environ.get("JOEROOM_SMTP_USE_SSL", "false").lower() == "true"
    use_starttls = os.environ.get("JOEROOM_SMTP_USE_STARTTLS", "true").lower() != "false"

    message = EmailMessage()
    message["From"] = sender
    message["To"] = ", ".join(recipients)
    message["Subject"] = subject
    message.set_content(body)
    _add_email_attachment(message, attachment)

    if use_ssl:
        client = smtplib.SMTP_SSL(host, port, timeout=12, context=ssl.create_default_context())
    else:
        client = smtplib.SMTP(host, port, timeout=12)

    with client:
        if not use_ssl and use_starttls:
            client.starttls(context=ssl.create_default_context())
        if username:
            client.login(username, password)
        client.send_message(message)


def _email_failure_reason(error: Exception) -> str:
    """Return an actionable SMTP error without exposing account credentials."""
    if isinstance(error, smtplib.SMTPAuthenticationError):
        return (
            "Gmail rejected the sign-in. Use a current 16-character Google App Password "
            "(without spaces), not the normal Gmail password."
        )
    if isinstance(error, smtplib.SMTPRecipientsRefused):
        return "The committee email address was refused. Check the address and try again."
    if isinstance(error, smtplib.SMTPNotSupportedError):
        return "The mail server does not support the selected security setting."
    if isinstance(error, (smtplib.SMTPConnectError, smtplib.SMTPServerDisconnected, TimeoutError, OSError)):
        return (
            "JoeRoom could not reach Gmail. Check the internet connection and ensure "
            "smtp.gmail.com on port 587 is allowed by the network."
        )
    return "The mail server could not send the email. Check the Gmail SMTP settings and try again."


async def _send_committee_email(
    subject: str,
    body: str,
    attachment: Optional[Union[Tuple[str, bytes, str], Sequence[Tuple[str, bytes, str]]]] = None,
) -> Dict[str, Any]:
    settings = await db.settings.find_one({}, {"_id": 0}) or {}
    recipients = _committee_recipients(settings.get("committee_notification_email", ""))
    if not recipients:
        return {"sent": False, "reason": "No committee notification email is configured."}
    if _gmail_api_ready():
        try:
            await asyncio.to_thread(
                _send_gmail_api_email_sync,
                recipients,
                subject,
                body,
                attachment,
            )
        except GmailAPIError as exc:
            logger.warning("Could not send JoeRoom Gmail API notification: %s", exc)
            return {"sent": False, "reason": str(exc)}
        except Exception:
            logger.exception("Could not send JoeRoom Gmail API notification")
            return {"sent": False, "reason": "Gmail could not send the email. Check the connection and try again."}
        return {"sent": True, "delivery_method": "gmail_api"}

    if _mail_delivery_configured():
        try:
            await asyncio.to_thread(
                _send_email_sync,
                recipients,
                subject,
                body,
                attachment,
            )
        except Exception as exc:  # The card is still created when email is unavailable.
            logger.exception("Could not send JoeRoom committee notification: %s", exc)
            return {"sent": False, "reason": _email_failure_reason(exc)}
        return {"sent": True, "delivery_method": "smtp"}

    return {
        "sent": False,
        "reason": "Email delivery has not been configured. Add the Google OAuth client file and connect Gmail.",
    }


async def _archive_expired_temporary_employees() -> None:
    """Hide visitor cards after their stated expiry while preserving their history."""
    now = datetime.now(timezone.utc)
    active_employees = await db.employees.find({"active": True}, {"_id": 0}).to_list(10000)
    for employee in active_employees:
        expires_at = _parse_timestamp(employee.get("temporary_expires_at"))
        if employee.get("temporary") and expires_at and expires_at <= now:
            await db.employees.update_one(
                {"id": employee["id"]},
                {"$set": {"active": False}},
            )


def _temporary_expiry_at_end_of_day() -> str:
    local_now = datetime.now().astimezone()
    return local_now.replace(hour=23, minute=59, second=59, microsecond=0).isoformat()


def _backup_timestamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")


def _database_snapshot_bytes() -> bytes:
    """Create a consistent SQLite snapshot without asking the user to close JoeRoom."""
    try:
        source = sqlite3.connect(str(DATABASE_PATH))
        destination = sqlite3.connect(":memory:")
        try:
            source.backup(destination)
            return destination.serialize()
        finally:
            destination.close()
            source.close()
    except sqlite3.Error as exc:
        raise HTTPException(status_code=500, detail=f"Could not create a database backup: {exc}") from exc


def _build_data_archive(include_transfer_readme: bool = False) -> bytes:
    database_bytes = _database_snapshot_bytes()
    manifest = {
        "format": "JoeRoom data backup",
        "format_version": 1,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "database_filename": "JoeRoom.db",
    }
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("JoeRoom.db", database_bytes)
        archive.writestr("manifest.json", json.dumps(manifest, indent=2))
        if include_transfer_readme:
            archive.writestr(
                "README.txt",
                "JOEROOM DATA TRANSFER KIT\n\n"
                "This archive contains a consistent copy of JoeRoom.db, including the roster, "
                "balances, orders, settings, and billing-cycle history.\n\n"
                "To restore it on another PC:\n"
                "1. Install the matching JoeRoom Setup EXE and open JoeRoom once.\n"
                "2. In Settings, choose Restore JoeRoom data and select this ZIP file.\n"
                "3. Restart JoeRoom when prompted.\n\n"
                "This data kit does not include the installer. Add the current JoeRoom Setup EXE "
                "to the same transfer folder before moving PCs.\n",
            )
    return output.getvalue()


def _extract_and_validate_restore_database(filename: str, contents: bytes) -> bytes:
    if len(contents) > MAX_BACKUP_BYTES:
        raise HTTPException(status_code=413, detail="The backup file is too large.")

    database_bytes = contents
    if filename.lower().endswith(".zip"):
        try:
            with zipfile.ZipFile(io.BytesIO(contents)) as archive:
                database_entry = next(
                    (
                        entry
                        for entry in archive.infolist()
                        if Path(entry.filename).name.lower() == "joeroom.db"
                    ),
                    None,
                )
                if database_entry is None:
                    raise HTTPException(
                        status_code=422,
                        detail="That ZIP does not contain a JoeRoom.db backup.",
                    )
                if database_entry.file_size > MAX_BACKUP_BYTES:
                    raise HTTPException(status_code=413, detail="The database in that ZIP is too large.")
                database_bytes = archive.read(database_entry)
        except zipfile.BadZipFile as exc:
            raise HTTPException(status_code=422, detail="The selected file is not a valid ZIP backup.") from exc

    if not database_bytes:
        raise HTTPException(status_code=422, detail="The selected backup is empty.")

    try:
        connection = sqlite3.connect(":memory:")
        try:
            connection.deserialize(database_bytes)
            tables = {
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table'"
                )
            }
            required_tables = {"settings", "employees", "menu_items", "orders"}
            if not required_tables.issubset(tables):
                raise HTTPException(
                    status_code=422,
                    detail="That file is not a complete JoeRoom database backup.",
                )
            integrity = connection.execute("PRAGMA integrity_check").fetchone()[0]
            if integrity != "ok":
                raise HTTPException(status_code=422, detail="The selected database failed its integrity check.")
        finally:
            connection.close()
    except sqlite3.Error as exc:
        raise HTTPException(status_code=422, detail="The selected file is not a valid SQLite database.") from exc

    return database_bytes

# =====================
# MODELS
# =====================

class Settings(BaseModel):
    model_config = ConfigDict(extra="ignore")
    committee_pin: str
    setup_completed: bool = False
    last_billing_export_date: Optional[str] = None
    app_version: str = APP_VERSION
    warning_balance_threshold: float = 40.0
    warning_days_threshold: int = 14
    blacklist_balance_threshold: float = 100.0
    blacklist_days_threshold: int = 28
    immediate_blacklist_balance_threshold: float = 200.0
    committee_notification_email: str = ""
    email_notifications_ready: bool = False
    email_delivery_method: str = ""
    gmail_oauth_client_configured: bool = False
    gmail_api_ready: bool = False
    gmail_account_email: str = ""
    theme_mode: str = "standard"
    variance_missing_units_threshold: int = 2
    variance_loss_value_threshold: float = 10.0

class SettingsUpdate(BaseModel):
    committee_pin: Optional[str] = None
    last_billing_export_date: Optional[str] = None
    warning_balance_threshold: Optional[float] = None
    warning_days_threshold: Optional[int] = None
    blacklist_balance_threshold: Optional[float] = None
    blacklist_days_threshold: Optional[int] = None
    immediate_blacklist_balance_threshold: Optional[float] = None
    committee_notification_email: Optional[str] = None
    theme_mode: Optional[Literal["standard", "christmas", "easter", "halloween", "matariki", "auto"]] = None
    variance_missing_units_threshold: Optional[int] = Field(default=None, ge=1)
    variance_loss_value_threshold: Optional[float] = Field(default=None, ge=0)

class SetupRequest(BaseModel):
    committee_pin: str

class ResetPinRequest(BaseModel):
    new_pin: str

class CommitteeLoginRequest(BaseModel):
    pin: str

class Employee(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    service_number: str = ""
    first_name: str
    last_name: str
    display_name: str
    balance: float = 0.0
    active: bool = True
    blacklisted: bool = False
    balance_exceeded_since: Optional[str] = None
    blacklist_exceeded_since: Optional[str] = None
    committee_blacklisted: bool = False
    temporary: bool = False
    temporary_expires_at: Optional[str] = None
    self_registered: bool = False
    photo: Optional[str] = None
    pie_day_reserved: float = 0.0
    merged_into_employee_id: Optional[str] = None
    merged_at: Optional[str] = None
    merge_reason: Optional[str] = None
    merged_balance_snapshot: Optional[float] = None

class EmployeeCreate(BaseModel):
    service_number: Optional[str] = ""
    first_name: str
    last_name: str
    display_name: str
    balance: float = 0.0
    active: bool = True
    photo: Optional[str] = None

class EmployeeUpdate(BaseModel):
    service_number: Optional[str] = None
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    display_name: Optional[str] = None
    balance: Optional[float] = None
    active: Optional[bool] = None
    blacklisted: Optional[bool] = None
    temporary: Optional[bool] = None
    temporary_expires_at: Optional[str] = None
    photo: Optional[str] = None


class EmployeeMergeRequest(BaseModel):
    survivor_id: str
    duplicate_id: str
    reason: str = Field(min_length=3, max_length=500)


class MerchSessionRequest(BaseModel):
    pin: str = Field(min_length=1, max_length=20)


class MerchItemCreate(BaseModel):
    name: str = Field(min_length=1, max_length=180)
    price: float = Field(ge=0)
    cost_price: Optional[float] = Field(default=None, ge=0)
    current_stock: int = Field(default=0, ge=0)


class MerchItemUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=180)
    price: Optional[float] = Field(default=None, ge=0)
    cost_price: Optional[float] = Field(default=None, ge=0)
    current_stock: Optional[int] = Field(default=None, ge=0)
    active: Optional[bool] = None


class MerchPurchaseLine(BaseModel):
    merch_item_id: str
    quantity: int = Field(gt=0)


class MerchPurchaseRequest(BaseModel):
    employee_id: str
    items: List[MerchPurchaseLine] = Field(min_length=1)


class InventoryReconciliationRequest(BaseModel):
    menu_item_id: str
    stock_location: Literal["ready", "storage"] = "ready"
    actual_quantity: int = Field(ge=0)
    note: str = Field(default="", max_length=500)
    confirmed: bool = False


class SelfRegistrationRequest(BaseModel):
    first_name: str = Field(min_length=1, max_length=80)
    last_name: str = Field(min_length=1, max_length=80)
    service_number: Optional[str] = Field(default="", max_length=80)
    temporary: bool = True


class FeedbackRequest(BaseModel):
    category: str = Field(min_length=1, max_length=40)
    message: str = Field(min_length=1, max_length=2000)
    contact_details: Optional[str] = Field(default="", max_length=160)


class MenuItem(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    category: str
    price_group: str
    price: float
    current_stock: int
    storage_stock: int = 0
    reorder_level: int
    reorder_trigger_level: int = 0
    active: bool = True
    discount_active: bool = False
    discount_price: Optional[float] = None
    created_at: Optional[str] = None
    regular_price: Optional[float] = None
    cost_price: Optional[float] = None
    pending_sale_price: Optional[float] = None
    pending_sale_price_context: Optional[Dict[str, Any]] = None

class MenuItemCreate(BaseModel):
    name: str
    category: str
    price_group: str
    price: float
    current_stock: int = Field(ge=0)
    storage_stock: int = Field(default=0, ge=0)
    reorder_level: int = Field(ge=0)
    reorder_trigger_level: Optional[int] = Field(default=None, ge=0)
    active: bool = True
    discount_active: bool = False
    discount_price: Optional[float] = None
    cost_price: Optional[float] = Field(default=None, ge=0)
class MenuItemUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    price_group: Optional[str] = None
    price: Optional[float] = None
    current_stock: Optional[int] = Field(default=None, ge=0)
    storage_stock: Optional[int] = Field(default=None, ge=0)
    reorder_level: Optional[int] = Field(default=None, ge=0)
    reorder_trigger_level: Optional[int] = Field(default=None, ge=0)
    active: Optional[bool] = None
    discount_active: Optional[bool] = None
    discount_price: Optional[float] = None
    cost_price: Optional[float] = Field(default=None, ge=0)

class OrderItemInput(BaseModel):
    menu_item_id: str
    quantity: int = Field(gt=0)

class OrderCreate(BaseModel):
    employee_id: str
    items: List[OrderItemInput] = Field(min_length=1)


class BeerShoutStartRequest(BaseModel):
    shouter_employee_id: str
    maximum_amount: float = Field(gt=0)
    expires_at: str


class BeerShoutCheckoutRequest(BaseModel):
    checkout_id: str = Field(min_length=1, max_length=100)
    employee_id: str
    items: List[OrderItemInput] = Field(min_length=1)

class OrderEditRequest(BaseModel):
    employee_id: Optional[str] = None
    items: Optional[List[OrderItemInput]] = None

class OrderItem(BaseModel):
    # Keep legacy order-item JSON unchanged unless a newly discounted sale adds
    # explicit sale metadata. Frozen billing snapshots depend on that shape.
    model_config = ConfigDict(extra="allow")
    menu_item_id: str
    menu_item_name: str
    quantity: int
    price_at_time: float


def _is_half_dollar_price(value: float) -> bool:
    return (_money(value) * 2) % 1 == 0


def _validate_discount(item: Dict[str, Any], update: Dict[str, Any]) -> None:
    active = bool(update.get("discount_active", item.get("discount_active", False)))
    discount_price = update.get("discount_price", item.get("discount_price"))
    regular_price = float(update.get("price", item.get("price", 0)))
    if not active:
        return
    if discount_price is None:
        raise HTTPException(status_code=422, detail="Choose a discounted sale price before turning a discount on.")
    if not _is_half_dollar_price(float(discount_price)):
        raise HTTPException(status_code=422, detail="Discounted sale prices must use $0.50 steps.")
    if float(discount_price) < 0.5 or float(discount_price) >= regular_price:
        raise HTTPException(status_code=422, detail="The discounted sale price must be at least $0.50 and lower than the regular price.")


def _sale_price(item: Dict[str, Any]) -> float:
    if item.get("discount_active") and item.get("discount_price") is not None:
        return float(item["discount_price"])
    return float(item["price"])


def _menu_item_for_client(item: Dict[str, Any]) -> Dict[str, Any]:
    """Expose the live sale price while retaining the crossed-out regular price for staff."""
    result = dict(item)
    result["regular_price"] = float(item["price"])
    result["price"] = _sale_price(item)
    return result

class Order(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    employee_id: str
    employee_name: str
    order_date: str
    items: List[OrderItem]
    total_amount: float
    exported: bool = False
    export_date: Optional[str] = None

class InventoryAdjustment(BaseModel):
    menu_item_id: str
    quantity_change: int
    stock_location: Literal["ready", "storage"] = "ready"
    reason: Optional[str] = ""


class InventoryMovePhysicalCheck(BaseModel):
    expected_quantity: int = Field(ge=0)
    actual_quantity: int = Field(ge=0)
    note: str = Field(default="", max_length=500)


class InventoryMoveToSale(BaseModel):
    menu_item_id: str
    quantity: int = Field(gt=0)
    reason: Optional[str] = ""
    restock_line_id: Optional[str] = None
    use_legacy_stock: bool = False
    price_action: Literal["use_batch_price", "keep_current_price"] = "use_batch_price"
    price_conflict_choice: Optional[Literal["keep_queued", "use_incoming"]] = None
    physical_check: Optional[InventoryMovePhysicalCheck] = None


class RestockReceipt(BaseModel):
    file_name: str = Field(min_length=1, max_length=180)
    note: str = Field(default="", max_length=240)
    file_data: Optional[str] = None


class ReceiptPreviewPart(BaseModel):
    file_name: str = Field(min_length=1, max_length=180)
    file_data: str = Field(min_length=20)


class ReceiptPreviewRequest(BaseModel):
    parts: List[ReceiptPreviewPart] = Field(
        min_length=1,
        max_length=12,
        description="Upload between 1 and 12 receipt images per preview.",
    )


class RestockLineCreate(BaseModel):
    menu_item_id: str
    receipt_description: str = Field(min_length=1, max_length=240)
    pack_count: int = Field(gt=0)
    units_per_pack: int = Field(gt=0)
    total_cost: float = Field(ge=0)
    future_sale_price: float = Field(gt=0)


class RestockLineCorrection(BaseModel):
    receipt_description: str = Field(min_length=1, max_length=240)
    pack_count: int = Field(gt=0)
    units_per_pack: int = Field(gt=0)
    total_cost: float = Field(ge=0)
    future_sale_price: float = Field(gt=0)
    reason: str = Field(min_length=3, max_length=500)
    remove_entire_line: bool = False
    remove_ready_stock: bool = False


class RestockCreate(BaseModel):
    restock_date: str
    supplier_summary: str = Field(default="", max_length=240)
    receipts: List[RestockReceipt] = Field(default_factory=list)
    notes: str = Field(default="", max_length=1000)
    lines: List[RestockLineCreate] = Field(min_length=1)

class InventoryHistory(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    menu_item_id: str
    menu_item_name: str
    action: str
    quantity_change: int
    stock_location: str = "ready"
    reason: str
    date: str


async def _apply_pending_sale_price_if_empty(menu_item_id: str, new_ready_stock: int) -> None:
    """Policy 2 applies the chosen future price only after mixed ready stock is gone."""
    if new_ready_stock > 0:
        return
    item = await db.menu_items.find_one({"id": menu_item_id}, {"_id": 0})
    if item and item.get("pending_sale_price") is not None:
        price = float(item["pending_sale_price"])
        await db.menu_items.update_one(
            {"id": menu_item_id},
            {"$set": {
                "price": price,
                "price_group": f"${price:.2f}",
                "pending_sale_price": None,
                "pending_sale_price_context": None,
            }},
        )

class ExportHistory(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    export_date: str
    start_date: str
    end_date: str
    total_orders: int
    total_amount: float
    cycle_name: Optional[str] = None

class BillingExportRequest(BaseModel):
    start_date: str
    end_date: str
    cycle_name: Optional[str] = Field(default=None, max_length=100)

class BillingCycleFreezeRequest(BaseModel):
    cycle_name: Optional[str] = Field(default=None, max_length=100)
    start_date: Optional[str] = None
    end_date: Optional[str] = None


class PieDayMenuItemInput(BaseModel):
    id: Optional[str] = None
    name: str = Field(min_length=1, max_length=180)
    description: str = Field(default="", max_length=500)
    price: float = Field(ge=0)
    available: bool = True


class PieDayStartRequest(BaseModel):
    event_date: Optional[str] = None
    bakery_id: Optional[str] = None
    bakery_name: str = Field(default="", max_length=180)
    bakery_phone: str = Field(default="", max_length=80)
    bakery_address: str = Field(default="", max_length=240)
    menu_items: List[PieDayMenuItemInput] = Field(default_factory=list)


class PieDayCreateEventRequest(BaseModel):
    event_date: Optional[str] = None
    bakery_id: Optional[str] = None
    bakery_name: str = Field(default="", max_length=180)
    bakery_phone: str = Field(default="", max_length=80)
    bakery_address: str = Field(default="", max_length=240)
    menu_items: List[PieDayMenuItemInput] = Field(default_factory=list)


class PieDayMenuUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=180)
    description: Optional[str] = Field(default=None, max_length=500)
    price: Optional[float] = Field(default=None, ge=0)
    available: Optional[bool] = None
    reason: str = Field(default="", max_length=500)


class PieDayOrderItemInput(BaseModel):
    menu_item_id: str
    quantity: int = Field(gt=0)


class PieDayOrderRequest(BaseModel):
    employee_id: str
    items: List[PieDayOrderItemInput] = Field(min_length=1)


class PieDayRefundRequest(BaseModel):
    employee_id: str
    amount: float = Field(gt=0)
    reason: str = Field(min_length=3, max_length=500)
    original_ledger_entry_id: Optional[str] = None
    order_id: Optional[str] = None


class PieDayOrderAdjustmentLine(BaseModel):
    menu_item_id: str
    quantity: int = Field(ge=0)
    unit_price: float = Field(ge=0)


class PieDayOrderAdjustmentRequest(BaseModel):
    """The complete corrected state for one finalized Pie Day order.

    Sending the target state (rather than a client-calculated delta) lets the
    server calculate the exact signed ledger adjustment and keeps retries
    idempotent through ``request_id``.
    """

    request_id: str = Field(default_factory=lambda: str(uuid.uuid4()), min_length=1, max_length=120)
    lines: List[PieDayOrderAdjustmentLine] = Field(min_length=1)
    reason: str = Field(min_length=3, max_length=500)


class PieDayBakeryCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=180)
    phone: str = Field(default="", max_length=80)
    address: str = Field(default="", max_length=240)
    active: bool = True
    menu_items: List[PieDayMenuItemInput] = Field(default_factory=list)


class PieDayBakeryUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=180)
    phone: Optional[str] = Field(default=None, max_length=80)
    address: Optional[str] = Field(default=None, max_length=240)
    active: Optional[bool] = None
    menu_items: Optional[List[PieDayMenuItemInput]] = None


def _normalise_name(value: Any) -> str:
    return " ".join(str(value or "").split()).casefold()


_EMPLOYEE_RANK_TOKENS = {
    "ab", "ac", "brig", "cct", "cdt", "cfn", "cpl", "col", "corporal",
    "fsgt", "flgoff", "fltltn", "fltl t", "fo", "lcpl", "lt", "ltcol",
    "maj", "mne", "od", "po", "pte", "sbf", "sgt", "sqnldr", "wo1", "wo2",
    "wgcd r", "wgcdr", "warrant", "aircraftman", "lancecorporal",
}
_EMPLOYEE_RANK_KEYS = {
    re.sub(r"[^a-z0-9]+", "", rank.casefold())
    for rank in _EMPLOYEE_RANK_TOKENS
}


def _name_tokens(value: Any) -> List[str]:
    normalized = unicodedata.normalize("NFKC", str(value or "")).casefold()
    return re.findall(r"[^\W_]+", normalized, flags=re.UNICODE)


def _normalise_rank(value: Any) -> Optional[str]:
    compact = re.sub(
        r"[^a-z0-9]+",
        "",
        unicodedata.normalize("NFKC", str(value or "")).casefold(),
    )
    return compact if compact and compact in _EMPLOYEE_RANK_KEYS else None


def _looks_like_rank(value: Any) -> bool:
    return _normalise_rank(value) is not None


def _employee_identity_parts(value: Any) -> Optional[Tuple[str, str, Optional[str]]]:
    """Return an ordered (surname, given names, rank) identity when unambiguous."""
    raw = unicodedata.normalize("NFKC", str(value or "")).strip()
    if not raw:
        return None

    comma_parts = [part.strip() for part in raw.split(",")]
    if len(comma_parts) > 1:
        if any(not _name_tokens(part) for part in comma_parts):
            return None
        if len(comma_parts) == 2 and _looks_like_rank(comma_parts[1]):
            word_parts = _name_tokens(comma_parts[0])
            if len(word_parts) < 2:
                return None
            return " ".join(word_parts[1:]), word_parts[0], _normalise_rank(comma_parts[1])

        surname = " ".join(_name_tokens(comma_parts[0]))
        given_names = " ".join(_name_tokens(comma_parts[1]))
        if not surname or not given_names:
            return None
        rank = None
        if len(comma_parts) > 2:
            rank = _normalise_rank(" ".join(comma_parts[2:]))
            if rank is None:
                return None
        return surname, given_names, rank

    word_parts = _name_tokens(raw)
    if len(word_parts) < 2:
        return None
    rank = None
    for split_at in range(2, len(word_parts)):
        candidate_rank = _normalise_rank(" ".join(word_parts[split_at:]))
        if candidate_rank is not None:
            rank = candidate_rank
            word_parts = word_parts[:split_at]
            break
    if len(word_parts) < 2:
        return None
    return " ".join(word_parts[1:]), word_parts[0], rank


def _employee_identity_key(value: Any) -> Optional[str]:
    """Return a strict ordered identity key; never sort or discard name tokens."""
    identity = _employee_identity_parts(value)
    if identity is None:
        return None
    surname, given_names, _ = identity
    return f"{surname}\x1f{given_names}"


def _employee_identity_candidates(
    display_name: Any,
    employees: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """Find deterministic formatting variants while retaining rank conflicts."""
    target = _employee_identity_parts(display_name)
    target_key = _employee_identity_key(display_name)
    if target is None or target_key is None:
        return []

    base_candidates = [
        employee for employee in employees
        if _employee_identity_key(employee.get("display_name")) == target_key
    ]
    if not base_candidates:
        return []

    target_rank = target[2]
    if target_rank is None:
        return base_candidates

    ranked_candidates = []
    for employee in base_candidates:
        identity = _employee_identity_parts(employee.get("display_name"))
        if identity is not None and identity[2] == target_rank:
            ranked_candidates.append(employee)
    if ranked_candidates:
        return ranked_candidates

    # A rank may be restored onto one unranked self-registration, but only when
    # no other same-identity card makes that inference ambiguous.
    if len(base_candidates) == 1:
        identity = _employee_identity_parts(base_candidates[0].get("display_name"))
        if identity is not None and identity[2] is None:
            return base_candidates
    return base_candidates if len(base_candidates) > 1 else []


def _find_print_bills_columns(sheet) -> Tuple[int, int, int]:
    """Locate the actual data header, not a decorative grouping header."""
    candidates = []
    for row_number, row in enumerate(
        sheet.iter_rows(min_row=1, max_row=min(sheet.max_row, 80), values_only=True),
        start=1,
    ):
        headers = [_normalise_name(value) for value in row]
        name_column = next(
            (index for index, header in enumerate(headers)
             if header in {"name", "employee", "employee name", "full name"}),
            None,
        )
        total_column = next(
            (index for index, header in enumerate(headers) if header == "total"),
            None,
        )
        if name_column is None or total_column is None:
            continue

        # Joe Bill Manager has a display row above its true column labels. The
        # true row also contains Status and the bill-detail column headings.
        score = 0
        if "status" in headers:
            score += 3
        if "past b/c" in headers or "balance carried" in headers:
            score += 2
        if "sub total" in headers:
            score += 1
        candidates.append((score, row_number, name_column, total_column))

    if not candidates:
        raise HTTPException(
            status_code=422,
            detail="Could not find both a Name column and the TOTAL column on Print BILLS.",
        )
    _, row_number, name_column, total_column = max(candidates)
    return row_number, name_column, total_column


def _employee_name_parts(display_name: str) -> Tuple[str, str]:
    """Keep the Master display name intact while providing JoeRoom name fields."""
    comma_parts = [part.strip() for part in display_name.split(",") if part.strip()]
    if len(comma_parts) >= 2:
        if len(comma_parts) == 2 and _looks_like_rank(comma_parts[1]):
            word_parts = comma_parts[0].split()
            if len(word_parts) == 1:
                return word_parts[0], word_parts[0]
            return word_parts[0], " ".join(word_parts[1:])
        return comma_parts[1].split()[0], comma_parts[0]
    word_parts = display_name.split()
    if len(word_parts) == 1:
        return word_parts[0], word_parts[0]
    return word_parts[0], " ".join(word_parts[1:])


def _first_name_key(display_name: str) -> str:
    first_name, _ = _employee_name_parts(display_name)
    return _normalise_name(first_name)


def _read_master_employee_names(contents: bytes, filename: str) -> Tuple[str, List[str], List[str]]:
    """Read roster names from the Master workbook's Print BILLS data table."""
    if not filename.lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(status_code=422, detail="Upload the Master workbook as an .xlsx or .xlsm file.")
    try:
        workbook = load_workbook(io.BytesIO(contents), read_only=True, data_only=True)
    except Exception as error:
        raise HTTPException(status_code=422, detail="The uploaded file is not a readable Excel workbook.") from error

    sheet = next(
        (candidate for candidate in workbook.worksheets if _normalise_name(candidate.title) == "print bills"),
        None,
    )
    if not sheet:
        workbook.close()
        raise HTTPException(status_code=422, detail="The workbook must include a sheet named 'Print BILLS'.")

    header_row, name_column, _ = _find_print_bills_columns(sheet)
    names = []
    duplicates = []
    seen = set()
    empty_rows = 0
    for row in sheet.iter_rows(min_row=header_row + 1, values_only=True):
        name_value = row[name_column] if name_column < len(row) else None
        if name_value in (None, ""):
            empty_rows += 1
            if names and empty_rows >= 4:
                break
            continue
        empty_rows = 0
        display_name = " ".join(str(name_value).split())
        normalised = _normalise_name(display_name)
        if normalised in {"name", "total", "-"}:
            continue
        if normalised in seen:
            duplicates.append(display_name)
            continue
        seen.add(normalised)
        names.append(display_name)

    workbook.close()
    if not names:
        raise HTTPException(status_code=422, detail="Print BILLS did not contain any employee names.")
    return sheet.title, names, sorted(set(duplicates))


def _master_employee_match_plan(
    names: List[str],
    existing_employees: List[Dict[str, Any]],
    workbook_duplicates: List[str],
) -> List[Dict[str, Any]]:
    """Use one deterministic identity plan for both Master preview and import."""
    unmerged = [employee for employee in existing_employees if not employee.get("merged_into_employee_id")]
    by_name: Dict[str, List[Dict[str, Any]]] = {}
    for employee in unmerged:
        by_name.setdefault(_normalise_name(employee["display_name"]), []).append(employee)

    duplicate_names = {_normalise_name(name) for name in workbook_duplicates}
    plan: List[Dict[str, Any]] = []
    candidate_ids: List[Optional[str]] = []
    for display_name in names:
        first_name, last_name = _employee_name_parts(display_name)
        normalised = _normalise_name(display_name)
        exact_matches = by_name.get(normalised, [])
        identity_matches = _employee_identity_candidates(display_name, unmerged)
        candidate_matches = exact_matches or identity_matches
        candidate_id = candidate_matches[0]["id"] if len(candidate_matches) == 1 else None
        if normalised in duplicate_names or len(candidate_matches) > 1:
            status = "ambiguous_duplicate"
        elif len(exact_matches) == 1:
            status = "already_exists"
        elif len(identity_matches) == 1:
            status = "potential_duplicate"
        else:
            status = "new"
        plan.append({
            "service_number": "",
            "first_name": first_name,
            "last_name": last_name,
            "display_name": display_name,
            "status": status,
            "matched_employee_id": candidate_id if status != "ambiguous_duplicate" else None,
        })
        candidate_ids.append(candidate_id)

    candidates: Dict[str, List[Dict[str, Any]]] = {}
    for index, candidate_id in enumerate(candidate_ids):
        if candidate_id:
            candidates.setdefault(candidate_id, []).append(plan[index])
    for rows in candidates.values():
        if len(rows) > 1:
            for row in rows:
                row["status"] = "ambiguous_duplicate"
                row["matched_employee_id"] = None
    return plan


def _billing_cycle_references_employee(cycle: Dict[str, Any], employee_id: str) -> bool:
    """Treat every immutable cycle identity field as a protected reference."""
    identity_fields = (
        ("employee_snapshot", "employee_id"),
        ("beer_shout_settlement_snapshot", "shouter_employee_id"),
        ("pie_day_billing_snapshot", "employee_id"),
        ("merch_billing_snapshot", "employee_id"),
        ("final_totals", "employee_id"),
        ("removed_from_print_bills", "employee_id"),
    )
    return any(
        row.get(field_name) == employee_id
        for collection_name, field_name in identity_fields
        for row in (cycle.get(collection_name) or [])
    )

# =====================
# SETUP & SETTINGS
# =====================

@api_router.get("/setup/status")
async def get_setup_status():
    settings = await db.settings.find_one({}, {"_id": 0})
    if not settings:
        return {"setup_completed": False}
    return {"setup_completed": settings.get("setup_completed", False)}

@api_router.post("/setup")
async def complete_setup(request: SetupRequest):
    existing_settings = await db.settings.find_one({})
    if existing_settings and existing_settings.get("setup_completed"):
        raise HTTPException(status_code=400, detail="Setup already completed")
    
    settings = {
        "committee_pin": request.committee_pin,
        "setup_completed": True,
        "last_billing_export_date": None,
        "app_version": APP_VERSION,
        "warning_balance_threshold": 40.0,
        "warning_days_threshold": 14,
        "blacklist_balance_threshold": 100.0,
        "blacklist_days_threshold": 28,
        "immediate_blacklist_balance_threshold": 200.0,
        "committee_notification_email": "",
        "theme_mode": "standard",
        "variance_missing_units_threshold": 2,
        "variance_loss_value_threshold": 10.0,
    }
    await db.settings.delete_many({})
    await db.settings.insert_one(settings)
    return {"message": "Setup completed successfully"}

@api_router.get("/settings", response_model=Settings)
async def get_settings():
    settings = await db.settings.find_one({}, {"_id": 0})
    if not settings:
        raise HTTPException(status_code=404, detail="Settings not found")
    # Migrate old settings that may not have new fields
    defaults = {
        "app_version": APP_VERSION,
        "warning_balance_threshold": 40.0,
        "warning_days_threshold": 14,
        "blacklist_balance_threshold": 100.0,
        "blacklist_days_threshold": 28,
        "immediate_blacklist_balance_threshold": 200.0,
        "committee_notification_email": "",
        "theme_mode": "standard",
        "variance_missing_units_threshold": 2,
        "variance_loss_value_threshold": 10.0,
    }
    updates = {}
    for k, v in defaults.items():
        if k not in settings:
            settings[k] = v
            updates[k] = v
    if settings.get("app_version") != APP_VERSION:
        settings["app_version"] = APP_VERSION
        updates["app_version"] = APP_VERSION
    if updates:
        await db.settings.update_one({}, {"$set": updates})
    # Keep the legacy Social Club column private; it has no live meaning.
    settings.pop("social_club_pin", None)
    gmail_ready = _gmail_api_ready()
    smtp_ready = _mail_delivery_configured()
    settings["gmail_oauth_client_configured"] = _gmail_oauth_client_configured()
    settings["gmail_api_ready"] = gmail_ready
    settings["gmail_account_email"] = _gmail_account_email() if gmail_ready else ""
    settings["email_delivery_method"] = "gmail_api" if gmail_ready else ("smtp" if smtp_ready else "")
    settings["email_notifications_ready"] = bool(
        _committee_recipients(settings.get("committee_notification_email", ""))
    ) and (gmail_ready or smtp_ready)
    return settings

@api_router.put("/settings")
async def update_settings(update: SettingsUpdate):
    update_dict = {k: v for k, v in update.model_dump().items() if v is not None}
    if not update_dict:
        raise HTTPException(status_code=400, detail="No fields to update")

    if "committee_notification_email" in update_dict:
        address = update_dict["committee_notification_email"].strip()
        if address and not _committee_recipients(address):
            raise HTTPException(status_code=422, detail="Enter a valid committee email address.")
        update_dict["committee_notification_email"] = address

    await db.settings.update_one({}, {"$set": update_dict})
    if {"blacklist_balance_threshold", "blacklist_days_threshold", "immediate_blacklist_balance_threshold"} & update_dict.keys():
        employees = await db.employees.find({}, {"_id": 0, "id": 1}).to_list(10000)
        for employee in employees:
            await check_and_update_blacklist(employee["id"])
    return {"message": "Settings updated successfully"}


def _merch_session_valid(token: Optional[str]) -> bool:
    if not token:
        return False
    expires_at = MERCH_SESSIONS.get(token)
    if not expires_at:
        return False
    if expires_at <= datetime.now(timezone.utc):
        MERCH_SESSIONS.pop(token, None)
        return False
    return True


def _require_merch_session(token: Optional[str]) -> None:
    if not _merch_session_valid(token):
        raise HTTPException(status_code=401, detail="Enter the Committee PIN to use Merch.")


def _issue_merch_session() -> Dict[str, Any]:
    """Issue the existing five-minute in-memory Merch session payload."""
    token = secrets.token_urlsafe(24)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=5)
    MERCH_SESSIONS[token] = expires_at
    return {"session_token": token, "expires_at": expires_at.isoformat(), "duration_minutes": 5}


@api_router.post("/merch/access")
async def open_merch_session(request: MerchSessionRequest):
    settings = await db.settings.find_one({}, {"_id": 0}) or {}
    configured_pin = str(settings.get("committee_pin") or "").strip()
    if not configured_pin:
        raise HTTPException(status_code=503, detail="The Committee PIN has not been configured in Settings.")
    if request.pin.strip() != configured_pin:
        raise HTTPException(status_code=401, detail="Invalid Committee PIN.")
    return _issue_merch_session()


@api_router.get("/merch/items")
async def get_merch_items(x_merch_session: Optional[str] = Header(default=None, alias="x-merch-session")):
    _require_merch_session(x_merch_session)
    return await db.merch_items.find({}, {"_id": 0}).sort("name", 1).to_list(1000)


@api_router.post("/merch/items")
async def create_merch_item(item: MerchItemCreate, x_merch_session: Optional[str] = Header(default=None, alias="x-merch-session")):
    _require_merch_session(x_merch_session)
    now = datetime.now(timezone.utc).isoformat()
    record = MerchItemDB(
        id=str(uuid.uuid4()), name=item.name.strip(), price=float(item.price),
        cost_price=item.cost_price, current_stock=item.current_stock,
        created_at=now, updated_at=now,
    )
    await db.merch_items.insert_one(record.model_dump())
    return record.model_dump()


@api_router.put("/merch/items/{item_id}")
async def update_merch_item(item_id: str, update: MerchItemUpdate, x_merch_session: Optional[str] = Header(default=None, alias="x-merch-session")):
    _require_merch_session(x_merch_session)
    item = await db.merch_items.find_one({"id": item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Merch item not found.")
    raw_values = update.model_dump(exclude_unset=True)
    values = {
        key: value for key, value in raw_values.items()
        if value is not None or key == "cost_price"
    }
    if "name" in values:
        values["name"] = values["name"].strip()
    values["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.merch_items.update_one({"id": item_id}, {"$set": values})
    return await db.merch_items.find_one({"id": item_id}, {"_id": 0})


@api_router.delete("/merch/items/{item_id}")
async def archive_merch_item(item_id: str, x_merch_session: Optional[str] = Header(default=None, alias="x-merch-session")):
    _require_merch_session(x_merch_session)
    item = await db.merch_items.find_one({"id": item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Merch item not found.")
    await db.merch_items.update_one({"id": item_id}, {"$set": {"active": False, "updated_at": datetime.now(timezone.utc).isoformat()}})
    return {"message": "Merch item archived. Purchase history remains available."}


@api_router.post("/merch/purchases")
async def create_merch_purchase(request: MerchPurchaseRequest, x_merch_session: Optional[str] = Header(default=None, alias="x-merch-session")):
    _require_merch_session(x_merch_session)
    with Session(engine) as session:
        _begin_immediate(session)
        employee = session.get(EmployeeDB, request.employee_id)
        if employee is None or not employee.active or employee.merged_into_employee_id:
            raise HTTPException(status_code=404, detail="Choose an active employee card.")
        if employee.blacklisted:
            raise HTTPException(status_code=403, detail="This employee is blacklisted.")

        quantities: Dict[str, int] = {}
        for requested in request.items:
            quantities[requested.merch_item_id] = (
                quantities.get(requested.merch_item_id, 0) + requested.quantity
            )

        validated_items: Dict[str, MerchItemDB] = {}
        for merch_item_id, quantity in quantities.items():
            item = session.get(MerchItemDB, merch_item_id)
            if item is None or not item.active:
                raise HTTPException(status_code=404, detail="A selected merch item is no longer available.")
            if item.current_stock < quantity:
                raise HTTPException(status_code=409, detail=f"Not enough stock for {item.name}.")
            validated_items[merch_item_id] = item

        lines = []
        total = Decimal("0.00")
        for requested in request.items:
            item = validated_items[requested.merch_item_id]
            line_total = _money(float(item.price) * requested.quantity)
            total += line_total
            lines.append({"merch_item_id": item.id, "merch_item_name": item.name, "quantity": requested.quantity, "price_at_time": float(_money(item.price)), "line_total": float(line_total)})
        if total <= 0:
            raise HTTPException(status_code=422, detail="Choose at least one merch item with a price.")

        now = datetime.now(timezone.utc).isoformat()
        for merch_item_id, quantity in quantities.items():
            item = validated_items[merch_item_id]
            item.current_stock -= quantity
            item.updated_at = now
            session.add(item)

        purchase = MerchPurchaseDB(id=str(uuid.uuid4()), employee_id=employee.id, employee_name=employee.display_name, items=lines, total_amount=float(total), purchased_at=now)
        purchase_document = purchase.model_dump()
        session.add(purchase)
        employee.balance += float(total)
        session.add(employee)
        session.commit()

    await check_and_update_blacklist(request.employee_id)
    return purchase_document


@api_router.get("/merch/purchases")
async def get_merch_purchases(x_merch_session: Optional[str] = Header(default=None, alias="x-merch-session")):
    _require_merch_session(x_merch_session)
    return await db.merch_purchases.find({}, {"_id": 0}).sort("purchased_at", -1).to_list(2000)


@api_router.post("/settings/gmail/client-configuration")
async def save_gmail_oauth_client(file: UploadFile = File(...)):
    """Store the downloaded Google OAuth Web client file in the local app-data folder."""
    if not file.filename or not file.filename.lower().endswith(".json"):
        raise HTTPException(status_code=422, detail="Choose the Google OAuth client JSON file.")
    contents = await file.read()
    if not contents or len(contents) > 1024 * 1024:
        raise HTTPException(status_code=422, detail="Choose a valid Google OAuth client JSON file.")
    try:
        payload = json.loads(contents.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=422, detail="That Google client file is not valid JSON.") from exc
    if not isinstance(payload, dict):
        raise HTTPException(status_code=422, detail="That Google client file must contain a JSON object.")
    try:
        _validate_gmail_oauth_client(payload)
        _write_gmail_private_json(GMAIL_OAUTH_CLIENT_PATH, payload)
    except GmailAPIError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"message": "Google client file saved. You can now connect Gmail."}


@api_router.post("/settings/gmail/start-authorization")
async def start_gmail_authorization():
    """Create the one-time Google sign-in link for the local JoeRoom device."""
    try:
        client = _load_gmail_oauth_client()
    except GmailAPIError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    now = datetime.now(timezone.utc)
    for saved_state, expires_at in list(GMAIL_OAUTH_STATES.items()):
        if expires_at <= now:
            GMAIL_OAUTH_STATES.pop(saved_state, None)
    state = secrets.token_urlsafe(32)
    GMAIL_OAUTH_STATES[state] = now + timedelta(minutes=10)
    authorization_url = "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode(
        {
            "client_id": client["client_id"],
            "redirect_uri": GMAIL_OAUTH_REDIRECT_URI,
            "response_type": "code",
            "scope": f"openid email {GMAIL_SEND_SCOPE}",
            "access_type": "offline",
            "prompt": "consent",
            "state": state,
        }
    )
    return {"authorization_url": authorization_url}


def _gmail_oauth_page(title: str, message: str, success: bool = False) -> HTMLResponse:
    accent = "#059669" if success else "#dc2626"
    return HTMLResponse(
        "<!doctype html><html><head><meta charset='utf-8'><title>JoeRoom Gmail</title>"
        "<meta name='viewport' content='width=device-width, initial-scale=1'></head>"
        "<body style='font-family:Segoe UI,Arial,sans-serif;background:#f8fafc;margin:0;padding:32px;'>"
        "<main style='max-width:560px;margin:40px auto;background:white;border-radius:16px;"
        "padding:32px;box-shadow:0 4px 20px #0f172a18;'>"
        f"<h1 style='color:{accent};margin-top:0'>{title}</h1>"
        f"<p style='font-size:18px;line-height:1.5;color:#334155'>{message}</p>"
        "<p style='color:#64748b'>You may close this browser tab and return to JoeRoom.</p>"
        "</main></body></html>",
        status_code=200 if success else 400,
    )


@api_router.get("/settings/gmail/oauth-callback", include_in_schema=False)
async def complete_gmail_authorization(
    code: Optional[str] = None,
    state: Optional[str] = None,
    error: Optional[str] = None,
):
    """Receive the browser sign-in result on the same local device that runs JoeRoom."""
    if error:
        return _gmail_oauth_page("Gmail was not connected", "Google sign-in was cancelled or not approved.")

    expiry = GMAIL_OAUTH_STATES.pop(state or "", None)
    if not code or not expiry or expiry <= datetime.now(timezone.utc):
        return _gmail_oauth_page("Gmail connection expired", "Return to JoeRoom and select Connect Gmail again.")

    try:
        email = await asyncio.to_thread(_complete_gmail_oauth_sync, code)
    except GmailAPIError as exc:
        logger.warning("Could not complete JoeRoom Gmail authorisation: %s", exc)
        return _gmail_oauth_page("Gmail was not connected", str(exc))
    except Exception:
        logger.exception("Unexpected Gmail OAuth failure")
        return _gmail_oauth_page("Gmail was not connected", "JoeRoom could not complete the Gmail connection. Try again.")
    return _gmail_oauth_page("Gmail connected", f"JoeRoom can now send alerts from {email}.", success=True)


@api_router.post("/settings/test-committee-email")
async def send_test_committee_email():
    result = await _send_committee_email(
        "JoeRoom email alerts are ready",
        "This is a test from JoeRoom. New self-added employee cards will be sent to this address.",
    )
    if not result["sent"]:
        raise HTTPException(status_code=503, detail=result["reason"])
    return {"message": "Test email sent."}


@api_router.get("/data/backup")
async def download_data_backup():
    """Download a consistent, portable backup of all JoeRoom data."""
    timestamp = _backup_timestamp()
    return StreamingResponse(
        io.BytesIO(_build_data_archive()),
        media_type="application/zip",
        headers={
            "Content-Disposition": (
                f'attachment; filename="JoeRoom-data-backup-{timestamp}.zip"'
            )
        },
    )


@api_router.get("/data/transfer-kit")
async def download_data_transfer_kit():
    """Download the data half of a PC-transfer kit, with restoration instructions."""
    timestamp = _backup_timestamp()
    return StreamingResponse(
        io.BytesIO(_build_data_archive(include_transfer_readme=True)),
        media_type="application/zip",
        headers={
            "Content-Disposition": (
                f'attachment; filename="JoeRoom-data-transfer-kit-{timestamp}.zip"'
            )
        },
    )


@api_router.post("/data/restore")
async def restore_data_backup(file: UploadFile = File(...)):
    """Replace the live database only after validating and snapshotting it."""
    filename = file.filename or "JoeRoom-data-backup"
    contents = await file.read()
    restored_database = _extract_and_validate_restore_database(filename, contents)
    current_database = _database_snapshot_bytes()

    restore_dir = DATABASE_PATH.parent / "restore-safety"
    restore_dir.mkdir(parents=True, exist_ok=True)
    timestamp = _backup_timestamp()
    safety_copy = restore_dir / f"JoeRoom-before-restore-{timestamp}.db"
    safety_copy.write_bytes(current_database)

    candidate_path = DATABASE_PATH.parent / f".JoeRoom-restore-{uuid.uuid4().hex}.db"
    rollback_path = DATABASE_PATH.parent / f".JoeRoom-rollback-{uuid.uuid4().hex}.db"
    replaced = False
    try:
        candidate_path.write_bytes(restored_database)
        engine.dispose()
        os.replace(candidate_path, DATABASE_PATH)
        replaced = True
        create_db_and_tables()
    except Exception as exc:
        if replaced:
            try:
                engine.dispose()
                rollback_path.write_bytes(current_database)
                os.replace(rollback_path, DATABASE_PATH)
                create_db_and_tables()
            except Exception:
                pass
        raise HTTPException(
            status_code=500,
            detail="The restore could not be completed. Your pre-restore safety copy was kept.",
        ) from exc
    finally:
        candidate_path.unlink(missing_ok=True)
        rollback_path.unlink(missing_ok=True)

    return {
        "message": "JoeRoom data restored. Restart JoeRoom to reload the restored roster and billing history.",
        "safety_copy": safety_copy.name,
    }

# =====================
# COMMITTEE LOGIN
# =====================

@api_router.post("/committee/login")
async def committee_login(request: CommitteeLoginRequest):
    settings = await db.settings.find_one({}, {"_id": 0})
    if not settings:
        raise HTTPException(status_code=404, detail="Settings not found")
    
    if request.pin == settings.get("committee_pin"):
        return {"success": True, "message": "Login successful", **_issue_merch_session()}
    else:
        raise HTTPException(status_code=401, detail="Invalid PIN")

# =====================
# EMPLOYEES
# =====================

@api_router.get("/employees/duplicate-preview")
async def preview_employee_duplicate(survivor_id: str, duplicate_id: str):
    if survivor_id == duplicate_id:
        raise HTTPException(status_code=422, detail="Choose two different employee cards.")
    survivor = await db.employees.find_one({"id": survivor_id}, {"_id": 0})
    duplicate = await db.employees.find_one({"id": duplicate_id}, {"_id": 0})
    if not survivor or not duplicate:
        raise HTTPException(status_code=404, detail="Both employee cards must exist before they can be compared.")
    orders = await db.orders.find({}, {"_id": 0}).to_list(10000)
    pie_orders = await db.pie_day_orders.find({}, {"_id": 0}).to_list(10000)
    merch = await db.merch_purchases.find({}, {"_id": 0}).to_list(10000)
    cycles = await db.billing_cycles.find({}, {"_id": 0}).to_list(1000)
    def summary(employee_id: str):
        return {
            "orders": sum(1 for row in orders if row.get("employee_id") == employee_id),
            "pie_day_orders": sum(1 for row in pie_orders if row.get("employee_id") == employee_id),
            "merch_purchases": sum(1 for row in merch if row.get("employee_id") == employee_id),
            "billing_cycles": sum(1 for cycle in cycles for row in cycle.get("employee_snapshot", []) if row.get("employee_id") == employee_id),
            "unexported_order_total": float(sum((_money(row.get("total_amount", 0)) for row in orders if row.get("employee_id") == employee_id and not row.get("exported")), Decimal("0.00"))),
        }
    return {
        "survivor": survivor,
        "duplicate": duplicate,
        "target": survivor,
        "source": duplicate,
        "survivor_summary": summary(survivor_id),
        "duplicate_summary": summary(duplicate_id),
        "warning": "The survivor keeps the canonical identity. The duplicate's balance and live records will transfer; frozen history stays unchanged, and the duplicate is archived as merged.",
    }


@api_router.post("/employees/resolve-duplicate")
async def resolve_employee_duplicate(request: EmployeeMergeRequest):
    if request.survivor_id == request.duplicate_id:
        raise HTTPException(status_code=422, detail="Choose two different employee cards.")
    now = datetime.now(timezone.utc).isoformat()
    with Session(engine) as session:
        _begin_immediate(session)
        survivor = session.get(EmployeeDB, request.survivor_id)
        duplicate = session.get(EmployeeDB, request.duplicate_id)
        if survivor is None or duplicate is None:
            raise HTTPException(status_code=404, detail="Both employee cards must exist before they can be merged.")
        if duplicate.merged_into_employee_id:
            raise HTTPException(status_code=409, detail="That card has already been merged into another card.")
        if survivor.merged_into_employee_id:
            raise HTTPException(status_code=409, detail="The selected survivor is already a merged card.")

        billing_cycles = session.exec(select(BillingCycleDB)).all()
        pending_cycles = [cycle for cycle in billing_cycles if cycle.status == "frozen"]
        transfer_ids = {survivor.id, duplicate.id}
        if any(
            _billing_cycle_references_employee(cycle.model_dump(), employee_id)
            for cycle in pending_cycles
            for employee_id in transfer_ids
        ):
            raise HTTPException(
                status_code=409,
                detail="Reconcile the pending billing cycle before transferring either employee card.",
            )

        source_shouts = session.exec(
            select(BeerShoutDB).where(BeerShoutDB.shouter_employee_id == duplicate.id)
        ).all()
        source_uses = session.exec(
            select(BeerShoutUseDB).where(BeerShoutUseDB.recipient_employee_id == duplicate.id)
        ).all()
        source_uses += session.exec(
            select(BeerShoutUseDB).where(BeerShoutUseDB.shouter_employee_id == duplicate.id)
        ).all()
        use_shout_ids = {use.beer_shout_id for use in source_uses}
        use_shouts = (
            session.exec(select(BeerShoutDB).where(BeerShoutDB.id.in_(use_shout_ids))).all()
            if use_shout_ids else []
        )
        if len(use_shouts) != len(use_shout_ids) or any(
            shout.status == "active" or not shout.settlement_finalized_at
            for shout in [*source_shouts, *use_shouts]
        ):
            raise HTTPException(
                status_code=409,
                detail="Cannot transfer this card while it has an active or unsettled Beer Shout.",
            )
        exported_shout_ids = {
            shout_id
            for cycle in billing_cycles
            for shout_id in cycle.beer_shout_settlement_ids
        }
        exported_shout_ids.update(
            snapshot.get("beer_shout_id")
            for cycle in billing_cycles
            for snapshot in cycle.beer_shout_settlement_snapshot
            if snapshot.get("beer_shout_id")
        )
        if any(
            _money(shout.settlement_amount or 0) > Decimal("0.00")
            and shout.id not in exported_shout_ids
            for shout in source_shouts
        ) or any(shout.id not in exported_shout_ids for shout in use_shouts):
            raise HTTPException(
                status_code=409,
                detail="Cannot transfer this card while it has an unexported Beer Shout charge.",
            )
        source_use_order_ids = {use.order_id for use in source_uses if use.order_id}
        source_use_orders = (
            session.exec(select(OrderDB).where(OrderDB.id.in_(source_use_order_ids))).all()
            if source_use_order_ids else []
        )
        source_use_orders_by_id = {order.id: order for order in source_use_orders}
        if len(source_use_orders_by_id) != len(source_use_order_ids) or any(
            use.order_id not in source_use_orders_by_id
            or not source_use_orders_by_id[use.order_id].exported
            for use in source_uses
        ):
            raise HTTPException(
                status_code=409,
                detail="Cannot transfer this card while it has an unexported Beer Shout order link.",
            )

        live_statuses = {"not_started", "setup", "active", "final_review"}
        live_events = session.exec(
            select(PieDayEventDB).where(PieDayEventDB.status.in_(live_statuses))
        ).all()
        live_event_ids = {event.id for event in live_events}
        pie_orders = session.exec(
            select(PieDayOrderDB).where(PieDayOrderDB.employee_id == duplicate.id)
        ).all()
        target_pie_orders = session.exec(
            select(PieDayOrderDB).where(PieDayOrderDB.employee_id == survivor.id)
        ).all()
        source_live_orders = [
            order for order in pie_orders
            if order.event_id in live_event_ids and order.status != "cancelled"
        ]
        source_live_event_ids = [order.event_id for order in source_live_orders]
        if len(source_live_event_ids) != len(set(source_live_event_ids)):
            raise HTTPException(
                status_code=409,
                detail="Cannot transfer this card because it has multiple live Pie Day order rows for the same ongoing event. Reconcile that event before transferring.",
            )
        target_order_event_ids = {
            order.event_id for order in target_pie_orders
            if order.event_id in live_event_ids
        }
        if any(order.event_id in target_order_event_ids for order in source_live_orders):
            raise HTTPException(
                status_code=409,
                detail="Cannot transfer this card because the surviving card already has a Pie Day order row, including cancelled history, for the same ongoing event. Reconcile that event before transferring.",
            )

        pending_orders = session.exec(
            select(OrderDB).where(
                OrderDB.employee_id == duplicate.id,
                OrderDB.exported == False,  # noqa: E712
            )
        ).all()
        pending_total = _money(sum((_money(order.total_amount) for order in pending_orders), Decimal("0.00")))
        unexported_ledger_entries = session.exec(
            select(PieDayLedgerEntryDB).where(
                PieDayLedgerEntryDB.employee_id == duplicate.id,
                PieDayLedgerEntryDB.exported == False,  # noqa: E712
            )
        ).all()
        unexported_merch_purchases = session.exec(
            select(MerchPurchaseDB).where(
                MerchPurchaseDB.employee_id == duplicate.id,
                MerchPurchaseDB.exported == False,  # noqa: E712
            )
        ).all()

        duplicate_balance = _money(duplicate.balance)
        duplicate_reserved = _money(duplicate.pie_day_reserved)
        survivor_id = survivor.id
        duplicate_id = duplicate.id
        survivor_name = survivor.display_name
        duplicate_name = duplicate.display_name
        for order in pending_orders:
            order.employee_id = survivor.id
            order.employee_name = survivor.display_name
            session.add(order)
        for pie_order in source_live_orders:
            pie_order.employee_id = survivor.id
            pie_order.employee_name = survivor.display_name
            session.add(pie_order)
        for entry in unexported_ledger_entries:
            entry.employee_id = survivor.id
            entry.employee_name = survivor.display_name
            session.add(entry)
        for purchase in unexported_merch_purchases:
            purchase.employee_id = survivor.id
            purchase.employee_name = survivor.display_name
            session.add(purchase)

        survivor.balance = float(_money(survivor.balance) + duplicate_balance)
        survivor.pie_day_reserved = float(_money(survivor.pie_day_reserved) + duplicate_reserved)
        survivor.active = True
        duplicate.active = False
        duplicate.merged_into_employee_id = survivor.id
        duplicate.merged_at = now
        duplicate.merge_reason = request.reason.strip()
        duplicate.merged_balance_snapshot = float(duplicate_balance)
        duplicate.balance = 0.0
        duplicate.pie_day_reserved = 0.0
        session.add(survivor)
        session.add(duplicate)
        result = {
            "message": f"{duplicate_name} was archived as merged into {survivor_name}.",
            "survivor_id": survivor_id,
            "duplicate_id": duplicate_id,
            "pending_orders_reassigned": len(pending_orders),
            "pending_order_total_reassigned": float(pending_total),
            "balance_transferred": float(duplicate_balance),
            "pie_day_reserved_transferred": float(duplicate_reserved),
            "live_pie_day_orders_reassigned": len(source_live_orders),
            "unexported_pie_day_entries_reassigned": len(unexported_ledger_entries),
            "unexported_merch_purchases_reassigned": len(unexported_merch_purchases),
            "historical_records_preserved": True,
        }
        session.commit()

    await check_and_update_blacklist(survivor_id)
    return result

@api_router.get("/employees", response_model=List[Employee])
async def get_employees(active_only: bool = False):
    await _archive_expired_temporary_employees()
    active_employees = await db.employees.find({"active": True}, {"_id": 0}).to_list(10000)
    for employee in active_employees:
        await check_and_update_blacklist(employee["id"])
    query = {"active": True} if active_only else {}
    employees = await db.employees.find(query, {"_id": 0}).sort("display_name", 1).to_list(1000)
    if active_only:
        employees = [employee for employee in employees if not employee.get("merged_into_employee_id")]
    return employees

@api_router.get("/employees/{employee_id}", response_model=Employee)
async def get_employee(employee_id: str):
    await _archive_expired_temporary_employees()
    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    await check_and_update_blacklist(employee_id)
    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    return employee

@api_router.post("/employees", response_model=Employee)
async def create_employee(employee: EmployeeCreate):
    # Only check for duplicate service number if one is provided
    if employee.service_number:
        existing = await db.employees.find_one({"service_number": employee.service_number})
        if existing:
            raise HTTPException(status_code=400, detail="Employee with this service number already exists")
    
    employee_obj = Employee(**employee.model_dump())
    await db.employees.insert_one(employee_obj.model_dump())
    await check_and_update_blacklist(employee_obj.id)
    return employee_obj


@api_router.post("/employees/self-register")
async def self_register_employee(registration: SelfRegistrationRequest):
    """Let a new visitor create a usable card without committee sign-in."""
    first_name = registration.first_name.strip()
    last_name = registration.last_name.strip()
    service_number = (registration.service_number or "").strip()
    if not first_name or not last_name:
        raise HTTPException(status_code=422, detail="Enter both a first and last name.")

    if service_number:
        existing = await db.employees.find_one({"service_number": service_number})
        if existing:
            raise HTTPException(status_code=409, detail="A card with that service number already exists.")

    display_name = f"{last_name}, {first_name}"
    expires_at = _temporary_expiry_at_end_of_day() if registration.temporary else None
    employee = Employee(
        service_number=service_number,
        first_name=first_name,
        last_name=last_name,
        display_name=display_name,
        temporary=registration.temporary,
        temporary_expires_at=expires_at,
        self_registered=True,
    )
    await db.employees.insert_one(employee.model_dump())

    card_type = "temporary visitor card (expires at the end of today)" if registration.temporary else "ongoing roster card"
    notification = await _send_committee_email(
        "JoeRoom: new employee card added",
        "A new person added their own JoeRoom card.\n\n"
        f"Name: {employee.display_name}\n"
        f"Service number: {service_number or 'Not provided'}\n"
        f"Card type: {card_type}\n"
        f"Created: {datetime.now().astimezone().strftime('%d %b %Y, %I:%M %p %Z')}\n\n"
        "They can now place Joe Room food and drink orders. Review this card in Employee Management if any changes are needed.",
    )
    return {"employee": employee, "notification": notification}


@api_router.post("/feedback")
async def submit_employee_feedback(feedback: FeedbackRequest):
    """Let any user send a short suggestion or issue directly to the committee."""
    category_labels = {
        "suggestion": "Suggestion",
        "improvement": "Improvement idea",
        "bug": "Problem or bug",
    }
    category = feedback.category.strip().lower()
    message = feedback.message.strip()
    contact_details = (feedback.contact_details or "").strip()
    if category not in category_labels:
        raise HTTPException(status_code=422, detail="Choose suggestion, improvement idea, or problem/bug.")
    if not message:
        raise HTTPException(status_code=422, detail="Write your feedback before sending it.")

    notification = await _send_committee_email(
        f"JoeRoom feedback: {category_labels[category]}",
        "Feedback submitted from the JoeRoom employee screen.\n\n"
        f"Type: {category_labels[category]}\n"
        f"Submitted: {datetime.now().astimezone().strftime('%d %b %Y, %I:%M %p %Z')}\n"
        f"Contact (optional): {contact_details or 'Not provided'}\n\n"
        f"Message:\n{message}\n",
    )
    if not notification["sent"]:
        raise HTTPException(status_code=503, detail=notification["reason"])
    return {"message": "Thanks — your feedback has been sent to the committee."}

class BulkEmployeeImportItem(BaseModel):
    service_number: Optional[str] = ""
    first_name: str
    last_name: str
    display_name: Optional[str] = None
    balance: float = 0.0
    active: bool = True

class BulkEmployeeImportRequest(BaseModel):
    employees: List[BulkEmployeeImportItem]

@api_router.post("/employees/bulk-import")
async def bulk_import_employees(request: BulkEmployeeImportRequest):
    """Import a batch of employees from CSV. Skips duplicates by service number."""
    added = 0
    skipped = 0
    errors = []
    imported_service_numbers = set()
    for idx, emp in enumerate(request.employees):
        try:
            if not emp.first_name or not emp.last_name:
                errors.append(f"Row {idx + 1}: Missing first or last name")
                skipped += 1
                continue

            # Check duplicate by service_number if provided
            if emp.service_number:
                if emp.service_number in imported_service_numbers:
                    skipped += 1
                    continue
                existing = await db.employees.find_one({"service_number": emp.service_number})
                if existing:
                    skipped += 1
                    continue

            display_name = emp.display_name or f"{emp.first_name} {emp.last_name}"
            employee_obj = Employee(
                service_number=emp.service_number or "",
                first_name=emp.first_name,
                last_name=emp.last_name,
                display_name=display_name,
                balance=emp.balance,
                active=emp.active
            )
            await db.employees.insert_one(employee_obj.model_dump())
            if emp.service_number:
                imported_service_numbers.add(emp.service_number)
            added += 1
        except Exception as e:
            errors.append(f"Row {idx + 1}: {str(e)}")
            skipped += 1

    return {
        "added": added,
        "skipped": skipped,
        "errors": errors,
        "message": f"Imported {added} employees, skipped {skipped}"
    }


@api_router.post("/employees/import-master-preview")
async def preview_master_employee_import(file: UploadFile = File(...)):
    """Preview names from the supplied Joe Bill Manager workbook before adding them."""
    filename = file.filename or "Joe Bill Manager.xlsm"
    contents = await file.read()
    source_sheet, names, workbook_duplicates = _read_master_employee_names(contents, filename)
    existing_employees = await db.employees.find({}, {"_id": 0}).to_list()
    employees = _master_employee_match_plan(names, existing_employees, workbook_duplicates)
    eligible_statuses = {"new", "already_exists", "potential_duplicate"}

    return {
        "source_filename": filename,
        "source_sheet": source_sheet,
        "employees": employees,
        "new_count": sum(employee["status"] == "new" for employee in employees),
        "already_exists_count": sum(employee["status"] in {"already_exists", "potential_duplicate"} for employee in employees),
        "potential_duplicate_count": sum(employee["status"] == "potential_duplicate" for employee in employees),
        "ambiguous_duplicate_count": sum(employee["status"] == "ambiguous_duplicate" for employee in employees),
        "eligible_count": sum(employee["status"] in eligible_statuses for employee in employees),
        "duplicate_names": workbook_duplicates,
    }


@api_router.post("/employees/import-master")
async def import_master_employees(file: UploadFile = File(...)):
    """Import unique Master workbook names with blank service numbers and zero balances."""
    filename = file.filename or "Joe Bill Manager.xlsm"
    contents = await file.read()
    _, names, workbook_duplicates = _read_master_employee_names(contents, filename)
    existing_employees = await db.employees.find({}, {"_id": 0}).to_list()
    match_plan = _master_employee_match_plan(names, existing_employees, workbook_duplicates)
    existing_by_id = {employee["id"]: employee for employee in existing_employees}
    added = 0
    skipped = 0
    refreshed = 0
    errors = [f"Duplicate in workbook: {name}" for name in workbook_duplicates]
    ambiguous_duplicate_count = 0
    workbook_duplicate_names = {_normalise_name(name) for name in workbook_duplicates}
    for row in match_plan:
        display_name = row["display_name"]
        if row["status"] == "ambiguous_duplicate":
            ambiguous_duplicate_count += 1
            if _normalise_name(display_name) not in workbook_duplicate_names:
                errors.append(f"Ambiguous employee match for {display_name}; resolve the duplicate cards first.")
            skipped += 1
            continue
        matched_employee_id = row.get("matched_employee_id")
        if matched_employee_id:
            existing = existing_by_id[matched_employee_id]
            await db.employees.update_one(
                {"id": existing["id"]},
                {"$set": {
                    "first_name": row["first_name"],
                    "last_name": row["last_name"],
                    "display_name": display_name,
                    "active": True,
                    "temporary": False,
                    "temporary_expires_at": None,
                    "self_registered": False,
                }},
            )
            refreshed += 1
            continue
        employee = Employee(
            service_number="",
            first_name=row["first_name"],
            last_name=row["last_name"],
            display_name=display_name,
            balance=0.0,
            active=True,
        )
        await db.employees.insert_one(employee.model_dump())
        added += 1

    skipped += len(workbook_duplicates)
    eligible_count = len(match_plan) - ambiguous_duplicate_count
    return {
        "added": added,
        "refreshed": refreshed,
        "skipped": skipped,
        "ambiguous_duplicate_count": ambiguous_duplicate_count,
        "eligible_count": eligible_count,
        "errors": errors,
        "message": f"Imported {added} employees, refreshed {refreshed}, skipped {skipped}",
    }

@api_router.put("/employees/{employee_id}", response_model=Employee)
async def update_employee(employee_id: str, update: EmployeeUpdate):
    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    if employee.get("merged_into_employee_id"):
        raise HTTPException(status_code=409, detail="This card was merged into another card and is an audit record. It cannot be edited.")
    
    update_dict = {k: v for k, v in update.model_dump().items() if v is not None}
    if not update_dict:
        raise HTTPException(status_code=400, detail="No fields to update")
    
    if update_dict.pop("blacklisted", None) is True:
        update_dict["committee_blacklisted"] = True
        update_dict["blacklisted"] = True

    # Handle balance changes with new blacklist logic
    if "balance" in update_dict:
        reserved = _money(employee.get("pie_day_reserved", 0))
        requested_balance = _money(update_dict["balance"])
        if reserved > Decimal("0.00") and requested_balance < reserved:
            raise HTTPException(
                status_code=409,
                detail=f"The balance cannot be reduced below the pending Pie Day reservation of ${reserved:.2f}.",
            )
        await db.employees.update_one({"id": employee_id}, {"$set": update_dict})
        await check_and_update_blacklist(employee_id)
    else:
        await db.employees.update_one({"id": employee_id}, {"$set": update_dict})
    updated_employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    return updated_employee

@api_router.delete("/employees/{employee_id}")
async def delete_employee(employee_id: str):
    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    await db.employees.update_one({"id": employee_id}, {"$set": {"active": False}})
    return {"message": "Employee archived. Their history is kept and they can be restored later."}


@api_router.delete("/employees/{employee_id}/permanent")
async def permanently_delete_employee(employee_id: str):
    """Remove an unused archived card without putting financial history at risk."""
    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    if employee.get("merged_into_employee_id"):
        raise HTTPException(status_code=409, detail="This card was merged and must remain as an audit record. It cannot be permanently deleted.")
    if employee.get("active", True):
        raise HTTPException(
            status_code=400,
            detail="Archive this employee before permanently removing them.",
        )
    if abs(float(employee.get("balance", 0))) > 0.0001:
        raise HTTPException(
            status_code=409,
            detail="This employee has a balance, so their card must stay archived to protect the account record.",
        )
    if abs(float(employee.get("pie_day_reserved", 0))) > 0.0001:
        raise HTTPException(
            status_code=409,
            detail="This employee has a pending Pie Day reservation, so their card must stay archived until Pie Day is settled.",
        )
    if await db.orders.find_one({"employee_id": employee_id}, {"_id": 0}):
        raise HTTPException(
            status_code=409,
            detail="This employee has order history, so their card must stay archived to protect billing history. If this is a duplicate, use Resolve duplicate cards instead.",
        )
    for collection, label in (
        (db.pie_day_orders, "Pie Day order history"),
        (db.pie_day_ledger_entries, "Pie Day billing history"),
        (db.pie_day_refunds, "Pie Day refund history"),
    ):
        if await collection.find_one({"employee_id": employee_id}, {"_id": 0}):
            raise HTTPException(
                status_code=409,
                detail=f"This employee has {label}, so their card must stay archived to protect the account record.",
            )

    if await db.merch_purchases.find_one({"employee_id": employee_id}, {"_id": 0}):
        raise HTTPException(
            status_code=409,
            detail="This employee has Merch purchase history, so their card must stay archived to protect the account record.",
        )
    if await db.employees.find_one({"merged_into_employee_id": employee_id}, {"_id": 0}):
        raise HTTPException(
            status_code=409,
            detail="This employee has merged audit records linked to this card, so it cannot be permanently deleted.",
        )

    shouts = await db.beer_shouts.find(
        {"shouter_employee_id": employee_id}, {"_id": 0}
    ).to_list()
    shouter_uses = await db.beer_shout_uses.find(
        {"shouter_employee_id": employee_id}, {"_id": 0}
    ).to_list()
    recipient_uses = await db.beer_shout_uses.find(
        {"recipient_employee_id": employee_id}, {"_id": 0}
    ).to_list()
    if shouts or shouter_uses or recipient_uses:
        raise HTTPException(
            status_code=409,
            detail=(
                "This employee has Beer Shout history, so their card must stay archived "
                "to protect the account record."
            ),
        )

    billing_cycles = await db.billing_cycles.find({}, {"_id": 0}).to_list()
    if any(_billing_cycle_references_employee(cycle, employee_id) for cycle in billing_cycles):
        raise HTTPException(
            status_code=409,
            detail="This employee appears in a billing cycle, so their card must stay archived to protect billing history.",
        )

    await db.employees.delete_one({"id": employee_id})
    return {"message": "Archived employee permanently removed."}


@api_router.post("/employees/{employee_id}/remove-blacklist")
async def remove_blacklist(employee_id: str):
    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    await db.employees.update_one(
        {"id": employee_id},
        {"$set": {
            "blacklisted": False,
            "committee_blacklisted": False,
            # Clearing a blacklist starts a fresh automatic grace period if the
            # balance remains high, rather than immediately suspending the card again.
            "blacklist_exceeded_since": None,
        }}
    )
    return {"message": "Blacklist removed"}

async def check_and_update_blacklist(employee_id: str):
    """Apply warning and blacklist rules using separate, durable grace periods."""
    settings = await db.settings.find_one({}, {"_id": 0}) or {}
    warning_threshold = settings.get("warning_balance_threshold", 40.0)
    blacklist_threshold = settings.get("blacklist_balance_threshold", 100.0)
    blacklist_days = settings.get("blacklist_days_threshold", 28)
    immediate_blacklist_threshold = settings.get("immediate_blacklist_balance_threshold", 200.0)

    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        return

    updates = {}
    balance = employee.get("balance", 0.0)
    warning_exceeded_since = employee.get("balance_exceeded_since")
    blacklist_exceeded_since = employee.get("blacklist_exceeded_since")
    committee_blacklisted = employee.get("committee_blacklisted", False)
    now = datetime.now(timezone.utc)

    # Track when balance first exceeded warning threshold
    if balance > warning_threshold:
        if not warning_exceeded_since:
            updates["balance_exceeded_since"] = now.isoformat()
    elif warning_exceeded_since:
        updates["balance_exceeded_since"] = None

    # The blacklist timer starts only after crossing the blacklist balance,
    # not when the lower warning threshold is crossed.
    if balance > blacklist_threshold:
        if not blacklist_exceeded_since:
            updates["blacklist_exceeded_since"] = now.isoformat()
            blacklist_exceeded_since = updates["blacklist_exceeded_since"]
    elif blacklist_exceeded_since:
        updates["blacklist_exceeded_since"] = None
        blacklist_exceeded_since = None

    should_blacklist = False
    exceeded_date = _parse_timestamp(blacklist_exceeded_since)
    if exceeded_date and balance > blacklist_threshold:
        days_diff = (now - exceeded_date).days
        should_blacklist = days_diff >= blacklist_days

    should_blacklist_immediately = balance > immediate_blacklist_threshold

    # A committee suspension always wins; automatic suspension is recalculated
    # so it is removed when a balance falls below the configured threshold.
    effective_blacklist = should_blacklist or should_blacklist_immediately or committee_blacklisted
    if employee.get("blacklisted", False) != effective_blacklist:
        updates["blacklisted"] = effective_blacklist

    if updates:
        await db.employees.update_one({"id": employee_id}, {"$set": updates})

@api_router.post("/employees/{employee_id}/committee-blacklist")
async def committee_blacklist_employee(employee_id: str):
    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    await db.employees.update_one(
        {"id": employee_id},
        {"$set": {"committee_blacklisted": True, "blacklisted": True}}
    )
    return {"message": "Employee blacklisted by committee"}

@api_router.get("/employees/{employee_id}/warning-status")
async def get_employee_warning_status(employee_id: str):
    """Return whether employee should see a warning at login."""
    await _archive_expired_temporary_employees()
    await check_and_update_blacklist(employee_id)
    settings = await db.settings.find_one({}, {"_id": 0}) or {}
    warning_threshold = settings.get("warning_balance_threshold", 40.0)
    warning_days = settings.get("warning_days_threshold", 14)

    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    if employee.get("blacklisted"):
        return {"show_warning": False, "blacklisted": True}

    exceeded_date = _parse_timestamp(employee.get("balance_exceeded_since"))
    balance = employee.get("balance", 0.0)

    if balance > warning_threshold and exceeded_date:
        days_diff = (datetime.now(timezone.utc) - exceeded_date).days
        if days_diff >= warning_days:
            return {
                "show_warning": True,
                "balance": balance,
                "days_over_threshold": days_diff,
                "threshold": warning_threshold
            }

    return {"show_warning": False}

# =====================
# MENU ITEMS
# =====================

@api_router.get("/reports/sales/popular-items")
async def get_popular_items(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    limit: int = 20,
):
    """Return the most popular items ranked by quantity sold."""
    query = {}
    if start_date and end_date:
        query["order_date"] = {"$gte": start_date, "$lte": end_date}

    orders = await db.orders.find(query, {"_id": 0}).to_list(10000)

    item_stats = {}
    for order in orders:
        for item in order["items"]:
            key = item["menu_item_id"]
            if key not in item_stats:
                item_stats[key] = {
                    "item_name": item["menu_item_name"],
                    "total_quantity": 0,
                    "total_revenue": 0.0,
                    "order_count": 0
                }

            item_stats[key]["total_quantity"] += item["quantity"]
            item_stats[key]["total_revenue"] += item["price_at_time"] * item["quantity"]
            item_stats[key]["order_count"] += 1

    # Zero-sale menu items must be visible to the committee as well; they are
    # the main candidates for review rather than data to silently omit.
    active_items = await db.menu_items.find({"active": True}, {"_id": 0}).to_list(1000)
    for menu_item in active_items:
        item_stats.setdefault(menu_item["id"], {
            "item_name": menu_item["name"],
            "total_quantity": 0,
            "total_revenue": 0.0,
            "order_count": 0,
        })

    ranked = sorted(
        item_stats.values(),
        key=lambda x: x["total_quantity"],
        reverse=True
    )

    return ranked[:limit]

@api_router.get("/menu-items", response_model=List[MenuItem])
async def get_menu_items(active_only: bool = False, category: Optional[str] = None):
    query = {}
    if active_only:
        query["active"] = True
    if category:
        query["category"] = category
    
    menu_items = await db.menu_items.find(query, {"_id": 0}).sort("name", 1).to_list(1000)
    return [_menu_item_for_client(item) for item in menu_items]

@api_router.get("/menu-items/popular", response_model=List[MenuItem])
async def get_popular_menu_items():
    """Return the 6 most popular menu items since the last billing export."""

    settings = await db.settings.find_one({}, {"_id": 0})

    query = {}

    if settings and settings.get("last_billing_export_date"):
        query["order_date"] = {
            "$gte": settings["last_billing_export_date"]
        }

    orders = await db.orders.find(query, {"_id": 0}).to_list(10000)

    item_counts = {}

    for order in orders:
        for item in order["items"]:
            item_id = item["menu_item_id"]

            if item_id not in item_counts:
                item_counts[item_id] = 0

            item_counts[item_id] += item["quantity"]

    ranked_ids = sorted(
        item_counts,
        key=item_counts.get,
        reverse=True
    )[:6]

    popular_items = []

    for item_id in ranked_ids:
        menu_item = await db.menu_items.find_one(
            {
                "id": item_id,
                "active": True
            },
            {"_id": 0}
        )

        if menu_item:
            popular_items.append(_menu_item_for_client(menu_item))

    return popular_items

@api_router.get("/menu-items/{item_id}", response_model=MenuItem)
async def get_menu_item(item_id: str):
    item = await db.menu_items.find_one({"id": item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found")
    return _menu_item_for_client(item)

@api_router.post("/menu-items", response_model=MenuItem)
async def create_menu_item(item: MenuItemCreate):
    item_data = item.model_dump()
    # Older API clients only supplied one reorder number. Treat it as both
    # values so existing workflows continue unchanged until edited.
    if item_data["reorder_trigger_level"] is None:
        item_data["reorder_trigger_level"] = item_data["reorder_level"]
    if item_data["reorder_trigger_level"] > item_data["reorder_level"]:
        raise HTTPException(status_code=422, detail="The low-stock trigger cannot be higher than the restock target.")
    _validate_discount(item_data, item_data)
    item_data["created_at"] = datetime.now(timezone.utc).isoformat()
    item_obj = MenuItem(**item_data)
    await db.menu_items.insert_one(item_obj.model_dump())
    return _menu_item_for_client(item_obj.model_dump())

@api_router.put("/menu-items/{item_id}", response_model=MenuItem)
async def update_menu_item(item_id: str, update: MenuItemUpdate):
    item = await db.menu_items.find_one({"id": item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found")
    
    update_dict = {k: v for k, v in update.model_dump().items() if v is not None}
    if not update_dict:
        raise HTTPException(status_code=400, detail="No fields to update")
    proposed_target = update_dict.get("reorder_level", item["reorder_level"])
    proposed_trigger = update_dict.get(
        "reorder_trigger_level",
        item.get("reorder_trigger_level", item["reorder_level"]),
    )
    if proposed_trigger > proposed_target:
        raise HTTPException(status_code=422, detail="The low-stock trigger cannot be higher than the restock target.")
    _validate_discount(item, update_dict)
    
    await db.menu_items.update_one({"id": item_id}, {"$set": update_dict})
    updated_item = await db.menu_items.find_one({"id": item_id}, {"_id": 0})
    return _menu_item_for_client(updated_item)

@api_router.delete("/menu-items/{item_id}")
async def delete_menu_item(item_id: str):
    item = await db.menu_items.find_one({"id": item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found")
    await db.menu_items.update_one({"id": item_id}, {"$set": {"active": False}})
    return {"message": "Menu item archived. It is hidden from ordering and can be restored later."}


@api_router.delete("/menu-items/{item_id}/permanent")
async def permanently_delete_menu_item(item_id: str):
    """Remove an unused archived menu item while retaining all sale and stock audit data."""
    item = await db.menu_items.find_one({"id": item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found")
    if item.get("active", True):
        raise HTTPException(
            status_code=400,
            detail="Archive this menu item before permanently removing it.",
        )
    orders = await db.orders.find({}, {"_id": 0}).to_list(10000)
    if any(
        order_item.get("menu_item_id") == item_id
        for order in orders
        for order_item in order.get("items", [])
    ):
        raise HTTPException(
            status_code=409,
            detail="This menu item has order history, so it must stay archived to protect billing history.",
        )
    if await db.inventory_history.find_one({"menu_item_id": item_id}, {"_id": 0}):
        raise HTTPException(
            status_code=409,
            detail="This menu item has stock history, so it must stay archived to protect inventory reports.",
        )

    await db.menu_items.delete_one({"id": item_id})
    return {"message": "Archived menu item permanently removed."}

# =====================
# ORDERS
# =====================

BEER_SHOUT_CATEGORY = "Drinks (Alcoholic)"


def _money(value: Any) -> Decimal:
    """Normalize stored float amounts at the application's two-decimal boundary."""
    return Decimal(str(value)).quantize(Decimal("0.01"))


def _beer_shout_document(shout: BeerShoutDB) -> Dict[str, Any]:
    document = shout.model_dump()
    document["remaining_amount"] = float(
        max(Decimal("0.00"), _money(shout.maximum_amount) - _money(shout.amount_used))
    )
    return document


def _begin_immediate(session: Session) -> None:
    """Take SQLite's write lock before reading balances used by a transaction."""
    session.connection().exec_driver_sql("BEGIN IMMEDIATE")


def _order_item_signature(items: Sequence[Any]) -> List[Tuple[str, int]]:
    """Normalize an order basket for detecting a pure employee reassignment."""
    signature = []
    for item in items:
        if isinstance(item, OrderItemInput):
            signature.append((item.menu_item_id, item.quantity))
        else:
            signature.append((item["menu_item_id"], item["quantity"]))
    return sorted(signature)


async def _reassign_order_preserving_basket(
    order_id: str,
    new_employee_id: str,
    requested_items: Sequence[Tuple[str, int]],
) -> Dict[str, Any]:
    """Move an unchanged pending order without rewriting its sale effects."""
    source_employee_id = None
    target_employee_id = None
    with Session(engine) as session:
        _begin_immediate(session)
        order_record = session.get(OrderDB, order_id)
        if order_record is None:
            raise HTTPException(status_code=404, detail="Order not found")
        if order_record.exported:
            raise HTTPException(status_code=400, detail="Cannot edit an already exported order")
        if session.exec(
            select(BeerShoutUseDB).where(BeerShoutUseDB.order_id == order_id)
        ).first():
            raise HTTPException(
                status_code=409,
                detail="Cannot edit a Beer Shout-backed order because its use ledger must remain immutable.",
            )
        if _order_item_signature(order_record.items or []) != list(requested_items):
            raise HTTPException(
                status_code=409,
                detail="The order changed while it was being edited. Reload it and try again.",
            )

        source_employee = session.get(EmployeeDB, order_record.employee_id)
        target_employee = session.get(EmployeeDB, new_employee_id)
        if target_employee is None:
            raise HTTPException(status_code=404, detail="New employee not found")
        if target_employee.merged_into_employee_id:
            raise HTTPException(
                status_code=409,
                detail="Cannot move an order to an employee card that was merged into another card.",
            )
        if not target_employee.active:
            raise HTTPException(status_code=403, detail="Cannot move an order to an archived employee card")
        if source_employee is None:
            raise HTTPException(status_code=409, detail="The order's original employee card no longer exists")
        if source_employee.id == target_employee.id:
            raise HTTPException(status_code=400, detail="The order already belongs to that employee")

        charge = _money(order_record.total_amount)
        source_employee.balance = float(_money(source_employee.balance) - charge)
        target_employee.balance = float(_money(target_employee.balance) + charge)
        order_record.employee_id = target_employee.id
        order_record.employee_name = target_employee.display_name
        session.add(source_employee)
        session.add(target_employee)
        session.add(order_record)
        session.commit()
        session.refresh(order_record)
        result = order_record.model_dump()
        source_employee_id = source_employee.id
        target_employee_id = target_employee.id

    await check_and_update_blacklist(source_employee_id)
    await check_and_update_blacklist(target_employee_id)
    return result


def _finalize_beer_shout(
    session: Session,
    shout: BeerShoutDB,
    ended_at: datetime,
    reason: str,
) -> bool:
    """Finalize and charge a shout once; callers own the surrounding transaction."""
    if shout.status != "active":
        return False

    shouter = session.get(EmployeeDB, shout.shouter_employee_id)
    if shouter is None:
        raise HTTPException(
            status_code=409,
            detail="Cannot finalize this beer shout because its shouter record is missing.",
        )

    settlement = _money(shout.amount_used)
    finalized_at = ended_at.astimezone(timezone.utc).isoformat()
    shout.status = "ended"
    shout.ended_at = finalized_at
    shout.end_reason = reason
    shout.settlement_amount = float(settlement)
    shout.settlement_finalized_at = finalized_at
    session.add(shout)

    shouter.balance = float(_money(shouter.balance) + settlement)
    session.add(shouter)
    return True


def _beer_shout_can_fund_any_available_item(session: Session, shout: BeerShoutDB) -> bool:
    """Return whether an active shout can still pay for one ready alcoholic drink."""
    remaining = _money(shout.maximum_amount) - _money(shout.amount_used)
    eligible_items = session.exec(
        select(MenuItemDB).where(
            MenuItemDB.active == True,  # noqa: E712
            MenuItemDB.category == BEER_SHOUT_CATEGORY,
        )
    ).all()
    return any(
        item.current_stock > 0 and _money(item.price) <= remaining
        for item in eligible_items
    )


def _canonical_item_quantities(items: List[Any], item_id_field: str) -> Dict[str, int]:
    """Collapse repeated item IDs so a checkout retry matches its immutable ledger."""
    quantities: Dict[str, int] = {}
    for item in items:
        item_id = getattr(item, item_id_field, None)
        if item_id is None:
            item_id = getattr(item, "menu_item_id")
        quantities[item_id] = quantities.get(item_id, 0) + item.quantity
    return quantities


@api_router.post("/beer-shouts")
async def start_beer_shout(request: BeerShoutStartRequest):
    now = datetime.now(timezone.utc)
    expires_at = _parse_timestamp(request.expires_at)
    if expires_at is None:
        raise HTTPException(status_code=422, detail="Expiry must be a valid ISO date and time")
    if expires_at <= now:
        raise HTTPException(status_code=422, detail="Expiry must be in the future")

    maximum_amount = _money(request.maximum_amount)
    if maximum_amount <= 0:
        raise HTTPException(status_code=422, detail="Maximum amount must be at least $0.01")

    with Session(engine) as session:
        _begin_immediate(session)
        shouter = session.get(EmployeeDB, request.shouter_employee_id)
        if shouter is None:
            raise HTTPException(status_code=404, detail="Employee not found")
        if not shouter.active:
            raise HTTPException(status_code=403, detail="Employee is archived")
        if shouter.blacklisted:
            raise HTTPException(status_code=403, detail="Employee is blacklisted")

        shout = BeerShoutDB(
            id=str(uuid.uuid4()),
            shouter_employee_id=shouter.id,
            shouter_name=shouter.display_name,
            maximum_amount=float(maximum_amount),
            amount_used=0.0,
            started_at=now.isoformat(),
            expires_at=expires_at.isoformat(),
            status="active",
        )
        session.add(shout)
        session.commit()
        session.refresh(shout)
        return _beer_shout_document(shout)


@api_router.get("/beer-shouts/active")
async def list_active_beer_shouts():
    now = datetime.now(timezone.utc)
    finalized_shouter_ids: List[str] = []
    with Session(engine) as session:
        _begin_immediate(session)
        active_shouts = session.exec(
            select(BeerShoutDB).where(BeerShoutDB.status == "active")
        ).all()
        for shout in active_shouts:
            expires_at = _parse_timestamp(shout.expires_at)
            if expires_at is None or expires_at <= now:
                if _finalize_beer_shout(session, shout, now, "expired"):
                    finalized_shouter_ids.append(shout.shouter_employee_id)
            elif not _beer_shout_can_fund_any_available_item(session, shout):
                if _finalize_beer_shout(
                    session, shout, now, "insufficient_remaining_funds"
                ):
                    finalized_shouter_ids.append(shout.shouter_employee_id)
        session.commit()
        remaining = [
            _beer_shout_document(shout)
            for shout in active_shouts
            if shout.status == "active"
        ]

    for employee_id in set(finalized_shouter_ids):
        await check_and_update_blacklist(employee_id)
    return sorted(remaining, key=lambda shout: shout["expires_at"])


@api_router.post("/beer-shouts/{shout_id}/end")
async def end_beer_shout(shout_id: str):
    now = datetime.now(timezone.utc)
    was_finalized = False
    with Session(engine) as session:
        _begin_immediate(session)
        shout = session.get(BeerShoutDB, shout_id)
        if shout is None:
            raise HTTPException(status_code=404, detail="Beer shout not found")

        if shout.status == "active":
            expires_at = _parse_timestamp(shout.expires_at)
            reason = "expired" if expires_at is None or expires_at <= now else "ended_by_shouter"
            was_finalized = _finalize_beer_shout(session, shout, now, reason)
            session.commit()
            session.refresh(shout)
        result = _beer_shout_document(shout)

    if was_finalized:
        await check_and_update_blacklist(result["shouter_employee_id"])
    return result


@api_router.post("/beer-shouts/{shout_id}/checkout", response_model=Order)
async def checkout_with_beer_shout(shout_id: str, checkout: BeerShoutCheckoutRequest):
    # Preserve the same employee access checks used by normal checkout, while
    # keeping the shouted order's recipient charge at zero.
    await _archive_expired_temporary_employees()
    await check_and_update_blacklist(checkout.employee_id)
    now = datetime.now(timezone.utc)
    expired_shouter_id: Optional[str] = None

    with Session(engine) as session:
        _begin_immediate(session)

        existing_order = session.get(OrderDB, checkout.checkout_id)
        if existing_order is not None:
            existing_uses = session.exec(
                select(BeerShoutUseDB).where(
                    BeerShoutUseDB.order_id == checkout.checkout_id
                )
            ).all()
            if existing_uses and all(use.beer_shout_id == shout_id for use in existing_uses):
                requested_quantities = _canonical_item_quantities(checkout.items, "menu_item_id")
                shouted_quantities = _canonical_item_quantities(existing_uses, "menu_item_id")
                paid_order = session.get(OrderDB, f"{checkout.checkout_id}:paid")
                paid_quantities = (
                    _canonical_item_quantities(paid_order.items, "menu_item_id")
                    if paid_order is not None
                    else {}
                )
                if (
                    existing_order.employee_id == checkout.employee_id
                    and requested_quantities == {**shouted_quantities, **paid_quantities}
                ):
                    return Order(**existing_order.model_dump())
                raise HTTPException(
                    status_code=409,
                    detail="Checkout ID does not match the original beer shout item selection",
                )
            raise HTTPException(
                status_code=409,
                detail="Checkout ID has already been used for another order",
            )

        shout = session.get(BeerShoutDB, shout_id)
        if shout is None:
            raise HTTPException(status_code=404, detail="Beer shout not found")
        if shout.status != "active":
            raise HTTPException(status_code=409, detail="Beer shout has ended")

        expires_at = _parse_timestamp(shout.expires_at)
        if expires_at is None or expires_at <= now:
            _finalize_beer_shout(session, shout, now, "expired")
            expired_shouter_id = shout.shouter_employee_id
            session.commit()
        else:
            recipient = session.get(EmployeeDB, checkout.employee_id)
            if recipient is None:
                raise HTTPException(status_code=404, detail="Employee not found")
            if not recipient.active:
                raise HTTPException(status_code=403, detail="Employee is archived")
            if recipient.blacklisted:
                raise HTTPException(status_code=403, detail="Employee is blacklisted")

            quantities: Dict[str, int] = {}
            for item_input in checkout.items:
                quantities[item_input.menu_item_id] = (
                    quantities.get(item_input.menu_item_id, 0) + item_input.quantity
                )

            shouted_menu_items: List[Tuple[MenuItemDB, int]] = []
            paid_menu_items: List[Tuple[MenuItemDB, int]] = []
            shouted_total = Decimal("0.00")
            paid_total = Decimal("0.00")
            for menu_item_id, quantity in quantities.items():
                menu_item = session.get(MenuItemDB, menu_item_id)
                if menu_item is None:
                    raise HTTPException(
                        status_code=404,
                        detail=f"Menu item {menu_item_id} not found",
                    )
                if not menu_item.active:
                    raise HTTPException(
                        status_code=400,
                        detail=f"{menu_item.name} is archived and unavailable",
                    )
                if menu_item.current_stock < quantity:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Insufficient stock for {menu_item.name}",
                    )
                if menu_item.category == BEER_SHOUT_CATEGORY:
                    shouted_menu_items.append((menu_item, quantity))
                    shouted_total += _money(_sale_price(menu_item.model_dump())) * quantity
                else:
                    paid_menu_items.append((menu_item, quantity))
                    paid_total += _money(_sale_price(menu_item.model_dump())) * quantity

            if not shouted_menu_items:
                raise HTTPException(
                    status_code=400,
                    detail=f"Choose at least one {BEER_SHOUT_CATEGORY} item to use a Beer Shout",
                )

            shouted_total = _money(shouted_total)
            paid_total = _money(paid_total)
            remaining = _money(shout.maximum_amount) - _money(shout.amount_used)
            if shouted_total > remaining:
                raise HTTPException(
                    status_code=409,
                    detail="Selected beer shout does not have enough remaining funds",
                )

            order_items = [
                OrderItem(
                    menu_item_id=menu_item.id,
                    menu_item_name=menu_item.name,
                    quantity=quantity,
                    price_at_time=_sale_price(menu_item.model_dump()),
                ).model_dump()
                for menu_item, quantity in shouted_menu_items
            ]
            order_record = OrderDB(
                id=checkout.checkout_id,
                employee_id=recipient.id,
                employee_name=recipient.display_name,
                order_date=now.isoformat(),
                items=order_items,
                total_amount=0.0,
                exported=False,
            )
            session.add(order_record)

            if paid_menu_items:
                paid_order_record = OrderDB(
                    id=f"{checkout.checkout_id}:paid",
                    employee_id=recipient.id,
                    employee_name=recipient.display_name,
                    order_date=now.isoformat(),
                    items=[
                        OrderItem(
                            menu_item_id=menu_item.id,
                            menu_item_name=menu_item.name,
                            quantity=quantity,
                            price_at_time=_sale_price(menu_item.model_dump()),
                        ).model_dump()
                        for menu_item, quantity in paid_menu_items
                    ],
                    total_amount=float(paid_total),
                    exported=False,
                )
                session.add(paid_order_record)
                recipient.balance = float(_money(recipient.balance) + paid_total)
                session.add(recipient)

            for menu_item, quantity in shouted_menu_items:
                sale_price = _sale_price(menu_item.model_dump())
                line_total = _money(sale_price) * quantity
                menu_item.current_stock -= quantity
                if menu_item.discount_active and menu_item.current_stock <= 0:
                    menu_item.discount_active = False
                session.add(menu_item)
                session.add(
                    InventoryHistoryDB(
                        id=str(uuid.uuid4()),
                        menu_item_id=menu_item.id,
                        menu_item_name=menu_item.name,
                        action="sale",
                        quantity_change=-quantity,
                        stock_location="ready",
                        reason=f"Beer shout order by {recipient.display_name}",
                        date=now.isoformat(),
                    )
                )
                session.add(
                    BeerShoutUseDB(
                        id=str(uuid.uuid4()),
                        beer_shout_id=shout.id,
                        order_id=order_record.id,
                        shouter_employee_id=shout.shouter_employee_id,
                        shouter_name=shout.shouter_name,
                        recipient_employee_id=recipient.id,
                        recipient_name=recipient.display_name,
                        menu_item_id=menu_item.id,
                        menu_item_name=menu_item.name,
                        quantity=quantity,
                        unit_price=sale_price,
                        total_amount=float(line_total),
                        used_at=now.isoformat(),
                    )
                )

            for menu_item, quantity in paid_menu_items:
                menu_item.current_stock -= quantity
                session.add(menu_item)
                session.add(
                    InventoryHistoryDB(
                        id=str(uuid.uuid4()),
                        menu_item_id=menu_item.id,
                        menu_item_name=menu_item.name,
                        action="sale",
                        quantity_change=-quantity,
                        stock_location="ready",
                        reason=f"Order by {recipient.display_name}",
                        date=now.isoformat(),
                    )
                )

            shout.amount_used = float(_money(shout.amount_used) + shouted_total)
            session.add(shout)
            if not _beer_shout_can_fund_any_available_item(session, shout):
                _finalize_beer_shout(
                    session, shout, now, "insufficient_remaining_funds"
                )
            session.commit()
            session.refresh(order_record)
            return Order(**order_record.model_dump())

    if expired_shouter_id is not None:
        await check_and_update_blacklist(expired_shouter_id)
    raise HTTPException(status_code=409, detail="Beer shout has expired")

@api_router.post("/orders", response_model=Order)
async def create_order(order: OrderCreate):
    # Recheck time-based access rules at the point an order is placed. This
    # prevents a cached card from bypassing a newly due suspension.
    await _archive_expired_temporary_employees()
    await check_and_update_blacklist(order.employee_id)
    with Session(engine) as session:
        _begin_immediate(session)
        employee = session.get(EmployeeDB, order.employee_id)
        if employee is None:
            raise HTTPException(status_code=404, detail="Employee not found")

        if not employee.active:
            raise HTTPException(status_code=403, detail="Employee is archived")

        if employee.blacklisted:
            raise HTTPException(status_code=403, detail="Employee is blacklisted")

        quantities: Dict[str, int] = {}
        for item_input in order.items:
            quantities[item_input.menu_item_id] = (
                quantities.get(item_input.menu_item_id, 0) + item_input.quantity
            )

        validated_items: List[Tuple[MenuItemDB, int]] = []
        for menu_item_id, quantity in quantities.items():
            menu_item = session.get(MenuItemDB, menu_item_id)
            if menu_item is None:
                raise HTTPException(status_code=404, detail=f"Menu item {menu_item_id} not found")

            if not menu_item.active:
                raise HTTPException(status_code=400, detail=f"{menu_item.name} is archived and unavailable")

            if menu_item.current_stock < quantity:
                raise HTTPException(status_code=400, detail=f"Insufficient stock for {menu_item.name}")

            validated_items.append((menu_item, quantity))

        now = datetime.now(timezone.utc).isoformat()
        order_items: List[OrderItem] = []
        total_amount = 0.0
        for menu_item, quantity in validated_items:
            item_snapshot = menu_item.model_dump()
            sale_price = _sale_price(item_snapshot)
            order_item_data = {
                "menu_item_id": menu_item.id,
                "menu_item_name": menu_item.name,
                "quantity": quantity,
                "price_at_time": sale_price,
            }
            if item_snapshot.get("discount_active"):
                order_item_data.update({
                    "regular_price_at_time": float(menu_item.price),
                    "discounted": True,
                })
            order_items.append(OrderItem(**order_item_data))
            total_amount += sale_price * quantity

            menu_item.current_stock -= quantity
            if menu_item.pending_sale_price is not None and menu_item.current_stock <= 0:
                # Policy 2 applies the queued price only after the old ready
                # stock has sold out. Keep that transition in this checkout
                # transaction with the stock decrement and sale history.
                next_price = float(menu_item.pending_sale_price)
                menu_item.price = next_price
                menu_item.price_group = f"${next_price:.2f}"
                menu_item.pending_sale_price = None
                menu_item.pending_sale_price_context = None
            if menu_item.discount_active and menu_item.current_stock <= 0:
                # A discount ends when the ready-to-sell shelf/fridge stock
                # sells out. Storage stock deliberately does not keep a
                # discount active.
                menu_item.discount_active = False
            session.add(menu_item)
            session.add(
                InventoryHistoryDB(
                    id=str(uuid.uuid4()),
                    menu_item_id=menu_item.id,
                    menu_item_name=menu_item.name,
                    action="sale",
                    quantity_change=-quantity,
                    stock_location="ready",
                    reason=f"Order by {employee.display_name}",
                    date=now,
                )
            )

        order_obj = Order(
            employee_id=order.employee_id,
            employee_name=employee.display_name,
            order_date=now,
            items=order_items,
            total_amount=total_amount,
            exported=False,
        )
        session.add(OrderDB(**order_obj.model_dump()))

        employee.balance += total_amount
        session.add(employee)
        session.commit()

    await check_and_update_blacklist(order.employee_id)
    return order_obj

async def reverse_order_effects(order: dict):
    """Reverse the inventory and balance effects of an order."""
    # Restore stock and record adjustment history
    for item in order.get("items", []):
        await db.menu_items.update_one(
            {"id": item["menu_item_id"]},
            {"$inc": {"current_stock": item["quantity"]}}
        )
        inv_history = InventoryHistory(
            menu_item_id=item["menu_item_id"],
            menu_item_name=item["menu_item_name"],
            action="order_reversal",
            quantity_change=item["quantity"],
            reason=f"Reversal of order for {order.get('employee_name', 'unknown')}",
            date=datetime.now(timezone.utc).isoformat()
        )
        await db.inventory_history.insert_one(inv_history.model_dump())

    # Reduce employee balance
    employee = await db.employees.find_one({"id": order["employee_id"]}, {"_id": 0})
    if employee:
        # Balances can now legitimately be negative when the Master workbook
        # returns a credit/surplus. Reversing a later order must preserve it.
        new_balance = employee.get("balance", 0.0) - order.get("total_amount", 0.0)
        await db.employees.update_one(
            {"id": order["employee_id"]},
            {"$set": {"balance": new_balance}}
        )
        await check_and_update_blacklist(order["employee_id"])

@api_router.delete("/orders/{order_id}")
async def delete_order(order_id: str):
    """Committee can delete an incorrect order. Reverses inventory and balance."""
    order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if await db.beer_shout_uses.find_one({"order_id": order_id}, {"_id": 0}):
        raise HTTPException(
            status_code=409,
            detail="Cannot delete a Beer Shout-backed order because its use ledger must remain immutable.",
        )
    if order.get("exported"):
        raise HTTPException(status_code=400, detail="Cannot delete an already exported order")

    await reverse_order_effects(order)
    await db.orders.delete_one({"id": order_id})
    return {"message": "Order deleted and balances restored"}

@api_router.put("/orders/{order_id}", response_model=Order)
async def edit_order(order_id: str, edit: OrderEditRequest):
    """Committee can edit an order to fix mistakes (wrong user, wrong items)."""
    order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if await db.beer_shout_uses.find_one({"order_id": order_id}, {"_id": 0}):
        raise HTTPException(
            status_code=409,
            detail="Cannot edit a Beer Shout-backed order because its use ledger must remain immutable.",
        )
    if order.get("exported"):
        raise HTTPException(status_code=400, detail="Cannot edit an already exported order")
    if edit.employee_id is None and edit.items is None:
        raise HTTPException(status_code=400, detail="No changes to make")
    if edit.items is not None and not edit.items:
        raise HTTPException(status_code=400, detail="An order must contain at least one item")

    # Determine new employee and items
    new_employee_id = edit.employee_id or order["employee_id"]
    new_items_input = edit.items if edit.items is not None else [
        OrderItemInput(menu_item_id=i["menu_item_id"], quantity=i["quantity"])
        for i in order.get("items", [])
    ]

    # Validate employee
    new_employee = await db.employees.find_one({"id": new_employee_id}, {"_id": 0})
    if not new_employee:
        raise HTTPException(status_code=404, detail="New employee not found")
    if new_employee_id != order["employee_id"]:
        if new_employee.get("merged_into_employee_id"):
            raise HTTPException(
                status_code=409,
                detail="Cannot move an order to an employee card that was merged into another card.",
            )
        if not new_employee.get("active", True):
            raise HTTPException(status_code=403, detail="Cannot move an order to an archived employee card")

    requested_signature = _order_item_signature(new_items_input)
    if _order_item_signature(order.get("items", [])) == requested_signature:
        if new_employee_id == order["employee_id"]:
            raise HTTPException(status_code=400, detail="No changes to make")
        return await _reassign_order_preserving_basket(
            order_id,
            new_employee_id,
            requested_signature,
        )

    # Validate the replacement before reversing the saved order. Stock from the
    # existing order will be restored, so include it in the availability check.
    restored_quantities = {}
    for item in order.get("items", []):
        item_id = item["menu_item_id"]
        restored_quantities[item_id] = restored_quantities.get(item_id, 0) + item["quantity"]

    requested_quantities = {}
    for item_input in new_items_input:
        menu_item = await db.menu_items.find_one({"id": item_input.menu_item_id}, {"_id": 0})
        if not menu_item:
            raise HTTPException(status_code=404, detail=f"Menu item {item_input.menu_item_id} not found")

        requested_quantities[item_input.menu_item_id] = (
            requested_quantities.get(item_input.menu_item_id, 0) + item_input.quantity
        )
        available_quantity = (
            menu_item["current_stock"]
            + restored_quantities.get(item_input.menu_item_id, 0)
        )
        if available_quantity < requested_quantities[item_input.menu_item_id]:
            raise HTTPException(status_code=400, detail=f"Insufficient stock for {menu_item['name']}")

    # Reverse the saved order only after the replacement is known to be valid.
    await reverse_order_effects(order)
    new_employee = await db.employees.find_one({"id": new_employee_id}, {"_id": 0})

    # Apply new order effects
    new_items = []
    total_amount = 0.0
    original_items_by_id = {}
    for original_item in order.get("items", []):
        original_items_by_id.setdefault(original_item["menu_item_id"], original_item)
    for item_input in new_items_input:
        menu_item = await db.menu_items.find_one({"id": item_input.menu_item_id}, {"_id": 0})
        if not menu_item:
            raise HTTPException(status_code=404, detail=f"Menu item {item_input.menu_item_id} not found")
        if menu_item["current_stock"] < item_input.quantity:
            raise HTTPException(status_code=400, detail=f"Insufficient stock for {menu_item['name']}")

        await db.menu_items.update_one(
            {"id": item_input.menu_item_id},
            {"$inc": {"current_stock": -item_input.quantity}}
        )
        inv_history = InventoryHistory(
            menu_item_id=item_input.menu_item_id,
            menu_item_name=menu_item["name"],
            action="order_edit",
            quantity_change=-item_input.quantity,
            reason=f"Order edit for {new_employee['display_name']}",
            date=datetime.now(timezone.utc).isoformat()
        )
        await db.inventory_history.insert_one(inv_history.model_dump())

        original_item = original_items_by_id.get(item_input.menu_item_id)
        if original_item:
            order_item_data = dict(original_item)
            order_item_data["quantity"] = item_input.quantity
            order_item_data.setdefault("menu_item_name", menu_item["name"])
            line_price = float(original_item["price_at_time"])
        else:
            line_price = _sale_price(menu_item)
            order_item_data = {
                "menu_item_id": item_input.menu_item_id,
                "menu_item_name": menu_item["name"],
                "quantity": item_input.quantity,
                "price_at_time": line_price,
            }
            if menu_item.get("discount_active"):
                order_item_data.update({
                    "regular_price_at_time": float(menu_item["price"]),
                    "discounted": True,
                })
        new_items.append(OrderItem(**order_item_data))
        total_amount += line_price * item_input.quantity

    # Update balance for new employee
    new_balance = new_employee.get("balance", 0.0) + total_amount
    await db.employees.update_one(
        {"id": new_employee_id},
        {"$set": {"balance": new_balance}}
    )
    await check_and_update_blacklist(new_employee_id)

    # Update order document
    update_dict = {
        "employee_id": new_employee_id,
        "employee_name": new_employee["display_name"],
        "items": [i.model_dump() for i in new_items],
        "total_amount": total_amount,
    }
    await db.orders.update_one({"id": order_id}, {"$set": update_dict})
    updated_order = await db.orders.find_one({"id": order_id}, {"_id": 0})
    return updated_order

@api_router.get("/orders", response_model=List[Order])
async def get_orders(employee_id: Optional[str] = None, exported: Optional[bool] = None):
    query = {}
    if employee_id:
        query["employee_id"] = employee_id
    if exported is not None:
        query["exported"] = exported
    
    orders = await db.orders.find(query, {"_id": 0}).sort("order_date", -1).to_list(1000)
    return orders

# =====================
# INVENTORY
# =====================

def _reorder_trigger(item: Dict[str, Any]) -> int:
    return int(item.get("reorder_trigger_level", item.get("reorder_level", 0)))


def _needs_reorder(item: Dict[str, Any]) -> bool:
    return int(item.get("current_stock", 0)) <= _reorder_trigger(item)

@api_router.post("/inventory/adjust")
async def adjust_inventory(adjustment: InventoryAdjustment):
    menu_item = await db.menu_items.find_one({"id": adjustment.menu_item_id}, {"_id": 0})
    if not menu_item:
        raise HTTPException(status_code=404, detail="Menu item not found")

    stock_field = "current_stock" if adjustment.stock_location == "ready" else "storage_stock"
    current_quantity = int(menu_item.get(stock_field, 0))
    if current_quantity + adjustment.quantity_change < 0:
        location_label = "ready-to-sell" if adjustment.stock_location == "ready" else "storage"
        raise HTTPException(
            status_code=400,
            detail=f"This adjustment would make {location_label} stock negative.",
        )

    await db.menu_items.update_one(
        {"id": adjustment.menu_item_id},
        {"$inc": {stock_field: adjustment.quantity_change}}
    )

    # Record history
    action = "restock" if adjustment.quantity_change > 0 else "adjustment"
    location_label = "shelf/fridge" if adjustment.stock_location == "ready" else "storage"
    reason = adjustment.reason if adjustment.reason else (
        f"{location_label.title()} restock" if adjustment.quantity_change > 0 else f"{location_label.title()} stock adjustment"
    )
    inv_history = InventoryHistory(
        menu_item_id=adjustment.menu_item_id,
        menu_item_name=menu_item["name"],
        action=action,
        quantity_change=adjustment.quantity_change,
        stock_location=adjustment.stock_location,
        reason=reason,
        date=datetime.now(timezone.utc).isoformat()
    )
    await db.inventory_history.insert_one(inv_history.model_dump())

    return {"message": f"{location_label.title()} stock adjusted successfully"}


@api_router.post("/inventory/reconcile")
async def reconcile_physical_inventory(request: InventoryReconciliationRequest):
    item = await db.menu_items.find_one({"id": request.menu_item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found.")
    stock_field = "current_stock" if request.stock_location == "ready" else "storage_stock"
    expected = int(item.get(stock_field, 0))
    variance = int(request.actual_quantity) - expected
    settings = await db.settings.find_one({}, {"_id": 0}) or {}
    unit_cost = float(item.get("cost_price") or item.get("price") or 0)
    retail_price = float(_sale_price(item))
    missing_units_threshold = int(settings.get("variance_missing_units_threshold", 2))
    loss_value_threshold = float(settings.get("variance_loss_value_threshold", 10))
    loss_value = float(_money(max(0, -variance) * unit_cost))
    attention = (
        variance <= -missing_units_threshold
        or loss_value >= loss_value_threshold
    )
    if not request.confirmed:
        return {
            "requires_confirmation": True,
            "item_name": item["name"],
            "stock_location": request.stock_location,
            "expected_quantity": expected,
            "actual_quantity": request.actual_quantity,
            "variance_quantity": variance,
            "loss_value": loss_value,
            "attention": attention,
        }
    now = datetime.now(timezone.utc).isoformat()
    await db.menu_items.update_one({"id": item["id"]}, {"$set": {stock_field: int(request.actual_quantity)}})
    variance_record = InventoryVarianceDB(
        id=str(uuid.uuid4()), menu_item_id=item["id"], menu_item_name=item["name"],
        stock_location=request.stock_location, expected_quantity=expected,
        actual_quantity=request.actual_quantity, variance_quantity=variance,
        unit_cost=unit_cost, retail_price=retail_price, loss_value=loss_value,
        attention=attention, missing_units_threshold=missing_units_threshold,
        loss_value_threshold=loss_value_threshold, note=request.note.strip(), confirmed_at=now,
    )
    await db.inventory_variances.insert_one(variance_record.model_dump())
    await db.inventory_history.insert_one(InventoryHistory(
        menu_item_id=item["id"], menu_item_name=item["name"], action="physical_check",
        quantity_change=variance, stock_location=request.stock_location,
        reason=request.note.strip() or "Physical stock check confirmed", date=now,
    ).model_dump())
    return {"message": "Physical count saved and digital stock corrected.", "variance": variance_record.model_dump()}


@api_router.get("/inventory/variances")
async def get_inventory_variances():
    return await db.inventory_variances.find({}, {"_id": 0}).sort("confirmed_at", -1).to_list(2000)


@api_router.get("/inventory/assets")
async def get_inventory_assets():
    items = await db.menu_items.find({}, {"_id": 0}).to_list(2000)
    merch = await db.merch_items.find({}, {"_id": 0}).to_list(1000)
    employees = await db.employees.find({}, {"_id": 0}).to_list(10000)
    def values(row: Dict[str, Any], quantity: int):
        cost = float(row.get("cost_price") or row.get("price") or 0)
        retail = float(_sale_price(row) if "price" in row else row.get("price", 0))
        return quantity * cost, quantity * retail
    inventory_cost = inventory_retail = 0.0
    for item in items:
        cost, retail = values(item, int(item.get("current_stock", 0)) + int(item.get("storage_stock", 0)))
        inventory_cost += cost
        inventory_retail += retail
    merch_cost = merch_retail = 0.0
    for item in merch:
        cost, retail = values(item, int(item.get("current_stock", 0)))
        merch_cost += cost
        merch_retail += retail
    outstanding = sum((float(employee.get("balance", 0)) for employee in employees if employee.get("active", True) and not employee.get("merged_into_employee_id") and float(employee.get("balance", 0)) > 0), 0.0)
    return {
        "inventory_cost_value": round(inventory_cost, 2),
        "inventory_retail_value": round(inventory_retail, 2),
        "merch_cost_value": round(merch_cost, 2),
        "merch_retail_value": round(merch_retail, 2),
        "physical_cost_value": round(inventory_cost + merch_cost, 2),
        "physical_retail_value": round(inventory_retail + merch_retail, 2),
        "outstanding_employee_bills": round(outstanding, 2),
    }


def _move_inventory_to_sale_with_physical_check(move: InventoryMoveToSale) -> Dict[str, Any]:
    """Reconcile ready stock and move storage stock in one SQLite transaction."""
    physical_check = move.physical_check
    if physical_check is None:  # pragma: no cover - guarded by the caller
        raise ValueError("A physical check is required for this transaction.")

    session = Session(engine)
    try:
        # Lock the database before reading the values used by the stale-check
        # and the Policy 2 decision. No collection helper may open a second
        # session on this path.
        session.connection().exec_driver_sql("BEGIN IMMEDIATE")
        item_record = session.exec(
            select(MenuItemDB).where(MenuItemDB.id == move.menu_item_id)
        ).first()
        if not item_record:
            raise HTTPException(status_code=404, detail="Menu item not found")

        expected_ready = int(item_record.current_stock)
        if expected_ready != physical_check.expected_quantity:
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "stale_physical_check",
                    "item_name": item_record.name,
                    "expected_quantity": physical_check.expected_quantity,
                    "current_quantity": expected_ready,
                    "message": "Ready stock changed since this physical check started. Count the shelf/fridge again.",
                },
            )

        storage_stock = int(item_record.storage_stock)
        if storage_stock < move.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Only {storage_stock} {item_record.name} available in storage.",
            )

        all_storage_records = session.exec(
            select(RestockLineDB).where(RestockLineDB.menu_item_id == move.menu_item_id)
        ).all()
        all_storage_lines = [
            line for line in all_storage_records if int(line.storage_quantity) > 0
        ]
        recorded_storage = sum(int(line.storage_quantity) for line in all_storage_lines)
        legacy_storage = max(0, storage_stock - recorded_storage)
        if move.use_legacy_stock and move.restock_line_id:
            raise HTTPException(status_code=400, detail="Choose either legacy stock or a dated storage batch, not both.")

        storage_lines = all_storage_lines
        if move.restock_line_id:
            storage_lines = [line for line in storage_lines if line.id == move.restock_line_id]
            if not storage_lines:
                raise HTTPException(status_code=400, detail="That storage record no longer has stock available.")
        elif move.use_legacy_stock or not all_storage_lines:
            if legacy_storage < move.quantity:
                raise HTTPException(
                    status_code=400,
                    detail=f"Only {legacy_storage} {item_record.name} are available as legacy stock.",
                )
            storage_lines = []
        else:
            raise HTTPException(status_code=400, detail="Choose the storage batch you are physically moving.")
        storage_lines.sort(key=lambda line: line.created_at or "")

        # The selected line and its restock run are deliberately re-read in
        # the locked session so the price decision cannot use stale storage.
        selected_line = storage_lines[0] if storage_lines else None
        if move.restock_line_id and selected_line and int(selected_line.storage_quantity) < move.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Only {selected_line.storage_quantity} {item_record.name} are available in the selected storage batch.",
            )
        incoming_price = float(selected_line.future_sale_price) if selected_line else None
        incoming_context: Optional[Dict[str, Any]] = None
        if selected_line and incoming_price is not None:
            run = session.exec(
                select(RestockRunDB).where(RestockRunDB.id == selected_line.restock_run_id)
            ).first()
            incoming_context = {
                "restock_line_id": selected_line.id,
                "restock_date": run.restock_date if run else None,
                "received_quantity": int(selected_line.total_units),
                "moved_quantity": move.quantity,
                "future_sale_price": incoming_price,
            }

        # The physical count is the authoritative ready quantity for the
        # remainder of this operation. This preserves Policy 2 after the
        # count, including the case where the shelf/fridge is found empty.
        current_stock = physical_check.actual_quantity
        current_price = float(item_record.price)
        current_sale_price = _sale_price(item_record.model_dump())
        queued_price = item_record.pending_sale_price
        use_batch_price = move.price_action == "use_batch_price"
        has_different_incoming_price = (
            use_batch_price
            and incoming_price is not None
            and abs(incoming_price - current_price) > 0.0001
        )
        has_conflicting_queued_price = (
            current_stock > 0
            and has_different_incoming_price
            and queued_price is not None
            and abs(float(queued_price) - incoming_price) > 0.0001
        )
        if has_conflicting_queued_price and move.price_conflict_choice is None:
            queued_context = item_record.pending_sale_price_context or {}
            if not isinstance(queued_context, dict):
                queued_context = {}
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "mixed_price_decision_required",
                    "item_name": item_record.name,
                    "current_price": current_price,
                    "current_sale_price": current_sale_price,
                    "queued": {
                        "restock_date": queued_context.get("restock_date"),
                        "received_quantity": queued_context.get("received_quantity"),
                        "moved_quantity": queued_context.get("moved_quantity"),
                        "future_sale_price": float(queued_price),
                    },
                    "incoming": incoming_context,
                },
            )

        settings_record = session.exec(select(SettingsDB)).first()
        missing_units_threshold = int(
            settings_record.variance_missing_units_threshold if settings_record else 2
        )
        loss_value_threshold = float(
            settings_record.variance_loss_value_threshold if settings_record else 10
        )
        item_document = item_record.model_dump()
        unit_cost = float(item_document.get("cost_price") or item_document.get("price") or 0)
        retail_price = float(_sale_price(item_document))
        variance = int(physical_check.actual_quantity) - expected_ready
        loss_value = float(_money(max(0, -variance) * unit_cost))
        attention = (
            variance <= -missing_units_threshold
            or loss_value >= loss_value_threshold
        )
        now = datetime.now(timezone.utc).isoformat()
        physical_reason = physical_check.note.strip() or "Physical stock check confirmed"
        transfer_reason = move.reason or "Moved from storage to shelf/fridge for sale"

        # All validations above are complete. Add every affected record to the
        # same session before the single commit below.
        session.add(InventoryVarianceDB(
            id=str(uuid.uuid4()),
            menu_item_id=item_record.id,
            menu_item_name=item_record.name,
            stock_location="ready",
            expected_quantity=expected_ready,
            actual_quantity=physical_check.actual_quantity,
            variance_quantity=variance,
            unit_cost=unit_cost,
            retail_price=retail_price,
            loss_value=loss_value,
            attention=attention,
            missing_units_threshold=missing_units_threshold,
            loss_value_threshold=loss_value_threshold,
            note=physical_check.note.strip(),
            confirmed_at=now,
        ))
        session.add(InventoryHistoryDB(
            id=str(uuid.uuid4()),
            menu_item_id=item_record.id,
            menu_item_name=item_record.name,
            action="physical_check",
            quantity_change=variance,
            stock_location="ready",
            reason=physical_reason,
            date=now,
        ))

        item_record.current_stock = current_stock + move.quantity
        item_record.storage_stock = storage_stock - move.quantity
        if selected_line:
            selected_line.storage_quantity = int(selected_line.storage_quantity) - move.quantity
            selected_line.ready_quantity = int(selected_line.ready_quantity) + move.quantity

        if move.price_action == "keep_current_price":
            item_record.pending_sale_price = None
            item_record.pending_sale_price_context = None
        elif incoming_price is not None:
            if current_stock > 0 and has_different_incoming_price:
                if queued_price is None or move.price_conflict_choice == "use_incoming":
                    item_record.pending_sale_price = incoming_price
                    item_record.pending_sale_price_context = incoming_context
            elif current_stock == 0:
                item_record.price = incoming_price
                item_record.price_group = f"${incoming_price:.2f}"
                item_record.pending_sale_price = None
                item_record.pending_sale_price_context = None

        session.add(item_record)
        if selected_line:
            session.add(selected_line)
        session.add(InventoryHistoryDB(
            id=str(uuid.uuid4()),
            menu_item_id=item_record.id,
            menu_item_name=item_record.name,
            action="transfer_out",
            quantity_change=-move.quantity,
            stock_location="storage",
            reason=transfer_reason,
            date=now,
        ))
        session.add(InventoryHistoryDB(
            id=str(uuid.uuid4()),
            menu_item_id=item_record.id,
            menu_item_name=item_record.name,
            action="transfer_in",
            quantity_change=move.quantity,
            stock_location="ready",
            reason=transfer_reason,
            date=now,
        ))
        session.commit()

        if move.price_action == "keep_current_price":
            return {"message": f"{move.quantity} {item_record.name} moved to shelf/fridge. The JoeRoom sale price remains ${current_sale_price:.2f}."}
        if current_stock > 0 and has_different_incoming_price:
            next_price = float(item_record.pending_sale_price or incoming_price)
            return {"message": f"{move.quantity} {item_record.name} moved to shelf/fridge. Policy 2 keeps all mixed stock at ${current_sale_price:.2f} until it is empty; ${next_price:.2f} will apply next."}
        return {"message": f"{move.quantity} {item_record.name} moved to shelf/fridge and ready for sale."}
    except HTTPException:
        session.rollback()
        raise
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


@api_router.post("/inventory/move-to-sale")
async def move_inventory_to_sale(move: InventoryMoveToSale):
    """Move physical stock from storage to the shelf/fridge where it can be ordered."""
    if move.physical_check is not None:
        return _move_inventory_to_sale_with_physical_check(move)

    menu_item = await db.menu_items.find_one({"id": move.menu_item_id}, {"_id": 0})
    if not menu_item:
        raise HTTPException(status_code=404, detail="Menu item not found")
    storage_stock = int(menu_item.get("storage_stock", 0))
    if storage_stock < move.quantity:
        raise HTTPException(
            status_code=400,
            detail=f"Only {storage_stock} {menu_item['name']} available in storage.",
        )

    all_storage_lines = [
        line for line in await db.restock_lines.find({"menu_item_id": move.menu_item_id}, {"_id": 0}).to_list(1000)
        if int(line.get("storage_quantity", 0)) > 0
    ]
    recorded_storage = sum(int(line.get("storage_quantity", 0)) for line in all_storage_lines)
    legacy_storage = max(0, storage_stock - recorded_storage)
    if move.use_legacy_stock and move.restock_line_id:
        raise HTTPException(status_code=400, detail="Choose either legacy stock or a dated storage batch, not both.")

    storage_lines = all_storage_lines
    if move.restock_line_id:
        storage_lines = [line for line in storage_lines if line["id"] == move.restock_line_id]
        if not storage_lines:
            raise HTTPException(status_code=400, detail="That storage record no longer has stock available.")
    elif move.use_legacy_stock or not all_storage_lines:
        if legacy_storage < move.quantity:
            raise HTTPException(
                status_code=400,
                detail=f"Only {legacy_storage} {menu_item['name']} are available as legacy stock.",
            )
        storage_lines = []
    else:
        raise HTTPException(status_code=400, detail="Choose the storage batch you are physically moving.")
    storage_lines.sort(key=lambda line: line.get("created_at", ""))

    # The Storage screen always sends a single restock-line id. Keep the
    # batch that sets the future price explicit so two different batches are
    # never silently mixed at an arbitrary price.
    selected_line = storage_lines[0] if storage_lines else None
    if move.restock_line_id and selected_line and int(selected_line["storage_quantity"]) < move.quantity:
        raise HTTPException(
            status_code=400,
            detail=f"Only {selected_line['storage_quantity']} {menu_item['name']} are available in the selected storage batch.",
        )
    incoming_price = float(selected_line["future_sale_price"]) if selected_line else None
    incoming_context: Optional[Dict[str, Any]] = None
    if selected_line and incoming_price is not None:
        run = await db.restock_runs.find_one({"id": selected_line["restock_run_id"]}, {"_id": 0})
        incoming_context = {
            "restock_line_id": selected_line["id"],
            "restock_date": (run or {}).get("restock_date"),
            "received_quantity": int(selected_line.get("total_units", 0)),
            "moved_quantity": move.quantity,
            "future_sale_price": incoming_price,
        }

    current_stock = int(menu_item["current_stock"])
    # The stored ``price`` remains the regular price so Policy 2 can compare
    # incoming batches consistently.  Staff-facing success messages and
    # storage previews should reflect the effective sale price, including an
    # active committee discount.
    current_price = float(menu_item["price"])
    current_sale_price = _sale_price(menu_item)
    queued_price = menu_item.get("pending_sale_price")
    use_batch_price = move.price_action == "use_batch_price"
    has_different_incoming_price = use_batch_price and incoming_price is not None and abs(incoming_price - current_price) > 0.0001
    has_conflicting_queued_price = (
        current_stock > 0
        and has_different_incoming_price
        and queued_price is not None
        and abs(float(queued_price) - incoming_price) > 0.0001
    )
    if has_conflicting_queued_price and move.price_conflict_choice is None:
        queued_context = menu_item.get("pending_sale_price_context") or {}
        if not isinstance(queued_context, dict):
            queued_context = {}
        raise HTTPException(
            status_code=409,
            detail={
                "code": "mixed_price_decision_required",
                "item_name": menu_item["name"],
                "current_price": current_price,
                "current_sale_price": current_sale_price,
                "queued": {
                    "restock_date": queued_context.get("restock_date"),
                    "received_quantity": queued_context.get("received_quantity"),
                    "moved_quantity": queued_context.get("moved_quantity"),
                    "future_sale_price": float(queued_price),
                },
                "incoming": incoming_context,
            },
        )

    if selected_line:
        await db.restock_lines.update_one(
            {"id": selected_line["id"]},
            {"$inc": {"storage_quantity": -move.quantity, "ready_quantity": move.quantity}},
        )
    updates: Dict[str, Any] = {}
    if move.price_action == "keep_current_price":
        # This is an explicit committee decision to keep the live JoeRoom
        # price after the fridge empties as well as while stock is mixed.
        updates.update({"pending_sale_price": None, "pending_sale_price_context": None})
    elif incoming_price is not None:
        if current_stock > 0 and has_different_incoming_price:
            # Policy 2: the fridge remains at its active price. The first
            # different batch queues a price; every later different batch must
            # explicitly keep or replace that queued price before being mixed.
            if queued_price is None or move.price_conflict_choice == "use_incoming":
                updates["pending_sale_price"] = incoming_price
                updates["pending_sale_price_context"] = incoming_context
        elif current_stock == 0:
            updates.update({
                "price": incoming_price,
                "price_group": f"${incoming_price:.2f}",
                "pending_sale_price": None,
                "pending_sale_price_context": None,
            })

    await db.menu_items.update_one(
        {"id": move.menu_item_id},
        {"$inc": {"storage_stock": -move.quantity, "current_stock": move.quantity}, **({"$set": updates} if updates else {})},
    )
    now = datetime.now(timezone.utc).isoformat()
    reason = move.reason or "Moved from storage to shelf/fridge for sale"
    await db.inventory_history.insert_one(InventoryHistory(
        menu_item_id=move.menu_item_id,
        menu_item_name=menu_item["name"],
        action="transfer_out",
        quantity_change=-move.quantity,
        stock_location="storage",
        reason=reason,
        date=now,
    ).model_dump())
    await db.inventory_history.insert_one(InventoryHistory(
        menu_item_id=move.menu_item_id,
        menu_item_name=menu_item["name"],
        action="transfer_in",
        quantity_change=move.quantity,
        stock_location="ready",
        reason=reason,
        date=now,
    ).model_dump())
    if move.price_action == "keep_current_price":
        return {"message": f"{move.quantity} {menu_item['name']} moved to shelf/fridge. The JoeRoom sale price remains ${current_sale_price:.2f}."}
    if current_stock > 0 and has_different_incoming_price:
        next_price = float(updates.get("pending_sale_price", queued_price or incoming_price))
        return {"message": f"{move.quantity} {menu_item['name']} moved to shelf/fridge. Policy 2 keeps all mixed stock at ${current_sale_price:.2f} until it is empty; ${next_price:.2f} will apply next."}
    return {"message": f"{move.quantity} {menu_item['name']} moved to shelf/fridge and ready for sale."}


@api_router.post("/inventory/restocks")
async def create_restock(restock: RestockCreate):
    """Receive a committee supermarket run into Storage without changing current sale prices."""
    now = datetime.now(timezone.utc).isoformat()
    run_id = f"RB-{datetime.now(timezone.utc):%Y%m%d}-{str(uuid.uuid4())[:4].upper()}"
    validated: List[Tuple[RestockLineCreate, Dict[str, Any]]] = []
    for line in restock.lines:
        item = await db.menu_items.find_one({"id": line.menu_item_id}, {"_id": 0})
        if not item or not item.get("active", True):
            raise HTTPException(status_code=422, detail="Each restock line must be matched to an active JoeRoom item.")
        validated.append((line, item))

    await db.restock_runs.insert_one(RestockRunDB(
        id=run_id, restock_date=restock.restock_date, supplier_summary=restock.supplier_summary,
        receipt_files=[receipt.model_dump() for receipt in restock.receipts], notes=restock.notes, created_at=now,
    ).model_dump())
    grouped_costs: Dict[str, Tuple[int, float]] = {}
    for line, item in validated:
        units = line.pack_count * line.units_per_pack
        unit_cost = round(line.total_cost / units, 4)
        await db.restock_lines.insert_one(RestockLineDB(
            id=str(uuid.uuid4()), restock_run_id=run_id, menu_item_id=item["id"], menu_item_name=item["name"],
            receipt_description=line.receipt_description, pack_count=line.pack_count, units_per_pack=line.units_per_pack,
            total_units=units, total_cost=round(line.total_cost, 2), unit_cost=unit_cost,
            future_sale_price=round(line.future_sale_price, 2), storage_quantity=units, created_at=now,
        ).model_dump())
        await db.menu_items.update_one({"id": item["id"]}, {"$inc": {"storage_stock": units}})
        old_units, old_cost = grouped_costs.get(item["id"], (0, 0.0))
        grouped_costs[item["id"]] = (old_units + units, old_cost + line.total_cost)
        await db.inventory_history.insert_one(InventoryHistory(
            menu_item_id=item["id"], menu_item_name=item["name"], action="restock", quantity_change=units,
            stock_location="storage", reason=f"Received in restock {run_id}", date=now,
        ).model_dump())
    for item_id, (units, cost) in grouped_costs.items():
        await db.menu_items.update_one({"id": item_id}, {"$set": {"cost_price": round(cost / units, 4)}})
    return {"id": run_id, "message": f"Restock {run_id} saved. All received stock is now in Storage."}


def _receipt_rows(blocks: Optional[List[Any]]) -> List[Dict[str, Any]]:
    """Restore left-to-right rows from the local OCR engine's positioned blocks."""
    positioned = []
    for block in blocks or []:
        try:
            box, value, confidence = block
            xs = [point[0] for point in box]
            ys = [point[1] for point in box]
            if not xs or not ys:
                continue
            positioned.append({"text": str(value).strip(), "confidence": float(confidence), "x": min(xs), "y": sum(ys) / len(ys), "height": max(ys) - min(ys)})
        except (TypeError, ValueError, IndexError):
            continue
    positioned.sort(key=lambda block: block["y"])
    rows: List[List[Dict[str, Any]]] = []
    for block in positioned:
        if not block["text"]:
            continue
        if rows and abs(block["y"] - sum(item["y"] for item in rows[-1]) / len(rows[-1])) <= max(14, block["height"] * 0.75):
            rows[-1].append(block)
        else:
            rows.append([block])
    return [{"text": " ".join(item["text"] for item in sorted(row, key=lambda item: item["x"])), "confidence": round(sum(item["confidence"] for item in row) / len(row), 2)} for row in rows]


_SUPPORTED_RECEIPT_MIME_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
}


def _decode_receipt_image(part: ReceiptPreviewPart) -> np.ndarray:
    """Accept only base64 image data URLs; receipt OCR is not a PDF reader."""
    file_name = part.file_name.strip().lower()
    if file_name.endswith(".pdf"):
        raise ValueError("PDF receipts are not supported for image OCR. Upload a receipt image.")

    header, separator, encoded = part.file_data.partition(",")
    if separator != "," or not header.lower().startswith("data:"):
        raise ValueError("Receipt data must be an image data URL.")
    metadata = header[5:].split(";")
    mime_type = metadata[0].strip().lower()
    if mime_type == "application/pdf" or mime_type == "application/x-pdf":
        raise ValueError("PDF receipts are not supported for image OCR. Upload a receipt image.")
    if mime_type not in _SUPPORTED_RECEIPT_MIME_TYPES:
        raise ValueError("Unsupported receipt MIME type. Upload a JPEG, PNG, or WebP image.")
    if "base64" not in {value.strip().lower() for value in metadata[1:]}:
        raise ValueError("Receipt image data must be base64 encoded.")
    try:
        image_bytes = base64.b64decode(encoded, validate=True)
    except (ValueError, TypeError):
        raise ValueError("Unsupported or invalid receipt image data.") from None
    if not image_bytes:
        raise ValueError("Unsupported or invalid receipt image data.")

    image = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Unsupported or invalid receipt image data.")
    return image


def _ocr_elapsed_seconds(elapsed: Any) -> float:
    if elapsed is None:
        return 0.0
    values = elapsed if isinstance(elapsed, (list, tuple, np.ndarray)) else [elapsed]
    total = 0.0
    for value in values:
        try:
            total += float(value)
        except (TypeError, ValueError):
            continue
    return total


def _enhance_receipt_for_retry(image: np.ndarray) -> np.ndarray:
    """Make one conservative retry image for faint thermal-paper text."""
    if image.ndim == 3:
        grayscale = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    else:
        grayscale = image
    enhanced = cv2.convertScaleAbs(grayscale, alpha=1.2, beta=-8)
    height, width = enhanced.shape[:2]
    return cv2.resize(
        enhanced,
        (max(1, width * 2), max(1, height * 2)),
        interpolation=cv2.INTER_CUBIC,
    )


def _read_receipt_with_retry(image: np.ndarray) -> Tuple[List[Dict[str, Any]], float]:
    """Run RapidOCR once, then retry once only when it found no text."""
    first_result = LOCAL_RECEIPT_OCR(image)
    if isinstance(first_result, (tuple, list)) and len(first_result) >= 2:
        result, elapsed = first_result[0], first_result[1]
    else:
        result, elapsed = first_result, None
    rows = _receipt_rows(result)
    elapsed_seconds = _ocr_elapsed_seconds(elapsed)
    if rows:
        return rows, elapsed_seconds

    retry_result = LOCAL_RECEIPT_OCR(_enhance_receipt_for_retry(image))
    if isinstance(retry_result, (tuple, list)) and len(retry_result) >= 2:
        retry_blocks, retry_elapsed = retry_result[0], retry_result[1]
    else:
        retry_blocks, retry_elapsed = retry_result, None
    return _receipt_rows(retry_blocks), elapsed_seconds + _ocr_elapsed_seconds(retry_elapsed)


@api_router.post("/inventory/receipt-preview")
async def preview_receipts_locally(request: ReceiptPreviewRequest):
    """Free on-device receipt OCR. Images never leave the local JoeRoom backend."""
    global LOCAL_RECEIPT_OCR
    receipts: List[Optional[Dict[str, Any]]] = []
    prepared: List[Tuple[int, ReceiptPreviewPart, np.ndarray]] = []
    for part in request.parts:
        try:
            image = _decode_receipt_image(part)
        except ValueError as error:
            receipts.append({"file_name": part.file_name, "rows": [], "error": str(error)})
        else:
            index = len(receipts)
            receipts.append(None)
            prepared.append((index, part, image))

    if not prepared:
        return {"receipts": receipts}

    if LOCAL_RECEIPT_OCR is None:
        try:
            LOCAL_RECEIPT_OCR = RapidOCR()
        except Exception as error:
            # A packaged build can start normally even if an OCR model or
            # native runtime file is missing. Keep the restock workflow usable
            # and leave a diagnostic in the local backend log without logging
            # receipt contents or paths.
            logger.exception("Could not initialise the local receipt OCR engine: %s", error)
            raise HTTPException(
                status_code=503,
                detail="The local receipt reader is unavailable. Enter the receipt manually.",
            ) from error
    for index, part, image in prepared:
        try:
            rows, elapsed_seconds = _read_receipt_with_retry(image)
            receipt = {"file_name": part.file_name, "rows": rows, "elapsed_seconds": round(elapsed_seconds, 1)}
            if not rows:
                receipt["warning"] = "No text detected"
            receipts[index] = receipt
        except Exception as error:
            logger.exception("Could not read one receipt with the local OCR engine: %s", error)
            receipts[index] = {"file_name": part.file_name, "rows": [], "error": "Could not read this receipt."}
    return {"receipts": receipts}


@api_router.get("/inventory/restocks")
async def get_restock_runs():
    runs = await db.restock_runs.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    lines = await db.restock_lines.find({}, {"_id": 0}).to_list(2000)
    return [{**run, "line_count": sum(1 for line in lines if line["restock_run_id"] == run["id"]), "total_cost": round(sum(line["total_cost"] for line in lines if line["restock_run_id"] == run["id"]), 2)} for run in runs]


@api_router.get("/inventory/restocks/{restock_id}")
async def get_restock_run(restock_id: str):
    run = await db.restock_runs.find_one({"id": restock_id}, {"_id": 0})
    if not run:
        raise HTTPException(status_code=404, detail="Restock record not found")
    lines = await db.restock_lines.find({"restock_run_id": restock_id}, {"_id": 0}).to_list(1000)
    corrections = await db.restock_corrections.find({"restock_run_id": restock_id}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return {**run, "lines": [{**line, "corrections": [correction for correction in corrections if correction["restock_line_id"] == line["id"]]} for line in lines]}


@api_router.post("/inventory/restock-lines/{restock_line_id}/corrections")
async def correct_restock_line(restock_line_id: str, correction: RestockLineCorrection):
    """Append a correction without rewriting original purchases or stock history."""
    line = await db.restock_lines.find_one({"id": restock_line_id}, {"_id": 0})
    if not line:
        raise HTTPException(status_code=404, detail="Restock line not found")
    item = await db.menu_items.find_one({"id": line["menu_item_id"]}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="The linked JoeRoom item no longer exists")

    if correction.remove_entire_line:
        storage_to_remove = int(line.get("storage_quantity", 0))
        ready_to_remove = int(line.get("ready_quantity", 0)) if correction.remove_ready_stock else 0
        if ready_to_remove > int(item.get("current_stock", 0)):
            raise HTTPException(status_code=400, detail="Some of this item has already been sold or adjusted, so JoeRoom cannot safely remove it from the fridge stock. Remove the remaining Storage stock only, then use an Inventory adjustment if needed.")
        old_values = {key: line[key] for key in ("receipt_description", "pack_count", "units_per_pack", "total_units", "total_cost", "unit_cost", "future_sale_price", "storage_quantity", "ready_quantity")}
        await db.restock_lines.update_one({"id": restock_line_id}, {"$set": {"storage_quantity": 0, "ready_quantity": int(line.get("ready_quantity", 0)) - ready_to_remove}})
        stock_changes: Dict[str, int] = {"storage_stock": -storage_to_remove}
        if ready_to_remove:
            stock_changes["current_stock"] = -ready_to_remove
        await db.menu_items.update_one({"id": item["id"]}, {"$inc": stock_changes})
        now = datetime.now(timezone.utc).isoformat()
        new_values = {**old_values, "storage_quantity": 0, "ready_quantity": int(line.get("ready_quantity", 0)) - ready_to_remove, "removed_from_storage": storage_to_remove, "removed_from_ready_stock": ready_to_remove}
        await db.restock_corrections.insert_one(RestockCorrectionDB(
            id=str(uuid.uuid4()), restock_line_id=restock_line_id, restock_run_id=line["restock_run_id"], menu_item_id=item["id"],
            old_values=old_values, new_values=new_values, correction_type="remove", reason=correction.reason.strip(), created_at=now,
        ).model_dump())
        if storage_to_remove:
            await db.inventory_history.insert_one(InventoryHistory(menu_item_id=item["id"], menu_item_name=item["name"], action="restock_correction_remove", quantity_change=-storage_to_remove, stock_location="storage", reason=f"Restock correction removal: {correction.reason.strip()}", date=now).model_dump())
        if ready_to_remove:
            await db.inventory_history.insert_one(InventoryHistory(menu_item_id=item["id"], menu_item_name=item["name"], action="restock_correction_remove", quantity_change=-ready_to_remove, stock_location="ready", reason=f"Restock correction removal: {correction.reason.strip()}", date=now).model_dump())
        return {"message": "Incorrect restock item removed from the selected stock locations. Past purchases were not changed.", "correction": new_values}

    new_total_units = correction.pack_count * correction.units_per_pack
    already_moved = int(line.get("ready_quantity", 0))
    if new_total_units < already_moved:
        raise HTTPException(status_code=400, detail=f"This line already has {already_moved} unit(s) moved to the fridge, so its corrected quantity cannot be lower.")

    old_values = {key: line[key] for key in ("receipt_description", "pack_count", "units_per_pack", "total_units", "total_cost", "unit_cost", "future_sale_price", "storage_quantity")}
    quantity_change = new_total_units - int(line["total_units"])
    new_storage_quantity = int(line["storage_quantity"]) + quantity_change
    new_unit_cost = round(correction.total_cost / new_total_units, 4)
    new_values = {
        "receipt_description": correction.receipt_description,
        "pack_count": correction.pack_count,
        "units_per_pack": correction.units_per_pack,
        "total_units": new_total_units,
        "total_cost": round(correction.total_cost, 2),
        "unit_cost": new_unit_cost,
        "future_sale_price": round(correction.future_sale_price, 2),
        "storage_quantity": new_storage_quantity,
    }
    await db.restock_lines.update_one({"id": restock_line_id}, {"$set": new_values})
    if quantity_change:
        await db.menu_items.update_one({"id": item["id"]}, {"$inc": {"storage_stock": quantity_change}})

    current_lines = await db.restock_lines.find({"menu_item_id": item["id"]}, {"_id": 0}).to_list(1000)
    weighted_units = 0
    weighted_cost = 0.0
    for current_line in current_lines:
        storage_quantity = new_storage_quantity if current_line["id"] == restock_line_id else int(current_line.get("storage_quantity", 0))
        unit_cost = new_unit_cost if current_line["id"] == restock_line_id else float(current_line["unit_cost"])
        weighted_units += storage_quantity
        weighted_cost += storage_quantity * unit_cost
    if weighted_units:
        await db.menu_items.update_one({"id": item["id"]}, {"$set": {"cost_price": round(weighted_cost / weighted_units, 4)}})

    now = datetime.now(timezone.utc).isoformat()
    await db.restock_corrections.insert_one(RestockCorrectionDB(
        id=str(uuid.uuid4()), restock_line_id=restock_line_id, restock_run_id=line["restock_run_id"], menu_item_id=item["id"],
        old_values=old_values, new_values=new_values, correction_type="edit", reason=correction.reason.strip(), created_at=now,
    ).model_dump())
    if quantity_change:
        await db.inventory_history.insert_one(InventoryHistory(
            menu_item_id=item["id"], menu_item_name=item["name"], action="restock_correction", quantity_change=quantity_change,
            stock_location="storage", reason=f"Restock correction: {correction.reason.strip()}", date=now,
        ).model_dump())
    return {"message": "Restock correction saved. Original record and past purchases were not changed.", "correction": new_values}


@api_router.get("/inventory/storage")
async def get_storage():
    lines = [line for line in await db.restock_lines.find({}, {"_id": 0}).to_list(2000) if int(line.get("storage_quantity", 0)) > 0]
    menu_items = await db.menu_items.find({}, {"_id": 0}).to_list(2000)
    restock_runs = await db.restock_runs.find({}, {"_id": 0}).to_list(2000)
    item_details = {item["id"]: item for item in menu_items}
    restock_dates = {run["id"]: run.get("restock_date") for run in restock_runs}
    def storage_restock_date(restock_run_id: str) -> Optional[str]:
        recorded_date = restock_dates.get(restock_run_id)
        if recorded_date:
            return recorded_date
        # Older prototype records may not have persisted the explicit date,
        # but their RB-YYYYMMDD identifier still provides an unambiguous date.
        match = re.match(r"^RB-(\d{4})(\d{2})(\d{2})-", restock_run_id or "")
        return f"{match.group(1)}-{match.group(2)}-{match.group(3)}" if match else None
    return sorted([
        {
            **line,
            "category": item_details.get(line["menu_item_id"], {}).get("category", "Uncategorised"),
            "price_group": item_details.get(line["menu_item_id"], {}).get("price_group", ""),
            "current_sale_price": _sale_price(item_details.get(line["menu_item_id"], {})) if item_details.get(line["menu_item_id"]) else None,
            "regular_price": item_details.get(line["menu_item_id"], {}).get("price"),
            "pending_sale_price": item_details.get(line["menu_item_id"], {}).get("pending_sale_price"),
            "restock_date": storage_restock_date(line["restock_run_id"]),
        }
        for line in lines
    ], key=lambda line: (line["menu_item_name"].lower(), line.get("created_at", "")))

@api_router.get("/inventory/history", response_model=List[InventoryHistory])
async def get_inventory_history(menu_item_id: Optional[str] = None):
    query = {}
    if menu_item_id:
        query["menu_item_id"] = menu_item_id
    
    history = await db.inventory_history.find(query, {"_id": 0}).sort("date", -1).to_list(1000)
    return history

@api_router.get("/inventory/low-stock", response_model=List[MenuItem])
async def get_low_stock_items():
    all_items = await db.menu_items.find({"active": True}, {"_id": 0}).to_list(1000)
    low_stock = [item for item in all_items if _needs_reorder(item)]
    return low_stock

@api_router.get("/inventory/shopping-list")
async def get_shopping_list():
    all_items = await db.menu_items.find({"active": True}, {"_id": 0}).to_list(1000)
    shopping_list = []
    for item in all_items:
        if _needs_reorder(item):
            suggested_quantity = item["reorder_level"] - item["current_stock"]
            shopping_list.append({
                "name": item["name"],
                "current_stock": item["current_stock"],
                "reorder_level": item["reorder_level"],
                "reorder_trigger_level": _reorder_trigger(item),
                "suggested_quantity": suggested_quantity
            })
    return shopping_list

@api_router.get("/inventory/shopping-list/export")
async def export_shopping_list():
    """Export low stock shopping list as Excel."""
    all_items = await db.menu_items.find({"active": True}, {"_id": 0}).sort("category", 1).to_list(1000)
    low_stock = [item for item in all_items if _needs_reorder(item)]
    if not low_stock:
        raise HTTPException(status_code=404, detail="No low stock items to export")

    wb = Workbook()
    ws = wb.active
    ws.title = "Shopping List"

    # Title row
    ws.append([f"Joe Room Shopping List - {datetime.now(timezone.utc).strftime('%d %b %Y')}"])
    ws["A1"].font = Font(bold=True, size=14)
    ws.merge_cells("A1:F1")
    ws.append([])

    # Header row
    headers = ["Item Name", "Category", "Ready to Sell", "Low-Stock Trigger", "Restock Target", "Suggested Qty to Buy"]
    ws.append(headers)
    for cell in ws[3]:
        cell.font = Font(bold=True)
        cell.alignment = Alignment(horizontal="center")

    # Data rows
    for item in low_stock:
        suggested = item["reorder_level"] - item["current_stock"]
        ws.append([
            item["name"],
            item["category"],
            item["current_stock"],
            _reorder_trigger(item),
            item["reorder_level"],
            suggested
        ])

    # Auto-size columns
    for col_idx, col_letter in enumerate(["A", "B", "C", "D", "E", "F"], start=1):
        max_length = 0
        for row in ws.iter_rows(min_col=col_idx, max_col=col_idx, values_only=True):
            for value in row:
                if value is not None:
                    max_length = max(max_length, len(str(value)))
        ws.column_dimensions[col_letter].width = min(max_length + 4, 50)

    excel_file = io.BytesIO()
    wb.save(excel_file)
    excel_file.seek(0)

    return StreamingResponse(
        excel_file,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=Shopping List.xlsx"}
    )

# =====================
# REPORTS
# =====================

def _report_period_query(start_date: Optional[str], end_date: Optional[str]) -> Dict[str, Any]:
    bounds: Dict[str, str] = {}
    if start_date:
        bounds["$gte"] = start_date
    if end_date:
        bounds["$lte"] = f"{end_date}T23:59:59.999999+00:00" if len(end_date) == 10 else end_date
    return {"order_date": bounds} if bounds else {}


def _matches_sales_date(value: str, start_date: Optional[str], end_date: Optional[str]) -> bool:
    return (not start_date or value >= start_date) and (not end_date or value <= end_date)


async def _sales_analysis(start_date: Optional[str] = None, end_date: Optional[str] = None) -> Dict[str, Any]:
    """Build a staff-safe sales overview. Individual employee names never enter this payload."""
    orders = await db.orders.find(_report_period_query(start_date, end_date), {"_id": 0}).to_list(10000)
    historical_orders = await db.orders.find({}, {"_id": 0}).to_list(10000)
    menu_items = await db.menu_items.find({}, {"_id": 0}).to_list(1000)
    if end_date:
        parsed_end = _parse_timestamp(end_date)
        if len(end_date) == 10:
            parsed_end = datetime.fromisoformat(end_date).replace(tzinfo=timezone.utc) + timedelta(days=1) - timedelta(microseconds=1)
        as_of = parsed_end or datetime.now(timezone.utc)
    else:
        as_of = datetime.now(timezone.utc)
    threshold = as_of - timedelta(days=28)
    item_stats = {
        item["id"]: {
            "item_id": item["id"], "item_name": item["name"], "category": item["category"],
            "total_quantity": 0, "total_revenue": 0.0, "order_count": 0, "last_sold_at": None,
            "lifetime_last_sold_at": None, "lifetime_sale_count": 0, "created_at": item.get("created_at"),
            "active": bool(item.get("active", True)),
            "regular_price": float(item["price"]), "discount_active": bool(item.get("discount_active")),
            "discount_price": item.get("discount_price"), "cost_price": item.get("cost_price"),
            "estimated_profit": None, "discounted_quantity": 0, "discounted_revenue": 0.0,
            "discount_regular_value": 0.0,
        }
        for item in menu_items
    }

    def row_for_sold(sold: Dict[str, Any]) -> Dict[str, Any]:
        item_id = sold.get("menu_item_id")
        if item_id not in item_stats:
            item_stats[item_id] = {
                "item_id": item_id, "item_name": sold.get("menu_item_name", "Archived item"), "category": "Archived/unknown",
                "total_quantity": 0, "total_revenue": 0.0, "order_count": 0, "last_sold_at": None,
                "lifetime_last_sold_at": None, "lifetime_sale_count": 0, "created_at": None,
                "active": False,
                "regular_price": None, "discount_active": False, "discount_price": None, "cost_price": None,
                "estimated_profit": None, "discounted_quantity": 0, "discounted_revenue": 0.0,
                "discount_regular_value": 0.0,
            }
        return item_stats[item_id]

    # Lifetime status is calculated as at the report end date, not only from
    # purchases inside the selected period. This keeps historical reports and
    # newly introduced menu items from being mislabelled.
    for order in historical_orders:
        order_time = _parse_timestamp(order.get("order_date"))
        if not order_time or order_time > as_of:
            continue
        for sold in order.get("items", []):
            row = row_for_sold(sold)
            row["lifetime_sale_count"] += int(sold.get("quantity", 0))
            if row["lifetime_last_sold_at"] is None or order.get("order_date", "") > row["lifetime_last_sold_at"]:
                row["lifetime_last_sold_at"] = order.get("order_date")

    category_stats: Dict[str, Dict[str, Any]] = {}
    daily_revenue: Dict[str, float] = {}
    purchaser_ids = set()
    discount_summary = {"units": 0, "actual_revenue": 0.0, "regular_value": 0.0}
    for order in orders:
        purchaser_id = order.get("employee_id")
        if purchaser_id:
            purchaser_ids.add(purchaser_id)
        order_revenue = 0.0
        for sold in order.get("items", []):
            row = row_for_sold(sold)
            quantity = int(sold.get("quantity", 0))
            revenue = float(sold.get("price_at_time", 0)) * quantity
            order_revenue += revenue
            row["total_quantity"] += quantity
            row["total_revenue"] += revenue
            row["order_count"] += 1
            if row["last_sold_at"] is None or order["order_date"] > row["last_sold_at"]:
                row["last_sold_at"] = order["order_date"]
            category = row["category"]
            category_row = category_stats.setdefault(category, {"category": category, "total_quantity": 0, "total_revenue": 0.0})
            category_row["total_quantity"] += quantity
            category_row["total_revenue"] += revenue
            if sold.get("discounted"):
                regular_price = float(sold.get("regular_price_at_time", sold.get("price_at_time", 0)))
                regular_value = regular_price * quantity
                row["discounted_quantity"] += quantity
                row["discounted_revenue"] += revenue
                row["discount_regular_value"] += regular_value
                discount_summary["units"] += quantity
                discount_summary["actual_revenue"] += revenue
                discount_summary["regular_value"] += regular_value
        order_day = str(order.get("order_date", ""))[:10]
        if order_day:
            daily_revenue[order_day] = daily_revenue.get(order_day, 0.0) + order_revenue

    for row in item_stats.values():
        cost = row.get("cost_price")
        if cost is not None and row["total_quantity"]:
            row["estimated_profit"] = round(row["total_revenue"] - float(cost) * row["total_quantity"], 2)
        created_at = _parse_timestamp(row.get("created_at"))
        lifetime_last_sold = _parse_timestamp(row.get("lifetime_last_sold_at"))
        row["new_item"] = bool(created_at and created_at > threshold)
        row["never_sold"] = row["lifetime_sale_count"] == 0
        row["slow_sale_flag"] = not row["new_item"] and (row["never_sold"] or bool(lifetime_last_sold and lifetime_last_sold <= threshold))
        row["zero_sales_in_period"] = row["total_quantity"] == 0
        row["total_revenue"] = round(row["total_revenue"], 2)
        row["discounted_revenue"] = round(row["discounted_revenue"], 2)
        row["discount_regular_value"] = round(row["discount_regular_value"], 2)
        if row["new_item"] and row["never_sold"]:
            row["attention_status"] = "New item"
        elif row["never_sold"]:
            row["attention_status"] = "Never sold"
        elif row["slow_sale_flag"]:
            row["attention_status"] = "No sale 28d+"
        elif row["zero_sales_in_period"]:
            row["attention_status"] = "No sale this period"
        else:
            row["attention_status"] = "Selling"

    items = sorted(item_stats.values(), key=lambda row: (-row["total_quantity"], row["item_name"].lower()))
    revenue = round(sum(row["total_revenue"] for row in item_stats.values()), 2)
    profit_rows = [row for row in item_stats.values() if row["estimated_profit"] is not None]
    known_profit = round(sum(row["estimated_profit"] for row in profit_rows), 2)
    profit_covered_revenue = round(sum(row["total_revenue"] for row in profit_rows), 2)
    return {
        "period": {"start_date": start_date, "end_date": end_date},
        "overview": {
            "order_count": len(orders), "sales_revenue": revenue, "estimated_profit": known_profit,
            "profit_covered_revenue": profit_covered_revenue, "purchaser_count": len(purchaser_ids),
            "average_order_value": round(revenue / len(orders), 2) if orders else 0.0,
        },
        "items": items,
        "categories": sorted(category_stats.values(), key=lambda row: -row["total_revenue"]),
        # Archived products remain in historical totals but are never shown as
        # current 28-day/no-sale actions because they are not for sale.
        "slow_sale_items": [row for row in items if row["active"] and row["slow_sale_flag"]],
        "zero_sale_items": [row for row in items if row["zero_sales_in_period"]],
        "trend": [{"date": day, "revenue": round(value, 2)} for day, value in sorted(daily_revenue.items())],
        "discounts": {
            **{key: round(value, 2) if isinstance(value, float) else value for key, value in discount_summary.items()},
            "savings": round(discount_summary["regular_value"] - discount_summary["actual_revenue"], 2),
            "active_item_count": sum(1 for row in items if row["discount_active"]),
        },
    }


def _pdf_text(value: Any) -> str:
    return str(value).encode("latin-1", "replace").decode("latin-1").replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _pdf_rgb(hex_value: str) -> str:
    value = hex_value.lstrip("#")
    return " ".join(f"{int(value[index:index + 2], 16) / 255:.3f}" for index in (0, 2, 4))


def _pdf_draw_text(commands: List[str], value: Any, x: float, y: float, size: float = 10, color: str = "#172033", bold: bool = False) -> None:
    commands.append(f"{_pdf_rgb(color)} rg BT /F{'2' if bold else '1'} {size:.1f} Tf {x:.1f} {y:.1f} Td ({_pdf_text(value)}) Tj ET")


def _pdf_draw_right(commands: List[str], value: Any, x: float, y: float, size: float = 10, color: str = "#172033", bold: bool = False) -> None:
    # Helvetica is proportional, but this conservative estimate keeps compact
    # dashboard labels inside their cards without needing a font dependency.
    estimated_width = len(str(value)) * size * (0.56 if bold else 0.50)
    _pdf_draw_text(commands, value, x - estimated_width, y, size, color, bold)


def _pdf_rect(commands: List[str], x: float, y: float, width: float, height: float, color: str) -> None:
    commands.append(f"{_pdf_rgb(color)} rg {x:.1f} {y:.1f} {width:.1f} {height:.1f} re f")


def _pdf_line(commands: List[str], x1: float, y1: float, x2: float, y2: float, color: str, width: float = 1) -> None:
    commands.append(f"{_pdf_rgb(color)} RG {width:.1f} w {x1:.1f} {y1:.1f} m {x2:.1f} {y2:.1f} l S")


def _pdf_wrapped(commands: List[str], value: str, x: float, y: float, width: float, size: float = 9, leading: float = 12, color: str = "#60708A", max_lines: int = 3) -> None:
    words = value.split()
    lines, current = [], ""
    max_characters = max(12, int(width / (size * 0.52)))
    for word in words:
        candidate = f"{current} {word}".strip()
        if len(candidate) <= max_characters:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    for index, line in enumerate(lines[:max_lines]):
        _pdf_draw_text(commands, line, x, y - index * leading, size, color)


def _pdf_build_document(pages: List[str], width: int = 842, height: int = 595) -> bytes:
    page_object_numbers = [5 + index * 2 for index in range(len(pages))]
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{' '.join(f'{number} 0 R' for number in page_object_numbers)}] /Count {len(pages)} >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    ]
    for page_number, stream in zip(page_object_numbers, pages):
        content_number = page_number + 1
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width} {height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_number} 0 R >>")
        encoded = stream.encode("latin-1", "replace")
        objects.append(f"<< /Length {len(encoded)} >>\nstream\n{stream}\nendstream")
    output = "%PDF-1.4\n"
    offsets = [0]
    for index, body in enumerate(objects, 1):
        offsets.append(len(output.encode("latin-1", "replace")))
        output += f"{index} 0 obj\n{body}\nendobj\n"
    xref = len(output.encode("latin-1", "replace"))
    output += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n" + "".join(f"{offset:010d} 00000 n \n" for offset in offsets[1:])
    output += f"trailer << /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF"
    return output.encode("latin-1", "replace")


def _pdf_status_color(status: str) -> str:
    return {
        "Selling": "#DDF4E8", "New item": "#E5ECFF", "Never sold": "#FFE2E2",
        "No sale 28d+": "#FFF0D9", "No sale this period": "#F1E9FF",
    }.get(status, "#E9EEF6")


def _pdf_short(value: str, maximum: int) -> str:
    return value if len(value) <= maximum else f"{value[:maximum - 3]}..."


def _sales_report_pdf(report: Dict[str, Any]) -> bytes:
    """Create the committee's landscape sales dashboard and complete item appendix."""
    overview = report["overview"]
    period = report["period"]
    start_label = period.get("start_date") or "All time"
    end_label = period.get("end_date") or "today"
    items = report["items"]
    categories = report["categories"][:5]
    trend = report.get("trend", [])
    if len(trend) > 12:
        step = (len(trend) + 11) // 12
        trend = [{"date": group[-1]["date"], "revenue": round(sum(point["revenue"] for point in group), 2)} for group in (trend[index:index + step] for index in range(0, len(trend), step))]
    detail_chunks = [items[index:index + 16] for index in range(0, len(items), 16)] or [[]]
    page_count = 1 + len(detail_chunks)
    pages: List[str] = []

    commands: List[str] = []
    _pdf_rect(commands, 0, 0, 842, 595, "#071B33")
    _pdf_draw_text(commands, "JOEROOM / ANALYTICS", 34, 555, 8, "#52D6C9", True)
    _pdf_draw_text(commands, "Sales command centre", 34, 520, 25, "#F6F9FF", True)
    _pdf_draw_text(commands, f"{start_label} to {end_label}", 34, 500, 8.5, "#AABBD0")
    _pdf_rect(commands, 699, 529, 109, 27, "#102B4A")
    _pdf_draw_text(commands, "COMMITTEE PDF", 715, 540, 7, "#F6F9FF", True)
    kpis = [
        ("REVENUE", f"${overview['sales_revenue']:,.2f}"), ("ORDERS", f"{overview['order_count']:,}"),
        ("ITEMS SOLD", f"{sum(row['total_quantity'] for row in items):,}"), ("PURCHASERS", f"{overview['purchaser_count']:,}"),
        ("AVG ORDER", f"${overview['average_order_value']:,.2f}"), ("TO REVIEW", str(len(report["slow_sale_items"]))),
    ]
    for index, (label, value) in enumerate(kpis):
        x = 34 + index * 130
        _pdf_rect(commands, x, 430, 120, 54, "#102B4A")
        _pdf_draw_text(commands, label, x + 10, 461, 5.8, "#AABBD0", True)
        _pdf_draw_text(commands, value, x + 10, 440, 14, "#F6F9FF", True)
    _pdf_rect(commands, 34, 165, 375, 244, "#102B4A")
    _pdf_draw_text(commands, "SALES TREND", 52, 384, 7, "#52D6C9", True)
    _pdf_draw_text(commands, "Revenue across the selected period", 52, 360, 15, "#F6F9FF", True)
    chart_x, chart_y, chart_w, chart_h = 62, 225, 327, 95
    for level in range(4):
        _pdf_line(commands, chart_x, chart_y + level * chart_h / 3, chart_x + chart_w, chart_y + level * chart_h / 3, "#294560", 0.5)
    if trend:
        maximum = max(point["revenue"] for point in trend) * 1.12 or 1
        points = [(chart_x + index * chart_w / max(1, len(trend) - 1), chart_y + point["revenue"] / maximum * chart_h) for index, point in enumerate(trend)]
        for index in range(1, len(points)):
            _pdf_line(commands, points[index - 1][0], points[index - 1][1], points[index][0], points[index][1], "#3D7BFF", 2.5)
        for index, point in enumerate(points):
            _pdf_rect(commands, point[0] - 3, point[1] - 3, 6, 6, "#3D7BFF")
            if index in {0, len(points) - 1} or len(points) <= 6:
                _pdf_draw_text(commands, trend[index]["date"][-5:], point[0] - 10, chart_y - 17, 6.5, "#AABBD0", True)
    else:
        _pdf_draw_text(commands, "No sales in this period", 150, 270, 11, "#AABBD0", True)
    _pdf_rect(commands, 421, 165, 184, 244, "#102B4A")
    _pdf_draw_text(commands, "CATEGORY MIX", 439, 384, 7, "#52D6C9", True)
    category_max = max([row["total_revenue"] for row in categories] or [1])
    for index, row in enumerate(categories):
        y = 348 - index * 38
        _pdf_draw_text(commands, _pdf_short(row["category"], 18), 439, y, 8, "#F6F9FF", True)
        _pdf_draw_right(commands, f"${row['total_revenue']:,.0f}", 585, y, 7.5, "#F6F9FF")
        _pdf_rect(commands, 439, y - 13, 146, 5, "#294560")
        _pdf_rect(commands, 439, y - 13, 146 * row["total_revenue"] / category_max, 5, ["#3D7BFF", "#52D6C9", "#8B67D8", "#E7A53E", "#9BA8BC"][index])
    _pdf_rect(commands, 617, 165, 191, 244, "#102B4A")
    _pdf_draw_text(commands, "TOP PRODUCTS", 635, 384, 7, "#52D6C9", True)
    top_items = items[:5]
    top_max = max([row["total_revenue"] for row in top_items] or [1])
    for index, row in enumerate(top_items):
        y = 348 - index * 37
        _pdf_draw_text(commands, _pdf_short(row["item_name"], 20), 635, y, 8, "#F6F9FF", True)
        _pdf_draw_right(commands, f"${row['total_revenue']:,.0f}", 789, y, 7.5, "#F6F9FF")
        _pdf_rect(commands, 635, y - 13, 154, 6, "#294560")
        _pdf_rect(commands, 635, y - 13, 154 * row["total_revenue"] / top_max, 6, "#3D7BFF")
    _pdf_rect(commands, 34, 44, 774, 100, "#0B3B3C")
    _pdf_draw_text(commands, "COMMITTEE READING", 52, 119, 7, "#52D6C9", True)
    _pdf_draw_text(commands, f"{len(report['slow_sale_items'])} items need review; {report['discounts']['active_item_count']} discounts are active.", 52, 92, 16, "#F6F9FF", True)
    discount_text = (
        f"Discounted sales were ${report['discounts']['actual_revenue']:,.2f}, saving customers ${report['discounts']['savings']:,.2f}."
        if report["discounts"]["units"] else "No discounted sales were recorded in this period."
    )
    _pdf_wrapped(commands, f"{discount_text} Charts show the strongest performers. The following pages list every menu item and remain free of individual employee names, cards, or purchase records.", 52, 70, 680, 8.5, 12, "#C5E4E2")
    _pdf_draw_text(commands, "Committee summary - no individual employee purchase details", 34, 20, 7, "#AABBD0")
    _pdf_draw_right(commands, f"Page 1 of {page_count}", 808, 20, 7, "#AABBD0", True)
    pages.append("\n".join(commands))

    for detail_index, chunk in enumerate(detail_chunks, 2):
        commands = []
        _pdf_rect(commands, 0, 0, 842, 595, "#F3F6FA")
        _pdf_draw_text(commands, "FULL ITEM REGISTER", 34, 555, 8, "#2457E6", True)
        _pdf_draw_text(commands, "Every menu item, without individual employee logs", 34, 525, 21, "#13253E", True)
        _pdf_draw_text(commands, "Additional pages are added automatically for larger catalogues.", 34, 505, 8, "#6C7B90")
        _pdf_rect(commands, 34, 67, 774, 410, "#FFFFFF")
        columns = [("ITEM", 52), ("CATEGORY", 286), ("UNITS", 472), ("REVENUE", 545), ("LAST SALE", 650), ("STATUS", 730)]
        for label, x in columns:
            _pdf_draw_text(commands, label, x, 448, 6, "#77869B", True)
        _pdf_line(commands, 52, 438, 790, 438, "#DFE6EF", 1)
        for row_index, row in enumerate(chunk):
            y = 410 - row_index * 23
            if row_index % 2:
                _pdf_rect(commands, 46, y - 9, 750, 20, "#F7F9FC")
            _pdf_draw_text(commands, _pdf_short(row["item_name"], 36), 52, y, 8, "#16253A", True)
            _pdf_draw_text(commands, _pdf_short(row["category"], 24), 286, y, 7, "#6C7B90")
            _pdf_draw_right(commands, str(row["total_quantity"]), 510, y, 7.5, "#16253A")
            _pdf_draw_right(commands, f"${row['total_revenue']:,.2f}", 608, y, 7.5, "#16253A")
            last_sale = row.get("lifetime_last_sold_at")
            _pdf_draw_right(commands, last_sale[:10] if last_sale else "Never", 700, y, 7.2, "#16253A")
            status = row["attention_status"]
            _pdf_rect(commands, 718, y - 5, 70, 14, _pdf_status_color(status))
            _pdf_draw_text(commands, _pdf_short(status.upper(), 12), 723, y - 0.5, 5.4, "#36485C", True)
        _pdf_draw_text(commands, "Committee summary - no individual employee purchase details", 34, 20, 7, "#78879A")
        _pdf_draw_right(commands, f"Page {detail_index} of {page_count}", 808, 20, 7, "#78879A", True)
        pages.append("\n".join(commands))
    return _pdf_build_document(pages)


async def _send_sales_summary_email(start_date: Optional[str], end_date: Optional[str], label: str) -> Dict[str, Any]:
    report = await _sales_analysis(start_date, end_date)
    overview = report["overview"]
    return await _send_committee_email(
        f"JoeRoom sales analysis: {label}",
        f"Sales revenue: ${overview['sales_revenue']:.2f}\nOrders: {overview['order_count']}\n"
        f"Slow/no-sale items to review: {len(report['slow_sale_items'])}\n\n"
        "The attached report is a summary only and does not include individual employee purchases.",
        ("JoeRoom Sales Analysis.pdf", _sales_report_pdf(report), "application/pdf"),
    )


async def _send_billing_cycle_email(
    cycle_name: str,
    start_date: str,
    end_date: str,
    transfer_filename: str,
    transfer_snapshot: bytes,
    order_count: int,
    total_amount: Decimal,
    beer_shout_settlement_snapshot: List[Dict[str, Any]],
    pie_day_billing_snapshot: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Best-effort delivery of the frozen workbook and aggregate sales PDF.

    The billing transaction is committed before this helper runs.  Report
    generation and mail delivery therefore remain outside the financial
    boundary: a broken report renderer or unavailable mail connection must
    leave the frozen cycle and local workbook usable.
    """
    settlement_total = sum(
        (_to_money(row["settlement_amount"]) for row in beer_shout_settlement_snapshot),
        Decimal("0.00"),
    )
    pie_day_total = sum(
        (_money(row.get("amount", 0)) for row in (pie_day_billing_snapshot or [])),
        Decimal("0.00"),
    )
    pdf_filename = f"JoeRoom Sales Analysis - {start_date} to {end_date}.pdf"

    body_prefix = (
        "A JoeRoom billing cycle has been frozen and is ready for transfer.\n\n"
        f"Cycle: {cycle_name}\n"
        f"Period: {start_date} to {end_date}\n"
        f"Orders: {order_count}\n"
        f"Order value: ${total_amount:.2f}\n"
        f"Beer Shout settlements: {len(beer_shout_settlement_snapshot)} (${settlement_total:.2f})\n\n"
        f"Pie Day ledger entries: {len(pie_day_billing_snapshot or [])} (${pie_day_total:.2f})\n\n"
    )

    try:
        report = await _sales_analysis(start_date, end_date)
        sales_report_pdf = _sales_report_pdf(report)
    except Exception:
        logger.exception("Could not prepare the billing-cycle Sales Analysis PDF")
        try:
            delivery = await _send_committee_email(
                f"JoeRoom tick-transfer export + Sales Analysis: {cycle_name}",
                body_prefix
                + "The aggregate Sales Analysis PDF could not be prepared, so only the tick-transfer workbook is attached. "
                + "Manually add the Beer Shouts and Pie Day Bills amounts to Master, then transfer the normal ticks. "
                + "JoeRoom also keeps a permanent workbook copy and downloads it to this device as a backup.",
                (
                    transfer_filename,
                    transfer_snapshot,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                ),
            )
        except Exception:
            logger.exception("Could not send the billing-cycle workbook after PDF preparation failed")
            return {
                "sent": False,
                "sales_analysis": "unavailable",
                "reason": "The aggregate Sales Analysis PDF could not be prepared and the workbook email could not be sent.",
            }
        delivery = dict(delivery or {})
        delivery["sales_analysis"] = "unavailable"
        if delivery.get("sent"):
            delivery["reason"] = (
                "The aggregate Sales Analysis PDF could not be prepared; the tick-transfer workbook was emailed."
            )
        else:
            delivery["reason"] = (
                "The aggregate Sales Analysis PDF could not be prepared and the workbook email could not be sent."
            )
        return delivery

    try:
        delivery = await _send_committee_email(
            f"JoeRoom tick-transfer export + Sales Analysis: {cycle_name}",
            body_prefix
            + "The two attached files are the tick-transfer workbook and an aggregate Sales Analysis PDF for this period. "
            "The PDF contains no individual employee names, cards, or purchase records. "
            "Manually add the Beer Shouts and Pie Day Bills amounts to Master, then transfer the normal ticks. "
            "JoeRoom also keeps a permanent workbook copy and downloads it to this device as a backup.",
            [
                (
                    transfer_filename,
                    transfer_snapshot,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                ),
                (pdf_filename, sales_report_pdf, "application/pdf"),
            ],
        )
    except Exception:
        logger.exception("Could not send the billing-cycle committee email")
        return {
            "sent": False,
            "sales_analysis": "unavailable",
            "reason": "The committee email could not be sent. The frozen workbook is still available to download.",
        }
    delivery = dict(delivery or {})
    delivery["sales_analysis"] = "attached" if delivery.get("sent") else "unavailable"
    return delivery


@api_router.get("/reports/sales/analysis")
async def get_sales_analysis(start_date: Optional[str] = None, end_date: Optional[str] = None):
    return await _sales_analysis(start_date, end_date)


@api_router.get("/reports/sales/logs")
async def get_sales_logs(
    start_date: Optional[str] = None, end_date: Optional[str] = None, employee_query: Optional[str] = None,
    item_query: Optional[str] = None, category: Optional[str] = None, discounted: Optional[bool] = None,
):
    menu_items = await db.menu_items.find({}, {"_id": 0}).to_list(1000)
    categories = {item["id"]: item["category"] for item in menu_items}
    employee_query = (employee_query or "").strip().lower()
    item_query = (item_query or "").strip().lower()
    rows = []
    for order in await db.orders.find(_report_period_query(start_date, end_date), {"_id": 0}).sort("order_date", -1).to_list(10000):
        if employee_query and employee_query not in order.get("employee_name", "").lower():
            continue
        for item in order.get("items", []):
            item_category = categories.get(item.get("menu_item_id"), "Archived/unknown")
            item_discounted = bool(item.get("discounted", False))
            if item_query and item_query not in item.get("menu_item_name", "").lower():
                continue
            if category and category != item_category:
                continue
            if discounted is not None and item_discounted != discounted:
                continue
            rows.append({"order_id": order["id"], "order_date": order["order_date"], "employee_name": order["employee_name"],
                         "item_name": item.get("menu_item_name"), "category": item_category, "quantity": item.get("quantity", 0),
                         "price": item.get("price_at_time", 0), "revenue": round(float(item.get("price_at_time", 0)) * int(item.get("quantity", 0)), 2),
                         "discounted": item_discounted})
    return rows


@api_router.get("/reports/sales/analysis.pdf")
async def download_sales_analysis(start_date: Optional[str] = None, end_date: Optional[str] = None):
    return StreamingResponse(io.BytesIO(_sales_report_pdf(await _sales_analysis(start_date, end_date))), media_type="application/pdf", headers={"Content-Disposition": "attachment; filename=JoeRoom Sales Analysis.pdf"})


@api_router.post("/reports/sales/analysis/email")
async def email_sales_analysis(start_date: Optional[str] = None, end_date: Optional[str] = None):
    delivery = await _send_sales_summary_email(start_date, end_date, "committee report")
    if not delivery.get("sent"):
        raise HTTPException(status_code=409, detail=delivery.get("reason", "The sales report could not be emailed."))
    return delivery

@api_router.get("/reports/dashboard")
async def get_dashboard_stats():
    # Orders waiting for billing
    unexported_orders = await db.orders.count_documents({"exported": False})
    
    # Total sales since last export
    unexported_orders_list = await db.orders.find({"exported": False}, {"_id": 0}).to_list(1000)
    total_sales = sum(order.get("total_amount", 0) for order in unexported_orders_list)
    
    # Low stock items
    all_items = await db.menu_items.find({"active": True}, {"_id": 0}).to_list(1000)
    low_stock_count = sum(1 for item in all_items if _needs_reorder(item))
    
    # Blacklisted employees
    blacklisted_count = await db.employees.count_documents({"blacklisted": True})
    
    # Active employees
    active_employees = await db.employees.count_documents({"active": True})
    
    # Last billing export
    settings = await db.settings.find_one({}, {"_id": 0})
    last_export = settings.get("last_billing_export_date") if settings else None
    
    return {
        "orders_waiting": unexported_orders,
        "total_sales": round(total_sales, 2),
        "low_stock_items": low_stock_count,
        "blacklisted_employees": blacklisted_count,
        "active_employees": active_employees,
        "last_billing_export": last_export
    }

@api_router.get("/reports/sales/by-employee")
async def get_sales_by_employee(start_date: Optional[str] = None, end_date: Optional[str] = None):
    query = {}
    if start_date and end_date:
        query["order_date"] = {"$gte": start_date, "$lte": end_date}
    
    orders = await db.orders.find(query, {"_id": 0}).sort("order_date", -1).to_list(10000)
    
    # Include date in the report - return per-order rows grouped
    result = []
    for order in orders:
        result.append({
            "employee_name": order["employee_name"],
            "order_date": order["order_date"],
            "total_amount": order["total_amount"],
            "order_id": order["id"]
        })
    return result

@api_router.get("/reports/sales/by-item")
async def get_sales_by_item(start_date: Optional[str] = None, end_date: Optional[str] = None):
    query = {}
    if start_date and end_date:
        query["order_date"] = {"$gte": start_date, "$lte": end_date}
    
    orders = await db.orders.find(query, {"_id": 0}).sort("order_date", -1).to_list(10000)
    
    # Include date in the report
    result = []
    for order in orders:
        for item in order["items"]:
            result.append({
                "item_name": item["menu_item_name"],
                "quantity": item["quantity"],
                "price": item["price_at_time"],
                "revenue": item["price_at_time"] * item["quantity"],
                "order_date": order["order_date"],
                "employee_name": order["employee_name"]
            })
    return result

@api_router.get("/reports/sales/by-category")
async def get_sales_by_category(start_date: Optional[str] = None, end_date: Optional[str] = None):
    query = {}
    if start_date and end_date:
        query["order_date"] = {"$gte": start_date, "$lte": end_date}
    
    orders = await db.orders.find(query, {"_id": 0}).to_list(10000)
    menu_items = await db.menu_items.find({}, {"_id": 0}).to_list(1000)
    item_category_map = {item["id"]: item["category"] for item in menu_items}
    
    category_sales = {}
    for order in orders:
        for item in order["items"]:
            category = item_category_map.get(item["menu_item_id"], "Unknown")
            if category not in category_sales:
                category_sales[category] = {
                    "category": category,
                    "total_quantity": 0,
                    "total_revenue": 0.0
                }
            category_sales[category]["total_quantity"] += item["quantity"]
            category_sales[category]["total_revenue"] += item["price_at_time"] * item["quantity"]
    
    return list(category_sales.values())


# =====================
# PIE DAY
# =====================

PIE_DAY_PRE_START_STATUSES = {"not_started", "setup"}
PIE_DAY_STATUSES = PIE_DAY_PRE_START_STATUSES | {"active", "final_review", "finalized", "cancelled"}
PIE_DAY_START_LOCK = asyncio.Lock()


def _pie_day_date(value: Optional[str]) -> str:
    if value:
        try:
            return date.fromisoformat(str(value)).isoformat()
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Enter a valid Pie Day date.") from exc
    return datetime.now().astimezone().date().isoformat()


async def _latest_pie_day_event(include_cancelled: bool = False) -> Optional[Dict[str, Any]]:
    events = await db.pie_day_events.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    if not include_cancelled:
        events = [event for event in events if event.get("status") != "cancelled"]
    return events[0] if events else None


async def _get_pie_day_event(event_id: str) -> Dict[str, Any]:
    event = await db.pie_day_events.find_one({"id": event_id}, {"_id": 0})
    if not event:
        raise HTTPException(status_code=404, detail="Pie Day event not found.")
    return event


async def _pie_day_menu(event_id: str) -> List[Dict[str, Any]]:
    return await db.pie_day_menu_items.find({"event_id": event_id}, {"_id": 0}).sort("name", 1).to_list(1000)


async def _pie_day_orders(event_id: str) -> List[Dict[str, Any]]:
    return await db.pie_day_orders.find({"event_id": event_id}, {"_id": 0}).sort("employee_name", 1).to_list(10000)


def _pie_day_snapshot_payload(event: Dict[str, Any]) -> Dict[str, Any]:
    """Return the immutable JSON snapshots stored at Pie Day finalization.

    The event keeps these values separately from the live order/menu
    collections so history remains auditable even after a later event starts.
    Keep the aliases together here for API consumers that need either the
    aggregate or individual view without knowing the database column names.
    """
    item_totals = list(event.get("item_totals_snapshot") or [])
    employee_totals = list(event.get("employee_totals_snapshot") or [])
    order_snapshot = list(event.get("order_snapshot") or [])
    gross_total = sum((_money(row.get("total", 0)) for row in employee_totals), Decimal("0.00"))
    return {
        "aggregate_snapshot": {
            "item_totals": item_totals,
            "employee_totals": employee_totals,
            "gross_total": float(gross_total),
            "order_count": len(order_snapshot),
        },
        "individual_snapshot": order_snapshot,
        "item_totals": item_totals,
        "employee_totals": employee_totals,
        "order_snapshot": order_snapshot,
    }


def _pie_day_history_orders_with_adjustments(
    snapshots: Dict[str, Any], entries: List[Dict[str, Any]]
) -> List[Dict[str, Any]]:
    """Overlay append-only corrections on a copied history snapshot.

    The event's stored order snapshot is never changed.  History consumers get
    the original lines plus an effective view calculated from the linked
    ledger entries, so a refund or price correction is visible without
    rewriting the immutable finalized record.
    """
    original_orders = snapshots.get("individual_snapshot") or snapshots.get("order_snapshot") or []
    orders: List[Dict[str, Any]] = []
    for order in original_orders:
        order_copy = dict(order)
        original_lines = [dict(line) for line in (order.get("items") or order.get("order_items") or [])]
        original_total = _money(order.get("total_amount", order.get("total", order.get("amount", 0))))
        linked = [
            entry for entry in entries
            if entry.get("order_id") == order.get("id") or entry.get("order_id") == order.get("order_id")
        ]
        adjustment_total = sum(
            (_money(entry.get("amount", 0)) for entry in linked if entry.get("entry_type") != "charge"),
            Decimal("0.00"),
        )
        current_lines = [dict(line) for line in original_lines]
        adjustment_history = []
        for entry in linked:
            if entry.get("entry_type") == "adjustment" and entry.get("lines"):
                current_lines = [dict(line) for line in entry.get("lines", [])]
            if entry.get("entry_type") != "charge":
                adjustment_history.append({
                    "id": entry.get("id"),
                    "entry_type": entry.get("entry_type"),
                    "amount": float(_money(entry.get("amount", 0))),
                    "reason": entry.get("reason") or "",
                    "created_at": entry.get("created_at"),
                })
        current_total = original_total + adjustment_total
        order_copy["original_total"] = float(original_total)
        order_copy["net_total"] = float(current_total)
        order_copy["current_total"] = float(current_total)
        order_copy["original_lines"] = original_lines
        order_copy["current_lines"] = current_lines
        order_copy["adjustments"] = adjustment_history
        orders.append(order_copy)
    return orders


async def _pie_day_payload(event: Dict[str, Any]) -> Dict[str, Any]:
    menu = await _pie_day_menu(event["id"])
    orders = [order for order in await _pie_day_orders(event["id"]) if order.get("status") != "cancelled"]
    payload = dict(event)
    payload["menu_items"] = menu
    payload["orders"] = orders
    if event.get("status") == "final_review":
        item_totals, employee_totals, gross = _pie_day_review_data(event, orders)
        payload["review"] = {
            "bakery": event.get("bakery_name", ""),
            "orders": orders,
            "item_totals": item_totals,
            "employee_totals": employee_totals,
            "gross_total": float(gross),
        }
    if event.get("status") == "finalized":
        payload.update(_pie_day_snapshot_payload(event))
    payload.pop("final_workbook", None)
    return payload


def _bakery_menu_documents(items: List[PieDayMenuItemInput]) -> List[Dict[str, Any]]:
    return [
        {
            "id": item.id or str(uuid.uuid4()),
            "name": item.name.strip(),
            "description": item.description.strip(),
            "price": float(_money(item.price)),
            "available": bool(item.available),
        }
        for item in items
    ]


def _bakery_payload(record: Dict[str, Any]) -> Dict[str, Any]:
    return dict(record)


async def _get_pie_day_bakery(bakery_id: str) -> Dict[str, Any]:
    bakery = await db.pie_day_bakeries.find_one({"id": bakery_id}, {"_id": 0})
    if not bakery or not bakery.get("active", True):
        raise HTTPException(status_code=404, detail="Pie Day bakery profile not found.")
    return bakery


@api_router.get("/pie-day/bakeries")
async def list_pie_day_bakeries(include_inactive: bool = False):
    query = {} if include_inactive else {"active": True}
    bakeries = await db.pie_day_bakeries.find(query, {"_id": 0}).sort("name", 1).to_list(1000)
    return [_bakery_payload(bakery) for bakery in bakeries]


@api_router.post("/pie-day/bakeries")
async def create_pie_day_bakery(request: PieDayBakeryCreateRequest):
    name = request.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Enter a bakery name.")
    _validate_pie_day_menu_items(request.menu_items, require_available=False)
    duplicate = await db.pie_day_bakeries.find_one({"name": name}, {"_id": 0})
    if duplicate or any(_normalise_name(profile.get("name")) == _normalise_name(name) for profile in await db.pie_day_bakeries.find({}, {"_id": 0}).to_list(1000)):
        raise HTTPException(status_code=409, detail="A bakery with this name already exists. Edit the saved profile instead.")
    now = datetime.now(timezone.utc).isoformat()
    payload = {
        "id": str(uuid.uuid4()),
        "name": name,
        "phone": request.phone.strip(),
        "address": request.address.strip(),
        "active": bool(request.active),
        "menu_items": _bakery_menu_documents(request.menu_items),
        "created_at": now,
        "updated_at": now,
    }
    await db.pie_day_bakeries.insert_one(payload)
    return payload


def _is_catalogue_placeholder(value: Any) -> bool:
    return _normalise_name(value) in {"", "0", "0.0", "-", "none", "n/a"}


def _parse_pie_day_bool(value: Any, default: bool = True) -> bool:
    """Interpret common spreadsheet booleans instead of Python truthiness."""
    if value is None or value == "":
        return default
    if isinstance(value, bool):
        return value
    normalised = _normalise_name(value)
    if normalised in {"false", "no", "n", "0", "off", "inactive", "archived"}:
        return False
    if normalised in {"true", "yes", "y", "1", "on", "active", "available"}:
        return True
    return default


def _pie_day_catalogue_sheet(workbook):
    """Prefer the workbook's Database tab, with a generic-sheet fallback."""
    return next(
        (
            candidate
            for candidate in workbook.worksheets
            if _normalise_name(candidate.title).replace(" ", "") == "database"
        ),
        workbook.active,
    )


def _parse_pie_day_bakery_catalogue_workbook(contents: bytes, filename: str) -> Dict[str, Any]:
    """Read the legacy Pie Day Database sheet into reusable bakery profiles.

    The legacy workbook stores one bakery per adjacent item/price column pair:
    the bakery name is the item-column heading and the next heading contains
    "Price". A regular Name/Price sheet is also accepted as one bakery named
    after the worksheet, which keeps the importer useful for simpler files.
    """
    if not filename.lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(status_code=422, detail="Upload a Pie Day bakery workbook as .xlsx or .xlsm.")
    try:
        # The importer only reads values; retaining the workbook's VBA archive
        # is unnecessary for .xlsm files and can consume extra memory on the
        # Surface device while the upload is being processed.
        workbook = load_workbook(io.BytesIO(contents), read_only=True, data_only=True)
    except Exception as exc:
        raise HTTPException(status_code=422, detail="The Pie Day bakery workbook is not readable.") from exc

    sheet = _pie_day_catalogue_sheet(workbook)
    warnings: List[str] = []
    rows = list(sheet.iter_rows(values_only=True))
    if not rows:
        workbook.close()
        raise HTTPException(status_code=422, detail="The Pie Day bakery workbook is empty.")

    header_row_index: Optional[int] = None
    pairs: List[Tuple[int, int, str]] = []
    database_layout = False
    for row_index, row in enumerate(rows[:40]):
        if any(_normalise_name(value) == "shops" for value in row):
            database_layout = True
        for column_index in range(max(0, len(row) - 1)):
            header = row[column_index]
            next_header = row[column_index + 1]
            if _is_catalogue_placeholder(header) or _is_catalogue_placeholder(next_header):
                continue
            header_text = str(header).strip()
            next_text = _normalise_name(next_header)
            if header_text and "price" in next_text and _normalise_name(header_text) != "shops":
                pairs.append((column_index, column_index + 1, header_text))
        if pairs:
            header_row_index = row_index
            break

    bakeries: List[Dict[str, Any]] = []
    seen_bakeries: set[str] = set()
    if header_row_index is not None and (database_layout or len(pairs) > 1):
        for item_column, price_column, bakery_name in pairs:
            bakery_key = _normalise_name(bakery_name)
            if bakery_key in seen_bakeries:
                warnings.append(f"Skipped duplicate bakery column: {bakery_name}.")
                continue
            seen_bakeries.add(bakery_key)
            items: List[Dict[str, Any]] = []
            seen_items: set[str] = set()
            for source_row, row in enumerate(rows[header_row_index + 1 :], header_row_index + 2):
                raw_name = row[item_column] if item_column < len(row) else None
                if _is_catalogue_placeholder(raw_name):
                    continue
                item_name = str(raw_name).strip()
                item_key = _normalise_name(item_name)
                raw_price = row[price_column] if price_column < len(row) else None
                try:
                    price = float(_parse_total_cell(raw_price))
                    if price < 0:
                        raise ValueError("negative price")
                except (ValueError, TypeError):
                    warnings.append(f"{bakery_name}: skipped {item_name!r} on row {source_row} because its price is blank or invalid.")
                    continue
                if item_key in seen_items:
                    warnings.append(f"{bakery_name}: skipped duplicate item {item_name!r} on row {source_row}.")
                    continue
                seen_items.add(item_key)
                items.append({"name": item_name, "description": "", "price": round(price, 2), "available": True})
            if items:
                bakeries.append({"name": bakery_name, "phone": "", "address": "", "menu_items": items})
            else:
                warnings.append(f"{bakery_name}: no valid priced items were found.")

    if not bakeries:
        # Simpler workbook format: a single worksheet with Name/Price columns.
        workbook.close()
        items = _parse_pie_day_menu_workbook(contents, filename)
        return {
            "sheet": sheet.title,
            "bakeries": [{"name": sheet.title, "phone": "", "address": "", "menu_items": [item.model_dump() for item in items]}],
            "warnings": warnings,
        }

    workbook.close()
    return {"sheet": sheet.title, "bakeries": bakeries, "warnings": warnings}


async def _upsert_pie_day_bakery_catalogue(catalogue: Dict[str, Any]) -> Dict[str, Any]:
    existing = await db.pie_day_bakeries.find({}, {"_id": 0}).to_list(1000)
    existing_by_name: Dict[str, Dict[str, Any]] = {}
    for profile in existing:
        key = _normalise_name(profile.get("name"))
        if key in existing_by_name:
            raise HTTPException(status_code=409, detail=f"Duplicate saved bakery name: {profile.get('name', '')}.")
        existing_by_name[key] = profile
    source_names: set[str] = set()
    for source in catalogue.get("bakeries", []):
        key = _normalise_name(source.get("name"))
        if not key:
            continue
        if key in source_names:
            raise HTTPException(status_code=422, detail=f"The workbook contains duplicate bakery name: {source.get('name', '')}.")
        source_names.add(key)
    created = 0
    updated = 0
    imported: List[Dict[str, Any]] = []
    now = datetime.now(timezone.utc).isoformat()
    for source in catalogue["bakeries"]:
        name = str(source.get("name") or "").strip()
        if not name:
            continue
        source_items = [PieDayMenuItemInput(**item) for item in source.get("menu_items", [])]
        _validate_pie_day_menu_items(source_items, require_available=False)
        old = existing_by_name.get(_normalise_name(name))
        old_items = {_normalise_name(item.get("name")): item for item in (old or {}).get("menu_items", [])}
        menu_items = []
        for item in source_items:
            item_name = item.name.strip()
            if not item_name:
                continue
            previous = old_items.get(_normalise_name(item_name))
            menu_items.append({
                "id": previous.get("id") if previous else str(uuid.uuid4()),
                "name": item_name,
                "description": item.description.strip(),
                "price": float(_money(item.price)),
                "available": bool(item.available),
            })
        payload = {
            "id": old.get("id") if old else str(uuid.uuid4()),
            "name": name,
            "phone": str(source.get("phone") or (old or {}).get("phone") or "").strip(),
            "address": str(source.get("address") or (old or {}).get("address") or "").strip(),
            "active": bool(old.get("active", True)) if old else True,
            "menu_items": menu_items,
            "created_at": (old or {}).get("created_at") or now,
            "updated_at": now,
        }
        if old:
            await db.pie_day_bakeries.update_one({"id": old["id"]}, {"$set": payload})
            updated += 1
        else:
            await db.pie_day_bakeries.insert_one(payload)
            created += 1
        imported.append(payload)
    return {"sheet": catalogue["sheet"], "created_count": created, "updated_count": updated, "bakeries": imported, "warnings": catalogue.get("warnings", [])}


@api_router.post("/pie-day/bakeries/import-preview")
async def preview_pie_day_bakery_catalogue(file: UploadFile = File(...)):
    filename = file.filename or "Pie Day bakeries.xlsx"
    catalogue = _parse_pie_day_bakery_catalogue_workbook(await file.read(), filename)
    return {"filename": filename, **catalogue}


@api_router.post("/pie-day/bakeries/import")
async def import_pie_day_bakery_catalogue(file: UploadFile = File(...)):
    filename = file.filename or "Pie Day bakeries.xlsx"
    catalogue = _parse_pie_day_bakery_catalogue_workbook(await file.read(), filename)
    return {"filename": filename, **await _upsert_pie_day_bakery_catalogue(catalogue)}


@api_router.put("/pie-day/bakeries/{bakery_id}")
async def update_pie_day_bakery(bakery_id: str, request: PieDayBakeryUpdateRequest):
    bakery = await db.pie_day_bakeries.find_one({"id": bakery_id}, {"_id": 0})
    if not bakery:
        raise HTTPException(status_code=404, detail="Pie Day bakery profile not found.")
    updates = request.model_dump(exclude_none=True)
    if "name" in updates:
        updates["name"] = updates["name"].strip()
        if not updates["name"]:
            raise HTTPException(status_code=422, detail="Enter a bakery name.")
        for profile in await db.pie_day_bakeries.find({}, {"_id": 0}).to_list(1000):
            if profile.get("id") != bakery_id and _normalise_name(profile.get("name")) == _normalise_name(updates["name"]):
                raise HTTPException(status_code=409, detail="A bakery with this name already exists. Edit the saved profile instead.")
    if "phone" in updates:
        updates["phone"] = updates["phone"].strip()
    if "address" in updates:
        updates["address"] = updates["address"].strip()
    if "menu_items" in updates:
        _validate_pie_day_menu_items(request.menu_items or [], require_available=False)
        updates["menu_items"] = _bakery_menu_documents([PieDayMenuItemInput(**item) if isinstance(item, dict) else item for item in request.menu_items or []])
    updates["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.pie_day_bakeries.update_one({"id": bakery_id}, {"$set": updates})
    return await db.pie_day_bakeries.find_one({"id": bakery_id}, {"_id": 0})


@api_router.delete("/pie-day/bakeries/{bakery_id}")
async def archive_pie_day_bakery(bakery_id: str):
    bakery = await db.pie_day_bakeries.find_one({"id": bakery_id}, {"_id": 0})
    if not bakery:
        raise HTTPException(status_code=404, detail="Pie Day bakery profile not found.")
    await db.pie_day_bakeries.update_one({"id": bakery_id}, {"$set": {"active": False, "updated_at": datetime.now(timezone.utc).isoformat()}})
    return {"message": "Pie Day bakery archived."}


@api_router.delete("/pie-day/bakeries/{bakery_id}/permanent")
async def permanently_delete_pie_day_bakery(bakery_id: str):
    """Permanently remove an archived reusable profile without changing event snapshots."""
    bakery = await db.pie_day_bakeries.find_one({"id": bakery_id}, {"_id": 0})
    if not bakery:
        raise HTTPException(status_code=404, detail="Pie Day bakery profile not found.")
    if bakery.get("active", True):
        raise HTTPException(status_code=409, detail="Archive the bakery before permanently removing it.")
    events = await db.pie_day_events.find({"bakery_id": bakery_id}, {"_id": 0, "id": 1}).to_list(1000)
    for event in events:
        # Events copy the bakery details and menu at selection time, so the
        # reusable profile can be removed without changing active or historical
        # event records. Detach only the catalogue link.
        await db.pie_day_events.update_one({"id": event["id"]}, {"$set": {"bakery_id": None}})
        await _pie_day_audit(event["id"], "bakery_profile_removed", {"bakery_id": bakery_id, "bakery_name": bakery.get("name", "")})
    await db.pie_day_bakeries.delete_many({"id": bakery_id})
    return {"message": "Pie Day bakery permanently removed.", "bakery_id": bakery_id, "detached_event_count": len(events)}


async def _pie_day_audit(event_id: str, action: str, details: Optional[Dict[str, Any]] = None, actor: str = "committee") -> None:
    await db.pie_day_audit.insert_one({
        "id": str(uuid.uuid4()),
        "event_id": event_id,
        "action": action,
        "actor": actor,
        "details": details or {},
        "created_at": datetime.now(timezone.utc).isoformat(),
    })


def _pie_day_item_payload(item: PieDayMenuItemInput, event_id: str, version: int, now: str, force_new_id: bool = False) -> Dict[str, Any]:
    return {
        "id": str(uuid.uuid4()) if force_new_id or not item.id else item.id,
        "event_id": event_id,
        "version": version,
        "name": item.name.strip(),
        "description": item.description.strip(),
        "price": float(_money(item.price)),
        "available": bool(item.available),
        "created_at": now,
        "updated_at": now,
    }


def _validate_pie_day_menu_items(items: List[PieDayMenuItemInput], *, require_available: bool = True) -> None:
    """Reject ambiguous event menus before they can be shown to employees."""
    seen_names: set[str] = set()
    for item in items:
        key = _normalise_name(item.name)
        if not key:
            raise HTTPException(status_code=422, detail="Every Pie Day menu item needs a name.")
        if key in seen_names:
            raise HTTPException(status_code=422, detail=f"The Pie Day menu contains duplicate item: {item.name}.")
        seen_names.add(key)
    if require_available and not any(item.available for item in items):
        raise HTTPException(status_code=422, detail="Add at least one available bakery menu item before opening Pie Day.")


async def _ensure_no_open_pie_day_event() -> None:
    current = await _latest_pie_day_event()
    if current and current.get("status") in (PIE_DAY_PRE_START_STATUSES | {"active", "final_review"}):
        raise HTTPException(status_code=409, detail="A Pie Day event is already open. Finish or restart it first.")


async def _create_pie_day_event(request: PieDayCreateEventRequest, status: str = "not_started") -> Dict[str, Any]:
    await _ensure_no_open_pie_day_event()
    selected_bakery = await _get_pie_day_bakery(request.bakery_id) if request.bakery_id else None
    request_menu_items = request.menu_items
    if selected_bakery and not request_menu_items:
        request_menu_items = [PieDayMenuItemInput(**item) for item in selected_bakery.get("menu_items", [])]
    if request_menu_items:
        _validate_pie_day_menu_items(request_menu_items, require_available=status == "active")
    if status == "active":
        bakery_name = (selected_bakery["name"] if selected_bakery else request.bakery_name).strip()
        if not bakery_name:
            raise HTTPException(status_code=422, detail="Choose or enter a bakery before opening Pie Day.")
        if not request_menu_items:
            raise HTTPException(status_code=422, detail="Add at least one available bakery menu item before opening Pie Day.")
    event_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    items = request_menu_items
    menu_version = 1 if items else 0
    event = {
        "id": event_id,
        "event_date": _pie_day_date(request.event_date),
        "status": status,
        "bakery_id": request.bakery_id,
        "bakery_name": (selected_bakery["name"] if selected_bakery else request.bakery_name).strip(),
        "bakery_phone": (selected_bakery["phone"] if selected_bakery else request.bakery_phone).strip(),
        "bakery_address": (selected_bakery["address"] if selected_bakery else request.bakery_address).strip(),
        "menu_version": menu_version,
        "started_at": now if status == "active" else None,
        "review_generated_at": None,
        "finalized_at": None,
        "restarted_from_event_id": None,
        "menu_snapshot": [],
        "order_snapshot": [],
        "item_totals_snapshot": [],
        "employee_totals_snapshot": [],
        "final_workbook": None,
        "final_workbook_filename": None,
        "created_at": now,
    }
    await db.pie_day_events.insert_one(event)
    for item in items:
        await db.pie_day_menu_items.insert_one(_pie_day_item_payload(item, event_id, menu_version, now, force_new_id=True))
    await _pie_day_audit(event_id, "created", {"status": status, "bakery_name": event["bakery_name"]})
    return event


@api_router.get("/pie-day/current")
async def get_current_pie_day():
    event = await _latest_pie_day_event()
    if not event:
        return {"status": "not_started", "event": None, "event_date": _pie_day_date(None)}
    return await _pie_day_payload(event)


@api_router.get("/pie-day/events")
async def list_pie_day_events():
    events = await db.pie_day_events.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return [await _pie_day_payload(event) for event in events]


@api_router.get("/pie-day/history")
async def pie_day_history():
    events = await db.pie_day_events.find({"status": "finalized"}, {"_id": 0}).sort("finalized_at", -1).to_list(1000)
    result = []
    latest_event_id = events[0]["id"] if events else None
    for event in events:
        entries = await db.pie_day_ledger_entries.find({"event_id": event["id"]}, {"_id": 0}).sort("created_at", 1).to_list(10000)
        refunds = await db.pie_day_refunds.find({"event_id": event["id"]}, {"_id": 0}).sort("created_at", 1).to_list(10000)
        snapshots = _pie_day_snapshot_payload(event)
        effective_orders = _pie_day_history_orders_with_adjustments(snapshots, entries)
        is_latest = event["id"] == latest_event_id
        can_correct = is_latest or not any(entry.get("exported") for entry in entries)
        adjustment_charges = sum(
            (_money(entry.get("amount", 0)) for entry in entries if entry.get("entry_type") == "adjustment" and _money(entry.get("amount", 0)) > 0),
            Decimal("0.00"),
        )
        adjustment_credits = sum(
            (-_money(entry.get("amount", 0)) for entry in entries if entry.get("entry_type") == "adjustment" and _money(entry.get("amount", 0)) < 0),
            Decimal("0.00"),
        )
        stored_refunds = sum(
            (-_money(entry.get("amount", 0)) for entry in entries if entry.get("entry_type") == "refund"),
            Decimal("0.00"),
        )
        result.append({
            **{key: event.get(key) for key in ("id", "event_date", "status", "bakery_name", "bakery_phone", "bakery_address", "finalized_at")},
            "gross_sales": float(sum((_money(entry["amount"]) for entry in entries if entry.get("entry_type") == "charge"), Decimal("0.00"))),
            "refunds": float(stored_refunds + adjustment_credits),
            "adjustment_charges": float(adjustment_charges),
            "adjustment_credits": float(adjustment_credits),
            "is_latest": is_latest,
            "can_correct": can_correct,
            "net_sales": float(sum((_money(entry["amount"]) for entry in entries), Decimal("0.00"))),
            "ledger": entries,
            "refund_records": refunds,
            **snapshots,
            "individual_snapshot": effective_orders,
            "order_snapshot": effective_orders,
            "final_workbook_filename": event.get("final_workbook_filename"),
        })
    return result


@api_router.post("/pie-day/events")
async def create_pie_day_event(request: PieDayCreateEventRequest):
    # Keep direct event creation serialized with the normal start/restart
    # actions so two shared-laptop clicks cannot create competing open events.
    async with PIE_DAY_START_LOCK:
        return await _pie_day_payload(await _create_pie_day_event(request, "not_started"))


async def _start_pie_day_event(event: Dict[str, Any], request: Optional[PieDayStartRequest] = None) -> Dict[str, Any]:
    if event.get("status") not in PIE_DAY_PRE_START_STATUSES:
        raise HTTPException(status_code=409, detail=f"Pie Day event is {event.get('status')}, not in a pre-start state.")
    now = datetime.now(timezone.utc).isoformat()
    updates: Dict[str, Any] = {"status": "active", "started_at": now}
    if request:
        selected_bakery = await _get_pie_day_bakery(request.bakery_id) if request.bakery_id else None
        if selected_bakery:
            updates["bakery_id"] = selected_bakery["id"]
            updates["bakery_name"] = selected_bakery["name"]
            updates["bakery_phone"] = selected_bakery["phone"]
            updates["bakery_address"] = selected_bakery["address"]
        elif request.bakery_name.strip():
            updates["bakery_id"] = None
            updates["bakery_name"] = request.bakery_name.strip()
            updates["bakery_phone"] = request.bakery_phone.strip()
            updates["bakery_address"] = request.bakery_address.strip()
        profile_items = [PieDayMenuItemInput(**item) for item in selected_bakery.get("menu_items", [])] if selected_bakery else []
        menu_items = request.menu_items or profile_items
        if not updates.get("bakery_name", event.get("bakery_name", "")).strip():
            raise HTTPException(status_code=422, detail="Choose or enter a bakery before opening Pie Day.")
        if not menu_items:
            raise HTTPException(status_code=422, detail="Add at least one available bakery menu item before opening Pie Day.")
        _validate_pie_day_menu_items(menu_items)
        updates["menu_version"] = max(1, int(event.get("menu_version", 0)) + 1)
        await db.pie_day_menu_items.delete_many({"event_id": event["id"]})
        for item in menu_items:
            await db.pie_day_menu_items.insert_one(_pie_day_item_payload(item, event["id"], updates["menu_version"], now, force_new_id=True))
    else:
        existing_menu = [PieDayMenuItemInput(**item) for item in await _pie_day_menu(event["id"])]
        if not event.get("bakery_name", "").strip():
            raise HTTPException(status_code=422, detail="Choose a bakery before opening Pie Day.")
        _validate_pie_day_menu_items(existing_menu)
    await db.pie_day_events.update_one({"id": event["id"]}, {"$set": updates})
    await _pie_day_audit(event["id"], "started", {"menu_version": updates.get("menu_version", event.get("menu_version"))})
    return await _get_pie_day_event(event["id"])


@api_router.post("/pie-day/start")
async def start_pie_day(request: PieDayStartRequest):
    async with PIE_DAY_START_LOCK:
        event = await _latest_pie_day_event()
        # A finalized event is historical.  It must not block the next Tuesday's
        # event; only an unfinished event can be resumed.
        if event and event.get("status") != "finalized":
            if event.get("status") not in PIE_DAY_PRE_START_STATUSES:
                raise HTTPException(status_code=409, detail="A Pie Day event is already open or finalized.")
            started = await _start_pie_day_event(event, request)
            return await _pie_day_payload(started)
        created = await _create_pie_day_event(
            PieDayCreateEventRequest(**request.model_dump()),
            "active",
        )
        return await _pie_day_payload(created)


@api_router.post("/pie-day/{event_id}/start")
async def start_existing_pie_day(event_id: str, request: Optional[PieDayStartRequest] = None):
    async with PIE_DAY_START_LOCK:
        event = await _get_pie_day_event(event_id)
        return await _pie_day_payload(await _start_pie_day_event(event, request))


async def _current_pie_day_or_409() -> Dict[str, Any]:
    event = await _latest_pie_day_event()
    if not event:
        raise HTTPException(status_code=404, detail="No Pie Day event has been configured.")
    return event


@api_router.get("/pie-day/status")
async def get_pie_day_status_alias():
    return await get_current_pie_day()


@api_router.get("/pie-day/menu")
async def get_current_pie_day_menu_alias():
    event = await _current_pie_day_or_409()
    return await _pie_day_menu(event["id"])


@api_router.get("/pie-day/orders/current")
async def get_current_pie_day_order_alias(employee_id: str):
    event = await _current_pie_day_or_409()
    order = await db.pie_day_orders.find_one({"event_id": event["id"], "employee_id": employee_id}, {"_id": 0})
    return None if order and order.get("status") == "cancelled" else order


@api_router.get("/pie-day/config")
async def get_pie_day_config_alias():
    event = await _current_pie_day_or_409()
    return {key: event.get(key) for key in ("id", "event_date", "status", "bakery_id", "bakery_name", "bakery_phone", "bakery_address", "menu_version")}


@api_router.put("/pie-day/config")
async def update_pie_day_config_alias(request: PieDayCreateEventRequest):
    event = await _current_pie_day_or_409()
    if event.get("status") == "final_review":
        raise HTTPException(status_code=409, detail="Cancel the current Pie Day review before changing the bakery or menu.")
    if event.get("status") not in (PIE_DAY_PRE_START_STATUSES | {"active"}):
        raise HTTPException(status_code=409, detail="The Pie Day configuration is closed.")
    selected_bakery = await _get_pie_day_bakery(request.bakery_id) if request.bakery_id else None
    existing_orders = await _pie_day_orders(event["id"])
    requested_bakery_id = request.bakery_id or None
    current_bakery_id = event.get("bakery_id") or None
    requested_name = (selected_bakery["name"] if selected_bakery else request.bakery_name).strip()
    current_name = str(event.get("bakery_name") or "").strip()
    if not requested_name:
        raise HTTPException(status_code=422, detail="Choose or enter a bakery before saving Pie Day settings.")
    if existing_orders and any(order.get("status") not in {"cancelled", "finalized"} for order in existing_orders):
        if requested_bakery_id != current_bakery_id or requested_name != current_name:
            raise HTTPException(status_code=409, detail="The bakery cannot be changed after orders are entered. Use Restart Pie Day to cancel this event and open a replacement event.")
    updates = {
        "event_date": _pie_day_date(request.event_date),
        "bakery_id": requested_bakery_id,
        "bakery_name": requested_name,
        "bakery_phone": (selected_bakery["phone"] if selected_bakery else request.bakery_phone).strip(),
        "bakery_address": (selected_bakery["address"] if selected_bakery else request.bakery_address).strip(),
    }
    menu_items = request.menu_items
    menu_replacement_requested = bool(menu_items)
    if selected_bakery and requested_bakery_id != current_bakery_id and not menu_replacement_requested:
        menu_items = [PieDayMenuItemInput(**item) for item in selected_bakery.get("menu_items", [])]
        menu_replacement_requested = True
    if menu_replacement_requested:
        _validate_pie_day_menu_items(menu_items)
    await db.pie_day_events.update_one({"id": event["id"]}, {"$set": updates})
    if menu_replacement_requested:
        now = datetime.now(timezone.utc).isoformat()
        version = max(1, int(event.get("menu_version", 0)) + 1)
        old_items = await _pie_day_menu(event["id"])
        old_by_id = {item["id"]: item for item in old_items}
        new_ids: set[str] = set()
        await db.pie_day_menu_items.delete_many({"event_id": event["id"]})
        for item in menu_items:
            event_item = PieDayMenuItemInput(**{**item.model_dump(), "id": item.id if item.id in old_by_id else None})
            payload = _pie_day_item_payload(event_item, event["id"], version, now)
            await db.pie_day_menu_items.insert_one(payload)
            new_ids.add(payload["id"])
            if payload["id"] in old_by_id:
                await _apply_pie_day_menu_impact(event["id"], payload["id"], old_by_id[payload["id"]], payload)
        for old_id, old_item in old_by_id.items():
            if old_id not in new_ids:
                await _apply_pie_day_menu_impact(
                    event["id"],
                    old_id,
                    old_item,
                    {**old_item, "available": False},
                    removed=True,
                )
        updates.update({"menu_version": version, "status": "active"})
        await db.pie_day_events.update_one({"id": event["id"]}, {"$set": {"menu_version": version, "status": "active"}})
        await _pie_day_audit(event["id"], "menu_replaced", {"item_count": len(menu_items), "version": version})
    return await get_pie_day_config_alias()


@api_router.post("/pie-day/review")
async def generate_current_pie_day_review_alias():
    event = await _current_pie_day_or_409()
    return await generate_pie_day_review(event["id"])


@api_router.post("/pie-day/finalize")
async def finalize_current_pie_day_alias():
    event = await _current_pie_day_or_409()
    return await finalize_pie_day(event["id"])


@api_router.post("/pie-day/restart")
async def restart_current_pie_day_alias():
    event = await _current_pie_day_or_409()
    return await restart_pie_day(event["id"])


@api_router.get("/pie-day/{event_id}")
async def get_pie_day(event_id: str):
    return await _pie_day_payload(await _get_pie_day_event(event_id))


@api_router.get("/pie-day/{event_id}/menu")
async def get_pie_day_menu(event_id: str):
    await _get_pie_day_event(event_id)
    return await _pie_day_menu(event_id)


@api_router.post("/pie-day/{event_id}/menu/save-to-bakery")
async def save_pie_day_menu_to_bakery(event_id: str):
    event = await _get_pie_day_event(event_id)
    if event.get("status") not in (PIE_DAY_PRE_START_STATUSES | {"active"}):
        raise HTTPException(status_code=409, detail="Save the Pie Day menu only while the event is open.")
    bakery_id = event.get("bakery_id")
    if not bakery_id:
        raise HTTPException(status_code=409, detail="One-off Pie Day events do not have a saved bakery menu.")
    bakery = await db.pie_day_bakeries.find_one({"id": bakery_id}, {"_id": 0})
    if not bakery or not bakery.get("active", True):
        raise HTTPException(status_code=409, detail="The linked saved bakery is no longer available.")
    menu_items = [PieDayMenuItemInput(**item) for item in await _pie_day_menu(event_id)]
    _validate_pie_day_menu_items(menu_items, require_available=False)
    now = datetime.now(timezone.utc).isoformat()
    await db.pie_day_bakeries.update_one(
        {"id": bakery_id},
        {"$set": {"menu_items": _bakery_menu_documents(menu_items), "updated_at": now}},
    )
    await _pie_day_audit(event_id, "menu_saved_to_bakery", {
        "bakery_id": bakery_id,
        "bakery_name": bakery.get("name", ""),
        "item_count": len(menu_items),
        "menu_version": event.get("menu_version", 0),
    })
    saved = await db.pie_day_bakeries.find_one({"id": bakery_id}, {"_id": 0})
    return {"event_id": event_id, "bakery_id": bakery_id, "menu_items": saved.get("menu_items", [])}


@api_router.post("/pie-day/{event_id}/menu")
async def add_pie_day_menu_item(event_id: str, item: PieDayMenuItemInput):
    event = await _get_pie_day_event(event_id)
    if event.get("status") == "final_review":
        raise HTTPException(status_code=409, detail="Cancel the current Pie Day review before changing the menu.")
    if event.get("status") not in (PIE_DAY_PRE_START_STATUSES | {"active"}):
        raise HTTPException(status_code=409, detail="The Pie Day menu is closed.")
    if not str(event.get("bakery_name") or "").strip():
        raise HTTPException(status_code=422, detail="Choose a bakery before adding Pie Day menu items.")
    if any(_normalise_name(existing.get("name")) == _normalise_name(item.name) for existing in await _pie_day_menu(event_id)):
        raise HTTPException(status_code=409, detail=f"A Pie Day item named {item.name} already exists.")
    now = datetime.now(timezone.utc).isoformat()
    version = max(1, int(event.get("menu_version", 0)) + 1)
    # A newly added event item always receives a fresh id.  Reusing a caller
    # supplied id could collide with an existing menu row or another event.
    payload = _pie_day_item_payload(item, event_id, version, now, force_new_id=True)
    await db.pie_day_menu_items.insert_one(payload)
    await db.pie_day_events.update_one({"id": event_id}, {"$set": {"menu_version": version, "status": "active"}})
    await _pie_day_audit(event_id, "menu_item_added", {"item_id": payload["id"], "version": version})
    return payload


async def _apply_pie_day_menu_impact(
    event_id: str,
    item_id: str,
    old: Dict[str, Any],
    new: Dict[str, Any],
    removed: bool = False,
) -> None:
    if not removed and _money(old.get("price", 0)) == _money(new.get("price", 0)) and old.get("available", True) == new.get("available", True) and old.get("name") == new.get("name") and old.get("description", "") == new.get("description", ""):
        return
    orders = await _pie_day_orders(event_id)
    for order in orders:
        matching = [line for line in order.get("items", []) if line.get("menu_item_id") == item_id]
        if not matching or order.get("status") in {"cancelled", "finalized"}:
            continue
        status = order.get("status", "submitted")
        # Never downgrade an already unresolved order.  Removed/unavailable
        # items require a replacement or cancellation; price-only changes need
        # an employee reconfirmation.
        if status == "needs_update" or removed or not new.get("available", True):
            status = "needs_update"
        elif (
            _money(old.get("price", 0)) != _money(new.get("price", 0))
            or old.get("name") != new.get("name")
        ):
            status = "needs_reconfirmation"
        await db.pie_day_orders.update_one({"id": order["id"]}, {"$set": {"status": status, "updated_at": datetime.now(timezone.utc).isoformat()}})


@api_router.put("/pie-day/{event_id}/menu/{item_id}")
async def update_pie_day_menu_item(event_id: str, item_id: str, update: PieDayMenuUpdateRequest):
    event = await _get_pie_day_event(event_id)
    if event.get("status") == "final_review":
        raise HTTPException(status_code=409, detail="Cancel the current Pie Day review before changing the menu.")
    if event.get("status") not in (PIE_DAY_PRE_START_STATUSES | {"active"}):
        raise HTTPException(status_code=409, detail="The Pie Day menu is closed.")
    if not str(event.get("bakery_name") or "").strip():
        raise HTTPException(status_code=422, detail="Choose a bakery before changing Pie Day menu items.")
    item = await db.pie_day_menu_items.find_one({"id": item_id, "event_id": event_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Pie Day menu item not found.")
    version = max(1, int(event.get("menu_version", 0)) + 1)
    updates = {key: value for key, value in update.model_dump(exclude_none=True).items() if key != "reason"}
    if "name" in updates:
        updates["name"] = updates["name"].strip()
        if any(existing.get("id") != item_id and _normalise_name(existing.get("name")) == _normalise_name(updates["name"]) for existing in await _pie_day_menu(event_id)):
            raise HTTPException(status_code=409, detail=f"A Pie Day item named {updates['name']} already exists.")
    if "description" in updates:
        updates["description"] = updates["description"].strip()
    if "price" in updates:
        updates["price"] = float(_money(updates["price"]))
    updates.update({"version": version, "updated_at": datetime.now(timezone.utc).isoformat()})
    new_item = {**item, **updates}
    await db.pie_day_menu_items.update_one({"id": item_id}, {"$set": updates})
    await db.pie_day_events.update_one({"id": event_id}, {"$set": {"menu_version": version, "status": "active"}})
    await _apply_pie_day_menu_impact(event_id, item_id, item, new_item)
    await _pie_day_audit(event_id, "menu_item_updated", {"item_id": item_id, "old": item, "new": new_item, "reason": update.reason})
    return new_item


@api_router.delete("/pie-day/{event_id}/menu/{item_id}/permanent")
async def permanently_delete_pie_day_menu_item(event_id: str, item_id: str):
    """Permanently remove an unused archived item from the active Pie Day event."""
    event = await _get_pie_day_event(event_id)
    if event.get("status") == "final_review":
        raise HTTPException(status_code=409, detail="Cancel the current Pie Day review before removing menu items.")
    if event.get("status") not in (PIE_DAY_PRE_START_STATUSES | {"active"}):
        raise HTTPException(status_code=409, detail="The Pie Day menu is closed.")
    item = await db.pie_day_menu_items.find_one({"id": item_id, "event_id": event_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Pie Day menu item not found.")
    if item.get("available", True):
        raise HTTPException(status_code=409, detail="Archive the Pie Day item before permanently removing it.")
    orders = await db.pie_day_orders.find({"event_id": event_id}, {"_id": 0, "id": 1, "items": 1}).to_list(1000)
    if any(
        any(line.get("menu_item_id") == item_id for line in order.get("items", []))
        for order in orders
    ):
        raise HTTPException(status_code=409, detail="This item appears in a Pie Day order and must stay archived to protect order history.")
    version = max(1, int(event.get("menu_version", 0)) + 1)
    await db.pie_day_menu_items.delete_many({"id": item_id, "event_id": event_id})
    await db.pie_day_events.update_one({"id": event_id}, {"$set": {"menu_version": version, "status": "active"}})
    await _pie_day_audit(event_id, "menu_item_permanently_removed", {"item_id": item_id, "item": item, "version": version})
    return {"message": "Pie Day item permanently removed.", "event_id": event_id, "item_id": item_id, "menu_version": version}


async def _parse_pie_day_menu_workbook(contents: bytes, filename: str) -> List[PieDayMenuItemInput]:
    if not filename.lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(status_code=422, detail="Upload a Pie Day menu workbook as .xlsx or .xlsm.")
    try:
        workbook = load_workbook(io.BytesIO(contents), read_only=True, data_only=True)
    except Exception as exc:
        raise HTTPException(status_code=422, detail="The Pie Day menu workbook is not readable.") from exc
    sheet = workbook.active
    headers: Dict[str, int] = {}
    header_row = None
    for row_number, row in enumerate(sheet.iter_rows(min_row=1, max_row=min(sheet.max_row, 30), values_only=True), 1):
        row_headers = {_normalise_name(value): index for index, value in enumerate(row) if value not in (None, "")}
        if any(key in row_headers for key in ("name", "item", "product")) and any(key in row_headers for key in ("price", "amount")):
            header_row, headers = row_number, row_headers
            break
    if header_row is None:
        workbook.close()
        raise HTTPException(status_code=422, detail="The Pie Day menu needs Name and Price columns.")
    name_col = next(headers[key] for key in ("name", "item", "product") if key in headers)
    price_col = next(headers[key] for key in ("price", "amount") if key in headers)
    description_col = next((headers[key] for key in ("description", "details") if key in headers), None)
    available_col = next((headers[key] for key in ("available", "in stock", "active") if key in headers), None)
    items = []
    for row in sheet.iter_rows(min_row=header_row + 1, values_only=True):
        name = str(row[name_col] or "").strip() if name_col < len(row) else ""
        if not name:
            continue
        raw_price = row[price_col] if price_col < len(row) else None
        try:
            price = float(_parse_total_cell(raw_price))
        except (ValueError, TypeError):
            raise HTTPException(status_code=422, detail=f"Menu item {name!r} has an invalid price.")
        description = str(row[description_col] or "").strip() if description_col is not None and description_col < len(row) else ""
        available = _parse_pie_day_bool(row[available_col]) if available_col is not None and available_col < len(row) else True
        items.append(PieDayMenuItemInput(name=name, description=description, price=price, available=available))
    workbook.close()
    if not items:
        raise HTTPException(status_code=422, detail="The Pie Day menu workbook did not contain any items.")
    return items


@api_router.post("/pie-day/menu/preview")
async def preview_pie_day_menu(file: UploadFile = File(...)):
    filename = file.filename or "Pie Day menu.xlsx"
    items = await _parse_pie_day_menu_workbook(await file.read(), filename)
    return {"filename": filename, "items": [item.model_dump() for item in items]}


@api_router.post("/pie-day/{event_id}/menu/import")
async def import_pie_day_menu(event_id: str, file: UploadFile = File(...)):
    event = await _get_pie_day_event(event_id)
    if event.get("status") == "final_review":
        raise HTTPException(status_code=409, detail="Cancel the current Pie Day review before changing the menu.")
    if event.get("status") not in (PIE_DAY_PRE_START_STATUSES | {"active"}):
        raise HTTPException(status_code=409, detail="The Pie Day menu is closed.")
    if not str(event.get("bakery_name") or "").strip():
        raise HTTPException(status_code=422, detail="Choose a bakery before importing the Pie Day menu.")
    items = await _parse_pie_day_menu_workbook(await file.read(), file.filename or "Pie Day menu.xlsx")
    seen_names: set[str] = set()
    for item in items:
        key = _normalise_name(item.name)
        if key in seen_names:
            raise HTTPException(status_code=422, detail=f"The workbook contains duplicate menu item: {item.name}.")
        seen_names.add(key)
    version = max(1, int(event.get("menu_version", 0)) + 1)
    now = datetime.now(timezone.utc).isoformat()
    old_items = await _pie_day_menu(event_id)
    old_by_name = {_normalise_name(item.get("name")): item for item in old_items}
    new_ids: set[str] = set()
    await db.pie_day_menu_items.delete_many({"event_id": event_id})
    for item in items:
        previous = old_by_name.get(_normalise_name(item.name))
        event_item = PieDayMenuItemInput(**{**item.model_dump(), "id": previous.get("id") if previous else None})
        payload = _pie_day_item_payload(event_item, event_id, version, now, force_new_id=previous is None)
        await db.pie_day_menu_items.insert_one(payload)
        new_ids.add(payload["id"])
        if previous:
            await _apply_pie_day_menu_impact(event_id, payload["id"], previous, payload)
    for old_id, old_item in {item["id"]: item for item in old_items}.items():
        if old_id not in new_ids:
            await _apply_pie_day_menu_impact(event_id, old_id, old_item, {**old_item, "available": False}, removed=True)
    await db.pie_day_events.update_one({"id": event_id}, {"$set": {"menu_version": version, "status": "active"}})
    await _pie_day_audit(event_id, "menu_imported", {"item_count": len(items), "version": version})
    return {"event_id": event_id, "menu_version": version, "items": await _pie_day_menu(event_id)}


async def _adjust_pie_day_reservation(employee_id: str, balance_delta: Decimal, reservation_delta: Decimal) -> None:
    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found.")
    await db.employees.update_one(
        {"id": employee_id},
        {"$inc": {"balance": float(balance_delta), "pie_day_reserved": float(reservation_delta)}},
    )
    # Keep the established balance warning/blacklist rules in sync with the
    # immediately visible Pie Day charge or refund.
    await check_and_update_blacklist(employee_id)


def _pie_day_order_lines(items: List[Dict[str, Any]], menu_by_id: Dict[str, Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], Decimal]:
    lines: List[Dict[str, Any]] = []
    total = Decimal("0.00")
    quantities: Dict[str, int] = {}
    for item in items:
        quantities[item["menu_item_id"]] = quantities.get(item["menu_item_id"], 0) + int(item["quantity"])
    for item_id, quantity in quantities.items():
        menu_item = menu_by_id.get(item_id)
        if not menu_item or not menu_item.get("available", True):
            raise HTTPException(status_code=409, detail=f"Pie Day item {item_id} is unavailable.")
        price = _money(menu_item["price"])
        line_total = price * quantity
        total += line_total
        lines.append({"menu_item_id": item_id, "menu_item_name": menu_item["name"], "description": menu_item.get("description", ""), "quantity": quantity, "price_at_time": float(price), "line_total": float(line_total)})
    return lines, total


@api_router.get("/pie-day/{event_id}/orders")
async def get_pie_day_orders(event_id: str):
    await _get_pie_day_event(event_id)
    return await _pie_day_orders(event_id)


@api_router.get("/pie-day/{event_id}/orders/{employee_id}")
async def get_pie_day_employee_order(event_id: str, employee_id: str):
    await _get_pie_day_event(event_id)
    order = await db.pie_day_orders.find_one({"event_id": event_id, "employee_id": employee_id}, {"_id": 0})
    return None if order and order.get("status") == "cancelled" else order


@api_router.post("/pie-day/{event_id}/orders")
async def submit_pie_day_order(event_id: str, request: PieDayOrderRequest):
    event = await _get_pie_day_event(event_id)
    if event.get("status") != "active":
        raise HTTPException(status_code=409, detail="Pie Day ordering is not open.")
    # Match the normal ordering access checks at the point of submission so a
    # cached card cannot place a Pie Day order after its access has changed.
    await _archive_expired_temporary_employees()
    await check_and_update_blacklist(request.employee_id)
    now = datetime.now(timezone.utc).isoformat()
    with Session(engine) as session:
        _begin_immediate(session)
        event_record = session.get(PieDayEventDB, event_id)
        if event_record is None:
            raise HTTPException(status_code=404, detail="Pie Day event not found.")
        if event_record.status != "active":
            raise HTTPException(status_code=409, detail="Pie Day ordering is not open.")
        event = event_record.model_dump()
        employee_record = session.get(EmployeeDB, request.employee_id)
        if employee_record is None:
            raise HTTPException(status_code=404, detail="Employee not found.")
        if not employee_record.active:
            raise HTTPException(status_code=403, detail="This employee card is archived.")
        if employee_record.blacklisted:
            raise HTTPException(status_code=403, detail="This employee card is blacklisted.")

        menu_records = session.exec(
            select(PieDayMenuItemDB).where(PieDayMenuItemDB.event_id == event_id)
        ).all()
        menu_by_id = {item.id: item.model_dump() for item in menu_records}
        lines, total = _pie_day_order_lines([item.model_dump() for item in request.items], menu_by_id)
        existing_record = session.exec(
            select(PieDayOrderDB).where(
                PieDayOrderDB.event_id == event_id,
                PieDayOrderDB.employee_id == request.employee_id,
            )
        ).first()
        if existing_record and existing_record.status == "finalized":
            raise HTTPException(status_code=409, detail="This Pie Day order is already finalized.")
        old_total = (
            _money(existing_record.total_amount)
            if existing_record and existing_record.status != "cancelled"
            else Decimal("0.00")
        )
        order_id = existing_record.id if existing_record else str(uuid.uuid4())
        order = {
            "id": order_id,
            "event_id": event_id,
            "employee_id": request.employee_id,
            "employee_name": employee_record.display_name,
            "items": lines,
            "total_amount": float(total),
            "menu_version": int(event.get("menu_version", 0)),
            "status": "submitted",
            "submitted_at": (
                existing_record.submitted_at
                if existing_record and existing_record.status != "cancelled"
                else now
            ),
            "updated_at": now,
            "finalized_at": None,
        }
        if existing_record:
            for key, value in order.items():
                setattr(existing_record, key, value)
            session.add(existing_record)
        else:
            session.add(PieDayOrderDB(**order))
        delta = total - old_total
        if delta:
            employee_record.balance = float(_money(employee_record.balance) + delta)
            employee_record.pie_day_reserved = float(_money(employee_record.pie_day_reserved) + delta)
            session.add(employee_record)
        session.commit()
    await check_and_update_blacklist(request.employee_id)
    await _pie_day_audit(event_id, "order_submitted", {"order_id": order["id"], "employee_id": request.employee_id, "total": float(total)}, actor=request.employee_id)
    return order


@api_router.put("/pie-day/{event_id}/orders/{order_id}")
async def edit_pie_day_order(event_id: str, order_id: str, request: PieDayOrderRequest):
    order = await db.pie_day_orders.find_one({"id": order_id, "event_id": event_id}, {"_id": 0})
    if not order:
        raise HTTPException(status_code=404, detail="Pie Day order not found.")
    if request.employee_id != order["employee_id"]:
        raise HTTPException(status_code=409, detail="An order cannot be moved to another employee.")
    return await submit_pie_day_order(event_id, request)


@api_router.delete("/pie-day/{event_id}/orders/{order_id}")
async def cancel_pie_day_order(event_id: str, order_id: str):
    now = datetime.now(timezone.utc).isoformat()
    with Session(engine) as session:
        _begin_immediate(session)
        event_record = session.get(PieDayEventDB, event_id)
        if event_record is None:
            raise HTTPException(status_code=404, detail="Pie Day event not found.")
        if event_record.status != "active":
            raise HTTPException(status_code=409, detail="Pie Day ordering is closed.")
        order_record = session.get(PieDayOrderDB, order_id)
        if order_record is None or order_record.event_id != event_id:
            raise HTTPException(status_code=404, detail="Pie Day order not found.")
        if order_record.status == "cancelled":
            return order_record.model_dump()
        employee = session.get(EmployeeDB, order_record.employee_id)
        if employee is None:
            raise HTTPException(status_code=404, detail="Employee not found.")
        amount = _money(order_record.total_amount)
        employee.balance = float(_money(employee.balance) - amount)
        employee.pie_day_reserved = max(0.0, float(_money(employee.pie_day_reserved) - amount))
        order_record.status = "cancelled"
        order_record.updated_at = now
        session.add(employee)
        session.add(order_record)
        session.add(PieDayAuditDB(id=str(uuid.uuid4()), event_id=event_id, action="order_cancelled", actor=order_record.employee_id, details={"order_id": order_id, "amount": float(amount)}, created_at=now))
        session.commit()
        result = order_record.model_dump()
        cancelled_employee_id = order_record.employee_id
    await check_and_update_blacklist(cancelled_employee_id)
    return result


def _create_pie_day_workbook(event: Dict[str, Any], orders: List[Dict[str, Any]], item_totals: List[Dict[str, Any]], employee_totals: List[Dict[str, Any]], draft: bool = False) -> bytes:
    workbook = Workbook()
    order_sheet = workbook.active
    order_sheet.title = "Pie Day Orders"
    order_sheet.sheet_view.showGridLines = False
    title = ("DRAFT – Pie Day Review" if draft else "Final Pie Day Order")
    order_sheet.append([title])
    order_sheet.append(["Bakery", event.get("bakery_name", "")])
    order_sheet.append(["Event date", event.get("event_date", "")])
    order_sheet.append([])
    order_sheet.append(["Employee", "Item", "Quantity", "Unit Price", "Line Total", "Status"])
    for cell in order_sheet[5]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="0F766E")
    for order in orders:
        for line in order.get("items", []):
            order_sheet.append([order.get("employee_name", ""), line.get("menu_item_name", ""), line.get("quantity", 0), line.get("price_at_time", 0), line.get("line_total", 0), order.get("status", "submitted")])
    totals_sheet = workbook.create_sheet("Pie Day Totals")
    totals_sheet.append(["Item", "Quantity", "Total"])
    for cell in totals_sheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="334155")
    for row in item_totals:
        totals_sheet.append([row["item_name"], row["quantity"], row["total"]])
    totals_sheet.append([])
    totals_sheet.append(["Employee", "Total"])
    for row in employee_totals:
        totals_sheet.append([row["employee_name"], row["total"]])
    for sheet in workbook.worksheets:
        for column in range(1, sheet.max_column + 1):
            sheet.column_dimensions[get_column_letter(column)].width = 22
        for row in sheet.iter_rows():
            for cell in row:
                if cell.column in (4, 5) or (sheet.title == "Pie Day Totals" and cell.column == 3):
                    cell.number_format = '$#,##0.00'
    output = io.BytesIO()
    workbook.save(output)
    return output.getvalue()


def _pie_day_review_data(event: Dict[str, Any], orders: List[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], Decimal]:
    item_rows: Dict[str, Dict[str, Any]] = {}
    employee_rows: Dict[str, Dict[str, Any]] = {}
    gross = Decimal("0.00")
    for order in orders:
        if order.get("status") == "cancelled":
            continue
        employee_rows.setdefault(order["employee_id"], {"employee_id": order["employee_id"], "employee_name": order["employee_name"], "total": 0.0})
        employee_rows[order["employee_id"]]["total"] = float(_money(employee_rows[order["employee_id"]]["total"]) + _money(order.get("total_amount", 0)))
        gross += _money(order.get("total_amount", 0))
        for line in order.get("items", []):
            row = item_rows.setdefault(line["menu_item_id"], {"menu_item_id": line["menu_item_id"], "item_name": line["menu_item_name"], "quantity": 0, "total": 0.0})
            row["quantity"] += int(line.get("quantity", 0))
            row["total"] = float(_money(row["total"]) + _money(line.get("line_total", 0)))
    return sorted(item_rows.values(), key=lambda row: row["item_name"].casefold()), sorted(employee_rows.values(), key=lambda row: row["employee_name"].casefold()), gross


@api_router.post("/pie-day/{event_id}/review/generate")
async def generate_pie_day_review(event_id: str):
    now = datetime.now(timezone.utc).isoformat()
    with Session(engine) as session:
        _begin_immediate(session)
        event_record = session.get(PieDayEventDB, event_id)
        if event_record is None:
            raise HTTPException(status_code=404, detail="Pie Day event not found.")
        if event_record.status not in {"active", "final_review"}:
            raise HTTPException(status_code=409, detail="Pie Day review is unavailable in this state.")
        event = event_record.model_dump()
        orders = [order.model_dump() for order in session.exec(select(PieDayOrderDB).where(PieDayOrderDB.event_id == event_id)).all()]
        active_orders = [order for order in orders if order.get("status") != "cancelled"]
        item_totals, employee_totals, gross = _pie_day_review_data(event, active_orders)
        event_record.review_generated_at = now
        event_record.status = "final_review"
        session.add(event_record)
        session.add(PieDayAuditDB(id=str(uuid.uuid4()), event_id=event_id, action="review_generated", actor="committee", details={"gross_total": float(gross), "order_count": len(active_orders)}, created_at=now))
        session.commit()
    review = {
        "bakery": event.get("bakery_name", ""),
        "orders": active_orders,
        "item_totals": item_totals,
        "employee_totals": employee_totals,
        "gross_total": float(gross),
        "order_count": len(active_orders),
        "aggregate_snapshot": {
            "item_totals": item_totals,
            "employee_totals": employee_totals,
            "gross_total": float(gross),
            "order_count": len(active_orders),
        },
        "individual_snapshot": active_orders,
    }
    return {
        "event_id": event_id,
        "status": "final_review",
        "review_ready": True,
        "review": review,
        "aggregate_snapshot": review["aggregate_snapshot"],
        "individual_snapshot": active_orders,
    }


@api_router.post("/pie-day/{event_id}/review/cancel")
async def cancel_pie_day_review(event_id: str):
    with Session(engine) as session:
        _begin_immediate(session)
        event_record = session.get(PieDayEventDB, event_id)
        if event_record is None:
            raise HTTPException(status_code=404, detail="Pie Day event not found.")
        if event_record.status != "final_review":
            raise HTTPException(status_code=409, detail="Only an open Pie Day review can be cancelled.")
        event_record.status = "active"
        session.add(event_record)
        session.add(PieDayAuditDB(id=str(uuid.uuid4()), event_id=event_id, action="review_cancelled", actor="committee", details={}, created_at=datetime.now(timezone.utc).isoformat()))
        session.commit()
    return await _pie_day_payload(await _get_pie_day_event(event_id))


@api_router.post("/pie-day/{event_id}/finalize")
async def finalize_pie_day(event_id: str):
    now = datetime.now(timezone.utc).isoformat()
    with Session(engine) as session:
        _begin_immediate(session)
        event_record = session.get(PieDayEventDB, event_id)
        if event_record is None:
            raise HTTPException(status_code=404, detail="Pie Day event not found.")
        if event_record.status != "final_review":
            raise HTTPException(status_code=409, detail="Generate the Pie Day review before finalizing the event.")
        menu_records = session.exec(select(PieDayMenuItemDB).where(PieDayMenuItemDB.event_id == event_id)).all()
        orders = [order.model_dump() for order in session.exec(select(PieDayOrderDB).where(PieDayOrderDB.event_id == event_id)).all()]
        unresolved = [order for order in orders if order.get("status") not in {"submitted", "cancelled"}]
        if unresolved:
            names = ", ".join(sorted({order.get("employee_name", "") for order in unresolved}))
            raise HTTPException(status_code=409, detail=f"Update or reconfirm these Pie Day orders before finalizing: {names}.")
        employee_records = {employee.id: employee for employee in session.exec(select(EmployeeDB)).all()}
        for order in orders:
            if order.get("status") == "cancelled":
                continue
            if order.get("employee_id") not in employee_records:
                raise HTTPException(status_code=409, detail=f"Employee {order.get('employee_name', '')} no longer exists.")
        item_totals, employee_totals, gross = _pie_day_review_data(event_record.model_dump(), orders)
        order_snapshot = []
        for order in orders:
            if order.get("status") == "cancelled":
                continue
            snapshot = dict(order)
            snapshot["status"] = "finalized"
            snapshot["finalized_at"] = now
            order_snapshot.append(snapshot)
        for order in orders:
            if order.get("status") == "cancelled":
                continue
            order_record = session.get(PieDayOrderDB, order["id"])
            order_record.status = "finalized"
            order_record.finalized_at = now
            order_record.updated_at = now
            session.add(order_record)
            employee = employee_records[order["employee_id"]]
            employee.pie_day_reserved = max(0.0, float(_money(employee.pie_day_reserved) - _money(order.get("total_amount", 0))))
            session.add(employee)
            if _money(order.get("total_amount", 0)) > 0:
                session.add(PieDayLedgerEntryDB(
                    id=str(uuid.uuid4()), event_id=event_id, order_id=order["id"], employee_id=order["employee_id"], employee_name=order["employee_name"], entry_type="charge", amount=float(_money(order["total_amount"])), lines=order.get("items", []), created_at=now,
                ))
        event_record.status = "finalized"
        event_record.finalized_at = now
        event_record.menu_snapshot = [item.model_dump() for item in menu_records]
        event_record.order_snapshot = order_snapshot
        event_record.item_totals_snapshot = item_totals
        event_record.employee_totals_snapshot = employee_totals
        # Keep the legacy workbook columns for old records and compatibility
        # reads, but do not create a new Pie Day workbook.  The immutable JSON
        # snapshots above are now the review/finalization record.
        event_record.final_workbook = None
        event_record.final_workbook_filename = None
        session.add(event_record)
        session.add(PieDayAuditDB(id=str(uuid.uuid4()), event_id=event_id, action="finalized", actor="committee", details={"gross_total": float(gross), "order_count": len(order_snapshot)}, created_at=now))
        session.commit()
    return await _pie_day_payload(await _get_pie_day_event(event_id))


@api_router.get("/pie-day/{event_id}/final")
async def download_pie_day_final(event_id: str):
    event = await _get_pie_day_event(event_id)
    if event.get("status") != "finalized" or not event.get("final_workbook"):
        raise HTTPException(status_code=404, detail="This Pie Day event has no final workbook yet.")
    return StreamingResponse(io.BytesIO(event["final_workbook"]), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": f'attachment; filename="{event["final_workbook_filename"]}"'})


@api_router.post("/pie-day/{event_id}/refunds")
async def create_pie_day_refund(event_id: str, request: PieDayRefundRequest):
    amount = _money(request.amount)
    if amount <= Decimal("0.00"):
        raise HTTPException(status_code=422, detail="Refund must be at least $0.01.")
    reason = request.reason.strip()
    now = datetime.now(timezone.utc).isoformat()
    with Session(engine) as session:
        _begin_immediate(session)
        event_record = session.get(PieDayEventDB, event_id)
        if event_record is None:
            raise HTTPException(status_code=404, detail="Pie Day event not found.")
        if event_record.status != "finalized":
            raise HTTPException(status_code=409, detail="Refunds can only be recorded after Pie Day is finalized.")
        entries = session.exec(select(PieDayLedgerEntryDB).where(PieDayLedgerEntryDB.event_id == event_id, PieDayLedgerEntryDB.entry_type == "charge")).all()
        candidates = [entry for entry in entries if entry.employee_id == request.employee_id and (not request.original_ledger_entry_id or entry.id == request.original_ledger_entry_id) and (not request.order_id or entry.order_id == request.order_id)]
        if not candidates:
            raise HTTPException(status_code=404, detail="No matching Pie Day charge was found.")
        if len(candidates) > 1 and not request.original_ledger_entry_id and not request.order_id:
            raise HTTPException(status_code=409, detail="More than one Pie Day charge matches this employee. Select the original order or ledger entry.")
        original = candidates[0]
        previous_refunds = session.exec(select(PieDayLedgerEntryDB).where(PieDayLedgerEntryDB.original_entry_id == original.id, PieDayLedgerEntryDB.entry_type == "refund")).all()
        refunded = sum((_money(entry.amount) for entry in previous_refunds), Decimal("0.00"))
        remaining = _money(original.amount) + refunded
        if amount > remaining:
            raise HTTPException(status_code=422, detail=f"Refund exceeds the remaining refundable amount of ${remaining:.2f}.")
        employee = session.get(EmployeeDB, original.employee_id)
        if employee is None:
            raise HTTPException(status_code=404, detail="Employee not found.")
        ledger_id = str(uuid.uuid4())
        refund_id = str(uuid.uuid4())
        refund_record = PieDayRefundDB(id=refund_id, event_id=event_id, original_ledger_entry_id=original.id, ledger_entry_id=ledger_id, employee_id=original.employee_id, employee_name=original.employee_name, amount=float(amount), reason=reason, created_at=now)
        entry_record = PieDayLedgerEntryDB(id=ledger_id, event_id=event_id, order_id=original.order_id, employee_id=original.employee_id, employee_name=original.employee_name, entry_type="refund", amount=float(-amount), lines=[], original_entry_id=original.id, reason=reason, created_at=now, exported=False, exported_cycle_id=None)
        balance_before = _money(employee.balance)
        balance_after = balance_before - amount
        employee.balance = float(balance_after)
        session.add(employee)
        session.add(entry_record)
        session.add(refund_record)
        session.add(PieDayAuditDB(id=str(uuid.uuid4()), event_id=event_id, action="refund_created", actor="committee", details={"ledger_entry_id": ledger_id, "amount": float(amount), "reason": reason, "balance_before": float(balance_before), "balance_after": float(balance_after)}, created_at=now))
        # Capture response payloads before commit expires SQLModel instances.
        # Returning a model after the session closes can otherwise trigger a
        # detached-instance refresh in the API response path.
        refund = refund_record.model_dump()
        entry = entry_record.model_dump()
        session.commit()
    # The refund ledger and employee balance are committed above. Blacklist
    # reconciliation is ancillary; a transient failure here must not turn a
    # successful refund into an HTTP failure or make staff submit it twice.
    try:
        await check_and_update_blacklist(entry["employee_id"])
    except Exception:  # pragma: no cover - exercised by integration failures
        logging.getLogger(__name__).exception("Pie Day refund blacklist reconciliation failed")
    credit_preview = {
        "employee_id": entry["employee_id"],
        "employee_name": entry["employee_name"],
        "amount": float(amount),
        "label": "Pie Day refund credit",
        "balance_before": float(balance_before),
        "balance_after": float(balance_after),
    }
    return {
        "refund": refund,
        "ledger_entry": entry,
        "remaining_refundable": float(remaining - amount),
        "balance_before": float(balance_before),
        "balance_after": float(balance_after),
        "committed_balance_before": float(balance_before),
        "committed_balance_after": float(balance_after),
        "credit_preview": credit_preview,
    }


@api_router.post("/pie-day/{event_id}/orders/{order_id}/adjustments")
async def adjust_pie_day_order(event_id: str, order_id: str, request: PieDayOrderAdjustmentRequest):
    """Correct one finalized Pie Day order with an append-only signed entry.

    Committee staff submit the complete corrected quantity/price state.  The
    server compares it with the current effective state, applies the signed
    difference to the employee balance, and retains the original charge and
    snapshot unchanged.
    """
    reason = request.reason.strip()
    if not reason:
        raise HTTPException(status_code=422, detail="Enter a reason for the order correction.")
    requested_by_id = {line.menu_item_id: line for line in request.lines}
    if len(requested_by_id) != len(request.lines):
        raise HTTPException(status_code=422, detail="Each Pie Day item can appear only once in a correction.")
    with Session(engine) as session:
        _begin_immediate(session)
        existing = session.get(PieDayLedgerEntryDB, request.request_id)
        if existing is not None:
            if existing.event_id != event_id or existing.order_id != order_id or existing.entry_type != "adjustment":
                raise HTTPException(status_code=409, detail="This correction request ID has already been used.")
            return {
                "idempotent": True,
                "adjustment": existing.model_dump(),
                "ledger_entry": existing.model_dump(),
                "delta": float(_money(existing.amount)),
                "balance_after": float(_money(session.get(EmployeeDB, existing.employee_id).balance)),
            }
        event_record = session.get(PieDayEventDB, event_id)
        if event_record is None:
            raise HTTPException(status_code=404, detail="Pie Day event not found.")
        if event_record.status != "finalized":
            raise HTTPException(status_code=409, detail="Only finalized Pie Day orders can be corrected.")

        event_entries = session.exec(select(PieDayLedgerEntryDB).where(PieDayLedgerEntryDB.event_id == event_id)).all()
        finalized_events = session.exec(
            select(PieDayEventDB).where(PieDayEventDB.status == "finalized").order_by(PieDayEventDB.finalized_at.desc())
        ).all()
        if finalized_events and finalized_events[0].id != event_id and any(entry.exported for entry in event_entries):
            raise HTTPException(status_code=409, detail="Only the latest unfrozen Pie Day order can be corrected.")
        charge_candidates = [
            entry for entry in event_entries
            if entry.entry_type == "charge" and entry.order_id == order_id
        ]
        if len(charge_candidates) != 1:
            raise HTTPException(status_code=404, detail="No single finalized Pie Day charge was found for this order.")
        original = charge_candidates[0]
        original_employee_id = original.employee_id
        original_employee_name = original.employee_name
        original_lines = [dict(line) for line in (original.lines or [])]
        original_by_id = {
            str(line.get("menu_item_id") or line.get("item_id") or ""): line
            for line in original_lines
        }
        if not original_by_id or "" in original_by_id:
            raise HTTPException(status_code=409, detail="This finalized order has no correctable item details.")
        if set(requested_by_id) != set(original_by_id):
            raise HTTPException(status_code=422, detail="Include every originally ordered Pie Day item exactly once.")
        linked_entries = [entry for entry in event_entries if entry.original_entry_id == original.id]
        current_lines = original_lines
        for entry in sorted(linked_entries, key=lambda row: row.created_at or ""):
            if entry.entry_type == "adjustment" and entry.lines:
                current_lines = [dict(line) for line in entry.lines]
        current_total = _money(original.amount) + sum(
            (_money(entry.amount) for entry in linked_entries), Decimal("0.00")
        )
        corrected_lines: List[Dict[str, Any]] = []
        corrected_total = Decimal("0.00")
        for menu_item_id, requested_line in requested_by_id.items():
            original_line = original_by_id[menu_item_id]
            quantity = int(requested_line.quantity)
            original_quantity = int(original_line.get("quantity", 0))
            if quantity > original_quantity:
                raise HTTPException(status_code=422, detail="A correction cannot add more units than were originally ordered.")
            unit_price = _money(requested_line.unit_price)
            line_total = _money(unit_price * quantity)
            corrected_lines.append({
                "menu_item_id": menu_item_id,
                "menu_item_name": original_line.get("menu_item_name") or original_line.get("item_name") or "Pie Day item",
                "quantity": quantity,
                "price_at_time": float(unit_price),
                "unit_price": float(unit_price),
                "line_total": float(line_total),
            })
            corrected_total += line_total
        delta = _money(corrected_total - current_total)
        if delta == Decimal("0.00"):
            raise HTTPException(status_code=422, detail="The corrected order total is unchanged.")
        employee = session.get(EmployeeDB, original_employee_id)
        if employee is None:
            raise HTTPException(status_code=404, detail="Employee not found.")
        now = datetime.now(timezone.utc).isoformat()
        balance_before = _money(employee.balance)
        balance_after = balance_before + delta
        adjustment = PieDayLedgerEntryDB(
            id=request.request_id,
            event_id=event_id,
            order_id=order_id,
            employee_id=original_employee_id,
            employee_name=original_employee_name,
            entry_type="adjustment",
            amount=float(delta),
            lines=corrected_lines,
            original_entry_id=original.id,
            reason=reason,
            created_at=now,
            exported=False,
            exported_cycle_id=None,
        )
        employee.balance = float(balance_after)
        session.add(employee)
        session.add(adjustment)
        refund_record = None
        if delta < Decimal("0.00"):
            refund_record = PieDayRefundDB(
                id=str(uuid.uuid4()), event_id=event_id, original_ledger_entry_id=original.id,
                ledger_entry_id=adjustment.id, employee_id=original_employee_id,
                employee_name=original_employee_name, amount=float(-delta), reason=reason, created_at=now,
            )
            session.add(refund_record)
        session.add(PieDayAuditDB(
            id=str(uuid.uuid4()), event_id=event_id, action="order_adjusted", actor="committee",
            details={
                "order_id": order_id, "ledger_entry_id": adjustment.id, "reason": reason,
                "current_total": float(current_total), "corrected_total": float(corrected_total),
                "delta": float(delta), "balance_before": float(balance_before), "balance_after": float(balance_after),
            }, created_at=now,
        ))
        # Capture the payload while the adjustment is still session-bound;
        # SQLAlchemy expires instances on commit and a later model_dump()
        # would attempt to refresh a detached object.
        adjustment_payload = adjustment.model_dump()
        refund_payload = refund_record.model_dump() if refund_record else None
        session.commit()
    try:
        await check_and_update_blacklist(original_employee_id)
    except Exception:  # pragma: no cover - ancillary reconciliation
        logging.getLogger(__name__).exception("Pie Day order correction blacklist reconciliation failed")
    amount = abs(delta)
    return {
        "idempotent": False,
        "adjustment": adjustment_payload,
        "ledger_entry": adjustment_payload,
        "refund": refund_payload,
        "adjustment_type": "refund" if delta < Decimal("0.00") else "additional_charge",
        "amount": float(amount),
        "delta": float(delta),
        "current_total": float(current_total),
        "corrected_total": float(corrected_total),
        "balance_before": float(balance_before),
        "balance_after": float(balance_after),
        "credit_preview": {
            "employee_id": original_employee_id,
            "employee_name": original_employee_name,
            "amount": float(amount),
            "label": "Pie Day refund credit" if delta < Decimal("0.00") else "Pie Day additional charge",
            "balance_before": float(balance_before),
            "balance_after": float(balance_after),
        },
    }


async def _restart_pie_day(event_id: str, request: Optional[PieDayCreateEventRequest] = None):
    event = await _get_pie_day_event(event_id)
    if event.get("status") == "cancelled":
        raise HTTPException(status_code=409, detail="This Pie Day event is already cancelled.")
    if event.get("status") == "finalized":
        raise HTTPException(status_code=409, detail="A finalized Pie Day event is historical and cannot be restarted.")
    if event.get("status") in (PIE_DAY_PRE_START_STATUSES | {"active", "final_review"}):
        orders = await _pie_day_orders(event_id)
        for order in orders:
            if order.get("status") not in {"cancelled", "finalized"} and _money(order.get("total_amount", 0)):
                await _adjust_pie_day_reservation(order["employee_id"], -_money(order["total_amount"]), -_money(order["total_amount"]))
        await db.pie_day_events.update_one({"id": event_id}, {"$set": {"status": "cancelled"}})
        for order in orders:
            if order.get("status") not in {"cancelled", "finalized"}:
                await db.pie_day_orders.update_one(
                    {"id": order["id"]},
                    {"$set": {"status": "cancelled", "updated_at": datetime.now(timezone.utc).isoformat()}},
                )
    source_items = await _pie_day_menu(event_id)
    has_restart_values = bool(request and (
        request.event_date or request.bakery_id or request.bakery_name.strip() or
        request.bakery_phone.strip() or request.bakery_address.strip() or request.menu_items
    ))
    create_request = request if has_restart_values else PieDayCreateEventRequest(
        event_date=event.get("event_date"), bakery_id=event.get("bakery_id"),
        bakery_name=event.get("bakery_name", ""), bakery_phone=event.get("bakery_phone", ""),
        bakery_address=event.get("bakery_address", ""),
        menu_items=[PieDayMenuItemInput(id=item["id"], name=item["name"], description=item.get("description", ""), price=item["price"], available=item.get("available", True)) for item in source_items],
    )
    replacement = await _create_pie_day_event(create_request, "not_started")
    await db.pie_day_events.update_one({"id": replacement["id"]}, {"$set": {"restarted_from_event_id": event_id}})
    await _pie_day_audit(event_id, "restarted", {"replacement_event_id": replacement["id"]})
    return await _pie_day_payload(await _get_pie_day_event(replacement["id"]))


@api_router.post("/pie-day/{event_id}/restart")
async def restart_pie_day(event_id: str, request: Optional[PieDayCreateEventRequest] = None):
    # Restart releases reservations and creates the replacement event.  Keep it
    # serialized with event start so two committee clicks cannot both replace
    # the same event or leave two open events behind.
    async with PIE_DAY_START_LOCK:
        return await _restart_pie_day(event_id, request)

# =====================
# BILLING CYCLES
# =====================

TICK_PRICES = tuple(Decimal(value) for value in (
    "0.50", "1.00", "1.50", "2.00", "2.50", "3.00", "3.50", "4.00", "4.50"
))
TICK_HEADERS = [f"${price:.2f}" for price in TICK_PRICES]


def _parse_iso_datetime(value: str) -> datetime:
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (TypeError, ValueError) as error:
        raise HTTPException(status_code=422, detail=f"Invalid billing date: {value}") from error
    return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed.astimezone(timezone.utc)


def _to_money(value: Any) -> Decimal:
    try:
        return Decimal(str(value)).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError, TypeError) as error:
        raise ValueError(f"{value!r} is not a valid money value") from error


def _parse_total_cell(value: Any) -> Decimal:
    if isinstance(value, bool) or value is None:
        raise ValueError("TOTAL is blank or not numeric")
    if isinstance(value, (int, float, Decimal)):
        return _to_money(value)

    text_value = str(value).strip()
    if not text_value:
        raise ValueError("TOTAL is blank or not numeric")
    negative = text_value.startswith("(") and text_value.endswith(")")
    cleaned = text_value.replace("$", "").replace(",", "").replace(" ", "")
    if negative:
        cleaned = f"-{cleaned[1:-1]}"
    return _to_money(cleaned)


def _safe_cycle_filename(start_date: str, end_date: str) -> str:
    return f"Joe Cabinet Tick Transfer - {start_date} to {end_date}.xlsx"


def _safe_download_filename(filename: Optional[str], fallback: str) -> str:
    """Return an ASCII Content-Disposition filename with a workbook extension."""
    fallback_path = Path(fallback)
    fallback_extension = fallback_path.suffix.lower()
    if fallback_extension not in {".xlsx", ".xlsm"}:
        fallback_extension = ".xlsx"

    raw_filename = Path(str(filename or "")).name
    raw_suffix = Path(raw_filename).suffix.lower()
    extension = raw_suffix if raw_suffix in {".xlsx", ".xlsm"} else fallback_extension
    stem = raw_filename[:-len(Path(raw_filename).suffix)] if Path(raw_filename).suffix else raw_filename
    stem = unicodedata.normalize("NFKD", stem).encode("ascii", "ignore").decode("ascii")
    stem = re.sub(r"[^A-Za-z0-9._ -]+", "_", stem)
    stem = re.sub(r"[ _]+", " ", stem).strip(" .")
    if not stem:
        stem = fallback_path.stem
    return f"{stem}{extension}"


def _serialize_cycle(cycle: Dict[str, Any]) -> Dict[str, Any]:
    """Return a cycle record without the binary snapshots stored in SQLite."""
    return {
        "id": cycle["id"],
        "cycle_name": cycle["cycle_name"],
        "start_date": cycle["start_date"],
        "end_date": cycle["end_date"],
        "frozen_at": cycle["frozen_at"],
        "status": cycle["status"],
        "total_orders": cycle["total_orders"],
        "total_amount": cycle["total_amount"],
        "beer_shout_settlement_count": len(cycle.get("beer_shout_settlement_ids", [])),
        "beer_shout_settlement_amount": float(sum(
            (_to_money(row.get("settlement_amount", 0)) for row in cycle.get("beer_shout_settlement_snapshot", [])),
            Decimal("0.00"),
        )),
        "pie_day_ledger_entry_count": len(cycle.get("pie_day_ledger_entry_ids", [])),
        "pie_day_billing_amount": float(sum(
            (_money(row.get("amount", 0)) for row in cycle.get("pie_day_billing_snapshot", [])),
            Decimal("0.00"),
        )),
        "merch_purchase_count": len(cycle.get("merch_purchase_ids", [])),
        "merch_billing_amount": float(sum(
            (_money(row.get("amount", 0)) for row in cycle.get("merch_billing_snapshot", [])),
            Decimal("0.00"),
        )),
        "employee_count": len(cycle.get("employee_snapshot", [])),
        "transfer_filename": cycle["transfer_filename"],
        "final_bills_filename": cycle.get("final_bills_filename"),
        "reconciled_at": cycle.get("reconciled_at"),
        "final_total_count": len(cycle.get("final_totals", [])),
        "removed_from_print_bills_count": len(cycle.get("removed_from_print_bills", [])),
    }


async def _frozen_cycle() -> Optional[Dict[str, Any]]:
    cycles = await db.billing_cycles.find({"status": "frozen"}, {"_id": 0}).to_list(10)
    if not cycles:
        return None
    return max(cycles, key=lambda cycle: _parse_iso_datetime(cycle["frozen_at"]))


def _billing_period_date(value: Optional[str], field_name: str) -> Optional[str]:
    """Validate an editable billing-period date without changing which orders are frozen."""
    if value is None or not str(value).strip():
        return None
    try:
        return date.fromisoformat(str(value).strip()).isoformat()
    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=f"Enter a valid {field_name} date.",
        ) from exc


def _billing_period_from_records(
    open_orders: List[Dict[str, Any]],
    completed_cycles: List[Dict[str, Any]],
) -> Tuple[str, str]:
    """Calculate billing labels from records already selected by the caller."""
    today = datetime.now().astimezone().date()
    if completed_cycles:
        latest_cycle = max(
            completed_cycles,
            key=lambda cycle: _parse_iso_datetime(cycle["frozen_at"]),
        )
        last_freeze_date = _parse_iso_datetime(latest_cycle["frozen_at"]).astimezone().date()
        return last_freeze_date.isoformat(), today.isoformat()
    if open_orders:
        earliest_order = min(
            _parse_iso_datetime(order["order_date"]).date() for order in open_orders
        )
        return earliest_order.isoformat(), today.isoformat()
    return (today - timedelta(days=13)).isoformat(), today.isoformat()


async def _default_billing_period(open_orders: List[Dict[str, Any]]) -> Tuple[str, str]:
    """Use the last freeze as the next period's starting point, not a fixed fortnight."""
    completed_cycles = await db.billing_cycles.find({}, {"_id": 0}).to_list(1000)
    return _billing_period_from_records(open_orders, completed_cycles)


def _build_tick_transfer_data(
    orders: List[Dict[str, Any]],
    employees: List[Dict[str, Any]],
    shout_order_ids: set[str],
    pie_day_entries: Optional[List[Dict[str, Any]]] = None,
    merch_purchases: Optional[List[Dict[str, Any]]] = None,
) -> Tuple[Dict[str, Dict[str, Any]], List[Dict[str, Any]]]:
    """Build a full, alphabetised Joe Cabinet tick block and immutable order audit."""
    employee_billing: Dict[str, Dict[str, Any]] = {}
    order_snapshot: List[Dict[str, Any]] = []
    missing_employees: List[str] = []
    unsupported_items: List[str] = []
    invalid_price_items: List[str] = []

    def add_employee_row(employee: Dict[str, Any]) -> Dict[str, Any]:
        """Add a zero-tick row once so it aligns with Joe Bill Manager's name list."""
        employee_id = employee["id"]
        if employee_id not in employee_billing:
            employee_billing[employee_id] = {
                "employee_id": employee_id,
                "service_number": employee.get("service_number", ""),
                "employee_name": employee["display_name"],
                "order_total": Decimal("0.00"),
                "ticks": {price: 0 for price in TICK_PRICES},
                "pie_day_total": Decimal("0.00"),
                "merch_total": Decimal("0.00"),
            }
        return employee_billing[employee_id]

    # Include every active person, even if they have no purchase this cycle.
    # Joe Bill Manager uses an alphabetical, one-row-per-person tick table, so
    # this makes columns $0.50–$4.50 safe to copy and paste as a single block.
    employees_by_id = {employee["id"]: employee for employee in employees}
    for employee in employees:
        if employee.get("active", True):
            add_employee_row(employee)

    for order in orders:
        employee_id = order["employee_id"]
        employee = employees_by_id.get(employee_id)
        if not employee:
            missing_employees.append(order.get("employee_name", employee_id))
            continue

        # An inactive person with a waiting order still needs their purchase
        # transferred and reconciled; otherwise zero-tick inactive people are
        # intentionally omitted from the paste-ready block.
        billing_row = add_employee_row(employee)
        order_total = _to_money(order.get("total_amount", 0))
        billing_row["order_total"] += order_total
        # Shout-funded orders keep their recipient and stock history, but their
        # value is exported only through the Beer Shouts settlement sheet.
        if order["id"] in shout_order_ids:
            continue
        recorded_line_total = Decimal("0.00")
        has_free_line = False
        for item in order.get("items", []):
            raw_price = item.get("price_at_time")
            try:
                price = _to_money(raw_price)
                raw_price_decimal = Decimal(str(raw_price))
            except (InvalidOperation, TypeError, ValueError):
                raw_price_label = "missing" if raw_price is None else str(raw_price)
                invalid_price_items.append(
                    f"{item.get('menu_item_name', 'Unnamed item')} ({raw_price_label})"
                )
                continue
            quantity = item.get("quantity", 0)
            explicitly_free = raw_price_decimal == Decimal("0")
            recorded_line_total += price * quantity
            tick_price = price
            tick_quantity = quantity
            if explicitly_free:
                has_free_line = True
                tick_price = Decimal("0.00")
                tick_quantity = 0
            elif price == Decimal("5.00"):
                tick_price = Decimal("2.50")
                tick_quantity = quantity * 2
            elif price not in TICK_PRICES:
                unsupported_items.append(
                    f"{item.get('menu_item_name', 'Unnamed item')} (${format(raw_price_decimal, 'f')})"
                )
                continue

            if not explicitly_free:
                billing_row["ticks"][tick_price] += tick_quantity
            order_snapshot.append({
                "order_date": order["order_date"],
                "service_number": billing_row["service_number"],
                "employee_name": billing_row["employee_name"],
                "item_name": item.get("menu_item_name", ""),
                "unit_price": float(price),
                "quantity": quantity,
                "tick_price": float(tick_price),
                "tick_quantity": tick_quantity,
                "line_total": float(price * quantity),
            })

        if has_free_line and recorded_line_total != order_total:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Cannot freeze: order {order['id']} recorded line amounts "
                    f"${recorded_line_total:.2f} do not match the recorded total "
                    f"${order_total:.2f}. Check the original order."
                ),
            )

    # Pie Day is a currency ledger, not a tick conversion. Keep it in a
    # dedicated workbook column and include employees who have only a charge
    # or refund in the frozen cycle.
    for entry in pie_day_entries or []:
        employee_id = entry["employee_id"]
        employee = employees_by_id.get(employee_id)
        if not employee:
            missing_employees.append(entry.get("employee_name", employee_id))
            continue
        billing_row = add_employee_row(employee)
        billing_row["pie_day_total"] += _money(entry.get("amount", 0))

    for purchase in merch_purchases or []:
        employee_id = purchase["employee_id"]
        employee = employees_by_id.get(employee_id)
        if not employee:
            missing_employees.append(purchase.get("employee_name", employee_id))
            continue
        billing_row = add_employee_row(employee)
        billing_row["merch_total"] += _money(purchase.get("total_amount", 0))

    if missing_employees:
        names = ", ".join(sorted(set(missing_employees)))
        raise HTTPException(
            status_code=409,
            detail=f"Cannot freeze this cycle because these ordered employees no longer exist: {names}.",
        )
    if invalid_price_items:
        items = ", ".join(sorted(set(invalid_price_items)))
        raise HTTPException(
            status_code=422,
            detail=f"Cannot freeze: missing or invalid recorded prices: {items}. Check the original orders.",
        )
    if unsupported_items:
        items = ", ".join(sorted(set(unsupported_items)))
        raise HTTPException(
            status_code=422,
            detail=(
                "Recorded prices must be $0.50–$5.00 in $0.50 steps; free ($0.00) is supported separately: "
                f"{items}. Check the original orders. Changing the menu won’t change recorded prices."
            ),
        )

    duplicate_names = {}
    for billing_row in employee_billing.values():
        duplicate_names.setdefault(_normalise_name(billing_row["employee_name"]), []).append(
            billing_row["employee_name"]
        )
    clashes = [names[0] for names in duplicate_names.values() if len(names) > 1]
    if clashes:
        raise HTTPException(
            status_code=409,
            detail=(
                "Cannot freeze a cycle with duplicate employee names because Print BILLS imports "
                f"by name. Rename these employees first: {', '.join(sorted(clashes))}."
            ),
        )

    return employee_billing, order_snapshot


async def _billing_transfer_employees() -> List[Dict[str, Any]]:
    """Read the complete local roster without invoking the side-effecting employee route."""
    return await db.employees.find({}, {"_id": 0}).to_list()


async def _billing_transfer_shout_order_ids(orders: List[Dict[str, Any]]) -> set[str]:
    """Read the open-order shout-use ledger without ending or updating a shout."""
    order_ids = [order["id"] for order in orders]
    if not order_ids:
        return set()
    shout_uses = await db.beer_shout_uses.find(
        {"order_id": {"$in": order_ids}}, {"_id": 0}
    ).to_list()
    return {use["order_id"] for use in shout_uses if use.get("order_id")}


def _create_tick_transfer_workbook(
    employee_billing: Dict[str, Dict[str, Any]],
    order_snapshot: List[Dict[str, Any]],
    order_count: int,
    cycle_name: str,
    start_date: str,
    end_date: str,
    beer_shout_settlement_snapshot: List[Dict[str, Any]],
    pie_day_billing_snapshot: Optional[List[Dict[str, Any]]] = None,
    merch_billing_snapshot: Optional[List[Dict[str, Any]]] = None,
) -> bytes:
    """Create a paste-ready tick sheet without modifying the Master workbook."""
    workbook = Workbook()
    beer_shouts_sheet = workbook.active
    beer_shouts_sheet.title = "Beer Shouts"
    beer_shouts_sheet.sheet_view.showGridLines = False
    beer_shouts_sheet["A1"] = (
        "Committee action required: manually add each Beer Shout charge below "
        "to the Master workbook before completing Print BILLS."
    )
    beer_shouts_sheet["A1"].font = Font(bold=True, color="FFFFFF")
    beer_shouts_sheet["A1"].fill = PatternFill("solid", fgColor="B45309")
    beer_shouts_sheet["A1"].alignment = Alignment(wrap_text=True)
    beer_shouts_sheet.merge_cells("A1:D1")
    beer_shouts_sheet.row_dimensions[1].height = 34
    beer_shouts_sheet.append([])
    shout_headers = ["Date/time ended", "Shouter", "Amount used", "Notes"]
    beer_shouts_sheet.append(shout_headers)
    for cell in beer_shouts_sheet[3]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="B45309")
        cell.alignment = Alignment(horizontal="center")
    for settlement in beer_shout_settlement_snapshot:
        beer_shouts_sheet.append([
            settlement["ended_at"],
            settlement["shouter_name"],
            settlement["settlement_amount"],
            "Beer shout",
        ])
    beer_shouts_sheet.freeze_panes = "A4"
    beer_shouts_sheet.auto_filter.ref = f"A3:D{max(3, len(beer_shout_settlement_snapshot) + 3)}"
    for column, width in {"A": 28, "B": 28, "C": 16, "D": 18}.items():
        beer_shouts_sheet.column_dimensions[column].width = width
    for row in range(4, len(beer_shout_settlement_snapshot) + 4):
        beer_shouts_sheet.cell(row=row, column=3).number_format = '$#,##0.00'

    ticks_sheet = workbook.create_sheet("Tick Transfer")
    ticks_sheet.freeze_panes = "A2"
    ticks_sheet.sheet_view.showGridLines = False

    headers = ["Service Number", "Employee Name"] + TICK_HEADERS + ["Pie Day Bills", "Merch Bills"]
    ticks_sheet.append(headers)
    for cell in ticks_sheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.alignment = Alignment(horizontal="center")
        cell.fill = PatternFill("solid", fgColor="0F766E")
    ticks_sheet.auto_filter.ref = f"A1:{get_column_letter(len(headers))}{len(employee_billing) + 1}"

    for billing_row in sorted(employee_billing.values(), key=lambda row: _normalise_name(row["employee_name"])):
        ticks_sheet.append([
            billing_row["service_number"],
            billing_row["employee_name"],
            *[billing_row["ticks"][price] for price in TICK_PRICES],
            float(billing_row.get("pie_day_total", Decimal("0.00"))),
            float(billing_row.get("merch_total", Decimal("0.00"))),
        ])

    ticks_sheet.column_dimensions["A"].width = 18
    ticks_sheet.column_dimensions["B"].width = 28
    for column in range(3, len(headers) + 1):
        ticks_sheet.column_dimensions[get_column_letter(column)].width = 11
        for row in range(2, len(employee_billing) + 2):
            ticks_sheet.cell(row=row, column=column).alignment = Alignment(horizontal="center")

    if merch_billing_snapshot:
        merch_sheet = workbook.create_sheet("Merch Bills")
        merch_sheet.sheet_view.showGridLines = False
        merch_sheet.append(["Purchase date", "Employee", "Item", "Quantity", "Unit price", "Line total"])
        for cell in merch_sheet[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="7C3AED")
        for purchase in merch_billing_snapshot:
            for line in purchase.get("items", []):
                merch_sheet.append([
                    purchase.get("purchased_at", ""), purchase.get("employee_name", ""),
                    line.get("merch_item_name", ""), line.get("quantity", 0),
                    line.get("price_at_time", 0), line.get("line_total", 0),
                ])
        merch_sheet.freeze_panes = "A2"
        merch_sheet.auto_filter.ref = f"A1:F{max(1, merch_sheet.max_row)}"
        for column, width in {"A": 28, "B": 28, "C": 28, "D": 12, "E": 14, "F": 14}.items():
            merch_sheet.column_dimensions[column].width = width
        for row in range(2, merch_sheet.max_row + 1):
            merch_sheet.cell(row=row, column=5).number_format = '$#,##0.00'
            merch_sheet.cell(row=row, column=6).number_format = '$#,##0.00'

    audit_sheet = workbook.create_sheet("Cycle Snapshot")
    audit_sheet.sheet_view.showGridLines = False
    audit_sheet.append(["Frozen Joe Cabinet Billing Cycle"])
    audit_sheet["A1"].font = Font(bold=True, size=14, color="FFFFFF")
    audit_sheet["A1"].fill = PatternFill("solid", fgColor="0F766E")
    audit_sheet.merge_cells("A1:I1")
    audit_sheet.append(["Cycle", cycle_name])
    audit_sheet.append(["Orders included", order_count])
    audit_sheet.append(["Period", f"{start_date} to {end_date}"])
    pie_day_total = sum((_money(row.get("amount", 0)) for row in (pie_day_billing_snapshot or [])), Decimal("0.00"))
    joe_cabinet_total = sum((_money(row.get("line_total", 0)) for row in order_snapshot), Decimal("0.00"))
    audit_sheet.append(["Joe Cabinet total", float(joe_cabinet_total)])
    audit_sheet.append(["Pie Day total", float(pie_day_total)])
    merch_total = sum((_money(row.get("amount", 0)) for row in (merch_billing_snapshot or [])), Decimal("0.00"))
    audit_sheet.append(["Merch total", float(merch_total)])
    audit_sheet.append(["Combined total", float(joe_cabinet_total + pie_day_total + merch_total)])
    audit_sheet.append([])
    audit_headers = [
        "Order Date", "Service Number", "Employee Name", "Item", "Unit Price",
        "Quantity", "Tick Price", "Tick Quantity", "Line Total",
    ]
    audit_sheet.append(audit_headers)
    audit_header_row = audit_sheet.max_row
    for cell in audit_sheet[audit_header_row]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="334155")
        cell.alignment = Alignment(horizontal="center")
    for row in order_snapshot:
        audit_sheet.append([
            row["order_date"], row["service_number"], row["employee_name"], row["item_name"],
            row["unit_price"], row["quantity"], row["tick_price"], row["tick_quantity"], row["line_total"],
        ])
    audit_sheet.freeze_panes = f"A{audit_header_row + 1}"
    audit_sheet.auto_filter.ref = f"A{audit_header_row}:I{len(order_snapshot) + audit_header_row}"
    for column, width in {"A": 27, "B": 18, "C": 28, "D": 28, "E": 13, "F": 10, "G": 13, "H": 14, "I": 13}.items():
        audit_sheet.column_dimensions[column].width = width
    for row in range(audit_header_row + 1, len(order_snapshot) + audit_header_row + 1):
        audit_sheet.cell(row=row, column=5).number_format = '$#,##0.00'
        audit_sheet.cell(row=row, column=7).number_format = '$#,##0.00'
        audit_sheet.cell(row=row, column=9).number_format = '$#,##0.00'

    if pie_day_billing_snapshot:
        pie_start = len(order_snapshot) + audit_header_row + 3
        audit_sheet.cell(row=pie_start, column=1, value="Pie Day ledger")
        audit_sheet.cell(row=pie_start, column=1).font = Font(bold=True, color="FFFFFF")
        audit_sheet.cell(row=pie_start, column=1).fill = PatternFill("solid", fgColor="B45309")
        pie_headers = ["Entry ID", "Date", "Employee", "Type", "Amount", "Reason"]
        for column, value in enumerate(pie_headers, 1):
            cell = audit_sheet.cell(row=pie_start + 1, column=column, value=value)
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="B45309")
        for offset, entry in enumerate(pie_day_billing_snapshot, pie_start + 2):
            audit_sheet.cell(offset, 1, entry.get("id", ""))
            audit_sheet.cell(offset, 2, entry.get("created_at", ""))
            audit_sheet.cell(offset, 3, entry.get("employee_name", ""))
            audit_sheet.cell(offset, 4, entry.get("entry_type", ""))
            audit_sheet.cell(offset, 5, entry.get("amount", 0))
            audit_sheet.cell(offset, 6, entry.get("reason", ""))
            audit_sheet.cell(offset, 5).number_format = '$#,##0.00'

    output = io.BytesIO()
    workbook.save(output)
    return output.getvalue()


async def _open_order_amounts() -> Dict[str, Decimal]:
    amounts: Dict[str, Decimal] = {}
    open_orders = await db.orders.find({"exported": False}, {"_id": 0}).to_list(10000)
    for order in open_orders:
        employee_id = order["employee_id"]
        amounts[employee_id] = amounts.get(employee_id, Decimal("0.00")) + _to_money(order["total_amount"])
    return amounts


async def _exported_beer_shout_settlement_ids() -> set[str]:
    cycles = await db.billing_cycles.find({}, {"_id": 0}).to_list(10000)
    return {
        shout_id
        for cycle in cycles
        for shout_id in cycle.get("beer_shout_settlement_ids", [])
    }


async def _unexported_beer_shout_settlements() -> List[Dict[str, Any]]:
    exported_ids = await _exported_beer_shout_settlement_ids()
    shouts = await db.beer_shouts.find({"status": "ended"}, {"_id": 0}).to_list(10000)
    return [
        shout
        for shout in shouts
        if shout["id"] not in exported_ids
        and shout.get("settlement_finalized_at")
        and _to_money(shout.get("settlement_amount") or 0) > 0
    ]


async def _unexported_pie_day_ledger_entries() -> List[Dict[str, Any]]:
    """Return every finalized Pie Day charge or credit not yet in a cycle."""
    return await db.pie_day_ledger_entries.find({"exported": False}, {"_id": 0}).sort("created_at", 1).to_list(10000)


async def _unexported_merch_purchases() -> List[Dict[str, Any]]:
    return await db.merch_purchases.find({"exported": False}, {"_id": 0}).sort("purchased_at", 1).to_list()


async def _open_pie_day_ledger_amounts(frozen_at: str) -> Dict[str, Decimal]:
    """Return Pie Day ledger activity created after a frozen cycle."""
    amounts: Dict[str, Decimal] = {}
    frozen_timestamp = _parse_iso_datetime(frozen_at)
    for entry in await _unexported_pie_day_ledger_entries():
        created_at = _parse_iso_datetime(entry.get("created_at"))
        if created_at <= frozen_timestamp:
            continue
        employee_id = entry["employee_id"]
        amounts[employee_id] = amounts.get(employee_id, Decimal("0.00")) + _money(entry.get("amount", 0))
    return amounts


async def _open_pie_day_reservation_amounts() -> Dict[str, Decimal]:
    """Keep active, unfinalized Pie Day reservations when a cycle is reconciled."""
    employees = await db.employees.find({"pie_day_reserved": {"$gte": 0.01}}, {"_id": 0}).to_list(10000)
    return {
        employee["id"]: _money(employee.get("pie_day_reserved", 0))
        for employee in employees
        if _money(employee.get("pie_day_reserved", 0)) > 0
    }


async def _open_beer_shout_settlement_amounts(frozen_at: str) -> Dict[str, Decimal]:
    """Return unexported shout charges finalized after this cycle froze."""
    amounts: Dict[str, Decimal] = {}
    frozen_timestamp = _parse_iso_datetime(frozen_at)
    for shout in await _unexported_beer_shout_settlements():
        finalized_at = _parse_iso_datetime(shout.get("settlement_finalized_at"))
        if finalized_at is None or finalized_at <= frozen_timestamp:
            continue
        employee_id = shout["shouter_employee_id"]
        amounts[employee_id] = (
            amounts.get(employee_id, Decimal("0.00"))
            + _to_money(shout["settlement_amount"])
        )
    return amounts


async def _open_merch_purchase_amounts(frozen_at: str) -> Dict[str, Decimal]:
    """Return each unexported Merch purchase made after this cycle froze."""
    amounts: Dict[str, Decimal] = {}
    frozen_timestamp = _parse_iso_datetime(frozen_at)
    for purchase in await _unexported_merch_purchases():
        purchased_at = _parse_iso_datetime(purchase.get("purchased_at"))
        if purchased_at <= frozen_timestamp:
            continue
        employee_id = purchase["employee_id"]
        amounts[employee_id] = (
            amounts.get(employee_id, Decimal("0.00"))
            + _money(purchase.get("total_amount", 0))
        )
    return amounts


async def _parse_print_bills_upload(contents: bytes, filename: str) -> Dict[str, Any]:
    if not filename.lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(status_code=422, detail="Upload the Master workbook as an .xlsx or .xlsm file.")
    try:
        workbook = load_workbook(io.BytesIO(contents), read_only=True, data_only=True)
    except Exception as error:
        raise HTTPException(status_code=422, detail="The uploaded file is not a readable Excel workbook.") from error

    sheet = next((
        candidate for candidate in workbook.worksheets
        if _normalise_name(candidate.title).replace(" ", "") == "printbills"
    ), None)
    if not sheet:
        raise HTTPException(status_code=422, detail="The workbook must include a sheet named 'Print BILLS'.")

    header_row, name_column, total_column = _find_print_bills_columns(sheet)

    parsed_rows: List[Dict[str, Any]] = []
    invalid_rows: List[str] = []
    empty_rows = 0
    for row_number, row in enumerate(sheet.iter_rows(min_row=header_row + 1, values_only=True), start=header_row + 1):
        name_value = row[name_column] if name_column < len(row) else None
        total_value = row[total_column] if total_column < len(row) else None
        if name_value in (None, "") and total_value in (None, ""):
            empty_rows += 1
            if parsed_rows and empty_rows >= 4:
                break
            continue
        empty_rows = 0
        name = " ".join(str(name_value or "").split())
        if not name or _normalise_name(name) in {"name", "total", "-"}:
            continue
        try:
            total = _parse_total_cell(total_value)
        except ValueError as error:
            invalid_rows.append(f"Row {row_number} ({name}): {error}")
            continue
        parsed_rows.append({"row_number": row_number, "employee_name": name, "total": total})

    if not parsed_rows and not invalid_rows:
        raise HTTPException(status_code=422, detail="Print BILLS did not contain any employee TOTAL rows.")
    workbook.close()
    return {
        "sheet_name": sheet.title,
        "rows": parsed_rows,
        "invalid_rows": invalid_rows,
    }


async def _validate_final_totals(cycle: Dict[str, Any], parsed: Dict[str, Any]) -> Dict[str, Any]:
    employees = await db.employees.find({}, {"_id": 0}).to_list(10000)
    employees_by_id = {employee["id"]: employee for employee in employees}
    live_employees = [employee for employee in employees if not employee.get("merged_into_employee_id")]
    active_employee_ids = {
        employee["id"] for employee in live_employees if employee.get("active", True)
    }
    employees_by_name: Dict[str, List[Dict[str, Any]]] = {}
    for employee in live_employees:
        employees_by_name.setdefault(_normalise_name(employee["display_name"]), []).append(employee)
    frozen_names: Dict[str, List[Dict[str, Any]]] = {}
    for snapshot in cycle.get("employee_snapshot", []):
        employee = employees_by_id.get(snapshot["employee_id"])
        if employee and not employee.get("merged_into_employee_id"):
            frozen_names.setdefault(_normalise_name(snapshot["employee_name"]), []).append(employee)

    duplicate_rows: List[str] = []
    unknown_names: List[str] = []
    ambiguous_names: List[str] = []
    matched_rows: List[Dict[str, Any]] = []
    seen_names = set()
    matched_employee_ids: set[str] = set()
    open_amounts = await _open_order_amounts()
    open_shout_amounts = await _open_beer_shout_settlement_amounts(cycle["frozen_at"])
    open_pie_day_amounts = await _open_pie_day_ledger_amounts(cycle["frozen_at"])
    pie_day_reservations = await _open_pie_day_reservation_amounts()
    open_merch_amounts = await _open_merch_purchase_amounts(cycle["frozen_at"])

    for row in parsed["rows"]:
        normalised = _normalise_name(row["employee_name"])
        if normalised in seen_names:
            duplicate_rows.append(row["employee_name"])
            continue
        seen_names.add(normalised)
        # Prefer the name frozen into this cycle. This lets a committee rename an
        # employee after the transfer without making the returned Master bill fail.
        matches = frozen_names.get(normalised) or employees_by_name.get(normalised, [])
        match_type = "exact"
        if not matches:
            matches = _employee_identity_candidates(row["employee_name"], live_employees)
            match_type = "identity" if matches else "unknown"
        if not matches:
            unknown_names.append(row["employee_name"])
            continue
        if len(matches) > 1:
            ambiguous_names.append(row["employee_name"])
            continue
        employee = matches[0]
        if employee["id"] in matched_employee_ids:
            duplicate_rows.append(row["employee_name"])
            continue
        matched_employee_ids.add(employee["id"])
        official_total = row["total"]
        post_export_amount = (
            open_amounts.get(employee["id"], Decimal("0.00"))
            + open_shout_amounts.get(employee["id"], Decimal("0.00"))
            + open_pie_day_amounts.get(employee["id"], Decimal("0.00"))
            + pie_day_reservations.get(employee["id"], Decimal("0.00"))
            + open_merch_amounts.get(employee["id"], Decimal("0.00"))
        )
        matched_row = {
            "employee_id": employee["id"],
            "employee_name": employee["display_name"],
            "official_total": float(official_total),
            "post_export_amount": float(post_export_amount),
            "resulting_balance": float(official_total + post_export_amount),
        }
        if match_type != "exact" or row["employee_name"] != employee["display_name"]:
            matched_row["imported_name"] = row["employee_name"]
            matched_row["name_match_type"] = match_type
        matched_rows.append(matched_row)

    imported_ids = {row["employee_id"] for row in matched_rows}
    removed_from_print_bills = []
    resolved_snapshot_names = []
    for snapshot in cycle.get("employee_snapshot", []):
        frozen_employee_id = snapshot["employee_id"]
        frozen_name = snapshot["employee_name"]
        if frozen_employee_id in imported_ids:
            continue

        # A committee may have replaced an old, incomplete employee record
        # (for example "Jason") with its full Master name after the cycle was
        # frozen. Preserve the immutable snapshot, but safely link it when the
        # old record no longer exists and its first name identifies one person.
        if frozen_employee_id not in active_employee_ids:
            exact_matches = [
                row for row in matched_rows
                if _normalise_name(row["employee_name"]) == _normalise_name(frozen_name)
            ]
            first_name_matches = [
                row for row in matched_rows
                if _first_name_key(row["employee_name"]) == _first_name_key(frozen_name)
            ]
            candidate_matches = exact_matches or first_name_matches
            unique_candidates = {
                row["employee_id"]: row for row in candidate_matches
            }
            if len(unique_candidates) == 1:
                matched_row = next(iter(unique_candidates.values()))
                resolved_snapshot_names.append({
                    "frozen_name": frozen_name,
                    "matched_name": matched_row["employee_name"],
                })
                continue
            if len(unique_candidates) > 1:
                ambiguous_names.append(frozen_name)
                continue

        # A person deliberately removed from Print BILLS is no longer part of
        # the committee's Master roster. This is not a malformed import: keep
        # the immutable billing snapshot, leave their existing JoeRoom balance
        # untouched, and archive their card when the committee applies this
        # preview. Archiving prevents any further kiosk purchases while keeping
        # all account and order history available to the committee.
        removed_from_print_bills.append({
            "employee_id": frozen_employee_id,
            "employee_name": frozen_name,
            "card_is_active": frozen_employee_id in active_employee_ids,
        })

    issues = {
        "unknown_names": sorted(set(unknown_names)),
        "duplicate_names": sorted(set(duplicate_rows)),
        "ambiguous_names": sorted(set(ambiguous_names)),
        "invalid_rows": parsed["invalid_rows"],
    }
    # A completed Print BILLS workbook can legitimately omit every frozen
    # person when all affected cards have been removed from Master. Other
    # validation issues remain blocking.
    can_import = not any(issues.values())
    return {
        "cycle_id": cycle["id"],
        "sheet_name": parsed["sheet_name"],
        "rows_found": len(parsed["rows"]),
        "matched_rows": sorted(matched_rows, key=lambda row: _normalise_name(row["employee_name"])),
        "resolved_snapshot_names": resolved_snapshot_names,
        "removed_from_print_bills": sorted(
            removed_from_print_bills,
            key=lambda row: _normalise_name(row["employee_name"]),
        ),
        "issues": issues,
        "can_import": can_import,
    }


@api_router.get("/billing/cycles/current")
async def get_current_billing_cycle(check_transfer: bool = False):
    open_orders = await db.orders.find({"exported": False}, {"_id": 0}).to_list(10000)
    open_shout_settlements = await _unexported_beer_shout_settlements()
    open_pie_day_entries = await _unexported_pie_day_ledger_entries()
    open_merch_purchases = await _unexported_merch_purchases()
    pending_cycle = await _frozen_cycle()
    start_date, end_date = await _default_billing_period(open_orders)
    waiting_orders_total = sum((_to_money(order["total_amount"]) for order in open_orders), Decimal("0.00"))
    waiting_shout_total = sum((_to_money(shout["settlement_amount"]) for shout in open_shout_settlements), Decimal("0.00"))
    waiting_pie_day_total = sum((_money(entry.get("amount", 0)) for entry in open_pie_day_entries), Decimal("0.00"))
    waiting_merch_total = sum((_money(row.get("total_amount", 0)) for row in open_merch_purchases), Decimal("0.00"))
    can_freeze = pending_cycle is None and bool(open_orders or open_shout_settlements or open_pie_day_entries or open_merch_purchases)
    freeze_blocker = None
    if check_transfer and can_freeze:
        try:
            employees = await _billing_transfer_employees()
            shout_order_ids = await _billing_transfer_shout_order_ids(open_orders)
            _build_tick_transfer_data(
                open_orders,
                employees,
                shout_order_ids,
                open_pie_day_entries,
                open_merch_purchases,
            )
        except HTTPException as error:
            if error.status_code not in {409, 422}:
                raise
            freeze_blocker = (
                error.detail
                if isinstance(error.detail, str)
                else "The billing transfer could not be validated."
            )
        if freeze_blocker:
            can_freeze = False

    response = {
        "start_date": start_date,
        "end_date": end_date,
        "orders_waiting": len(open_orders),
        "total_amount": float(waiting_orders_total + waiting_shout_total + waiting_pie_day_total + waiting_merch_total),
        "beer_shout_settlements_waiting": len(open_shout_settlements),
        "beer_shout_settlement_amount": float(waiting_shout_total),
        "pie_day_ledger_entries_waiting": len(open_pie_day_entries),
        "pie_day_billing_amount": float(waiting_pie_day_total),
        "merch_purchases_waiting": len(open_merch_purchases),
        "merch_billing_amount": float(waiting_merch_total),
        "pending_frozen_cycle": _serialize_cycle(pending_cycle) if pending_cycle else None,
        "can_freeze": can_freeze,
    }
    if check_transfer:
        response["freeze_blocker"] = freeze_blocker
    return response


@api_router.get("/billing/cycles")
async def get_billing_cycles():
    cycles = await db.billing_cycles.find({}, {"_id": 0}).to_list(1000)
    cycles.sort(key=lambda cycle: _parse_iso_datetime(cycle["frozen_at"]), reverse=True)
    return [_serialize_cycle(cycle) for cycle in cycles]


@api_router.post("/billing/cycles/freeze")
async def freeze_billing_cycle(request: BillingCycleFreezeRequest):
    now = datetime.now(timezone.utc)
    finalized_shouter_ids: List[str] = []
    with Session(engine) as session:
        _begin_immediate(session)
        existing_frozen_cycles = session.exec(
            select(BillingCycleDB).where(BillingCycleDB.status == "frozen")
        ).all()
        if existing_frozen_cycles:
            existing_frozen_cycle = max(
                existing_frozen_cycles,
                key=lambda cycle: _parse_iso_datetime(cycle.frozen_at),
            )
            raise HTTPException(
                status_code=409,
                detail=(
                    f"{existing_frozen_cycle.cycle_name} is still awaiting its final Print BILLS import. "
                    "Import it before freezing the next cycle."
                ),
            )

        active_shouts = session.exec(
            select(BeerShoutDB).where(BeerShoutDB.status == "active")
        ).all()
        for shout in active_shouts:
            expires_at = _parse_timestamp(shout.expires_at)
            if expires_at is None or expires_at <= now:
                if _finalize_beer_shout(session, shout, now, "expired"):
                    finalized_shouter_ids.append(shout.shouter_employee_id)

        order_records = session.exec(
            select(OrderDB).where(OrderDB.exported == False)  # noqa: E712
        ).all()
        orders = [order.model_dump() for order in order_records]
        employee_records = session.exec(select(EmployeeDB)).all()
        employees = [employee.model_dump() for employee in employee_records]
        completed_cycle_records = session.exec(select(BillingCycleDB)).all()
        completed_cycles = [cycle_record.model_dump() for cycle_record in completed_cycle_records]
        exported_shout_ids = {
            shout_id
            for completed_cycle in completed_cycles
            for shout_id in completed_cycle.get("beer_shout_settlement_ids", [])
        }
        ended_shouts = session.exec(
            select(BeerShoutDB).where(BeerShoutDB.status == "ended")
        ).all()
        settlement_records = sorted(
            (
                shout for shout in ended_shouts
                if shout.id not in exported_shout_ids
                and shout.settlement_finalized_at
                and _to_money(shout.settlement_amount or 0) > 0
            ),
            key=lambda shout: (_parse_iso_datetime(shout.ended_at), _normalise_name(shout.shouter_name)),
        )
        pie_day_records = sorted(
            session.exec(
                select(PieDayLedgerEntryDB).where(PieDayLedgerEntryDB.exported == False)  # noqa: E712
            ).all(),
            key=lambda entry: (_parse_iso_datetime(entry.created_at), _normalise_name(entry.employee_name)),
        )
        pie_day_entries = [entry.model_dump() for entry in pie_day_records]
        merch_records = sorted(
            session.exec(
                select(MerchPurchaseDB).where(MerchPurchaseDB.exported == False)  # noqa: E712
            ).all(),
            key=lambda purchase: (_parse_iso_datetime(purchase.purchased_at), _normalise_name(purchase.employee_name)),
        )
        merch_purchases = [purchase.model_dump() for purchase in merch_records]

        if not orders and not settlement_records and not pie_day_entries and not merch_purchases:
            # Expiry finalization is still a valid lifecycle write even when it
            # produced a zero settlement and therefore no billing export.
            session.commit()
            no_billable_data = True
        else:
            no_billable_data = False
            order_ids = [order["id"] for order in orders]
            shout_order_ids: set[str] = set()
            if order_ids:
                shout_uses = session.exec(
                    select(BeerShoutUseDB).where(BeerShoutUseDB.order_id.in_(order_ids))
                ).all()
                shout_order_ids = {use.order_id for use in shout_uses}

            employee_billing, order_snapshot = _build_tick_transfer_data(
                orders, employees, shout_order_ids, pie_day_entries, merch_purchases
            )
            default_start_date, default_end_date = _billing_period_from_records(
                orders, completed_cycles
            )
            start_date = _billing_period_date(request.start_date, "billing-period start") or default_start_date
            end_date = _billing_period_date(request.end_date, "billing-period end") or default_end_date
            if start_date > end_date:
                raise HTTPException(
                    status_code=422,
                    detail="The billing-period start date must be on or before the end date.",
                )
            if end_date > datetime.now().astimezone().date().isoformat():
                raise HTTPException(
                    status_code=422,
                    detail="The billing-period end date cannot be in the future.",
                )
            cycle_name = (request.cycle_name or "").strip() or f"Billing cycle {start_date} to {end_date}"
            frozen_at = now.isoformat()
            transfer_filename = _safe_cycle_filename(start_date, end_date)
            beer_shout_settlement_snapshot = [
                {
                    "beer_shout_id": shout.id,
                    "ended_at": shout.ended_at,
                    "shouter_employee_id": shout.shouter_employee_id,
                    "shouter_name": shout.shouter_name,
                    "settlement_amount": float(_to_money(shout.settlement_amount)),
                }
                for shout in settlement_records
            ]
            pie_day_billing_snapshot = [
                {
                    "id": entry["id"],
                    "event_id": entry["event_id"],
                    "order_id": entry.get("order_id"),
                    "employee_id": entry["employee_id"],
                    "employee_name": entry["employee_name"],
                    "entry_type": entry.get("entry_type", "charge"),
                    "amount": float(_money(entry.get("amount", 0))),
                    "reason": entry.get("reason"),
                    "created_at": entry.get("created_at"),
                }
                for entry in pie_day_entries
            ]
            merch_billing_snapshot = [
                {
                    "id": purchase["id"],
                    "purchased_at": purchase["purchased_at"],
                    "employee_id": purchase["employee_id"],
                    "employee_name": purchase["employee_name"],
                    "amount": float(_money(purchase.get("total_amount", 0))),
                    "items": purchase.get("items", []),
                }
                for purchase in merch_purchases
            ]
            transfer_snapshot = _create_tick_transfer_workbook(
                employee_billing, order_snapshot, len(orders),
                cycle_name,
                start_date,
                end_date,
                beer_shout_settlement_snapshot,
                pie_day_billing_snapshot,
                merch_billing_snapshot,
            )
            cycle_id = str(uuid.uuid4())
            employee_snapshot = [
                {
                    "employee_id": row["employee_id"],
                    "employee_name": row["employee_name"],
                    "service_number": row["service_number"],
                    "order_total": float(row["order_total"]),
                    "pie_day_total": float(row.get("pie_day_total", Decimal("0.00"))),
                    "merch_total": float(row.get("merch_total", Decimal("0.00"))),
                    "ticks": {f"${price:.2f}": row["ticks"][price] for price in TICK_PRICES},
                }
                for row in sorted(employee_billing.values(), key=lambda item: _normalise_name(item["employee_name"]))
            ]
            total_amount = sum((row["order_total"] + row.get("pie_day_total", Decimal("0.00")) + row.get("merch_total", Decimal("0.00")) for row in employee_billing.values()), Decimal("0.00"))
            cycle = {
                "id": cycle_id,
                "cycle_name": cycle_name,
                "start_date": start_date,
                "end_date": end_date,
                "frozen_at": frozen_at,
                "status": "frozen",
                "total_orders": len(orders),
                "total_amount": float(total_amount),
                "employee_snapshot": employee_snapshot,
                "order_ids": order_ids,
                "beer_shout_settlement_ids": [shout.id for shout in settlement_records],
                "beer_shout_settlement_snapshot": beer_shout_settlement_snapshot,
                "pie_day_ledger_entry_ids": [entry["id"] for entry in pie_day_entries],
                "pie_day_billing_snapshot": pie_day_billing_snapshot,
                "merch_purchase_ids": [purchase["id"] for purchase in merch_purchases],
                "merch_billing_snapshot": merch_billing_snapshot,
                "transfer_snapshot": transfer_snapshot,
                "transfer_filename": transfer_filename,
                "final_bills_snapshot": None,
                "final_bills_filename": None,
                "final_totals": [],
                "removed_from_print_bills": [],
                "reconciled_at": None,
            }
            session.add(BillingCycleDB(**cycle))
            for order_record in order_records:
                order_record.exported = True
                order_record.export_date = frozen_at
                session.add(order_record)
            for pie_day_record in pie_day_records:
                pie_day_record.exported = True
                pie_day_record.exported_cycle_id = cycle_id
                session.add(pie_day_record)
            for merch_record in merch_records:
                merch_record.exported = True
                merch_record.exported_cycle_id = cycle_id
                session.add(merch_record)
            session.commit()

    for employee_id in set(finalized_shouter_ids):
        await check_and_update_blacklist(employee_id)
    if no_billable_data:
        raise HTTPException(
            status_code=404,
            detail="There are no waiting orders or Beer Shout settlements to freeze into a billing cycle.",
        )

    settings_update_status = "updated"
    settings_update_reason = "The last billing export date was updated."
    try:
        await db.settings.update_one({}, {"$set": {"last_billing_export_date": frozen_at}})
    except Exception:
        logger.exception("Could not update last_billing_export_date after the billing cycle commit")
        settings_update_status = "not-updated"
        settings_update_reason = (
            "The billing cycle was saved, but the last billing export date could not be updated."
        )

    try:
        email_delivery = await _send_billing_cycle_email(
            cycle_name,
            start_date,
            end_date,
            transfer_filename,
            transfer_snapshot,
            len(orders),
            total_amount,
            beer_shout_settlement_snapshot,
            pie_day_billing_snapshot,
        )
    except Exception:
        logger.exception("Could not send the billing-cycle committee email after the freeze commit")
        email_delivery = {
            "sent": False,
            "sales_analysis": "unavailable",
            "reason": "The committee email could not be sent. The frozen workbook is still available to download.",
        }
    email_delivery = email_delivery or {
        "sent": False,
        "reason": "The committee email did not return a delivery status.",
    }
    delivery_sent = bool(email_delivery.get("sent"))
    sales_analysis_status = (
        "attached"
        if delivery_sent and email_delivery.get("sales_analysis") == "attached"
        else "unavailable"
    )
    # HTTP headers are latin-1 constrained. Keep a readable diagnostic after a
    # successful commit even when an email provider returns Unicode text.
    raw_delivery_reason = str(email_delivery.get("reason", "")).replace("\r", " ").replace("\n", " ")
    delivery_reason = "".join(
        character if 32 <= ord(character) < 127 else "?"
        for character in raw_delivery_reason
    )[:240]

    return StreamingResponse(
        io.BytesIO(transfer_snapshot),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{_safe_download_filename(transfer_filename, "Joe Cabinet Tick Transfer.xlsx")}"',
            "X-Billing-Cycle-ID": cycle_id,
            "X-Billing-Settings-Update": settings_update_status,
            "X-Billing-Settings-Update-Reason": settings_update_reason,
            "X-Committee-Email-Delivery": "sent" if delivery_sent else "not-sent",
            "X-Committee-Sales-Analysis": sales_analysis_status,
            "X-Committee-Email-Delivery-Reason": delivery_reason,
        },
    )


@api_router.get("/billing/cycles/{cycle_id}/transfer")
async def download_cycle_transfer(cycle_id: str):
    cycle = await db.billing_cycles.find_one({"id": cycle_id}, {"_id": 0})
    if not cycle:
        raise HTTPException(status_code=404, detail="Billing cycle not found.")
    download_filename = _safe_download_filename(
        cycle.get("transfer_filename"), "Joe Cabinet Tick Transfer.xlsx"
    )
    return StreamingResponse(
        io.BytesIO(cycle["transfer_snapshot"]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{download_filename}"'},
    )


@api_router.post("/billing/cycles/{cycle_id}/import-preview")
async def preview_final_bills_import(cycle_id: str, file: UploadFile = File(...)):
    cycle = await db.billing_cycles.find_one({"id": cycle_id}, {"_id": 0})
    if not cycle:
        raise HTTPException(status_code=404, detail="Billing cycle not found.")
    if cycle["status"] != "frozen":
        raise HTTPException(status_code=409, detail="This billing cycle has already been reconciled.")
    filename = file.filename or "Print BILLS.xlsx"
    contents = await file.read()
    parsed = await _parse_print_bills_upload(contents, filename)
    preview = await _validate_final_totals(cycle, parsed)
    preview["source_filename"] = filename
    return preview


@api_router.post("/billing/cycles/{cycle_id}/reconcile")
async def reconcile_billing_cycle(cycle_id: str, file: UploadFile = File(...)):
    filename = file.filename or "Print BILLS.xlsx"
    contents = await file.read()
    parsed = await _parse_print_bills_upload(contents, filename)
    identity_updates = 0
    archived_removed_employees = []
    blacklist_employee_ids = []
    reconciled_at = datetime.now(timezone.utc).isoformat()
    with Session(engine) as session:
        _begin_immediate(session)
        try:
            cycle_record = session.get(BillingCycleDB, cycle_id)
            if cycle_record is None:
                raise HTTPException(status_code=404, detail="Billing cycle not found.")
            if cycle_record.status != "frozen":
                raise HTTPException(status_code=409, detail="This billing cycle has already been reconciled.")

            # Re-read and validate only after taking the SQLite write lock. This
            # keeps post-freeze purchases from being lost between calculation
            # and the balance/cycle writes below.
            cycle = cycle_record.model_dump()
            validation = await _validate_final_totals(cycle, parsed)
            if not validation["can_import"]:
                raise HTTPException(
                    status_code=422,
                    detail={
                        "message": "Fix the Print BILLS import issues before applying final totals.",
                        "issues": validation["issues"],
                    },
                )

            for row in validation["matched_rows"]:
                employee_record = session.get(EmployeeDB, row["employee_id"])
                if employee_record is None:
                    raise HTTPException(status_code=409, detail="An employee changed during reconciliation.")
                employee_record.balance = row["resulting_balance"]
                imported_name = str(row.get("imported_name") or "").strip()
                if imported_name and imported_name != row.get("employee_name"):
                    first_name, last_name = _employee_name_parts(imported_name)
                    employee_record.first_name = first_name
                    employee_record.last_name = last_name
                    employee_record.display_name = imported_name
                    employee_record.self_registered = False
                    employee_record.temporary = False
                    employee_record.temporary_expires_at = None
                    identity_updates += 1
                session.add(employee_record)
                blacklist_employee_ids.append(row["employee_id"])

            for removed in validation["removed_from_print_bills"]:
                if not removed["card_is_active"]:
                    continue
                employee_record = session.get(EmployeeDB, removed["employee_id"])
                if employee_record is None:
                    raise HTTPException(status_code=409, detail="An employee changed during reconciliation.")
                employee_record.active = False
                session.add(employee_record)
                archived_removed_employees.append(removed["employee_name"])

            cycle_record.status = "reconciled"
            cycle_record.final_bills_snapshot = contents
            cycle_record.final_bills_filename = filename
            cycle_record.final_totals = validation["matched_rows"]
            cycle_record.removed_from_print_bills = validation["removed_from_print_bills"]
            cycle_record.reconciled_at = reconciled_at
            session.add(cycle_record)
            session.commit()
        except Exception:
            session.rollback()
            raise

    for employee_id in blacklist_employee_ids:
        await check_and_update_blacklist(employee_id)

    archived_message = ""
    if archived_removed_employees:
        archived_message = (
            f" {len(archived_removed_employees)} employee card"
            f"{' was' if len(archived_removed_employees) == 1 else 's were'} archived because "
            f"{'it was' if len(archived_removed_employees) == 1 else 'they were'} removed from Print BILLS."
        )
    return {
        "message": (
            "Final Print BILLS totals imported. New purchases were retained in each balance."
            f"{archived_message}"
        ),
        "cycle_id": cycle_id,
        "reconciled_at": reconciled_at,
        "updated_employees": len(validation["matched_rows"]),
        "canonical_names_updated": identity_updates,
        "archived_removed_employees": archived_removed_employees,
    }


@api_router.get("/billing/cycles/{cycle_id}/final-bills")
async def download_final_bills_snapshot(cycle_id: str):
    cycle = await db.billing_cycles.find_one({"id": cycle_id}, {"_id": 0})
    if not cycle:
        raise HTTPException(status_code=404, detail="Billing cycle not found.")
    if not cycle.get("final_bills_snapshot"):
        raise HTTPException(status_code=404, detail="This cycle has no imported Print BILLS snapshot yet.")
    download_filename = _safe_download_filename(
        cycle.get("final_bills_filename"), "Print BILLS.xlsx"
    )
    media_type = (
        "application/vnd.ms-excel.sheet.macroEnabled.12"
        if download_filename.lower().endswith(".xlsm")
        else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    return StreamingResponse(
        io.BytesIO(cycle["final_bills_snapshot"]),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{download_filename}"'},
    )


@api_router.post("/billing/export")
async def export_billing(request: BillingExportRequest):
    """Compatibility route: freezes every waiting order; it never resets balances."""
    return await freeze_billing_cycle(
        BillingCycleFreezeRequest(
            cycle_name=request.cycle_name,
            start_date=request.start_date,
            end_date=request.end_date,
        )
    )

@api_router.get("/billing/history", response_model=List[ExportHistory])
async def get_export_history():
    history = await db.export_history.find({}, {"_id": 0}).sort("export_date", -1).to_list(1000)
    return history

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[
        "X-Billing-Cycle-ID",
        "X-Committee-Email-Delivery",
        "X-Committee-Sales-Analysis",
        "X-Committee-Email-Delivery-Reason",
    ],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("startup")
async def startup():
    create_db_and_tables()
