import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Trash2, Edit, X, Plus, Minus, User } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const OrderManagement = () => {
  const [orders, setOrders] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('unexported');
  const [editingOrder, setEditingOrder] = useState(null);
  const [editedItems, setEditedItems] = useState([]);
  const [editedEmployeeId, setEditedEmployeeId] = useState('');
  const [showAddItem, setShowAddItem] = useState(false);
  const navigate = useNavigate();

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = filter === 'unexported' ? '?exported=false' : filter === 'exported' ? '?exported=true' : '';
      const [ordersRes, employeesRes, menuRes] = await Promise.all([
        axios.get(`${API}/orders${params}`),
        axios.get(`${API}/employees`),
        axios.get(`${API}/menu-items`)
      ]);
      setOrders(ordersRes.data);
      setEmployees(employeesRes.data);
      setMenuItems(menuRes.data);
    } catch (error) {
      toast.error('Failed to load orders');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleDelete = async (orderId) => {
    if (!window.confirm('Delete this order? This will refund the balance and restore inventory.')) return;
    try {
      await axios.delete(`${API}/orders/${orderId}`);
      toast.success('Order deleted successfully');
      loadData();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to delete order');
    }
  };

  const openEditModal = (order) => {
    setEditingOrder(order);
    setEditedEmployeeId(order.employee_id);
    setEditedItems(order.items.map(i => ({ ...i })));
    setShowAddItem(false);
  };

  const updateItemQuantity = (index, delta) => {
    const newItems = [...editedItems];
    newItems[index].quantity = Math.max(1, newItems[index].quantity + delta);
    setEditedItems(newItems);
  };

  const removeItem = (index) => {
    setEditedItems(editedItems.filter((_, i) => i !== index));
  };

  const addNewItem = (menuItem) => {
    const existing = editedItems.findIndex(i => i.menu_item_id === menuItem.id);
    if (existing >= 0) {
      updateItemQuantity(existing, 1);
    } else {
      setEditedItems([...editedItems, {
        menu_item_id: menuItem.id,
        menu_item_name: menuItem.name,
        quantity: 1,
        price_at_time: menuItem.price
      }]);
    }
    setShowAddItem(false);
  };

  const saveEdit = async () => {
    if (editedItems.length === 0) {
      toast.error('Order must have at least one item');
      return;
    }
    try {
      await axios.put(`${API}/orders/${editingOrder.id}`, {
        employee_id: editedEmployeeId,
        items: editedItems.map(i => ({ menu_item_id: i.menu_item_id, quantity: i.quantity }))
      });
      toast.success('Order updated successfully');
      setEditingOrder(null);
      loadData();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Failed to update order');
    }
  };

  const totalAmount = editedItems.reduce((sum, i) => sum + i.price_at_time * i.quantity, 0);

  return (
    <div className="h-dvh overflow-y-auto overscroll-contain bg-slate-50 p-4 sm:p-8 [touch-action:pan-y]">
      <div className="max-w-7xl mx-auto">
        <button
          onClick={() => navigate('/committee-dashboard')}
          className="mb-6 flex items-center gap-2 text-slate-600 hover:text-slate-900 text-lg font-semibold"
        >
          <ArrowLeft className="w-6 h-6" />
          Back to Dashboard
        </button>

        <h1 className="text-5xl font-bold text-slate-900 mb-8" style={{fontFamily: 'Outfit'}}>Order Management</h1>

        {/* Filter Tabs */}
        <div className="flex gap-4 mb-6">
          <button
            data-testid="filter-unexported"
            onClick={() => setFilter('unexported')}
            className={`h-14 px-8 font-semibold rounded-xl transition-all ${filter === 'unexported' ? 'bg-emerald-600 text-white' : 'bg-white text-slate-700 border-2 border-slate-200'}`}
          >
            Current Period ({orders.filter(o => !o.exported).length})
          </button>
          <button
            data-testid="filter-exported"
            onClick={() => setFilter('exported')}
            className={`h-14 px-8 font-semibold rounded-xl transition-all ${filter === 'exported' ? 'bg-slate-700 text-white' : 'bg-white text-slate-700 border-2 border-slate-200'}`}
          >
            Exported
          </button>
          <button
            data-testid="filter-all"
            onClick={() => setFilter('all')}
            className={`h-14 px-8 font-semibold rounded-xl transition-all ${filter === 'all' ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 border-2 border-slate-200'}`}
          >
            All Orders
          </button>
        </div>

        {loading ? (
          <div className="text-center py-20 text-xl text-slate-500">Loading orders...</div>
        ) : orders.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
            <p className="text-xl text-slate-500">No orders found</p>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map(order => (
              <div key={order.id} data-testid={`order-card-${order.id}`} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
                <div className="flex items-start justify-between mb-4">
                  <div>
                    <div className="flex items-center gap-3 mb-2">
                      <User className="w-6 h-6 text-slate-500" />
                      <span className="text-xl font-bold text-slate-900">{order.employee_name}</span>
                      {order.exported && (
                        <span className="px-3 py-1 rounded-full text-xs font-medium bg-slate-200 text-slate-700">EXPORTED</span>
                      )}
                    </div>
                    <div className="text-sm text-slate-500">
                      {format(new Date(order.order_date), 'MMM d, yyyy • h:mm a')}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-3xl font-bold text-emerald-600">${order.total_amount.toFixed(2)}</div>
                    {!order.exported && (
                      <div className="flex gap-2 mt-2">
                        <button
                          data-testid={`edit-order-${order.id}`}
                          onClick={() => openEditModal(order)}
                          className="h-10 px-4 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg active:scale-95 transition-all flex items-center gap-2"
                        >
                          <Edit className="w-4 h-4" />
                          Edit
                        </button>
                        <button
                          data-testid={`delete-order-${order.id}`}
                          onClick={() => handleDelete(order.id)}
                          className="h-10 px-4 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg active:scale-95 transition-all flex items-center gap-2"
                        >
                          <Trash2 className="w-4 h-4" />
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <div className="border-t border-slate-200 pt-4">
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                    {order.items.map((item, idx) => (
                      <div key={idx} className="flex items-center justify-between bg-slate-50 rounded-lg px-4 py-2">
                        <span className="text-slate-700">{item.quantity}× {item.menu_item_name}</span>
                        <span className="font-semibold text-slate-900">${(item.price_at_time * item.quantity).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit Modal */}
      {editingOrder && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-8 z-50">
          <div className="bg-white rounded-3xl shadow-2xl max-w-3xl w-full p-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-3xl font-bold text-slate-900" style={{fontFamily: 'Outfit'}}>Edit Order</h2>
              <button onClick={() => setEditingOrder(null)} className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-slate-100">
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="mb-6">
              <label className="block text-lg font-semibold text-slate-700 mb-2">Assign to Employee</label>
              <select
                data-testid="edit-order-employee-select"
                value={editedEmployeeId}
                onChange={(e) => setEditedEmployeeId(e.target.value)}
                className="touch-select w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
              >
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>{emp.display_name} ({emp.service_number})</option>
                ))}
              </select>
            </div>

            <div className="mb-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xl font-bold text-slate-900">Items</h3>
                <button
                  data-testid="add-item-to-order-btn"
                  onClick={() => setShowAddItem(!showAddItem)}
                  className="h-10 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg active:scale-95 transition-all flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  Add Item
                </button>
              </div>

              {showAddItem && (
                <div className="mb-4 max-h-64 overflow-y-auto border border-slate-200 rounded-xl">
                  {menuItems.filter(m => m.active).map(item => (
                    <button
                      key={item.id}
                      onClick={() => addNewItem(item)}
                      className="w-full flex items-center justify-between px-4 py-3 hover:bg-slate-50 border-b border-slate-100 last:border-0 text-left"
                    >
                      <span>{item.name}</span>
                      <span className="font-semibold">${item.price.toFixed(2)}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                {editedItems.map((item, idx) => (
                  <div key={idx} className="flex items-center gap-3 bg-slate-50 rounded-xl p-3">
                    <div className="flex-1">
                      <div className="font-semibold text-slate-900">{item.menu_item_name}</div>
                      <div className="text-sm text-slate-600">${item.price_at_time.toFixed(2)} each</div>
                    </div>
                    <button
                      onClick={() => updateItemQuantity(idx, -1)}
                      className="w-10 h-10 flex items-center justify-center bg-slate-200 hover:bg-slate-300 rounded-lg active:scale-95"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <div className="w-12 text-center font-bold">{item.quantity}</div>
                    <button
                      onClick={() => updateItemQuantity(idx, 1)}
                      className="w-10 h-10 flex items-center justify-center bg-emerald-600 text-white rounded-lg active:scale-95"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => removeItem(idx)}
                      className="w-10 h-10 flex items-center justify-center bg-red-100 text-red-600 rounded-lg active:scale-95"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between mb-6 p-4 bg-emerald-50 rounded-xl">
              <span className="text-lg font-semibold text-slate-700">New Total:</span>
              <span className="text-2xl font-bold text-emerald-600">${totalAmount.toFixed(2)}</span>
            </div>

            <div className="flex gap-4">
              <button
                onClick={() => setEditingOrder(null)}
                className="flex-1 h-14 border-2 border-slate-300 text-slate-700 font-semibold rounded-xl active:scale-95"
              >
                Cancel
              </button>
              <button
                data-testid="save-edit-order-btn"
                onClick={saveEdit}
                className="flex-1 h-14 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl active:scale-95"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OrderManagement;
