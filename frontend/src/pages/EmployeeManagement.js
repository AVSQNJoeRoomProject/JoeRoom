import React, { useState, useEffect, useMemo, useRef } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Plus,
  Edit,
  Unlock,
  Upload,
  User,
  X,
  FileUp,
  FileSpreadsheet,
  Download,
  Search,
  UsersRound,
  Archive,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { compressImageToBase64 } from "../utils/imageUtils";
import TouchNumberInput from "../components/ui/TouchNumberInput";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const EmployeeManagement = () => {
  const [employees, setEmployees] = useState([]);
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
  const [rosterQuery, setRosterQuery] = useState("");
  const [rosterFilter, setRosterFilter] = useState("all");
  const [rosterUpdateSummary, setRosterUpdateSummary] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    loadEmployees();
  }, []);

  const loadEmployees = async () => {
    try {
      const response = await axios.get(`${API}/employees`);
      setEmployees(response.data);
      return response.data;
    } catch (error) {
      toast.error("Failed to load employees");
      return [];
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const data = {
        ...formData,
        balance: parseFloat(formData.balance),
      };

      if (!editingEmployee) delete data.blacklisted;

      if (editingEmployee) {
        await axios.put(`${API}/employees/${editingEmployee.id}`, data);
        toast.success("Employee updated");
      } else {
        await axios.post(`${API}/employees`, data);
        toast.success("Employee created");
      }

      setShowModal(false);
      setEditingEmployee(null);
      resetForm();
      await loadEmployees();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Operation failed");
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

  const handleArchive = async (employee) => {
    if (!window.confirm(`Archive ${employee.display_name}? They will be hidden from ordering, but their history will be kept and they can be restored later.`))
      return;
    try {
      const response = await axios.delete(`${API}/employees/${employee.id}`);
      toast.success(response.data.message);
      await loadEmployees();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to archive employee");
    }
  };

  const handleRestoreEmployee = async (employee) => {
    try {
      await axios.put(`${API}/employees/${employee.id}`, { active: true });
      toast.success(`${employee.display_name} restored to ordering`);
      await loadEmployees();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to restore employee");
    }
  };

  const handlePermanentDelete = async (employee) => {
    if (!window.confirm(`Permanently remove ${employee.display_name}? This cannot be undone.`)) return;
    if (!window.confirm(`Final check: remove ${employee.display_name} from JoeRoom permanently?`)) return;
    try {
      const response = await axios.delete(`${API}/employees/${employee.id}/permanent`);
      toast.success(response.data.message);
      await loadEmployees();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not permanently remove employee");
    }
  };

  const handleRemoveBlacklist = async (id) => {
    try {
      await axios.post(`${API}/employees/${id}/remove-blacklist`);
      toast.success("Blacklist removed");
      await loadEmployees();
    } catch (error) {
      toast.error("Failed to remove blacklist");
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

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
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

  const handleCsvFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportResult(null);
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target.result;
        const rows = text.split(/\r?\n/).filter((r) => r.trim());
        if (rows.length < 2) {
          toast.error("CSV must have header and at least one row");
          return;
        }
        const headers = rows[0].split(",").map((h) => h.trim().toLowerCase());
        const parsed = [];
        for (let i = 1; i < rows.length; i++) {
          const cells = rows[i].split(",").map((c) => c.trim());
          const row = {};
          headers.forEach((h, idx) => {
            row[h] = cells[idx] || "";
          });
          if (!row.first_name && !row.last_name) continue;
          parsed.push({
            service_number: row.service_number || "",
            first_name: row.first_name || "",
            last_name: row.last_name || "",
            display_name:
              row.display_name || `${row.first_name} ${row.last_name}`,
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
    if (!csvPreview || csvPreview.length === 0) return;
    setImporting(true);
    try {
      const response = await axios.post(`${API}/employees/bulk-import`, {
        employees: csvPreview,
      });
      setImportResult(response.data);
      const updatedEmployees = await loadEmployees();
      setRosterUpdateSummary({
        source: "CSV import",
        added: response.data.added,
        unchanged: response.data.skipped,
        activeCount: updatedEmployees.filter((employee) => employee.active).length,
      });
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
    const formData = new FormData();
    formData.append("file", file);
    try {
      const response = await axios.post(`${API}/employees/import-master-preview`, formData);
      setMasterWorkbookPreview(response.data);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not read the Master workbook");
      setMasterWorkbookFile(null);
      if (masterWorkbookInputRef.current) masterWorkbookInputRef.current.value = "";
    }
  };

  const commitMasterWorkbookImport = async () => {
    if (!masterWorkbookFile || !masterWorkbookPreview?.new_count) return;
    setMasterImporting(true);
    const formData = new FormData();
    formData.append("file", masterWorkbookFile);
    try {
      const response = await axios.post(`${API}/employees/import-master`, formData);
      setMasterImportResult(response.data);
      const updatedEmployees = await loadEmployees();
      setRosterUpdateSummary({
        source: "Joe Bill Manager import",
        added: response.data.added,
        unchanged: masterWorkbookPreview?.already_exists_count || 0,
        activeCount: updatedEmployees.filter((employee) => employee.active).length,
      });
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
    if (masterWorkbookInputRef.current) masterWorkbookInputRef.current.value = "";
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
    <div className="h-dvh overflow-y-auto overscroll-contain bg-slate-50 p-4 sm:p-8 [touch-action:pan-y]">
      <div className="max-w-7xl mx-auto">
        <button
          onClick={() => navigate("/committee-dashboard")}
          className="mb-6 flex items-center gap-2 text-slate-600 hover:text-slate-900 text-lg font-semibold"
        >
          <ArrowLeft className="w-6 h-6" />
          Back to Dashboard
        </button>

        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 sm:text-5xl" style={{ fontFamily: "Outfit" }}>Employee Management</h1>
            <p className="mt-2 text-slate-600">Search, maintain, and update the Joe Room roster. Unused archived test cards can be removed permanently.</p>
          </div>
          <div className="rounded-2xl bg-emerald-100 px-4 py-3 text-emerald-900"><span className="text-2xl font-bold">{rosterCounts.active}</span><span className="ml-2 text-sm font-semibold">active employees</span></div>
        </div>

        <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700"><UsersRound className="h-5 w-5" /></div>
              <div><h2 className="font-bold text-slate-900">Roster actions</h2><p className="mt-1 text-sm text-slate-600">Use Joe Bill Manager for the full roster; CSV is for custom bulk changes.</p></div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <button data-testid="import-master-workbook-btn" onClick={() => setShowMasterImportModal(true)} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 font-semibold text-white transition hover:bg-indigo-700 active:scale-95"><FileSpreadsheet className="h-5 w-5" />Import Joe Bill Manager</button>
              <button data-testid="import-csv-btn" onClick={() => setShowImportModal(true)} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 font-semibold text-blue-800 transition hover:bg-blue-100 active:scale-95"><FileUp className="h-5 w-5" />Import CSV</button>
              <button data-testid="add-employee-btn" onClick={() => { setEditingEmployee(null); resetForm(); setShowModal(true); }} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 font-semibold text-white transition hover:bg-emerald-700 active:scale-95"><Plus className="h-5 w-5" />Add employee</button>
            </div>
          </div>
        </section>

        {rosterUpdateSummary && (
          <section className="mb-5 flex items-start justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
            <div><h2 className="font-bold">Roster updated</h2><p className="mt-1 text-sm">{rosterUpdateSummary.source}: {rosterUpdateSummary.added} added, {rosterUpdateSummary.unchanged} unchanged. The roster now has {rosterUpdateSummary.activeCount} active employees.</p></div>
            <button type="button" onClick={() => setRosterUpdateSummary(null)} className="rounded-lg p-1 text-emerald-800 hover:bg-emerald-100" aria-label="Dismiss roster update summary"><X className="h-5 w-5" /></button>
          </section>
        )}

        <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative min-w-0 flex-1 lg:max-w-xl"><Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" /><input value={rosterQuery} onChange={(event) => setRosterQuery(event.target.value)} placeholder="Search name, rank, or service number" className="h-12 w-full rounded-xl border border-slate-300 bg-white pl-11 pr-12 outline-none transition focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100" />{rosterQuery && <button type="button" aria-label="Clear employee search" onClick={() => setRosterQuery("")} className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"><X className="h-5 w-5" /></button>}</div>
            <div className="flex flex-wrap gap-2">
              {[['all', `All ${rosterCounts.all}`], ['active', `Active ${rosterCounts.active}`], ['inactive', `Inactive ${rosterCounts.inactive}`], ['blacklisted', `Blacklisted ${rosterCounts.blacklisted}`]].map(([filter, label]) => <button key={filter} type="button" onClick={() => setRosterFilter(filter)} className={`rounded-full px-3 py-2 text-sm font-semibold transition ${rosterFilter === filter ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>{label}</button>)}
            </div>
          </div>
          <p className="mt-3 text-sm text-slate-500">Showing {visibleEmployees.length} of {rosterCounts.all} employees, sorted alphabetically.</p>
        </section>

        <div className="space-y-3 md:hidden">
          {visibleEmployees.map((employee) => (
            <div key={employee.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-3">
                {employee.photo ? <img src={employee.photo} alt={employee.display_name} className="h-12 w-12 rounded-full border-2 border-slate-200 object-cover" /> : <div className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-slate-200 bg-slate-100"><User className="h-6 w-6 text-slate-400" /></div>}
                <div className="min-w-0 flex-1"><div className="truncate font-bold text-slate-900">{employee.display_name}</div><div className="text-sm text-slate-500">{employee.service_number} · {employee.first_name} {employee.last_name}</div></div>
              </div>
              <div className="mt-3 flex items-center justify-between"><span className={`font-bold ${employee.balance > 50 ? "text-red-600" : "text-slate-900"}`}>${employee.balance.toFixed(2)}</span><div className="flex gap-1"><span className={`rounded-full px-3 py-1 text-sm font-medium ${employee.active ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>{employee.active ? "Active" : "Inactive"}</span>{employee.blacklisted && <span className="rounded-full bg-red-100 px-3 py-1 text-sm font-medium text-red-700">Blacklisted</span>}</div></div>
              <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">{employee.blacklisted && <button data-testid={`remove-blacklist-${employee.id}`} onClick={() => handleRemoveBlacklist(employee.id)} className="flex h-10 items-center gap-2 rounded-lg px-3 text-green-600 hover:bg-green-100"><Unlock className="h-5 w-5" />Clear blacklist</button>}<button data-testid={`edit-employee-${employee.id}`} onClick={() => handleEdit(employee)} className="flex h-10 items-center gap-2 rounded-lg px-3 text-blue-600 hover:bg-blue-100"><Edit className="h-5 w-5" />Edit</button>{employee.active ? <button data-testid={`archive-employee-${employee.id}`} onClick={() => handleArchive(employee)} className="flex h-10 items-center gap-2 rounded-lg px-3 text-amber-700 hover:bg-amber-100"><Archive className="h-5 w-5" />Archive</button> : <><button data-testid={`restore-employee-${employee.id}`} onClick={() => handleRestoreEmployee(employee)} className="flex h-10 items-center gap-2 rounded-lg px-3 text-emerald-700 hover:bg-emerald-100"><RotateCcw className="h-5 w-5" />Restore</button><button data-testid={`permanent-delete-employee-${employee.id}`} onClick={() => handlePermanentDelete(employee)} className="flex h-10 items-center gap-2 rounded-lg px-3 text-red-700 hover:bg-red-100"><Trash2 className="h-5 w-5" />Remove</button></>}</div>
            </div>
          ))}
        </div>
        <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:block">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">
                    Employee
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">
                    Service No.
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">
                    Balance
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">
                    Status
                  </th>
                  <th className="px-6 py-4 text-right text-sm font-bold text-slate-700 uppercase">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visibleEmployees.map((employee) => (
                  <tr key={employee.id} className="hover:bg-slate-50">
                    <td className="px-6 py-4">
                      <div className="flex min-w-[220px] items-center gap-3">
                        {employee.photo ? (
                          <img src={employee.photo} alt={employee.display_name} className="h-11 w-11 rounded-full border-2 border-slate-200 object-cover" />
                        ) : (
                          <div className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-slate-200 bg-slate-100"><User className="h-5 w-5 text-slate-400" /></div>
                        )}
                        <div className="min-w-0"><div className="truncate font-semibold text-slate-900">{employee.display_name}</div><div className="truncate text-sm text-slate-500">{employee.first_name} {employee.last_name}</div></div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-slate-900 font-medium">
                      {employee.service_number}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`font-semibold ${employee.balance > 50 ? "text-red-600" : "text-slate-900"}`}
                      >
                        ${employee.balance.toFixed(2)}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-col gap-1">
                        <span
                          className={`px-3 py-1 rounded-full text-sm font-medium ${employee.active ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}
                        >
                          {employee.active ? "Active" : "Inactive"}
                        </span>
                        {employee.blacklisted && (
                          <span className="px-3 py-1 rounded-full text-sm font-medium bg-red-100 text-red-700">
                            Blacklisted
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {employee.blacklisted && (
                          <button
                            data-testid={`remove-blacklist-${employee.id}`}
                            onClick={() => handleRemoveBlacklist(employee.id)}
                            className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-green-100 text-green-600 active:scale-95 transition-all"
                            title="Remove Blacklist"
                          >
                            <Unlock className="w-5 h-5" />
                          </button>
                        )}
                        <button
                          data-testid={`edit-employee-${employee.id}`}
                          onClick={() => handleEdit(employee)}
                          className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-blue-100 text-blue-600 active:scale-95 transition-all"
                        >
                          <Edit className="w-5 h-5" />
                        </button>
                        {employee.active ? (
                          <button data-testid={`archive-employee-${employee.id}`} onClick={() => handleArchive(employee)} className="flex h-10 items-center justify-center rounded-lg px-2 text-amber-700 transition-all hover:bg-amber-100 active:scale-95" title="Archive employee">
                            <Archive className="w-5 h-5" />
                          </button>
                        ) : (
                          <>
                            <button data-testid={`restore-employee-${employee.id}`} onClick={() => handleRestoreEmployee(employee)} className="flex h-10 items-center justify-center rounded-lg px-2 text-emerald-700 transition-all hover:bg-emerald-100 active:scale-95" title="Restore employee">
                              <RotateCcw className="w-5 h-5" />
                            </button>
                            <button data-testid={`permanent-delete-employee-${employee.id}`} onClick={() => handlePermanentDelete(employee)} className="flex h-10 items-center justify-center rounded-lg px-2 text-red-700 transition-all hover:bg-red-100 active:scale-95" title="Permanently remove archived employee">
                              <Trash2 className="w-5 h-5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-8 z-50">
          <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full p-8 max-h-[90vh] overflow-y-auto">
            <h2
              className="text-3xl font-bold text-slate-900 mb-6"
              style={{ fontFamily: "Outfit" }}
            >
              {editingEmployee ? "Edit Employee" : "Add Employee"}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Photo Upload - Optional */}
              <div>
                <label className="block text-lg font-semibold text-slate-700 mb-2">
                  Photo{" "}
                  <span className="text-sm text-slate-500 font-normal">
                    (Optional)
                  </span>
                </label>
                <div className="flex items-center gap-4">
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="group relative w-24 h-24 cursor-pointer overflow-hidden rounded-full border-2 border-slate-200 bg-slate-100 flex items-center justify-center flex-shrink-0"
                  >
                    {formData.photo ? (
                      <img
                        src={formData.photo}
                        alt="Preview"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <User className="w-10 h-10 text-slate-400" />
                    )}

                    <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                      <Upload className="w-7 h-7 text-white" />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      data-testid="upload-photo-btn"
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-12 px-6 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl active:scale-95 transition-all flex items-center gap-2"
                    >
                      <Upload className="w-5 h-5" />
                      {formData.photo ? "Change Photo" : "Upload Photo"}
                    </button>
                    {formData.photo && (
                      <button
                        data-testid="remove-photo-btn"
                        type="button"
                        onClick={clearPhoto}
                        className="h-12 px-4 bg-red-100 hover:bg-red-200 text-red-700 font-semibold rounded-xl active:scale-95 transition-all"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    )}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-lg font-semibold text-slate-700 mb-2">
                  Service Number{" "}
                  <span className="text-sm text-slate-500 font-normal">
                    (Optional)
                  </span>
                </label>
                <input
                  data-testid="employee-service-number-input"
                  type="text"
                  value={formData.service_number}
                  onChange={(e) =>
                    setFormData({ ...formData, service_number: e.target.value })
                  }
                  className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-lg font-semibold text-slate-700 mb-2">
                    First Name
                  </label>
                  <input
                    data-testid="employee-first-name-input"
                    type="text"
                    required
                    value={formData.first_name}
                    onChange={(e) =>
                      setFormData({ ...formData, first_name: e.target.value })
                    }
                    className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-lg font-semibold text-slate-700 mb-2">
                    Last Name
                  </label>
                  <input
                    data-testid="employee-last-name-input"
                    type="text"
                    required
                    value={formData.last_name}
                    onChange={(e) =>
                      setFormData({ ...formData, last_name: e.target.value })
                    }
                    className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-lg font-semibold text-slate-700 mb-2">
                  Display Name
                </label>
                <input
                  data-testid="employee-display-name-input"
                  type="text"
                  required
                  value={formData.display_name}
                  onChange={(e) =>
                    setFormData({ ...formData, display_name: e.target.value })
                  }
                  className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-lg font-semibold text-slate-700 mb-2">
                  Balance
                </label>
                <TouchNumberInput
                  data-testid="employee-balance-input"
                  required
                  value={formData.balance}
                  onChange={(balance) => setFormData({ ...formData, balance })}
                  step={1}
                  allowDecimal
                  ariaLabel="Balance"
                />
                <p className="mt-2 text-sm text-slate-500">Use the large buttons for $1 changes, or type an exact amount when cents are needed.</p>
              </div>
              {editingEmployee && (
                <div className="flex items-center gap-3 rounded-xl border-2 border-red-200 bg-red-50 p-3">
                  <input
                    data-testid="employee-blacklist-checkbox"
                    type="checkbox"
                    checked={formData.blacklisted}
                    onChange={(e) => setFormData({ ...formData, blacklisted: e.target.checked })}
                    disabled={editingEmployee.committee_blacklisted}
                    className="h-6 w-6 rounded border-2 border-red-300 disabled:opacity-70"
                  />
                  <label className="text-lg font-semibold text-red-900">{editingEmployee.committee_blacklisted ? "Blacklisted by committee — use Clear blacklist to remove" : "Blacklist immediately"}</label>
                </div>
              )}
              <div className="flex items-center gap-3">
                <input
                  data-testid="employee-active-checkbox"
                  type="checkbox"
                  checked={formData.active}
                  onChange={(e) =>
                    setFormData({ ...formData, active: e.target.checked })
                  }
                  className="w-6 h-6 rounded border-2 border-slate-300"
                />
                <label className="text-lg font-semibold text-slate-700">
                  Active
                </label>
              </div>
              <div className="flex items-center gap-4 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    setEditingEmployee(null);
                    resetForm();
                  }}
                  className="flex-1 h-14 border-2 border-slate-300 text-slate-700 font-semibold rounded-xl active:scale-95 transition-all"
                >
                  Cancel
                </button>
                <button
                  data-testid="save-employee-btn"
                  type="submit"
                  className="flex-1 h-14 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl active:scale-95 transition-all"
                >
                  {editingEmployee ? "Update" : "Create"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {showImportModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-8 z-50">
          <div className="bg-white rounded-3xl shadow-2xl max-w-3xl w-full p-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-6">
              <h2
                className="text-3xl font-bold text-slate-900"
                style={{ fontFamily: "Outfit" }}
              >
                Bulk Import Employees
              </h2>
              <button
                onClick={closeImportModal}
                className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-slate-100"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-6 text-sm text-blue-800">
              <p className="font-semibold mb-2">CSV Format:</p>
              <p className="mb-3">
                Required columns:{" "}
                <code className="bg-blue-100 px-2 py-0.5 rounded">
                  first_name
                </code>
                ,{" "}
                <code className="bg-blue-100 px-2 py-0.5 rounded">
                  last_name
                </code>
              </p>
              <p className="mb-3">
                Optional columns:{" "}
                <code className="bg-blue-100 px-2 py-0.5 rounded">
                  service_number
                </code>
                ,{" "}
                <code className="bg-blue-100 px-2 py-0.5 rounded">
                  display_name
                </code>
                ,{" "}
                <code className="bg-blue-100 px-2 py-0.5 rounded">balance</code>
                ,{" "}
                <code className="bg-blue-100 px-2 py-0.5 rounded">active</code>
              </p>
              <button
                data-testid="download-csv-template-btn"
                onClick={downloadCsvTemplate}
                className="mt-2 inline-flex items-center gap-2 text-blue-700 hover:text-blue-900 font-semibold underline"
              >
                <Download className="w-4 h-4" />
                Download Template
              </button>
            </div>

            {!csvPreview && !importResult && (
              <div>
                <label className="block text-lg font-semibold text-slate-700 mb-3">
                  Select CSV File
                </label>
                <button
                  data-testid="csv-file-select-btn"
                  onClick={() => csvInputRef.current?.click()}
                  className="w-full h-32 border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-2xl flex flex-col items-center justify-center gap-2 text-slate-600 hover:text-emerald-600 transition-all active:scale-98"
                >
                  <FileUp className="w-10 h-10" />
                  <span className="font-semibold">
                    Click to choose CSV file
                  </span>
                </button>
                <input
                  ref={csvInputRef}
                  data-testid="csv-file-input"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleCsvFile}
                  className="hidden"
                />
              </div>
            )}

            {csvPreview && !importResult && (
              <div>
                <div className="mb-4 flex items-center justify-between">
                  <div className="text-lg font-semibold text-slate-900">
                    Preview: {csvPreview.length} employees
                  </div>
                  <button
                    onClick={() => {
                      setCsvPreview(null);
                      if (csvInputRef.current) csvInputRef.current.value = "";
                    }}
                    className="text-sm text-slate-600 hover:text-slate-900 underline"
                  >
                    Choose different file
                  </button>
                </div>
                <div className="max-h-80 overflow-y-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left font-bold text-slate-700">
                          Service #
                        </th>
                        <th className="px-3 py-2 text-left font-bold text-slate-700">
                          First Name
                        </th>
                        <th className="px-3 py-2 text-left font-bold text-slate-700">
                          Last Name
                        </th>
                        <th className="px-3 py-2 text-left font-bold text-slate-700">
                          Display Name
                        </th>
                        <th className="px-3 py-2 text-left font-bold text-slate-700">
                          Balance
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {csvPreview.map((emp, idx) => (
                        <tr key={idx} className="border-t border-slate-100">
                          <td className="px-3 py-2 text-slate-700">
                            {emp.service_number || "—"}
                          </td>
                          <td className="px-3 py-2 text-slate-900">
                            {emp.first_name}
                          </td>
                          <td className="px-3 py-2 text-slate-900">
                            {emp.last_name}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {emp.display_name}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            ${emp.balance.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex gap-3 mt-6">
                  <button
                    onClick={closeImportModal}
                    className="flex-1 h-14 border-2 border-slate-300 text-slate-700 font-semibold rounded-xl active:scale-95"
                  >
                    Cancel
                  </button>
                  <button
                    data-testid="commit-csv-import-btn"
                    onClick={commitImport}
                    disabled={importing}
                    className="flex-1 h-14 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl active:scale-95 disabled:opacity-50"
                  >
                    {importing
                      ? "Importing..."
                      : `Import ${csvPreview.length} Employees`}
                  </button>
                </div>
              </div>
            )}

            {importResult && (
              <div>
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-6 mb-4">
                  <h3 className="text-xl font-bold text-emerald-900 mb-3">
                    Import Complete
                  </h3>
                  <p className="text-emerald-800">
                    <strong>Added:</strong> {importResult.added} employees
                  </p>
                  <p className="text-emerald-800">
                    <strong>Skipped:</strong> {importResult.skipped} (duplicates
                    or errors)
                  </p>
                </div>
                {importResult.errors && importResult.errors.length > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-4 max-h-40 overflow-y-auto">
                    <h4 className="font-bold text-amber-900 mb-2">Errors:</h4>
                    <ul className="text-sm text-amber-800 space-y-1">
                      {importResult.errors.map((err, idx) => (
                        <li key={idx}>• {err}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <button
                  onClick={closeImportModal}
                  className="w-full h-14 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl active:scale-95"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {showMasterImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 sm:p-8">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="mb-6 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-slate-900 sm:text-3xl" style={{ fontFamily: "Outfit" }}>
                  Import Joe Bill Manager Employees
                </h2>
                <p className="mt-1 text-sm text-slate-600">Reads names from the Master workbook’s Print BILLS sheet. It does not edit the workbook.</p>
              </div>
              <button onClick={closeMasterImportModal} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg hover:bg-slate-100">
                <X className="h-6 w-6" />
              </button>
            </div>

            {!masterWorkbookPreview && !masterImportResult && (
              <div>
                <div className="mb-5 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
                  Employee names, including military ranks, are preserved exactly for matching future Print BILLS totals. This Master copy has no service numbers, so imported service-number fields will be blank.
                </div>
                <button
                  type="button"
                  onClick={() => masterWorkbookInputRef.current?.click()}
                  className="flex h-36 w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 text-slate-600 transition-all hover:border-indigo-500 hover:text-indigo-700"
                >
                  <FileSpreadsheet className="h-10 w-10" />
                  <span className="font-semibold">Choose Master .xlsx or .xlsm</span>
                </button>
                <input
                  ref={masterWorkbookInputRef}
                  data-testid="master-workbook-file-input"
                  type="file"
                  accept=".xlsx,.xlsm"
                  onChange={handleMasterWorkbookFile}
                  className="hidden"
                />
              </div>
            )}

            {masterWorkbookPreview && !masterImportResult && (
              <div>
                <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-indigo-950">
                  <div className="font-bold">{masterWorkbookFile?.name}</div>
                  <div className="mt-1 text-sm">Source sheet: <strong>{masterWorkbookPreview.source_sheet}</strong> · {masterWorkbookPreview.new_count} new · {masterWorkbookPreview.already_exists_count} already in JoeRoom</div>
                </div>
                {masterWorkbookPreview.duplicate_names?.length > 0 && (
                  <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                    <strong>Duplicates in Master:</strong> {masterWorkbookPreview.duplicate_names.join(", ")}. They will not be imported.
                  </div>
                )}
                <div className="mt-4 max-h-80 overflow-y-auto rounded-xl border border-slate-200">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-slate-50 text-left text-slate-700">
                      <tr><th className="px-4 py-3 font-bold">Master display name</th><th className="px-4 py-3 font-bold">First name</th><th className="px-4 py-3 font-bold">Last name</th><th className="px-4 py-3 font-bold">Action</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {masterWorkbookPreview.employees.map((employee) => (
                        <tr key={employee.display_name}>
                          <td className="px-4 py-3 font-medium text-slate-900">{employee.display_name}</td>
                          <td className="px-4 py-3 text-slate-700">{employee.first_name}</td>
                          <td className="px-4 py-3 text-slate-700">{employee.last_name}</td>
                          <td className={`px-4 py-3 font-semibold ${employee.status === "new" ? "text-emerald-700" : "text-slate-500"}`}>{employee.status === "new" ? "Add" : "Skip"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row">
                  <button onClick={closeMasterImportModal} className="h-12 flex-1 rounded-xl border-2 border-slate-300 font-semibold text-slate-700">Cancel</button>
                  <button
                    data-testid="commit-master-workbook-import-btn"
                    onClick={commitMasterWorkbookImport}
                    disabled={masterImporting || !masterWorkbookPreview.new_count}
                    className="h-12 flex-1 rounded-xl bg-indigo-600 font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {masterImporting ? "Importing…" : `Import ${masterWorkbookPreview.new_count} Employees`}
                  </button>
                </div>
              </div>
            )}

            {masterImportResult && (
              <div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
                  <h3 className="text-xl font-bold">Employee import complete</h3>
                  <p className="mt-2"><strong>Added:</strong> {masterImportResult.added} employees</p>
                  <p><strong>Skipped:</strong> {masterImportResult.skipped}</p>
                </div>
                <button onClick={closeMasterImportModal} className="mt-5 h-12 w-full rounded-xl bg-emerald-600 font-semibold text-white hover:bg-emerald-700">Close</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default EmployeeManagement;
