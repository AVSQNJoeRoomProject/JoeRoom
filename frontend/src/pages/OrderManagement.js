import React, { useEffect, useRef, useState, useCallback } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Edit, Minus, Plus, ShoppingBag, Trash2, User, X } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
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
import SearchableSelect from "../components/ui/SearchableSelect";
import SegmentedControl from "../components/ui/SegmentedControl";
import StatePanel from "../components/ui/StatePanel";
import StatusBadge from "../components/ui/StatusBadge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../components/ui/table";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8000";
const API = `${BACKEND_URL}/api`;

const SearchableSelectWithTestId = ({ testId, "data-testid": dataTestId, ...props }) => {
  const rootRef = useRef(null);
  const resolvedTestId = testId || dataTestId;

  useEffect(() => {
    const trigger = rootRef.current?.querySelector('button[aria-haspopup="dialog"]');
    if (trigger && resolvedTestId) {
      trigger.setAttribute("data-testid", resolvedTestId);
      rootRef.current?.removeAttribute("data-testid");
    }
  }, [props.open, props.options, props.value, resolvedTestId]);

  return <SearchableSelect ref={rootRef} data-testid={resolvedTestId} {...props} />;
};

const OrderConfirmation = ({ open, busy, onOpenChange, onConfirm }) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent className="max-w-xl">
      <AlertDialogHeader>
        <AlertDialogTitle>Delete this order?</AlertDialogTitle>
        <AlertDialogDescription>This will refund the balance and restore inventory.</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
        <AlertDialogAction onClick={onConfirm} disabled={busy} className="bg-overdue text-overdue-foreground hover:bg-overdue/90">
          {busy ? "Deleting…" : "Delete order"}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

const FilterLabel = ({ children, ...props }) => <span {...props}>{children}</span>;

const OrderManagement = () => {
  const [orders, setOrders] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState("unexported");
  const [editingOrder, setEditingOrder] = useState(null);
  const [editedItems, setEditedItems] = useState([]);
  const [editedEmployeeId, setEditedEmployeeId] = useState("");
  const [showAddItem, setShowAddItem] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const navigate = useNavigate();

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const params = filter === "unexported" ? "?exported=false" : filter === "exported" ? "?exported=true" : "";
      const [ordersRes, employeesRes, menuRes] = await Promise.all([
        axios.get(`${API}/orders${params}`),
        axios.get(`${API}/employees`),
        axios.get(`${API}/menu-items`),
      ]);
      setOrders(ordersRes.data);
      setEmployees(employeesRes.data);
      setMenuItems(menuRes.data);
    } catch (error) {
      setLoadError("Failed to load orders");
      toast.error("Failed to load orders");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleDelete = (orderId) => {
    if (deleting) return;
    setDeleteTarget(orders.find((order) => order.id === orderId) || { id: orderId });
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await axios.delete(`${API}/orders/${deleteTarget.id}`);
      toast.success("Order deleted successfully");
      setSuccessMessage("Order deleted and inventory restored");
      setDeleteTarget(null);
      await loadData();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to delete order");
    } finally {
      setDeleting(false);
    }
  };

  const openEditModal = (order) => {
    setEditingOrder(order);
    setEditedEmployeeId(order.employee_id);
    setEditedItems(order.items.map((item) => ({ ...item })));
    setShowAddItem(false);
  };

  const updateItemQuantity = (index, delta) => {
    const newItems = [...editedItems];
    newItems[index].quantity = Math.max(1, newItems[index].quantity + delta);
    setEditedItems(newItems);
  };

  const removeItem = (index) => {
    setEditedItems(editedItems.filter((_, itemIndex) => itemIndex !== index));
  };

  const addNewItem = (menuItem) => {
    const existing = editedItems.findIndex((item) => item.menu_item_id === menuItem.id);
    if (existing >= 0) {
      updateItemQuantity(existing, 1);
    } else {
      setEditedItems([...editedItems, {
        menu_item_id: menuItem.id,
        menu_item_name: menuItem.name,
        quantity: 1,
        price_at_time: menuItem.price,
      }]);
    }
    setShowAddItem(false);
  };

  const saveEdit = async () => {
    if (editedItems.length === 0) {
      toast.error("Order must have at least one item");
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      await axios.put(`${API}/orders/${editingOrder.id}`, {
        employee_id: editedEmployeeId,
        items: editedItems.map((item) => ({ menu_item_id: item.menu_item_id, quantity: item.quantity })),
      });
      toast.success("Order updated successfully");
      setSuccessMessage("Order updated");
      setEditingOrder(null);
      loadData();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Failed to update order");
    } finally {
      setSaving(false);
    }
  };

  const totalAmount = editedItems.reduce((sum, item) => sum + item.price_at_time * item.quantity, 0);
  const activeMenuItems = menuItems.filter((item) => item.active);

  return (
    <div className="page-scroll-root">
      <main className="mx-auto w-full max-w-[var(--surface-width)] px-4 pb-8 pt-4 sm:px-6 lg:px-8">
        <header className="mb-5 flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <Button variant="ghost" size="sm" onClick={() => navigate("/committee-dashboard")} className="-ml-3 mb-4 text-muted-foreground">
              <ArrowLeft aria-hidden="true" />
              Back to Dashboard
            </Button>
            <p className="mb-1 text-xs font-bold uppercase tracking-[0.16em] text-primary">Committee operations</p>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-app-h1 font-heading font-bold tracking-tight text-ink">Order management</h1>
              {successMessage ? <StatusBadge variant="success">{successMessage}</StatusBadge> : null}
            </div>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Review current orders, correct the employee or line items, and remove accidental orders only after confirmation.</p>
          </div>
          <div className="flex items-center gap-3 rounded-panel border border-border bg-surface px-4 py-3 shadow-panel"><ShoppingBag className="h-5 w-5 text-primary" aria-hidden="true" /><span className="text-sm font-semibold text-muted-foreground">{orders.length} orders in this view</span></div>
        </header>

        <section className="sticky top-0 z-sticky -mx-4 mb-5 border-b border-border bg-canvas/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8" aria-label="Order filters">
          <div className="rounded-panel border border-border bg-surface p-4 shadow-panel">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-muted-foreground"><ShoppingBag className="h-4 w-4" aria-hidden="true" />Order view</div>
            <SegmentedControl
              ariaLabel="Order view"
              value={filter}
              onValueChange={setFilter}
              options={[
                { value: "unexported", label: <FilterLabel data-testid="filter-unexported">Current Period ({orders.filter((order) => !order.exported).length})</FilterLabel> },
                { value: "exported", label: <FilterLabel data-testid="filter-exported">Exported</FilterLabel> },
                { value: "all", label: <FilterLabel data-testid="filter-all">All Orders</FilterLabel> },
              ]}
            />
          </div>
        </section>

        {loadError && orders.length > 0 ? <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-panel border border-overdue/25 bg-overdue/5 p-4" role="alert"><p className="text-sm font-semibold text-overdue">{loadError}. The list below may be stale.</p><Button variant="outline" size="sm" onClick={loadData}>Try again</Button></div> : null}

        {loading ? (
          <StatePanel variant="loading" title="Loading orders" description="Fetching orders, employee names, and active catalog items." />
        ) : loadError && orders.length === 0 ? (
          <StatePanel variant="error" title="Orders unavailable" description="Orders could not be loaded from the local committee service." actionLabel="Try again" onAction={loadData} />
        ) : orders.length === 0 ? (
          <StatePanel variant="empty" title="No orders found" description="There are no orders in this view." />
        ) : (
          <section className="space-y-3" aria-label="Orders">
            {orders.map((order) => (
              <article key={order.id} data-testid={`order-card-${order.id}`} className="rounded-panel border border-border bg-surface p-4 shadow-panel motion-standard hover:border-primary/45 hover:shadow-floating sm:p-5">
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex min-w-0 items-center gap-2"><span className="flex h-10 w-10 items-center justify-center rounded-control bg-primary/10 text-primary"><User className="h-5 w-5" aria-hidden="true" /></span><span className="truncate text-app-h3 font-heading font-bold text-ink">{order.employee_name}</span></div>
                      {order.exported ? <StatusBadge variant="neutral">EXPORTED</StatusBadge> : <StatusBadge variant="primary">CURRENT</StatusBadge>}
                    </div>
                    <p className="mt-2 text-sm text-muted-foreground">{format(new Date(order.order_date), "MMM d, yyyy • h:mm a")}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 lg:justify-end">
                    <div className="money text-2xl font-bold text-primary">${order.total_amount.toFixed(2)}</div>
                    {!order.exported ? <div className="flex flex-wrap gap-2"><Button data-testid={`edit-order-${order.id}`} variant="outline" size="sm" onClick={() => openEditModal(order)}><Edit aria-hidden="true" />Edit</Button><Button data-testid={`delete-order-${order.id}`} variant="destructive" size="sm" disabled={deleting} loading={deleting && deleteTarget?.id === order.id} loadingLabel="Deleting…" onClick={() => handleDelete(order.id)}><Trash2 aria-hidden="true" />Delete</Button></div> : null}
                  </div>
                </div>

                <div className="mt-4 overflow-hidden rounded-control border border-border"><Table className="min-w-[520px]"><caption className="sr-only">Line items for {order.employee_name}</caption><TableHeader className="bg-muted/60"><TableRow><TableHead>Item</TableHead><TableHead className="text-right">Line total</TableHead></TableRow></TableHeader><TableBody>{order.items.map((item, index) => <TableRow key={index}><TableCell className="font-medium text-ink">{item.quantity}× {item.menu_item_name}<span className="ml-2 text-sm font-normal text-muted-foreground">${item.price_at_time.toFixed(2)} each</span></TableCell><TableCell className="money text-right font-semibold text-ink">${(item.price_at_time * item.quantity).toFixed(2)}</TableCell></TableRow>)}</TableBody></Table></div>
              </article>
            ))}
          </section>
        )}
      </main>

      <Dialog open={Boolean(editingOrder)} onOpenChange={(open) => { if (!open && !saving) { setEditingOrder(null); setShowAddItem(false); } }}>
        <DialogContent className="max-w-3xl overflow-hidden p-0" onInteractOutside={(event) => { if (saving) event.preventDefault(); }}>
          <div className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
            <DialogHeader className="border-b border-border px-6 pb-4 pt-6 pr-20 sm:px-8"><DialogTitle>Edit order</DialogTitle><DialogDescription>Change the employee or line items. Saving uses the same order update operation and recalculates the total.</DialogDescription></DialogHeader>
            <div className="space-y-6 px-6 py-6 sm:px-8">
              <SearchableSelectWithTestId
                data-testid="edit-order-employee-select"
                label="Assign to employee"
                value={editedEmployeeId == null ? "" : String(editedEmployeeId)}
                onValueChange={setEditedEmployeeId}
                options={employees}
                getOptionValue={(employee) => String(employee.id)}
                getOptionLabel={(employee) => `${employee.display_name} (${employee.service_number})`}
                getOptionKeywords={(employee) => `${employee.display_name} ${employee.service_number} ${employee.first_name} ${employee.last_name}`}
                placeholder="Choose an employee"
                searchPlaceholder="Search employees"
                emptyMessage="No employees match this search."
              />

              <section aria-labelledby="order-items-heading">
                <div className="mb-3 flex flex-wrap items-end justify-between gap-3"><div><h3 id="order-items-heading" className="text-app-h3 font-heading font-bold text-ink">Items</h3><p className="mt-1 text-sm text-muted-foreground">Adjust quantity or add another active catalog item.</p></div><SearchableSelectWithTestId data-testid="add-item-to-order-btn" label="Add item" value="" onValueChange={(value) => { const item = activeMenuItems.find((menuItem) => String(menuItem.id) === String(value)); if (item) addNewItem(item); }} open={showAddItem} onOpenChange={setShowAddItem} options={activeMenuItems} getOptionValue={(item) => String(item.id)} getOptionLabel={(item) => `${item.name} · $${item.price.toFixed(2)}`} getOptionKeywords={(item) => `${item.name} ${item.category}`} placeholder="Add active item" searchPlaceholder="Search active menu items" emptyMessage="No active menu items found." triggerClassName="w-auto min-w-[12rem]" /></div>

                <div className="space-y-2">
                  {editedItems.map((item, index) => (
                    <div key={index} className="grid gap-3 rounded-control border border-border bg-muted/40 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                      <div className="min-w-0"><div className="truncate font-semibold text-ink">{item.menu_item_name}</div><div className="money text-sm text-muted-foreground">${item.price_at_time.toFixed(2)} each</div></div>
                      <div className="flex items-center justify-end gap-2"><Button type="button" variant="outline" size="icon" onClick={() => updateItemQuantity(index, -1)} aria-label={`Decrease ${item.menu_item_name}`}><Minus aria-hidden="true" /></Button><span className="money min-w-10 text-center text-lg font-bold text-ink" aria-label={`${item.quantity} items`}>{item.quantity}</span><Button type="button" variant="outline" size="icon" onClick={() => updateItemQuantity(index, 1)} aria-label={`Increase ${item.menu_item_name}`}><Plus aria-hidden="true" /></Button><Button type="button" variant="ghost" size="icon" onClick={() => removeItem(index)} aria-label={`Remove ${item.menu_item_name}`} className="text-overdue"><X aria-hidden="true" /></Button></div>
                    </div>
                  ))}
                </div>
              </section>

              <div className="flex items-center justify-between gap-4 rounded-panel border border-primary/20 bg-primary/5 p-4"><span className="text-sm font-semibold text-muted-foreground">New total</span><span className="money text-2xl font-bold text-primary">${totalAmount.toFixed(2)}</span></div>
              <DialogFooter className="sticky bottom-0 -mx-6 border-t border-border bg-surface/95 px-6 pb-1 pt-4 backdrop-blur sm:-mx-8 sm:px-8"><Button type="button" variant="outline" onClick={() => { if (!saving) { setEditingOrder(null); setShowAddItem(false); } }} disabled={saving}>Cancel</Button><Button data-testid="save-edit-order-btn" onClick={saveEdit} loading={saving} loadingLabel="Saving…">Save changes</Button></DialogFooter>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <OrderConfirmation open={Boolean(deleteTarget)} busy={deleting} onOpenChange={(open) => { if (!open && !deleting) setDeleteTarget(null); }} onConfirm={confirmDelete} />
    </div>
  );
};

export default OrderManagement;
