"""
Backend tests for Joe Room Manager - Iteration 2 Amendments
Tests: settings thresholds, order edit/delete, sales reports with dates,
popular items, warning-status, committee blacklist, billing export balance reset,
auto-blacklist logic.
"""
import os
import pytest
import requests
from datetime import datetime, timezone, timedelta
from motor.motor_asyncio import AsyncIOMotorClient
import asyncio

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://workplace-cafe.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

# Direct DB access is needed to age the balance_exceeded_since field for auto-blacklist test
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")


@pytest.fixture(scope="session")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def menu_items(session):
    r = session.get(f"{API}/menu-items")
    assert r.status_code == 200
    return r.json()


@pytest.fixture(scope="session")
def item_by_name(menu_items):
    return {i["name"]: i for i in menu_items}


@pytest.fixture(scope="session")
def employees_by_name(session):
    r = session.get(f"{API}/employees")
    assert r.status_code == 200
    return {e["display_name"].split()[0]: e for e in r.json()}


# ---------- SETTINGS ----------
class TestSettings:
    def test_get_settings_has_new_fields(self, session):
        r = session.get(f"{API}/settings")
        assert r.status_code == 200
        d = r.json()
        assert "app_version" in d and d["app_version"]
        assert d["warning_balance_threshold"] == 40.0
        assert d["warning_days_threshold"] == 14
        assert d["blacklist_balance_threshold"] == 100.0
        assert d["blacklist_days_threshold"] == 28

    def test_put_settings_updates_thresholds(self, session):
        # Update to custom values
        payload = {
            "warning_balance_threshold": 35.0,
            "warning_days_threshold": 10,
            "blacklist_balance_threshold": 90.0,
            "blacklist_days_threshold": 25,
        }
        r = session.put(f"{API}/settings", json=payload)
        assert r.status_code == 200
        # Verify via GET
        g = session.get(f"{API}/settings").json()
        assert g["warning_balance_threshold"] == 35.0
        assert g["warning_days_threshold"] == 10
        assert g["blacklist_balance_threshold"] == 90.0
        assert g["blacklist_days_threshold"] == 25
        # Restore defaults
        session.put(f"{API}/settings", json={
            "warning_balance_threshold": 40.0,
            "warning_days_threshold": 14,
            "blacklist_balance_threshold": 100.0,
            "blacklist_days_threshold": 28,
        })


# ---------- ORDER EDIT/DELETE ----------
class TestOrderEditDelete:
    def _create_test_employees(self, session):
        """Create fresh employees to avoid polluting main test data."""
        emp_a = None
        emp_b = None
        # Try create new; if exists, get existing
        for sn, fn, ln in [("TEST_A", "TestA", "User"), ("TEST_B", "TestB", "User")]:
            r = session.post(f"{API}/employees", json={
                "service_number": sn, "first_name": fn, "last_name": ln,
                "display_name": f"{fn} {ln}", "balance": 0.0, "active": True
            })
            if r.status_code == 400:
                # Already exists - find by listing
                emps = session.get(f"{API}/employees").json()
                emp = next((e for e in emps if e["service_number"] == sn), None)
                # Reset balance to 0
                session.put(f"{API}/employees/{emp['id']}", json={"balance": 0.0, "blacklisted": False})
            else:
                assert r.status_code == 200, r.text
                emp = r.json()
            if sn == "TEST_A":
                emp_a = emp
            else:
                emp_b = emp
        return emp_a, emp_b

    def test_delete_non_exported_order_restores_stock_and_balance(self, session, item_by_name):
        emp_a, _ = self._create_test_employees(session)
        mars = item_by_name["Mars Bar"]
        stock_before = session.get(f"{API}/menu-items/{mars['id']}").json()["current_stock"]

        # Place order
        r = session.post(f"{API}/orders", json={
            "employee_id": emp_a["id"],
            "items": [{"menu_item_id": mars["id"], "quantity": 2}]
        })
        assert r.status_code == 200
        order = r.json()

        # Verify balance increased
        emp_after = session.get(f"{API}/employees/{emp_a['id']}").json()
        assert emp_after["balance"] == pytest.approx(mars["price"] * 2)
        stock_after = session.get(f"{API}/menu-items/{mars['id']}").json()["current_stock"]
        assert stock_after == stock_before - 2

        # Delete order
        d = session.delete(f"{API}/orders/{order['id']}")
        assert d.status_code == 200

        # Verify reversal
        emp_final = session.get(f"{API}/employees/{emp_a['id']}").json()
        assert emp_final["balance"] == pytest.approx(0.0)
        stock_final = session.get(f"{API}/menu-items/{mars['id']}").json()["current_stock"]
        assert stock_final == stock_before

        # Order should be gone
        g = session.get(f"{API}/orders/{order['id']}")
        # No single-order GET; check list
        orders = session.get(f"{API}/orders").json()
        assert not any(o["id"] == order["id"] for o in orders)

    def test_delete_exported_order_rejected(self, session):
        # Directly find any exported order via billing/history first? We need to create + export.
        emp_a, _ = self._create_test_employees(session)
        # Ensure balance is 0
        session.put(f"{API}/employees/{emp_a['id']}", json={"balance": 0.0})
        # Get a cheap item
        items = session.get(f"{API}/menu-items").json()
        chips = next((i for i in items if i["name"] == "Smiths Chips" and i["current_stock"] >= 1), items[0])
        r = session.post(f"{API}/orders", json={
            "employee_id": emp_a["id"],
            "items": [{"menu_item_id": chips["id"], "quantity": 1}]
        })
        assert r.status_code == 200
        order = r.json()
        # Export to mark as exported
        now = datetime.now(timezone.utc)
        start = (now - timedelta(minutes=5)).isoformat()
        end = (now + timedelta(minutes=5)).isoformat()
        ex = session.post(f"{API}/billing/export", json={"start_date": start, "end_date": end})
        assert ex.status_code == 200, ex.text
        # Try delete
        d = session.delete(f"{API}/orders/{order['id']}")
        assert d.status_code == 400
        assert "exported" in d.text.lower()

    def test_edit_order_change_employee_and_items(self, session, item_by_name):
        emp_a, emp_b = self._create_test_employees(session)
        # Reset balances
        session.put(f"{API}/employees/{emp_a['id']}", json={"balance": 0.0, "blacklisted": False})
        session.put(f"{API}/employees/{emp_b['id']}", json={"balance": 0.0, "blacklisted": False})

        mars = item_by_name["Mars Bar"]
        cola = item_by_name["Coca Cola"]

        # Create order for A with 1 Mars Bar
        r = session.post(f"{API}/orders", json={
            "employee_id": emp_a["id"],
            "items": [{"menu_item_id": mars["id"], "quantity": 1}]
        })
        assert r.status_code == 200
        order = r.json()

        a_balance_after_order = session.get(f"{API}/employees/{emp_a['id']}").json()["balance"]
        assert a_balance_after_order == pytest.approx(mars["price"])

        cola_stock_before = session.get(f"{API}/menu-items/{cola['id']}").json()["current_stock"]

        # Edit: change to emp_b with 2 Coca Cola
        e = session.put(f"{API}/orders/{order['id']}", json={
            "employee_id": emp_b["id"],
            "items": [{"menu_item_id": cola["id"], "quantity": 2}]
        })
        assert e.status_code == 200, e.text
        updated = e.json()
        assert updated["employee_id"] == emp_b["id"]
        assert updated["total_amount"] == pytest.approx(cola["price"] * 2)

        # A balance restored to 0
        a_final = session.get(f"{API}/employees/{emp_a['id']}").json()
        assert a_final["balance"] == pytest.approx(0.0)
        # B balance charged for 2 colas
        b_final = session.get(f"{API}/employees/{emp_b['id']}").json()
        assert b_final["balance"] == pytest.approx(cola["price"] * 2)
        # Cola stock reduced by 2
        cola_after = session.get(f"{API}/menu-items/{cola['id']}").json()["current_stock"]
        assert cola_after == cola_stock_before - 2

        # Cleanup: delete order
        session.delete(f"{API}/orders/{updated['id']}")


# ---------- SALES REPORTS ----------
class TestSalesReports:
    def test_sales_by_employee_has_order_date(self, session, employees_by_name, item_by_name):
        # Ensure at least one order exists in the window
        emp = employees_by_name.get("Michael") or list(employees_by_name.values())[0]
        item = item_by_name["Kit Kat"]
        session.put(f"{API}/employees/{emp['id']}", json={"balance": 0.0, "blacklisted": False})
        r = session.post(f"{API}/orders", json={
            "employee_id": emp["id"], "items": [{"menu_item_id": item["id"], "quantity": 1}]
        })
        assert r.status_code == 200
        new_order_id = r.json()["id"]

        rep = session.get(f"{API}/reports/sales/by-employee")
        assert rep.status_code == 200
        rows = rep.json()
        assert len(rows) >= 1
        row = rows[0]
        assert "order_date" in row
        assert "employee_name" in row
        assert "total_amount" in row

        # Cleanup
        session.delete(f"{API}/orders/{new_order_id}")

    def test_sales_by_item_has_order_date(self, session, employees_by_name, item_by_name):
        emp = employees_by_name.get("Michael") or list(employees_by_name.values())[0]
        item = item_by_name["Kit Kat"]
        session.put(f"{API}/employees/{emp['id']}", json={"balance": 0.0, "blacklisted": False})
        r = session.post(f"{API}/orders", json={
            "employee_id": emp["id"], "items": [{"menu_item_id": item["id"], "quantity": 1}]
        })
        assert r.status_code == 200
        new_order_id = r.json()["id"]

        rep = session.get(f"{API}/reports/sales/by-item")
        assert rep.status_code == 200
        rows = rep.json()
        assert len(rows) >= 1
        assert "order_date" in rows[0]
        assert "item_name" in rows[0]
        session.delete(f"{API}/orders/{new_order_id}")

    def test_popular_items_ranked_by_quantity(self, session, employees_by_name, item_by_name):
        emp = employees_by_name.get("Michael") or list(employees_by_name.values())[0]
        session.put(f"{API}/employees/{emp['id']}", json={"balance": 0.0, "blacklisted": False})
        # Create orders to bias popular items
        kk = item_by_name["Kit Kat"]
        mars = item_by_name["Mars Bar"]
        # Order 3 kit kats, 1 mars
        o1 = session.post(f"{API}/orders", json={
            "employee_id": emp["id"], "items": [{"menu_item_id": kk["id"], "quantity": 3}]
        })
        assert o1.status_code == 200
        o2 = session.post(f"{API}/orders", json={
            "employee_id": emp["id"], "items": [{"menu_item_id": mars["id"], "quantity": 1}]
        })
        assert o2.status_code == 200

        rep = session.get(f"{API}/reports/sales/popular-items")
        assert rep.status_code == 200
        items = rep.json()
        assert len(items) >= 1
        # Verify sorted descending by total_quantity
        for i in range(len(items) - 1):
            assert items[i]["total_quantity"] >= items[i + 1]["total_quantity"]
        # Fields
        for k in ["item_name", "total_quantity", "total_revenue", "order_count"]:
            assert k in items[0]

        # Cleanup
        session.delete(f"{API}/orders/{o1.json()['id']}")
        session.delete(f"{API}/orders/{o2.json()['id']}")


# ---------- WARNING STATUS & COMMITTEE BLACKLIST ----------
class TestWarningAndBlacklist:
    def test_warning_status_false_when_balance_below_threshold(self, session, employees_by_name):
        emp = employees_by_name.get("Michael") or list(employees_by_name.values())[0]
        session.put(f"{API}/employees/{emp['id']}", json={"balance": 5.0, "blacklisted": False})
        r = session.get(f"{API}/employees/{emp['id']}/warning-status")
        assert r.status_code == 200
        assert r.json()["show_warning"] is False

    def test_warning_status_true_when_balance_over_threshold_and_days_exceeded(self, session, employees_by_name):
        """Age balance_exceeded_since to > warning_days_threshold via direct DB update."""
        emp = employees_by_name.get("Michael") or list(employees_by_name.values())[0]

        async def _run():
            client = AsyncIOMotorClient(MONGO_URL)
            db = client[DB_NAME]
            # Set balance > 40 and balance_exceeded_since to 20 days ago
            past = (datetime.now(timezone.utc) - timedelta(days=20)).isoformat()
            await db.employees.update_one(
                {"id": emp["id"]},
                {"$set": {"balance": 60.0, "balance_exceeded_since": past, "blacklisted": False}}
            )
            client.close()

        asyncio.get_event_loop().run_until_complete(_run())

        r = session.get(f"{API}/employees/{emp['id']}/warning-status")
        assert r.status_code == 200
        d = r.json()
        assert d["show_warning"] is True
        assert d["balance"] == 60.0
        assert d["days_over_threshold"] >= 14

    def test_committee_blacklist_endpoint(self, session, employees_by_name):
        # Use TEST_A employee to avoid polluting
        emps = session.get(f"{API}/employees").json()
        emp = next((e for e in emps if e["service_number"] == "TEST_A"), None)
        assert emp is not None, "TEST_A employee should exist from prior tests"

        r = session.post(f"{API}/employees/{emp['id']}/committee-blacklist")
        assert r.status_code == 200
        after = session.get(f"{API}/employees/{emp['id']}").json()
        assert after["blacklisted"] is True
        assert after["committee_blacklisted"] is True
        # Cleanup: remove-blacklist
        session.post(f"{API}/employees/{emp['id']}/remove-blacklist")

    def test_auto_blacklist_when_balance_over_and_days_exceeded(self, session):
        """Directly age balance_exceeded_since in DB, then trigger check via PUT balance."""
        # Use TEST_B
        emps = session.get(f"{API}/employees").json()
        emp = next((e for e in emps if e["service_number"] == "TEST_B"), None)
        assert emp is not None

        # Set balance > 100 and balance_exceeded_since to 35 days ago via direct DB
        async def _age():
            client = AsyncIOMotorClient(MONGO_URL)
            db = client[DB_NAME]
            past = (datetime.now(timezone.utc) - timedelta(days=35)).isoformat()
            await db.employees.update_one(
                {"id": emp["id"]},
                {"$set": {"balance": 120.0, "balance_exceeded_since": past, "blacklisted": False, "committee_blacklisted": False}}
            )
            client.close()

        asyncio.get_event_loop().run_until_complete(_age())

        # Trigger check_and_update_blacklist by PUT balance (same value)
        r = session.put(f"{API}/employees/{emp['id']}", json={"balance": 120.0})
        assert r.status_code == 200
        after = r.json()
        assert after["blacklisted"] is True, f"Expected auto-blacklist to trigger, got {after}"

        # Cleanup
        session.post(f"{API}/employees/{emp['id']}/remove-blacklist")
        session.put(f"{API}/employees/{emp['id']}", json={"balance": 0.0})


# ---------- BILLING EXPORT BALANCE RESET ----------
class TestBillingExportResetsBalances:
    def test_billing_export_resets_all_balances_to_zero(self, session, item_by_name):
        """Create fresh test employees, generate orders, export, verify balances reset."""
        # Create 2 test employees
        test_emps = []
        for sn, fn in [("TEST_BILL_1", "BillOne"), ("TEST_BILL_2", "BillTwo")]:
            r = session.post(f"{API}/employees", json={
                "service_number": sn, "first_name": fn, "last_name": "User",
                "display_name": f"{fn} User", "balance": 0.0, "active": True
            })
            if r.status_code == 400:
                emps = session.get(f"{API}/employees").json()
                emp = next((e for e in emps if e["service_number"] == sn), None)
                session.put(f"{API}/employees/{emp['id']}", json={"balance": 0.0, "blacklisted": False})
            else:
                emp = r.json()
            test_emps.append(emp)

        # Also reset TEST_A, TEST_B, Jason, Sarah, Michael to non-zero and then verify reset
        all_emps = session.get(f"{API}/employees").json()
        item = item_by_name["Smiths Chips"]

        # Place orders for test emps
        order_ids = []
        for emp in test_emps:
            r = session.post(f"{API}/orders", json={
                "employee_id": emp["id"], "items": [{"menu_item_id": item["id"], "quantity": 1}]
            })
            assert r.status_code == 200, r.text
            order_ids.append(r.json()["id"])

        # Verify balances non-zero
        for emp in test_emps:
            b = session.get(f"{API}/employees/{emp['id']}").json()["balance"]
            assert b > 0

        # Export
        now = datetime.now(timezone.utc)
        start = (now - timedelta(minutes=5)).isoformat()
        end = (now + timedelta(minutes=5)).isoformat()
        ex = session.post(f"{API}/billing/export", json={"start_date": start, "end_date": end})
        assert ex.status_code == 200, ex.text

        # Verify ALL employee balances are 0
        after = session.get(f"{API}/employees").json()
        for e in after:
            assert e["balance"] == 0.0, f"Balance not reset for {e['display_name']}: {e['balance']}"
            assert e.get("balance_exceeded_since") is None
