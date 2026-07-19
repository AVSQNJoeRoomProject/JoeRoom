import React, { useState, useEffect } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Plus, Edit, Trash2, Power } from "lucide-react";
import { toast } from "sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const CATEGORIES = [
  "Chocolate",
  "Muesli Bars, Nuts, Chips, Noodles, Soup and Rice",
  "Biscuits and Cookies",
  "Misc",
  "Drinks (Non Alcoholic)",
  "Drinks (Alcoholic)",
  "Freezer Items",
];
const PRICE_GROUPS = [
  "$0.50",
  "$1.00",
  "$1.50",
  "$2.00",
  "$2.50",
  "$3.00",
  "$3.50",
  "$4.00",
  "$4.50",
  "$5.00",
];
const MenuManager = () => {
  const [menuItems, setMenuItems] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [formData, setFormData] = useState({
    name: "",
    category: CATEGORIES[0],
    price_group: PRICE_GROUPS[0],
    current_stock: "",
    reorder_level: "",
    active: true,
  });
  const navigate = useNavigate();

  useEffect(() => {
    loadMenuItems();
  }, []);

  const loadMenuItems = async () => {
    try {
      const response = await axios.get(`${API}/menu-items`);
      setMenuItems(response.data);
    } catch (error) {
      toast.error("Failed to load menu items");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      const data = {
        ...formData,
        price_group: formData.price_group,
        price: parseFloat(formData.price_group.replace("$", "")),
        current_stock: parseInt(formData.current_stock),
        reorder_level: parseInt(formData.reorder_level),
      };

      if (editingItem) {
        await axios.put(`${API}/menu-items/${editingItem.id}`, data);
        toast.success("Menu item updated");
      } else {
        await axios.post(`${API}/menu-items`, data);
        toast.success("Menu item created");
      }

      setShowModal(false);
      setEditingItem(null);
      resetForm();
      loadMenuItems();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Operation failed");
    }
  };

  const handleEdit = (item) => {
    setEditingItem(item);
    setFormData({
      name: item.name,
      category: item.category,
      price_group: item.price_group || `$${item.price.toFixed(2)}`,
      current_stock: item.current_stock.toString(),
      reorder_level: item.reorder_level.toString(),
      active: item.active,
    });
    setShowModal(true);
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Are you sure you want to delete this item?")) return;
    try {
      await axios.delete(`${API}/menu-items/${id}`);
      toast.success("Menu item deleted");
      loadMenuItems();
    } catch (error) {
      toast.error("Failed to delete item");
    }
  };

  const resetForm = () => {
    setFormData({
      name: "",
      category: CATEGORIES[0],
      price_group: PRICE_GROUPS[0],
      current_stock: "",
      reorder_level: "",
      active: true,
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="max-w-7xl mx-auto">
        <button
          onClick={() => navigate("/committee-dashboard")}
          className="mb-6 flex items-center gap-2 text-slate-600 hover:text-slate-900 text-lg font-semibold"
        >
          <ArrowLeft className="w-6 h-6" />
          Back to Dashboard
        </button>

        <div className="flex items-center justify-between mb-8">
          <h1
            className="text-5xl font-bold text-slate-900"
            style={{ fontFamily: "Outfit" }}
          >
            Menu Manager
          </h1>
          <button
            data-testid="add-menu-item-btn"
            onClick={() => {
              setEditingItem(null);
              resetForm();
              setShowModal(true);
            }}
            className="h-16 px-8 bg-emerald-600 hover:bg-emerald-700 text-white text-lg font-semibold rounded-2xl active:scale-95 transition-all flex items-center gap-3"
          >
            <Plus className="w-6 h-6" />
            Add Menu Item
          </button>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">
                    Name
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">
                    Category
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">
                    Price Group
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">
                    Stock
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">
                    Reorder Level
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
                {menuItems.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-6 py-4 text-slate-900 font-medium">
                      {item.name}
                    </td>
                    <td className="px-6 py-4 text-slate-600">
                      {item.category}
                    </td>
                    <td className="px-6 py-4 text-slate-900 font-semibold">
                      {item.price_group || `$${item.price.toFixed(2)}`}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`font-semibold ${item.current_stock < item.reorder_level ? "text-red-600" : "text-slate-900"}`}
                      >
                        {item.current_stock}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-slate-600">
                      {item.reorder_level}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`px-3 py-1 rounded-full text-sm font-medium ${item.active ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}
                      >
                        {item.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          data-testid={`edit-menu-item-${item.id}`}
                          onClick={() => handleEdit(item)}
                          className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-blue-100 text-blue-600 active:scale-95 transition-all"
                        >
                          <Edit className="w-5 h-5" />
                        </button>
                        <button
                          data-testid={`delete-menu-item-${item.id}`}
                          onClick={() => handleDelete(item.id)}
                          className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-red-100 text-red-600 active:scale-95 transition-all"
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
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
              {editingItem ? "Edit Menu Item" : "Add Menu Item"}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-6">
              <div>
                <label className="block text-lg font-semibold text-slate-700 mb-2">
                  Name
                </label>
                <input
                  data-testid="menu-item-name-input"
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({ ...formData, name: e.target.value })
                  }
                  className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-lg font-semibold text-slate-700 mb-2">
                  Category
                </label>
                <select
                  data-testid="menu-item-category-select"
                  value={formData.category}
                  onChange={(e) =>
                    setFormData({ ...formData, category: e.target.value })
                  }
                  className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-lg font-semibold text-slate-700 mb-2">
                    Price Group
                  </label>

                  <select
                    data-testid="menu-item-price-group-select"
                    value={formData.price_group}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        price_group: e.target.value,
                      })
                    }
                    className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                  >
                    {PRICE_GROUPS.map((price) => (
                      <option key={price} value={price}>
                        {price}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-lg font-semibold text-slate-700 mb-2">
                    Stock
                  </label>
                  <input
                    data-testid="menu-item-stock-input"
                    type="number"
                    required
                    value={formData.current_stock}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        current_stock: e.target.value,
                      })
                    }
                    className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-lg font-semibold text-slate-700 mb-2">
                    Reorder
                  </label>
                  <input
                    data-testid="menu-item-reorder-input"
                    type="number"
                    required
                    value={formData.reorder_level}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        reorder_level: e.target.value,
                      })
                    }
                    className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <input
                  data-testid="menu-item-active-checkbox"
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
                    setEditingItem(null);
                    resetForm();
                  }}
                  className="flex-1 h-14 border-2 border-slate-300 text-slate-700 font-semibold rounded-xl active:scale-95 transition-all"
                >
                  Cancel
                </button>
                <button
                  data-testid="save-menu-item-btn"
                  type="submit"
                  className="flex-1 h-14 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl active:scale-95 transition-all"
                >
                  {editingItem ? "Update" : "Create"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default MenuManager;
