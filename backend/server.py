from database import DATABASE_PATH, create_db_and_tables, db, engine
from fastapi import FastAPI, APIRouter, File, HTTPException, UploadFile
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import Any, Dict, List, Optional, Tuple
import uuid
from datetime import datetime, timezone, timedelta
from decimal import Decimal, InvalidOperation
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl import load_workbook
import io
import json
import sqlite3
import zipfile
from fastapi.responses import StreamingResponse

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

MAX_BACKUP_BYTES = 128 * 1024 * 1024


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
    app_version: str = "1.0.0"
    warning_balance_threshold: float = 40.0
    warning_days_threshold: int = 14
    blacklist_balance_threshold: float = 100.0
    blacklist_days_threshold: int = 28

class SettingsUpdate(BaseModel):
    committee_pin: Optional[str] = None
    last_billing_export_date: Optional[str] = None
    warning_balance_threshold: Optional[float] = None
    warning_days_threshold: Optional[int] = None
    blacklist_balance_threshold: Optional[float] = None
    blacklist_days_threshold: Optional[int] = None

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
    committee_blacklisted: bool = False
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
    photo: Optional[str] = None

class MenuItem(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    category: str
    price_group: str
    price: float
    current_stock: int
    reorder_level: int
    active: bool = True

class MenuItemCreate(BaseModel):
    name: str
    category: str
    price_group: str
    price: float
    current_stock: int
    reorder_level: int
    active: bool = True
class MenuItemUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    price_group: Optional[str] = None
    price: Optional[float] = None
    current_stock: Optional[int] = None
    reorder_level: Optional[int] = None
    active: Optional[bool] = None

class OrderItemInput(BaseModel):
    menu_item_id: str
    quantity: int = Field(gt=0)

class OrderCreate(BaseModel):
    employee_id: str
    items: List[OrderItemInput]

class OrderEditRequest(BaseModel):
    employee_id: Optional[str] = None
    items: Optional[List[OrderItemInput]] = None

class OrderItem(BaseModel):
    model_config = ConfigDict(extra="ignore")
    menu_item_id: str
    menu_item_name: str
    quantity: int
    price_at_time: float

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
    reason: Optional[str] = ""

class InventoryHistory(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    menu_item_id: str
    menu_item_name: str
    action: str
    quantity_change: int
    reason: str
    date: str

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
        "app_version": "1.0.0",
        "warning_balance_threshold": 40.0,
        "warning_days_threshold": 14,
        "blacklist_balance_threshold": 100.0,
        "blacklist_days_threshold": 28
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
        "app_version": "1.0.0",
        "warning_balance_threshold": 40.0,
        "warning_days_threshold": 14,
        "blacklist_balance_threshold": 100.0,
        "blacklist_days_threshold": 28
    }
    updates = {}
    for k, v in defaults.items():
        if k not in settings:
            settings[k] = v
            updates[k] = v
    if updates:
        await db.settings.update_one({}, {"$set": updates})
    return settings

@api_router.put("/settings")
async def update_settings(update: SettingsUpdate):
    update_dict = {k: v for k, v in update.model_dump().items() if v is not None}
    if not update_dict:
        raise HTTPException(status_code=400, detail="No fields to update")
    
    await db.settings.update_one({}, {"$set": update_dict})
    return {"message": "Settings updated successfully"}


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
    query = {"active": True} if active_only else {}
    employees = await db.employees.find(query, {"_id": 0}).sort("display_name", 1).to_list(1000)
    return employees

@api_router.get("/employees/{employee_id}", response_model=Employee)
async def get_employee(employee_id: str):
    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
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
    return employee_obj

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

@api_router.post("/employees/{employee_id}/remove-blacklist")
async def remove_blacklist(employee_id: str):
    await db.employees.update_one(
        {"id": employee_id},
        {"$set": {"blacklisted": False, "committee_blacklisted": False, "balance_exceeded_since": None}}
    )
    return {"message": "Blacklist removed"}

async def check_and_update_blacklist(employee_id: str):
    """Check employee's balance against thresholds and update blacklist/warning status."""
    settings = await db.settings.find_one({}, {"_id": 0}) or {}
    warning_threshold = settings.get("warning_balance_threshold", 40.0)
    blacklist_threshold = settings.get("blacklist_balance_threshold", 100.0)
    blacklist_days = settings.get("blacklist_days_threshold", 28)

    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        return

    updates = {}
    balance = employee.get("balance", 0.0)
    exceeded_since = employee.get("balance_exceeded_since")
    committee_blacklisted = employee.get("committee_blacklisted", False)

    # Track when balance first exceeded warning threshold
    if balance > warning_threshold:
        if not exceeded_since:
            updates["balance_exceeded_since"] = datetime.now(timezone.utc).isoformat()
            exceeded_since = updates["balance_exceeded_since"]
    else:
        if exceeded_since:
            updates["balance_exceeded_since"] = None
            exceeded_since = None

    # Auto blacklist logic: balance > blacklist_threshold for > blacklist_days
    should_blacklist = False
    if exceeded_since and balance > blacklist_threshold:
        exceeded_date = datetime.fromisoformat(exceeded_since)
        days_diff = (datetime.now(timezone.utc) - exceeded_date).days
        if days_diff >= blacklist_days:
            should_blacklist = True

    # Committee blacklist stays regardless; combine with auto
    updates["blacklisted"] = should_blacklist or committee_blacklisted

    if updates:
        await db.employees.update_one({"id": employee_id}, {"$set": updates})

@api_router.post("/employees/{employee_id}/committee-blacklist")
async def committee_blacklist_employee(employee_id: str):
    await db.employees.update_one(
        {"id": employee_id},
        {"$set": {"committee_blacklisted": True, "blacklisted": True}}
    )
    return {"message": "Employee blacklisted by committee"}

@api_router.get("/employees/{employee_id}/warning-status")
async def get_employee_warning_status(employee_id: str):
    """Return whether employee should see a warning at login."""
    settings = await db.settings.find_one({}, {"_id": 0}) or {}
    warning_threshold = settings.get("warning_balance_threshold", 40.0)
    warning_days = settings.get("warning_days_threshold", 14)

    employee = await db.employees.find_one({"id": employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    exceeded_since = employee.get("balance_exceeded_since")
    balance = employee.get("balance", 0.0)

    if balance > warning_threshold and exceeded_since:
        exceeded_date = datetime.fromisoformat(exceeded_since)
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
    return menu_items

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
            popular_items.append(menu_item)

    return popular_items

@api_router.get("/menu-items/{item_id}", response_model=MenuItem)
async def get_menu_item(item_id: str):
    item = await db.menu_items.find_one({"id": item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found")
    return item

@api_router.post("/menu-items", response_model=MenuItem)
async def create_menu_item(item: MenuItemCreate):
    item_obj = MenuItem(**item.model_dump())
    await db.menu_items.insert_one(item_obj.model_dump())
    return item_obj

@api_router.put("/menu-items/{item_id}", response_model=MenuItem)
async def update_menu_item(item_id: str, update: MenuItemUpdate):
    item = await db.menu_items.find_one({"id": item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found")
    
    update_dict = {k: v for k, v in update.model_dump().items() if v is not None}
    if not update_dict:
        raise HTTPException(status_code=400, detail="No fields to update")
    
    await db.menu_items.update_one({"id": item_id}, {"$set": update_dict})
    updated_item = await db.menu_items.find_one({"id": item_id}, {"_id": 0})
    return updated_item

@api_router.delete("/menu-items/{item_id}")
async def delete_menu_item(item_id: str):
    item = await db.menu_items.find_one({"id": item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Menu item not found")
    await db.menu_items.update_one({"id": item_id}, {"$set": {"active": False}})
    return {"message": "Menu item archived. It is hidden from ordering and can be restored later."}

# =====================
# ORDERS
# =====================

@api_router.post("/orders", response_model=Order)
async def create_order(order: OrderCreate):
    # Get employee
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
        order_item = OrderItem(
            menu_item_id=item_input.menu_item_id,
            menu_item_name=menu_item["name"],
            quantity=item_input.quantity,
            price_at_time=menu_item["price"]
        )
        order_items.append(order_item)
        total_amount += menu_item["price"] * item_input.quantity
    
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
            price_at_time=menu_item["price"]
        ))
        total_amount += menu_item["price"] * item_input.quantity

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

@api_router.post("/inventory/adjust")
async def adjust_inventory(adjustment: InventoryAdjustment):
    menu_item = await db.menu_items.find_one({"id": adjustment.menu_item_id}, {"_id": 0})
    if not menu_item:
        raise HTTPException(status_code=404, detail="Menu item not found")
    
    await db.menu_items.update_one(
        {"id": adjustment.menu_item_id},
        {"$inc": {"current_stock": adjustment.quantity_change}}
    )
    
    # Record history
    action = "restock" if adjustment.quantity_change > 0 else "adjustment"
    reason = adjustment.reason if adjustment.reason else ("Restock" if adjustment.quantity_change > 0 else "Stock adjustment")
    inv_history = InventoryHistory(
        menu_item_id=adjustment.menu_item_id,
        menu_item_name=menu_item["name"],
        action=action,
        quantity_change=adjustment.quantity_change,
        reason=reason,
        date=datetime.now(timezone.utc).isoformat()
    )
    await db.inventory_history.insert_one(inv_history.model_dump())
    
    return {"message": "Inventory adjusted successfully"}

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
    low_stock = [item for item in all_items if item["current_stock"] < item["reorder_level"]]
    return low_stock

@api_router.get("/inventory/shopping-list")
async def get_shopping_list():
    all_items = await db.menu_items.find({"active": True}, {"_id": 0}).to_list(1000)
    shopping_list = []
    for item in all_items:
        if item["current_stock"] < item["reorder_level"]:
            suggested_quantity = item["reorder_level"] - item["current_stock"]
            shopping_list.append({
                "name": item["name"],
                "current_stock": item["current_stock"],
                "reorder_level": item["reorder_level"],
                "suggested_quantity": suggested_quantity
            })
    return shopping_list

@api_router.get("/inventory/shopping-list/export")
async def export_shopping_list():
    """Export low stock shopping list as Excel."""
    all_items = await db.menu_items.find({"active": True}, {"_id": 0}).sort("category", 1).to_list(1000)
    low_stock = [i for i in all_items if i["current_stock"] < i["reorder_level"]]
    if not low_stock:
        raise HTTPException(status_code=404, detail="No low stock items to export")

    wb = Workbook()
    ws = wb.active
    ws.title = "Shopping List"

    # Title row
    ws.append([f"Joe Room Shopping List - {datetime.now(timezone.utc).strftime('%d %b %Y')}"])
    ws["A1"].font = Font(bold=True, size=14)
    ws.merge_cells("A1:E1")
    ws.append([])

    # Header row
    headers = ["Item Name", "Category", "Current Stock", "Reorder Level", "Suggested Qty to Buy"]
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
            item["reorder_level"],
            suggested
        ])

    # Auto-size columns
    for col_idx, col_letter in enumerate(["A", "B", "C", "D", "E"], start=1):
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

@api_router.get("/reports/dashboard")
async def get_dashboard_stats():
    # Orders waiting for billing
    unexported_orders = await db.orders.count_documents({"exported": False})
    
    # Total sales since last export
    unexported_orders_list = await db.orders.find({"exported": False}, {"_id": 0}).to_list(1000)
    total_sales = sum(order.get("total_amount", 0) for order in unexported_orders_list)
    
    # Low stock items
    all_items = await db.menu_items.find({"active": True}, {"_id": 0}).to_list(1000)
    low_stock_count = sum(1 for item in all_items if item["current_stock"] < item["reorder_level"])
    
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
        "employee_count": len(cycle.get("employee_snapshot", [])),
        "transfer_filename": cycle["transfer_filename"],
        "final_bills_filename": cycle.get("final_bills_filename"),
        "reconciled_at": cycle.get("reconciled_at"),
        "final_total_count": len(cycle.get("final_totals", [])),
    }


async def _frozen_cycle() -> Optional[Dict[str, Any]]:
    cycles = await db.billing_cycles.find({"status": "frozen"}, {"_id": 0}).to_list(10)
    if not cycles:
        return None
    return max(cycles, key=lambda cycle: _parse_iso_datetime(cycle["frozen_at"]))


async def _build_tick_transfer_data(orders: List[Dict[str, Any]]) -> Tuple[Dict[str, Dict[str, Any]], List[Dict[str, Any]]]:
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
    employees = await db.employees.find({}, {"_id": 0}).to_list(10000)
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
) -> bytes:
    """Create a paste-ready tick sheet without modifying the Master workbook."""
    workbook = Workbook()
    ticks_sheet = workbook.active
    ticks_sheet.title = "Tick Transfer"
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
        post_export_amount = open_amounts.get(employee["id"], Decimal("0.00"))
        matched_rows.append({
            "employee_id": employee["id"],
            "employee_name": employee["display_name"],
            "official_total": float(official_total),
            "post_export_amount": float(post_export_amount),
            "resulting_balance": float(official_total + post_export_amount),
        })

    imported_ids = {row["employee_id"] for row in matched_rows}
    missing_names = []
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

        missing_names.append(frozen_name)

    issues = {
        "unknown_names": sorted(set(unknown_names)),
        "duplicate_names": sorted(set(duplicate_rows)),
        "ambiguous_names": sorted(set(ambiguous_names)),
        "missing_cycle_names": sorted(missing_names),
        "invalid_rows": parsed["invalid_rows"],
    }
    can_import = not any(issues.values()) and bool(matched_rows)
    return {
        "cycle_id": cycle["id"],
        "sheet_name": parsed["sheet_name"],
        "rows_found": len(parsed["rows"]),
        "matched_rows": sorted(matched_rows, key=lambda row: _normalise_name(row["employee_name"])),
        "resolved_snapshot_names": resolved_snapshot_names,
        "issues": issues,
        "can_import": can_import,
    }


@api_router.get("/billing/cycles/current")
async def get_current_billing_cycle():
    open_orders = await db.orders.find({"exported": False}, {"_id": 0}).to_list(10000)
    pending_cycle = await _frozen_cycle()
    today = datetime.now(timezone.utc).date()
    if open_orders:
        order_dates = [_parse_iso_datetime(order["order_date"]).date() for order in open_orders]
        start_date = min(order_dates).isoformat()
    else:
        start_date = (today - timedelta(days=13)).isoformat()
    return {
        "start_date": start_date,
        "end_date": today.isoformat(),
        "orders_waiting": len(open_orders),
        "total_amount": float(sum((_to_money(order["total_amount"]) for order in open_orders), Decimal("0.00"))),
        "pending_frozen_cycle": _serialize_cycle(pending_cycle) if pending_cycle else None,
        "can_freeze": pending_cycle is None and bool(open_orders),
    }


@api_router.get("/billing/cycles")
async def get_billing_cycles():
    cycles = await db.billing_cycles.find({}, {"_id": 0}).to_list(1000)
    cycles.sort(key=lambda cycle: _parse_iso_datetime(cycle["frozen_at"]), reverse=True)
    return [_serialize_cycle(cycle) for cycle in cycles]


@api_router.post("/billing/cycles/freeze")
async def freeze_billing_cycle(request: BillingCycleFreezeRequest):
    existing_frozen_cycle = await _frozen_cycle()
    if existing_frozen_cycle:
        raise HTTPException(
            status_code=409,
            detail=(
                f"{existing_frozen_cycle['cycle_name']} is still awaiting its final Print BILLS import. "
                "Import it before freezing the next cycle."
            ),
        )

    orders = await db.orders.find({"exported": False}, {"_id": 0}).to_list(10000)
    if not orders:
        raise HTTPException(status_code=404, detail="There are no waiting orders to freeze into a billing cycle.")

    employee_billing, order_snapshot = await _build_tick_transfer_data(orders)
    order_dates = [_parse_iso_datetime(order["order_date"]).date() for order in orders]
    start_date = min(order_dates).isoformat()
    end_date = max(order_dates).isoformat()
    cycle_name = (request.cycle_name or "").strip() or f"Billing cycle {start_date} to {end_date}"
    frozen_at = datetime.now(timezone.utc).isoformat()
    transfer_filename = _safe_cycle_filename(start_date, end_date)
    transfer_snapshot = _create_tick_transfer_workbook(
        employee_billing, order_snapshot, cycle_name, start_date, end_date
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
        "order_ids": [order["id"] for order in orders],
        "transfer_snapshot": transfer_snapshot,
        "transfer_filename": transfer_filename,
        "final_bills_snapshot": None,
        "final_bills_filename": None,
        "final_totals": [],
        "reconciled_at": None,
    }
    await db.billing_cycles.insert_one(cycle)
    await db.orders.update_many(
        {"id": {"$in": cycle["order_ids"]}},
        {"$set": {"exported": True, "export_date": frozen_at}},
    )
    await db.settings.update_one({}, {"$set": {"last_billing_export_date": frozen_at}})

    return StreamingResponse(
        io.BytesIO(transfer_snapshot),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{transfer_filename}"',
            "X-Billing-Cycle-ID": cycle_id,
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

    reconciled_at = datetime.now(timezone.utc).isoformat()
    await db.billing_cycles.update_one(
        {"id": cycle_id},
        {"$set": {
            "status": "reconciled",
            "final_bills_snapshot": contents,
            "final_bills_filename": filename,
            "final_totals": validation["matched_rows"],
            "reconciled_at": reconciled_at,
        }},
    )
    return {
        "message": "Final Print BILLS totals imported. New purchases were retained in each balance.",
        "cycle_id": cycle_id,
        "reconciled_at": reconciled_at,
        "updated_employees": len(validation["matched_rows"]),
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
    return await freeze_billing_cycle(BillingCycleFreezeRequest(cycle_name=request.cycle_name))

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
