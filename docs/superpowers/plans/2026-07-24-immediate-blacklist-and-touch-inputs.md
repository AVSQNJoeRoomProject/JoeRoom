# Immediate Blacklist and Touch Inputs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an editable immediate $200 blacklist rule, a visible manual blacklist action in employee editing, and touch-friendly numeric entry.

**Architecture:** The backend will evaluate the existing durable delayed blacklist timer and the new immediate threshold independently. A shared React numeric field will replace native spinner arrows while retaining ordinary keyboard text entry.

**Tech Stack:** FastAPI/Pydantic, SQLite collection helper, React 18, Tailwind, CRACO/Jest.

## Global Constraints

- Never access the installed committee database or stage databases, backups, installers, credentials, OAuth files, or generated builds.
- Delayed automatic blacklist remains strictly over $100 for 28 days; its timer resets only at $100 or below.
- Immediate automatic blacklist is strictly over $200 with no timer.
- A committee blacklist stays in force until the explicit Clear blacklist action is used.
- Numeric controls use 48px touch targets and retain direct physical-keyboard entry; money accepts a decimal point.

---

### Task 1: Prove and implement the independent immediate rule

**Files:**
- Modify: `backend/tests/test_qol_updates.py`
- Modify: `backend/server.py`

**Interfaces:**
- Consumes: `PUT /api/settings`, `PUT /api/employees/{employee_id}`, `check_and_update_blacklist(employee_id)`.
- Produces: `immediate_blacklist_balance_threshold: float = 200.0` and independent automatic suspension.

- [ ] **Step 1: Write failing tests**

```python
def test_immediate_blacklist_is_strict_and_keeps_delayed_timer_running():
    with setup_client() as client:
        client.put("/api/settings", json={"blacklist_balance_threshold": 100, "blacklist_days_threshold": 28, "immediate_blacklist_balance_threshold": 200})
        employee = create_employee(client, balance=200)
        assert client.get(f"/api/employees/{employee['id']}").json()["blacklisted"] is False
        client.put(f"/api/employees/{employee['id']}", json={"balance": 201})
        assert client.get(f"/api/employees/{employee['id']}").json()["blacklisted"] is True
```

- [ ] **Step 2: Confirm red**

Run: `python -m pytest backend/tests/test_qol_updates.py -k immediate_blacklist -q`

Expected: FAIL because $201 is not immediately suspended.

- [ ] **Step 3: Add the setting and evaluator branch**

```python
immediate_blacklist_balance_threshold: float = 200.0
immediate_threshold = settings.get("immediate_blacklist_balance_threshold", 200.0)
should_blacklist_immediately = balance > immediate_threshold
effective_blacklist = should_blacklist or should_blacklist_immediately or committee_blacklisted
```

Add the field to setup and migration defaults and `SettingsUpdate`. Re-evaluate all application-database employees when either blacklist setting is saved.

- [ ] **Step 4: Confirm green**

Run: `python -m pytest backend/tests/test_qol_updates.py -k immediate_blacklist -q`

Expected: PASS.

### Task 2: Add manual blacklist selection to employee editing

**Files:**
- Modify: `backend/tests/test_qol_updates.py`
- Modify: `backend/server.py`
- Modify: `frontend/src/pages/EmployeeManagement.js`

**Interfaces:**
- Consumes: `EmployeeUpdate.blacklisted` and `committee_blacklisted`.
- Produces: checked status checkbox that can set but cannot silently clear a committee blacklist.

- [ ] **Step 1: Write failing test and confirm red**

```python
def test_employee_update_can_apply_committee_blacklist():
    with setup_client() as client:
        employee = create_employee(client)
        result = client.put(f"/api/employees/{employee['id']}", json={"blacklisted": True})
        assert result.json()["committee_blacklisted"] is True
        assert result.json()["blacklisted"] is True
```

Run: `python -m pytest backend/tests/test_qol_updates.py -k committee_blacklist -q`

Expected: FAIL because an edit does not set durable committee status.

- [ ] **Step 2: Implement and confirm green**

In the form, initialise `formData.blacklisted` from `employee.committee_blacklisted`, display `Blacklist immediately` only for edits, and send it with Update. In the endpoint, map explicit `blacklisted: true` to both committee and effective blacklist state; ignore false. Run the focused test again; expected PASS.

### Task 3: Replace native spinners with a reusable touch control

**Files:**
- Create: `frontend/src/components/ui/TouchNumberInput.jsx`
- Create: `frontend/src/components/ui/TouchNumberInput.test.js`
- Modify: `frontend/src/pages/EmployeeManagement.js`
- Modify: `frontend/src/pages/Inventory.js`
- Modify: `frontend/src/pages/MenuManager.js`
- Modify: `frontend/src/pages/OrderingScreen.js`
- Modify: `frontend/src/pages/Settings.js`

**Interfaces:**
- Consumes: `value`, `onChange(value)`, `step`, `min`, `max`, `allowDecimal`, and `ariaLabel`.
- Produces: exact direct entry with suitable touch keyboard and 48px decrement/increment controls.

- [ ] **Step 1: Write failing component test and confirm red**

```javascript
test('increments money by its configured step', () => {
  render(<TouchNumberInput value="22.5" step={1} allowDecimal onChange={onChange} ariaLabel="Balance" />);
  fireEvent.click(screen.getByRole('button', { name: 'Increase Balance' }));
  expect(onChange).toHaveBeenCalledWith('23.5');
});
```

Run: `npm test -- --watchAll=false TouchNumberInput.test.js`

Expected: FAIL because the component does not exist.

- [ ] **Step 2: Implement and confirm green**

Use an ordinary `type="text"` input with `inputMode="decimal"` for money or `inputMode="numeric"` for whole values; retain keyboard focus and normal change handling. Add two labelled buttons that parse, step, and clamp values. Replace every current committee `type="number"` field with this component, keeping existing bounds and steps. Run the component test again; expected PASS.

### Task 4: Verify and record the completed change

**Files:**
- Modify: `DEVELOPMENT_HISTORY.md`

- [ ] **Step 1: Run safe verification**

Run: `powershell -ExecutionPolicy Bypass -File .\scripts\verify-safe.ps1`

Expected: both temporary-database backend suites pass.

Run: `npm run build` from `frontend`

Expected: production build completes.

- [ ] **Step 2: Update the verified development record and commit**

Record the $200 immediate rule, preserved $100/28-day timer, manual checkbox, touch controls, and actual verification results. Commit only source, tests, and documentation.
