"""Focused coverage for merch, physical checks, and employee identity repair."""

import asyncio
import io
import os
import tempfile
import uuid
from datetime import datetime, timezone
from pathlib import Path

os.environ["JOE_ROOM_DB_PATH"] = str(
    Path(tempfile.gettempdir()) / f"joeroom-new-workflows-{uuid.uuid4()}.db"
)
os.environ["LOCALAPPDATA"] = tempfile.mkdtemp(prefix="joeroom-new-workflows-localappdata-")
os.environ["PYTHON_DOTENV_DISABLED"] = "1"
os.environ["JOEROOM_SMTP_HOST"] = ""

from fastapi.testclient import TestClient  # noqa: E402
from openpyxl import Workbook, load_workbook  # noqa: E402

import database  # noqa: E402
from database import BeerShoutDB, PieDayEventDB, PieDayOrderDB, create_db_and_tables, db  # noqa: E402
import server  # noqa: E402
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
        db.beer_shout_uses,
        db.beer_shouts,
        db.pie_day_audit,
        db.pie_day_refunds,
        db.pie_day_ledger_entries,
        db.pie_day_orders,
        db.pie_day_menu_items,
        db.pie_day_events,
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


def create_restock_line(client, menu_item_id, future_sale_price, units=10, restock_date="2026-11-26"):
    response = client.post(
        "/api/inventory/restocks",
        json={
            "restock_date": restock_date,
            "supplier_summary": "Temporary test supplier",
            "lines": [{
                "menu_item_id": menu_item_id,
                "receipt_description": f"Test batch at ${future_sale_price:.2f}",
                "pack_count": 1,
                "units_per_pack": units,
                "total_cost": float(units),
                "future_sale_price": future_sale_price,
            }],
        },
    )
    assert response.status_code == 200, response.text
    storage = client.get("/api/inventory/storage")
    assert storage.status_code == 200, storage.text
    return next(
        line for line in storage.json()
        if line["menu_item_id"] == menu_item_id
        and abs(float(line["future_sale_price"]) - future_sale_price) < 0.001
    )


def make_master_workbook(names):
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Print BILLS"
    sheet.append(["Name", "Status", "TOTAL"])
    for name in names:
        sheet.append([name, "Active", 0])
    payload = io.BytesIO()
    workbook.save(payload)
    return payload.getvalue()


def test_merch_purchase_is_billable_and_exports_with_cycle():
    with setup_client() as client:
        settings = client.get("/api/settings")
        assert settings.status_code == 200, settings.text
        assert "social_club_pin" not in settings.json()
        employee = create_employee(client)

        rejected_access = client.post("/api/merch/access", json={"pin": "2468"})
        assert rejected_access.status_code == 401, rejected_access.text
        assert "Committee PIN" in rejected_access.json()["detail"]
        access = client.post("/api/merch/access", json={"pin": "1234"})
        assert access.status_code == 200, access.text
        token = access.json()["session_token"]
        headers = {"x-merch-session": token}
        committee_login = client.post("/api/committee/login", json={"pin": "1234"})
        assert committee_login.status_code == 200, committee_login.text
        login_payload = committee_login.json()
        assert login_payload["success"] is True
        assert login_payload["duration_minutes"] == 5
        assert login_payload["session_token"]
        assert login_payload["expires_at"]
        handoff_headers = {"x-merch-session": login_payload["session_token"]}
        assert client.get("/api/merch/items", headers=handoff_headers).status_code == 200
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


def test_receipt_preview_handles_no_detection_and_manual_only_formats(monkeypatch):
    calls = []

    def no_detection(image):
        calls.append(image.shape)
        return None, [0.1]

    monkeypatch.setattr(server, "LOCAL_RECEIPT_OCR", no_detection)
    image_data = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    client = TestClient(app)
    response = client.post(
        "/api/inventory/receipt-preview",
        json={
            "parts": [
                {"file_name": "faint.png", "file_data": image_data},
                {"file_name": "manual.pdf", "file_data": "data:application/pdf;base64,JVBERi0xLjQK"},
                {"file_name": "manual.bmp", "file_data": "data:image/bmp;base64,AAAA"},
            ],
        },
    )

    assert response.status_code == 200, response.text
    receipts = response.json()["receipts"]
    assert receipts[0]["rows"] == []
    assert receipts[0]["warning"] == "No text detected"
    assert receipts[0]["elapsed_seconds"] == 0.2
    assert "PDF receipts are not supported" in receipts[1]["error"]
    assert "JPEG, PNG, or WebP" in receipts[2]["error"]
    assert len(calls) == 2  # One initial read and one conservative retry.

    capped = client.post(
        "/api/inventory/receipt-preview",
        json={"parts": [{"file_name": f"part-{index}.png", "file_data": image_data} for index in range(13)]},
    )
    assert capped.status_code == 422, capped.text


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


def test_master_import_blocks_ambiguous_cards_and_rows_without_mutation():
    with setup_client() as client:
        exact_one = create_employee(client, "Smith, Alex")
        exact_two = create_employee(client, "Smith, Alex")
        assert client.delete(f"/api/employees/{exact_two['id']}").status_code == 200
        close_one = create_employee(client, "Bloggs, Joe, CPL")
        close_two = create_employee(client, "Bloggs, Joe, SGT")
        row_target = create_employee(client, "Miller, Pat")
        workbook_duplicate = create_employee(client, "Duplicate, Roster")
        existing_ids = [exact_one["id"], exact_two["id"], close_one["id"], close_two["id"], row_target["id"], workbook_duplicate["id"]]
        before = {
            employee_id: run(db.employees.find_one({"id": employee_id}, {"_id": 0}))
            for employee_id in existing_ids
        }
        workbook = make_master_workbook([
            "Smith, Alex",
            "Joe Bloggs",
            "Miller, Pat",
            "Pat Miller",
            "Duplicate, Roster",
            "Duplicate, Roster",
            "Unique, Person",
        ])
        files = {"file": ("Master.xlsx", workbook, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}

        preview = client.post("/api/employees/import-master-preview", files=files)
        assert preview.status_code == 200, preview.text
        body = preview.json()
        statuses = {row["display_name"]: row["status"] for row in body["employees"]}
        assert statuses == {
            "Smith, Alex": "ambiguous_duplicate",
            "Joe Bloggs": "ambiguous_duplicate",
            "Miller, Pat": "ambiguous_duplicate",
            "Pat Miller": "ambiguous_duplicate",
            "Duplicate, Roster": "ambiguous_duplicate",
            "Unique, Person": "new",
        }
        assert body["duplicate_names"] == ["Duplicate, Roster"]
        assert body["new_count"] == 1
        assert body["already_exists_count"] == 0
        assert body["potential_duplicate_count"] == 0
        assert body["ambiguous_duplicate_count"] == 5
        assert body["eligible_count"] == 1
        assert next(row for row in body["employees"] if row["display_name"] == "Duplicate, Roster")["matched_employee_id"] is None

        imported = client.post("/api/employees/import-master", files=files)
        assert imported.status_code == 200, imported.text
        assert imported.json()["added"] == 1
        assert imported.json()["ambiguous_duplicate_count"] == 5
        assert imported.json()["eligible_count"] == 1
        assert imported.json()["refreshed"] == 0
        for employee_id, employee_before in before.items():
            assert run(db.employees.find_one({"id": employee_id}, {"_id": 0})) == employee_before
        employees = run(db.employees.find({}, {"_id": 0}).to_list(100))
        assert sum(employee["display_name"] == "Unique, Person" for employee in employees) == 1
        assert sum(employee["display_name"] == "Duplicate, Roster" for employee in employees) == 1


def test_master_preview_keeps_name_order_rank_and_unicode_distinctions():
    with setup_client() as client:
        create_employee(client, "Lee Taylor")
        create_employee(client, "Taylor, Lee, CPL")
        create_employee(client, "Māori, Hine, CPL")
        workbook = make_master_workbook([
            "Taylor Lee",
            "Taylor, Lee, SGT",
            "Maori, Hine, CPL",
            "Unique, Person",
        ])
        files = {"file": ("Master.xlsx", workbook, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}

        preview = client.post("/api/employees/import-master-preview", files=files)
        assert preview.status_code == 200, preview.text
        statuses = {row["display_name"]: row["status"] for row in preview.json()["employees"]}
        assert statuses["Taylor Lee"] == "new"
        assert statuses["Taylor, Lee, SGT"] == "ambiguous_duplicate"
        assert statuses["Maori, Hine, CPL"] == "new"
        assert statuses["Unique, Person"] == "new"


def test_master_import_keeps_distinct_exact_ranked_names_separate():
    with setup_client() as client:
        cpl = create_employee(client, "Bloggs, Joe, CPL")
        sgt = create_employee(client, "Bloggs, Joe, SGT")
        workbook = make_master_workbook([cpl["display_name"], sgt["display_name"], "Unique, Person"])
        files = {"file": ("Master.xlsx", workbook, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}

        preview = client.post("/api/employees/import-master-preview", files=files)
        assert preview.status_code == 200, preview.text
        body = preview.json()
        statuses = {row["display_name"]: row["status"] for row in body["employees"]}
        assert statuses[cpl["display_name"]] == "already_exists"
        assert statuses[sgt["display_name"]] == "already_exists"
        assert body["new_count"] == 1
        assert body["already_exists_count"] == 2
        assert body["ambiguous_duplicate_count"] == 0

        imported = client.post("/api/employees/import-master", files=files)
        assert imported.status_code == 200, imported.text
        assert imported.json()["added"] == 1
        assert imported.json()["refreshed"] == 2
        assert imported.json()["skipped"] == 0
        assert {employee["display_name"] for employee in client.get("/api/employees").json()} == {
            "Bloggs, Joe, CPL", "Bloggs, Joe, SGT", "Unique, Person",
        }


def test_employee_history_and_merge_guards_keep_audit_records_safe():
    with setup_client() as client:
        merch_employee = create_employee(client, "Merch, Lee")
        access = client.post("/api/merch/access", json={"pin": "1234"})
        assert access.status_code == 200, access.text
        merch_headers = {"x-merch-session": access.json()["session_token"]}
        merch_item = client.post(
            "/api/merch/items",
            headers=merch_headers,
            json={"name": "History shirt", "price": 10, "cost_price": 4, "current_stock": 1},
        )
        assert merch_item.status_code == 200, merch_item.text
        purchase = client.post(
            "/api/merch/purchases",
            headers=merch_headers,
            json={"employee_id": merch_employee["id"], "items": [{"merch_item_id": merch_item.json()["id"], "quantity": 1}]},
        )
        assert purchase.status_code == 200, purchase.text
        run(db.employees.update_one({"id": merch_employee["id"]}, {"$set": {"balance": 0.0}}))
        assert client.delete(f"/api/employees/{merch_employee['id']}").status_code == 200
        merch_delete = client.delete(f"/api/employees/{merch_employee['id']}/permanent")
        assert merch_delete.status_code == 409, merch_delete.text
        assert "merch" in merch_delete.json()["detail"].lower()

        survivor = create_employee(client, "Survivor, One")
        duplicate = create_employee(client, "Duplicate, Two")
        run(db.employees.update_one(
            {"id": duplicate["id"]},
            {"$set": {"balance": 10.0, "pie_day_reserved": 2.5}},
        ))
        merge_preview = client.get(
            "/api/employees/duplicate-preview",
            params={"survivor_id": survivor["id"], "duplicate_id": duplicate["id"]},
        )
        assert merge_preview.status_code == 200, merge_preview.text
        assert "duplicate's balance" in merge_preview.json()["warning"].lower()
        resolved = client.post(
            "/api/employees/resolve-duplicate",
            json={"survivor_id": survivor["id"], "duplicate_id": duplicate["id"], "reason": "Confirmed duplicate card"},
        )
        assert resolved.status_code == 200, resolved.text
        survivor_after = client.get(f"/api/employees/{survivor['id']}").json()
        duplicate_after = run(db.employees.find_one({"id": duplicate["id"]}, {"_id": 0}))
        assert survivor_after["balance"] == 10.0
        assert survivor_after["pie_day_reserved"] == 2.5
        assert duplicate_after["balance"] == 0.0
        assert duplicate_after["pie_day_reserved"] == 0.0
        reservations = run(server._open_pie_day_reservation_amounts())
        assert {employee_id: float(amount) for employee_id, amount in reservations.items()} == {survivor["id"]: 2.5}
        merged_edit = client.put(f"/api/employees/{duplicate['id']}", json={"display_name": "Changed audit card"})
        assert merged_edit.status_code == 409, merged_edit.text

        linked_survivor = create_employee(client, "Linked, Survivor")
        linked_duplicate = create_employee(client, "Linked, Duplicate")
        linked = client.post(
            "/api/employees/resolve-duplicate",
            json={"survivor_id": linked_survivor["id"], "duplicate_id": linked_duplicate["id"], "reason": "Keep audit link"},
        )
        assert linked.status_code == 200, linked.text
        assert client.delete(f"/api/employees/{linked_survivor['id']}").status_code == 200
        linked_delete = client.delete(f"/api/employees/{linked_survivor['id']}/permanent")
        assert linked_delete.status_code == 409, linked_delete.text
        assert "merged" in linked_delete.json()["detail"].lower()


def test_unused_archived_card_with_shared_name_can_be_deleted_by_id():
    with setup_client() as client:
        active = create_employee(client, "Shared, Name")
        archived = create_employee(client, "Shared, Name")
        assert client.delete(f"/api/employees/{archived['id']}").status_code == 200

        removed = client.delete(f"/api/employees/{archived['id']}/permanent")
        assert removed.status_code == 200, removed.text
        assert client.get(f"/api/employees/{active['id']}").status_code == 200
        assert client.get(f"/api/employees/{archived['id']}").status_code == 404


def test_resolve_duplicate_transfers_waiting_order_once_and_freezes_ticks_to_target():
    with setup_client() as client:
        source = create_employee(client, "Wrong Format")
        target = create_employee(client, "Correct, Employee, CPL")
        item = create_menu_item(client, "Tick item")
        order = client.post(
            "/api/orders",
            json={"employee_id": source["id"], "items": [{"menu_item_id": item["id"], "quantity": 1}]},
        )
        assert order.status_code == 200, order.text
        assert client.delete(f"/api/employees/{source['id']}").status_code == 200

        preview = client.get(
            "/api/employees/duplicate-preview",
            params={"survivor_id": target["id"], "duplicate_id": source["id"]},
        )
        assert preview.status_code == 200, preview.text
        assert preview.json()["source"]["id"] == source["id"]
        assert preview.json()["target"]["id"] == target["id"]

        resolved = client.post(
            "/api/employees/resolve-duplicate",
            json={"survivor_id": target["id"], "duplicate_id": source["id"], "reason": "Correct the roster card"},
        )
        assert resolved.status_code == 200, resolved.text
        assert resolved.json()["pending_orders_reassigned"] == 1
        assert resolved.json()["balance_transferred"] == 2.5
        saved_order = run(db.orders.find_one({"id": order.json()["id"]}, {"_id": 0}))
        assert saved_order["employee_id"] == target["id"]
        assert saved_order["employee_name"] == target["display_name"]
        assert client.get(f"/api/employees/{target['id']}").json()["balance"] == 2.5
        source_record = run(db.employees.find_one({"id": source["id"]}, {"_id": 0}))
        assert source_record["balance"] == 0.0
        assert source_record["pie_day_reserved"] == 0.0
        assert source_record["active"] is False

        stale = client.post(
            "/api/employees/resolve-duplicate",
            json={"survivor_id": target["id"], "duplicate_id": source["id"], "reason": "Retry"},
        )
        assert stale.status_code == 409, stale.text
        assert client.get(f"/api/employees/{target['id']}").json()["balance"] == 2.5
        assert run(db.orders.find_one({"id": order.json()["id"]}, {"_id": 0}))["employee_id"] == target["id"]

        frozen = client.post("/api/billing/cycles/freeze", json={"cycle_name": "After identity transfer"})
        assert frozen.status_code == 200, frozen.text
        workbook = load_workbook(io.BytesIO(frozen.content), data_only=True)
        tick_sheet = workbook["Tick Transfer"]
        headers = [cell.value for cell in tick_sheet[1]]
        rows = {
            row[headers.index("Employee Name")]: row
            for row in tick_sheet.iter_rows(min_row=2, values_only=True)
        }
        assert target["display_name"] in rows
        assert rows[target["display_name"]][headers.index("$2.50")] == 1
        assert source["display_name"] not in rows


def test_resolve_duplicate_rejects_conflicting_live_pie_day_without_partial_mutation():
    with setup_client() as client:
        source = create_employee(client, "Pie Source")
        target = create_employee(client, "Pie Target")
        now = datetime.now(timezone.utc).isoformat()
        event_id = str(uuid.uuid4())
        event = PieDayEventDB(
            id=event_id,
            event_date="2026-11-26",
            status="active",
            started_at=now,
            created_at=now,
        )
        run(db.pie_day_events.insert_one(event.model_dump()))
        for employee in (source, target):
            order = PieDayOrderDB(
                id=str(uuid.uuid4()),
                event_id=event_id,
                employee_id=employee["id"],
                employee_name=employee["display_name"],
                total_amount=2.5,
                submitted_at=now,
                updated_at=now,
            )
            run(db.pie_day_orders.insert_one(order.model_dump()))
        before_source = run(db.employees.find_one({"id": source["id"]}, {"_id": 0}))
        before_target = run(db.employees.find_one({"id": target["id"]}, {"_id": 0}))

        response = client.post(
            "/api/employees/resolve-duplicate",
            json={"survivor_id": target["id"], "duplicate_id": source["id"], "reason": "Unsafe Pie Day collision"},
        )
        assert response.status_code == 409, response.text
        assert "pie day" in response.json()["detail"].lower()
        assert run(db.employees.find_one({"id": source["id"]}, {"_id": 0})) == before_source
        assert run(db.employees.find_one({"id": target["id"]}, {"_id": 0})) == before_target
        assert {
            row["employee_id"]
            for row in run(db.pie_day_orders.find({"event_id": event_id}, {"_id": 0}).to_list())
        } == {source["id"], target["id"]}


def test_resolve_duplicate_rejects_cancelled_target_pie_day_row_without_partial_mutation():
    with setup_client() as client:
        source = create_employee(client, "Pie Source")
        target = create_employee(client, "Pie Target")
        now = datetime.now(timezone.utc).isoformat()
        event_id = str(uuid.uuid4())
        event = PieDayEventDB(
            id=event_id,
            event_date="2026-11-26",
            status="active",
            started_at=now,
            created_at=now,
        )
        run(db.pie_day_events.insert_one(event.model_dump()))
        cancelled_order_id = str(uuid.uuid4())
        source_order_id = str(uuid.uuid4())
        run(db.pie_day_orders.insert_one(PieDayOrderDB(
            id=cancelled_order_id,
            event_id=event_id,
            employee_id=target["id"],
            employee_name=target["display_name"],
            total_amount=2.5,
            status="cancelled",
            submitted_at=now,
            updated_at=now,
        ).model_dump()))
        run(db.pie_day_orders.insert_one(PieDayOrderDB(
            id=source_order_id,
            event_id=event_id,
            employee_id=source["id"],
            employee_name=source["display_name"],
            total_amount=2.5,
            status="submitted",
            submitted_at=now,
            updated_at=now,
        ).model_dump()))
        before_source = run(db.employees.find_one({"id": source["id"]}, {"_id": 0}))
        before_target = run(db.employees.find_one({"id": target["id"]}, {"_id": 0}))

        response = client.post(
            "/api/employees/resolve-duplicate",
            json={"survivor_id": target["id"], "duplicate_id": source["id"], "reason": "Cancelled Pie Day collision"},
        )
        assert response.status_code == 409, response.text
        detail = response.json()["detail"].lower()
        assert "surviving card" in detail
        assert "cancelled" in detail
        assert run(db.employees.find_one({"id": source["id"]}, {"_id": 0})) == before_source
        assert run(db.employees.find_one({"id": target["id"]}, {"_id": 0})) == before_target

        rows = {
            row["id"]: row
            for row in run(db.pie_day_orders.find({"event_id": event_id}, {"_id": 0}).to_list())
        }
        assert rows[cancelled_order_id]["employee_id"] == target["id"]
        assert rows[cancelled_order_id]["status"] == "cancelled"
        assert rows[source_order_id]["employee_id"] == source["id"]
        assert rows[source_order_id]["status"] == "submitted"


def test_resolve_duplicate_rejects_active_beer_shout_without_partial_mutation():
    with setup_client() as client:
        source = create_employee(client, "Shout Source")
        target = create_employee(client, "Shout Target")
        now = datetime.now(timezone.utc).isoformat()
        shout = BeerShoutDB(
            id=str(uuid.uuid4()),
            shouter_employee_id=source["id"],
            shouter_name=source["display_name"],
            maximum_amount=20.0,
            started_at=now,
            expires_at=now,
            status="active",
        )
        run(db.beer_shouts.insert_one(shout.model_dump()))
        before_source = run(db.employees.find_one({"id": source["id"]}, {"_id": 0}))
        response = client.post(
            "/api/employees/resolve-duplicate",
            json={"survivor_id": target["id"], "duplicate_id": source["id"], "reason": "Unsafe shout state"},
        )
        assert response.status_code == 409, response.text
        assert "beer shout" in response.json()["detail"].lower()
        assert run(db.employees.find_one({"id": source["id"]}, {"_id": 0})) == before_source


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


def test_physical_check_and_move_commit_as_one_ready_and_storage_update():
    with setup_client() as client:
        item = create_menu_item(client, "Combined move", stock=5)
        line = create_restock_line(client, item["id"], 3.0, units=10)
        moved = client.post(
            "/api/inventory/move-to-sale",
            json={
                "menu_item_id": item["id"],
                "restock_line_id": line["id"],
                "quantity": 2,
                "physical_check": {
                    "expected_quantity": 5,
                    "actual_quantity": 4,
                    "note": "Counted before opening",
                },
            },
        )
        assert moved.status_code == 200, moved.text

        current = client.get(f"/api/menu-items/{item['id']}").json()
        assert current["current_stock"] == 6
        assert current["storage_stock"] == 8
        assert current["pending_sale_price"] == 3.0
        saved_line = run(db.restock_lines.find_one({"id": line["id"]}, {"_id": 0}))
        assert saved_line["storage_quantity"] == 8
        assert saved_line["ready_quantity"] == 2
        variance = client.get("/api/inventory/variances").json()[0]
        assert variance["stock_location"] == "ready"
        assert variance["expected_quantity"] == 5
        assert variance["actual_quantity"] == 4
        assert variance["variance_quantity"] == -1
        assert variance["unit_cost"] == 1.0
        assert variance["loss_value"] == 1.0
        assert variance["attention"] is False
        assert variance["missing_units_threshold"] == 2
        assert variance["loss_value_threshold"] == 10.0
        history = run(db.inventory_history.find({"menu_item_id": item["id"]}, {"_id": 0}).to_list(100))
        assert {entry["action"] for entry in history} >= {"restock", "physical_check", "transfer_out", "transfer_in"}
        physical = next(entry for entry in history if entry["action"] == "physical_check")
        assert physical["stock_location"] == "ready"
        assert physical["quantity_change"] == -1


def test_stale_physical_check_rolls_back_without_any_move_or_variance_write():
    with setup_client() as client:
        item = create_menu_item(client, "Stale move", stock=5)
        line = create_restock_line(client, item["id"], 3.0, units=10)
        before_history = run(db.inventory_history.find({"menu_item_id": item["id"]}, {"_id": 0}).to_list(100))
        stale = client.post(
            "/api/inventory/move-to-sale",
            json={
                "menu_item_id": item["id"],
                "restock_line_id": line["id"],
                "quantity": 2,
                "physical_check": {"expected_quantity": 4, "actual_quantity": 3},
            },
        )
        assert stale.status_code == 409, stale.text
        assert stale.json()["detail"]["code"] == "stale_physical_check"
        current = client.get(f"/api/menu-items/{item['id']}").json()
        assert current["current_stock"] == 5
        assert current["storage_stock"] == 10
        saved_line = run(db.restock_lines.find_one({"id": line["id"]}, {"_id": 0}))
        assert saved_line["storage_quantity"] == 10
        assert saved_line["ready_quantity"] == 0
        assert client.get("/api/inventory/variances").json() == []
        after_history = run(db.inventory_history.find({"menu_item_id": item["id"]}, {"_id": 0}).to_list(100))
        assert after_history == before_history


def test_price_conflict_rolls_back_physical_check_then_retry_commits_once():
    with setup_client() as client:
        item = create_menu_item(client, "Conflict move", stock=5)
        first_line = create_restock_line(client, item["id"], 3.0, units=10, restock_date="2026-11-26")
        second_line = create_restock_line(client, item["id"], 4.0, units=10, restock_date="2026-11-27")

        first_move = client.post(
            "/api/inventory/move-to-sale",
            json={
                "menu_item_id": item["id"],
                "restock_line_id": first_line["id"],
                "quantity": 1,
                "physical_check": {"expected_quantity": 5, "actual_quantity": 5},
            },
        )
        assert first_move.status_code == 200, first_move.text
        before_retry_item = client.get(f"/api/menu-items/{item['id']}").json()
        before_retry_variances = client.get("/api/inventory/variances").json()
        before_retry_history = run(db.inventory_history.find({"menu_item_id": item["id"]}, {"_id": 0}).to_list(100))

        conflict_payload = {
            "menu_item_id": item["id"],
            "restock_line_id": second_line["id"],
            "quantity": 1,
            "physical_check": {"expected_quantity": 6, "actual_quantity": 6},
        }
        conflict = client.post("/api/inventory/move-to-sale", json=conflict_payload)
        assert conflict.status_code == 409, conflict.text
        assert conflict.json()["detail"]["code"] == "mixed_price_decision_required"
        assert client.get(f"/api/menu-items/{item['id']}").json() == before_retry_item
        assert client.get("/api/inventory/variances").json() == before_retry_variances
        assert run(db.inventory_history.find({"menu_item_id": item["id"]}, {"_id": 0}).to_list(100)) == before_retry_history
        unchanged_line = run(db.restock_lines.find_one({"id": second_line["id"]}, {"_id": 0}))
        assert unchanged_line["storage_quantity"] == 10
        assert unchanged_line["ready_quantity"] == 0

        retry = client.post(
            "/api/inventory/move-to-sale",
            json={**conflict_payload, "price_conflict_choice": "use_incoming"},
        )
        assert retry.status_code == 200, retry.text
        current = client.get(f"/api/menu-items/{item['id']}").json()
        assert current["current_stock"] == 7
        assert current["storage_stock"] == 18
        assert current["pending_sale_price"] == 4.0
        assert len(client.get("/api/inventory/variances").json()) == 2
        retry_line = run(db.restock_lines.find_one({"id": second_line["id"]}, {"_id": 0}))
        assert retry_line["storage_quantity"] == 9
        assert retry_line["ready_quantity"] == 1
