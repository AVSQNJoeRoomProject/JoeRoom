import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8000";
export const PIE_DAY_API = `${BACKEND_URL}/api/pie-day`;

const unwrap = (response) => response?.data;

export const getPieDayCurrent = async () => unwrap(await axios.get(`${PIE_DAY_API}/current`));

export const getPieDayStatus = getPieDayCurrent;

const currentEventId = async () => {
  const current = await getPieDayCurrent();
  return current?.event?.id || current?.id || null;
};

export const getPieDayMenu = async (eventId) => {
  if (!eventId) {
    const current = await getPieDayCurrent();
    return current?.menu_items || current?.menu || [];
  }
  const response = await axios.get(`${PIE_DAY_API}/${eventId}/menu`);
  const data = unwrap(response);
  return Array.isArray(data) ? data : data?.items || data?.menu || [];
};

export const savePieDayMenuToBakery = async (eventId) => unwrap(await axios.post(`${PIE_DAY_API}/${eventId}/menu/save-to-bakery`));

export const getPieDayOrder = async (eventId, employeeId) => {
  const resolvedEventId = eventId || await currentEventId();
  if (!resolvedEventId || !employeeId) return null;
  return unwrap(await axios.get(`${PIE_DAY_API}/${resolvedEventId}/orders/${employeeId}`));
};

export const getPieDayOrders = async (eventId) => {
  const resolvedEventId = eventId || await currentEventId();
  if (!resolvedEventId) return [];
  const data = unwrap(await axios.get(`${PIE_DAY_API}/${resolvedEventId}/orders`));
  return Array.isArray(data) ? data : data?.orders || data?.items || [];
};

export const createPieDayOrder = async (eventId, payload) => unwrap(await axios.post(`${PIE_DAY_API}/${eventId}/orders`, payload));

export const updatePieDayOrder = async (eventId, orderId, payload) => unwrap(await axios.put(`${PIE_DAY_API}/${eventId}/orders/${orderId}`, payload));

export const cancelPieDayOrder = async (eventId, orderId) => unwrap(await axios.delete(`${PIE_DAY_API}/${eventId}/orders/${orderId}`));

export const updatePieDayConfig = async (payload) => {
  try {
    return unwrap(await axios.put(`${PIE_DAY_API}/config`, payload));
  } catch (error) {
    if (error?.response?.status !== 404) throw error;
    return unwrap(await axios.post(`${PIE_DAY_API}/start`, payload));
  }
};

export const startPieDay = async (payload) => unwrap(await axios.post(`${PIE_DAY_API}/start`, payload));

export const createPieDayReview = async (eventId) => unwrap(await axios.post(`${PIE_DAY_API}/${eventId}/review/generate`));

export const cancelPieDayReview = async (eventId) => unwrap(await axios.post(`${PIE_DAY_API}/${eventId}/review/cancel`));

export const finalizePieDay = async (eventId) => unwrap(await axios.post(`${PIE_DAY_API}/${eventId}/finalize`));

export const restartPieDay = async (eventId, payload) => unwrap(await axios.post(`${PIE_DAY_API}/${eventId}/restart`, payload || {}));

export const createPieDayMenuItem = async (eventId, payload) => unwrap(await axios.post(`${PIE_DAY_API}/${eventId}/menu`, payload));

export const updatePieDayMenuItem = async (eventId, id, payload) => unwrap(await axios.put(`${PIE_DAY_API}/${eventId}/menu/${id}`, payload));

export const deletePieDayMenuItem = async (eventId, id) => updatePieDayMenuItem(eventId, id, { available: false, reason: "Archived by committee" });

export const permanentlyDeletePieDayMenuItem = async (eventId, id) => unwrap(await axios.delete(`${PIE_DAY_API}/${eventId}/menu/${id}/permanent`));

export const getPieDayBakeries = async (includeInactive = false) => unwrap(await axios.get(`${PIE_DAY_API}/bakeries`, { params: includeInactive ? { include_inactive: true } : undefined }));

export const createPieDayBakery = async (payload) => unwrap(await axios.post(`${PIE_DAY_API}/bakeries`, payload));

export const updatePieDayBakery = async (id, payload) => unwrap(await axios.put(`${PIE_DAY_API}/bakeries/${id}`, payload));

export const savePieDayBakeryMenu = async (id, menuItems) => unwrap(await axios.put(`${PIE_DAY_API}/bakeries/${id}`, { menu_items: menuItems }));

export const archivePieDayBakery = async (id) => unwrap(await axios.delete(`${PIE_DAY_API}/bakeries/${id}`));

export const permanentlyDeletePieDayBakery = async (id) => unwrap(await axios.delete(`${PIE_DAY_API}/bakeries/${id}/permanent`));

export const previewPieDayBakeryImport = async (file) => {
  const formData = new FormData();
  formData.append("file", file);
  return unwrap(await axios.post(`${PIE_DAY_API}/bakeries/import-preview`, formData));
};

export const importPieDayBakeries = async (file) => {
  const formData = new FormData();
  formData.append("file", file);
  return unwrap(await axios.post(`${PIE_DAY_API}/bakeries/import`, formData));
};

export const getPieDayHistory = async () => unwrap(await axios.get(`${PIE_DAY_API}/history`));

export const createPieDayRefund = async (eventId, payload) => unwrap(await axios.post(`${PIE_DAY_API}/${eventId}/refunds`, payload));

export const createPieDayOrderAdjustment = async (eventId, orderId, payload) => unwrap(await axios.post(`${PIE_DAY_API}/${eventId}/orders/${orderId}/adjustments`, payload));
