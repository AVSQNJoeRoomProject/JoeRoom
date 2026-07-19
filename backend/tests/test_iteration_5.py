"""
Iteration 5 backend tests:
- Billing export bug fix (deleted employee handling, end_date normalization)
- Optional service_number for employees
- Bulk employee CSV import
"""
import os
import io
import time
import pytest
import requests
from datetime import datetime, timezone, timedelta
from openpyxl import load_workbook

BASE_URL = os.environ.get('REACT_APP_BACKEND_URL', 'https://workplace-cafe.preview.emergentagent.com').rstrip('/')
API = f"{BASE_URL}/api"


@pytest.fixture(scope="module")
def client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def a_menu_item(client):
    """Ensure at least one menu item exists (create a temp one) to place orders against."""
    r = client.get(f"{API}/menu-items")
    r.raise_for_status()
    items = r.json()
    if items:
        # pick one with stock
        for it in items:
            if it["current_stock"] > 0:
                return it
    # create a temp menu item
    payload = {
        "name": "TEST_it5_temp",
        "category": "Misc",
        "price_group": "$1.50",
        "price": 1.5,
        "current_stock": 500,
        "reorder_level": 5,
        "active": True,
    }
    r = client.post(f"{API}/menu-items", json=payload)
    r.raise_for_status()
    return r.json()


# ==== Optional service_number ====

class TestEmployeeOptionalServiceNumber:
    def test_create_employee_with_empty_service_number(self, client):
        payload = {
            "service_number": "",
            "first_name": "TEST5",
            "last_name": "NoSvcNum",
            "display_name": "TEST5 NoSvcNum",
            "balance": 0.0,
            "active": True,
        }
        r = client.post(f"{API}/employees", json=payload)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["service_number"] == ""
        assert body["first_name"] == "TEST5"
        # Cleanup
        client.delete(f"{API}/employees/{body['id']}")

    def test_create_employee_without_service_number_key(self, client):
        payload = {
            "first_name": "TEST5",
            "last_name": "OmitSvcNum",
            "display_name": "TEST5 OmitSvcNum",
            "balance": 0.0,
            "active": True,
        }
        r = client.post(f"{API}/employees", json=payload)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("service_number", "") == ""
        client.delete(f"{API}/employees/{body['id']}")


# ==== Bulk import ====

class TestBulkImport:
    def test_bulk_import_basic(self, client):
        payload = {
            "employees": [
                {"service_number": "TEST5_BULK_1", "first_name": "Bulk", "last_name": "One", "display_name": "Bulk One"},
                {"service_number": "TEST5_BULK_2", "first_name": "Bulk", "last_name": "Two"},  # display_name auto
                {"first_name": "Bulk", "last_name": "NoSvc"},  # no service number
            ]
        }
        r = client.post(f"{API}/employees/bulk-import", json=payload)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["added"] == 3
        assert body["skipped"] == 0
        assert "message" in body
        # verify persistence: fetch employees
        r2 = client.get(f"{API}/employees")
        emps = r2.json()
        names = [e["display_name"] for e in emps]
        assert "Bulk One" in names
        assert "Bulk Two" in names  # auto-generated

        # Cleanup
        for e in emps:
            if e["display_name"] in ("Bulk One", "Bulk Two") or (e["first_name"] == "Bulk" and e["last_name"] == "NoSvc"):
                client.delete(f"{API}/employees/{e['id']}")

    def test_bulk_import_skips_duplicates(self, client):
        payload1 = {
            "employees": [
                {"service_number": "TEST5_DUP_1", "first_name": "DupA", "last_name": "One"},
            ]
        }
        r = client.post(f"{API}/employees/bulk-import", json=payload1)
        assert r.status_code == 200
        assert r.json()["added"] == 1

        # Import again with same service number
        r2 = client.post(f"{API}/employees/bulk-import", json=payload1)
        assert r2.status_code == 200
        b2 = r2.json()
        assert b2["added"] == 0
        assert b2["skipped"] == 1

        # Cleanup
        emps = client.get(f"{API}/employees").json()
        for e in emps:
            if e["service_number"] == "TEST5_DUP_1":
                client.delete(f"{API}/employees/{e['id']}")

    def test_bulk_import_skips_missing_names(self, client):
        payload = {
            "employees": [
                {"service_number": "TEST5_MISS_1", "first_name": "", "last_name": "OnlyLast"},
                {"service_number": "TEST5_MISS_2", "first_name": "OnlyFirst", "last_name": ""},
                {"service_number": "TEST5_MISS_3", "first_name": "Valid", "last_name": "Row"},
            ]
        }
        r = client.post(f"{API}/employees/bulk-import", json=payload)
        assert r.status_code == 200
        body = r.json()
        assert body["added"] == 1
        assert body["skipped"] == 2
        assert len(body["errors"]) == 2

        # Cleanup
        emps = client.get(f"{API}/employees").json()
        for e in emps:
            if e["service_number"] in ("TEST5_MISS_1", "TEST5_MISS_2", "TEST5_MISS_3"):
                client.delete(f"{API}/employees/{e['id']}")


# ==== Billing export bug fix ====

class TestBillingExportBugFix:
    def test_export_handles_deleted_employee(self, client, a_menu_item):
        # 1. Create employee
        emp_payload = {
            "service_number": "TEST5_DEL_EMP",
            "first_name": "ToBe",
            "last_name": "Deleted",
            "display_name": "ToBe Deleted",
            "balance": 0.0,
            "active": True,
        }
        r = client.post(f"{API}/employees", json=emp_payload)
        assert r.status_code == 200, r.text
        emp = r.json()

        # 2. Create order for this employee
        order_payload = {
            "employee_id": emp["id"],
            "items": [{"menu_item_id": a_menu_item["id"], "quantity": 1}],
        }
        r = client.post(f"{API}/orders", json=order_payload)
        assert r.status_code == 200, r.text
        order = r.json()

        # 3. Delete employee (order stays with employee_id referencing deleted employee)
        r = client.delete(f"{API}/employees/{emp['id']}")
        assert r.status_code == 200

        # 4. Call billing export with wide date range
        now = datetime.now(timezone.utc)
        start_date = (now - timedelta(days=1)).isoformat()
        end_date = (now + timedelta(days=1)).isoformat()

        r = client.post(f"{API}/billing/export", json={"start_date": start_date, "end_date": end_date})
        assert r.status_code == 200, f"Export must succeed even with deleted employee refs. Got {r.status_code}: {r.text[:500]}"

        # Verify it's a valid xlsx
        assert r.headers.get("Content-Disposition", "").startswith("attachment; filename=")
        wb = load_workbook(io.BytesIO(r.content))
        ws = wb.active

        # Find our deleted employee's row - should show fallback name
        found_row = None
        for row in ws.iter_rows(min_row=2, values_only=True):
            if row[1] == "ToBe Deleted" or row[0] == "DELETED":
                found_row = row
                break
        assert found_row is not None, "Deleted employee row should still be present in the export"
        # Service number should be DELETED (fallback)
        assert found_row[0] == "DELETED" or found_row[1] == "ToBe Deleted", f"Row: {found_row}"

    def test_export_normalizes_end_date_midnight(self, client, a_menu_item):
        # Create an employee and place an order NOW (afternoon UTC)
        emp_payload = {
            "service_number": "TEST5_MIDNIGHT",
            "first_name": "TestMid",
            "last_name": "Night",
            "display_name": "TestMid Night",
            "balance": 0.0,
            "active": True,
        }
        r = client.post(f"{API}/employees", json=emp_payload)
        assert r.status_code == 200
        emp = r.json()

        r = client.post(f"{API}/orders", json={
            "employee_id": emp["id"],
            "items": [{"menu_item_id": a_menu_item["id"], "quantity": 1}],
        })
        assert r.status_code == 200

        # Now request export with end_date = today at midnight UTC
        # The bug scenario: without normalization, an order created at e.g. 14:23 UTC today
        # would NOT match end_date=today T00:00:00 because order_date > end_date.
        # With normalization to end-of-day, it should match.
        now = datetime.now(timezone.utc)
        start_date = (now - timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0).isoformat()
        end_date_midnight = now.replace(hour=0, minute=0, second=0, microsecond=0).isoformat()

        r = client.post(f"{API}/billing/export", json={
            "start_date": start_date,
            "end_date": end_date_midnight,
        })
        # Should NOT be 404. Order was placed today at current UTC time, and end_date normalization
        # should extend end_date to end of the day, capturing today's orders.
        assert r.status_code == 200, f"Expected 200 (end_date normalized), got {r.status_code}: {r.text[:300]}"

        # Cleanup
        client.delete(f"{API}/employees/{emp['id']}")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
