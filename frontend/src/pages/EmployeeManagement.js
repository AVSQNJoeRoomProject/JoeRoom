import React, { useState, useEffect, useMemo, useRef } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import {
  Archive,
  ArrowLeft,
  Download,
  Edit,
  FileSpreadsheet,
  FileUp,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Unlock,
  Upload,
  User,
  UsersRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { compressImageToBase64 } from "../utils/imageUtils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { Button } from "../components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import SegmentedControl from "../components/ui/SegmentedControl";
import StatePanel from "../components/ui/StatePanel";
import StatusBadge from "../components/ui/StatusBadge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../components/ui/table";
import TouchNumberInput from "../components/ui/TouchNumberInput";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8000";
const API = `${BACKEND_URL}/api`;

const getBalanceTone = (employee) => {
  if (employee.blacklisted) return "text-overdue";
  if (employee.balance < 0) return "text-credit";
  return "text-ink";
};

const EmployeeConfirmation = ({
  open,
  title,
  description,
  actionLabel,
  busy,
  onOpenChange,
  onConfirm,
  destructive = false,
}) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent className="max-w-xl">
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
        <AlertDialogAction
          onClick={onConfirm}
          disabled={busy}
          className={destructive ? "bg-overdue text-overdue-foreground hover:bg-overdue/90" : ""}
        >
          {busy ? "Working…" : actionLabel}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

const EmployeeManagement = () => {
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [formData, setFormData] = useState({
    service_number: "",
    first_name: "",
    last_name: "",
    display_name: "",
    balance: "0",
    active: true,
    blacklisted: false,
    photo: null,
  });
  const [saving, setSaving] = useState(false);
  const [mutationKey, setMutationKey] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [permanentTarget, setPermanentTarget] = useState(null);
  const [permanentFinalTarget, setPermanentFinalTarget] = useState(null);
  const fileInputRef = useRef(null);
  const csvInputRef = useRef(null);
  const masterWorkbookInputRef = useRef(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [csvPreview, setCsvPreview] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [importing, setImporting] = useState(false);
  const [showMasterImportModal, setShowMasterImportModal] = useState(false);
  const [masterWorkbookFile, setMasterWorkbookFile] = useState(null);
  const [masterWorkbookPreview, setMasterWorkbookPreview] = useState(null);
  const [masterImportResult, setMasterImportResult] = useState(null);
  const [masterImporting, setMasterImporting] = useState(false);
  const [masterPreviewLoading, setMasterPreviewLoading] = useState(false);
  const [rosterQuery, setRosterQuery] = useState("");
  const [rosterFilter, setRosterFilter] = useState("all");
  const [rosterUpdateSummary, setRosterUpdateSummary] = useState(null);
  const [duplicateSurvivorId, setDuplicateSurvivorId] = useState("");
  const [duplicateId, setDuplicateId] = useState("");
  const [duplicateReason, setDuplicateReason] = useState("Joe Bill roster identity is authoritative");
  const [duplicatePreview, setDuplicatePreview] = useState(null);
  const [duplicatePreviewLoading, setDuplicatePreviewLoading] = useState(false);
  const [duplicateConfirmOpen, setDuplicateConfirmOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    loadEmployees(true);
  }, []);

  const loadEmployees = async (showInitialLoading = false) => {
    if (showInitialLoading) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    setLoadError("");

    try {
      const response = await axios.get(`${API}/employees`);
      setEmployees(response.data);
      return response.data;
    } catch (error) {
      setLoadError("Failed to load employees");
      toast.error("Failed to load employees");
      return [];
    } finally {
      if (showInitialLoading) {
        setLoading(false);
      } else {
        setRefreshing(false);
      }
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);

    try {
      const data = {
        ...formData,
        balance: parseFloat(formData.balance),
      };

      if (!editingEmployee) delete data.blacklisted;

      if (editingEmployee) {
        await axios.put(`${API}/employees/${editingEmployee.id}`, data);
        toast.success("Employee updated");
        setSuccessMessage("Employee updated");
      } else {
        await axios.post(`${API}/employees`, data);
        toast.success("Employee created");
        setSuccessMessage("Employee created");
      }

      setShowModal(false);
      setEditingEmployee(null);
      resetForm();
      await loadEmployees(false);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Operation failed");
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (employee) => {
    setEditingEmployee(employee);
    setFormData({
      service_number: employee.service_number,
      first_name: employee.first_name,
      last_name: employee.last_name,
      display_name: employee.display_name,
      balance: employee.balance.toString(),
      active: employee.active,
      blacklisted: employee.committee_blacklisted,
      photo: employee.photo || null,
    });
    setShowModal(true);
  };

  const handleArchive = (employee) => {
    if (mutationKey) return;
    setArchiveTarget(employee);
  };

  const confirmArchive = async () => {
    if (!archiveTarget || mutationKey) return;
    const employee = archiveTarget;
    setMutationKey(`archive-${employee.id}`);
    try {
      const response = await axios.delete(`${API}/employees/${employee.id}`);
      toast.success(response.data.message);
      setSuccessMessage(`${employee.display_name} archived`);
      await loadEmployees(false);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to archive employee");
    } finally {
      setMutationKey("");
      setArchiveTarget(null);
    }
  };

  const handleRestoreEmployee = async (employee) => {
    if (mutationKey) return;
    setMutationKey(`restore-${employee.id}`);
    try {
      await axios.put(`${API}/employees/${employee.id}`, { active: true });
      toast.success(`${employee.display_name} restored to ordering`);
      setSuccessMessage(`${employee.display_name} restored`);
      await loadEmployees(false);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to restore employee");
    } finally {
      setMutationKey("");
    }
  };

  const handlePermanentDelete = (employee) => {
    if (mutationKey) return;
    setPermanentTarget(employee);
  };

  const continuePermanentDelete = () => {
    if (!permanentTarget || mutationKey) return;
    setPermanentFinalTarget(permanentTarget);
    setPermanentTarget(null);
  };

  const confirmPermanentDelete = async () => {
    if (!permanentFinalTarget || mutationKey) return;
    const employee = permanentFinalTarget;
    setMutationKey(`permanent-delete-${employee.id}`);
    try {
      const response = await axios.delete(`${API}/employees/${employee.id}/permanent`);
      toast.success(response.data.message);
      setSuccessMessage(`${employee.display_name} permanently removed`);
      await loadEmployees(false);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not permanently remove employee");
    } finally {
      setMutationKey("");
      setPermanentFinalTarget(null);
    }
  };

  const handleRemoveBlacklist = async (id) => {
    if (mutationKey) return;
    setMutationKey(`blacklist-${id}`);
    try {
      await axios.post(`${API}/employees/${id}/remove-blacklist`);
      toast.success("Blacklist removed");
      setSuccessMessage("Blacklist removed");
      await loadEmployees(false);
    } catch (error) {
      toast.error("Failed to remove blacklist");
    } finally {
      setMutationKey("");
    }
  };

  const resetForm = () => {
    setFormData({
      service_number: "",
      first_name: "",
      last_name: "",
      display_name: "",
      balance: "0",
      active: true,
      blacklisted: false,
      photo: null,
    });
  };

  const closeEmployeeForm = () => {
    if (saving) return;
    setShowModal(false);
    setEditingEmployee(null);
    resetForm();
  };

  const handlePhotoUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image too large. Max 5MB.");
      return;
    }
    try {
      const base64 = await compressImageToBase64(file, 400, 0.75);
      setFormData({ ...formData, photo: base64 });
      toast.success("Photo added");
    } catch (err) {
      toast.error("Failed to process image");
    }
  };

  const clearPhoto = () => {
    setFormData({ ...formData, photo: null });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const downloadCsvTemplate = () => {
    const csv =
      "service_number,first_name,last_name,display_name,balance,active\nEMP001,John,Doe,John D,0,true\nEMP002,Jane,Smith,Jane S,0,true\n,Sam,No-Number,Sam,0,true";
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "employees_template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvFile = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setImportResult(null);
    const reader = new FileReader();
    reader.onload = (readerEvent) => {
      try {
        const text = readerEvent.target.result;
        const rows = text.split(/\r?\n/).filter((row) => row.trim());
        if (rows.length < 2) {
          toast.error("CSV must have header and at least one row");
          return;
        }
        const headers = rows[0].split(",").map((header) => header.trim().toLowerCase());
        const parsed = [];
        for (let i = 1; i < rows.length; i++) {
          const cells = rows[i].split(",").map((cell) => cell.trim());
          const row = {};
          headers.forEach((header, index) => {
            row[header] = cells[index] || "";
          });
          if (!row.first_name && !row.last_name) continue;
          parsed.push({
            service_number: row.service_number || "",
            first_name: row.first_name || "",
            last_name: row.last_name || "",
            display_name: row.display_name || `${row.first_name} ${row.last_name}`,
            balance: parseFloat(row.balance) || 0,
            active: row.active === "false" ? false : true,
          });
        }
        setCsvPreview(parsed);
      } catch (err) {
        toast.error("Failed to parse CSV file");
      }
    };
    reader.readAsText(file);
  };

  const commitImport = async () => {
    if (!csvPreview || csvPreview.length === 0 || importing) return;
    setImporting(true);
    try {
      const response = await axios.post(`${API}/employees/bulk-import`, {
        employees: csvPreview,
      });
      setImportResult(response.data);
      const updatedEmployees = await loadEmployees(false);
      setRosterUpdateSummary({
        source: "CSV import",
        added: response.data.added,
        unchanged: response.data.skipped,
        activeCount: updatedEmployees.filter((employee) => employee.active).length,
      });
      setSuccessMessage("CSV roster import complete");
      toast.success(response.data.message);
    } catch (error) {
      toast.error("Import failed");
    } finally {
      setImporting(false);
    }
  };

  const closeImportModal = () => {
    setShowImportModal(false);
    setCsvPreview(null);
    setImportResult(null);
    if (csvInputRef.current) csvInputRef.current.value = "";
  };

  const handleMasterWorkbookFile = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setMasterWorkbookFile(file);
    setMasterWorkbookPreview(null);
    setMasterImportResult(null);
    setMasterPreviewLoading(true);
    const formData = new FormData();
    formData.append("file", file);
    try {
      const response = await axios.post(`${API}/employees/import-master-preview`, formData);
      setMasterWorkbookPreview(response.data);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not read the Master workbook");
      setMasterWorkbookFile(null);
      if (masterWorkbookInputRef.current) masterWorkbookInputRef.current.value = "";
    } finally {
      setMasterPreviewLoading(false);
    }
  };

  const commitMasterWorkbookImport = async () => {
    const previewableCount = Number(masterWorkbookPreview?.new_count || 0) + Number(masterWorkbookPreview?.already_exists_count || 0);
    if (!masterWorkbookFile || !masterWorkbookPreview || previewableCount === 0 || masterImporting) return;
    setMasterImporting(true);
    const formData = new FormData();
    formData.append("file", masterWorkbookFile);
    try {
      const response = await axios.post(`${API}/employees/import-master`, formData);
      setMasterImportResult(response.data);
      const updatedEmployees = await loadEmployees(false);
      setRosterUpdateSummary({
        source: "Joe Bill Manager import",
        added: response.data.added,
        unchanged: masterWorkbookPreview?.already_exists_count || 0,
        activeCount: updatedEmployees.filter((employee) => employee.active).length,
      });
      setSuccessMessage("Joe Bill Manager import complete");
      toast.success(response.data.message);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Master workbook import failed");
    } finally {
      setMasterImporting(false);
    }
  };

  const closeMasterImportModal = () => {
    setShowMasterImportModal(false);
    setMasterWorkbookFile(null);
    setMasterWorkbookPreview(null);
    setMasterImportResult(null);
    setMasterPreviewLoading(false);
    if (masterWorkbookInputRef.current) masterWorkbookInputRef.current.value = "";
  };

  const previewDuplicate = async () => {
    if (!duplicateSurvivorId || !duplicateId || duplicateSurvivorId === duplicateId) {
      toast.error("Choose two different employee cards first.");
      return;
    }
    setDuplicatePreviewLoading(true);
    try {
      const response = await axios.get(`${API}/employees/duplicate-preview`, { params: { survivor_id: duplicateSurvivorId, duplicate_id: duplicateId } });
      setDuplicatePreview(response.data);
    } catch (error) {
      setDuplicatePreview(null);
      toast.error(error.response?.data?.detail || "Could not compare those cards.");
    } finally {
      setDuplicatePreviewLoading(false);
    }
  };

  const confirmDuplicateMerge = async () => {
    if (!duplicatePreview || duplicateReason.trim().length < 3 || mutationKey) return;
    setMutationKey("resolve-duplicate");
    try {
      const response = await axios.post(`${API}/employees/resolve-duplicate`, {
        survivor_id: duplicateSurvivorId,
        duplicate_id: duplicateId,
        reason: duplicateReason.trim(),
      });
      toast.success(response.data.message);
      setSuccessMessage("Duplicate cards resolved");
      setDuplicatePreview(null);
      setDuplicateConfirmOpen(false);
      setDuplicateSurvivorId("");
      setDuplicateId("");
      await loadEmployees(false);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not resolve those cards.");
    } finally {
      setMutationKey("");
    }
  };

  const rosterCounts = useMemo(() => ({
    all: employees.length,
    active: employees.filter((employee) => employee.active).length,
    inactive: employees.filter((employee) => !employee.active).length,
    blacklisted: employees.filter((employee) => employee.blacklisted).length,
  }), [employees]);

  const visibleEmployees = useMemo(() => {
    const query = rosterQuery.trim().toLowerCase();
    return employees
      .filter((employee) => {
        if (rosterFilter === "active" && !employee.active) return false;
        if (rosterFilter === "inactive" && employee.active) return false;
        if (rosterFilter === "blacklisted" && !employee.blacklisted) return false;
        if (!query) return true;
        return [employee.display_name, employee.first_name, employee.last_name, employee.service_number]
          .some((value) => String(value || "").toLowerCase().includes(query));
      })
      .sort((a, b) => a.display_name.localeCompare(b.display_name, undefined, { sensitivity: "base" }));
  }, [employees, rosterFilter, rosterQuery]);

  return (
    <div className="page-scroll-root">
      <main className="mx-auto w-full max-w-[var(--surface-width)] px-4 pb-8 pt-4 sm:px-6 lg:px-8">
        <header className="mb-5 flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <Button variant="ghost" size="sm" onClick={() => navigate("/committee-dashboard")} className="-ml-3 mb-4 text-muted-foreground">
              <ArrowLeft aria-hidden="true" />
              Back to Dashboard
            </Button>
            <p className="mb-1 text-xs font-bold uppercase tracking-[0.16em] text-primary">Committee roster</p>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-app-h1 font-heading font-bold tracking-tight text-ink">Employee management</h1>
              <StatusBadge variant="primary">{rosterCounts.active} active employees</StatusBadge>
              {successMessage ? <StatusBadge variant="success">{successMessage}</StatusBadge> : null}
              {refreshing ? <StatusBadge variant="primary">Refreshing roster</StatusBadge> : null}
            </div>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Search the roster, review balances, and make an explicit identity choice before changing a person’s account.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap lg:justify-end">
            <Button data-testid="import-master-workbook-btn" variant="outline" onClick={() => setShowMasterImportModal(true)}>
              <FileSpreadsheet aria-hidden="true" />
              Import Joe Bill Manager
            </Button>
            <Button data-testid="import-csv-btn" variant="outline" onClick={() => setShowImportModal(true)} className="text-primary">
              <FileUp aria-hidden="true" />
              Import CSV
            </Button>
            <Button data-testid="add-employee-btn" onClick={() => { setEditingEmployee(null); resetForm(); setShowModal(true); }}>
              <Plus aria-hidden="true" />
              Add employee
            </Button>
          </div>
        </header>

        {rosterUpdateSummary ? (
          <section className="mb-5 flex items-start justify-between gap-4 rounded-panel border border-success/25 bg-success/5 p-4" role="status" aria-live="polite">
            <div>
              <div className="flex flex-wrap items-center gap-2"><StatusBadge variant="success">Roster updated</StatusBadge><span className="text-sm font-semibold text-ink">{rosterUpdateSummary.source}</span></div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{rosterUpdateSummary.added} added, {rosterUpdateSummary.unchanged} unchanged. The roster now has {rosterUpdateSummary.activeCount} active employees.</p>
            </div>
            <button type="button" onClick={() => setRosterUpdateSummary(null)} className="inline-flex min-h-14 min-w-14 items-center justify-center rounded-control text-muted-foreground motion-color hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2" aria-label="Dismiss roster update summary">
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </section>
        ) : null}

        <section className="sticky top-0 z-sticky -mx-4 mb-5 border-b border-border bg-canvas/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8" aria-label="Roster filters">
          <div className="rounded-panel border border-border bg-surface p-4 shadow-panel">
            <label className="block">
              <span className="mb-2 block text-sm font-semibold text-ink">Find an employee</span>
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input value={rosterQuery} onChange={(event) => setRosterQuery(event.target.value)} placeholder="Name or service number" type="search" className="pl-12 pr-14" />
                {rosterQuery ? <button type="button" aria-label="Clear employee search" onClick={() => setRosterQuery("")} className="absolute right-1 top-1/2 inline-flex min-h-14 min-w-14 -translate-y-1/2 items-center justify-center rounded-control text-muted-foreground motion-color hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2"><X className="h-5 w-5" aria-hidden="true" /></button> : null}
              </div>
            </label>
            <div className="mt-4 grid gap-3 border-t border-border pt-4 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center">
              <span className="text-sm font-semibold text-muted-foreground">Show</span>
              <SegmentedControl
                ariaLabel="Roster status"
                value={rosterFilter}
                onValueChange={setRosterFilter}
                options={[
                  { value: "all", label: `All ${rosterCounts.all}` },
                  { value: "active", label: `Active ${rosterCounts.active}` },
                  { value: "inactive", label: `Inactive ${rosterCounts.inactive}` },
                  { value: "blacklisted", label: `Blacklisted ${rosterCounts.blacklisted}` },
                ]}
              />
            </div>
            <p className="mt-3 text-sm text-muted-foreground">Showing {visibleEmployees.length} of {rosterCounts.all} employees, sorted alphabetically.</p>
          </div>
        </section>

        <section className="mb-5 rounded-panel border border-warning/25 bg-warning/5 p-4 shadow-panel sm:p-5" aria-labelledby="duplicate-resolution-title">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-warning/10 text-warning"><UsersRound className="h-5 w-5" aria-hidden="true" /></div>
            <div><div className="flex flex-wrap items-center gap-2"><h2 id="duplicate-resolution-title" className="text-app-h2 font-semibold text-ink">Resolve duplicate cards</h2><StatusBadge variant="warning">History-safe</StatusBadge></div><p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">Use this when a self-registered card and a Joe Bill import represent the same person. Choose the canonical Joe Bill card as the survivor; the duplicate is archived as a linked audit record.</p></div>
          </div>
          <div className="mt-5 grid gap-3 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
            <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Surviving card</span><select value={duplicateSurvivorId} onChange={(event) => { setDuplicateSurvivorId(event.target.value); setDuplicatePreview(null); }} className="touch-select w-full rounded-control border border-input bg-surface px-4 text-ink shadow-control"><option value="">Choose canonical Joe Bill card</option>{employees.filter((employee) => !employee.merged_into_employee_id).map((employee) => <option key={employee.id} value={employee.id}>{employee.display_name}</option>)}</select></label>
            <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Duplicate card to archive</span><select value={duplicateId} onChange={(event) => { setDuplicateId(event.target.value); setDuplicatePreview(null); }} className="touch-select w-full rounded-control border border-input bg-surface px-4 text-ink shadow-control"><option value="">Choose duplicate card</option>{employees.filter((employee) => !employee.merged_into_employee_id).map((employee) => <option key={employee.id} value={employee.id}>{employee.display_name}</option>)}</select></label>
            <Button type="button" variant="outline" onClick={previewDuplicate} loading={duplicatePreviewLoading} loadingLabel="Comparing">Compare cards</Button>
          </div>
          {duplicatePreview ? <div className="mt-4 rounded-control border border-warning/25 bg-surface p-4"><div className="grid gap-3 md:grid-cols-2"><div><p className="text-sm font-semibold text-muted-foreground">Survivor</p><p className="mt-1 text-lg font-semibold text-ink">{duplicatePreview.survivor.display_name}</p><p className="text-sm text-muted-foreground">Balance ${Number(duplicatePreview.survivor.balance || 0).toFixed(2)} · {duplicatePreview.survivor_summary.orders} orders</p></div><div><p className="text-sm font-semibold text-muted-foreground">Duplicate</p><p className="mt-1 text-lg font-semibold text-ink">{duplicatePreview.duplicate.display_name}</p><p className="text-sm text-muted-foreground">Balance ${Number(duplicatePreview.duplicate.balance || 0).toFixed(2)} · {duplicatePreview.duplicate_summary.orders} orders</p></div></div><p className="mt-4 text-sm leading-6 text-warning">{duplicatePreview.warning}</p><label className="mt-4 block"><span className="mb-2 block text-sm font-semibold text-ink">Audit reason</span><Input value={duplicateReason} onChange={(event) => setDuplicateReason(event.target.value)} maxLength={500} /></label><Button type="button" className="mt-4 w-full bg-warning text-warning-foreground hover:bg-warning/90" disabled={duplicateReason.trim().length < 3 || Boolean(mutationKey)} onClick={() => setDuplicateConfirmOpen(true)}>Resolve and archive duplicate</Button></div> : null}
        </section>

        {loadError && employees.length > 0 ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-panel border border-overdue/25 bg-overdue/5 p-4" role="alert">
            <p className="text-sm font-semibold text-overdue">{loadError}. The roster below may be stale.</p>
            <Button variant="outline" size="sm" onClick={() => loadEmployees(false)}>Try again</Button>
          </div>
        ) : null}

        {loading ? (
          <StatePanel variant="loading" title="Loading roster" description="Fetching employees, balances, and account statuses." />
        ) : loadError && employees.length === 0 ? (
          <StatePanel variant="error" title="Roster unavailable" description="Employees could not be loaded from the local committee service." actionLabel="Try again" onAction={() => loadEmployees(true)} />
        ) : visibleEmployees.length === 0 ? (
          <StatePanel variant="empty" title="No employees match" description="Try a different name, service number, or status view." />
        ) : (
          <section className="overflow-hidden rounded-panel border border-border bg-surface shadow-panel" aria-label="Employee roster">
            <Table containerClassName="overflow-x-auto" className="min-w-[780px]">
              <caption className="sr-only">Employee roster and account actions</caption>
              <TableHeader className="bg-muted/60">
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Service no.</TableHead>
                  <TableHead>Balance</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleEmployees.map((employee) => (
                  <TableRow key={employee.id}>
                    <TableCell>
                      <div className="flex min-w-[220px] items-center gap-3">
                        {employee.photo ? <img src={employee.photo} alt={`${employee.display_name} profile`} className="h-12 w-12 rounded-control border border-border object-cover" /> : <div className="flex h-12 w-12 items-center justify-center rounded-control border border-border bg-muted text-muted-foreground"><User className="h-5 w-5" aria-hidden="true" /></div>}
                        <div className="min-w-0"><div className="truncate font-semibold text-ink">{employee.display_name}</div><div className="truncate text-sm text-muted-foreground">{employee.first_name} {employee.last_name}</div></div>
                      </div>
                    </TableCell>
                    <TableCell className="font-medium text-ink">{employee.service_number || "—"}</TableCell>
                    <TableCell><span data-testid={`employee-balance-${employee.id}`} className={`money font-semibold ${getBalanceTone(employee)}`}>${employee.balance.toFixed(2)}</span></TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-2">
                        <StatusBadge variant={employee.active ? "success" : "neutral"}>{employee.active ? "Active" : "Inactive"}</StatusBadge>
                        {employee.blacklisted ? <StatusBadge variant="danger">Blacklisted</StatusBadge> : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-wrap justify-end gap-1">
                        {employee.blacklisted ? <Button data-testid={`remove-blacklist-${employee.id}`} variant="ghost" size="sm" disabled={Boolean(mutationKey)} loading={mutationKey === `blacklist-${employee.id}`} loadingLabel="Clearing…" onClick={() => handleRemoveBlacklist(employee.id)} className="text-success" title="Remove blacklist"><Unlock aria-hidden="true" /><span className="hidden 2xl:inline">Clear blacklist</span></Button> : null}
                        <Button data-testid={`edit-employee-${employee.id}`} variant="ghost" size="icon" disabled={Boolean(mutationKey)} onClick={() => handleEdit(employee)} aria-label={`Edit ${employee.display_name}`} title="Edit employee"><Edit aria-hidden="true" /></Button>
                        {employee.active ? <Button data-testid={`archive-employee-${employee.id}`} variant="ghost" size="icon" disabled={Boolean(mutationKey)} onClick={() => handleArchive(employee)} aria-label={`Archive ${employee.display_name}`} title="Archive employee" className="text-warning"><Archive aria-hidden="true" /></Button> : <><Button data-testid={`restore-employee-${employee.id}`} variant="ghost" size="icon" disabled={Boolean(mutationKey)} loading={mutationKey === `restore-${employee.id}`} loadingLabel="Restoring…" onClick={() => handleRestoreEmployee(employee)} aria-label={`Restore ${employee.display_name}`} title="Restore employee" className="text-success"><RotateCcw aria-hidden="true" /></Button><Button data-testid={`permanent-delete-employee-${employee.id}`} variant="ghost" size="icon" disabled={Boolean(mutationKey)} onClick={() => handlePermanentDelete(employee)} aria-label={`Permanently remove ${employee.display_name}`} title="Permanently remove archived employee" className="text-overdue"><Trash2 aria-hidden="true" /></Button></>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        )}
      </main>

      <Dialog open={showModal} onOpenChange={(open) => { if (!open) closeEmployeeForm(); }}>
        <DialogContent className="max-w-3xl overflow-hidden p-0" onInteractOutside={(event) => { if (saving) event.preventDefault(); }}>
          <div className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
            <DialogHeader className="border-b border-border px-6 pb-4 pt-6 pr-20 sm:px-8">
              <DialogTitle>{editingEmployee ? "Edit employee" : "Add employee"}</DialogTitle>
              <DialogDescription>Keep the display name exact enough for future billing matches. Service numbers are optional and never replace an explicit identity choice.</DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSubmit} className="space-y-6 px-6 py-6 sm:px-8">
              <section aria-labelledby="photo-heading">
                <div className="mb-3 flex items-baseline gap-2"><h3 id="photo-heading" className="text-sm font-semibold text-ink">Photo</h3><span className="text-sm text-muted-foreground">Optional</span></div>
                <div className="flex flex-wrap items-center gap-4">
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="group relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-control border border-border bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2" aria-label="Choose employee photo">
                    {formData.photo ? <img src={formData.photo} alt="Employee preview" className="h-full w-full object-cover" /> : <User className="h-10 w-10 text-muted-foreground" aria-hidden="true" />}
                    <span className="absolute inset-0 flex items-center justify-center bg-ink/50 text-white opacity-0 motion-opacity group-hover:opacity-100"><Upload className="h-7 w-7" aria-hidden="true" /></span>
                  </button>
                  <div className="flex flex-wrap gap-2">
                    <Button data-testid="upload-photo-btn" type="button" variant="outline" onClick={() => fileInputRef.current?.click()}><Upload aria-hidden="true" />{formData.photo ? "Change photo" : "Upload photo"}</Button>
                    {formData.photo ? <Button data-testid="remove-photo-btn" type="button" variant="ghost" onClick={clearPhoto} className="text-overdue"><X aria-hidden="true" />Remove photo</Button> : null}
                    <input ref={fileInputRef} type="file" accept="image/*" onChange={handlePhotoUpload} className="sr-only" />
                  </div>
                </div>
              </section>

              <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Service number <span className="font-normal text-muted-foreground">(optional)</span></span><Input data-testid="employee-service-number-input" type="text" value={formData.service_number} onChange={(event) => setFormData({ ...formData, service_number: event.target.value })} /></label>
              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">First name</span><Input data-testid="employee-first-name-input" type="text" required value={formData.first_name} onChange={(event) => setFormData({ ...formData, first_name: event.target.value })} /></label>
                <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Last name</span><Input data-testid="employee-last-name-input" type="text" required value={formData.last_name} onChange={(event) => setFormData({ ...formData, last_name: event.target.value })} /></label>
              </div>
              <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Display name</span><Input data-testid="employee-display-name-input" type="text" required value={formData.display_name} onChange={(event) => setFormData({ ...formData, display_name: event.target.value })} /></label>
              <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Balance</span><TouchNumberInput data-testid="employee-balance-input" required value={formData.balance} onChange={(balance) => setFormData({ ...formData, balance })} step={1} allowDecimal ariaLabel="Balance" /><span className="mt-2 block text-sm text-muted-foreground">Use the large buttons for $1 changes, or type an exact amount when cents are needed.</span></label>

              {editingEmployee ? <label htmlFor="employee-blacklist-checkbox" className="flex min-h-14 items-center gap-3 rounded-control border border-overdue/25 bg-overdue/5 px-4"><Input id="employee-blacklist-checkbox" data-testid="employee-blacklist-checkbox" type="checkbox" checked={formData.blacklisted} onChange={(event) => setFormData({ ...formData, blacklisted: event.target.checked })} disabled={editingEmployee.committee_blacklisted} className="h-6 w-6" /><span className="text-sm font-semibold text-overdue">{editingEmployee.committee_blacklisted ? "Blacklisted by committee — use Clear blacklist to remove" : "Blacklist immediately"}</span></label> : null}
              <label className="flex min-h-14 items-center gap-3 rounded-control border border-border bg-muted/40 px-4"><Input data-testid="employee-active-checkbox" type="checkbox" checked={formData.active} onChange={(event) => setFormData({ ...formData, active: event.target.checked })} className="h-6 w-6" /><span className="text-sm font-semibold text-ink">Active</span></label>

              <DialogFooter className="sticky bottom-0 -mx-6 border-t border-border bg-surface/95 px-6 pb-1 pt-4 backdrop-blur sm:-mx-8 sm:px-8">
                <Button type="button" variant="outline" onClick={closeEmployeeForm} disabled={saving}>Cancel</Button>
                <Button data-testid="save-employee-btn" type="submit" loading={saving} loadingLabel={editingEmployee ? "Updating…" : "Creating…"}>{editingEmployee ? "Update" : "Create"}</Button>
              </DialogFooter>
            </form>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showImportModal} onOpenChange={(open) => { if (!open) closeImportModal(); }}>
        <DialogContent className="max-w-4xl overflow-hidden p-0">
          <div className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
            <DialogHeader className="border-b border-border px-6 pb-4 pt-6 pr-20 sm:px-8"><DialogTitle>Bulk import employees</DialogTitle><DialogDescription>Preview a CSV before adding new roster records. Existing employees are handled by the local import endpoint.</DialogDescription></DialogHeader>
            <div className="space-y-5 px-6 py-6 sm:px-8">
              <section className="rounded-panel border border-primary/20 bg-primary/5 p-4 text-sm leading-6 text-ink">
                <p className="font-semibold">CSV format</p>
                <p className="mt-2">Required columns: <code className="rounded bg-accent px-2 py-1 text-accent-foreground">first_name</code>, <code className="rounded bg-accent px-2 py-1 text-accent-foreground">last_name</code></p>
                <p className="mt-2">Optional columns: <code className="rounded bg-accent px-2 py-1 text-accent-foreground">service_number</code>, <code className="rounded bg-accent px-2 py-1 text-accent-foreground">display_name</code>, <code className="rounded bg-accent px-2 py-1 text-accent-foreground">balance</code>, <code className="rounded bg-accent px-2 py-1 text-accent-foreground">active</code></p>
                <Button data-testid="download-csv-template-btn" variant="link" onClick={downloadCsvTemplate} className="mt-2 px-0 text-primary"><Download aria-hidden="true" />Download template</Button>
              </section>

              {!csvPreview && !importResult ? <div><span className="mb-3 block text-sm font-semibold text-ink">Select CSV file</span><Button data-testid="csv-file-select-btn" type="button" variant="outline" onClick={() => csvInputRef.current?.click()} className="h-32 w-full flex-col gap-2 border-dashed text-muted-foreground hover:border-primary hover:text-primary"><FileUp className="h-10 w-10" aria-hidden="true" /><span>Click to choose CSV file</span></Button><input ref={csvInputRef} data-testid="csv-file-input" type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="sr-only" /></div> : null}

              {csvPreview && !importResult ? <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><StatusBadge variant="primary">Preview</StatusBadge><span className="font-semibold text-ink">{csvPreview.length} employees</span></div><Button variant="link" onClick={() => { setCsvPreview(null); if (csvInputRef.current) csvInputRef.current.value = ""; }} className="px-0 text-muted-foreground">Choose different file</Button></div>
                <div className="overflow-hidden rounded-panel border border-border"><Table containerClassName="max-h-80 overflow-auto" className="min-w-[640px]"><TableHeader className="sticky top-0 z-10 bg-muted"><TableRow><TableHead>Service #</TableHead><TableHead>First name</TableHead><TableHead>Last name</TableHead><TableHead>Display name</TableHead><TableHead>Balance</TableHead></TableRow></TableHeader><TableBody>{csvPreview.map((employee, index) => <TableRow key={index}><TableCell>{employee.service_number || "—"}</TableCell><TableCell>{employee.first_name}</TableCell><TableCell>{employee.last_name}</TableCell><TableCell>{employee.display_name}</TableCell><TableCell className="money">${employee.balance.toFixed(2)}</TableCell></TableRow>)}</TableBody></Table></div>
                <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end"><Button variant="outline" onClick={closeImportModal}>Cancel</Button><Button data-testid="commit-csv-import-btn" onClick={commitImport} loading={importing} loadingLabel="Importing…">{`Import ${csvPreview.length} employees`}</Button></div>
              </div> : null}

              {importResult ? <div><section className="rounded-panel border border-success/25 bg-success/5 p-5"><StatusBadge variant="success">Import complete</StatusBadge><p className="mt-3 text-sm text-ink"><strong>Added:</strong> {importResult.added} employees</p><p className="text-sm text-ink"><strong>Skipped:</strong> {importResult.skipped} (duplicates or errors)</p></section>{importResult.errors && importResult.errors.length > 0 ? <section className="mt-4 max-h-40 overflow-y-auto rounded-panel border border-warning/25 bg-warning/5 p-4" role="alert"><h3 className="font-semibold text-ink">Errors</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">{importResult.errors.map((error, index) => <li key={index}>{error}</li>)}</ul></section> : null}<Button onClick={closeImportModal} className="mt-5 w-full">Close</Button></div> : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showMasterImportModal} onOpenChange={(open) => { if (!open) closeMasterImportModal(); }}>
        <DialogContent className="max-w-4xl overflow-hidden p-0">
          <div className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
            <DialogHeader className="border-b border-border px-6 pb-4 pt-6 pr-20 sm:px-8"><DialogTitle>Import Joe Bill Manager employees</DialogTitle><DialogDescription>Reads names from the Master workbook’s Print BILLS sheet. It does not edit the workbook.</DialogDescription></DialogHeader>
            <div className="space-y-5 px-6 py-6 sm:px-8">
              {!masterWorkbookPreview && !masterImportResult && !masterPreviewLoading ? <div><div className="mb-5 rounded-panel border border-primary/20 bg-primary/5 p-4 text-sm leading-6 text-ink">Employee names, including military ranks, are preserved exactly for matching future Print BILLS totals. This Master copy has no service numbers, so imported service-number fields will be blank.</div><Button type="button" variant="outline" onClick={() => masterWorkbookInputRef.current?.click()} className="h-36 w-full flex-col gap-2 border-dashed text-muted-foreground hover:border-primary hover:text-primary"><FileSpreadsheet className="h-10 w-10" aria-hidden="true" /><span>Choose Master .xlsx or .xlsm</span></Button><input ref={masterWorkbookInputRef} data-testid="master-workbook-file-input" type="file" accept=".xlsx,.xlsm" onChange={handleMasterWorkbookFile} className="sr-only" /></div> : null}
              {masterPreviewLoading ? <StatePanel variant="loading" title="Reading workbook" description="Preparing the Print BILLS preview. The workbook remains unchanged." /> : null}
              {masterWorkbookPreview && !masterImportResult ? <div>
                <section className="rounded-panel border border-primary/20 bg-primary/5 p-4 text-ink"><div className="font-semibold">{masterWorkbookFile?.name}</div><div className="mt-2 text-sm">Source sheet: <strong>{masterWorkbookPreview.source_sheet}</strong> · {masterWorkbookPreview.new_count} new · {masterWorkbookPreview.already_exists_count} already in JoeRoom</div></section>
                {masterWorkbookPreview.duplicate_names?.length > 0 ? <div className="mt-4 rounded-panel border border-warning/25 bg-warning/5 p-4 text-sm text-ink"><strong>Duplicates in Master:</strong> {masterWorkbookPreview.duplicate_names.join(", ")}. They will not be imported.</div> : null}
                <div className="mt-4 overflow-hidden rounded-panel border border-border"><Table containerClassName="max-h-80 overflow-auto" className="min-w-[680px]"><TableHeader className="sticky top-0 z-10 bg-muted"><TableRow><TableHead>Master display name</TableHead><TableHead>First name</TableHead><TableHead>Last name</TableHead><TableHead>Action</TableHead></TableRow></TableHeader><TableBody>{masterWorkbookPreview.employees.map((employee) => { const action = employee.status === "new" ? "Add" : employee.status === "potential_duplicate" ? "Update canonical" : employee.status === "ambiguous_duplicate" ? "Resolve first" : "Refresh"; return <TableRow key={employee.display_name}><TableCell className="font-medium">{employee.display_name}</TableCell><TableCell>{employee.first_name}</TableCell><TableCell>{employee.last_name}</TableCell><TableCell><StatusBadge variant={employee.status === "new" ? "success" : employee.status === "ambiguous_duplicate" ? "warning" : "neutral"}>{action}</StatusBadge></TableCell></TableRow>; })}</TableBody></Table></div>
                <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end"><Button variant="outline" onClick={closeMasterImportModal}>Cancel</Button><Button data-testid="commit-master-workbook-import-btn" onClick={commitMasterWorkbookImport} disabled={!((Number(masterWorkbookPreview.new_count) || 0) + (Number(masterWorkbookPreview.already_exists_count) || 0))} loading={masterImporting} loadingLabel="Importing…">{`Import or refresh ${((Number(masterWorkbookPreview.new_count) || 0) + (Number(masterWorkbookPreview.already_exists_count) || 0))} employees`}</Button></div>
              </div> : null}
              {masterImportResult ? <div><section className="rounded-panel border border-success/25 bg-success/5 p-5"><StatusBadge variant="success">Employee import complete</StatusBadge><p className="mt-3 text-sm text-ink"><strong>Added:</strong> {masterImportResult.added} employees</p><p className="text-sm text-ink"><strong>Skipped:</strong> {masterImportResult.skipped}</p></section><Button onClick={closeMasterImportModal} className="mt-5 w-full">Close</Button></div> : null}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <EmployeeConfirmation open={Boolean(archiveTarget)} title={archiveTarget ? `Archive ${archiveTarget.display_name}?` : "Archive employee"} description="They will be hidden from ordering, but their history will be kept and they can be restored later." actionLabel="Archive employee" busy={Boolean(mutationKey)} onOpenChange={(open) => { if (!open && !mutationKey) setArchiveTarget(null); }} onConfirm={confirmArchive} />
      <EmployeeConfirmation open={Boolean(permanentTarget)} title={permanentTarget ? `Permanently remove ${permanentTarget.display_name}?` : "Remove employee"} description="This cannot be undone." actionLabel="Continue" busy={Boolean(mutationKey)} onOpenChange={(open) => { if (!open && !mutationKey) setPermanentTarget(null); }} onConfirm={continuePermanentDelete} destructive />
      <EmployeeConfirmation open={Boolean(permanentFinalTarget)} title={permanentFinalTarget ? `Final check: remove ${permanentFinalTarget.display_name} from JoeRoom permanently?` : "Remove employee permanently"} description="This removes the archived employee permanently and cannot be reversed." actionLabel="Remove permanently" busy={Boolean(mutationKey)} onOpenChange={(open) => { if (!open && !mutationKey) setPermanentFinalTarget(null); }} onConfirm={confirmPermanentDelete} destructive />
      <EmployeeConfirmation open={duplicateConfirmOpen} title="Resolve these duplicate cards?" description="The selected Joe Bill card will stay active. The other card will be archived as merged, current unexported charges will be linked to the survivor, and frozen history will remain unchanged." actionLabel="Resolve duplicate" busy={Boolean(mutationKey)} onOpenChange={(open) => { if (!open && !mutationKey) setDuplicateConfirmOpen(false); }} onConfirm={confirmDuplicateMerge} />
    </div>
  );
};

export default EmployeeManagement;
