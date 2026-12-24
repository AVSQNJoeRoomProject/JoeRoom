"""Tests for visitor cards, card notifications, and blacklist timing."""
import asyncio
from concurrent.futures import ThreadPoolExecutor
import os
import threading
import tempfile
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
import smtplib
import json

import pytest
from sqlalchemy import create_engine as create_sqlalchemy_engine, inspect, text

os.environ["JOE_ROOM_DB_PATH"] = str(
    Path(tempfile.gettempdir()) / f"joeroom-qol-{uuid.uuid4()}.db"
)

from fastapi.testclient import TestClient  # noqa: E402
import database  # noqa: E402
from database import create_db_and_tables, db  # noqa: E402
import server  # noqa: E402
from server import app  # noqa: E402
from server import _email_failure_reason  # noqa: E402


def run(coroutine):
    return asyncio.run(coroutine)


def reset_database():
    create_db_and_tables()
    for collection in (
        db.beer_shout_uses,
        db.beer_shouts,
        db.billing_cycles,
        db.inventory_history,
        db.restock_corrections,
        db.restock_lines,
        db.restock_runs,
        db.orders,
        db.merch_purchases,
        db.merch_items,
        db.menu_items,
        db.employees,
        db.settings,
    ):
        run(collection.delete_many({}))


def setup_client():
    reset_database()
    client = TestClient(app)
    client.post("/api/setup", json={"committee_pin": "1234"})
    return client


def create_employee(client, balance=0, first_name="Quality", last_name="Tester"):
    response = client.post(
        "/api/employees",
        json={
            "service_number": f"QOL-{uuid.uuid4()}",
            "first_name": first_name,
            "last_name": last_name,
            "display_name": f"{last_name}, {first_name}",
            "balance": balance,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def create_menu_item(client, name="Temporary test item"):
    response = client.post(
        "/api/menu-items",
        json={
            "name": name,
            "category": "Misc",
            "price_group": "$2.50",
            "price": 2.5,
            "current_stock": 10,
            "reorder_level": 1,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def create_merch_session_headers(client):
    response = client.post("/api/merch/access", json={"pin": "1234"})
    assert response.status_code == 200, response.text
    return {"x-merch-session": response.json()["session_token"]}


def create_merch_item(client, headers, name="Test merch item", price=12.5, stock=5):
    response = client.post(
        "/api/merch/items",
        headers=headers,
        json={"name": name, "price": price, "current_stock": stock},
    )
    assert response.status_code == 200, response.text
    return response.json()


def create_discountable_item(client, name="Discount test item", stock=2):
    response = client.post(
        "/api/menu-items",
        json={
            "name": name,
            "category": "Misc",
            "price_group": "$3.00",
            "price": 3.0,
            "current_stock": stock,
            "reorder_level": 1,
            "discount_active": True,
            "discount_price": 2.0,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_receipt_ocr_initialisation_failure_keeps_manual_fallback(monkeypatch):
    """A missing packaged OCR model must not make the restock route unusable."""
    server.LOCAL_RECEIPT_OCR = None

    def fail_to_load_ocr():
        raise RuntimeError("OCR model files are unavailable")

    monkeypatch.setattr(server, "RapidOCR", fail_to_load_ocr)
    client = TestClient(app)
    response = client.post(
        "/api/inventory/receipt-preview",
        json={
            "parts": [{
                "file_name": "receipt.png",
                "file_data": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
            }],
        },
    )

    assert response.status_code == 503
    assert response.json()["detail"] == "The local receipt reader is unavailable. Enter the receipt manually."
    server.LOCAL_RECEIPT_OCR = None


def test_restock_goes_to_storage_and_policy_two_defers_a_new_price_until_empty():
    with setup_client() as client:
        coke = create_menu_item(client, "Coke")
        response = client.post(
            "/api/inventory/restocks",
            json={
                "restock_date": "2026-07-30",
                "supplier_summary": "Pak'nSave",
                "receipts": [{"file_name": "receipt-1.jpg"}],
                "lines": [{
                    "menu_item_id": coke["id"], "receipt_description": "Coca-Cola 24 pack",
                    "pack_count": 1, "units_per_pack": 24, "total_cost": 48.0,
                    "future_sale_price": 3.5,
                }],
            },
        )
        assert response.status_code == 200, response.text
        stored = client.get("/api/inventory/storage").json()
        assert len(stored) == 1 and stored[0]["storage_quantity"] == 24
        moved = client.post("/api/inventory/move-to-sale", json={
            "menu_item_id": coke["id"], "restock_line_id": stored[0]["id"], "quantity": 5,
        })
        assert moved.status_code == 200, moved.text
        assert "Policy 2" in moved.json()["message"]
        current = client.get(f"/api/menu-items/{coke['id']}").json()
        assert current["current_stock"] == 15
        assert current["storage_stock"] == 19
        assert current["price"] == 2.5
        order = client.post("/api/orders", json={"employee_id": create_employee(client)["id"], "items": [{"menu_item_id": coke["id"], "quantity": 15}]})
        assert order.status_code == 200, order.text
        assert client.get(f"/api/menu-items/{coke['id']}").json()["price"] == 3.5


def test_legacy_storage_can_be_selected_without_consuming_a_dated_batch():
    with setup_client() as client:
        coke = create_menu_item(client, "Legacy Coke")
        created = client.post("/api/inventory/restocks", json={
            "restock_date": "2026-07-30",
            "supplier_summary": "Pak'nSave",
            "lines": [{
                "menu_item_id": coke["id"], "receipt_description": "Coke 24 pack",
                "pack_count": 1, "units_per_pack": 24, "total_cost": 48.0,
                "future_sale_price": 3.5,
            }],
        })
        assert created.status_code == 200, created.text
        run(db.menu_items.update_one({"id": coke["id"]}, {"$inc": {"storage_stock": 5}}))
        dated_line = client.get("/api/inventory/storage").json()[0]

        moved = client.post("/api/inventory/move-to-sale", json={
            "menu_item_id": coke["id"], "quantity": 3,
            "use_legacy_stock": True, "price_action": "keep_current_price",
        })
        assert moved.status_code == 200, moved.text
        assert "remains $2.50" in moved.json()["message"]
        assert run(db.restock_lines.find_one({"id": dated_line["id"]}))["storage_quantity"] == 24
        item = client.get(f"/api/menu-items/{coke['id']}").json()
        assert item["storage_stock"] == 26
        assert item["current_stock"] == 13

        too_many = client.post("/api/inventory/move-to-sale", json={
            "menu_item_id": coke["id"], "quantity": 3,
            "use_legacy_stock": True, "price_action": "keep_current_price",
        })
        assert too_many.status_code == 400
        assert "Only 2" in too_many.json()["detail"]


def test_committee_can_move_a_batch_and_keep_the_current_sale_price():
    with setup_client() as client:
        coke = create_menu_item(client, "Keep-price Coke")
        created = client.post("/api/inventory/restocks", json={
            "restock_date": "2026-07-30",
            "supplier_summary": "Costco",
            "lines": [{
                "menu_item_id": coke["id"], "receipt_description": "Coke 24 pack",
                "pack_count": 1, "units_per_pack": 24, "total_cost": 48.0,
                "future_sale_price": 3.5,
            }],
        })
        assert created.status_code == 200, created.text
        line = client.get("/api/inventory/storage").json()[0]
        run(db.menu_items.update_one({"id": coke["id"]}, {"$set": {
            "pending_sale_price": 4.0,
            "pending_sale_price_context": {"restock_date": "2026-07-01"},
        }}))

        moved = client.post("/api/inventory/move-to-sale", json={
            "menu_item_id": coke["id"], "restock_line_id": line["id"], "quantity": 5,
            "price_action": "keep_current_price",
        })
        assert moved.status_code == 200, moved.text
        item = run(db.menu_items.find_one({"id": coke["id"]}))
        assert item["price"] == 2.5
        assert item["pending_sale_price"] is None
        assert item["pending_sale_price_context"] is None
        assert run(db.restock_lines.find_one({"id": line["id"]}))["storage_quantity"] == 19


def test_each_later_differently_priced_restock_requires_an_explicit_next_price_choice():
    with setup_client() as client:
        coke = create_menu_item(client, "Coke")
        for restock_date, price in (("2026-07-22", 1.5), ("2026-07-24", 2.0), ("2026-07-26", 3.0)):
            created = client.post("/api/inventory/restocks", json={
                "restock_date": restock_date,
                "supplier_summary": "Pak'nSave",
                "lines": [{
                    "menu_item_id": coke["id"], "receipt_description": f"Coke batch {restock_date}",
                    "pack_count": 1, "units_per_pack": 24, "total_cost": price * 24,
                    "future_sale_price": price,
                }],
            })
            assert created.status_code == 200, created.text

        stored = client.get("/api/inventory/storage").json()
        first, second, third = stored
        first_move = client.post("/api/inventory/move-to-sale", json={
            "menu_item_id": coke["id"], "restock_line_id": first["id"], "quantity": 10,
        })
        assert first_move.status_code == 200, first_move.text

        conflict = client.post("/api/inventory/move-to-sale", json={
            "menu_item_id": coke["id"], "restock_line_id": second["id"], "quantity": 10,
        })
        assert conflict.status_code == 409, conflict.text
        detail = conflict.json()["detail"]
        assert detail["code"] == "mixed_price_decision_required"
        assert detail["queued"]["restock_date"] == "2026-07-22"
        assert detail["queued"]["received_quantity"] == 24
        assert detail["incoming"]["restock_date"] == "2026-07-24"
        assert detail["incoming"]["received_quantity"] == 24

        chosen = client.post("/api/inventory/move-to-sale", json={
            "menu_item_id": coke["id"], "restock_line_id": second["id"], "quantity": 10,
            "price_conflict_choice": "use_incoming",
        })
        assert chosen.status_code == 200, chosen.text
        item = run(db.menu_items.find_one({"id": coke["id"]}))
        assert item["pending_sale_price"] == 2.0
        assert item["pending_sale_price_context"]["restock_date"] == "2026-07-24"

        later_conflict = client.post("/api/inventory/move-to-sale", json={
            "menu_item_id": coke["id"], "restock_line_id": third["id"], "quantity": 10,
        })
        assert later_conflict.status_code == 409, later_conflict.text
        assert later_conflict.json()["detail"]["queued"]["restock_date"] == "2026-07-24"
        assert later_conflict.json()["detail"]["incoming"]["restock_date"] == "2026-07-26"
        kept = client.post("/api/inventory/move-to-sale", json={
            "menu_item_id": coke["id"], "restock_line_id": third["id"], "quantity": 10,
            "price_conflict_choice": "keep_queued",
        })
        assert kept.status_code == 200, kept.text
        assert run(db.menu_items.find_one({"id": coke["id"]}))["pending_sale_price"] == 2.0


def create_alcoholic_item(client, name="Test beer", price=6.0, stock=10):
    response = client.post(
        "/api/menu-items",
        json={
            "name": name,
            "category": "Drinks (Alcoholic)",
            "price_group": f"${price:.2f}",
            "price": price,
            "current_stock": stock,
            "reorder_level": 1,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def start_beer_shout(client, shouter, maximum_amount=30.0, hours=1):
    response = client.post(
        "/api/beer-shouts",
        json={
            "shouter_employee_id": shouter["id"],
            "maximum_amount": maximum_amount,
            "expires_at": (datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat(),
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def shout_checkout(client, shout, recipient, item, checkout_id, quantity=1):
    return client.post(
        f"/api/beer-shouts/{shout['id']}/checkout",
        json={
            "checkout_id": checkout_id,
            "employee_id": recipient["id"],
            "items": [{"menu_item_id": item["id"], "quantity": quantity}],
        },
    )


def test_beer_shout_can_start_and_appears_in_active_list():
    with setup_client() as client:
        shouter = create_employee(client, first_name="Sam", last_name="Shouter")
        create_alcoholic_item(client, price=6.0)

        shout = start_beer_shout(client, shouter, maximum_amount=37.25, hours=2)

        assert shout["shouter_employee_id"] == shouter["id"]
        assert shout["shouter_name"] == "Shouter, Sam"
        assert shout["maximum_amount"] == 37.25
        assert shout["amount_used"] == 0
        assert shout["remaining_amount"] == 37.25
        assert shout["status"] == "active"
        active = client.get("/api/beer-shouts/active")
        assert active.status_code == 200, active.text
        assert [row["id"] for row in active.json()] == [shout["id"]]


def test_beer_shout_can_end_early_and_repeated_close_is_idempotent():
    with setup_client() as client:
        shouter = create_employee(client, balance=4.5, first_name="Sam", last_name="Shouter")
        shout = start_beer_shout(client, shouter)

        first_close = client.post(f"/api/beer-shouts/{shout['id']}/end")
        second_close = client.post(f"/api/beer-shouts/{shout['id']}/end")

        assert first_close.status_code == 200, first_close.text
        assert second_close.status_code == 200, second_close.text
        assert first_close.json()["status"] == "ended"
        assert first_close.json()["end_reason"] == "ended_by_shouter"
        assert first_close.json()["settlement_amount"] == 0
        assert second_close.json()["settlement_finalized_at"] == first_close.json()["settlement_finalized_at"]
        assert run(db.employees.find_one({"id": shouter["id"]}))["balance"] == 4.5


def test_active_list_expires_shout_and_finalizes_one_settlement_charge():
    with setup_client() as client:
        shouter = create_employee(client, balance=2.0, first_name="Sam", last_name="Shouter")
        recipient = create_employee(client, balance=7.0, first_name="Riley", last_name="Recipient")
        beer = create_alcoholic_item(client, price=6.0)
        shout = start_beer_shout(client, shouter, maximum_amount=20.0)
        checkout = shout_checkout(client, shout, recipient, beer, "expiry-checkout")
        assert checkout.status_code == 200, checkout.text
        run(
            db.beer_shouts.update_one(
                {"id": shout["id"]},
                {"$set": {"expires_at": (datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat()}},
            )
        )

        assert client.get("/api/beer-shouts/active").json() == []
        expired = run(db.beer_shouts.find_one({"id": shout["id"]}))
        assert expired["status"] == "ended"
        assert expired["end_reason"] == "expired"
        assert expired["settlement_amount"] == 6.0
        assert run(db.employees.find_one({"id": shouter["id"]}))["balance"] == 8.0

        # Rechecking expiry cannot finalize or charge the settlement again.
        assert client.get("/api/beer-shouts/active").json() == []
        assert run(db.employees.find_one({"id": shouter["id"]}))["balance"] == 8.0


def test_normal_alcohol_order_does_not_automatically_use_an_active_shout():
    with setup_client() as client:
        shouter = create_employee(client, first_name="Sam", last_name="Shouter")
        recipient = create_employee(client, balance=1.0, first_name="Riley", last_name="Recipient")
        beer = create_alcoholic_item(client, price=6.0)
        shout = start_beer_shout(client, shouter)

        order = client.post(
            "/api/orders",
            json={"employee_id": recipient["id"], "items": [{"menu_item_id": beer["id"], "quantity": 1}]},
        )

        assert order.status_code == 200, order.text
        assert order.json()["total_amount"] == 6.0
        assert run(db.employees.find_one({"id": recipient["id"]}))["balance"] == 7.0
        assert run(db.beer_shouts.find_one({"id": shout["id"]}))["amount_used"] == 0
        assert run(db.beer_shout_uses.count_documents({"beer_shout_id": shout["id"]})) == 0


def test_selected_shout_charges_non_alcoholic_items_in_the_same_checkout():
    with setup_client() as client:
        shouter = create_employee(client, first_name="Sam", last_name="Shouter")
        recipient = create_employee(client, balance=1.0, first_name="Riley", last_name="Recipient")
        beer = create_alcoholic_item(client, name="Test beer", price=3.5, stock=10)
        non_alcoholic = create_menu_item(client, "Soft drink")
        shout = start_beer_shout(client, shouter, maximum_amount=10.0)

        response = client.post(
            f"/api/beer-shouts/{shout['id']}/checkout",
            json={
                "checkout_id": "mixed-checkout",
                "employee_id": recipient["id"],
                "items": [
                    {"menu_item_id": beer["id"], "quantity": 1},
                    {"menu_item_id": non_alcoholic["id"], "quantity": 2},
                ],
            },
        )

        assert response.status_code == 200, response.text
        assert response.json()["id"] == "mixed-checkout"
        assert response.json()["total_amount"] == 0
        assert run(db.beer_shout_uses.count_documents({"order_id": "mixed-checkout"})) == 1
        paid_order = run(db.orders.find_one({"id": "mixed-checkout:paid"}))
        assert paid_order["total_amount"] == 5.0
        assert paid_order["items"] == [{
            "menu_item_id": non_alcoholic["id"],
            "menu_item_name": "Soft drink",
            "quantity": 2,
            "price_at_time": 2.5,
        }]
        assert run(db.employees.find_one({"id": recipient["id"]}))["balance"] == 6.0
        assert run(db.beer_shouts.find_one({"id": shout["id"]}))["amount_used"] == 3.5
        assert client.get(f"/api/menu-items/{beer['id']}").json()["current_stock"] == 9
        assert client.get(f"/api/menu-items/{non_alcoholic['id']}").json()["current_stock"] == 8


def test_selected_shout_rejects_insufficient_remaining_funds_without_partial_writes():
    with setup_client() as client:
        shouter = create_employee(client, first_name="Sam", last_name="Shouter")
        recipient = create_employee(client, first_name="Riley", last_name="Recipient")
        beer = create_alcoholic_item(client, price=6.0)
        shout = start_beer_shout(client, shouter, maximum_amount=5.0)

        response = shout_checkout(client, shout, recipient, beer, "insufficient-checkout")

        assert response.status_code == 409
        assert "remaining" in response.json()["detail"].lower()
        assert run(db.orders.count_documents({})) == 0
        assert run(db.beer_shout_uses.count_documents({})) == 0
        assert run(db.beer_shouts.find_one({"id": shout["id"]}))["amount_used"] == 0
        assert client.get(f"/api/menu-items/{beer['id']}").json()["current_stock"] == 10


def test_active_list_ends_shout_when_remaining_balance_cannot_buy_any_available_beer():
    with setup_client() as client:
        shouter = create_employee(client, balance=2.0, first_name="Sam", last_name="Shouter")
        recipient = create_employee(client, first_name="Riley", last_name="Recipient")
        beer = create_alcoholic_item(client, price=3.5)
        shout = start_beer_shout(client, shouter, maximum_amount=6.0)

        checkout = shout_checkout(client, shout, recipient, beer, "last-affordable-beer")
        assert checkout.status_code == 200, checkout.text

        assert client.get("/api/beer-shouts/active").json() == []
        ended = run(db.beer_shouts.find_one({"id": shout["id"]}))
        assert ended["status"] == "ended"
        assert ended["end_reason"] == "insufficient_remaining_funds"
        assert ended["settlement_amount"] == 3.5
        assert run(db.employees.find_one({"id": shouter["id"]}))["balance"] == 5.5


def test_duplicate_shout_checkout_creates_one_zero_charge_order_and_one_stock_decrement():
    with setup_client() as client:
        shouter = create_employee(client, balance=3.0, first_name="Sam", last_name="Shouter")
        recipient = create_employee(client, balance=11.0, first_name="Riley", last_name="Recipient")
        beer = create_alcoholic_item(client, price=6.0, stock=10)
        shout = start_beer_shout(client, shouter, maximum_amount=20.0)

        first = shout_checkout(client, shout, recipient, beer, "repeatable-checkout", quantity=2)
        duplicate = shout_checkout(client, shout, recipient, beer, "repeatable-checkout", quantity=2)

        assert first.status_code == 200, first.text
        assert duplicate.status_code == 200, duplicate.text
        assert first.json() == duplicate.json()
        assert first.json()["id"] == "repeatable-checkout"
        assert first.json()["total_amount"] == 0
        assert first.json()["items"][0]["price_at_time"] == 6.0
        assert run(db.orders.count_documents({"id": "repeatable-checkout"})) == 1
        assert run(db.beer_shout_uses.count_documents({"order_id": "repeatable-checkout"})) == 1
        shout_use = run(db.beer_shout_uses.find_one({"order_id": "repeatable-checkout"}))
        assert shout_use["quantity"] == 2
        assert shout_use["total_amount"] == 12.0
        assert client.get(f"/api/menu-items/{beer['id']}").json()["current_stock"] == 8
        sale_history = [
            row
            for row in client.get(f"/api/inventory/history?menu_item_id={beer['id']}").json()
            if row["action"] == "sale"
        ]
        assert len(sale_history) == 1
        assert sale_history[0]["quantity_change"] == -2
        assert run(db.employees.find_one({"id": recipient["id"]}))["balance"] == 11.0
        assert run(db.employees.find_one({"id": shouter["id"]}))["balance"] == 3.0
        assert run(db.beer_shouts.find_one({"id": shout["id"]}))["amount_used"] == 12.0

        closed = client.post(f"/api/beer-shouts/{shout['id']}/end")
        repeated_close = client.post(f"/api/beer-shouts/{shout['id']}/end")
        assert closed.status_code == 200, closed.text
        assert repeated_close.status_code == 200, repeated_close.text
        assert closed.json()["settlement_amount"] == 12.0
        assert run(db.employees.find_one({"id": shouter["id"]}))["balance"] == 15.0


def test_shout_backed_order_cannot_be_deleted_without_mutating_stock_or_ledger():
    with setup_client() as client:
        shouter = create_employee(client, balance=3.0, first_name="Sam", last_name="Shouter")
        recipient = create_employee(client, balance=11.0, first_name="Riley", last_name="Recipient")
        beer = create_alcoholic_item(client, price=6.0, stock=10)
        shout = start_beer_shout(client, shouter, maximum_amount=20.0)
        checkout = shout_checkout(client, shout, recipient, beer, "protected-delete", quantity=2)
        assert checkout.status_code == 200, checkout.text

        response = client.delete("/api/orders/protected-delete")

        assert response.status_code == 409
        assert "beer shout" in response.json()["detail"].lower()
        assert client.get(f"/api/menu-items/{beer['id']}").json()["current_stock"] == 8
        assert run(db.orders.count_documents({"id": "protected-delete"})) == 1
        assert run(db.beer_shout_uses.count_documents({"order_id": "protected-delete"})) == 1
        assert run(db.employees.find_one({"id": recipient["id"]}))["balance"] == 11.0
        assert run(db.employees.find_one({"id": shouter["id"]}))["balance"] == 3.0
        assert run(db.beer_shouts.find_one({"id": shout["id"]}))["amount_used"] == 12.0


def test_shout_backed_order_cannot_be_edited_without_mutating_stock_or_ledger():
    with setup_client() as client:
        shouter = create_employee(client, balance=3.0, first_name="Sam", last_name="Shouter")
        recipient = create_employee(client, balance=11.0, first_name="Riley", last_name="Recipient")
        beer = create_alcoholic_item(client, price=6.0, stock=10)
        shout = start_beer_shout(client, shouter, maximum_amount=20.0)
        checkout = shout_checkout(client, shout, recipient, beer, "protected-edit", quantity=2)
        assert checkout.status_code == 200, checkout.text

        response = client.put(
            "/api/orders/protected-edit",
            json={"items": [{"menu_item_id": beer["id"], "quantity": 1}]},
        )

        assert response.status_code == 409
        assert "beer shout" in response.json()["detail"].lower()
        assert client.get(f"/api/menu-items/{beer['id']}").json()["current_stock"] == 8
        assert run(db.orders.count_documents({"id": "protected-edit"})) == 1
        assert run(db.beer_shout_uses.count_documents({"order_id": "protected-edit"})) == 1
        assert run(db.employees.find_one({"id": recipient["id"]}))["balance"] == 11.0
        assert run(db.employees.find_one({"id": shouter["id"]}))["balance"] == 3.0
        assert run(db.beer_shouts.find_one({"id": shout["id"]}))["amount_used"] == 12.0


def test_permanent_employee_delete_preserves_active_and_unsettled_beer_shout_records():
    with setup_client() as client:
        shouter = create_employee(client, first_name="Sam", last_name="Shouter")
        recipient = create_employee(client, first_name="Riley", last_name="Recipient")
        beer = create_alcoholic_item(client, price=6.0)
        shout = start_beer_shout(client, shouter, maximum_amount=20.0)
        checkout = shout_checkout(client, shout, recipient, beer, "preserve-shouter")
        assert checkout.status_code == 200, checkout.text
        assert client.delete(f"/api/employees/{shouter['id']}").status_code == 200

        active_attempt = client.delete(f"/api/employees/{shouter['id']}/permanent")

        assert active_attempt.status_code == 409
        assert "beer shout" in active_attempt.json()["detail"].lower()
        assert run(db.employees.find_one({"id": shouter["id"]})) is not None
        assert run(db.beer_shout_uses.count_documents({"beer_shout_id": shout["id"]})) == 1
        assert run(db.beer_shouts.find_one({"id": shout["id"]}))["status"] == "active"

        run(
            db.beer_shouts.update_one(
                {"id": shout["id"]},
                {
                    "$set": {
                        "status": "ended",
                        "settlement_amount": None,
                        "settlement_finalized_at": None,
                    }
                },
            )
        )
        unsettled_attempt = client.delete(f"/api/employees/{shouter['id']}/permanent")
        assert unsettled_attempt.status_code == 409
        assert "beer shout" in unsettled_attempt.json()["detail"].lower()
        assert run(db.employees.find_one({"id": shouter["id"]})) is not None


def test_beer_shout_finalization_rolls_back_when_shouter_is_missing():
    with setup_client() as client:
        shouter = create_employee(client, first_name="Sam", last_name="Shouter")
        shout = start_beer_shout(client, shouter)
        run(db.employees.delete_one({"id": shouter["id"]}))

        response = client.post(f"/api/beer-shouts/{shout['id']}/end")

        assert response.status_code == 409
        assert "shouter" in response.json()["detail"].lower()
        preserved = run(db.beer_shouts.find_one({"id": shout["id"]}))
        assert preserved["status"] == "active"
        assert preserved["settlement_amount"] is None
        assert preserved["settlement_finalized_at"] is None


def test_duplicate_shout_checkout_rejects_changed_item_selection_without_mutation():
    with setup_client() as client:
        shouter = create_employee(client, first_name="Sam", last_name="Shouter")
        recipient = create_employee(client, first_name="Riley", last_name="Recipient")
        first_beer = create_alcoholic_item(client, name="First beer", price=6.0, stock=10)
        second_beer = create_alcoholic_item(client, name="Second beer", price=5.0, stock=10)
        shout = start_beer_shout(client, shouter, maximum_amount=30.0)
        first = shout_checkout(client, shout, recipient, first_beer, "canonical-checkout", quantity=1)
        assert first.status_code == 200, first.text

        changed = client.post(
            f"/api/beer-shouts/{shout['id']}/checkout",
            json={
                "checkout_id": "canonical-checkout",
                "employee_id": recipient["id"],
                "items": [{"menu_item_id": second_beer["id"], "quantity": 1}],
            },
        )

        assert changed.status_code == 409
        assert "selection" in changed.json()["detail"].lower()
        assert run(db.orders.count_documents({"id": "canonical-checkout"})) == 1
        assert run(db.beer_shout_uses.count_documents({"order_id": "canonical-checkout"})) == 1
        assert client.get(f"/api/menu-items/{first_beer['id']}").json()["current_stock"] == 9
        assert client.get(f"/api/menu-items/{second_beer['id']}").json()["current_stock"] == 10
        assert run(db.beer_shouts.find_one({"id": shout["id"]}))["amount_used"] == 6.0


def test_existing_database_gains_beer_shout_persistence_without_changing_orders(
    tmp_path, monkeypatch
):
    legacy_engine = create_sqlalchemy_engine(
        f"sqlite:///{tmp_path / 'legacy-joeroom.db'}",
        connect_args={"check_same_thread": False},
    )
    with legacy_engine.begin() as connection:
        connection.execute(
            text(
                "CREATE TABLE orders ("
                "id VARCHAR PRIMARY KEY, employee_id VARCHAR NOT NULL, "
                "employee_name VARCHAR NOT NULL, order_date VARCHAR NOT NULL, "
                "items JSON NOT NULL, total_amount FLOAT NOT NULL, "
                "exported BOOLEAN NOT NULL, export_date VARCHAR)"
            )
        )
        connection.execute(
            text(
                "INSERT INTO orders "
                "(id, employee_id, employee_name, order_date, items, total_amount, exported) "
                "VALUES (:id, :employee_id, :employee_name, :order_date, :items, :total_amount, 0)"
            ),
            {
                "id": "legacy-order",
                "employee_id": "employee-1",
                "employee_name": "Employee, Existing",
                "order_date": "2026-07-22T12:00:00+00:00",
                "items": '[{"menu_item_id":"item-1","quantity":2}]',
                "total_amount": 5.0,
            },
        )
        connection.execute(
            text(
                "CREATE TABLE beer_shouts ("
                "id VARCHAR PRIMARY KEY, shouter_employee_id VARCHAR NOT NULL, "
                "shouter_name VARCHAR NOT NULL, maximum_amount FLOAT NOT NULL, "
                "amount_used FLOAT NOT NULL, started_at VARCHAR NOT NULL, "
                "expires_at VARCHAR NOT NULL, status VARCHAR NOT NULL, "
                "ended_at VARCHAR, end_reason VARCHAR)"
            )
        )
        connection.execute(
            text(
                "INSERT INTO beer_shouts "
                "(id, shouter_employee_id, shouter_name, maximum_amount, amount_used, "
                "started_at, expires_at, status, ended_at, end_reason) "
                "VALUES ('legacy-shout', 'employee-1', 'Employee, Existing', 25, 0, "
                "'2026-07-22T10:00:00+00:00', '2026-07-22T11:00:00+00:00', "
                "'ended', '2026-07-22T11:00:00+00:00', 'expired')"
            )
        )

    monkeypatch.setattr(database, "engine", legacy_engine)
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "legacy-joeroom.db")
    try:
        create_db_and_tables()

        migration_backups = list((tmp_path / "backups").glob("JoeRoom-before-migration-*.db"))
        assert len(migration_backups) == 1
        backup_tables = set(inspect(create_sqlalchemy_engine(
            f"sqlite:///{migration_backups[0]}",
            connect_args={"check_same_thread": False},
        )).get_table_names())
        assert {"orders", "beer_shouts"} <= backup_tables

        table_names = set(inspect(legacy_engine).get_table_names())
        assert {"beer_shouts", "beer_shout_uses"} <= table_names
        assert {
            "id",
            "shouter_employee_id",
            "shouter_name",
            "maximum_amount",
            "amount_used",
            "started_at",
            "expires_at",
            "status",
            "ended_at",
            "end_reason",
            "settlement_amount",
            "settlement_finalized_at",
        } <= {column["name"] for column in inspect(legacy_engine).get_columns("beer_shouts")}
        assert {
            "id",
            "beer_shout_id",
            "order_id",
            "shouter_employee_id",
            "shouter_name",
            "recipient_employee_id",
            "recipient_name",
            "menu_item_id",
            "menu_item_name",
            "quantity",
            "unit_price",
            "total_amount",
            "used_at",
        } <= {column["name"] for column in inspect(legacy_engine).get_columns("beer_shout_uses")}

        with legacy_engine.connect() as connection:
            preserved_order = connection.execute(
                text(
                    "SELECT id, employee_id, employee_name, order_date, items, "
                    "total_amount, exported, export_date FROM orders WHERE id = 'legacy-order'"
                )
            ).mappings().one()
            legacy_settlement = connection.execute(
                text(
                    "SELECT settlement_amount, settlement_finalized_at "
                    "FROM beer_shouts WHERE id = 'legacy-shout'"
                )
            ).mappings().one()
        assert dict(preserved_order) == {
            "id": "legacy-order",
            "employee_id": "employee-1",
            "employee_name": "Employee, Existing",
            "order_date": "2026-07-22T12:00:00+00:00",
            "items": '[{"menu_item_id":"item-1","quantity":2}]',
            "total_amount": 5.0,
            "exported": 0,
            "export_date": None,
        }
        assert dict(legacy_settlement) == {
            "settlement_amount": None,
            "settlement_finalized_at": None,
        }
    finally:
        legacy_engine.dispose()


def test_beer_shout_collections_preserve_final_settlement_and_use_snapshots(
    tmp_path, monkeypatch
):
    persistence_engine = create_sqlalchemy_engine(
        f"sqlite:///{tmp_path / 'beer-shout-persistence.db'}",
        connect_args={"check_same_thread": False},
    )
    monkeypatch.setattr(database, "engine", persistence_engine)
    try:
        create_db_and_tables()
        shout = {
            "id": "shout-1",
            "shouter_employee_id": "employee-shouter",
            "shouter_name": "Shouter, Sam",
            "maximum_amount": 40.0,
            "amount_used": 12.5,
            "started_at": "2026-07-23T01:00:00+00:00",
            "expires_at": "2026-07-23T03:00:00+00:00",
            "status": "ended",
            "ended_at": "2026-07-23T02:15:00+00:00",
            "end_reason": "ended_by_shouter",
            "settlement_amount": 12.5,
            "settlement_finalized_at": "2026-07-23T02:15:00+00:00",
        }
        shout_use = {
            "id": "shout-use-1",
            "beer_shout_id": "shout-1",
            "order_id": "order-1",
            "shouter_employee_id": "employee-shouter",
            "shouter_name": "Shouter, Sam",
            "recipient_employee_id": "employee-recipient",
            "recipient_name": "Recipient, Riley",
            "menu_item_id": "beer-1",
            "menu_item_name": "Test beer",
            "quantity": 2,
            "unit_price": 6.25,
            "total_amount": 12.5,
            "used_at": "2026-07-23T02:00:00+00:00",
        }

        run(db.beer_shouts.insert_one(shout))
        run(db.beer_shout_uses.insert_one(shout_use))

        assert run(db.beer_shouts.find_one({"id": "shout-1"})) == shout
        assert run(db.beer_shout_uses.find_one({"id": "shout-use-1"})) == shout_use
    finally:
        persistence_engine.dispose()


def test_storage_stock_must_be_moved_to_shelf_or_fridge_before_sale():
    with setup_client() as client:
        employee = create_employee(client)
        menu_item = client.post(
            "/api/menu-items",
            json={
                "name": "Room-temperature drink",
                "category": "Drinks (Non Alcoholic)",
                "price_group": "$2.50",
                "price": 2.5,
                "current_stock": 0,
                "storage_stock": 3,
                "reorder_level": 1,
            },
        )
        assert menu_item.status_code == 200, menu_item.text
        item_id = menu_item.json()["id"]

        unavailable_order = client.post(
            "/api/orders",
            json={"employee_id": employee["id"], "items": [{"menu_item_id": item_id, "quantity": 1}]},
        )
        assert unavailable_order.status_code == 400
        assert "Insufficient stock" in unavailable_order.json()["detail"]

        move = client.post("/api/inventory/move-to-sale", json={"menu_item_id": item_id, "quantity": 2})
        assert move.status_code == 200, move.text
        moved_item = client.get(f"/api/menu-items/{item_id}").json()
        assert moved_item["current_stock"] == 2
        assert moved_item["storage_stock"] == 1

        order = client.post(
            "/api/orders",
            json={"employee_id": employee["id"], "items": [{"menu_item_id": item_id, "quantity": 1}]},
        )
        assert order.status_code == 200, order.text
        after_order = client.get(f"/api/menu-items/{item_id}").json()
        assert after_order["current_stock"] == 1
        assert after_order["storage_stock"] == 1

        history = client.get(f"/api/inventory/history?menu_item_id={item_id}").json()
        assert any(record["stock_location"] == "storage" for record in history)
        assert any(record["stock_location"] == "ready" for record in history)


def test_normal_checkout_is_atomic_when_a_later_line_is_out_of_stock():
    with setup_client() as client:
        employee = create_employee(client, balance=-5.0)
        discounted = create_discountable_item(client, name="Atomic discount item", stock=2)
        unavailable = create_menu_item(client, name="Unavailable later item")
        run(
            db.menu_items.update_one(
                {"id": unavailable["id"]},
                {"$set": {"current_stock": 0}},
            )
        )
        run(
            db.menu_items.update_one(
                {"id": discounted["id"]},
                {
                    "$set": {
                        "pending_sale_price": 4.0,
                        "pending_sale_price_context": {"restock_date": "2026-08-01"},
                    }
                },
            )
        )

        response = client.post(
            "/api/orders",
            json={
                "employee_id": employee["id"],
                "items": [
                    {"menu_item_id": discounted["id"], "quantity": 1},
                    {"menu_item_id": unavailable["id"], "quantity": 1},
                ],
            },
        )

        assert response.status_code == 400
        assert "Insufficient stock" in response.json()["detail"]
        saved_discounted = run(db.menu_items.find_one({"id": discounted["id"]}))
        assert saved_discounted["current_stock"] == 2
        assert saved_discounted["discount_active"] is True
        assert saved_discounted["pending_sale_price"] == 4.0
        assert saved_discounted["pending_sale_price_context"] == {"restock_date": "2026-08-01"}
        assert run(db.menu_items.find_one({"id": unavailable["id"]}))["current_stock"] == 0
        assert run(db.orders.count_documents({})) == 0
        assert run(db.inventory_history.count_documents({"action": "sale"})) == 0
        assert run(db.employees.find_one({"id": employee["id"]}))["balance"] == -5.0


def test_normal_checkout_validates_repeated_item_total_before_writes():
    with setup_client() as client:
        employee = create_employee(client, balance=-2.5)
        item = create_menu_item(client, "Repeated checkout item")
        run(db.menu_items.update_one({"id": item["id"]}, {"$set": {"current_stock": 1}}))

        response = client.post(
            "/api/orders",
            json={
                "employee_id": employee["id"],
                "items": [
                    {"menu_item_id": item["id"], "quantity": 1},
                    {"menu_item_id": item["id"], "quantity": 1},
                ],
            },
        )

        assert response.status_code == 400
        assert "Insufficient stock" in response.json()["detail"]
        assert client.get(f"/api/menu-items/{item['id']}").json()["current_stock"] == 1
        assert run(db.orders.count_documents({})) == 0
        assert run(db.inventory_history.count_documents({"action": "sale"})) == 0
        assert run(db.employees.find_one({"id": employee["id"]}))["balance"] == -2.5


def test_normal_checkout_rejects_empty_items_without_writes():
    with setup_client() as client:
        employee = create_employee(client, balance=-2.5)
        item = create_menu_item(client, "Empty checkout item")

        response = client.post(
            "/api/orders",
            json={"employee_id": employee["id"], "items": []},
        )

        assert response.status_code == 422
        assert client.get(f"/api/menu-items/{item['id']}").json()["current_stock"] == 10
        assert run(db.orders.count_documents({})) == 0
        assert run(db.inventory_history.count_documents({"action": "sale"})) == 0
        assert run(db.employees.find_one({"id": employee["id"]}))["balance"] == -2.5


def test_merch_purchase_succeeds_for_repeated_lines_at_total_stock_and_keeps_price():
    with setup_client() as client:
        employee = create_employee(client, balance=-5.0)
        headers = create_merch_session_headers(client)
        item = create_merch_item(client, headers, name="Squad mug", price=12.5, stock=2)

        response = client.post(
            "/api/merch/purchases",
            headers=headers,
            json={
                "employee_id": employee["id"],
                "items": [
                    {"merch_item_id": item["id"], "quantity": 1},
                    {"merch_item_id": item["id"], "quantity": 1},
                ],
            },
        )

        assert response.status_code == 200, response.text
        purchase = response.json()
        assert purchase["total_amount"] == 25.0
        assert purchase["items"] == [
            {
                "merch_item_id": item["id"],
                "merch_item_name": "Squad mug",
                "quantity": 1,
                "price_at_time": 12.5,
                "line_total": 12.5,
            },
            {
                "merch_item_id": item["id"],
                "merch_item_name": "Squad mug",
                "quantity": 1,
                "price_at_time": 12.5,
                "line_total": 12.5,
            },
        ]
        assert run(db.merch_items.find_one({"id": item["id"]}))["current_stock"] == 0
        assert run(db.merch_purchases.count_documents({})) == 1
        assert run(db.employees.find_one({"id": employee["id"]}))["balance"] == 20.0


def test_merch_purchase_rejects_repeated_total_over_stock_without_writes():
    with setup_client() as client:
        employee = create_employee(client, balance=-2.5)
        headers = create_merch_session_headers(client)
        item = create_merch_item(client, headers, name="Single badge", price=5.0, stock=1)

        response = client.post(
            "/api/merch/purchases",
            headers=headers,
            json={
                "employee_id": employee["id"],
                "items": [
                    {"merch_item_id": item["id"], "quantity": 1},
                    {"merch_item_id": item["id"], "quantity": 1},
                ],
            },
        )

        assert response.status_code == 409
        assert "Not enough stock" in response.json()["detail"]
        assert run(db.merch_items.find_one({"id": item["id"]}))["current_stock"] == 1
        assert run(db.merch_purchases.count_documents({})) == 0
        assert run(db.employees.find_one({"id": employee["id"]}))["balance"] == -2.5


def test_merch_purchase_rolls_back_stock_when_purchase_persistence_fails(monkeypatch):
    with setup_client() as client:
        employee = create_employee(client, balance=-2.5)
        headers = create_merch_session_headers(client)
        item = create_merch_item(client, headers, name="Rollback badge", price=5.0, stock=2)

        def fail_purchase_persistence(*_args, **_kwargs):
            raise RuntimeError("synthetic purchase persistence failure")

        monkeypatch.setattr(server, "MerchPurchaseDB", fail_purchase_persistence)
        with pytest.raises(RuntimeError, match="synthetic purchase persistence failure"):
            client.post(
                "/api/merch/purchases",
                headers=headers,
                json={
                    "employee_id": employee["id"],
                    "items": [{"merch_item_id": item["id"], "quantity": 1}],
                },
            )

        assert run(db.merch_items.find_one({"id": item["id"]}))["current_stock"] == 2
        assert run(db.merch_purchases.count_documents({})) == 0
        assert run(db.employees.find_one({"id": employee["id"]}))["balance"] == -2.5


def test_merch_purchase_serializes_concurrent_stale_readers(monkeypatch):
    with setup_client() as client:
        employee = create_employee(client)
        headers = create_merch_session_headers(client)
        item = create_merch_item(client, headers, name="One-only pennant", price=7.5, stock=1)
        original_find_one = db.merch_items.find_one
        item_read_barrier = threading.Barrier(2)

        async def wait_for_both_stale_item_reads(query=None, _projection=None):
            if query and query.get("id") == item["id"]:
                item_read_barrier.wait(timeout=5)
            return await original_find_one(query, _projection)

        monkeypatch.setattr(db.merch_items, "find_one", wait_for_both_stale_item_reads)
        purchase_payload = {
            "employee_id": employee["id"],
            "items": [{"merch_item_id": item["id"], "quantity": 1}],
        }

        def submit_purchase(client):
            response = client.post("/api/merch/purchases", headers=headers, json=purchase_payload)
            return response.status_code, response.json()

        with TestClient(app) as first_client, TestClient(app) as second_client:
            with ThreadPoolExecutor(max_workers=2) as executor:
                futures = [
                    executor.submit(submit_purchase, first_client),
                    executor.submit(submit_purchase, second_client),
                ]
                results = [future.result(timeout=10) for future in futures]

        assert sorted(result[0] for result in results) == [200, 409]
        assert run(original_find_one({"id": item["id"]}))["current_stock"] == 0
        assert run(db.merch_purchases.count_documents({})) == 1
        assert run(db.employees.find_one({"id": employee["id"]}))["balance"] == 7.5


def test_low_stock_trigger_is_separate_from_restock_target():
    with setup_client() as client:
        item = client.post(
            "/api/menu-items",
            json={
                "name": "Trigger test item",
                "category": "Misc",
                "price_group": "$2.50",
                "price": 2.5,
                "current_stock": 4,
                "storage_stock": 0,
                "reorder_trigger_level": 3,
                "reorder_level": 10,
            },
        )
        assert item.status_code == 200, item.text
        item = item.json()
        assert item["reorder_trigger_level"] == 3
        assert item["reorder_level"] == 10
        assert not any(row["id"] == item["id"] for row in client.get("/api/inventory/low-stock").json())

        adjustment = client.post(
            "/api/inventory/adjust",
            json={"menu_item_id": item["id"], "quantity_change": -1, "stock_location": "ready"},
        )
        assert adjustment.status_code == 200, adjustment.text

        low_stock = client.get("/api/inventory/low-stock").json()
        assert any(row["id"] == item["id"] for row in low_stock)
        shopping_row = next(row for row in client.get("/api/inventory/shopping-list").json() if row["name"] == item["name"])
        assert shopping_row["reorder_trigger_level"] == 3
        assert shopping_row["suggested_quantity"] == 7

        invalid = client.put(f"/api/menu-items/{item['id']}", json={"reorder_trigger_level": 11})
        assert invalid.status_code == 422


def test_unused_archived_cards_and_menu_items_can_be_removed_permanently():
    with setup_client() as client:
        employee = create_employee(client)
        archive_employee = client.delete(f"/api/employees/{employee['id']}")
        assert archive_employee.status_code == 200, archive_employee.text
        remove_employee = client.delete(f"/api/employees/{employee['id']}/permanent")
        assert remove_employee.status_code == 200, remove_employee.text
        assert client.get(f"/api/employees/{employee['id']}").status_code == 404

        menu_item = create_menu_item(client)
        archive_menu_item = client.delete(f"/api/menu-items/{menu_item['id']}")
        assert archive_menu_item.status_code == 200, archive_menu_item.text
        remove_menu_item = client.delete(f"/api/menu-items/{menu_item['id']}/permanent")
        assert remove_menu_item.status_code == 200, remove_menu_item.text
        assert client.get(f"/api/menu-items/{menu_item['id']}").status_code == 404


def test_archived_records_with_history_cannot_be_removed_permanently():
    with setup_client() as client:
        employee = create_employee(client)
        menu_item = create_menu_item(client, "Sold test item")
        order = client.post(
            "/api/orders",
            json={"employee_id": employee["id"], "items": [{"menu_item_id": menu_item["id"], "quantity": 1}]},
        )
        assert order.status_code == 200, order.text

        assert client.delete(f"/api/employees/{employee['id']}").status_code == 200
        employee_remove = client.delete(f"/api/employees/{employee['id']}/permanent")
        assert employee_remove.status_code == 409
        assert "must stay archived" in employee_remove.json()["detail"]

        assert client.delete(f"/api/menu-items/{menu_item['id']}").status_code == 200
        menu_remove = client.delete(f"/api/menu-items/{menu_item['id']}/permanent")
        assert menu_remove.status_code == 409
        assert "order history" in menu_remove.json()["detail"]


def test_self_registered_temporary_card_is_active_and_email_is_non_blocking():
    with setup_client() as client:
        response = client.post(
            "/api/employees/self-register",
            json={"first_name": "Ava", "last_name": "Visitor", "temporary": True},
        )

        assert response.status_code == 200, response.text
        body = response.json()
        assert body["employee"]["display_name"] == "Visitor, Ava"
        assert body["employee"]["temporary"] is True
        assert body["employee"]["temporary_expires_at"]
        assert body["employee"]["self_registered"] is True
        assert body["notification"]["sent"] is False

        active_cards = client.get("/api/employees?active_only=true").json()
        assert any(card["id"] == body["employee"]["id"] for card in active_cards)


def test_temporary_card_is_archived_after_expiry():
    with setup_client() as client:
        body = client.post(
            "/api/employees/self-register",
            json={"first_name": "Ava", "last_name": "Visitor", "temporary": True},
        ).json()
        employee_id = body["employee"]["id"]
        expired = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
        run(db.employees.update_one({"id": employee_id}, {"$set": {"temporary_expires_at": expired}}))

        active_cards = client.get("/api/employees?active_only=true").json()
        assert not any(card["id"] == employee_id for card in active_cards)
        assert client.get(f"/api/employees/{employee_id}").json()["active"] is False


def test_blacklist_timer_starts_at_blacklist_threshold_and_is_refreshed_on_list():
    with setup_client() as client:
        client.put(
            "/api/settings",
            json={
                "warning_balance_threshold": 40,
                "warning_days_threshold": 14,
                "blacklist_balance_threshold": 100,
                "blacklist_days_threshold": 28,
            },
        )
        employee = create_employee(client, balance=105)
        employee_id = employee["id"]

        # An old warning must not cause immediate blacklisting after the
        # employee only just crossed the higher blacklist balance.
        run(
            db.employees.update_one(
                {"id": employee_id},
                {"$set": {
                    "balance_exceeded_since": (datetime.now(timezone.utc) - timedelta(days=40)).isoformat(),
                    "blacklist_exceeded_since": datetime.now(timezone.utc).isoformat(),
                    "blacklisted": False,
                }},
            )
        )
        fresh = client.get(f"/api/employees/{employee_id}").json()
        assert fresh["blacklisted"] is False

        # Once the blacklist-specific timer is aged, merely opening the card
        # directory enforces the suspension; a balance edit is not required.
        run(
            db.employees.update_one(
                {"id": employee_id},
                {"$set": {"blacklist_exceeded_since": (datetime.now(timezone.utc) - timedelta(days=29)).isoformat()}},
            )
        )
        cards = client.get("/api/employees?active_only=true").json()
        refreshed = next(card for card in cards if card["id"] == employee_id)
        assert refreshed["blacklisted"] is True


def test_immediate_blacklist_is_strict_and_keeps_delayed_timer_running():
    with setup_client() as client:
        settings = client.put(
            "/api/settings",
            json={
                "blacklist_balance_threshold": 100,
                "blacklist_days_threshold": 28,
                "immediate_blacklist_balance_threshold": 200,
            },
        )
        assert settings.status_code == 200, settings.text
        assert client.get("/api/settings").json()["immediate_blacklist_balance_threshold"] == 200

        employee = create_employee(client, balance=200)
        employee_id = employee["id"]
        assert client.get(f"/api/employees/{employee_id}").json()["blacklisted"] is False

        client.put(f"/api/employees/{employee_id}", json={"balance": 201})
        immediately_blacklisted = client.get(f"/api/employees/{employee_id}").json()
        assert immediately_blacklisted["blacklisted"] is True
        assert immediately_blacklisted["blacklist_exceeded_since"]

        client.put(f"/api/employees/{employee_id}", json={"balance": 150})
        before_delayed_rule = client.get(f"/api/employees/{employee_id}").json()
        assert before_delayed_rule["blacklisted"] is False
        assert before_delayed_rule["blacklist_exceeded_since"]

        run(
            db.employees.update_one(
                {"id": employee_id},
                {"$set": {"blacklist_exceeded_since": (datetime.now(timezone.utc) - timedelta(days=29)).isoformat()}},
            )
        )
        after_delayed_rule = client.get(f"/api/employees/{employee_id}").json()
        assert after_delayed_rule["blacklisted"] is True


def test_employee_update_can_apply_committee_blacklist():
    with setup_client() as client:
        employee = create_employee(client)
        result = client.put(f"/api/employees/{employee['id']}", json={"blacklisted": True})

        assert result.status_code == 200, result.text
        assert result.json()["committee_blacklisted"] is True
        assert result.json()["blacklisted"] is True


def test_mail_failure_message_is_safe_and_actionable():
    reason = _email_failure_reason(smtplib.SMTPAuthenticationError(535, b"Credentials rejected"))
    assert "App Password" in reason
    assert "Credentials rejected" not in reason


def test_gmail_client_file_can_be_saved_and_starts_https_authorization(tmp_path, monkeypatch):
    client_path = tmp_path / "gmail-oauth-client.json"
    token_path = tmp_path / "gmail-oauth-token.json"
    monkeypatch.setattr(server, "GMAIL_OAUTH_CLIENT_PATH", client_path)
    monkeypatch.setattr(server, "GMAIL_OAUTH_TOKEN_PATH", token_path)
    client_file = {
        "web": {
            "client_id": "joe-room-test.apps.googleusercontent.com",
            "client_secret": "test-secret",
            "redirect_uris": [server.GMAIL_OAUTH_REDIRECT_URI],
        }
    }

    with setup_client() as client:
        save_response = client.post(
            "/api/settings/gmail/client-configuration",
            files={"file": ("google-client.json", json.dumps(client_file), "application/json")},
        )
        assert save_response.status_code == 200, save_response.text
        assert client_path.exists()

        settings = client.get("/api/settings").json()
        assert settings["gmail_oauth_client_configured"] is True
        assert settings["gmail_api_ready"] is False

        start_response = client.post("/api/settings/gmail/start-authorization")
        assert start_response.status_code == 200, start_response.text
        assert start_response.json()["authorization_url"].startswith(
            "https://accounts.google.com/o/oauth2/v2/auth?"
        )
        assert "joe-room-test.apps.googleusercontent.com" in start_response.json()["authorization_url"]


def test_gmail_client_file_requires_the_exact_local_redirect_uri(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "GMAIL_OAUTH_CLIENT_PATH", tmp_path / "gmail-oauth-client.json")
    invalid_client_file = {
        "web": {
            "client_id": "joe-room-test.apps.googleusercontent.com",
            "client_secret": "test-secret",
            "redirect_uris": ["http://localhost:8000/not-joeroom"],
        }
    }

    with setup_client() as client:
        response = client.post(
            "/api/settings/gmail/client-configuration",
            files={"file": ("google-client.json", json.dumps(invalid_client_file), "application/json")},
        )
        assert response.status_code == 422
        assert server.GMAIL_OAUTH_REDIRECT_URI in response.json()["detail"]


def test_employee_feedback_is_sent_to_the_committee(monkeypatch):
    sent = {}

    async def fake_send_committee_email(subject, body):
        sent["subject"] = subject
        sent["body"] = body
        return {"sent": True, "delivery_method": "gmail_api"}

    monkeypatch.setattr(server, "_send_committee_email", fake_send_committee_email)
    with setup_client() as client:
        response = client.post(
            "/api/feedback",
            json={
                "category": "improvement",
                "message": "Please add more vegetarian options.",
                "contact_details": "A. Employee",
            },
        )

    assert response.status_code == 200, response.text
    assert "sent to the committee" in response.json()["message"]
    assert sent["subject"] == "JoeRoom feedback: Improvement idea"
    assert "vegetarian options" in sent["body"]
    assert "A. Employee" in sent["body"]


def test_frozen_billing_sheet_is_emailed_to_the_committee(monkeypatch):
    sent = {}

    async def fake_send_committee_email(subject, body, attachment=None):
        sent["subject"] = subject
        sent["body"] = body
        sent["attachment"] = attachment
        return {"sent": True, "delivery_method": "gmail_api"}

    monkeypatch.setattr(server, "_send_committee_email", fake_send_committee_email)
    with setup_client() as client:
        client.put(
            "/api/settings",
            json={"committee_notification_email": "committee@example.test"},
        )
        employee = client.post(
            "/api/employees",
            json={
                "first_name": "Taylor",
                "last_name": "Tester",
                "display_name": "Tester, Taylor",
                "service_number": "BILLING-TEST",
            },
        ).json()
        menu_item = client.post(
            "/api/menu-items",
            json={
                "name": "Billing test snack",
                "category": "Misc",
                "price_group": "$2.50",
                "price": 2.5,
                "current_stock": 5,
                "reorder_level": 1,
            },
        ).json()
        order = client.post(
            "/api/orders",
            json={
                "employee_id": employee["id"],
                "items": [{"menu_item_id": menu_item["id"], "quantity": 1}],
            },
        )
        assert order.status_code == 200, order.text

        response = client.post("/api/billing/cycles/freeze", json={"cycle_name": "Email test"})

        assert response.status_code == 200, response.text
        assert response.headers["x-committee-email-delivery"] == "sent"
        assert sent["subject"] == "JoeRoom tick-transfer export + Sales Analysis: Email test"
        assert "Billing test" not in sent["body"]
        assert response.headers["x-committee-sales-analysis"] == "attached"
        attachments = sent["attachment"]
        assert isinstance(attachments, list)
        assert len(attachments) == 2
        workbook_attachment, pdf_attachment = attachments
        workbook_filename, workbook_contents, workbook_media_type = workbook_attachment
        assert workbook_filename.endswith(".xlsx")
        assert workbook_contents.startswith(b"PK")
        assert workbook_media_type == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        pdf_filename, pdf_contents, pdf_media_type = pdf_attachment
        assert pdf_filename.endswith(".pdf")
        assert pdf_contents.startswith(b"%PDF-")
        assert pdf_media_type == "application/pdf"
        # The existing Sales Analysis PDF is aggregate-only; it must not expose
        # the employee record used to create this order.
        assert b"Taylor" not in pdf_contents
        assert b"Tester" not in pdf_contents

        cycle_id = response.headers["x-billing-cycle-id"]
        transfer_download = client.get(f"/api/billing/cycles/{cycle_id}/transfer")
        assert transfer_download.status_code == 200
        assert transfer_download.content == response.content == workbook_contents
        assert client.get("/api/orders").json()[0]["exported"] is True

        # Purchases made after the freeze remain open for the next cycle and do
        # not alter the immutable transfer snapshot/download.
        later_order = client.post(
            "/api/orders",
            json={"employee_id": employee["id"], "items": [{"menu_item_id": menu_item["id"], "quantity": 1}]},
        )
        assert later_order.status_code == 200, later_order.text
        orders = client.get("/api/orders").json()
        assert sum(order["exported"] is True for order in orders) == 1
        assert sum(order["exported"] is False for order in orders) == 1
        assert client.get(f"/api/billing/cycles/{cycle_id}/transfer").content == workbook_contents


def test_freeze_survives_sales_pdf_failure_without_rolling_back(monkeypatch):
    sent = {}

    def fail_sales_pdf(_report):
        raise RuntimeError("PDF renderer unavailable")

    async def fake_send_committee_email(subject, body, attachment=None):
        sent["subject"] = subject
        sent["body"] = body
        sent["attachment"] = attachment
        return {"sent": True, "delivery_method": "gmail_api"}

    monkeypatch.setattr(server, "_sales_report_pdf", fail_sales_pdf)
    monkeypatch.setattr(server, "_send_committee_email", fake_send_committee_email)
    with setup_client() as client:
        employee = create_employee(client)
        menu_item = create_menu_item(client, "PDF failure item")
        order = client.post(
            "/api/orders",
            json={"employee_id": employee["id"], "items": [{"menu_item_id": menu_item["id"], "quantity": 1}]},
        )
        assert order.status_code == 200, order.text

        response = client.post("/api/billing/cycles/freeze", json={"cycle_name": "PDF failure"})

        assert response.status_code == 200, response.text
        assert response.headers["x-committee-email-delivery"] == "sent"
        assert response.headers["x-committee-sales-analysis"] == "unavailable"
        assert "only the tick-transfer workbook is attached" in sent["body"]
        assert sent["attachment"][0].endswith(".xlsx")
        assert sent["attachment"][1].startswith(b"PK")
        cycle_id = response.headers["x-billing-cycle-id"]
        assert client.get(f"/api/billing/cycles/{cycle_id}/transfer").content == response.content
        assert client.get("/api/orders").json()[0]["exported"] is True
        assert client.get("/api/billing/cycles").json()[0]["status"] == "frozen"


def test_freeze_survives_committee_email_failure_without_rolling_back(monkeypatch):
    async def fail_email(*_args, **_kwargs):
        raise RuntimeError("mail service unavailable")

    monkeypatch.setattr(server, "_send_committee_email", fail_email)
    with setup_client() as client:
        employee = create_employee(client)
        menu_item = create_menu_item(client, "Email failure item")
        order = client.post(
            "/api/orders",
            json={"employee_id": employee["id"], "items": [{"menu_item_id": menu_item["id"], "quantity": 1}]},
        )
        assert order.status_code == 200, order.text

        response = client.post("/api/billing/cycles/freeze", json={"cycle_name": "Email failure"})

        assert response.status_code == 200, response.text
        assert response.headers["x-committee-email-delivery"] == "not-sent"
        assert response.headers["x-committee-sales-analysis"] == "unavailable"
        cycle_id = response.headers["x-billing-cycle-id"]
        assert client.get(f"/api/billing/cycles/{cycle_id}/transfer").content == response.content
        assert client.get("/api/orders").json()[0]["exported"] is True
        assert client.get("/api/billing/cycles").json()[0]["status"] == "frozen"


def test_discount_records_the_sale_price_and_ends_when_ready_stock_sells_out():
    with setup_client() as client:
        employee = create_employee(client)
        item = create_discountable_item(client, stock=1)

        assert item["price"] == 2.0
        assert item["regular_price"] == 3.0
        order = client.post("/api/orders", json={"employee_id": employee["id"], "items": [{"menu_item_id": item["id"], "quantity": 1}]})
        assert order.status_code == 200, order.text
        assert order.json()["total_amount"] == 2.0
        assert order.json()["items"][0]["price_at_time"] == 2.0
        assert order.json()["items"][0]["regular_price_at_time"] == 3.0
        assert order.json()["items"][0]["discounted"] is True

        saved_item = client.get(f"/api/menu-items/{item['id']}").json()
        assert saved_item["current_stock"] == 0
        assert saved_item["discount_active"] is False


def test_sales_analysis_includes_zero_sale_items_and_logs_can_filter_by_employee():
    with setup_client() as client:
        employee = create_employee(client, first_name="Log", last_name="Finder")
        sold = create_discountable_item(client, name="Sold item", stock=3)
        never_sold = create_menu_item(client, name="Never sold item")
        response = client.post("/api/orders", json={"employee_id": employee["id"], "items": [{"menu_item_id": sold["id"], "quantity": 1}]})
        assert response.status_code == 200, response.text

        analysis = client.get("/api/reports/sales/analysis")
        assert analysis.status_code == 200, analysis.text
        analysis_data = analysis.json()
        zero_ids = {row["item_id"] for row in analysis_data["zero_sale_items"]}
        assert never_sold["id"] in zero_ids
        assert all("employee_name" not in row for row in analysis_data["items"])
        assert analysis_data["overview"]["purchaser_count"] == 1
        assert analysis_data["discounts"]["units"] == 1
        assert analysis_data["discounts"]["savings"] == 1.0
        never_sold_row = next(row for row in analysis_data["items"] if row["item_id"] == never_sold["id"])
        assert never_sold_row["attention_status"] == "New item"

        logs = client.get("/api/reports/sales/logs", params={"employee_query": "Finder", "discounted": "true"})
        assert logs.status_code == 200, logs.text
        assert len(logs.json()) == 1
        assert logs.json()[0]["item_name"] == "Sold item"

        for index in range(17):
            create_menu_item(client, name=f"PDF catalogue item {index:02d}")

        pdf = client.get("/api/reports/sales/analysis.pdf")
        assert pdf.status_code == 200, pdf.text
        assert pdf.headers["content-type"].startswith("application/pdf")
        assert pdf.content.startswith(b"%PDF-")
        assert b"/Count 3" in pdf.content
        assert b"Sales command centre" in pdf.content
        assert b"Log Finder" not in pdf.content


def test_same_basket_reassignment_preserves_sale_metadata_charge_stock_and_history():
    with setup_client() as client:
        source = create_employee(client, balance=4.0, first_name="Source", last_name="Person")
        target = create_employee(client, balance=-3.0, first_name="Target", last_name="Person")
        item = create_discountable_item(client, stock=3)

        created = client.post(
            "/api/orders",
            json={"employee_id": source["id"], "items": [{"menu_item_id": item["id"], "quantity": 1}]},
        )
        assert created.status_code == 200, created.text
        original_order = created.json()
        original_history = client.get(f"/api/inventory/history?menu_item_id={item['id']}").json()
        original_stock = client.get(f"/api/menu-items/{item['id']}").json()["current_stock"]

        changed_menu = client.put(
            f"/api/menu-items/{item['id']}",
            json={"price": 4.5, "discount_active": False},
        )
        assert changed_menu.status_code == 200, changed_menu.text

        reassigned = client.put(
            f"/api/orders/{original_order['id']}",
            json={
                "employee_id": target["id"],
                "items": [{"menu_item_id": item["id"], "quantity": 1}],
            },
        )

        assert reassigned.status_code == 200, reassigned.text
        moved_order = reassigned.json()
        assert moved_order["employee_id"] == target["id"]
        assert moved_order["employee_name"] == target["display_name"]
        assert moved_order["items"] == original_order["items"]
        assert moved_order["total_amount"] == original_order["total_amount"] == 2.0
        assert moved_order["order_date"] == original_order["order_date"]
        assert client.get(f"/api/menu-items/{item['id']}").json()["current_stock"] == original_stock
        assert client.get(f"/api/inventory/history?menu_item_id={item['id']}").json() == original_history
        assert run(db.employees.find_one({"id": source["id"]}))["balance"] == 4.0
        assert run(db.employees.find_one({"id": target["id"]}))["balance"] == -1.0


def test_quantity_edit_keeps_retained_price_metadata_but_prices_new_items_currently():
    with setup_client() as client:
        employee = create_employee(client)
        retained = create_discountable_item(client, stock=4)
        new_item = create_menu_item(client, "New item in edited basket")
        created = client.post(
            "/api/orders",
            json={"employee_id": employee["id"], "items": [{"menu_item_id": retained["id"], "quantity": 1}]},
        )
        assert created.status_code == 200, created.text

        changed_menu = client.put(
            f"/api/menu-items/{retained['id']}",
            json={"price": 4.5, "discount_active": False},
        )
        assert changed_menu.status_code == 200, changed_menu.text

        edited = client.put(
            f"/api/orders/{created.json()['id']}",
            json={
                "items": [
                    {"menu_item_id": retained["id"], "quantity": 2},
                    {"menu_item_id": new_item["id"], "quantity": 1},
                ],
            },
        )

        assert edited.status_code == 200, edited.text
        edited_order = edited.json()
        retained_line = next(line for line in edited_order["items"] if line["menu_item_id"] == retained["id"])
        new_line = next(line for line in edited_order["items"] if line["menu_item_id"] == new_item["id"])
        assert retained_line["quantity"] == 2
        assert retained_line["price_at_time"] == 2.0
        assert retained_line["regular_price_at_time"] == 3.0
        assert retained_line["discounted"] is True
        assert new_line["price_at_time"] == 2.5
        assert edited_order["total_amount"] == 6.5


def test_same_basket_reassignment_rejects_empty_archived_and_merged_targets():
    with setup_client() as client:
        source = create_employee(client, first_name="Source", last_name="Card")
        archived = create_employee(client, first_name="Archived", last_name="Card")
        survivor = create_employee(client, first_name="Survivor", last_name="Card")
        merged = create_employee(client, first_name="Merged", last_name="Card")
        item = create_menu_item(client, "Reassignment guard item")
        created = client.post(
            "/api/orders",
            json={"employee_id": source["id"], "items": [{"menu_item_id": item["id"], "quantity": 1}]},
        )
        assert created.status_code == 200, created.text
        order_id = created.json()["id"]
        basket = [{"menu_item_id": item["id"], "quantity": 1}]

        empty = client.put(f"/api/orders/{order_id}", json={})
        assert empty.status_code == 400

        assert client.delete(f"/api/employees/{archived['id']}").status_code == 200
        archived_move = client.put(
            f"/api/orders/{order_id}",
            json={"employee_id": archived["id"], "items": basket},
        )
        assert archived_move.status_code == 403

        merged_result = client.post(
            "/api/employees/resolve-duplicate",
            json={"survivor_id": survivor["id"], "duplicate_id": merged["id"], "reason": "Test merge"},
        )
        assert merged_result.status_code == 200, merged_result.text
        merged_move = client.put(
            f"/api/orders/{order_id}",
            json={"employee_id": merged["id"], "items": basket},
        )
        assert merged_move.status_code == 409


def test_restock_correction_keeps_audit_record_and_can_remove_remaining_storage():
    with setup_client() as client:
        item = create_menu_item(client, "Correction test drink")
        created = client.post("/api/inventory/restocks", json={
            "restock_date": "2026-07-30", "supplier_summary": "Pak'nSave",
            "lines": [{"menu_item_id": item["id"], "receipt_description": "Test drink 12 pack", "pack_count": 1, "units_per_pack": 12, "total_cost": 24.0, "future_sale_price": 3.0}],
        })
        assert created.status_code == 200, created.text
        line = client.get("/api/inventory/storage").json()[0]

        corrected = client.post(f"/api/inventory/restock-lines/{line['id']}/corrections", json={
            "receipt_description": "Test drink 12 pack", "pack_count": 1, "units_per_pack": 12,
            "total_cost": 18.0, "future_sale_price": 3.0, "reason": "Receipt total was entered incorrectly",
        })
        assert corrected.status_code == 200, corrected.text
        corrected_line = client.get("/api/inventory/storage").json()[0]
        assert corrected_line["total_cost"] == 18.0
        assert corrected_line["unit_cost"] == 1.5

        removed = client.post(f"/api/inventory/restock-lines/{line['id']}/corrections", json={
            "receipt_description": "Test drink 12 pack", "pack_count": 1, "units_per_pack": 12,
            "total_cost": 18.0, "future_sale_price": 3.0, "reason": "This item was added by mistake", "remove_entire_line": True,
        })
        assert removed.status_code == 200, removed.text
        assert client.get("/api/inventory/storage").json() == []
        run = client.get(f"/api/inventory/restocks/{created.json()['id']}").json()
        assert len(run["lines"][0]["corrections"]) == 2


def test_easter_theme_setting_round_trips_through_settings_api():
    with setup_client() as client:
        updated = client.put("/api/settings", json={"theme_mode": "easter"})

        assert updated.status_code == 200, updated.text
        settings = client.get("/api/settings")
        assert settings.status_code == 200, settings.text
        assert settings.json()["theme_mode"] == "easter"
