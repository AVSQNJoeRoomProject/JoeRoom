"""Focused temporary-DB coverage for the manual Pie Day workflow."""

import asyncio
import io
import os
import tempfile
import uuid
from pathlib import Path

from openpyxl import Workbook, load_workbook

TEST_DB_PATH = Path(tempfile.gettempdir()) / f"joeroom-pie-day-{uuid.uuid4()}.db"
os.environ["JOE_ROOM_DB_PATH"] = str(TEST_DB_PATH)

from fastapi.testclient import TestClient  # noqa: E402
from database import create_db_and_tables, db  # noqa: E402
from server import app  # noqa: E402


def run(coroutine):
    return asyncio.run(coroutine)


def reset_database():
    create_db_and_tables()
    for collection in (
        db.billing_cycles,
        db.pie_day_audit,
        db.pie_day_bakeries,
        db.pie_day_refunds,
        db.pie_day_ledger_entries,
        db.pie_day_orders,
        db.pie_day_menu_items,
        db.pie_day_events,
        db.orders,
        db.menu_items,
        db.employees,
        db.settings,
    ):
        run(collection.delete_many({}))


def make_print_bills(rows):
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Print BILLS"
    for _ in range(9):
        sheet.append([None])
    sheet.append([None, "Name", "Past B/C", "Balance Carried", "Bank", "Cash", "Sub Total", "Subs", "Joe Cabinet", "Beers", "Pie Day", "Other", "TOTAL", "Status"])
    for name, total in rows:
        sheet.append([None, name, 0, 0, None, None, 0, None, None, None, None, None, total, "SAFE"])
    output = io.BytesIO()
    workbook.save(output)
    return output.getvalue()


def test_manual_start_order_reservation_review_and_finalize():
    reset_database()
    with TestClient(app) as client:
        assert client.post("/api/setup", json={"committee_pin": "1234"}).status_code == 200
        employee = client.post("/api/employees", json={
            "service_number": "P-001", "first_name": "Pat", "last_name": "Tester", "display_name": "Pat Tester",
        }).json()
        started = client.post("/api/pie-day/start", json={
            "event_date": "2026-08-07", "bakery_name": "The Pie Shop", "menu_items": [
                {"name": "Apple pie", "description": "", "price": 6.5, "available": True},
            ],
        })
        assert started.status_code == 200, started.text
        event = started.json()
        menu_item = event["menu_items"][0]
        order = client.post(f"/api/pie-day/{event['id']}/orders", json={
            "employee_id": employee["id"], "items": [{"menu_item_id": menu_item["id"], "quantity": 2}],
        })
        assert order.status_code == 200, order.text
        assert order.json()["total_amount"] == 13.0
        active_employee = client.get(f"/api/employees/{employee['id']}").json()
        assert active_employee["balance"] == 13.0
        assert active_employee["pie_day_reserved"] == 13.0
        review = client.post(f"/api/pie-day/{event['id']}/review/generate")
        assert review.status_code == 200, review.text
        assert review.json()["status"] == "final_review"
        assert "workbook_base64" not in review.json()
        assert "filename" not in review.json()
        assert review.json()["review_ready"] is True
        assert review.json()["review"]["aggregate_snapshot"]["item_totals"][0]["item_name"] == "Apple pie"
        finalized = client.post(f"/api/pie-day/{event['id']}/finalize")
        assert finalized.status_code == 200, finalized.text
        assert finalized.json()["status"] == "finalized"
        assert "final_workbook" not in finalized.json()
        assert finalized.json()["aggregate_snapshot"]["employee_totals"][0]["employee_name"] == "Pat Tester"
        assert finalized.json()["individual_snapshot"][0]["employee_name"] == "Pat Tester"
        finalized_employee = client.get(f"/api/employees/{employee['id']}").json()
        assert finalized_employee["balance"] == 13.0
        assert finalized_employee["pie_day_reserved"] == 0.0
        assert run(db.pie_day_ledger_entries.find({}, {}).to_list(100))[0]["amount"] == 13.0


def test_refund_is_append_only_and_billing_uses_pie_day_bills_column():
    reset_database()
    with TestClient(app) as client:
        client.post("/api/setup", json={"committee_pin": "1234"})
        employee = client.post("/api/employees", json={
            "service_number": "P-002", "first_name": "Refund", "last_name": "Tester", "display_name": "Refund Tester",
        }).json()
        event = client.post("/api/pie-day/start", json={
            "bakery_name": "The Pie Shop", "menu_items": [{"name": "Cherry pie", "price": 5.0}],
        }).json()
        menu_item = event["menu_items"][0]
        client.post(f"/api/pie-day/{event['id']}/orders", json={"employee_id": employee["id"], "items": [{"menu_item_id": menu_item["id"], "quantity": 1}]})
        assert client.post(f"/api/pie-day/{event['id']}/review/generate").status_code == 200
        client.post(f"/api/pie-day/{event['id']}/finalize")
        charge = run(db.pie_day_ledger_entries.find({"entry_type": "charge"}, {}).to_list(10))[0]
        refund = client.post(f"/api/pie-day/{event['id']}/refunds", json={"employee_id": employee["id"], "amount": 2.0, "reason": "Customer cancelled"})
        assert refund.status_code == 200, refund.text
        refund_payload = refund.json()
        assert refund_payload["committed_balance_before"] == 5.0
        assert refund_payload["committed_balance_after"] == 3.0
        assert refund_payload["credit_preview"]["amount"] == 2.0
        assert refund_payload["credit_preview"]["balance_before"] == 5.0
        assert refund_payload["credit_preview"]["balance_after"] == 3.0
        assert client.get(f"/api/employees/{employee['id']}").json()["balance"] == 3.0
        entries = run(db.pie_day_ledger_entries.find({}, {}).to_list(10))
        assert len(entries) == 2
        assert entries[0]["id"] == charge["id"]
        frozen = client.post("/api/billing/cycles/freeze", json={"cycle_name": "Pie-only"})
        assert frozen.status_code == 200, frozen.text
        workbook = load_workbook(io.BytesIO(frozen.content), data_only=True)
        headers = [cell.value for cell in workbook["Tick Transfer"][1]]
        assert "Pie Day Bills" in headers
        row = next(row for row in workbook["Tick Transfer"].iter_rows(min_row=2, values_only=True) if row[headers.index("Employee Name")] == employee["display_name"])
        assert row[headers.index("Pie Day Bills")] == 3.0
        history = client.get("/api/pie-day/history")
        assert history.status_code == 200
        history_entry = history.json()[0]
        assert history_entry["aggregate_snapshot"]["item_totals"][0]["item_name"] == "Cherry pie"
        assert history_entry["individual_snapshot"][0]["employee_name"] == "Refund Tester"


def test_finalized_order_adjustment_supports_item_refund_and_price_correction():
    reset_database()
    with TestClient(app) as client:
        client.post("/api/setup", json={"committee_pin": "1234"})
        employee = client.post("/api/employees", json={
            "service_number": "P-003", "first_name": "Item", "last_name": "Correction", "display_name": "Item Correction",
        }).json()
        event = client.post("/api/pie-day/start", json={
            "bakery_name": "The Pie Shop", "menu_items": [
                {"name": "Steak pie", "price": 8.0}, {"name": "Donut", "price": 3.0},
            ],
        }).json()
        menu_by_name = {item["name"]: item["id"] for item in event["menu_items"]}
        steak_id = menu_by_name["Steak pie"]
        donut_id = menu_by_name["Donut"]
        order = client.post(f"/api/pie-day/{event['id']}/orders", json={
            "employee_id": employee["id"], "items": [
                {"menu_item_id": steak_id, "quantity": 2}, {"menu_item_id": donut_id, "quantity": 1},
            ],
        }).json()
        assert client.post(f"/api/pie-day/{event['id']}/review/generate").status_code == 200
        assert client.post(f"/api/pie-day/{event['id']}/finalize").status_code == 200
        first = client.post(f"/api/pie-day/{event['id']}/orders/{order['id']}/adjustments", json={
            "request_id": "adjustment-1", "reason": "One steak pie unavailable", "lines": [
                {"menu_item_id": steak_id, "quantity": 1, "unit_price": 8.0},
                {"menu_item_id": donut_id, "quantity": 1, "unit_price": 3.0},
            ],
        })
        assert first.status_code == 200, first.text
        assert first.json()["adjustment_type"] == "refund"
        assert first.json()["delta"] == -8.0
        assert client.get(f"/api/employees/{employee['id']}").json()["balance"] == 11.0
        retry = client.post(f"/api/pie-day/{event['id']}/orders/{order['id']}/adjustments", json={
            "request_id": "adjustment-1", "reason": "One steak pie unavailable", "lines": [
                {"menu_item_id": steak_id, "quantity": 1, "unit_price": 8.0},
                {"menu_item_id": donut_id, "quantity": 1, "unit_price": 3.0},
            ],
        })
        assert retry.status_code == 200
        assert retry.json()["idempotent"] is True
        assert client.get(f"/api/employees/{employee['id']}").json()["balance"] == 11.0
        second = client.post(f"/api/pie-day/{event['id']}/orders/{order['id']}/adjustments", json={
            "request_id": "adjustment-2", "reason": "Bakery confirmed a higher donut price", "lines": [
                {"menu_item_id": steak_id, "quantity": 1, "unit_price": 8.0},
                {"menu_item_id": donut_id, "quantity": 1, "unit_price": 4.0},
            ],
        })
        assert second.status_code == 200, second.text
        assert second.json()["adjustment_type"] == "additional_charge"
        assert second.json()["delta"] == 1.0
        assert client.get(f"/api/employees/{employee['id']}").json()["balance"] == 12.0
        history = client.get("/api/pie-day/history").json()[0]
        order_history = history["individual_snapshot"][0]
        assert order_history["original_total"] == 19.0
        assert order_history["net_total"] == 12.0
        assert order_history["current_lines"][0]["quantity"] == 1
        assert history["refunds"] == 8.0
        assert history["adjustment_charges"] == 1.0


def test_bakery_catalogue_reuses_location_menu_when_starting():
    reset_database()
    with TestClient(app) as client:
        profile = client.post("/api/pie-day/bakeries", json={
            "name": "North Bakery", "phone": "09 555 0101", "address": "1 Main Street",
            "menu_items": [{"name": "Custard", "price": 4.5}],
        })
        assert profile.status_code == 200, profile.text
        bakery = profile.json()
        assert client.get("/api/pie-day/bakeries").json()[0]["id"] == bakery["id"]
        started = client.post("/api/pie-day/start", json={"bakery_id": bakery["id"]})
        assert started.status_code == 200, started.text
        assert started.json()["bakery_id"] == bakery["id"]
        assert started.json()["menu_items"][0]["name"] == "Custard"


def test_cancelled_order_can_be_submitted_again_without_double_reservation():
    reset_database()
    with TestClient(app) as client:
        client.post("/api/setup", json={"committee_pin": "1234"})
        employee = client.post("/api/employees", json={"first_name": "Repeat", "last_name": "Tester", "display_name": "Repeat Tester"}).json()
        event = client.post("/api/pie-day/start", json={"bakery_name": "The Pie Shop", "menu_items": [{"name": "Mince pie", "price": 6.0}]}).json()
        item_id = event["menu_items"][0]["id"]
        order = client.post(f"/api/pie-day/{event['id']}/orders", json={"employee_id": employee["id"], "items": [{"menu_item_id": item_id, "quantity": 1}]})
        assert order.status_code == 200
        assert client.delete(f"/api/pie-day/{event['id']}/orders/{order.json()['id']}").status_code == 200
        replacement = client.post(f"/api/pie-day/{event['id']}/orders", json={"employee_id": employee["id"], "items": [{"menu_item_id": item_id, "quantity": 1}]})
        assert replacement.status_code == 200
        updated = client.get(f"/api/employees/{employee['id']}").json()
        assert updated["balance"] == 6.0
        assert updated["pie_day_reserved"] == 6.0


def test_finalized_event_allows_a_new_pie_day():
    reset_database()
    with TestClient(app) as client:
        client.post("/api/setup", json={"committee_pin": "1234"})
        first = client.post("/api/pie-day/start", json={"bakery_name": "The Pie Shop", "menu_items": [{"name": "Apple pie", "price": 5.0}]}).json()
        assert client.post(f"/api/pie-day/{first['id']}/review/generate").status_code == 200
        assert client.post(f"/api/pie-day/{first['id']}/finalize").status_code == 200
        second = client.post("/api/pie-day/start", json={"bakery_name": "The Pie Shop", "menu_items": [{"name": "Custard square", "price": 4.0}]} )
        assert second.status_code == 200, second.text
        assert second.json()["id"] != first["id"]


def test_excel_bakery_catalogue_preview_and_import():
    reset_database()
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Database"
    sheet.append([None, "Shops", "North Bakery", "North Bakery Price", "South Bakery", "South Bakery Price"])
    sheet.append([None, "North Bakery", "Mince pie", 6.5, "Steak pie", 7.0])
    sheet.append([None, None, "Custard donut", 4.0, "Sausage roll", 4.5])
    output = io.BytesIO()
    workbook.save(output)

    with TestClient(app) as client:
        preview = client.post(
            "/api/pie-day/bakeries/import-preview",
            files={"file": ("pie-day-catalogue.xlsx", output.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert preview.status_code == 200, preview.text
        assert [bakery["name"] for bakery in preview.json()["bakeries"]] == ["North Bakery", "South Bakery"]
        assert preview.json()["bakeries"][0]["menu_items"][0]["price"] == 6.5

        imported = client.post(
            "/api/pie-day/bakeries/import",
            files={"file": ("pie-day-catalogue.xlsx", output.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert imported.status_code == 200, imported.text
        assert imported.json()["created_count"] == 2
        assert len(client.get("/api/pie-day/bakeries").json()) == 2


def test_archived_pie_day_items_can_be_removed_only_when_unused():
    reset_database()
    with TestClient(app) as client:
        event = client.post("/api/pie-day/start", json={
            "bakery_name": "The Pie Shop",
            "menu_items": [
                {"name": "Unused pie", "price": 5.0},
                {"name": "Ordered pie", "price": 6.0},
            ],
        }).json()
        unused_id, ordered_id = [item["id"] for item in event["menu_items"]]
        assert client.put(f"/api/pie-day/{event['id']}/menu/{unused_id}", json={"available": False}).status_code == 200
        removed = client.delete(f"/api/pie-day/{event['id']}/menu/{unused_id}/permanent")
        assert removed.status_code == 200, removed.text
        assert all(item["id"] != unused_id for item in client.get(f"/api/pie-day/{event['id']}/menu").json())

        employee = client.post("/api/employees", json={"first_name": "Pie", "last_name": "Buyer", "display_name": "Pie Buyer"}).json()
        order = client.post(f"/api/pie-day/{event['id']}/orders", json={"employee_id": employee["id"], "items": [{"menu_item_id": ordered_id, "quantity": 1}]})
        assert order.status_code == 200, order.text
        assert client.put(f"/api/pie-day/{event['id']}/menu/{ordered_id}", json={"available": False}).status_code == 200
        protected = client.delete(f"/api/pie-day/{event['id']}/menu/{ordered_id}/permanent")
        assert protected.status_code == 409


def test_archived_pie_day_bakery_can_be_removed_only_when_unused():
    reset_database()
    with TestClient(app) as client:
        unused = client.post("/api/pie-day/bakeries", json={"name": "Unused Bakery"}).json()
        assert client.delete(f"/api/pie-day/bakeries/{unused['id']}").status_code == 200
        removed = client.delete(f"/api/pie-day/bakeries/{unused['id']}/permanent")
        assert removed.status_code == 200, removed.text
        assert client.get("/api/pie-day/bakeries", params={"include_inactive": True}).json() == []

        used = client.post("/api/pie-day/bakeries", json={"name": "Used Bakery", "menu_items": [{"name": "Used pie", "price": 5.0}]}).json()
        started = client.post("/api/pie-day/start", json={"bakery_id": used["id"]})
        assert started.status_code == 200, started.text
        event = started.json()
        assert event["bakery_id"] == used["id"]
        assert client.delete(f"/api/pie-day/bakeries/{used['id']}").status_code == 200
        restored = client.put(f"/api/pie-day/bakeries/{used['id']}", json={"active": True})
        assert restored.status_code == 200, restored.text
        assert restored.json()["active"] is True
        assert client.delete(f"/api/pie-day/bakeries/{used['id']}").status_code == 200
        removed_used = client.delete(f"/api/pie-day/bakeries/{used['id']}/permanent")
        assert removed_used.status_code == 200, removed_used.text
        assert removed_used.json()["detached_event_count"] == 1
        current = client.get("/api/pie-day/status").json()
        assert current["bakery_id"] is None
        assert current["bakery_name"] == "Used Bakery"
        assert client.get("/api/pie-day/bakeries", params={"include_inactive": True}).json() == []
