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
TEST_LOCALAPPDATA = Path(tempfile.mkdtemp(prefix="joeroom-billing-localappdata-"))
os.environ["LOCALAPPDATA"] = str(TEST_LOCALAPPDATA)
os.environ["PYTHON_DOTENV_DISABLED"] = "true"
os.environ["JOEROOM_SMTP_HOST"] = ""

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
        db.pie_day_ledger_entries,
        db.merch_purchases,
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


def test_final_bills_download_sanitizes_filename_and_preserves_workbook_bytes():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee, snack, _ = create_employee_and_menu(client)
        assert client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        }).status_code == 200

        frozen = client.post("/api/billing/cycles/freeze", json={})
        assert frozen.status_code == 200, frozen.text
        cycle_id = frozen.headers["x-billing-cycle-id"]
        workbook_bytes = make_print_bills([("Taylor Tester", -1.25)])
        reconciled = client.post(
            f"/api/billing/cycles/{cycle_id}/reconcile",
            files={
                "file": (
                    "Ngā Pire.xlsx",
                    workbook_bytes,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
            },
        )
        assert reconciled.status_code == 200, reconciled.text

        downloaded = client.get(f"/api/billing/cycles/{cycle_id}/final-bills")
        assert downloaded.status_code == 200, downloaded.text
        assert downloaded.content == workbook_bytes
        assert downloaded.headers["content-disposition"] == 'attachment; filename="Nga Pire.xlsx"'
        downloaded.headers["content-disposition"].encode("latin-1")

        run(db.billing_cycles.update_one(
            {"id": cycle_id},
            {"$set": {"final_bills_filename": 'Bad\r\n"name.xlsm'}},
        ))
        sanitized = client.get(f"/api/billing/cycles/{cycle_id}/final-bills")
        assert sanitized.status_code == 200, sanitized.text
        assert sanitized.content == workbook_bytes
        assert sanitized.headers["content-disposition"] == 'attachment; filename="Bad name.xlsm"'
        sanitized.headers["content-disposition"].encode("latin-1")


def test_freeze_returns_saved_workbook_when_last_export_date_update_fails(monkeypatch):
    reset_database()

    async def fail_settings_update(*_args, **_kwargs):
        raise RuntimeError("synthetic settings write failure")

    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee, snack, _ = create_employee_and_menu(client)
        assert client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        }).status_code == 200
        monkeypatch.setattr(db.settings, "update_one", fail_settings_update)

        frozen = client.post("/api/billing/cycles/freeze", json={})

        assert frozen.status_code == 200, frozen.text
        assert frozen.headers["x-billing-settings-update"] == "not-updated"
        assert "saved" in frozen.headers["x-billing-settings-update-reason"].lower()
        cycle_id = frozen.headers["x-billing-cycle-id"]
        assert run(db.billing_cycles.find_one({"id": cycle_id}))["status"] == "frozen"
        transfer = client.get(f"/api/billing/cycles/{cycle_id}/transfer")
        assert transfer.status_code == 200, transfer.text
        assert transfer.content == frozen.content


def test_freeze_returns_saved_workbook_when_billing_email_fails(monkeypatch):
    reset_database()

    async def fail_billing_email(*_args, **_kwargs):
        raise RuntimeError("synthetic email failure")

    monkeypatch.setattr(server, "_send_billing_cycle_email", fail_billing_email)
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee, snack, _ = create_employee_and_menu(client)
        assert client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        }).status_code == 200

        frozen = client.post("/api/billing/cycles/freeze", json={})

        assert frozen.status_code == 200, frozen.text
        assert frozen.headers["x-committee-email-delivery"] == "not-sent"
        assert "could not be sent" in frozen.headers["x-committee-email-delivery-reason"].lower()
        cycle_id = frozen.headers["x-billing-cycle-id"]
        assert run(db.billing_cycles.find_one({"id": cycle_id}))["status"] == "frozen"
        transfer = client.get(f"/api/billing/cycles/{cycle_id}/transfer")
        assert transfer.status_code == 200, transfer.text
        assert transfer.content == frozen.content


def test_current_billing_cycle_transfer_check_validates_without_writing_or_freezing():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee, snack, five_dollar_item = create_employee_and_menu(client)
        inactive_employee = client.post("/api/employees", json={
            "service_number": "T-003",
            "first_name": "Inactive",
            "last_name": "Relevant",
            "display_name": "Inactive Relevant",
        }).json()
        shouter = client.post("/api/employees", json={
            "service_number": "S-003",
            "first_name": "Casey",
            "last_name": "Shouter",
            "display_name": "Casey Shouter",
        }).json()
        beer = create_beer_shout_menu_item(client)

        normal_order = client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [
                {"menu_item_id": snack["id"], "quantity": 1},
                {"menu_item_id": five_dollar_item["id"], "quantity": 1},
            ],
        })
        assert normal_order.status_code == 200, normal_order.text
        shout = start_beer_shout(client, shouter["id"])
        shouted_order = use_beer_shout(client, shout["id"], employee["id"], beer["id"])
        inactive_order = client.post("/api/orders", json={
            "employee_id": inactive_employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        })
        assert inactive_order.status_code == 200, inactive_order.text
        run(db.employees.update_one(
            {"id": inactive_employee["id"]}, {"$set": {"active": False}}
        ))

        before_state = {
            "orders": {
                order["id"]: order
                for order in run(db.orders.find({}, {"_id": 0}).to_list())
            },
            "employees": {
                employee["id"]: employee
                for employee in run(db.employees.find({}, {"_id": 0}).to_list())
            },
            "shout": run(db.beer_shouts.find_one({"id": shout["id"]}, {"_id": 0})),
        }

        default_response = client.get("/api/billing/cycles/current")
        assert default_response.status_code == 200, default_response.text
        assert "freeze_blocker" not in default_response.json()
        assert default_response.json()["can_freeze"] is True

        checked = client.get("/api/billing/cycles/current", params={"check_transfer": True})
        assert checked.status_code == 200, checked.text
        body = checked.json()
        assert body["can_freeze"] is True
        assert body["freeze_blocker"] is None
        assert body["orders_waiting"] == 3
        assert body["total_amount"] == 10.0
        assert body["pending_frozen_cycle"] is None

        after_state = {
            "orders": {
                order["id"]: order
                for order in run(db.orders.find({}, {"_id": 0}).to_list())
            },
            "employees": {
                employee["id"]: employee
                for employee in run(db.employees.find({}, {"_id": 0}).to_list())
            },
            "shout": run(db.beer_shouts.find_one({"id": shout["id"]}, {"_id": 0})),
        }
        assert after_state == before_state
        assert run(db.billing_cycles.count_documents({})) == 0
        assert normal_order.json()["exported"] is False
        assert shouted_order["exported"] is False
        assert inactive_order.json()["exported"] is False


def test_current_billing_cycle_transfer_check_reports_duplicate_names_without_freezing():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee, snack, _ = create_employee_and_menu(client)
        duplicate = client.post("/api/employees", json={
            "service_number": "T-004",
            "first_name": "Taylor",
            "last_name": "Tester",
            "display_name": employee["display_name"],
        })
        assert duplicate.status_code == 200, duplicate.text
        order = client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        })
        assert order.status_code == 200, order.text

        checked = client.get("/api/billing/cycles/current", params={"check_transfer": True})
        assert checked.status_code == 200, checked.text
        body = checked.json()
        assert body["can_freeze"] is False
        assert "duplicate employee names" in body["freeze_blocker"].lower()
        assert "print bills" in body["freeze_blocker"].lower()
        assert run(db.billing_cycles.count_documents({})) == 0
        assert run(db.orders.find_one({"id": order.json()["id"]}, {"_id": 0}))["exported"] is False


def test_current_billing_cycle_transfer_check_reports_recorded_unsupported_price_without_freezing():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee, _, _ = create_employee_and_menu(client)
        unsupported_item = client.post("/api/menu-items", json={
            "name": "Historical Price Item",
            "category": "Misc",
            "price_group": "$1.25",
            "price": 1.25,
            "current_stock": 20,
            "reorder_level": 2,
        })
        assert unsupported_item.status_code == 200, unsupported_item.text
        order = client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": unsupported_item.json()["id"], "quantity": 1}],
        })
        assert order.status_code == 200, order.text

        checked = client.get("/api/billing/cycles/current", params={"check_transfer": True})
        assert checked.status_code == 200, checked.text
        body = checked.json()
        message = body["freeze_blocker"]
        assert body["can_freeze"] is False
        assert "recorded prices" in message.lower()
        assert "$0.50" in message
        assert "$5.00" in message
        assert "changing the menu" in message.lower()
        assert "1.25" in message
        assert run(db.billing_cycles.count_documents({})) == 0
        assert run(db.orders.find_one({"id": order.json()["id"]}, {"_id": 0}))["exported"] is False


def test_zero_price_regular_items_transfer_with_exact_ticks_and_audit_snapshot():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee = client.post("/api/employees", json={
            "service_number": "F-001",
            "first_name": "Free",
            "last_name": "Tester",
            "display_name": "Free Tester",
        }).json()

        def create_item(price):
            response = client.post("/api/menu-items", json={
                "name": f"Item {price:.2f}",
                "category": "Misc",
                "price_group": f"${price:.2f}",
                "price": price,
                "current_stock": 20,
                "reorder_level": 2,
            })
            assert response.status_code == 200, response.text
            return response.json()

        free_item = create_item(0.0)
        supported_items = {price: create_item(price) for price in (
            0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0,
        )}

        free_order = client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": free_item["id"], "quantity": 3}],
        })
        assert free_order.status_code == 200, free_order.text
        assert free_order.json()["total_amount"] == 0.0
        assert client.get(f"/api/employees/{employee['id']}").json()["balance"] == 0.0

        paid_order = client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [
                {"menu_item_id": supported_items[price]["id"], "quantity": 1}
                for price in supported_items
            ] + [{"menu_item_id": free_item["id"], "quantity": 2}],
        })
        assert paid_order.status_code == 200, paid_order.text
        assert paid_order.json()["total_amount"] == 27.5
        balance_before_freeze = client.get(f"/api/employees/{employee['id']}").json()["balance"]

        checked = client.get("/api/billing/cycles/current", params={"check_transfer": True})
        assert checked.status_code == 200, checked.text
        assert checked.json()["can_freeze"] is True
        assert checked.json()["freeze_blocker"] is None

        frozen = client.post("/api/billing/cycles/freeze", json={"cycle_name": "Free and paid"})
        assert frozen.status_code == 200, frozen.text
        cycle_id = frozen.headers["x-billing-cycle-id"]

        workbook = load_workbook(io.BytesIO(frozen.content), data_only=True)
        tick_sheet = workbook["Tick Transfer"]
        tick_headers = [cell.value for cell in tick_sheet[1]]
        assert tick_headers == [
            "Service Number", "Employee Name",
            "$0.50", "$1.00", "$1.50", "$2.00", "$2.50", "$3.00",
            "$3.50", "$4.00", "$4.50", "Pie Day Bills", "Merch Bills",
        ]
        tick_row = next(tick_sheet.iter_rows(min_row=2, values_only=True))
        assert {
            header: tick_row[tick_headers.index(header)]
            for header in tick_headers[2:11]
        } == {
            "$0.50": 1, "$1.00": 1, "$1.50": 1, "$2.00": 1,
            "$2.50": 3, "$3.00": 1, "$3.50": 1, "$4.00": 1, "$4.50": 1,
        }

        audit_sheet = workbook["Cycle Snapshot"]
        audit_headers = [
            cell.value for cell in next(
                row for row in audit_sheet.iter_rows()
                if row[0].value == "Order Date"
            )
        ]
        audit_header_row = next(
            row_number for row_number, row in enumerate(audit_sheet.iter_rows(), start=1)
            if row[0].value == "Order Date"
        )
        assert audit_headers == [
            "Order Date", "Service Number", "Employee Name", "Item", "Unit Price",
            "Quantity", "Tick Price", "Tick Quantity", "Line Total",
        ]
        audit_rows = [
            row
            for row in audit_sheet.iter_rows(min_row=audit_header_row + 1, values_only=True)
            if row[3] is not None
        ]
        assert audit_sheet["B3"].value == 2
        assert audit_sheet.freeze_panes == f"A{audit_header_row + 1}"
        assert audit_sheet.auto_filter.ref == f"A{audit_header_row}:I{audit_header_row + len(audit_rows)}"
        assert [row[4:] for row in audit_rows if row[3] == "Item 0.00"] == [
            (0.0, 3, 0.0, 0, 0.0),
            (0.0, 2, 0.0, 0, 0.0),
        ]
        paid_audit_rows = {row[3]: row for row in audit_rows if row[3] != "Item 0.00"}
        assert paid_audit_rows["Item 2.50"][4:] == (2.5, 1, 2.5, 1, 2.5)
        assert paid_audit_rows["Item 5.00"][4:] == (5.0, 1, 2.5, 2, 5.0)

        redownload = client.get(f"/api/billing/cycles/{cycle_id}/transfer")
        assert redownload.status_code == 200, redownload.text
        assert redownload.content == frozen.content
        assert client.get(f"/api/employees/{employee['id']}").json()["balance"] == balance_before_freeze

        duplicate_freeze = client.post("/api/billing/cycles/freeze", json={"cycle_name": "Duplicate"})
        assert duplicate_freeze.status_code == 409, duplicate_freeze.text
        assert len(client.get("/api/billing/cycles").json()) == 1


def test_zero_price_line_blocks_a_damaged_charged_order_total():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee, snack, _ = create_employee_and_menu(client)
        order = client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        })
        assert order.status_code == 200, order.text
        order_id = order.json()["id"]

        recorded = run(db.orders.find_one({"id": order_id}, {"_id": 0}))
        recorded["items"][0]["price_at_time"] = 0.0
        run(db.orders.update_one(
            {"id": order_id},
            {"$set": {"items": recorded["items"]}},
        ))

        checked = client.get("/api/billing/cycles/current", params={"check_transfer": True})
        assert checked.status_code == 200, checked.text
        assert checked.json()["can_freeze"] is False
        assert "do not match the recorded total" in checked.json()["freeze_blocker"].lower()

        frozen = client.post("/api/billing/cycles/freeze", json={})
        assert frozen.status_code == 422, frozen.text
        assert run(db.billing_cycles.count_documents({})) == 0
        assert run(db.orders.find_one({"id": order_id}, {"_id": 0}))["exported"] is False
        assert client.get(f"/api/employees/{employee['id']}").json()["balance"] == 2.5


def test_freeze_download_survives_unicode_committee_delivery_reason(monkeypatch):
    reset_database()

    async def fake_send_billing_cycle_email(*args, **kwargs):
        return {"sent": False, "reason": "Comité: email 😀 failed"}

    monkeypatch.setattr(server, "_send_billing_cycle_email", fake_send_billing_cycle_email)
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee, snack, _ = create_employee_and_menu(client)
        order = client.post("/api/orders", json={
            "employee_id": employee["id"],
            "items": [{"menu_item_id": snack["id"], "quantity": 1}],
        })
        assert order.status_code == 200, order.text

        frozen = client.post("/api/billing/cycles/freeze", json={})
        assert frozen.status_code == 200, frozen.text
        assert frozen.headers["x-committee-email-delivery-reason"] == "Comit?: email ? failed"
        assert run(db.billing_cycles.count_documents({})) == 1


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


def test_final_bills_never_guesses_reordered_or_conflicting_ranked_names():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee = client.post("/api/employees", json={
            "service_number": "T-ORDER",
            "first_name": "Lee",
            "last_name": "Taylor",
            "display_name": "Lee Taylor",
        }).json()
        snack = client.post("/api/menu-items", json={
            "name": "Snack",
            "category": "Misc",
            "price_group": "$2.50",
            "price": 2.5,
            "current_stock": 20,
            "reorder_level": 2,
        }).json()
        order = client.post(
            "/api/orders",
            json={
                "employee_id": employee["id"],
                "items": [{"menu_item_id": snack["id"], "quantity": 1}],
            },
        )
        assert order.status_code == 200, order.text
        frozen = client.post("/api/billing/cycles/freeze", json={})
        assert frozen.status_code == 200, frozen.text
        cycle_id = frozen.headers["x-billing-cycle-id"]
        master_file = make_print_bills([("Taylor Lee", 9.0)])
        files = {
            "file": (
                "Master completed.xlsx",
                master_file,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        }
        preview = client.post(f"/api/billing/cycles/{cycle_id}/import-preview", files=files)
        assert preview.status_code == 200, preview.text
        assert preview.json()["issues"]["unknown_names"] == ["Taylor Lee"]
        reconcile = client.post(f"/api/billing/cycles/{cycle_id}/reconcile", files=files)
        assert reconcile.status_code == 422, reconcile.text
        assert client.get(f"/api/employees/{employee['id']}").json()["balance"] == 2.5

    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee = client.post("/api/employees", json={
            "service_number": "T-RANK",
            "first_name": "Lee",
            "last_name": "Taylor",
            "display_name": "Taylor, Lee, CPL",
        }).json()
        snack = client.post("/api/menu-items", json={
            "name": "Snack",
            "category": "Misc",
            "price_group": "$2.50",
            "price": 2.5,
            "current_stock": 20,
            "reorder_level": 2,
        }).json()
        order = client.post(
            "/api/orders",
            json={
                "employee_id": employee["id"],
                "items": [{"menu_item_id": snack["id"], "quantity": 1}],
            },
        )
        assert order.status_code == 200, order.text
        frozen = client.post("/api/billing/cycles/freeze", json={})
        assert frozen.status_code == 200, frozen.text
        cycle_id = frozen.headers["x-billing-cycle-id"]
        master_file = make_print_bills([("Taylor, Lee, SGT", 9.0)])
        files = {
            "file": (
                "Master completed.xlsx",
                master_file,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        }
        preview = client.post(f"/api/billing/cycles/{cycle_id}/import-preview", files=files)
        assert preview.status_code == 200, preview.text
        assert preview.json()["issues"]["unknown_names"] == ["Taylor, Lee, SGT"]
        reconcile = client.post(f"/api/billing/cycles/{cycle_id}/reconcile", files=files)
        assert reconcile.status_code == 422, reconcile.text
        assert client.get(f"/api/employees/{employee['id']}").json()["balance"] == 2.5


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


def test_reconcile_preserves_post_freeze_merch_and_other_activity_with_credit():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee, snack, _ = create_employee_and_menu(client)

        access = client.post("/api/merch/access", json={"pin": "1234"})
        assert access.status_code == 200, access.text
        merch_headers = {"x-merch-session": access.json()["session_token"]}
        merch_item = client.post(
            "/api/merch/items",
            headers=merch_headers,
            json={"name": "Pre-freeze hoodie", "price": 20, "current_stock": 5},
        )
        assert merch_item.status_code == 200, merch_item.text

        pre_freeze_purchase = client.post(
            "/api/merch/purchases",
            headers=merch_headers,
            json={
                "employee_id": employee["id"],
                "items": [{"merch_item_id": merch_item.json()["id"], "quantity": 1}],
            },
        )
        assert pre_freeze_purchase.status_code == 200, pre_freeze_purchase.text

        frozen = client.post("/api/billing/cycles/freeze", json={"cycle_name": "Merch reconciliation"})
        assert frozen.status_code == 200, frozen.text
        cycle_id = frozen.headers["x-billing-cycle-id"]

        post_freeze_purchase = client.post(
            "/api/merch/purchases",
            headers=merch_headers,
            json={
                "employee_id": employee["id"],
                "items": [{"merch_item_id": merch_item.json()["id"], "quantity": 1}],
            },
        )
        assert post_freeze_purchase.status_code == 200, post_freeze_purchase.text
        post_freeze_order = client.post(
            "/api/orders",
            json={
                "employee_id": employee["id"],
                "items": [{"menu_item_id": snack["id"], "quantity": 1}],
            },
        )
        assert post_freeze_order.status_code == 200, post_freeze_order.text

        master_file = make_print_bills([("Taylor Tester", -5.0)])
        files = {
            "file": (
                "Master completed.xlsx",
                master_file,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        }
        preview = client.post(f"/api/billing/cycles/{cycle_id}/import-preview", files=files)
        assert preview.status_code == 200, preview.text
        matched = {row["employee_name"]: row for row in preview.json()["matched_rows"]}
        assert matched["Taylor Tester"]["official_total"] == -5.0
        assert matched["Taylor Tester"]["post_export_amount"] == 22.5
        assert matched["Taylor Tester"]["resulting_balance"] == 17.5

        reconciled = client.post(f"/api/billing/cycles/{cycle_id}/reconcile", files=files)
        assert reconciled.status_code == 200, reconciled.text
        assert client.get(f"/api/employees/{employee['id']}").json()["balance"] == 17.5

        frozen_purchase = run(db.merch_purchases.find_one({"id": pre_freeze_purchase.json()["id"]}, {"_id": 0}))
        open_purchase = run(db.merch_purchases.find_one({"id": post_freeze_purchase.json()["id"]}, {"_id": 0}))
        assert frozen_purchase["exported"] is True
        assert open_purchase["exported"] is False


def test_reconcile_rolls_back_employee_and_cycle_writes_when_commit_fails(monkeypatch):
    reset_database()
    with TestClient(app, raise_server_exceptions=False) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee, snack, _ = create_employee_and_menu(client)
        order = client.post(
            "/api/orders",
            json={
                "employee_id": employee["id"],
                "items": [{"menu_item_id": snack["id"], "quantity": 1}],
            },
        )
        assert order.status_code == 200, order.text
        frozen = client.post("/api/billing/cycles/freeze", json={})
        assert frozen.status_code == 200, frozen.text
        cycle_id = frozen.headers["x-billing-cycle-id"]

        master_file = make_print_bills([("Taylor Tester", 9.0)])
        files = {
            "file": (
                "Master completed.xlsx",
                master_file,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        }

        def fail_commit(_session):
            raise RuntimeError("synthetic reconcile commit failure")

        monkeypatch.setattr(server.Session, "commit", fail_commit)
        response = client.post(f"/api/billing/cycles/{cycle_id}/reconcile", files=files)
        assert response.status_code == 500

        saved_employee = client.get(f"/api/employees/{employee['id']}").json()
        assert saved_employee["balance"] == 2.5
        saved_cycle = run(db.billing_cycles.find_one({"id": cycle_id}, {"_id": 0}))
        assert saved_cycle["status"] == "frozen"
        assert saved_cycle["final_bills_snapshot"] is None


def test_import_blocks_rows_that_map_to_one_employee_id_under_different_names():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee, snack, _ = create_employee_and_menu(client)
        order = client.post(
            "/api/orders",
            json={
                "employee_id": employee["id"],
                "items": [{"menu_item_id": snack["id"], "quantity": 1}],
            },
        )
        assert order.status_code == 200, order.text
        frozen = client.post("/api/billing/cycles/freeze", json={})
        assert frozen.status_code == 200, frozen.text
        cycle_id = frozen.headers["x-billing-cycle-id"]

        renamed = client.put(
            f"/api/employees/{employee['id']}",
            json={"display_name": "Tester, Taylor, CPL"},
        )
        assert renamed.status_code == 200, renamed.text

        master_file = make_print_bills([
            ("Taylor Tester", 5.0),
            ("Tester, Taylor, CPL", 7.5),
        ])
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
        assert body["can_import"] is False
        assert body["issues"]["duplicate_names"] == ["Tester, Taylor, CPL"]

        reconcile = client.post(f"/api/billing/cycles/{cycle_id}/reconcile", files=files)
        assert reconcile.status_code == 422, reconcile.text
        assert reconcile.json()["detail"]["issues"]["duplicate_names"] == ["Tester, Taylor, CPL"]
        assert client.get(f"/api/employees/{employee['id']}").json()["balance"] == 2.5
        assert run(db.billing_cycles.find_one({"id": cycle_id}, {"_id": 0}))["status"] == "frozen"


def test_import_blocks_ambiguous_identity_fallback_when_one_card_is_archived():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        _, snack, _ = create_employee_and_menu(client)
        archived = client.post("/api/employees", json={
            "first_name": "Alex",
            "last_name": "Smith",
            "display_name": "Alex Smith",
        }).json()
        current = client.post("/api/employees", json={
            "first_name": "Alex",
            "last_name": "Smith",
            "display_name": "Smith, Alex, AC",
        }).json()
        assert client.delete(f"/api/employees/{archived['id']}").status_code == 200
        order = client.post(
            "/api/orders",
            json={
                "employee_id": current["id"],
                "items": [{"menu_item_id": snack["id"], "quantity": 1}],
            },
        )
        assert order.status_code == 200, order.text
        frozen = client.post("/api/billing/cycles/freeze", json={})
        assert frozen.status_code == 200, frozen.text
        cycle_id = frozen.headers["x-billing-cycle-id"]

        master_file = make_print_bills([
            ("Alex Smith, WO1", 0.0),
            ("Smith, Alex, AC", 0.0),
            ("Taylor Tester", 0.0),
        ])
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
        assert body["can_import"] is False
        assert body["issues"]["ambiguous_names"] == ["Alex Smith, WO1"]

        reconcile = client.post(f"/api/billing/cycles/{cycle_id}/reconcile", files=files)
        assert reconcile.status_code == 422, reconcile.text
        assert reconcile.json()["detail"]["issues"]["ambiguous_names"] == ["Alex Smith, WO1"]
        assert client.get(f"/api/employees/{current['id']}").json()["balance"] == 2.5


def test_import_does_not_apply_ambiguous_archived_snapshot_fallback():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        _, snack, _ = create_employee_and_menu(client)
        old_employee = client.post("/api/employees", json={
            "first_name": "Jason",
            "last_name": "Jason",
            "display_name": "Jason",
        }).json()
        order = client.post(
            "/api/orders",
            json={
                "employee_id": old_employee["id"],
                "items": [{"menu_item_id": snack["id"], "quantity": 1}],
            },
        )
        assert order.status_code == 200, order.text
        frozen = client.post("/api/billing/cycles/freeze", json={})
        assert frozen.status_code == 200, frozen.text
        cycle_id = frozen.headers["x-billing-cycle-id"]
        assert client.delete(f"/api/employees/{old_employee['id']}").status_code == 200

        first_replacement = client.post("/api/employees", json={
            "first_name": "Jason",
            "last_name": "Roh",
            "display_name": "Roh, Jason, AC",
        }).json()
        second_replacement = client.post("/api/employees", json={
            "first_name": "Jason",
            "last_name": "Smith",
            "display_name": "Smith, Jason, WO1",
        }).json()
        master_file = make_print_bills([
            ("Roh, Jason, AC", 28.5),
            ("Smith, Jason, WO1", 19.0),
            ("Taylor Tester", 0.0),
        ])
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
        assert body["can_import"] is False
        assert body["issues"]["ambiguous_names"] == ["Jason"]
        assert body["resolved_snapshot_names"] == []
        assert body["removed_from_print_bills"] == []

        reconcile = client.post(f"/api/billing/cycles/{cycle_id}/reconcile", files=files)
        assert reconcile.status_code == 422, reconcile.text
        assert client.get(f"/api/employees/{first_replacement['id']}").json()["balance"] == 0.0
        assert client.get(f"/api/employees/{second_replacement['id']}").json()["balance"] == 0.0
