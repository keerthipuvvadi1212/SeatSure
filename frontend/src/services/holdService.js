import api from "./api";

export const holdService = {
  async create(eventId, quantity, seatLabels = null) {
    const payload = { quantity };
    if (Array.isArray(seatLabels) && seatLabels.length > 0) {
      payload.seat_labels = seatLabels;
    }
    const res = await api.post(`/events/${eventId}/holds`, payload);
    return res.data.data.hold;
  },
  async list(status) {
    const params = status ? { status } : {};
    const res = await api.get("/holds", { params });
    return res.data.data.holds;
  },
  async getById(holdId) {
    const res = await api.get(`/holds/${holdId}`);
    return res.data.data.hold;
  },
  async confirm(holdId, idempotencyKey) {
    const res = await api.post(
      `/holds/${holdId}/confirm`,
      { idempotency_key: idempotencyKey },
      { headers: { "Idempotency-Key": idempotencyKey } }
    );
    return res.data.data;
  },
  async cancel(holdId) {
    const res = await api.post(`/holds/${holdId}/cancel`);
    return res.data.data.hold;
  },
};
