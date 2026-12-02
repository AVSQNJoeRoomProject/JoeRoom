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


def test_legacy_setup_event_behaves_as_pre_start_until_explicit_start():
    reset_database()
    with TestClient(app) as client:
        bakery = client.post("/api/pie-day/bakeries", json={
            "name": "Legacy Bakery",
            "menu_items": [{"name": "Legacy pie", "price": 5.0}],
        }).json()
        draft = client.post("/api/pie-day/events", json={"bakery_id": bakery["id"]})
        assert draft.status_code == 200, draft.text
        event_id = draft.json()["id"]
        run(db.pie_day_events.update_one({"id": event_id}, {"$set": {"status": "setup"}}))

        audit_before_load = run(db.pie_day_audit.find({"event_id": event_id}, {}).to_list(100))
        current = client.get("/api/pie-day/current")
        assert current.status_code == 200, current.text
        assert current.json()["status"] == "setup"
        assert run(db.pie_day_events.find_one({"id": event_id}))["status"] == "setup"
        assert len(run(db.pie_day_audit.find({"event_id": event_id}, {}).to_list(100))) == len(audit_before_load)

        saved_menu = client.post(f"/api/pie-day/{event_id}/menu/save-to-bakery")
        assert saved_menu.status_code == 200, saved_menu.text
        assert client.get("/api/pie-day/current").json()["status"] == "setup"

        config = client.put("/api/pie-day/config", json={"bakery_id": bakery["id"]})
        assert config.status_code == 200, config.text
        assert config.json()["status"] == "setup"
        assert run(db.pie_day_events.find_one({"id": event_id}))["status"] == "setup"

        started = client.post("/api/pie-day/start", json={"bakery_id": bakery["id"]})
        assert started.status_code == 200, started.text
        assert started.json()["status"] == "active"
        assert started.json()["bakery_id"] == bakery["id"]


def test_legacy_setup_menu_mutations_are_explicit_and_open_ordering():
    reset_database()
    with TestClient(app) as client:
        bakery = client.post("/api/pie-day/bakeries", json={
            "name": "Legacy Menu Bakery",
            "menu_items": [{"name": "Legacy pie", "price": 5.0}],
        }).json()
        draft = client.post("/api/pie-day/events", json={"bakery_id": bakery["id"]})
        assert draft.status_code == 200, draft.text
        event_id = draft.json()["id"]
        item_id = draft.json()["menu_items"][0]["id"]

        run(db.pie_day_events.update_one({"id": event_id}, {"$set": {"status": "setup"}}))
        assert client.get("/api/pie-day/current").json()["status"] == "setup"
        assert run(db.pie_day_events.find_one({"id": event_id}))["status"] == "setup"

        added = client.post(f"/api/pie-day/{event_id}/menu", json={"name": "Added pie", "price": 4.0})
        assert added.status_code == 200, added.text
        assert client.get("/api/pie-day/current").json()["status"] == "active"

        run(db.pie_day_events.update_one({"id": event_id}, {"$set": {"status": "setup"}}))
        updated = client.put(f"/api/pie-day/{event_id}/menu/{item_id}", json={"price": 6.0, "reason": "Legacy setup edit"})
        assert updated.status_code == 200, updated.text
        assert updated.json()["price"] == 6.0
        assert client.get("/api/pie-day/current").json()["status"] == "active"

        run(db.pie_day_events.update_one({"id": event_id}, {"$set": {"status": "setup"}}))
        archived = client.put(f"/api/pie-day/{event_id}/menu/{item_id}", json={"available": False})
        assert archived.status_code == 200, archived.text
        assert client.get("/api/pie-day/current").json()["status"] == "active"

        run(db.pie_day_events.update_one({"id": event_id}, {"$set": {"status": "setup"}}))
        removed = client.delete(f"/api/pie-day/{event_id}/menu/{item_id}/permanent")
        assert removed.status_code == 200, removed.text
        assert client.get("/api/pie-day/current").json()["status"] == "active"

        workbook = Workbook()
        sheet = workbook.active
        sheet.append(["Name", "Price"])
        sheet.append(["Imported legacy pie", 7.0])
        output = io.BytesIO()
        workbook.save(output)
        run(db.pie_day_events.update_one({"id": event_id}, {"$set": {"status": "setup"}}))
        imported = client.post(
            f"/api/pie-day/{event_id}/menu/import",
            files={"file": ("legacy-menu.xlsx", output.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert imported.status_code == 200, imported.text
        assert client.get("/api/pie-day/current").json()["status"] == "active"


def test_one_off_start_detaches_linked_draft_before_later_menu_mutation():
    reset_database()
    with TestClient(app) as client:
        bakery = client.post("/api/pie-day/bakeries", json={
            "name": "Bakery A",
            "menu_items": [{"name": "A pie", "price": 5.0}],
        }).json()
        draft = client.post("/api/pie-day/events", json={"bakery_id": bakery["id"]})
        assert draft.status_code == 200, draft.text
        saved_before_start = next(profile for profile in client.get("/api/pie-day/bakeries").json() if profile["id"] == bakery["id"])

        started = client.post("/api/pie-day/start", json={
            "bakery_name": "One-off Bakery",
            "menu_items": [{"name": "One-off pie", "price": 4.0}],
        })
        assert started.status_code == 200, started.text
        event = started.json()
        assert event["bakery_id"] is None
        assert [(item["name"], item["price"]) for item in event["menu_items"]] == [("One-off pie", 4.0)]

        added = client.post(f"/api/pie-day/{event['id']}/menu", json={"name": "One-off slice", "price": 2.0})
        assert added.status_code == 200, added.text

        saved = next(profile for profile in client.get("/api/pie-day/bakeries").json() if profile["id"] == bakery["id"])
        assert saved["menu_items"] == saved_before_start["menu_items"]


def test_linked_event_menu_changes_persist_to_profile_and_next_event():
    reset_database()
    with TestClient(app) as client:
        bakery = client.post("/api/pie-day/bakeries", json={
            "name": "Reusable Bakery",
            "menu_items": [
                {"name": "Original pie", "price": 5.0},
                {"name": "Archive me", "price": 6.0},
            ],
        }).json()
        other = client.post("/api/pie-day/bakeries", json={
            "name": "Other Bakery", "menu_items": [{"name": "Other pie", "price": 7.0}],
        }).json()
        employee = client.post("/api/employees", json={
            "first_name": "Menu", "last_name": "History", "display_name": "Menu History",
        }).json()

        first = client.post("/api/pie-day/start", json={"bakery_id": bakery["id"]})
        assert first.status_code == 200, first.text
        first_event = first.json()
        original_id = next(item["id"] for item in first_event["menu_items"] if item["name"] == "Original pie")
        order = client.post(f"/api/pie-day/{first_event['id']}/orders", json={
            "employee_id": employee["id"], "items": [{"menu_item_id": original_id, "quantity": 1}],
        })
        assert order.status_code == 200, order.text
        assert order.json()["total_amount"] == 5.0
        assert client.post(f"/api/pie-day/{first_event['id']}/review/generate").status_code == 200
        assert client.post(f"/api/pie-day/{first_event['id']}/finalize").status_code == 200

        second = client.post("/api/pie-day/start", json={
            "bakery_id": bakery["id"],
            "menu_items": [
                {"name": "Original pie", "price": 5.0},
                {"name": "Archive me", "price": 6.0},
            ],
        })
        assert second.status_code == 200, second.text
        second_event = second.json()
        added = client.post(f"/api/pie-day/{second_event['id']}/menu", json={"name": "New pie", "price": 7.5})
        assert added.status_code == 200, added.text
        original_id = next(item["id"] for item in client.get(f"/api/pie-day/{second_event['id']}/menu").json() if item["name"] == "Original pie")
        renamed = client.put(f"/api/pie-day/{second_event['id']}/menu/{original_id}", json={
            "name": "Renamed pie", "price": 8.5, "reason": "Updated reusable menu",
        })
        assert renamed.status_code == 200, renamed.text
        archived_id = next(item["id"] for item in client.get(f"/api/pie-day/{second_event['id']}/menu").json() if item["name"] == "Archive me")
        assert client.put(f"/api/pie-day/{second_event['id']}/menu/{archived_id}", json={"available": False}).status_code == 200
        removed = client.delete(f"/api/pie-day/{second_event['id']}/menu/{archived_id}/permanent")
        assert removed.status_code == 200, removed.text

        saved = next(profile for profile in client.get("/api/pie-day/bakeries").json() if profile["id"] == bakery["id"])
        assert {(item["name"], item["price"], item["available"]) for item in saved["menu_items"]} == {
            ("Original pie", 5.0, True), ("Archive me", 6.0, True),
        }
        untouched = next(profile for profile in client.get("/api/pie-day/bakeries").json() if profile["id"] == other["id"])
        assert untouched["menu_items"] == other["menu_items"]

        saved_menu = client.post(f"/api/pie-day/{second_event['id']}/menu/save-to-bakery")
        assert saved_menu.status_code == 200, saved_menu.text
        saved = next(profile for profile in client.get("/api/pie-day/bakeries").json() if profile["id"] == bakery["id"])
        assert {(item["name"], item["price"], item["available"]) for item in saved["menu_items"]} == {
            ("Renamed pie", 8.5, True), ("New pie", 7.5, True),
        }
        audit = run(db.pie_day_audit.find({"event_id": second_event["id"], "action": "menu_saved_to_bakery"}, {}).to_list(10))
        assert len(audit) == 1
        assert audit[0]["details"]["bakery_id"] == bakery["id"]

        assert client.post(f"/api/pie-day/{second_event['id']}/review/generate").status_code == 200
        assert client.post(f"/api/pie-day/{second_event['id']}/finalize").status_code == 200
        third = client.post("/api/pie-day/start", json={"bakery_id": bakery["id"]})
        assert third.status_code == 200, third.text
        assert {item["name"] for item in third.json()["menu_items"]} == {"Renamed pie", "New pie"}

        config = client.put("/api/pie-day/config", json={
            "bakery_id": bakery["id"], "menu_items": [{"name": "Config pie", "price": 9.0}],
        })
        assert config.status_code == 200, config.text
        saved = next(profile for profile in client.get("/api/pie-day/bakeries").json() if profile["id"] == bakery["id"])
        assert {(item["name"], item["price"]) for item in saved["menu_items"]} == {
            ("Renamed pie", 8.5), ("New pie", 7.5),
        }

        workbook = Workbook()
        sheet = workbook.active
        sheet.append(["Name", "Price"])
        sheet.append(["Imported pie", 10.0])
        sheet.append(["Imported slice", 2.5])
        output = io.BytesIO()
        workbook.save(output)
        imported = client.post(
            f"/api/pie-day/{third.json()['id']}/menu/import",
            files={"file": ("menu.xlsx", output.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert imported.status_code == 200, imported.text
        saved = next(profile for profile in client.get("/api/pie-day/bakeries").json() if profile["id"] == bakery["id"])
        assert {(item["name"], item["price"]) for item in saved["menu_items"]} == {
            ("Renamed pie", 8.5), ("New pie", 7.5),
        }

        history = client.get("/api/pie-day/history").json()
        first_history = next(entry for entry in history if entry["id"] == first_event["id"])
        assert first_history["individual_snapshot"][0]["items"][0]["menu_item_name"] == "Original pie"
        assert first_history["individual_snapshot"][0]["items"][0]["price_at_time"] == 5.0


def test_config_switch_to_saved_bakery_clones_target_menu_before_later_mutation():
    reset_database()
    with TestClient(app) as client:
        bakery_a = client.post("/api/pie-day/bakeries", json={
            "name": "Bakery A",
            "menu_items": [{"name": "A pie", "price": 5.0}, {"name": "A slice", "price": 2.5}],
        }).json()
        bakery_b = client.post("/api/pie-day/bakeries", json={
            "name": "Bakery B",
            "menu_items": [{"name": "B pie", "price": 8.0}, {"name": "B slice", "price": 3.5}],
        }).json()

        started = client.post("/api/pie-day/start", json={"bakery_id": bakery_a["id"]})
        assert started.status_code == 200, started.text
        event = started.json()

        switched = client.put("/api/pie-day/config", json={"bakery_id": bakery_b["id"]})
        assert switched.status_code == 200, switched.text
        current = client.get("/api/pie-day/current").json()
        assert current["bakery_id"] == bakery_b["id"]
        assert {(item["name"], item["price"]) for item in current["menu_items"]} == {
            ("B pie", 8.0), ("B slice", 3.5),
        }

        added = client.post(f"/api/pie-day/{event['id']}/menu", json={"name": "B new", "price": 4.0})
        assert added.status_code == 200, added.text

        profiles = {profile["id"]: profile for profile in client.get("/api/pie-day/bakeries").json()}
        assert {(item["name"], item["price"]) for item in profiles[bakery_a["id"]]["menu_items"]} == {
            ("A pie", 5.0), ("A slice", 2.5),
        }
        assert {(item["name"], item["price"]) for item in profiles[bakery_b["id"]]["menu_items"]} == {
            ("B pie", 8.0), ("B slice", 3.5),
        }


def test_one_off_event_menu_changes_do_not_create_a_bakery_profile():
    reset_database()
    with TestClient(app) as client:
        started = client.post("/api/pie-day/start", json={
            "bakery_name": "One-off Bakery", "menu_items": [{"name": "One-off pie", "price": 4.0}],
        })
        assert started.status_code == 200, started.text
        event = started.json()
        added = client.post(f"/api/pie-day/{event['id']}/menu", json={"name": "One-off slice", "price": 2.0})
        assert added.status_code == 200, added.text
        assert client.get("/api/pie-day/bakeries").json() == []


def test_menu_save_rejects_one_off_review_and_finalized_events():
    reset_database()
    with TestClient(app) as client:
        bakery = client.post("/api/pie-day/bakeries", json={
            "name": "Saved Bakery", "menu_items": [{"name": "Saved pie", "price": 5.0}],
        }).json()
        active = client.post("/api/pie-day/start", json={"bakery_id": bakery["id"]}).json()
        assert client.post(f"/api/pie-day/{active['id']}/review/generate").status_code == 200
        assert client.post(f"/api/pie-day/{active['id']}/menu/save-to-bakery").status_code == 409
        assert client.post(f"/api/pie-day/{active['id']}/finalize").status_code == 200
        assert client.post(f"/api/pie-day/{active['id']}/menu/save-to-bakery").status_code == 409

        one_off = client.post("/api/pie-day/start", json={
            "bakery_name": "One-off Bakery", "menu_items": [{"name": "One-off pie", "price": 4.0}],
        }).json()
        rejected = client.post(f"/api/pie-day/{one_off['id']}/menu/save-to-bakery")
        assert rejected.status_code == 409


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
