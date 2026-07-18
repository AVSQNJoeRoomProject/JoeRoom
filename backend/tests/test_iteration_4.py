"""
Backend tests for Joe Room Manager - Iteration 4 Amendments
Tests:
  1) Employee photo field on create/update/get
  2) Inventory /adjust accepts empty/missing reason (defaults based on sign)
  3) Shopping list Excel export endpoint
"""
import os
import io
import pytest
import requests
from openpyxl import load_workbook

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
assert BASE_URL, "REACT_APP_BACKEND_URL must be set"
API = f"{BASE_URL}/api"

# 1x1 transparent PNG (base64) - small stand-in for photo payload
PNG_1X1 = (
    "data:image/png;base64,"
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
)


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


# ---------- EMPLOYEE PHOTO ----------
class TestEmployeePhoto:
    def _cleanup(self, session, service_number):
        emps = session.get(f"{API}/employees").json()
        for e in emps:
            if e["service_number"] == service_number:
                session.delete(f"{API}/employees/{e['id']}")

    def test_create_employee_with_photo(self, session):
        sn = "TEST_PHOTO_1"
        self._cleanup(session, sn)
        payload = {
            "service_number": sn,
            "first_name": "PhotoTest",
            "last_name": "User",
            "display_name": "PhotoTest User",
            "balance": 0.0,
            "active": True,
            "photo": PNG_1X1,
        }
        r = session.post(f"{API}/employees", json=payload)
        assert r.status_code == 200, r.text
        emp = r.json()
        assert emp["photo"] == PNG_1X1
        # GET verifies persistence
        g = session.get(f"{API}/employees/{emp['id']}")
        assert g.status_code == 200
        assert g.json()["photo"] == PNG_1X1
        # Cleanup
        session.delete(f"{API}/employees/{emp['id']}")

    def test_create_employee_without_photo(self, session):
        sn = "TEST_PHOTO_2"
        self._cleanup(session, sn)
        payload = {
            "service_number": sn,
            "first_name": "NoPhoto",
            "last_name": "User",
            "display_name": "NoPhoto User",
            "balance": 0.0,
            "active": True,
        }
        r = session.post(f"{API}/employees", json=payload)
        assert r.status_code == 200, r.text
        emp = r.json()
        assert emp.get("photo") is None
        session.delete(f"{API}/employees/{emp['id']}")

    def test_update_employee_photo(self, session):
        sn = "TEST_PHOTO_3"
        self._cleanup(session, sn)
        r = session.post(f"{API}/employees", json={
            "service_number": sn, "first_name": "Upd", "last_name": "Photo",
            "display_name": "Upd Photo", "balance": 0.0, "active": True
        })
        assert r.status_code == 200
        emp = r.json()
        assert emp.get("photo") is None

        # PUT to add photo
        u = session.put(f"{API}/employees/{emp['id']}", json={"photo": PNG_1X1})
        assert u.status_code == 200, u.text
        assert u.json()["photo"] == PNG_1X1

        # GET to verify persistence
        g = session.get(f"{API}/employees/{emp['id']}")
        assert g.json()["photo"] == PNG_1X1

        session.delete(f"{API}/employees/{emp['id']}")


# ---------- INVENTORY ADJUST WITH OPTIONAL REASON ----------
class TestInventoryAdjustReasonOptional:
    @pytest.fixture(autouse=True)
    def _setup(self, session):
        items = session.get(f"{API}/menu-items").json()
        assert items, "Need menu items seeded"
        # Use Smiths Chips for adjustment tests (cheap, active)
        self.item = next((i for i in items if i["name"] == "Smiths Chips"), items[0])

    def test_adjust_with_missing_reason_positive(self, session):
        before = session.get(f"{API}/menu-items/{self.item['id']}").json()["current_stock"]
        # No reason field at all - Pydantic default is ''
        r = session.post(f"{API}/inventory/adjust", json={
            "menu_item_id": self.item["id"],
            "quantity_change": 2,
        })
        assert r.status_code == 200, r.text
        after = session.get(f"{API}/menu-items/{self.item['id']}").json()["current_stock"]
        assert after == before + 2

        # Verify history reason defaulted to "Restock"
        hist = session.get(f"{API}/inventory/history", params={"menu_item_id": self.item["id"]}).json()
        assert hist, "Expected inventory history record"
        latest = hist[0]  # sorted desc by date
        assert latest["reason"] == "Restock"
        assert latest["quantity_change"] == 2

        # Revert stock
        session.post(f"{API}/inventory/adjust", json={
            "menu_item_id": self.item["id"], "quantity_change": -2, "reason": "test cleanup"
        })

    def test_adjust_with_empty_reason_negative(self, session):
        before = session.get(f"{API}/menu-items/{self.item['id']}").json()["current_stock"]
        r = session.post(f"{API}/inventory/adjust", json={
            "menu_item_id": self.item["id"],
            "quantity_change": -1,
            "reason": "",
        })
        assert r.status_code == 200, r.text
        after = session.get(f"{API}/menu-items/{self.item['id']}").json()["current_stock"]
        assert after == before - 1

        hist = session.get(f"{API}/inventory/history", params={"menu_item_id": self.item["id"]}).json()
        latest = hist[0]
        assert latest["reason"] == "Stock adjustment"
        assert latest["quantity_change"] == -1

        # Revert
        session.post(f"{API}/inventory/adjust", json={
            "menu_item_id": self.item["id"], "quantity_change": 1, "reason": "test cleanup"
        })

    def test_adjust_with_provided_reason(self, session):
        before = session.get(f"{API}/menu-items/{self.item['id']}").json()["current_stock"]
        r = session.post(f"{API}/inventory/adjust", json={
            "menu_item_id": self.item["id"],
            "quantity_change": 1,
            "reason": "TEST_custom_reason",
        })
        assert r.status_code == 200
        hist = session.get(f"{API}/inventory/history", params={"menu_item_id": self.item["id"]}).json()
        assert hist[0]["reason"] == "TEST_custom_reason"

        # Revert
        session.post(f"{API}/inventory/adjust", json={
            "menu_item_id": self.item["id"], "quantity_change": -1, "reason": "test cleanup"
        })


# ---------- SHOPPING LIST EXPORT ----------
class TestShoppingListExport:
    def _ensure_low_stock_item(self, session):
        """Create a low-stock scenario. Reduce Kit Kat stock below reorder level."""
        items = session.get(f"{API}/menu-items").json()
        item = next((i for i in items if i["name"] == "Kit Kat"), items[0])
        # Refresh
        item = session.get(f"{API}/menu-items/{item['id']}").json()
        # If not already low, adjust down enough to be strictly below reorder
        if item["current_stock"] >= item["reorder_level"]:
            need = (item["current_stock"] - item["reorder_level"]) + 2
            session.post(f"{API}/inventory/adjust", json={
                "menu_item_id": item["id"], "quantity_change": -need, "reason": "test low stock"
            })
            return item, need  # amount removed; caller reverts with +need
        return item, 0

    def test_export_returns_xlsx(self, session):
        item, revert = self._ensure_low_stock_item(session)
        try:
            r = session.get(f"{API}/inventory/shopping-list/export")
            assert r.status_code == 200, r.text
            # Content-Disposition should include filename
            cd = r.headers.get("Content-Disposition", "")
            assert "attachment" in cd.lower()
            assert "shopping list.xlsx" in cd.lower()
            # Media type
            ctype = r.headers.get("Content-Type", "")
            assert "spreadsheet" in ctype or "openxmlformats" in ctype

            # Body is valid xlsx and non-empty
            content = r.content
            assert len(content) > 500
            wb = load_workbook(filename=io.BytesIO(content))
            ws = wb.active
            assert ws.title == "Shopping List"
            # Row 1: title, row 3: headers, row 4+: data
            headers = [c.value for c in ws[3]]
            assert "Item Name" in headers
            assert "Suggested Qty to Buy" in headers
            # At least one data row (item we forced low)
            data_row = ws[4]
            names = [c.value for c in data_row]
            assert any(v for v in names)
        finally:
            if revert:
                session.post(f"{API}/inventory/adjust", json={
                    "menu_item_id": item["id"], "quantity_change": revert, "reason": "revert test"
                })
