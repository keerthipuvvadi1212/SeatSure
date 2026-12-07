import api from "./api";

export const bookingService = {
  async listMy(status) {
    const params = status ? { status } : {};
    const res = await api.get("/bookings/my", { params });
    return res.data.data.bookings;
  },
  async getById(bookingId) {
    const res = await api.get(`/bookings/${bookingId}`);
    return res.data.data.booking;
  },
  async cancel(bookingId) {
    const res = await api.post(`/bookings/${bookingId}/cancel`);
    return res.data.data.booking;
  },
};
