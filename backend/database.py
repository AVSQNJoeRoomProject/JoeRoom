from pathlib import Path
from datetime import datetime
import os
import shutil
import sqlite3
import sys
from typing import Any, Dict, List, Optional, Type

from sqlalchemy import JSON, Column, LargeBinary, func, inspect, text
from sqlmodel import Field, SQLModel, Session, create_engine, select

# Source mode uses the project backend folder. Packaged mode uses Local AppData
# so installers never overwrite the live roster/billing database. On the first
# upgraded launch, copy the legacy database from the old resources folder.
configured_db_path = os.environ.get("JOE_ROOM_DB_PATH")
if configured_db_path:
    DATABASE_PATH = Path(configured_db_path)
elif getattr(sys, "frozen", False):
    DB_DIR = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "JoeRoom" / "database"
    legacy_database_path = Path(sys.executable).parent / "database" / "JoeRoom.db"
    DATABASE_PATH = DB_DIR / "JoeRoom.db"
    if not DATABASE_PATH.exists() and legacy_database_path.exists():
        DB_DIR.mkdir(parents=True, exist_ok=True)
        shutil.copy2(legacy_database_path, DATABASE_PATH)
else:
    DB_DIR = Path(__file__).parent / "database"
    DATABASE_PATH = DB_DIR / "JoeRoom.db"

DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
DATABASE_URL = f"sqlite:///{DATABASE_PATH}"

engine = create_engine(
    DATABASE_URL,
    echo=False,
    connect_args={"check_same_thread": False},
)


class SettingsDB(SQLModel, table=True):
    __tablename__ = "settings"

    id: Optional[int] = Field(default=None, primary_key=True)
    committee_pin: str
    setup_completed: bool = False
    last_billing_export_date: Optional[str] = None
    app_version: str = "1.0.0"
    warning_balance_threshold: float = 40.0
    warning_days_threshold: int = 14
    blacklist_balance_threshold: float = 100.0
    blacklist_days_threshold: int = 28
    immediate_blacklist_balance_threshold: float = 200.0
    committee_notification_email: str = ""
    social_club_pin: str = ""
    theme_mode: str = "standard"
    variance_missing_units_threshold: int = 2
    variance_loss_value_threshold: float = 10.0


class EmployeeDB(SQLModel, table=True):
    __tablename__ = "employees"

    id: str = Field(primary_key=True)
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
    # Pie Day orders are reserved while the event is active.  The reservation
    # is included in the displayed balance, then released (without changing
    # the balance) when the immutable Pie Day charge is finalized.
    pie_day_reserved: float = 0.0
    merged_into_employee_id: Optional[str] = None
    merged_at: Optional[str] = None
    merge_reason: Optional[str] = None
    merged_balance_snapshot: Optional[float] = None


class MenuItemDB(SQLModel, table=True):
    __tablename__ = "menu_items"

    id: str = Field(primary_key=True)
    name: str
    category: str
    price_group: str = ""
    price: float
    current_stock: int
    storage_stock: int = 0
    reorder_level: int
    reorder_trigger_level: int = 0
    active: bool = True
    discount_active: bool = False
    discount_price: Optional[float] = None
    created_at: Optional[str] = None
    cost_price: Optional[float] = None
    # Policy 2: a higher future price waits until the mixed fridge/shelf stock
    # is empty. Existing orders retain their immutable price_at_time value.
    pending_sale_price: Optional[float] = None
    # Retains the batch details behind the queued price so a later batch can be
    # compared clearly before physically mixing differently priced stock.
    pending_sale_price_context: Optional[Dict[str, Any]] = Field(
        default=None,
        sa_column=Column(JSON, nullable=True),
    )


class OrderDB(SQLModel, table=True):
    __tablename__ = "orders"

    id: str = Field(primary_key=True)
    employee_id: str
    employee_name: str
    order_date: str
    items: List[Dict[str, Any]] = Field(
        default_factory=list,
        sa_column=Column(JSON, nullable=False),
    )
    total_amount: float
    exported: bool = False
    export_date: Optional[str] = None


class MerchItemDB(SQLModel, table=True):
    __tablename__ = "merch_items"

    id: str = Field(primary_key=True)
    name: str
    category: str = "SQN Merch"
    price: float
    cost_price: Optional[float] = None
    current_stock: int = 0
    active: bool = True
    created_at: str
    updated_at: str


class MerchPurchaseDB(SQLModel, table=True):
    __tablename__ = "merch_purchases"

    id: str = Field(primary_key=True)
    employee_id: str
    employee_name: str
    items: List[Dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    total_amount: float
    purchased_at: str
    exported: bool = False
    exported_cycle_id: Optional[str] = None


class InventoryVarianceDB(SQLModel, table=True):
    __tablename__ = "inventory_variances"

    id: str = Field(primary_key=True)
    menu_item_id: str
    menu_item_name: str
    stock_location: str
    expected_quantity: int
    actual_quantity: int
    variance_quantity: int
    unit_cost: float
    retail_price: float
    loss_value: float
    attention: bool = False
    missing_units_threshold: int = 2
    loss_value_threshold: float = 10.0
    note: str = ""
    confirmed_at: str


class InventoryHistoryDB(SQLModel, table=True):
    __tablename__ = "inventory_history"

    id: str = Field(primary_key=True)
    menu_item_id: str
    menu_item_name: str
    action: str
    quantity_change: int
    stock_location: str = "ready"
    reason: str
    date: str


class RestockRunDB(SQLModel, table=True):
    """One committee supermarket run; may contain several receipts."""
    __tablename__ = "restock_runs"

    id: str = Field(primary_key=True)
    restock_date: str
    supplier_summary: str = ""
    receipt_files: List[Dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    notes: str = ""
    created_at: str


class RestockLineDB(SQLModel, table=True):
    """Auditable supplier line mapped to one JoeRoom menu item."""
    __tablename__ = "restock_lines"

    id: str = Field(primary_key=True)
    restock_run_id: str
    menu_item_id: str
    menu_item_name: str
    receipt_description: str
    pack_count: int
    units_per_pack: int
    total_units: int
    total_cost: float
    unit_cost: float
    future_sale_price: float
    storage_quantity: int
    ready_quantity: int = 0
    created_at: str


class RestockCorrectionDB(SQLModel, table=True):
    """Append-only corrections to completed restock lines."""
    __tablename__ = "restock_corrections"

    id: str = Field(primary_key=True)
    restock_line_id: str
    restock_run_id: str
    menu_item_id: str
    old_values: Dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    new_values: Dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    correction_type: str = "edit"
    reason: str
    created_at: str


class ExportHistoryDB(SQLModel, table=True):
    __tablename__ = "export_history"

    id: str = Field(primary_key=True)
    export_date: str
    start_date: str
    end_date: str
    total_orders: int
    total_amount: float
    cycle_name: Optional[str] = None


class BillingCycleDB(SQLModel, table=True):
    """Immutable records for a transferred Joe Cabinet billing cycle."""

    __tablename__ = "billing_cycles"

    id: str = Field(primary_key=True)
    cycle_name: str
    start_date: str
    end_date: str
    frozen_at: str
    status: str = "frozen"
    total_orders: int
    total_amount: float
    employee_snapshot: List[Dict[str, Any]] = Field(
        default_factory=list,
        sa_column=Column(JSON, nullable=False),
    )
    order_ids: List[str] = Field(
        default_factory=list,
        sa_column=Column(JSON, nullable=False),
    )
    beer_shout_settlement_ids: List[str] = Field(
        default_factory=list,
        sa_column=Column(JSON, nullable=False),
    )
    beer_shout_settlement_snapshot: List[Dict[str, Any]] = Field(
        default_factory=list,
        sa_column=Column(JSON, nullable=False),
    )
    pie_day_ledger_entry_ids: List[str] = Field(
        default_factory=list,
        sa_column=Column(JSON, nullable=False),
    )
    pie_day_billing_snapshot: List[Dict[str, Any]] = Field(
        default_factory=list,
        sa_column=Column(JSON, nullable=False),
    )
    merch_purchase_ids: List[str] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    merch_billing_snapshot: List[Dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    transfer_snapshot: bytes = Field(sa_column=Column(LargeBinary, nullable=False))
    transfer_filename: str
    final_bills_snapshot: Optional[bytes] = Field(
        default=None,
        sa_column=Column(LargeBinary, nullable=True),
    )
    final_bills_filename: Optional[str] = None
    final_totals: List[Dict[str, Any]] = Field(
        default_factory=list,
        sa_column=Column(JSON, nullable=False),
    )
    removed_from_print_bills: List[Dict[str, Any]] = Field(
        default_factory=list,
        sa_column=Column(JSON, nullable=False),
    )
    reconciled_at: Optional[str] = None


class BeerShoutDB(SQLModel, table=True):
    """A time-limited shout plus its single finalized settlement."""

    __tablename__ = "beer_shouts"

    id: str = Field(primary_key=True)
    shouter_employee_id: str
    shouter_name: str
    maximum_amount: float
    amount_used: float = 0.0
    started_at: str
    expires_at: str
    status: str = "active"
    ended_at: Optional[str] = None
    end_reason: Optional[str] = None
    settlement_amount: Optional[float] = None
    settlement_finalized_at: Optional[str] = None


class BeerShoutUseDB(SQLModel, table=True):
    """Immutable audit record for drinks paid from a selected shout."""

    __tablename__ = "beer_shout_uses"

    id: str = Field(primary_key=True)
    beer_shout_id: str
    order_id: str
    shouter_employee_id: str
    shouter_name: str
    recipient_employee_id: str
    recipient_name: str
    menu_item_id: str
    menu_item_name: str
    quantity: int
    unit_price: float
    total_amount: float
    used_at: str


class PieDayEventDB(SQLModel, table=True):
    """A manually started Pie Day event and its immutable lifecycle snapshots."""

    __tablename__ = "pie_day_events"

    id: str = Field(primary_key=True)
    event_date: str
    status: str = "not_started"
    bakery_id: Optional[str] = None
    bakery_name: str = ""
    bakery_phone: str = ""
    bakery_address: str = ""
    menu_version: int = 0
    started_at: Optional[str] = None
    review_generated_at: Optional[str] = None
    finalized_at: Optional[str] = None
    restarted_from_event_id: Optional[str] = None
    menu_snapshot: List[Dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    order_snapshot: List[Dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    item_totals_snapshot: List[Dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    employee_totals_snapshot: List[Dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    final_workbook: Optional[bytes] = Field(default=None, sa_column=Column(LargeBinary, nullable=True))
    final_workbook_filename: Optional[str] = None
    created_at: str


class PieDayBakeryDB(SQLModel, table=True):
    """Committee-managed bakery/location catalogue and its reusable menu."""

    __tablename__ = "pie_day_bakeries"

    id: str = Field(primary_key=True)
    name: str
    phone: str = ""
    address: str = ""
    active: bool = True
    menu_items: List[Dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    created_at: str
    updated_at: str


class PieDayMenuItemDB(SQLModel, table=True):
    """Versioned catalogue item; rows are never reused across event versions."""

    __tablename__ = "pie_day_menu_items"

    id: str = Field(primary_key=True)
    event_id: str
    version: int = 1
    name: str
    description: str = ""
    price: float
    available: bool = True
    created_at: str
    updated_at: str


class PieDayOrderDB(SQLModel, table=True):
    """One replaceable employee order per Pie Day event."""

    __tablename__ = "pie_day_orders"

    id: str = Field(primary_key=True)
    event_id: str
    employee_id: str
    employee_name: str
    items: List[Dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    total_amount: float = 0.0
    menu_version: int = 1
    status: str = "submitted"
    submitted_at: str
    updated_at: str
    finalized_at: Optional[str] = None


class PieDayLedgerEntryDB(SQLModel, table=True):
    """Append-only Pie Day charge/refund ledger exported separately from ticks."""

    __tablename__ = "pie_day_ledger_entries"

    id: str = Field(primary_key=True)
    event_id: str
    order_id: Optional[str] = None
    employee_id: str
    employee_name: str
    entry_type: str = "charge"
    amount: float
    lines: List[Dict[str, Any]] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    original_entry_id: Optional[str] = None
    reason: Optional[str] = None
    created_at: str
    exported: bool = False
    exported_cycle_id: Optional[str] = None


class PieDayRefundDB(SQLModel, table=True):
    """Committee-entered refund request; the linked negative ledger entry is immutable."""

    __tablename__ = "pie_day_refunds"

    id: str = Field(primary_key=True)
    event_id: str
    original_ledger_entry_id: str
    ledger_entry_id: str
    employee_id: str
    employee_name: str
    amount: float
    reason: str
    created_at: str


class PieDayAuditDB(SQLModel, table=True):
    """Append-only audit trail for menu, ordering, review, and finalization actions."""

    __tablename__ = "pie_day_audit"

    id: str = Field(primary_key=True)
    event_id: str
    action: str
    actor: str = "committee"
    details: Dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    created_at: str


COMPATIBILITY_COLUMNS = {
    "menu_items": {"price_group", "storage_stock", "reorder_trigger_level", "discount_active", "discount_price", "created_at", "cost_price", "pending_sale_price", "pending_sale_price_context"},
    "export_history": {"cycle_name"},
    "settings": {"committee_notification_email", "immediate_blacklist_balance_threshold", "social_club_pin", "theme_mode", "variance_missing_units_threshold", "variance_loss_value_threshold"},
    "inventory_variances": {"missing_units_threshold", "loss_value_threshold"},
    "employees": {"blacklist_exceeded_since", "temporary", "temporary_expires_at", "self_registered", "pie_day_reserved", "merged_into_employee_id", "merged_at", "merge_reason", "merged_balance_snapshot"},
    "inventory_history": {"stock_location"},
    "billing_cycles": {"removed_from_print_bills", "beer_shout_settlement_ids", "beer_shout_settlement_snapshot", "pie_day_ledger_entry_ids", "pie_day_billing_snapshot", "merch_purchase_ids", "merch_billing_snapshot"},
    "pie_day_events": {"bakery_id"},
    "beer_shouts": {"settlement_amount", "settlement_finalized_at"},
}


def _schema_needs_compatibility_migration() -> bool:
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    if not existing_tables:
        return False
    if set(SQLModel.metadata.tables) - existing_tables:
        return True
    return any(
        required_columns - {column["name"] for column in inspector.get_columns(table_name)}
        for table_name, required_columns in COMPATIBILITY_COLUMNS.items()
    )


def _create_migration_backup() -> Path:
    """Snapshot an existing SQLite database before applying additive schema changes."""
    backup_dir = DATABASE_PATH.parent / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    backup_path = backup_dir / f"JoeRoom-before-migration-{timestamp}.db"
    source = sqlite3.connect(str(DATABASE_PATH))
    destination = sqlite3.connect(str(backup_path))
    try:
        source.backup(destination)
    finally:
        destination.close()
        source.close()
    return backup_path


def create_db_and_tables():
    if DATABASE_PATH.exists() and _schema_needs_compatibility_migration():
        _create_migration_backup()
    SQLModel.metadata.create_all(engine)

    # SQLModel creates missing tables but does not add fields to existing ones.
    # Keep older local databases compatible with newer application features.
    menu_columns = {
        column["name"] for column in inspect(engine).get_columns("menu_items")
    }
    export_history_columns = {
        column["name"] for column in inspect(engine).get_columns("export_history")
    }
    settings_columns = {
        column["name"] for column in inspect(engine).get_columns("settings")
    }
    employee_columns = {
        column["name"] for column in inspect(engine).get_columns("employees")
    }
    inventory_history_columns = {
        column["name"] for column in inspect(engine).get_columns("inventory_history")
    }
    inventory_variance_columns = {
        column["name"] for column in inspect(engine).get_columns("inventory_variances")
    }
    billing_cycle_columns = {
        column["name"] for column in inspect(engine).get_columns("billing_cycles")
    }
    beer_shout_columns = {
        column["name"] for column in inspect(engine).get_columns("beer_shouts")
    }
    pie_day_event_columns = {
        column["name"] for column in inspect(engine).get_columns("pie_day_events")
    }
    reorder_trigger_added = "reorder_trigger_level" not in menu_columns
    with engine.begin() as connection:
        if "price_group" not in menu_columns:
            connection.execute(
                text(
                    "ALTER TABLE menu_items "
                    "ADD COLUMN price_group VARCHAR NOT NULL DEFAULT ''"
                )
            )
        connection.execute(
            text(
                "UPDATE menu_items "
                "SET price_group = '$' || printf('%.2f', price) "
                "WHERE price_group IS NULL OR price_group = ''"
            )
        )
        if "cycle_name" not in export_history_columns:
            connection.execute(
                text("ALTER TABLE export_history ADD COLUMN cycle_name VARCHAR")
            )
        if "storage_stock" not in menu_columns:
            # Existing stock has always represented what was available to sell.
            # Preserve that behaviour on upgrade and start storage at zero.
            connection.execute(
                text("ALTER TABLE menu_items ADD COLUMN storage_stock INTEGER NOT NULL DEFAULT 0")
            )
        if reorder_trigger_added:
            # Existing reorder levels were previously both the low-stock signal
            # and the restock target. Preserve that behaviour on upgrade.
            connection.execute(
                text("ALTER TABLE menu_items ADD COLUMN reorder_trigger_level INTEGER NOT NULL DEFAULT 0")
            )
            connection.execute(
                text("UPDATE menu_items SET reorder_trigger_level = reorder_level")
            )
        if "discount_active" not in menu_columns:
            connection.execute(text("ALTER TABLE menu_items ADD COLUMN discount_active BOOLEAN NOT NULL DEFAULT 0"))
        if "discount_price" not in menu_columns:
            connection.execute(text("ALTER TABLE menu_items ADD COLUMN discount_price FLOAT"))
        if "created_at" not in menu_columns:
            connection.execute(text("ALTER TABLE menu_items ADD COLUMN created_at VARCHAR"))
        if "cost_price" not in menu_columns:
            connection.execute(text("ALTER TABLE menu_items ADD COLUMN cost_price FLOAT"))
        if "pending_sale_price" not in menu_columns:
            connection.execute(text("ALTER TABLE menu_items ADD COLUMN pending_sale_price FLOAT"))
        if "pending_sale_price_context" not in menu_columns:
            connection.execute(text("ALTER TABLE menu_items ADD COLUMN pending_sale_price_context JSON"))
        if "committee_notification_email" not in settings_columns:
            connection.execute(
                text(
                    "ALTER TABLE settings "
                    "ADD COLUMN committee_notification_email VARCHAR NOT NULL DEFAULT ''"
                )
            )
        if "immediate_blacklist_balance_threshold" not in settings_columns:
            connection.execute(
                text(
                    "ALTER TABLE settings "
                    "ADD COLUMN immediate_blacklist_balance_threshold FLOAT NOT NULL DEFAULT 200"
                )
            )
        if "social_club_pin" not in settings_columns:
            connection.execute(text("ALTER TABLE settings ADD COLUMN social_club_pin VARCHAR NOT NULL DEFAULT ''"))
        if "theme_mode" not in settings_columns:
            connection.execute(text("ALTER TABLE settings ADD COLUMN theme_mode VARCHAR NOT NULL DEFAULT 'standard'"))
        if "variance_missing_units_threshold" not in settings_columns:
            connection.execute(text("ALTER TABLE settings ADD COLUMN variance_missing_units_threshold INTEGER NOT NULL DEFAULT 2"))
        if "variance_loss_value_threshold" not in settings_columns:
            connection.execute(text("ALTER TABLE settings ADD COLUMN variance_loss_value_threshold FLOAT NOT NULL DEFAULT 10"))
        if "missing_units_threshold" not in inventory_variance_columns:
            connection.execute(text("ALTER TABLE inventory_variances ADD COLUMN missing_units_threshold INTEGER NOT NULL DEFAULT 2"))
        if "loss_value_threshold" not in inventory_variance_columns:
            connection.execute(text("ALTER TABLE inventory_variances ADD COLUMN loss_value_threshold FLOAT NOT NULL DEFAULT 10"))
        if "stock_location" not in inventory_history_columns:
            # Older history only recorded sellable stock, so classify it clearly.
            connection.execute(
                text("ALTER TABLE inventory_history ADD COLUMN stock_location VARCHAR NOT NULL DEFAULT 'ready'")
            )
        if "removed_from_print_bills" not in billing_cycle_columns:
            # Previous cycles did not record deliberate Master roster removals.
            # An empty JSON list preserves every older cycle unchanged.
            connection.execute(
                text(
                    "ALTER TABLE billing_cycles "
                    "ADD COLUMN removed_from_print_bills JSON NOT NULL DEFAULT '[]'"
                )
            )
        if "beer_shout_settlement_ids" not in billing_cycle_columns:
            # Older frozen cycles predate Beer Shouts, so their immutable
            # settlement ID set is explicitly empty.
            connection.execute(
                text(
                    "ALTER TABLE billing_cycles "
                    "ADD COLUMN beer_shout_settlement_ids JSON NOT NULL DEFAULT '[]'"
                )
            )
        if "beer_shout_settlement_snapshot" not in billing_cycle_columns:
            # Preserve older cycles without inventing historical shout charges.
            connection.execute(
                text(
                    "ALTER TABLE billing_cycles "
                    "ADD COLUMN beer_shout_settlement_snapshot JSON NOT NULL DEFAULT '[]'"
                )
            )
        if "pie_day_ledger_entry_ids" not in billing_cycle_columns:
            connection.execute(
                text(
                    "ALTER TABLE billing_cycles "
                    "ADD COLUMN pie_day_ledger_entry_ids JSON NOT NULL DEFAULT '[]'"
                )
            )
        if "pie_day_billing_snapshot" not in billing_cycle_columns:
            connection.execute(
                text(
                    "ALTER TABLE billing_cycles "
                    "ADD COLUMN pie_day_billing_snapshot JSON NOT NULL DEFAULT '[]'"
                )
            )
        if "merch_purchase_ids" not in billing_cycle_columns:
            connection.execute(text("ALTER TABLE billing_cycles ADD COLUMN merch_purchase_ids JSON NOT NULL DEFAULT '[]'"))
        if "merch_billing_snapshot" not in billing_cycle_columns:
            connection.execute(text("ALTER TABLE billing_cycles ADD COLUMN merch_billing_snapshot JSON NOT NULL DEFAULT '[]'"))
        if "settlement_amount" not in beer_shout_columns:
            # A pre-settlement development database has no finalized charge.
            # NULL preserves that state without inventing an amount.
            connection.execute(
                text("ALTER TABLE beer_shouts ADD COLUMN settlement_amount FLOAT")
            )
        if "settlement_finalized_at" not in beer_shout_columns:
            connection.execute(
                text("ALTER TABLE beer_shouts ADD COLUMN settlement_finalized_at VARCHAR")
            )
        blacklist_timer_added = "blacklist_exceeded_since" not in employee_columns
        if blacklist_timer_added:
            connection.execute(
                text("ALTER TABLE employees ADD COLUMN blacklist_exceeded_since VARCHAR")
            )
        if "temporary" not in employee_columns:
            connection.execute(
                text("ALTER TABLE employees ADD COLUMN temporary BOOLEAN NOT NULL DEFAULT 0")
            )
        if "temporary_expires_at" not in employee_columns:
            connection.execute(
                text("ALTER TABLE employees ADD COLUMN temporary_expires_at VARCHAR")
            )
        if "self_registered" not in employee_columns:
            connection.execute(
                text("ALTER TABLE employees ADD COLUMN self_registered BOOLEAN NOT NULL DEFAULT 0")
            )
        if "pie_day_reserved" not in employee_columns:
            connection.execute(
                text("ALTER TABLE employees ADD COLUMN pie_day_reserved FLOAT NOT NULL DEFAULT 0")
            )
        if "merged_into_employee_id" not in employee_columns:
            connection.execute(text("ALTER TABLE employees ADD COLUMN merged_into_employee_id VARCHAR"))
        if "merged_at" not in employee_columns:
            connection.execute(text("ALTER TABLE employees ADD COLUMN merged_at VARCHAR"))
        if "merge_reason" not in employee_columns:
            connection.execute(text("ALTER TABLE employees ADD COLUMN merge_reason VARCHAR"))
        if "merged_balance_snapshot" not in employee_columns:
            connection.execute(text("ALTER TABLE employees ADD COLUMN merged_balance_snapshot FLOAT"))
        if "bakery_id" not in pie_day_event_columns:
            connection.execute(text("ALTER TABLE pie_day_events ADD COLUMN bakery_id VARCHAR"))
        if blacklist_timer_added:
            # Existing databases only recorded the warning timer. Preserve the
            # established grace period once during this upgrade; new balances
            # use the separate blacklist timer from now on.
            connection.execute(
                text(
                    "UPDATE employees SET blacklist_exceeded_since = balance_exceeded_since "
                    "WHERE balance_exceeded_since IS NOT NULL "
                    "AND balance > COALESCE("
                    "(SELECT blacklist_balance_threshold FROM settings LIMIT 1), 100)"
                )
            )


def get_session():
    return Session(engine)


class SQLiteCursor:
    def __init__(self, collection, query: Optional[Dict[str, Any]] = None):
        self.collection = collection
        self.query = query or {}
        self.sort_field: Optional[str] = None
        self.sort_direction = 1

    def sort(self, field: str, direction: int):
        self.sort_field = field
        self.sort_direction = direction
        return self

    async def to_list(self, _length: Optional[int] = None):
        with get_session() as session:
            statement = self.collection._apply_query(select(self.collection.model), self.query)
            if self.sort_field:
                column = getattr(self.collection.model, self.sort_field)
                statement = statement.order_by(
                    column.desc() if self.sort_direction < 0 else column.asc()
                )
            if _length is not None:
                statement = statement.limit(_length)
            records = session.exec(statement).all()
            return [self.collection._to_document(record) for record in records]


class SQLiteCollection:
    def __init__(self, model: Type[SQLModel]):
        self.model = model

    def _apply_query(self, statement, query: Dict[str, Any]):
        for field, expected in query.items():
            column = getattr(self.model, field)
            if isinstance(expected, dict):
                for operator, value in expected.items():
                    if operator == "$gte":
                        statement = statement.where(column >= value)
                    elif operator == "$lte":
                        statement = statement.where(column <= value)
                    elif operator == "$in":
                        statement = statement.where(column.in_(value))
            else:
                statement = statement.where(column == expected)
        return statement

    def _to_document(self, record: SQLModel) -> Dict[str, Any]:
        document = record.model_dump()
        if self.model is SettingsDB:
            document.pop("id", None)
        return document

    def _apply_update(self, record: SQLModel, update: Dict[str, Dict[str, Any]]):
        for field, value in update.get("$set", {}).items():
            setattr(record, field, value)
        for field, value in update.get("$inc", {}).items():
            setattr(record, field, getattr(record, field) + value)

    async def find_one(
        self,
        query: Optional[Dict[str, Any]] = None,
        _projection: Optional[Dict[str, int]] = None,
    ):
        with get_session() as session:
            statement = self._apply_query(select(self.model), query or {})
            record = session.exec(statement).first()
            return self._to_document(record) if record else None

    def find(
        self,
        query: Optional[Dict[str, Any]] = None,
        _projection: Optional[Dict[str, int]] = None,
    ):
        return SQLiteCursor(self, query)

    async def insert_one(self, document: Dict[str, Any]):
        with get_session() as session:
            record = self.model(**document)
            session.add(record)
            session.commit()

    async def update_one(self, query: Dict[str, Any], update: Dict[str, Dict[str, Any]]):
        with get_session() as session:
            statement = self._apply_query(select(self.model), query)
            record = session.exec(statement).first()
            if record:
                self._apply_update(record, update)
                session.add(record)
                session.commit()

    async def update_many(self, query: Dict[str, Any], update: Dict[str, Dict[str, Any]]):
        with get_session() as session:
            statement = self._apply_query(select(self.model), query)
            records = session.exec(statement).all()
            for record in records:
                self._apply_update(record, update)
                session.add(record)
            session.commit()

    async def delete_one(self, query: Dict[str, Any]):
        with get_session() as session:
            statement = self._apply_query(select(self.model), query)
            record = session.exec(statement).first()
            if not record:
                return DeleteResult(0)
            session.delete(record)
            session.commit()
            return DeleteResult(1)

    async def delete_many(self, query: Dict[str, Any]):
        with get_session() as session:
            statement = self._apply_query(select(self.model), query)
            records = session.exec(statement).all()
            for record in records:
                session.delete(record)
            session.commit()
            return DeleteResult(len(records))

    async def count_documents(self, query: Optional[Dict[str, Any]] = None):
        with get_session() as session:
            statement = self._apply_query(select(func.count()).select_from(self.model), query or {})
            return session.exec(statement).one()


class DeleteResult:
    def __init__(self, deleted_count: int):
        self.deleted_count = deleted_count


class SQLiteDatabase:
    def __init__(self):
        self.settings = SQLiteCollection(SettingsDB)
        self.employees = SQLiteCollection(EmployeeDB)
        self.menu_items = SQLiteCollection(MenuItemDB)
        self.orders = SQLiteCollection(OrderDB)
        self.merch_items = SQLiteCollection(MerchItemDB)
        self.merch_purchases = SQLiteCollection(MerchPurchaseDB)
        self.inventory_variances = SQLiteCollection(InventoryVarianceDB)
        self.inventory_history = SQLiteCollection(InventoryHistoryDB)
        self.restock_runs = SQLiteCollection(RestockRunDB)
        self.restock_lines = SQLiteCollection(RestockLineDB)
        self.restock_corrections = SQLiteCollection(RestockCorrectionDB)
        self.export_history = SQLiteCollection(ExportHistoryDB)
        self.billing_cycles = SQLiteCollection(BillingCycleDB)
        self.beer_shouts = SQLiteCollection(BeerShoutDB)
        self.beer_shout_uses = SQLiteCollection(BeerShoutUseDB)
        self.pie_day_events = SQLiteCollection(PieDayEventDB)
        self.pie_day_bakeries = SQLiteCollection(PieDayBakeryDB)
        self.pie_day_menu_items = SQLiteCollection(PieDayMenuItemDB)
        self.pie_day_orders = SQLiteCollection(PieDayOrderDB)
        self.pie_day_ledger_entries = SQLiteCollection(PieDayLedgerEntryDB)
        self.pie_day_refunds = SQLiteCollection(PieDayRefundDB)
        self.pie_day_audit = SQLiteCollection(PieDayAuditDB)


db = SQLiteDatabase()
