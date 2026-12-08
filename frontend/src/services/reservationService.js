import api from "./api";

export const reservationService = {
  async listHolds(status) {
    const params = status ? { status } : {};
    const res = await api.get("/reservations/holds", { params });
    return res.data.data.holds;
  },
  async confirmHold(holdId, idempotencyKey) {
    const res = await api.post(
      `/reservations/holds/${holdId}/confirm`,
      { idempotency_key: idempotencyKey },
      { headers: { "Idempotency-Key": idempotencyKey } }
    );
    return res.data.data;
  },
  async cancelHold(holdId) {
    const res = await api.post(`/reservations/holds/${holdId}/cancel`);
    return res.data.data.hold;
  },
  async listMy(status) {
    const params = status ? { status } : {};
    const res = await api.get("/reservations/my", { params });
    return res.data.data.reservations;
  },
  async cancel(reservationId) {
    const res = await api.post(`/reservations/${reservationId}/cancel`);
    return res.data.data.reservation;
  },
};
