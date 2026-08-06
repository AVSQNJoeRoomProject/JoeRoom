"""End-to-end tests for the frozen Joe Cabinet billing-cycle workflow."""
import asyncio
import io
import os
import tempfile
import uuid
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from openpyxl import Workbook, load_workbook

# Select an isolated SQLite file before importing the application modules.
TEST_DB_PATH = Path(tempfile.gettempdir()) / f"joeroom-billing-{uuid.uuid4()}.db"
os.environ["JOE_ROOM_DB_PATH"] = str(TEST_DB_PATH)

from fastapi.testclient import TestClient  # noqa: E402
from database import create_db_and_tables, db  # noqa: E402
import server  # noqa: E402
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
        db.beer_shout_uses,
        db.beer_shouts,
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


def create_beer_shout_menu_item(client):
    return client.post("/api/menu-items", json={
        "name": "Shout Beer",
        "category": "Drinks (Alcoholic)",
        "price_group": "$2.50",
        "price": 2.5,
        "current_stock": 20,
        "reorder_level": 2,
    }).json()


def start_beer_shout(client, shouter_id, maximum_amount=20):
    response = client.post("/api/beer-shouts", json={
        "shouter_employee_id": shouter_id,
        "maximum_amount": maximum_amount,
        "expires_at": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
    })
    assert response.status_code == 200, response.text
    return response.json()


def use_beer_shout(client, shout_id, recipient_id, menu_item_id):
    response = client.post(f"/api/beer-shouts/{shout_id}/checkout", json={
        "checkout_id": str(uuid.uuid4()),
        "employee_id": recipient_id,
        "items": [{"menu_item_id": menu_item_id, "quantity": 1}],
    })
    assert response.status_code == 200, response.text
    return response.json()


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


def test_reconcile_keeps_after_freeze_purchases_and_maps_tim_tams(monkeypatch):
    reset_database()
    sent = []

    async def fake_send_committee_email(subject, body, attachment=None):
        sent.append((subject, body, attachment))
        return {"sent": True, "delivery_method": "gmail_api"}

    monkeypatch.setattr(server, "_send_committee_email", fake_send_committee_email)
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
        assert len(sent) == 1
        assert len(sent[0][2]) == 2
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
        assert len(sent) == 1, "reconciliation must not send a duplicate automatic sales report"
        updated_employee = client.get(f"/api/employees/{employee['id']}").json()
        assert updated_employee["balance"] == 1.25

        orders = client.get("/api/orders").json()
        assert sum(1 for order in orders if order["exported"]) == 1
        assert sum(1 for order in orders if not order["exported"]) == 1
        history = client.get("/api/billing/cycles").json()
        assert history[0]["status"] == "reconciled"
        assert client.get(f"/api/billing/cycles/{cycle_id}/transfer").status_code == 200
        assert client.get(f"/api/billing/cycles/{cycle_id}/final-bills").status_code == 200


def test_freeze_exports_each_ended_beer_shout_once_without_recipient_ticks():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        recipient, snack, five_dollar_item = create_employee_and_menu(client)
        shouter = client.post("/api/employees", json={
            "service_number": "S-001",
            "first_name": "Sam",
            "last_name": "Shouter",
            "display_name": "Sam Shouter",
        }).json()
        beer = create_beer_shout_menu_item(client)

        shout = start_beer_shout(client, shouter["id"])
        shouted_order = use_beer_shout(
            client, shout["id"], recipient["id"], beer["id"]
        )
        normal_order = client.post("/api/orders", json={
            "employee_id": recipient["id"],
            "items": [
                {"menu_item_id": snack["id"], "quantity": 1},
                {"menu_item_id": five_dollar_item["id"], "quantity": 1},
            ],
        })
        assert normal_order.status_code == 200, normal_order.text

        # Freezing itself must finalize an expired shout and export that
        # settlement without requiring the active-list endpoint to be called.
        run(db.beer_shouts.update_one(
            {"id": shout["id"]},
            {"$set": {"expires_at": (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()}},
        ))
        frozen = client.post("/api/billing/cycles/freeze", json={"cycle_name": "Beer cycle"})
        assert frozen.status_code == 200, frozen.text
        first_cycle_id = frozen.headers["x-billing-cycle-id"]

        workbook = load_workbook(io.BytesIO(frozen.content), data_only=True)
        assert workbook.sheetnames == ["Beer Shouts", "Tick Transfer", "Cycle Snapshot"]

        beer_sheet = workbook["Beer Shouts"]
        assert "manually add" in beer_sheet["A1"].value.lower()
        assert "master workbook" in beer_sheet["A1"].value.lower()
        assert [cell.value for cell in beer_sheet[3]] == [
            "Date/time ended", "Shouter", "Amount used", "Notes",
        ]
        assert beer_sheet.max_column == 4
        assert beer_sheet.cell(4, 2).value == "Sam Shouter"
        assert beer_sheet.cell(4, 3).value == 2.5
        assert beer_sheet.cell(4, 4).value == "Beer shout"
        assert beer_sheet.cell(5, 1).value is None

        tick_sheet = workbook["Tick Transfer"]
        headers = [cell.value for cell in tick_sheet[1]]
        tick_rows = {
            row[headers.index("Employee Name")]: row
            for row in tick_sheet.iter_rows(min_row=2, values_only=True)
        }
        assert list(tick_rows) == ["Sam Shouter", "Taylor Tester"]
        # The shouted beer contributes no recipient tick. Existing normal
        # $2.50 and $5.00 conversion remains one plus two ticks respectively.
        assert tick_rows["Taylor Tester"][headers.index("$2.50")] == 3
        assert all(
            tick_rows["Sam Shouter"][headers.index(price)] == 0
            for price in ("$0.50", "$1.00", "$1.50", "$2.00", "$2.50", "$3.00", "$3.50", "$4.00", "$4.50")
        )

        first_cycle = run(db.billing_cycles.find_one({"id": first_cycle_id}, {"_id": 0}))
        assert first_cycle["beer_shout_settlement_ids"] == [shout["id"]]
        assert first_cycle["beer_shout_settlement_snapshot"] == [{
            "beer_shout_id": shout["id"],
            "ended_at": first_cycle["beer_shout_settlement_snapshot"][0]["ended_at"],
            "shouter_employee_id": shouter["id"],
            "shouter_name": "Sam Shouter",
            "settlement_amount": 2.5,
        }]
        assert set(first_cycle["order_ids"]) == {shouted_order["id"], normal_order.json()["id"]}

        # A stored transfer is immutable and the same settlement cannot be
        # exported into a later cycle.
        assert client.get(f"/api/billing/cycles/{first_cycle_id}/transfer").content == frozen.content
        run(db.billing_cycles.update_one(
            {"id": first_cycle_id}, {"$set": {"status": "reconciled"}}
        ))
        assert client.post("/api/orders", json={
            "employee_id": recipient["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        }).status_code == 200
        second_frozen = client.post("/api/billing/cycles/freeze", json={"cycle_name": "Next cycle"})
        assert second_frozen.status_code == 200, second_frozen.text
        second_cycle = run(db.billing_cycles.find_one(
            {"id": second_frozen.headers["x-billing-cycle-id"]}, {"_id": 0}
        ))
        assert second_cycle["beer_shout_settlement_ids"] == []
        second_workbook = load_workbook(io.BytesIO(second_frozen.content), data_only=True)
        assert second_workbook["Beer Shouts"].cell(4, 1).value is None


def test_active_shout_settlement_reconciles_after_freeze_then_exports_next_cycle():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        recipient, _, _ = create_employee_and_menu(client)
        shouter = client.post("/api/employees", json={
            "service_number": "S-002",
            "first_name": "Robin",
            "last_name": "Round",
            "display_name": "Robin Round",
        }).json()
        beer = create_beer_shout_menu_item(client)
        shout = start_beer_shout(client, shouter["id"])
        use_beer_shout(client, shout["id"], recipient["id"], beer["id"])

        frozen = client.post("/api/billing/cycles/freeze", json={"cycle_name": "While active"})
        assert frozen.status_code == 200, frozen.text
        first_cycle_id = frozen.headers["x-billing-cycle-id"]
        first_cycle = run(db.billing_cycles.find_one({"id": first_cycle_id}, {"_id": 0}))
        assert first_cycle["beer_shout_settlement_ids"] == []
        active_workbook = load_workbook(io.BytesIO(frozen.content), data_only=True)
        assert active_workbook["Beer Shouts"].cell(4, 1).value is None
        tick_headers = [cell.value for cell in active_workbook["Tick Transfer"][1]]
        tick_rows = {
            row[tick_headers.index("Employee Name")]: row
            for row in active_workbook["Tick Transfer"].iter_rows(min_row=2, values_only=True)
        }
        assert tick_rows[recipient["display_name"]][tick_headers.index("$2.50")] == 0

        ended = client.post(f"/api/beer-shouts/{shout['id']}/end")
        assert ended.status_code == 200, ended.text
        assert ended.json()["settlement_amount"] == 2.5

        master_file = make_print_bills([
            ("Robin Round", 10.0),
            ("Taylor Tester", 0.0),
        ])
        files = {
            "file": (
                "Master completed.xlsx",
                master_file,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        }
        preview = client.post(f"/api/billing/cycles/{first_cycle_id}/import-preview", files=files)
        assert preview.status_code == 200, preview.text
        matched = {row["employee_name"]: row for row in preview.json()["matched_rows"]}
        assert matched["Robin Round"]["official_total"] == 10.0
        assert matched["Robin Round"]["post_export_amount"] == 2.5
        assert matched["Robin Round"]["resulting_balance"] == 12.5

        reconciled = client.post(f"/api/billing/cycles/{first_cycle_id}/reconcile", files=files)
        assert reconciled.status_code == 200, reconciled.text
        assert client.get(f"/api/employees/{shouter['id']}").json()["balance"] == 12.5

        # There are no waiting normal orders: the settlement alone must allow
        # the next freeze, while retaining the full zero-tick employee block.
        next_frozen = client.post("/api/billing/cycles/freeze", json={"cycle_name": "Shout only"})
        assert next_frozen.status_code == 200, next_frozen.text
        next_cycle = run(db.billing_cycles.find_one(
            {"id": next_frozen.headers["x-billing-cycle-id"]}, {"_id": 0}
        ))
        assert next_cycle["order_ids"] == []
        assert next_cycle["beer_shout_settlement_ids"] == [shout["id"]]
        next_workbook = load_workbook(io.BytesIO(next_frozen.content), data_only=True)
        assert next_workbook["Beer Shouts"].cell(4, 2).value == "Robin Round"
        next_tick_sheet = next_workbook["Tick Transfer"]
        next_headers = [cell.value for cell in next_tick_sheet[1]]
        assert [
            row[next_headers.index("Employee Name")]
            for row in next_tick_sheet.iter_rows(min_row=2, values_only=True)
        ] == ["Robin Round", "Taylor Tester"]
        assert all(
            value == 0
            for row in next_tick_sheet.iter_rows(min_row=2, min_col=3, values_only=True)
            for value in row
        )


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
