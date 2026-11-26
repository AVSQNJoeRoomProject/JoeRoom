"""Focused coverage for merch, physical checks, and employee identity repair."""

import asyncio
import io
import os
import tempfile
import uuid
from pathlib import Path

os.environ["JOE_ROOM_DB_PATH"] = str(
    Path(tempfile.gettempdir()) / f"joeroom-new-workflows-{uuid.uuid4()}.db"
)

from fastapi.testclient import TestClient  # noqa: E402
from openpyxl import Workbook  # noqa: E402

import database  # noqa: E402
from database import create_db_and_tables, db  # noqa: E402
from server import app  # noqa: E402


def run(coroutine):
    return asyncio.run(coroutine)


def reset_database():
    create_db_and_tables()
    for collection in (
        db.inventory_variances,
        db.merch_purchases,
        db.merch_items,
        db.billing_cycles,
        db.inventory_history,
        db.restock_corrections,
        db.restock_lines,
        db.restock_runs,
        db.orders,
        db.menu_items,
        db.employees,
        db.settings,
    ):
        run(collection.delete_many({}))


def setup_client():
    reset_database()
    client = TestClient(app)
    response = client.post("/api/setup", json={"committee_pin": "1234"})
    assert response.status_code == 200, response.text
    return client


def create_employee(client, display_name="Bloggs, Joe"):
    response = client.post(
        "/api/employees",
        json={
            "service_number": f"TEST-{uuid.uuid4()}",
            "first_name": "Joe",
            "last_name": "Bloggs",
            "display_name": display_name,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def create_menu_item(client, name="Test item", stock=5):
    response = client.post(
        "/api/menu-items",
        json={
            "name": name,
            "category": "Misc",
            "price_group": "$2.50",
            "price": 2.5,
            "cost_price": 1.0,
            "current_stock": stock,
            "reorder_level": 1,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_merch_purchase_is_billable_and_exports_with_cycle():
    with setup_client() as client:
        settings = client.put("/api/settings", json={"social_club_pin": "2468"})
        assert settings.status_code == 200, settings.text
        employee = create_employee(client)

        access = client.post("/api/merch/access", json={"pin": "2468"})
        assert access.status_code == 200, access.text
        token = access.json()["session_token"]
        headers = {"x-merch-session": token}
        item = client.post(
            "/api/merch/items",
            headers=headers,
            json={"name": "T-Shirts - L", "price": 25, "cost_price": 12, "current_stock": 2},
        )
        assert item.status_code == 200, item.text
        purchase = client.post(
            "/api/merch/purchases",
            headers=headers,
            json={"employee_id": employee["id"], "items": [{"merch_item_id": item.json()["id"], "quantity": 1}]},
        )
        assert purchase.status_code == 200, purchase.text
        assert purchase.json()["total_amount"] == 25.0
        assert client.get(f"/api/employees/{employee['id']}").json()["balance"] == 25.0

        current = client.get("/api/billing/cycles/current")
        assert current.status_code == 200, current.text
        assert current.json()["merch_purchases_waiting"] == 1
        assert current.json()["merch_billing_amount"] == 25.0

        frozen = client.post(
            "/api/billing/cycles/freeze",
            json={"cycle_name": "Merch test", "start_date": "2026-11-26", "end_date": "2026-11-26"},
        )
        assert frozen.status_code == 200, frozen.text
        cycle_id = frozen.headers["x-billing-cycle-id"]
        cycle = client.get("/api/billing/cycles").json()[0]
        assert cycle["id"] == cycle_id
        assert cycle["merch_purchase_count"] == 1
        assert cycle["merch_billing_amount"] == 25.0
        stored_purchase = run(db.merch_purchases.find_one({"id": purchase.json()["id"]}, {"_id": 0}))
        assert stored_purchase["exported"] is True


def test_duplicate_resolution_preserves_history_and_reactivates_survivor():
    with setup_client() as client:
        survivor = create_employee(client, "Bloggs, Joe")
        duplicate = create_employee(client, "joe bloggs")
        menu_item = create_menu_item(client)
        order = client.post(
            "/api/orders",
            json={"employee_id": duplicate["id"], "items": [{"menu_item_id": menu_item["id"], "quantity": 1}]},
        )
        assert order.status_code == 200, order.text

        preview = client.get(
            "/api/employees/duplicate-preview",
            params={"survivor_id": survivor["id"], "duplicate_id": duplicate["id"]},
        )
        assert preview.status_code == 200, preview.text
        assert preview.json()["duplicate_summary"]["orders"] == 1
        resolved = client.post(
            "/api/employees/resolve-duplicate",
            json={
                "survivor_id": survivor["id"],
                "duplicate_id": duplicate["id"],
                "reason": "Joe Bill roster identity is authoritative",
            },
        )
        assert resolved.status_code == 200, resolved.text
        assert client.put(f"/api/employees/{duplicate['id']}", json={"active": True}).status_code == 409
        active = client.get("/api/employees?active_only=true").json()
        assert [employee["id"] for employee in active] == [survivor["id"]]
        saved_order = run(db.orders.find_one({"id": order.json()["id"]}, {"_id": 0}))
        assert saved_order["employee_id"] == survivor["id"]
        assert client.get(f"/api/employees/{survivor['id']}").json()["balance"] == 2.5


def test_master_import_updates_case_rank_variant_instead_of_adding_card():
    with setup_client() as client:
        created = client.post(
            "/api/employees/self-register",
            json={"first_name": "joe", "last_name": "bloggs", "temporary": True},
        )
        assert created.status_code == 200, created.text
        employee_id = created.json()["employee"]["id"]

        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Print BILLS"
        sheet.append(["Name", "Status", "TOTAL"])
        sheet.append(["Bloggs, Joe, CPL", "Active", 0])
        payload = io.BytesIO()
        workbook.save(payload)
        payload.seek(0)

        preview = client.post(
            "/api/employees/import-master-preview",
            files={"file": ("Master.xlsx", payload.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert preview.status_code == 200, preview.text
        assert preview.json()["employees"][0]["status"] == "potential_duplicate"

        imported = client.post(
            "/api/employees/import-master",
            files={"file": ("Master.xlsx", payload.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert imported.status_code == 200, imported.text
        employees = client.get("/api/employees").json()
        assert len(employees) == 1
        assert employees[0]["id"] == employee_id
        assert employees[0]["display_name"] == "Bloggs, Joe, CPL"
        assert employees[0]["active"] is True
        assert employees[0]["temporary"] is False


def test_physical_reconciliation_records_variance_and_updates_stock():
    with setup_client() as client:
        item = create_menu_item(client, "Fridge Monster", stock=3)
        preview = client.post(
            "/api/inventory/reconcile",
            json={"menu_item_id": item["id"], "stock_location": "ready", "actual_quantity": 0},
        )
        assert preview.status_code == 200, preview.text
        assert preview.json()["attention"] is True
        assert preview.json()["variance_quantity"] == -3

        confirmed = client.post(
            "/api/inventory/reconcile",
            json={
                "menu_item_id": item["id"],
                "stock_location": "ready",
                "actual_quantity": 0,
                "confirmed": True,
                "note": "Checked during restock",
            },
        )
        assert confirmed.status_code == 200, confirmed.text
        assert client.get(f"/api/menu-items/{item['id']}").json()["current_stock"] == 0
        variances = client.get("/api/inventory/variances").json()
        assert len(variances) == 1
        assert variances[0]["loss_value"] == 3.0
        assets = client.get("/api/inventory/assets").json()
        assert assets["physical_cost_value"] == 0.0
