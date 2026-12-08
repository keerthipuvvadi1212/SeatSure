import api from "./api";

export const providerService = {
  async getDashboard() {
    const res = await api.get("/provider/dashboard");
    return res.data.data;
  },
  async getResources() {
    const res = await api.get("/provider/resources");
    return res.data.data.resources;
  },
  async getReservations() {
    const res = await api.get("/provider/reservations");
    return res.data.data.reservations;
  },
};
