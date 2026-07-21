"""End-to-end tests for the frozen Joe Cabinet billing-cycle workflow."""
import asyncio
import io
import os
import tempfile
import uuid
import zipfile
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook, load_workbook

# Select an isolated SQLite file before importing the application modules.
TEST_DB_PATH = Path(tempfile.gettempdir()) / f"joeroom-billing-{uuid.uuid4()}.db"
os.environ["JOE_ROOM_DB_PATH"] = str(TEST_DB_PATH)

from fastapi.testclient import TestClient  # noqa: E402
from database import create_db_and_tables, db  # noqa: E402
from server import app  # noqa: E402


def run(coroutine):
    return asyncio.run(coroutine)


def make_print_bills(rows):
    """Return a Joe Bill Manager-style Print BILLS sheet with its two-row header."""
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Print BILLS"
    for _ in range(9):
        sheet.append([None])
    sheet.append([None, "NAME", "PAST B/C", "BALANCE CARRIED", "PAYMENTS", None, "SUB TOTAL", "EXPENSES", None, None, None, None, "TOTAL", None])
    sheet.append([None, "Name", "Past B/C", "Balance Carried", "Bank", "Cash", "Sub Total", "Subs", "Joe Cabinet", "Beers", "Pie Day", "Other", "TOTAL", "Status"])
    for name, total in rows:
        sheet.append([None, name, 0, 0, None, None, 0, None, None, None, None, None, total, "SAFE"])
    sheet.append([None, "-", 0, 0, None, None, 0, None, None, None, None, None, 0, "SAFE"])
    output = io.BytesIO()
    workbook.save(output)
    return output.getvalue()


def reset_database():
    create_db_and_tables()
    for collection in (
        db.billing_cycles,
        db.export_history,
        db.inventory_history,
        db.orders,
        db.menu_items,
        db.employees,
        db.settings,
    ):
        run(collection.delete_many({}))


def create_employee_and_menu(client):
    employee = client.post("/api/employees", json={
        "service_number": "T-001",
        "first_name": "Taylor",
        "last_name": "Tester",
        "display_name": "Taylor Tester",
    }).json()
    snack = client.post("/api/menu-items", json={
        "name": "Snack",
        "category": "Misc",
        "price_group": "$2.50",
        "price": 2.5,
        "current_stock": 20,
        "reorder_level": 2,
    }).json()
    five_dollar_item = client.post("/api/menu-items", json={
        "name": "Five Dollar Item",
        "category": "Misc",
        "price_group": "$5.00",
        "price": 5.0,
        "current_stock": 20,
        "reorder_level": 2,
    }).json()
    return employee, snack, five_dollar_item


def test_archiving_employee_or_menu_item_is_reversible_and_blocks_ordering():
    reset_database()
    with TestClient(app) as client:
        client.post("/api/setup", json={"committee_pin": "1234"})
        employee, snack, _ = create_employee_and_menu(client)

        archived_employee = client.delete(f"/api/employees/{employee['id']}")
        assert archived_employee.status_code == 200, archived_employee.text
        assert client.get(f"/api/employees/{employee['id']}").json()["active"] is False
        assert client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        }).status_code == 403

        restored_employee = client.put(f"/api/employees/{employee['id']}", json={"active": True})
        assert restored_employee.status_code == 200, restored_employee.text
        assert restored_employee.json()["active"] is True

        archived_item = client.delete(f"/api/menu-items/{snack['id']}")
        assert archived_item.status_code == 200, archived_item.text
        assert client.get(f"/api/menu-items/{snack['id']}").json()["active"] is False
        assert snack["id"] not in {
            item["id"] for item in client.get("/api/menu-items?active_only=true").json()
        }
        assert client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        }).status_code == 400

        restored_item = client.put(f"/api/menu-items/{snack['id']}", json={"active": True})
        assert restored_item.status_code == 200, restored_item.text
        assert restored_item.json()["active"] is True


def test_billing_period_defaults_from_the_previous_freeze_and_can_be_edited():
    reset_database()
    with TestClient(app) as client:
        client.post("/api/setup", json={"committee_pin": "1234"})
        employee, snack, _ = create_employee_and_menu(client)
        assert client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        }).status_code == 200

        first_freeze = client.post(
            "/api/billing/cycles/freeze",
            json={"cycle_name": "First cycle", "start_date": "2026-06-01", "end_date": "2026-06-08"},
        )
        assert first_freeze.status_code == 200, first_freeze.text
        first_cycle_id = first_freeze.headers["x-billing-cycle-id"]
        first_cycle = client.get("/api/billing/cycles").json()[0]
        assert first_cycle["start_date"] == "2026-06-01"
        assert first_cycle["end_date"] == "2026-06-08"

        # Mimic the completed Print BILLS import so a new cycle can start.
        run(db.billing_cycles.update_one(
            {"id": first_cycle_id},
            {"$set": {"status": "reconciled"}},
        ))
        assert client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        }).status_code == 200

        current = client.get("/api/billing/cycles/current")
        assert current.status_code == 200, current.text
        previous_freeze_date = datetime.fromisoformat(
            first_cycle["frozen_at"].replace("Z", "+00:00")
        ).astimezone().date().isoformat()
        assert current.json()["start_date"] == previous_freeze_date

        second_freeze = client.post(
            "/api/billing/cycles/freeze",
            json={"start_date": "2026-06-09", "end_date": "2026-06-30"},
        )
        assert second_freeze.status_code == 200, second_freeze.text
        newest_cycle = client.get("/api/billing/cycles").json()[0]
        assert newest_cycle["start_date"] == "2026-06-09"
        assert newest_cycle["end_date"] == "2026-06-30"


def test_data_backup_transfer_kit_and_restore_keep_a_safety_copy():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        original_employee, _, _ = create_employee_and_menu(client)

        backup = client.get("/api/data/backup")
        assert backup.status_code == 200, backup.text
        assert backup.headers["content-type"].startswith("application/zip")
        with zipfile.ZipFile(io.BytesIO(backup.content)) as archive:
            assert {"JoeRoom.db", "manifest.json"}.issubset(archive.namelist())

        added_after_backup = client.post("/api/employees", json={
            "first_name": "Later",
            "last_name": "Employee",
            "display_name": "Employee, Later",
        })
        assert added_after_backup.status_code == 200, added_after_backup.text

        restored = client.post(
            "/api/data/restore",
            files={"file": ("JoeRoom-data-backup.zip", backup.content, "application/zip")},
        )
        assert restored.status_code == 200, restored.text
        assert restored.json()["safety_copy"].startswith("JoeRoom-before-restore-")
        employees_after_restore = client.get("/api/employees").json()
        assert [employee["id"] for employee in employees_after_restore] == [original_employee["id"]]

        transfer_kit = client.get("/api/data/transfer-kit")
        assert transfer_kit.status_code == 200, transfer_kit.text
        with zipfile.ZipFile(io.BytesIO(transfer_kit.content)) as archive:
            assert {"JoeRoom.db", "manifest.json", "README.txt"}.issubset(archive.namelist())


def test_reconcile_keeps_after_freeze_purchases_and_maps_tim_tams():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee, snack, five_dollar_item = create_employee_and_menu(client)
        no_purchase_employee = client.post("/api/employees", json={
            "service_number": "T-000",
            "first_name": "Alex",
            "last_name": "Absent",
            "display_name": "Absent, Alex, AC",
        }).json()

        # The frozen cycle contains one direct $2.50 tick and one $5 item,
        # which must become two more $2.50 ticks.
        response = client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [
                {"menu_item_id": snack["id"], "quantity": 1},
                {"menu_item_id": five_dollar_item["id"], "quantity": 1},
            ],
        })
        assert response.status_code == 200, response.text

        response = client.post("/api/billing/cycles/freeze", json={"cycle_name": "July cycle"})
        assert response.status_code == 200, response.text
        cycle_id = response.headers["x-billing-cycle-id"]
        workbook = load_workbook(io.BytesIO(response.content), data_only=True)
        tick_sheet = workbook["Tick Transfer"]
        headers = [cell.value for cell in tick_sheet[1]]
        tick_rows = {
            row[headers.index("Employee Name")]: row
            for row in tick_sheet.iter_rows(min_row=2, values_only=True)
        }
        assert list(tick_rows) == ["Absent, Alex, AC", "Taylor Tester"]
        assert all(
            tick_rows[no_purchase_employee["display_name"]][headers.index(price)] == 0
            for price in ("$0.50", "$1.00", "$1.50", "$2.00", "$2.50", "$3.00", "$3.50", "$4.00", "$4.50")
        )
        assert tick_rows[employee["display_name"]][headers.index("$2.50")] == 3

        # A new purchase is now part of the next cycle and must not disappear
        # when the official Master total is imported.
        response = client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        })
        assert response.status_code == 200, response.text

        master_file = make_print_bills([
            ("Absent, Alex, AC", 0),
            ("Taylor Tester", -1.25),
        ])
        files = {"file": ("Master completed.xlsx", master_file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
        preview = client.post(f"/api/billing/cycles/{cycle_id}/import-preview", files=files)
        assert preview.status_code == 200, preview.text
        body = preview.json()
        assert body["can_import"] is True
        matched_rows = {row["employee_name"]: row for row in body["matched_rows"]}
        assert matched_rows["Taylor Tester"] == {
            "employee_id": employee["id"],
            "employee_name": "Taylor Tester",
            "official_total": -1.25,
            "post_export_amount": 2.5,
            "resulting_balance": 1.25,
        }
        assert matched_rows["Absent, Alex, AC"] == {
            "employee_id": no_purchase_employee["id"],
            "employee_name": "Absent, Alex, AC",
            "official_total": 0.0,
            "post_export_amount": 0.0,
            "resulting_balance": 0.0,
        }

        reconcile = client.post(f"/api/billing/cycles/{cycle_id}/reconcile", files=files)
        assert reconcile.status_code == 200, reconcile.text
        updated_employee = client.get(f"/api/employees/{employee['id']}").json()
        assert updated_employee["balance"] == 1.25

        orders = client.get("/api/orders").json()
        assert sum(1 for order in orders if order["exported"]) == 1
        assert sum(1 for order in orders if not order["exported"]) == 1
        history = client.get("/api/billing/cycles").json()
        assert history[0]["status"] == "reconciled"
        assert client.get(f"/api/billing/cycles/{cycle_id}/transfer").status_code == 200
        assert client.get(f"/api/billing/cycles/{cycle_id}/final-bills").status_code == 200


def test_reconcile_archives_a_card_removed_from_print_bills():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        removed_employee, snack, _ = create_employee_and_menu(client)
        remaining_employee = client.post("/api/employees", json={
            "service_number": "T-002",
            "first_name": "Robin",
            "last_name": "Remaining",
            "display_name": "Robin Remaining",
        }).json()

        assert client.post("/api/orders", json={
            "employee_id": removed_employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        }).status_code == 200
        frozen = client.post("/api/billing/cycles/freeze", json={})
        assert frozen.status_code == 200, frozen.text
        cycle_id = frozen.headers["x-billing-cycle-id"]

        # This purchase belongs to the next cycle. Removing the employee from
        # Master must not discard it or silently reset their existing balance.
        assert client.post("/api/orders", json={
            "employee_id": removed_employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        }).status_code == 200

        master_file = make_print_bills([("Robin Remaining", 0)])
        files = {
            "file": (
                "Master completed.xlsx",
                master_file,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        }
        preview = client.post(f"/api/billing/cycles/{cycle_id}/import-preview", files=files)
        assert preview.status_code == 200, preview.text
        body = preview.json()
        assert body["can_import"] is True
        assert body["issues"] == {
            "unknown_names": [],
            "duplicate_names": [],
            "ambiguous_names": [],
            "invalid_rows": [],
        }
        assert body["removed_from_print_bills"] == [{
            "employee_id": removed_employee["id"],
            "employee_name": "Taylor Tester",
            "card_is_active": True,
        }]

        reconciled = client.post(f"/api/billing/cycles/{cycle_id}/reconcile", files=files)
        assert reconciled.status_code == 200, reconciled.text
        assert reconciled.json()["archived_removed_employees"] == ["Taylor Tester"]

        removed_card = client.get(f"/api/employees/{removed_employee['id']}").json()
        assert removed_card["active"] is False
        assert removed_card["balance"] == 5.0
        assert client.post("/api/orders", json={
            "employee_id": removed_employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        }).status_code == 403

        history = client.get("/api/billing/cycles").json()
        assert history[0]["removed_from_print_bills_count"] == 1


def test_import_preview_blocks_unknown_and_duplicate_names():
    reset_database()
    with TestClient(app) as client:
        client.post("/api/setup", json={"committee_pin": "1234"})
        employee, snack, _ = create_employee_and_menu(client)
        client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        })
        frozen = client.post("/api/billing/cycles/freeze", json={})
        assert frozen.status_code == 200
        cycle_id = frozen.headers["x-billing-cycle-id"]

        invalid_master = make_print_bills([
            ("Taylor Tester", 2.5),
            ("Taylor Tester", 2.5),
            ("Unknown Person", 0),
        ])
        files = {"file": ("Master completed.xlsx", invalid_master, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
        preview = client.post(f"/api/billing/cycles/{cycle_id}/import-preview", files=files)
        assert preview.status_code == 200
        body = preview.json()
        assert body["can_import"] is False
        assert body["issues"]["duplicate_names"] == ["Taylor Tester"]
        assert body["issues"]["unknown_names"] == ["Unknown Person"]


def test_imports_master_workbook_names_with_ranks_preserved():
    reset_database()
    with TestClient(app) as client:
        client.post("/api/setup", json={"committee_pin": "1234"})
        master_file = make_print_bills([
            ("Ahrens, Joel, CPL", 14.40),
            ("Banks, Mike", 40.50),
        ])
        files = {"file": ("Joe Bill Manager.xlsx", master_file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}

        preview = client.post("/api/employees/import-master-preview", files=files)
        assert preview.status_code == 200, preview.text
        body = preview.json()
        assert body["source_sheet"] == "Print BILLS"
        assert body["new_count"] == 2
        assert [employee["display_name"] for employee in body["employees"]] == [
            "Ahrens, Joel, CPL", "Banks, Mike",
        ]
        assert body["employees"][0]["first_name"] == "Joel"
        assert body["employees"][0]["last_name"] == "Ahrens"

        imported = client.post("/api/employees/import-master", files=files)
        assert imported.status_code == 200, imported.text
        assert imported.json()["added"] == 2
        employees = client.get("/api/employees").json()
        assert {employee["display_name"] for employee in employees} == {
            "Ahrens, Joel, CPL", "Banks, Mike",
        }

        duplicate_preview = client.post("/api/employees/import-master-preview", files=files).json()
        assert duplicate_preview["new_count"] == 0
        assert duplicate_preview["already_exists_count"] == 2


def test_preview_safely_links_a_deleted_short_name_to_one_master_employee():
    reset_database()
    with TestClient(app) as client:
        client.post("/api/setup", json={"committee_pin": "1234"})
        _, snack, _ = create_employee_and_menu(client)
        old_employee = client.post("/api/employees", json={
            "first_name": "Jason",
            "last_name": "Jason",
            "display_name": "Jason",
        }).json()
        client.post("/api/orders", json={
            "employee_id": old_employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        })
        frozen = client.post("/api/billing/cycles/freeze", json={})
        assert frozen.status_code == 200
        cycle_id = frozen.headers["x-billing-cycle-id"]

        # Mirrors the live migration: the original one-word record was removed
        # and the Master import created the authoritative ranked display name.
        assert client.delete(f"/api/employees/{old_employee['id']}").status_code == 200
        replacement = client.post("/api/employees", json={
            "first_name": "Jason",
            "last_name": "Roh",
            "display_name": "Roh, Jason, AC",
        }).json()
        master_file = make_print_bills([
            ("Roh, Jason, AC", 28.50),
            ("Taylor Tester", 0),
        ])
        files = {"file": ("Master completed.xlsx", master_file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}

        preview = client.post(f"/api/billing/cycles/{cycle_id}/import-preview", files=files)
        assert preview.status_code == 200, preview.text
        body = preview.json()
        assert body["can_import"] is True
        assert body["resolved_snapshot_names"] == [{
            "frozen_name": "Jason",
            "matched_name": "Roh, Jason, AC",
        }]

        reconciled = client.post(f"/api/billing/cycles/{cycle_id}/reconcile", files=files)
        assert reconciled.status_code == 200, reconciled.text
        assert client.get(f"/api/employees/{replacement['id']}").json()["balance"] == 28.5
