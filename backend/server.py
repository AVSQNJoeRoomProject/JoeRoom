from database import create_db_and_tables, db
from fastapi import FastAPI, APIRouter, HTTPException
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional
import uuid
from datetime import datetime, timezone, timedelta
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment
import io
from fastapi.responses import StreamingResponse

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# Create the main app without a prefix
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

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

class BillingExportRequest(BaseModel):
    start_date: str
    end_date: str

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
    result = await db.employees.delete_one({"id": employee_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Employee not found")
    return {"message": "Employee deleted successfully"}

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
    result = await db.menu_items.delete_one({"id": item_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Menu item not found")
    return {"message": "Menu item deleted successfully"}

# =====================
# ORDERS
# =====================

@api_router.post("/orders", response_model=Order)
async def create_order(order: OrderCreate):
    # Get employee
    employee = await db.employees.find_one({"id": order.employee_id}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    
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
        new_balance = max(0.0, employee.get("balance", 0.0) - order.get("total_amount", 0.0))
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
# BILLING EXPORT
# =====================

@api_router.post("/billing/export")
async def export_billing(request: BillingExportRequest):
    # Normalize end_date to include full day if user only sent midnight
    start_date = request.start_date
    end_date = request.end_date
    # If end_date is just a date or ends at 00:00:00, extend to end of day
    try:
        end_dt = datetime.fromisoformat(end_date.replace('Z', '+00:00'))
        if end_dt.hour == 0 and end_dt.minute == 0 and end_dt.second == 0:
            end_dt = end_dt.replace(hour=23, minute=59, second=59, microsecond=999999)
            end_date = end_dt.isoformat()
    except Exception:
        pass

    # Get orders in date range that haven't been exported
    orders = await db.orders.find({
        "order_date": {"$gte": start_date, "$lte": end_date},
        "exported": False
    }, {"_id": 0}).to_list(10000)
    
    if not orders:
        raise HTTPException(status_code=404, detail="No orders found for export in the selected date range")
    
    # Group by employee and price
    employee_billing = {}
    
    for order in orders:
        emp_id = order["employee_id"]
        if emp_id not in employee_billing:
            employee = await db.employees.find_one({"id": emp_id}, {"_id": 0})
            employee_billing[emp_id] = {
                "service_number": employee.get("service_number", "N/A") if employee else "DELETED",
                "name": employee.get("display_name") if employee else order.get("employee_name", "Deleted Employee"),
                "price_groups": {}
            }
        
        for item in order["items"]:
            price = item["price_at_time"]
            quantity = item["quantity"]
            
            if price not in employee_billing[emp_id]["price_groups"]:
                employee_billing[emp_id]["price_groups"][price] = 0
            employee_billing[emp_id]["price_groups"][price] += quantity
    
    # Create Excel workbook
    wb = Workbook()
    ws = wb.active
    ws.title = "Billing Export"
    
    # Define price groups
    price_groups = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0]
    
    # Header row
    headers = ["Service Number", "Employee Name"] + [f"${pg:.2f}" for pg in price_groups]
    ws.append(headers)
    
    # Style header
    for cell in ws[1]:
        cell.font = Font(bold=True)
        cell.alignment = Alignment(horizontal="center")
    
    # Data rows
    for emp_data in employee_billing.values():
        row = [emp_data["service_number"], emp_data["name"]]
        for pg in price_groups:
            row.append(emp_data["price_groups"].get(pg, 0))
        ws.append(row)
    
    # Mark orders as exported
    order_ids = [order["id"] for order in orders]
    await db.orders.update_many(
        {"id": {"$in": order_ids}},
        {"$set": {"exported": True, "export_date": datetime.now(timezone.utc).isoformat()}}
    )
    
    # Record export history
    export_record = ExportHistory(
        export_date=datetime.now(timezone.utc).isoformat(),
        start_date=request.start_date,
        end_date=request.end_date,
        total_orders=len(orders),
        total_amount=sum(order["total_amount"] for order in orders)
    )
    await db.export_history.insert_one(export_record.model_dump())
    
    # Update settings
    await db.settings.update_one({}, {"$set": {"last_billing_export_date": datetime.now(timezone.utc).isoformat()}})
    
    # Reset all employee balances after billing export
    # This clears the billing period balances so users start fresh
    await db.employees.update_many(
        {},
        {"$set": {"balance": 0.0, "balance_exceeded_since": None}}
    )
    # Recompute blacklist status for each employee (auto-blacklist should clear;
    # committee-imposed blacklist stays)
    all_employees = await db.employees.find({}, {"_id": 0}).to_list(10000)
    for emp in all_employees:
        committee_bl = emp.get("committee_blacklisted", False)
        await db.employees.update_one(
            {"id": emp["id"]},
            {"$set": {"blacklisted": committee_bl}}
        )
    
    # Save to BytesIO
    excel_file = io.BytesIO()
    wb.save(excel_file)
    excel_file.seek(0)
    
    return StreamingResponse(
        excel_file,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=Billing Export.xlsx"}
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
