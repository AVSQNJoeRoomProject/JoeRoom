from database import (
    DATABASE_PATH,
    BeerShoutDB,
    BeerShoutUseDB,
    BillingCycleDB,
    EmployeeDB,
    InventoryHistoryDB,
    MenuItemDB,
    OrderDB,
    RestockCorrectionDB,
    RestockLineDB,
    RestockRunDB,
    create_db_and_tables,
    db,
    engine,
)
from fastapi import FastAPI, APIRouter, File, HTTPException, UploadFile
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

class SettingsUpdate(BaseModel):
    committee_pin: Optional[str] = None
    last_billing_export_date: Optional[str] = None
    warning_balance_threshold: Optional[float] = None
    warning_days_threshold: Optional[int] = None
    blacklist_balance_threshold: Optional[float] = None
    blacklist_days_threshold: Optional[int] = None
    immediate_blacklist_balance_threshold: Optional[float] = None
    committee_notification_email: Optional[str] = None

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
    items: List[OrderItemInput]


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


class InventoryMoveToSale(BaseModel):
    menu_item_id: str
    quantity: int = Field(gt=0)
    reason: Optional[str] = ""
    restock_line_id: Optional[str] = None
    use_legacy_stock: bool = False
    price_action: Literal["use_batch_price", "keep_current_price"] = "use_batch_price"
    price_conflict_choice: Optional[Literal["keep_queued", "use_incoming"]] = None


class RestockReceipt(BaseModel):
    file_name: str = Field(min_length=1, max_length=180)
    note: str = Field(default="", max_length=240)
    file_data: Optional[str] = None


class ReceiptPreviewPart(BaseModel):
    file_name: str = Field(min_length=1, max_length=180)
    file_data: str = Field(min_length=20)


class ReceiptPreviewRequest(BaseModel):
    parts: List[ReceiptPreviewPart] = Field(min_length=1, max_length=12)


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


def _normalise_name(value: Any) -> str:
    return " ".join(str(value or "").split()).casefold()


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
        return {"success": True, "message": "Login successful"}
    else:
        raise HTTPException(status_code=401, detail="Invalid PIN")

# =====================
# EMPLOYEES
# =====================

@api_router.get("/employees", response_model=List[Employee])
async def get_employees(active_only: bool = False):
    await _archive_expired_temporary_employees()
    active_employees = await db.employees.find({"active": True}, {"_id": 0}).to_list(10000)
    for employee in active_employees:
        await check_and_update_blacklist(employee["id"])
    query = {"active": True} if active_only else {}
    employees = await db.employees.find(query, {"_id": 0}).sort("display_name", 1).to_list(1000)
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
    existing_employees = await db.employees.find({}, {"_id": 0}).to_list(10000)
    existing_names = {_normalise_name(employee["display_name"]) for employee in existing_employees}

    employees = []
    for display_name in names:
        first_name, last_name = _employee_name_parts(display_name)
        employees.append({
            "service_number": "",
            "first_name": first_name,
            "last_name": last_name,
            "display_name": display_name,
            "status": "already_exists" if _normalise_name(display_name) in existing_names else "new",
        })

    return {
        "source_filename": filename,
        "source_sheet": source_sheet,
        "employees": employees,
        "new_count": sum(employee["status"] == "new" for employee in employees),
        "already_exists_count": sum(employee["status"] == "already_exists" for employee in employees),
        "duplicate_names": workbook_duplicates,
    }


@api_router.post("/employees/import-master")
async def import_master_employees(file: UploadFile = File(...)):
    """Import unique Master workbook names with blank service numbers and zero balances."""
    filename = file.filename or "Joe Bill Manager.xlsm"
    contents = await file.read()
    _, names, workbook_duplicates = _read_master_employee_names(contents, filename)
    existing_employees = await db.employees.find({}, {"_id": 0}).to_list(10000)
    existing_names = {_normalise_name(employee["display_name"]) for employee in existing_employees}

    added = 0
    skipped = 0
    errors = [f"Duplicate in workbook: {name}" for name in workbook_duplicates]
    for display_name in names:
        normalised = _normalise_name(display_name)
        if normalised in existing_names:
            skipped += 1
            continue
        first_name, last_name = _employee_name_parts(display_name)
        employee = Employee(
            service_number="",
            first_name=first_name,
            last_name=last_name,
            display_name=display_name,
            balance=0.0,
            active=True,
        )
        await db.employees.insert_one(employee.model_dump())
        existing_names.add(normalised)
        added += 1

    return {
        "added": added,
        "skipped": skipped + len(workbook_duplicates),
        "errors": errors,
        "message": f"Imported {added} employees from Print BILLS, skipped {skipped + len(workbook_duplicates)}",
    }

@api_router.put("/employees/{employee_id}", response_model=Employee)
async def update_employee(employee_id: str, update: EmployeeUpdate):
    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    
    update_dict = {k: v for k, v in update.model_dump().items() if v is not None}
    if not update_dict:
        raise HTTPException(status_code=400, detail="No fields to update")
    
    if update_dict.pop("blacklisted", None) is True:
        update_dict["committee_blacklisted"] = True
        update_dict["blacklisted"] = True

    # Handle balance changes with new blacklist logic
    if "balance" in update_dict:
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
    if await db.orders.find_one({"employee_id": employee_id}, {"_id": 0}):
        raise HTTPException(
            status_code=409,
            detail="This employee has order history, so their card must stay archived to protect billing history.",
        )

    shouts = await db.beer_shouts.find(
        {"shouter_employee_id": employee_id}, {"_id": 0}
    ).to_list(10000)
    uses = await db.beer_shout_uses.find(
        {"shouter_employee_id": employee_id}, {"_id": 0}
    ).to_list(10000)
    settled_shout_ids = {
        shout["id"]
        for shout in shouts
        if shout.get("status") == "ended" and shout.get("settlement_finalized_at")
    }
    if (
        any(
            shout.get("status") == "active" or not shout.get("settlement_finalized_at")
            for shout in shouts
        )
        or any(use.get("beer_shout_id") not in settled_shout_ids for use in uses)
    ):
        raise HTTPException(
            status_code=409,
            detail=(
                "This employee has an active or unsettled beer shout, so their card must "
                "stay archived until its settlement is safely finalized."
            ),
        )

    billing_cycles = await db.billing_cycles.find({}, {"_id": 0}).to_list(10000)
    if any(
        snapshot.get("employee_id") == employee_id
        for cycle in billing_cycles
        for snapshot in cycle.get("employee_snapshot", [])
    ):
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
    employee = await db.employees.find_one({"id": order.employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    if not employee.get("active", True):
        raise HTTPException(status_code=403, detail="Employee is archived")
    
    # Check if employee is blacklisted
    if employee.get("blacklisted"):
        raise HTTPException(status_code=403, detail="Employee is blacklisted")
    
    # Process order items
    order_items = []
    total_amount = 0.0
    
    for item_input in order.items:
        menu_item = await db.menu_items.find_one({"id": item_input.menu_item_id}, {"_id": 0})
        if not menu_item:
            raise HTTPException(status_code=404, detail=f"Menu item {item_input.menu_item_id} not found")

        if not menu_item.get("active", True):
            raise HTTPException(status_code=400, detail=f"{menu_item['name']} is archived and unavailable")
        
        # Check stock
        if menu_item["current_stock"] < item_input.quantity:
            raise HTTPException(status_code=400, detail=f"Insufficient stock for {menu_item['name']}")
        
        # Reduce stock
        await db.menu_items.update_one(
            {"id": item_input.menu_item_id},
            {"$inc": {"current_stock": -item_input.quantity}}
        )
        await _apply_pending_sale_price_if_empty(
            item_input.menu_item_id,
            int(menu_item["current_stock"]) - item_input.quantity,
        )
        if menu_item.get("discount_active") and menu_item["current_stock"] - item_input.quantity <= 0:
            # A discount ends when the ready-to-sell shelf/fridge stock sells out.
            # Storage stock deliberately does not keep a discount active.
            await db.menu_items.update_one(
                {"id": item_input.menu_item_id},
                {"$set": {"discount_active": False}},
            )
        
        # Record inventory history
        inv_history = InventoryHistory(
            menu_item_id=item_input.menu_item_id,
            menu_item_name=menu_item["name"],
            action="sale",
            quantity_change=-item_input.quantity,
            reason=f"Order by {employee['display_name']}",
            date=datetime.now(timezone.utc).isoformat()
        )
        await db.inventory_history.insert_one(inv_history.model_dump())
        
        # Create order item
        order_item_data = {
            "menu_item_id": item_input.menu_item_id,
            "menu_item_name": menu_item["name"],
            "quantity": item_input.quantity,
            "price_at_time": _sale_price(menu_item),
        }
        if menu_item.get("discount_active"):
            order_item_data.update({
                "regular_price_at_time": float(menu_item["price"]),
                "discounted": True,
            })
        order_item = OrderItem(**order_item_data)
        order_items.append(order_item)
        total_amount += _sale_price(menu_item) * item_input.quantity
    
    # Create order
    order_obj = Order(
        employee_id=order.employee_id,
        employee_name=employee["display_name"],
        order_date=datetime.now(timezone.utc).isoformat(),
        items=order_items,
        total_amount=total_amount,
        exported=False
    )
    await db.orders.insert_one(order_obj.model_dump())
    
    # Update employee balance
    new_balance = employee.get("balance", 0.0) + total_amount
    await db.employees.update_one(
        {"id": order.employee_id},
        {"$set": {"balance": new_balance}}
    )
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

    # Apply new order effects
    new_items = []
    total_amount = 0.0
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

        new_items.append(OrderItem(
            menu_item_id=item_input.menu_item_id,
            menu_item_name=menu_item["name"],
            quantity=item_input.quantity,
            price_at_time=_sale_price(menu_item)
        ))
        total_amount += _sale_price(menu_item) * item_input.quantity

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


@api_router.post("/inventory/move-to-sale")
async def move_inventory_to_sale(move: InventoryMoveToSale):
    """Move physical stock from storage to the shelf/fridge where it can be ordered."""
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
    current_price = float(menu_item["price"])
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
        return {"message": f"{move.quantity} {menu_item['name']} moved to shelf/fridge. The JoeRoom sale price remains ${current_price:.2f}."}
    if current_stock > 0 and has_different_incoming_price:
        next_price = float(updates.get("pending_sale_price", queued_price or incoming_price))
        return {"message": f"{move.quantity} {menu_item['name']} moved to shelf/fridge. Policy 2 keeps all mixed stock at ${current_price:.2f} until it is empty; ${next_price:.2f} will apply next."}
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


def _receipt_rows(blocks: List[Any]) -> List[Dict[str, Any]]:
    """Restore left-to-right rows from the local OCR engine's positioned blocks."""
    positioned = []
    for block in blocks or []:
        box, value, confidence = block
        xs = [point[0] for point in box]
        ys = [point[1] for point in box]
        positioned.append({"text": str(value).strip(), "confidence": float(confidence), "x": min(xs), "y": sum(ys) / len(ys), "height": max(ys) - min(ys)})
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


@api_router.post("/inventory/receipt-preview")
async def preview_receipts_locally(request: ReceiptPreviewRequest):
    """Free on-device receipt OCR. Images never leave the local JoeRoom backend."""
    global LOCAL_RECEIPT_OCR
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
    receipts = []
    for part in request.parts:
        try:
            encoded = part.file_data.split(",", 1)[1]
            image = cv2.imdecode(np.frombuffer(base64.b64decode(encoded), dtype=np.uint8), cv2.IMREAD_COLOR)
            if image is None:
                raise ValueError("Unsupported image")
            # Gentle contrast improvement helps faint thermal-paper text without
            # erasing the thin characters or receipt totals.
            image = cv2.convertScaleAbs(image, alpha=1.25, beta=-12)
            result, elapsed = LOCAL_RECEIPT_OCR(image)
            rows = _receipt_rows(result or [])
            receipts.append({"file_name": part.file_name, "rows": rows, "elapsed_seconds": round(sum(elapsed), 1)})
        except Exception as error:
            logger.exception("Could not read one receipt with the local OCR engine: %s", error)
            receipts.append({"file_name": part.file_name, "rows": [], "error": "Could not read this receipt."})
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
            "current_sale_price": item_details.get(line["menu_item_id"], {}).get("price"),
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
    pdf_filename = f"JoeRoom Sales Analysis - {start_date} to {end_date}.pdf"

    body_prefix = (
        "A JoeRoom billing cycle has been frozen and is ready for transfer.\n\n"
        f"Cycle: {cycle_name}\n"
        f"Period: {start_date} to {end_date}\n"
        f"Orders: {order_count}\n"
        f"Order value: ${total_amount:.2f}\n"
        f"Beer Shout settlements: {len(beer_shout_settlement_snapshot)} (${settlement_total:.2f})\n\n"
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
                + "Manually add the Beer Shouts sheet charges to Master, then transfer the normal ticks. "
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
            "Manually add the Beer Shouts sheet charges to Master, then transfer the normal ticks. "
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
) -> Tuple[Dict[str, Dict[str, Any]], List[Dict[str, Any]]]:
    """Build a full, alphabetised Joe Cabinet tick block and immutable order audit."""
    employee_billing: Dict[str, Dict[str, Any]] = {}
    order_snapshot: List[Dict[str, Any]] = []
    missing_employees: List[str] = []
    unsupported_items: List[str] = []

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
        billing_row["order_total"] += _to_money(order.get("total_amount", 0))
        # Shout-funded orders keep their recipient and stock history, but their
        # value is exported only through the Beer Shouts settlement sheet.
        if order["id"] in shout_order_ids:
            continue
        for item in order.get("items", []):
            price = _to_money(item.get("price_at_time"))
            quantity = item.get("quantity", 0)
            tick_price = price
            tick_quantity = quantity
            if price == Decimal("5.00"):
                tick_price = Decimal("2.50")
                tick_quantity = quantity * 2
            elif price not in TICK_PRICES:
                unsupported_items.append(
                    f"{item.get('menu_item_name', 'Unnamed item')} (${price:.2f})"
                )
                continue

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

    if missing_employees:
        names = ", ".join(sorted(set(missing_employees)))
        raise HTTPException(
            status_code=409,
            detail=f"Cannot freeze this cycle because these ordered employees no longer exist: {names}.",
        )
    if unsupported_items:
        items = ", ".join(sorted(set(unsupported_items)))
        raise HTTPException(
            status_code=422,
            detail=(
                "Tick-transfer exports support $0.50 to $5.00 items; every $5.00 item "
                f"is represented as two $2.50 ticks. Update these items before freezing: {items}."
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


def _create_tick_transfer_workbook(
    employee_billing: Dict[str, Dict[str, Any]],
    order_snapshot: List[Dict[str, Any]],
    cycle_name: str,
    start_date: str,
    end_date: str,
    beer_shout_settlement_snapshot: List[Dict[str, Any]],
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

    headers = ["Service Number", "Employee Name"] + TICK_HEADERS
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
        ])

    ticks_sheet.column_dimensions["A"].width = 18
    ticks_sheet.column_dimensions["B"].width = 28
    for column in range(3, len(headers) + 1):
        ticks_sheet.column_dimensions[get_column_letter(column)].width = 11
        for row in range(2, len(employee_billing) + 2):
            ticks_sheet.cell(row=row, column=column).alignment = Alignment(horizontal="center")

    audit_sheet = workbook.create_sheet("Cycle Snapshot")
    audit_sheet.sheet_view.showGridLines = False
    audit_sheet.append(["Frozen Joe Cabinet Billing Cycle"])
    audit_sheet["A1"].font = Font(bold=True, size=14, color="FFFFFF")
    audit_sheet["A1"].fill = PatternFill("solid", fgColor="0F766E")
    audit_sheet.merge_cells("A1:I1")
    audit_sheet.append(["Cycle", cycle_name])
    audit_sheet.append(["Orders included", len(order_snapshot)])
    audit_sheet.append(["Period", f"{start_date} to {end_date}"])
    audit_sheet.append([])
    audit_headers = [
        "Order Date", "Service Number", "Employee Name", "Item", "Unit Price",
        "Quantity", "Tick Price", "Tick Quantity", "Line Total",
    ]
    audit_sheet.append(audit_headers)
    for cell in audit_sheet[6]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="334155")
        cell.alignment = Alignment(horizontal="center")
    for row in order_snapshot:
        audit_sheet.append([
            row["order_date"], row["service_number"], row["employee_name"], row["item_name"],
            row["unit_price"], row["quantity"], row["tick_price"], row["tick_quantity"], row["line_total"],
        ])
    audit_sheet.freeze_panes = "A7"
    audit_sheet.auto_filter.ref = f"A6:I{len(order_snapshot) + 6}"
    for column, width in {"A": 27, "B": 18, "C": 28, "D": 28, "E": 13, "F": 10, "G": 13, "H": 14, "I": 13}.items():
        audit_sheet.column_dimensions[column].width = width
    for row in range(7, len(order_snapshot) + 7):
        audit_sheet.cell(row=row, column=5).number_format = '$#,##0.00'
        audit_sheet.cell(row=row, column=7).number_format = '$#,##0.00'
        audit_sheet.cell(row=row, column=9).number_format = '$#,##0.00'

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
    active_employee_ids = {
        employee["id"] for employee in employees if employee.get("active", True)
    }
    employees_by_name: Dict[str, List[Dict[str, Any]]] = {}
    for employee in employees:
        employees_by_name.setdefault(_normalise_name(employee["display_name"]), []).append(employee)
    frozen_names: Dict[str, List[Dict[str, Any]]] = {}
    for snapshot in cycle.get("employee_snapshot", []):
        employee = employees_by_id.get(snapshot["employee_id"])
        if employee:
            frozen_names.setdefault(_normalise_name(snapshot["employee_name"]), []).append(employee)

    duplicate_rows: List[str] = []
    unknown_names: List[str] = []
    ambiguous_names: List[str] = []
    matched_rows: List[Dict[str, Any]] = []
    seen_names = set()
    open_amounts = await _open_order_amounts()
    open_shout_amounts = await _open_beer_shout_settlement_amounts(cycle["frozen_at"])

    for row in parsed["rows"]:
        normalised = _normalise_name(row["employee_name"])
        if normalised in seen_names:
            duplicate_rows.append(row["employee_name"])
            continue
        seen_names.add(normalised)
        # Prefer the name frozen into this cycle. This lets a committee rename an
        # employee after the transfer without making the returned Master bill fail.
        matches = frozen_names.get(normalised) or employees_by_name.get(normalised, [])
        if not matches:
            unknown_names.append(row["employee_name"])
            continue
        if len(matches) > 1:
            ambiguous_names.append(row["employee_name"])
            continue
        employee = matches[0]
        official_total = row["total"]
        post_export_amount = (
            open_amounts.get(employee["id"], Decimal("0.00"))
            + open_shout_amounts.get(employee["id"], Decimal("0.00"))
        )
        matched_rows.append({
            "employee_id": employee["id"],
            "employee_name": employee["display_name"],
            "official_total": float(official_total),
            "post_export_amount": float(post_export_amount),
            "resulting_balance": float(official_total + post_export_amount),
        })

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
async def get_current_billing_cycle():
    open_orders = await db.orders.find({"exported": False}, {"_id": 0}).to_list(10000)
    open_shout_settlements = await _unexported_beer_shout_settlements()
    pending_cycle = await _frozen_cycle()
    start_date, end_date = await _default_billing_period(open_orders)
    return {
        "start_date": start_date,
        "end_date": end_date,
        "orders_waiting": len(open_orders),
        "total_amount": float(sum((_to_money(order["total_amount"]) for order in open_orders), Decimal("0.00"))),
        "beer_shout_settlements_waiting": len(open_shout_settlements),
        "beer_shout_settlement_amount": float(sum(
            (_to_money(shout["settlement_amount"]) for shout in open_shout_settlements),
            Decimal("0.00"),
        )),
        "pending_frozen_cycle": _serialize_cycle(pending_cycle) if pending_cycle else None,
        "can_freeze": pending_cycle is None and bool(open_orders or open_shout_settlements),
    }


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

        if not orders and not settlement_records:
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
                orders, employees, shout_order_ids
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
            transfer_snapshot = _create_tick_transfer_workbook(
                employee_billing,
                order_snapshot,
                cycle_name,
                start_date,
                end_date,
                beer_shout_settlement_snapshot,
            )
            cycle_id = str(uuid.uuid4())
            employee_snapshot = [
                {
                    "employee_id": row["employee_id"],
                    "employee_name": row["employee_name"],
                    "service_number": row["service_number"],
                    "order_total": float(row["order_total"]),
                    "ticks": {f"${price:.2f}": row["ticks"][price] for price in TICK_PRICES},
                }
                for row in sorted(employee_billing.values(), key=lambda item: _normalise_name(item["employee_name"]))
            ]
            total_amount = sum((row["order_total"] for row in employee_billing.values()), Decimal("0.00"))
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
            session.commit()

    for employee_id in set(finalized_shouter_ids):
        await check_and_update_blacklist(employee_id)
    if no_billable_data:
        raise HTTPException(
            status_code=404,
            detail="There are no waiting orders or Beer Shout settlements to freeze into a billing cycle.",
        )

    await db.settings.update_one({}, {"$set": {"last_billing_export_date": frozen_at}})

    email_delivery = await _send_billing_cycle_email(
        cycle_name,
        start_date,
        end_date,
        transfer_filename,
        transfer_snapshot,
        len(orders),
        total_amount,
        beer_shout_settlement_snapshot,
    )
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
    delivery_reason = str(email_delivery.get("reason", "")).replace("\r", " ").replace("\n", " ")[:240]

    return StreamingResponse(
        io.BytesIO(transfer_snapshot),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{transfer_filename}"',
            "X-Billing-Cycle-ID": cycle_id,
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
    return StreamingResponse(
        io.BytesIO(cycle["transfer_snapshot"]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{cycle["transfer_filename"]}"'},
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
    cycle = await db.billing_cycles.find_one({"id": cycle_id}, {"_id": 0})
    if not cycle:
        raise HTTPException(status_code=404, detail="Billing cycle not found.")
    if cycle["status"] != "frozen":
        raise HTTPException(status_code=409, detail="This billing cycle has already been reconciled.")

    filename = file.filename or "Print BILLS.xlsx"
    contents = await file.read()
    parsed = await _parse_print_bills_upload(contents, filename)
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
        await db.employees.update_one(
            {"id": row["employee_id"]},
            {"$set": {"balance": row["resulting_balance"]}},
        )
        await check_and_update_blacklist(row["employee_id"])

    archived_removed_employees = []
    for removed in validation["removed_from_print_bills"]:
        if not removed["card_is_active"]:
            continue
        await db.employees.update_one(
            {"id": removed["employee_id"]},
            {"$set": {"active": False}},
        )
        archived_removed_employees.append(removed["employee_name"])

    reconciled_at = datetime.now(timezone.utc).isoformat()
    await db.billing_cycles.update_one(
        {"id": cycle_id},
        {"$set": {
            "status": "reconciled",
            "final_bills_snapshot": contents,
            "final_bills_filename": filename,
            "final_totals": validation["matched_rows"],
            "removed_from_print_bills": validation["removed_from_print_bills"],
            "reconciled_at": reconciled_at,
        }},
    )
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
        "archived_removed_employees": archived_removed_employees,
    }


@api_router.get("/billing/cycles/{cycle_id}/final-bills")
async def download_final_bills_snapshot(cycle_id: str):
    cycle = await db.billing_cycles.find_one({"id": cycle_id}, {"_id": 0})
    if not cycle:
        raise HTTPException(status_code=404, detail="Billing cycle not found.")
    if not cycle.get("final_bills_snapshot"):
        raise HTTPException(status_code=404, detail="This cycle has no imported Print BILLS snapshot yet.")
    return StreamingResponse(
        io.BytesIO(cycle["final_bills_snapshot"]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{cycle["final_bills_filename"]}"'},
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
